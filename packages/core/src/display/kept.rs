//! Pictures the core keeps for a live canvas (#119): each under a handle, with its pieces as they
//! were last painted, so that after a change of the workspace, the reader's lens or a route only
//! what became another one is said, by id, and a painter asks for the pieces of a tile or of what
//! is seen, at the level of detail of its zoom, never for the whole.
//!
//! What changed is said as `changesOf` of apps/web `scene/changes.ts` says it. Every request and
//! answer is JSON text, as the rest of the boundary's (`wasm.rs`).

use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use indexmap::IndexMap;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::json;

use super::changes::{Changes, Gone, Put, changes_of, reaches};
use super::held::{self, Grab};
use super::hit::{Hand as Pointing, hit};
use super::levels::{Holds, Level, holds_at, level_at, piece_at};
use super::picture::{Area, Drawn, LaidFrom, Picture, Piece, picture_of_view};
use super::{Arrowhead, Drawing, Live, Measure};
use crate::from_text::from_text;
use crate::model::{Point, TagGroup, Workspace};
use crate::session::read::with_scene_input;
use crate::session::{Opened, Session};
use crate::text::Role;
use crate::wasm::{
    ByCore, CORPUS_LABELS, IconRatios, LabelMeasure, Labels, RouteRequest, SceneRequestInput,
    TextMeasure, no_label_measure, of_view, ratio_of,
};
use crate::work::did;

/// What a kept picture is of.
#[derive(Clone)]
enum Source {
    Workspace(Box<Workspace>),
    /// A history the core keeps, as it is when it is asked (`histories.rs`).
    History(usize),
    /// The log of an open workspace, as it is when it is asked (`workspace_log.rs`).
    Log(usize),
    /// A session: its open view with its lens, lock, routes and icons, measured by the core.
    Session(usize),
}

/// What a kept picture is drawn from: what a request leaves out stays as it was.
#[derive(Clone)]
struct Look {
    source: Source,
    view: String,
    input: SceneRequestInput,
    measure: Option<TextMeasure>,
    icons: HashSet<String>,
}

struct Kept {
    look: Look,
    hand: Hand,
    picture: Picture,
    from: LaidFrom,
    /// What was worked out for the cards held last, with the measure it was with.
    grab: Option<(Measured, Grab)>,
}

/// What every piece of a picture is drawn with beside what it is drawn from: with another hand all
/// are drawn anew.
#[derive(PartialEq)]
struct Hand {
    measured: Measured,
    icons: HashSet<String>,
    icon_titles: HashMap<String, String>,
    icon_ratios: IconRatios,
    locked: bool,
}

#[derive(Clone, Copy, PartialEq)]
enum Measured {
    PerEm(f64),
    /// By the core, with this edition of the client's widths (`ClientWidths::edition`).
    Core(u64),
}

/// The pieces a picture drawn with this hand may take over.
fn pieces_by<'k>(before: Option<&'k Kept>, hand: &Hand) -> &'k [Drawn] {
    before
        .filter(|kept| kept.hand == *hand)
        .map_or(&[], |kept| &kept.picture.pieces)
}

thread_local! {
    /// The pictures by handle; a freed handle's place is empty and taken again.
    static KEPT: RefCell<Vec<Option<Kept>>> = const { RefCell::new(Vec::new()) };
}

/// Where the client says nothing, `None`; where it says `null`, `Some(None)`.
fn said<'de, T: Deserialize<'de>, D: Deserializer<'de>>(from: D) -> Result<Option<T>, D::Error> {
    T::deserialize(from).map(Some)
}

/// What a client says of a scene's input: only what is another one than before.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Given {
    hidden: Option<Vec<String>>,
    notes_hidden: Option<bool>,
    #[serde(default, deserialize_with = "said")]
    perspective: Option<Option<TagGroup>>,
    label_measure: Option<LabelMeasure>,
    routes: Option<IndexMap<String, RouteRequest>>,
    frame_routes: Option<IndexMap<String, RouteRequest>>,
    /// Some routes only: another one, or `null` for a line that has none any more.
    #[serde(default)]
    rerouted: IndexMap<String, Option<RouteRequest>>,
    icon_titles: Option<HashMap<String, String>>,
    icon_ratios: Option<IconRatios>,
    locked: Option<bool>,
}

