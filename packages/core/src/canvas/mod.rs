//! The canvas's pure rules (#119, slice 5 of "The session in the core"): where a fit puts the view,
//! the card an arrow key goes to, what a selection lights and fades, where labels go far out and the
//! bar over a card, what of the diagram is in sight, which cards a press, a rubber band or a frame's
//! name takes; and what a person does there: the wheel and the fingers (`gesture`), the keys (`keys`),
//! the camera marks (`marks`), Delete (`deletion`), a card pulled at a corner (`resize`), a line drawn
//! from a card (`connect`, a session's alone), and where what then opens goes (`place`, `bar`).
//! Ported from apps/web `components/canvas/`, each file from its own, and compared with it to the last
//! bit (`js/__tests__/canvas.spec.ts`, `canvasInput.spec.ts`).
//!
//! Nothing here knows a session or keeps anything: a client that has the boxes asks with them
//! (`canvas_rule`, one rule by its name, as `room_rule` has the rooms'). The camera and the selection
//! of a session work by the same functions (`session/look.rs`).

pub mod alignment;
pub mod bar;
pub mod camera;
pub mod cards;
pub mod connect;
pub mod deletion;
pub mod fit;
pub mod focus;
pub mod gesture;
pub mod keys;
pub mod labels;
pub mod marks;
pub mod place;
pub mod resize;

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};

use crate::frames::Rect;
use crate::from_text::from_text;
use crate::model::{Point, Record, Size};
use crate::text::Measure;
use camera::{Limits, MinimapAsked, Padding};
use fit::Camera;
use focus::Line;
use labels::Around;

/// How far to zoom: to a zoom, or by a factor of the one there is (a press on the buttons, unsaid);
/// about a point of the canvas, its middle unsaid.
#[derive(Clone, Copy, Debug, Default)]
pub struct Zoom {
    pub to: Option<f64>,
    pub by: Option<f64>,
    pub at: Option<Point>,
}

impl Zoom {
    /// The view zoomed so, within the limits.
    pub fn of(self, camera: Camera, canvas: Size, limits: Limits) -> Camera {
        let zoom = match self.to {
            Some(to) => to,
            None => camera.zoom * self.by.unwrap_or(camera::ZOOM_STEP),
        };
        let middle = Point {
            x: (0.0 + canvas.width) / 2.0,
            y: (0.0 + canvas.height) / 2.0,
        };
        camera::zoomed(camera, zoom, self.at.unwrap_or(middle), limits)
    }
}

/// What a request says beside its name. Each field is read by its own type when it is asked for,
/// not as one shape per rule: serde writes the code of every shape anew, 100 KB of it for these.
pub(crate) struct Said(Map<String, Value>);

impl Said {
    pub(crate) fn read(input: &str) -> Result<Said, String> {
        from_text(input).map(Said).map_err(|why| why.to_string())
    }

    /// A field that must be there.
    pub(crate) fn of<T: DeserializeOwned>(&mut self, field: &str) -> Result<T, String> {
        let value = self
            .0
            .remove(field)
            .ok_or_else(|| format!("`{field}` is missing"))?;
        serde_json::from_value(value).map_err(|why| format!("`{field}`: {why}"))
    }

    /// A field that may be left out, or be null.
    pub(crate) fn maybe<T: DeserializeOwned>(&mut self, field: &str) -> Result<Option<T>, String> {
        if self.has(field) {
            self.of(field).map(Some)
        } else {
            Ok(None)
        }
    }

    fn has(&self, field: &str) -> bool {
        self.0.get(field).is_some_and(|value| !value.is_null())
    }

    pub(crate) fn list<T: DeserializeOwned>(&mut self, field: &str) -> Result<Vec<T>, String> {
        Ok(self.maybe(field)?.unwrap_or_default())
    }

    pub(crate) fn limits(&mut self) -> Result<Limits, String> {
        Ok(Limits {
            min: self.of("min")?,
            max: self.of("max")?,
        })
    }