fn set<T>(kept: &mut T, given: Option<T>) {
    if let Some(given) = given {
        *kept = given;
    }
}

impl Given {
    fn into(self, input: &mut SceneRequestInput) {
        set(&mut input.hidden, self.hidden);
        set(&mut input.notes_hidden, self.notes_hidden);
        set(&mut input.perspective, self.perspective);
        input.label_measure = self.label_measure.or(input.label_measure);
        set(&mut input.routes, self.routes);
        set(&mut input.frame_routes, self.frame_routes);
        for (id, route) in self.rerouted {
            match route {
                Some(route) => {
                    input.routes.insert(id, route);
                }
                None => {
                    input.routes.shift_remove(&id);
                }
            }
        }
        set(&mut input.icon_titles, self.icon_titles);
        set(&mut input.icon_ratios, self.icon_ratios);
        set(&mut input.locked, self.locked);
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Asked {
    /// The picture to keep up; none: a new one.
    handle: Option<usize>,
    workspace: Option<Box<Workspace>>,
    history: Option<usize>,
    log: Option<usize>,
    session: Option<usize>,
    view: Option<String>,
    input: Option<Given>,
    measure: Option<TextMeasure>,
    icons: Option<Vec<String>>,
    #[serde(default)]
    widths: crate::text::ask::GivenWidths,
    #[serde(default)]
    forget: bool,
}

/// What became of a picture (`Changes`), and what of it is no piece's.
#[derive(Serialize)]
struct Answer<'p> {
    handle: usize,
    title: &'p str,
    credits: &'p [String],
    arrowheads: &'p [Arrowhead],
    gone: Vec<Gone<'p>>,
    put: Vec<Put<'p>>,
}

fn error(text: impl std::fmt::Display) -> String {
    json!({ "error": text.to_string() }).to_string()
}

/// `{handle?, workspace | history | log | session, view?, input?, measure?, icons?, widths?, forget?}` →
/// `{handle, title, credits, arrowheads, gone, put}`: a view drawn and kept, and what became of the
/// picture since it was kept last, all of it where it is new. `{needs}`, `{unported}` and `{error}`
/// leave it as it was.
pub fn keep_json(input: &str) -> String {
    let asked: Asked = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("no picture to keep: {why}")),
    };
    let (handle, widths, forget) = (asked.handle, asked.widths.clone(), asked.forget);
    let look = match look_of(asked) {
        Ok(look) => look,
        Err(why) => return error(why),
    };
    let drawn = KEPT.with_borrow(|all| {
        let before = handle.and_then(|handle| all.get(handle)?.as_ref());
        drawn_as(&look, &widths, forget, before)
    });
    match drawn {
        Ok((hand, (picture, from))) => keep(
            handle,
            Kept {
                look,
                hand,
                picture,
                from,
                grab: None,
            },
        ),
        Err(answer) => answer,
    }
}

/// What a request asks for: the kept picture's look with what it says of it.
fn look_of(asked: Asked) -> Result<Look, String> {
    let sources = [
        asked.workspace.map(Source::Workspace),
        asked.history.map(Source::History),
        asked.log.map(Source::Log),
        asked.session.map(Source::Session),
    ];
    let mut sources = sources.into_iter().flatten();
    let source = sources.next();
    if sources.next().is_some() {
        return Err("a picture is of a workspace, a history, a log or a session, of one".into());
    }
    let mut look = match asked.handle {
        Some(handle) => KEPT
            .with_borrow(|all| Some(all.get(handle)?.as_ref()?.look.clone()))
            .ok_or_else(|| format!("no picture {handle}"))?,
        None => Look {
            source: source
                .clone()
                .ok_or("a picture is of a workspace, a history, a log or a session")?,
            view: String::new(),
            input: SceneRequestInput::default(),
            measure: None,
            icons: HashSet::new(),
        },
    };
    set(&mut look.source, source);
    if let Source::Session(_) = look.source {
        if asked.view.is_some()
            || asked.input.is_some()
            || asked.icons.is_some()
            || !matches!(asked.measure, None | Some(TextMeasure::By(ByCore::Core)))
        {
            return Err("a session says itself how its view is seen".into());
        }
        return Ok(look);
    }
    if asked.handle.is_none() && asked.view.is_none() {
        return Err("a picture is of a view".into());
    }
    set(&mut look.view, asked.view);
    asked.input.unwrap_or_default().into(&mut look.input);
    look.measure = asked.measure.or(look.measure);
    set(
        &mut look.icons,
        asked.icons.map(|icons| icons.into_iter().collect()),
    );
    Ok(look)
}

/// What was drawn, or none where the client is to measure its labels first.
type Made = Option<(Hand, Laid)>;
/// The picture, and what it was laid out from.
type Laid = (Picture, LaidFrom);

/// A view drawn, with what of the picture before is still the same; or the answer to send.
fn drawn_as(
    look: &Look,
    widths: &[(String, String, f64)],
    forget: bool,
    before: Option<&Kept>,
) -> Result<(Hand, Laid), String> {
    let by_core = |draw: &dyn Fn(&crate::text::Measure) -> Result<Made, String>| {
        let (made, needs) =
            crate::text::ask::measured(widths, forget, |measure| draw(measure)).map_err(error)?;
        if !needs.is_empty() {
            return Err(crate::text::ask::needs_json(needs));
        }
        made?.ok_or_else(|| error("nothing was drawn and nothing is needed"))
    };
    let of_workspace = |ws: &Workspace| match look.measure {
        Some(TextMeasure::By(ByCore::Core)) => {
            no_label_measure(&look.input)?;
            by_core(&|measure| {
                let measured = Measured::Core(measure.edition());
                let width = |text: &str, role: Role| measure.width(role, text);
                let waits = || !measure.needs().is_empty();
                of_input(
                    look,
                    ws,
                    before,
                    Labels::Core(measure),
                    (measured, &width),
                    &waits,
                )
            })
        }
        None | Some(TextMeasure::PerEm { .. }) => {
            let per_em = match look.measure {
                Some(TextMeasure::PerEm { per_em }) => per_em,
                _ => 0.6,
            };
            let labels = Labels::Given(look.input.label_measure.unwrap_or(CORPUS_LABELS));
            let width = |text: &str, role: Role| per_em_width(per_em, text, role);
            let measured = (Measured::PerEm(per_em), &width as Measure);
            of_input(look, ws, before, labels, measured, &|| false)?
                .ok_or_else(|| error("nothing was drawn"))
        }
    };
    match &look.source {
        Source::Workspace(ws) => of_workspace(ws),
        Source::History(handle) => {
            crate::histories::with(*handle, |history| of_workspace(history.now()))
                .unwrap_or_else(|| Err(error(format!("no history {handle}"))))
        }
        Source::Log(handle) => {
            crate::workspace_log::lend(*handle, |history, _| of_workspace(history.now()))
                .unwrap_or_else(|| Err(error(format!("no log {handle}"))))
        }
        Source::Session(handle) => crate::session::with(*handle, |session| {
            let opened = session.opened().map_err(crate::session::look::faulted)?;
            by_core(&|measure| of_session(session, &opened, before, measure))
        })
        .unwrap_or_else(|| Err(error(format!("no session {handle}")))),
    }
}

/// The view of a workspace drawn as the look says.
fn of_input(
    look: &Look,
    ws: &Workspace,
    before: Option<&Kept>,
    labels: Labels,
    (measured, measure): (Measured, Measure),
    waits: &dyn Fn() -> bool,
) -> Result<Made, String> {
    let hand = Hand {
        measured,
        icons: look.icons.clone(),
        icon_titles: look.input.icon_titles.clone(),
        icon_ratios: look.input.icon_ratios.clone(),
        locked: look.input.locked,
    };
    let old = pieces_by(before, &hand);
    let input = look.input.clone();
    let picture = of_view(ws, &look.view, input, labels, |opened, input| {
        picture_of_view(opened, &look.view, input, measure, &look.icons, old, waits)
    })?;
    Ok(picture.map(|picture| (hand, picture)))
}