    pub(crate) fn zoom(&mut self) -> Result<Zoom, String> {
        Ok(Zoom {
            to: self.maybe("to")?,
            by: self.maybe("by")?,
            at: self.maybe("at")?,
        })
    }

    /// A field that is itself said field by field.
    pub(crate) fn within(&mut self, field: &str) -> Result<Said, String> {
        Ok(Said(self.of(field)?))
    }

    /// Whether a field says yes; no where it is left out.
    pub(crate) fn yes(&mut self, field: &str) -> Result<bool, String> {
        Ok(self.maybe(field)?.unwrap_or(false))
    }

    /// `WheelTurn` of js/canvas.ts.
    pub(crate) fn turn(&mut self) -> Result<gesture::Turn, String> {
        let mut turn = self.within("turn")?;
        Ok(gesture::Turn {
            at: turn.of("at")?,
            x: turn.of("x")?,
            y: turn.of("y")?,
            mode: turn.maybe("mode")?.unwrap_or(0),
            ctrl: turn.yes("ctrl")?,
            shift: turn.yes("shift")?,
            zoom_key: turn.yes("zoomKey")?,
            mac: turn.yes("mac")?,
            minimap: turn.yes("minimap")?,
        })
    }

    /// `PressedKey`.
    pub(crate) fn press(&mut self) -> Result<keys::Press, String> {
        let mut press = self.within("press")?;
        Ok(keys::Press {
            key: press.of("key")?,
            modified: press.yes("mod")?,
            alt: press.yes("alt")?,
            shift: press.yes("shift")?,
        })
    }

    /// `KeyWhere`, but for the card.
    pub(crate) fn key_place(&mut self) -> Result<keys::Place, String> {
        Ok(keys::Place {
            nowhere: self.yes("nowhere")?,
            field: self.yes("field")?,
            modal: self.yes("modal")?,
            dialog: self.yes("dialog")?,
            line: self.maybe("line")?,
            card: None,
        })
    }

    /// `KeyBefore`: what a session does not know may be left to it.
    pub(crate) fn key_before(&mut self) -> Result<keys::Before, String> {
        Ok(keys::Before {
            picking: self.yes("picking")?,
            typed_ahead: self.yes("typedAhead")?,
            icons: self.yes("icons")?,
            commenting: self.yes("commenting")?,
            playing: self.maybe("playing")?,
            form: self.maybe("form")?,
            arranging: self.yes("arranging")?,
            corner: self.yes("corner")?,
            up: self.yes("up")?,
            comments: self.yes("comments")?,
            locked: self.yes("locked")?,
            past: self.yes("past")?,
            cards: self.maybe("cards")?.unwrap_or(0),
            groupable: self.yes("groupable")?,
            item: self.yes("item")?,
        })
    }

    fn mark_press(&mut self) -> Result<marks::Press, String> {
        let mut press = self.within("press")?;
        Ok(match press.of::<String>("type")?.as_str() {
            "down" => marks::Press::Down {
                key: press.of("key")?,
                code: press.maybe("code")?,
                repeat: press.yes("repeat")?,
                modified: press.yes("mod")?,
            },
            "up" => marks::Press::Up {
                key: press.of("key")?,
                code: press.maybe("code")?,
            },
            "blur" => marks::Press::Blur,
            other => return Err(format!("a key goes down or up, not \"{other}\"")),
        })
    }

    fn around(&mut self) -> Result<Around, String> {
        Ok(Around {
            obstacles: self.of("obstacles")?,
            room: self.of("room")?,
            font: self.of("font")?,
            within: self.maybe("within")?,
        })
    }
}

pub(crate) fn said(answer: impl Serialize) -> String {
    serde_json::to_string(&answer).expect("an answer is JSON")
}

/// `{op, …, widths?, forget?}` → what the rule answers (js/canvas.ts says it of each); `{needs}`
/// where it measures text and lacks the width of a run no font of the core draws; `{error}` for a
/// request that is no rule.
pub fn rule_json(input: &str) -> String {
    ruled(input).unwrap_or_else(|why| {
        json!({ "error": format!("the request is no rule of the canvas: {why}") }).to_string()
    })
}