/// The open view of a session drawn as its reader sees it.
fn of_session(
    session: &Session,
    opened: &Opened,
    before: Option<&Kept>,
    measure: &crate::text::Measure,
) -> Result<Made, String> {
    let hand = Hand {
        measured: Measured::Core(measure.edition()),
        icons: session.platform.icons.keys().cloned().collect(),
        icon_titles: session.platform.icon_titles.clone(),
        icon_ratios: session.platform.icon_ratios.clone(),
        locked: session.locked,
    };
    let old = pieces_by(before, &hand);
    let width = |text: &str, role: Role| measure.width(role, text);
    let waits = || !measure.needs().is_empty();
    let picture = with_scene_input(session, opened, measure, |input| {
        let (ws, view) = (&opened.workspace, &opened.view_id);
        picture_of_view(ws, view, input, &width, &hand.icons, old, &waits)
    })
    .map_err(|not| crate::session::look::faulted(not.into()))?;
    Ok(picture.map(|picture| (hand, picture)))
}

/// Puts a picture in its handle's place, or a new one's, and says what became of it.
fn keep(handle: Option<usize>, now: Kept) -> String {
    KEPT.with_borrow_mut(|all| {
        let handle = handle
            .or_else(|| all.iter().position(Option::is_none))
            .unwrap_or_else(|| {
                all.push(None);
                all.len() - 1
            });
        let was = all[handle].replace(now);
        let picture = &all[handle].as_ref().expect("just put there").picture;
        let before = was.as_ref().map_or(&[][..], |was| &was.picture.pieces);
        let Changes { gone, put } = changes_of(before, &picture.pieces);
        let answer = Answer {
            handle,
            title: &picture.title,
            credits: &picture.credits,
            arrowheads: &picture.arrowheads,
            gone,
            put,
        };
        serde_json::to_string(&answer).expect("what changed is JSON")
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pieces {
    handle: usize,
    /// A part of the view: a tile, or what of it is seen.
    area: Option<Area>,
    ids: Option<HashSet<String>>,
    /// Pixels of the screen to one of the view's, for the level of detail; none: all of it.
    zoom: Option<f64>,
}

#[derive(Serialize)]
struct PiecesAnswer<'p> {
    level: Level,
    /// The zooms the pieces are drawn so for.
    holds: Holds,
    pieces: Vec<Cow<'p, Piece>>,
}

/// `{handle, area?, ids?, zoom?}` → `{level, holds, pieces}`: the pieces of a kept picture that paint in
/// an area, of those ids, from back to front, as they are drawn at the zoom.
pub fn pieces_json(input: &str) -> String {
    let asked: Pieces = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("no pieces of a picture: {why}")),
    };
    KEPT.with_borrow(|all| {
        let Some(kept) = all.get(asked.handle).and_then(Option::as_ref) else {
            return error(format!("no picture {}", asked.handle));
        };
        let zoom = asked.zoom.unwrap_or(1.0);
        let (level, holds) = (level_at(zoom), holds_at(zoom));
        let wanted = |piece: &&Rc<Piece>| {
            asked.area.is_none_or(|area| reaches(piece, &area))
                && asked.ids.as_ref().is_none_or(|ids| ids.contains(&piece.id))
        };
        let pieces: Vec<_> = kept
            .picture
            .pieces
            .iter()
            .map(|drawn| &drawn.piece)
            .filter(wanted)
            .map(|piece| piece_at(piece, level))
            .collect();
        did(pieces.len());
        let answer = PiecesAnswer {
            level,
            holds,
            pieces,
        };
        serde_json::to_string(&answer).expect("pieces are JSON")
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct At {
    handle: usize,
    at: Point,
    /// Pixels of the screen to one of the view's; none: 1.
    zoom: Option<f64>,
    /// Pointed at by a finger, which is wider than a mouse.
    #[serde(default)]
    finger: bool,
}

impl Source {
    /// Whether a line is a connection of the workspace it is drawn from, as it is now.
    fn has_connection(&self, id: &str) -> bool {
        let of = |ws: &Workspace| ws.model.connections.iter().any(|c| c.id == id);
        match self {
            Source::Workspace(ws) => Some(of(ws)),
            Source::History(handle) => crate::histories::with(*handle, |history| of(history.now())),
            Source::Log(handle) => {
                crate::workspace_log::lend(*handle, |history, _| of(history.now()))
            }
            Source::Session(handle) => {
                crate::session::with(*handle, |session| of(session.history.now()))
            }
        }
        .unwrap_or(false)
    }
}

/// `{handle, at, zoom?, finger?}` → `{hit?, frame?}`: what lies at a point of a kept picture
/// (`hit.rs`).
pub fn hit_json(input: &str) -> String {
    let asked: At = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("no point of a picture: {why}")),
    };
    KEPT.with_borrow(|all| {
        let Some(kept) = all.get(asked.handle).and_then(Option::as_ref) else {
            return error(format!("no picture {}", asked.handle));
        };
        let hand = Pointing {
            zoom: asked.zoom.unwrap_or(1.0),
            finger: asked.finger,
        };
        let connection = |id: &str| kept.look.source.has_connection(id);
        let pieces = &kept.picture.pieces;
        let answer = hit(pieces, asked.at, hand, kept.hand.locked, connection);
        serde_json::to_string(&answer).expect("what lies there is JSON")
    })
}

#[derive(Serialize)]
struct HeldAnswer<'p> {
    level: Level,
    moved: &'p [held::Moved<'p>],
    gone: &'p [Gone<'p>],
    put: Vec<Put<'p>>,
    pieces: Vec<Cow<'p, Piece>>,
    arrowheads: &'p [Arrowhead],
}