fn ruled(input: &str) -> Result<String, String> {
    let mut asked = Said::read(input)?;
    let op: String = asked.of("op")?;
    // The one a page asks; the others are of a client without the web's code, and with them came the
    // reader of all they are asked with.
    if op == "edgePan" {
        return Ok(said(camera::edge_pan(asked.of("at")?, asked.of("canvas")?)));
    }
    if cfg!(not(feature = "full")) {
        return Err(format!("no rule is called \"{op}\" in this build"));
    }
    let widths = asked.list("widths")?;
    let forget = asked.maybe("forget")?.unwrap_or(false);
    let (answer, needs) =
        crate::text::ask::measured(&widths, forget, |measure| rule(&op, &mut asked, measure))?;
    if needs.is_empty() {
        answer
    } else {
        Ok(crate::text::ask::needs_json(needs))
    }
}

/// What a key does, as `KeyAnswered` has it.
pub(crate) fn key_answer((deed, taken): keys::Answer) -> String {
    said(match deed {
        Some(deed) => json!({ "deed": deed, "taken": taken }),
        None => json!({ "taken": taken }),
    })
}

/// Of each box, what `rule` says.
fn each<T: Serialize>(boxes: Vec<Rect>, rule: impl Fn(&Rect) -> T) -> String {
    said(boxes.iter().map(rule).collect::<Vec<T>>())
}