/// `{handle, cards, routes?, frameRoutes?, area?, zoom?, widths?, forget?}` → `{level, moved, gone,
/// put, pieces, arrowheads}`: what of a kept picture is otherwise while cards of it are held
/// (`held.rs`), the picture staying as it is; `{needs}` where the client is to measure a text first.
pub fn held_json(input: &str) -> String {
    let asked: held::Asked = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("no cards held: {why}")),
    };
    KEPT.with_borrow_mut(|all| {
        let Some(kept) = all.get_mut(asked.handle).and_then(Option::as_mut) else {
            return error(format!("no picture {}", asked.handle));
        };
        let mut grab = kept.grab.take();
        let answer = held_by(kept, asked, &mut grab);
        kept.grab = grab;
        answer
    })
}

fn held_by(kept: &Kept, asked: held::Asked, grab: &mut Option<(Measured, Grab)>) -> String {
    let mut drawn = |measured: Measured, labels: &Labels, width: Measure| {
        let label_size = |text: &str| labels.size(text);
        let of = held::Kept {
            picture: &kept.picture,
            from: &kept.from,
        };
        let known = grab
            .take()
            .filter(|(by, grab)| *by == measured && grab.is_of(&asked.cards));
        let known = known.unwrap_or_else(|| (measured, Grab::new(of, &asked.cards, &label_size)));
        let Hand {
            icons,
            icon_titles,
            icon_ratios,
            locked,
            ..
        } = &kept.hand;
        let title = |name: &str| {
            icon_titles
                .get(name)
                .map_or(name, String::as_str)
                .to_string()
        };
        let live = Live {
            icon_title: &title,
            icon_ratio: &|name| ratio_of(icon_ratios, name),
            kindless: false,
        };
        let drawing = Drawing::live(width, icons, live);
        let now = held::held(of, &known.1, &asked, &label_size, &drawing, *locked);
        *grab = Some(known);
        answer_of(&now, asked.area, asked.zoom)
    };
    match kept.hand.measured {
        Measured::PerEm(per_em) => {
            let labels = Labels::Given(kept.look.input.label_measure.unwrap_or(CORPUS_LABELS));
            let measure = |text: &str, role: Role| per_em_width(per_em, text, role);
            drawn(kept.hand.measured, &labels, &measure)
        }
        Measured::Core(_) => {
            let measured = crate::text::ask::measured(&asked.widths, asked.forget, |measure| {
                let width = |text: &str, role: Role| measure.width(role, text);
                let edition = Measured::Core(measure.edition());
                drawn(edition, &Labels::Core(measure), &width)
            });
            match measured {
                Err(why) => error(why),
                Ok((answer, needs)) if needs.is_empty() => answer,
                Ok((_, needs)) => {
                    // What was worked out with a width that lacked is not kept.
                    *grab = None;
                    crate::text::ask::needs_json(needs)
                }
            }
        }
    }
}

fn answer_of(now: &held::Shown, area: Option<Area>, zoom: Option<f64>) -> String {
    let level = zoom.map_or(Level::Full, level_at);
    let mut put = Vec::new();
    let mut pieces = Vec::new();
    for (piece, was) in &now.put {
        let after = now.after.iter().find(|(id, _)| *id == piece.id);
        put.push(Put {
            id: &piece.id,
            room: piece.room,
            was: *was,
            after: after.map(|(_, after)| after.as_str()),
        });
        if area.is_none_or(|area| reaches(piece, &area)) {
            pieces.push(piece_at(piece, level));
        }
    }
    let answer = HeldAnswer {
        level,
        moved: &now.moved,
        gone: &now.gone,
        put,
        pieces,
        arrowheads: &now.arrowheads,
    };
    serde_json::to_string(&answer).expect("what is held is JSON")
}

/// So wide each UTF-16 unit of a text, for its font's size.
fn per_em_width(per_em: f64, text: &str, role: Role) -> f64 {
    crate::js::length(text) as f64 * role.font().size * per_em
}

#[derive(Deserialize)]
struct Handle {
    handle: usize,
}

/// `{handle}` → `{}`: the picture is let go of.
pub fn free_json(input: &str) -> String {
    let Ok(Handle { handle }) = from_text(input) else {
        return error("no handle");
    };
    KEPT.with_borrow_mut(|all| {
        if let Some(place) = all.get_mut(handle) {
            *place = None;
        }
    });
    "{}".to_string()
}