fn rule(op: &str, o: &mut Said, measure: &Measure) -> Result<String, String> {
    Ok(match op {
        "constants" => said(json!({
            "titleRoom": fit::TITLE_ROOM,
            "toolbarHeight": fit::TOOLBAR_HEIGHT,
            "minZoom": fit::MIN_ZOOM,
            "minZoomNarrow": fit::MIN_ZOOM_NARROW,
            "maxZoom": camera::MAX_ZOOM,
            "readableZoom": fit::readable_zoom(),
            "zoomStep": camera::ZOOM_STEP,
            "said": camera::SAID,
            "grid": crate::session::places::SNAP_GRID,
            "smallest": resize::SMALLEST,
        })),
        "bottom" => {
            let width = o.of("width")?;
            said(
                json!({ "toolbar": fit::toolbar_room(width), "covered": fit::covered_strip(width) }),
            )
        }
        "placeFit" => said(fit::place_fit(
            &o.list("cards")?,
            o.of("canvas")?,
            &o.of("room")?,
            &o.list("beyond")?,
        )),
        "viewShowing" => said(camera::view_showing(
            &o.list("cards")?,
            o.of("canvas")?,
            &o.of("room")?,
            &o.list("frames")?,
            &o.list("labels")?,
            o.maybe("drawn")?,
        )),
        "near" => said(camera::near(
            &o.list("boxes")?,
            o.of("canvas")?,
            o.of::<Padding>("padding")?,
            o.limits()?,
        )),
        "nearestThatWay" => said(cards::nearest_that_way(
            &o.of("from")?,
            &o.list("cards")?,
            o.of("direction")?,
        )),
        "rovingCard" => said(cards::roving_card(
            &o.list("cards")?,
            o.maybe::<String>("current")?.as_deref(),
        )),
        "alongToolbar" => {
            let order = cards::toolbar_order(&o.list("buttons")?);
            let to = cards::along_toolbar(&order, o.maybe("at")?, &o.of::<String>("key")?);
            said(json!({ "order": order, "to": to }))
        }
        "focusOf" => {
            let (cards, selected) = (o.list::<String>("cards")?, o.list::<String>("selected")?);
            let lines: Vec<Line> = o.list("lines")?;
            let attached: Record<String> = o.maybe("attached")?.unwrap_or_default();
            let played: Option<Line> = o.maybe("played")?;
            said(focus::focus_of(
                cards.iter().map(String::as_str),
                &selected,
                &lines,
                &attached,
                played.as_ref(),
            ))
        }
        "leavingWith" => said(focus::leaving_with(
            &o.list("cards")?,
            &o.of::<String>("id")?,
        )),
        "movingWith" => said(focus::moving_with(
            &o.list("cards")?,
            &o.of::<String>("id")?,
        )),
        "bandTakes" => {
            let cards: Vec<cards::CardOf> = o.list("cards")?;
            said(cards::band_takes(
                cards.iter().map(|card| (card.id.as_str(), card.at())),
                o.of("band")?,
                o.of("camera")?,
            ))
        }
        "bandBox" => said(cards::band_box(
            o.of("start")?,
            o.of("to")?,
            o.of("camera")?,
        )),
        "groupTakes" => said(cards::group_takes(
            &o.list("groups")?,
            &o.of::<String>("id")?,
            &o.list("selected")?,
            o.of("besides")?,
        )),
        "pressed" => said(cards::pressed(
            &o.list("selected")?,
            &o.of::<String>("id")?,
            o.of("several")?,
        )),
        "sizes" => said(camera::sizes(o.of("zoom")?)),
        "shortLabel" => said(labels::short_label(&o.of::<String>("text")?)),
        "farLabels" => said(labels::far_labels(
            measure,
            &o.list("labels")?,
            &o.around()?,
        )),
        "litLabels" => said(labels::lit_labels(
            measure,
            &o.list("labels")?,
            &o.around()?,
        )),
        "outOfTheWay" => said(labels::out_of_the_way(measure, o.of("far")?, &o.of("lit")?)),
        "pointedLabel" => said(labels::pointed_label(
            measure,
            &o.of("label")?,
            &o.list("lines")?,
            &o.around()?,
            &o.list("taken")?,
        )),
        "boxOfPlace" => said(labels::box_of_place(
            measure,
            &o.of("place")?,
            o.of("font")?,
        )),
        "placeBeside" => said(bar::place_beside(&bar::Beside {
            card: o.of("card")?,
            size: o.of("size")?,
            cards: o.list("cards")?,
            labels: o.list("labels")?,
            own: o.list("own")?,
            tools: o.maybe("tools")?,
            panels: o.list("panels")?,
            room: o.of("room")?,
        })),
        "placeDocked" => said(bar::place_docked(&bar::Docked {
            card: o.of("card")?,
            size: o.of("size")?,
            names: o.list("names")?,
            tools: o.maybe("tools")?,
            covers: o.list("covers")?,
            room: o.of("room")?,
        })),
        "zoomed" => said(o.zoom()?.of(o.of("camera")?, o.of("canvas")?, o.limits()?)),
        "panned" => said(camera::panned(o.of("camera")?, o.of("by")?)),
        "centred" => said(camera::centred(
            o.of("camera")?,
            &o.of("box")?,
            o.of("canvas")?,
        )),
        "inSight" => {
            let (camera, canvas) = (o.of("camera")?, o.of("canvas")?);
            let (corner, framed) = (o.maybe("corner")?, o.maybe("framed")?.unwrap_or(false));
            each(o.list("boxes")?, |b| {
                camera::in_sight(b, camera, canvas, corner, framed)
            })
        }
        "underKey" => {
            let (camera, canvas, key) = (o.of("camera")?, o.of("canvas")?, o.of("key")?);
            each(o.list("boxes")?, |b| {
                camera::under_key(b, camera, canvas, key)
            })
        }
        "onCanvas" => {
            let camera = o.of("camera")?;
            each(o.list("boxes")?, |b| camera::on_canvas(b, camera))
        }
        "panelsOver" => {
            let camera = o.of("camera")?;
            each(o.list("panels")?, |b| camera::panel_over(b, camera))
        }
        "partShown" => said(camera::part_shown(o.of("camera")?, o.of("canvas")?)),
        "sameView" => said(camera::same_view(o.of("a")?, o.of("b")?)),
        "minimapScale" => {
            let (camera, canvas) = (o.of("camera")?, o.of("canvas")?);
            said(camera::minimap_scale(
                &o.list("cards")?,
                camera,
                canvas,
                o.of("map")?,
            ))
        }
        "minimapDragged" => {
            let (camera, canvas) = (o.of("camera")?, o.of("canvas")?);
            let scale = camera::minimap_scale(&o.list("cards")?, camera, canvas, o.of("map")?);
            said(camera::minimap_dragged(camera, o.of("by")?, scale))
        }
        "pulledBox" => said(resize::pulled_box(
            o.of("was")?,
            o.of("grip")?,
            o.of("from")?,
            o.of("to")?,
        )),
        "minimapOf" => said(camera::minimap_of(MinimapAsked {
            cards: o.of("cards")?,
            corner_taken: o.of("cornerTaken")?,
            own_list: o.of("ownList")?,
            marks: o.of("marks")?,
            fits: o.of("fits")?,
        })),
        "placeFloating" => said(place::place_floating(
            o.of("what")?,
            o.of("at")?,
            o.of("window")?,
        )),
        "placeRing" => said(place::place_ring(
            o.of("count")?,
            o.of("at")?,
            o.of("window")?,
        )),
        "placeForm" => said(place::place_form(&place::Form {
            at: o.of("at")?,
            across: o.of("across")?,
            above: o.yes("above")?,
            size: o.of("size")?,
            ends: &o.list("ends")?,
            cards: &o.list("cards")?,
            room: o.of("room")?,
            panels: &o.list("panels")?,
        })),
        "placeLineForm" => said(place::place_line_form(&place::LineForm {
            label: o.of("label")?,
            route: o.list("route")?,
            form: o.of("form")?,
            ends: o.list("ends")?,
            camera: o.of("camera")?,
            room: o.of("room")?,
            panels: o.list("panels")?,
            cards: o.list("cards")?,
        })),
        "cardFormRoom" => said(place::card_form_room(
            o.of("at")?,
            o.of("width")?,
            o.of("canvas")?,
            o.maybe("toolbar")?,
        )),
        "toolsBelow" => said(place::tools_below(&o.of("card")?, &o.list("panels")?)),
        "liftClearOf" => said(place::lift_clear_of(
            &o.list("cards")?,
            &o.of("cover")?,
            o.of("top")?,
            o.of("gap")?,
        )),
        "placeInSight" => {
            let asked = place::InSight {
                usual: o.of("usual")?,
                size: o.of("size")?,
                cards: o.list("cards")?,
                gap: o.of("gap")?,
                camera: o.of("camera")?,
                room: o.of("room")?,
                panels: o.list("panels")?,
                grid: o.of("grid")?,
                around: o.maybe("around")?.unwrap_or_default(),
                beyond: o.yes("beyond")?,
            };
            said(place::place_in_sight(&asked, |_| true))
        }
        "placeBar" => {
            let placed = bar::place_bar(&bar::BarAsked {
                card: o.of("card")?,
                size: o.of("size")?,
                plain: o.of("plain")?,
                words: o.of("words")?,
                saying: o.of("saying")?,
                fine: o.of("fine")?,
                cards: o.list("cards")?,
                labels: o.list("labels")?,
                own: o.list("own")?,
                tools: o.maybe("tools")?,
                panels: o.list("panels")?,
                room: o.of("room")?,
                names: o.maybe("names")?,
            });
            placed.map_or_else(|| said(json!({ "names": "wanted" })), said)
        }
        "barTakesRow" => said(bar::bar_takes_row(
            o.of("narrow")?,
            o.of("width")?,
            o.of("forming")?,
        )),
        "placeInRow" => said(bar::place_in_row(
            o.of("need")?,
            &o.of("tools")?,
            &o.of("room")?,
        )),
        "toolbarLeft" => said(bar::toolbar_left(
            o.of("width")?,
            o.of("room")?,
            o.maybe("zoom")?,
        )),
        "wheeled" => said(gesture::wheeled(
            o.of("camera")?,
            &o.turn()?,
            o.of("canvas")?,
            o.limits()?,
        )),
        "touched" => {
            let (camera, hand) = gesture::touched(
                o.of("camera")?,
                o.maybe("hand")?,
                o.of("what")?,
                &o.list("fingers")?,
                o.limits()?,
            );
            said(match hand {
                Some(hand) => json!({ "camera": camera, "hand": hand }),
                None => json!({ "camera": camera }),
            })
        }
        "isDoubleTap" => said(gesture::is_double_tap(o.maybe("before")?, o.of("now")?)),
        "markAt" => said(marks::mark_at(o.of("camera")?, o.of("canvas")?)),
        "lookAt" => said(marks::look_at(o.of("mark")?, o.of("canvas")?)),
        "markKey" => {
            let (state, action) = marks::mark_key(o.of("state")?, &o.mark_press()?);
            said(match action {
                Some(action) => json!({ "state": state, "action": action }),
                None => json!({ "state": state }),
            })
        }
        "marksOf" => {
            let kept: Option<Value> = o.maybe("kept")?;
            let marks = marks::marks_of(&kept.unwrap_or_default());
            said(marks.into_iter().collect::<Vec<_>>())
        }
        "markWords" => said(match (o.maybe("set")?, o.maybe("missing")?) {
            (Some(mark), _) => marks::set_words(mark),
            (None, Some(mark)) => marks::missing_words(mark),
            (None, None) => marks::lit_words(&o.list("numbers")?),
        }),
        "keyPressed" => {
            let press = o.press()?;
            let mut at = o.within("where")?;
            let mut place = at.key_place()?;
            if at.has("card") {
                let mut card = at.within("card")?;
                place.card = Some((card.of("id")?, card.of("opens")?));
            }
            key_answer(keys::key_pressed(
                &press,
                &place,
                &o.within("before")?.key_before()?,
            ))
        }
        "keyOnCard" => said(keys::key_on_card(
            &o.press()?,
            keys::OnCard {
                on: o.of("on")?,
                last: o.of("last")?,
                bar: o.of("bar")?,
                playing: o.of("playing")?,
            },
        )),
        "keyOnLine" => said(keys::key_on_line(&o.press()?, o.of("at")?, o.of("count")?)),
        "lineToEnter" => said(keys::line_to_enter(
            &o.list::<String>("lines")?,
            o.maybe::<String>("last")?.as_deref(),
            o.of("forward")?,
        )),
        "keyInBar" => said(keys::key_in_bar(&o.press()?)),
        other => return Err(format!("no rule is called \"{other}\"")),
    })
}

#[cfg(test)]
mod tests {
    use super::rule_json;

    #[test]
    fn a_request_that_is_no_rule_says_what_is_wrong_and_what_no_canvas_has_is_answered() {
        let wrong = |request: &str| rule_json(request);
        assert!(wrong("[").contains("is no rule of the canvas"));
        assert!(wrong("{}").contains("`op` is missing"));
        assert!(wrong(r#"{"op":"paint"}"#).contains(r#"no rule is called \"paint\""#));
        assert!(wrong(r#"{"op":"sizes","zoom":"near"}"#).contains("`zoom`: invalid type"));
        let huge = r#"{"op":"placeBeside","card":{"x":0,"y":0,"width":1e9,"height":10},"size":{"width":200,"height":40},"room":{"width":900,"height":700}}"#;
        assert!(rule_json(huge).starts_with(r#"{"x":"#));
    }

    /// 500 cards fit in some 10 ms: the places tried are no more for more cards.
    #[test]
    fn a_fit_of_more_cards_tries_no_more_places() {
        crate::work::tests::assert_grows_along(125, |count| {
            // No two in line, so that each is places of its own to try.
            let cards: Vec<_> = (0..count)
                .map(|i| {
                    let (x, y) = (i % 25 * 300 + i * 7 % 60, i / 25 * 220 + i * 11 % 60);
                    serde_json::json!({ "x": x, "y": y, "width": 220, "height": 120 })
                })
                .collect();
            [(1280, 800), (390, 700)]
                .map(|(width, height)| {
                    let request = serde_json::json!({
                        "op": "placeFit", "cards": cards, "canvas": { "width": width, "height": height },
                        "room": {
                            "key": { "width": 210, "height": 180 },
                            "corner": { "width": 280, "height": 220 },
                            "focus": (0..40).collect::<Vec<_>>(),
                        },
                    })
                    .to_string();
                    let mut fit = String::new();
                    let work = crate::work::tests::work_of(|| fit = rule_json(&request));
                    assert!(fit.ends_with(r#""whole":false}"#), "{fit}");
                    work
                })
                .iter()
                .sum()
        });
    }

    /// Each place tried for a label was held against every card, every piece of a line and every label
    /// of the diagram: with 2,000 cards the labels of the whole view took more than half a second.
    #[test]
    fn the_labels_far_out_are_placed_by_what_is_near_them() {
        let point = |x: usize, y: usize| serde_json::json!({ "x": x, "y": y });
        for font in [16, 30] {
            crate::work::tests::assert_grows_along(100, |count| {
                let corner = |i: usize| (i % 10 * 340, i / 10 * 240);
                let cards: Vec<_> = (0..count)
                    .map(|i| {
                        let (x, y) = corner(i);
                        serde_json::json!({ "x": x, "y": y, "width": 220, "height": 120 })
                    })
                    .collect();
                // To the card on the right, where a label has room at 16 px, and to the one below.
                let labels: Vec<_> = (0..count)
                    .flat_map(|i| {
                        let (x, y) = corner(i);
                        let across = [point(x + 220, y + 60), point(x + 340, y + 60)];
                        let down = [point(x + 110, y + 120), point(x + 110, y + 240)];
                        let right = (i % 10 < 9).then_some((across, point(x + 280, y + 60)));
                        let below = (i + 10 < count).then_some((down, point(x + 110, y + 180)));
                        [right, below].into_iter().flatten()
                    })
                    .enumerate()
                    .map(|(i, (route, at))| serde_json::json!({ "id": format!("line{i}"), "text": "Asks", "route": route, "at": at }))
                    .collect();
                let request = serde_json::json!({
                    "op": "farLabels", "labels": labels, "obstacles": cards, "font": font,
                    "room": { "x": 0, "y": 0, "width": 3400, "height": count / 10 * 240 },
                })
                .to_string();
                let mut placed = String::new();
                let work = crate::work::tests::work_of(|| placed = rule_json(&request));
                assert!(placed.contains("line0"), "{placed}");
                work
            });
        }
    }

    /// A diagram too large to be shown whole looks the same with its labels and without: the part of
    /// it that reads was looked for twice at every fit (#105).
    #[test]
    fn the_part_that_reads_is_looked_for_once_whether_labels_wait_or_not() {
        let cards: Vec<_> = (0..400)
            .map(|i| serde_json::json!({ "x": i % 20 * 320, "y": i / 20 * 240, "width": 220, "height": 110 }))
            .collect();
        let fit = |labels: serde_json::Value| {
            let request = serde_json::json!({
                "op": "viewShowing", "cards": cards, "canvas": { "width": 1280, "height": 752 },
                "room": {}, "frames": [], "labels": labels, "drawn": false,
            })
            .to_string();
            let mut fit = String::new();
            let work = crate::work::tests::work_of(|| fit = rule_json(&request));
            assert!(fit.ends_with(r#""whole":false}"#), "{fit}");
            (fit, work)
        };
        let label = serde_json::json!([{ "x": 7000, "y": 0, "width": 100, "height": 22 }]);
        let (bare, waiting) = (fit(serde_json::json!([])), fit(label));
        assert_eq!(bare.0, waiting.0);
        assert!(2 * waiting.1 < 3 * bare.1, "{} for {}", waiting.1, bare.1);
    }

    #[test]
    fn a_fit_of_no_card_and_of_one_as_large_as_nothing_answers() {
        let fit = |cards: &str| {
            rule_json(&format!(
                r#"{{"op":"placeFit","cards":{cards},"canvas":{{"width":0,"height":0}},"room":{{}}}}"#
            ))
        };
        assert_eq!(fit("[]"), r#"{"x":0.0,"y":0.0,"zoom":1.0,"whole":true}"#);
        let point = fit(r#"[{"x":0,"y":0,"width":0,"height":0}]"#);
        assert!(point.ends_with(r#""whole":false}"#), "{point}");
    }
}