/// How many pictures are kept: for a client's tests, that what it lets go of is freed.
pub fn kept_json(_input: &str) -> String {
    let count = KEPT.with_borrow(|all| all.iter().flatten().count());
    json!({ "kept": count }).to_string()
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;
    use crate::work::tests::{large, work_of};

    fn asked(answer: String) -> Value {
        serde_json::from_str(&answer).expect("JSON")
    }

    fn kept(request: Value) -> Value {
        let answer = asked(keep_json(&request.to_string()));
        assert!(answer["handle"].is_u64(), "{answer}");
        answer
    }

    fn pieces_of(handle: &Value) -> Vec<Rc<Piece>> {
        let handle = handle.as_u64().expect("a handle") as usize;
        KEPT.with_borrow(|all| {
            let kept = all[handle].as_ref().expect("kept");
            let pieces = kept.picture.pieces.iter();
            pieces.map(|drawn| drawn.piece.clone()).collect()
        })
    }

    /// The answer to a request about a kept picture, and how many of its pieces it drew: those it
    /// did not take over.
    fn drawn(request: Value) -> (Value, usize) {
        let before = pieces_of(&request["handle"]);
        let answer = kept(request);
        let taken: HashSet<_> = before.iter().map(Rc::as_ptr).collect();
        let anew = |piece: &&Rc<Piece>| !taken.contains(&Rc::as_ptr(piece));
        let drawn = pieces_of(&answer["handle"]).iter().filter(anew).count();
        (answer, drawn)
    }

    /// The workspace of so many systems with one of them called otherwise.
    fn renamed(systems: usize) -> Value {
        let mut ws = large(systems);
        let mut boxes = ws.model.objects.iter().map(|o| o.id.as_str());
        let at = boxes.position(|id| id == "system3").expect("a system");
        ws.model.objects[at].name = "Another one".into();
        serde_json::to_value(ws).expect("JSON")
    }

    /// A change is drawn at the cost of what it changes, not of the picture; what is asked for of a
    /// picture, at the cost of what is given (#119).
    #[test]
    fn a_change_draws_again_what_it_changed_and_a_tile_costs_what_it_shows() {
        for systems in [12, 48] {
            let request = json!({ "workspace": large(systems), "view": "root", "measure": "core" });
            let handle = kept(request)["handle"].clone();
            assert_eq!(pieces_of(&handle).len(), 2 * systems - 1);
            let (answer, anew) = drawn(json!({ "handle": handle }));
            assert_eq!((&answer["put"], anew), (&json!([]), 0));
            let (answer, anew) = drawn(json!({ "handle": handle, "workspace": renamed(systems) }));
            // The card, and its two lines, which say its name to who does not see them.
            assert_eq!(anew, 3, "of {systems} systems");
            assert_eq!(answer["put"].as_array().map(Vec::len), Some(3));
            let area = json!({ "x": 0, "y": 0, "width": 600, "height": 300 });
            let asks = json!({ "handle": handle, "area": area, "zoom": 1 }).to_string();
            let mut tile = Value::Null;
            let work = work_of(|| tile = asked(pieces_json(&asks)));
            assert_eq!(tile["pieces"].as_array().map(Vec::len), Some(work));
            assert!(
                work > 0 && work < systems / 2,
                "{work} of {systems} systems"
            );
            free_json(&json!({ "handle": handle }).to_string());
        }
    }

    /// A pointer asks at every move: it looks at the lines about its point, not at all there are (#119).
    #[test]
    fn a_point_costs_the_lines_about_it() {
        for systems in [12, 48] {
            let request = json!({ "workspace": large(systems), "view": "root", "measure": "core" });
            let handle = kept(request)["handle"].clone();
            // Beside the first system of the row, on its line, clear of the label.
            let at = json!({ "handle": handle, "at": { "x": 226, "y": 65 } }).to_string();
            let mut answer = Value::Null;
            let work = work_of(|| answer = asked(hit_json(&at)));
            assert_eq!(answer["hit"]["of"], "line", "{answer}");
            assert!((1..4).contains(&work), "{work} of {systems} systems");
            free_json(&json!({ "handle": handle }).to_string());
        }
    }

    /// A step of a drag draws the lines of what is held, whatever else the view has; held all, a view
    /// is the kept one so far over, and nothing is drawn (#119).
    #[test]
    fn a_step_of_a_drag_costs_what_is_held() {
        for systems in [12, 48] {
            let request = json!({ "workspace": large(systems), "view": "root", "measure": "core" });
            let handle = kept(request)["handle"].clone();
            let pieces = pieces_of(&handle).len();
            let step = |cards: Vec<Value>| {
                let asks = json!({ "handle": handle, "cards": cards }).to_string();
                // Taken hold of, which looks at all there is, once.
                held_json(&asks);
                let mut answer = Value::Null;
                let work = work_of(|| answer = asked(held_json(&asks)));
                let many = |list: &str| answer[list].as_array().map_or(0, Vec::len);
                (many("moved"), many("put"), work)
            };
            let area = |piece: &Rc<Piece>| {
                let thing = piece.thing.as_ref().filter(|_| piece.of == "card");
                Some((thing?.clone(), piece.rect?))
            };
            let cards: Vec<Value> = pieces_of(&handle)
                .iter()
                .filter_map(area)
                .map(|(card, at)| json!({ "card": card, "at": { "x": at.x + 20.0, "y": at.y } }))
                .collect();
            assert_eq!(cards.len(), systems);
            // One with a line to each side: it goes, and those two are drawn again.
            assert_eq!(step(vec![cards[3].clone()]), (1, 2, 2), "of {systems}");
            assert_eq!(step(cards).0, pieces, "of {systems}, all held");
            assert_eq!(step(Vec::new()), (0, 0, 0), "of {systems}, none held");
            free_json(&json!({ "handle": handle }).to_string());
        }
    }

    /// With another hand all is drawn anew, with the same one nothing.
    #[test]
    fn another_hand_draws_all_anew() {
        let handle = kept(json!({ "workspace": large(6), "view": "root" }))["handle"].clone();
        let all = pieces_of(&handle).len();
        for look in [
            json!({ "input": { "locked": true } }),
            json!({ "icons": ["x"] }),
            json!({ "input": { "iconTitles": { "x": "X" } } }),
            json!({ "measure": { "perEm": 0.7 } }),
            json!({ "measure": "core" }),
            json!({ "forget": true }),
        ] {
            let mut request = look.clone();
            request["handle"] = handle.clone();
            assert_eq!(drawn(request).1, all, "{look}");
            assert_eq!(drawn(json!({ "handle": handle })).1, 0, "{look} again");
        }
        free_json(&json!({ "handle": handle }).to_string());
    }
}
