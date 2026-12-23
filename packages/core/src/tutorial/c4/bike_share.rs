//! Finding and making the boxes and lines of the example in a workspace (apps/web
//! `tutorials/c4/bikeShare.ts`): by kind and loose name, in the box they belong in, so a box the
//! learner named "ride platform" is still Ride Platform.

use std::collections::HashSet;
use std::rc::Rc;

use serde_json::{Value, json};

use super::example::{BoxKey, BoxSpec, DecisionKey, Example, LineKey};
use crate::boxes::{self, CARD_GAP, card_size, find_view, object, open_view};
use crate::event::Applied;
use crate::frames::{Rect, card_box};
use crate::js::{length, trim};
use crate::model::{Connection, Point, ROOT_VIEW_ID, View, Workspace};
use crate::opened::{
    ENCLOSING_BOTTOM, ENCLOSING_SIDE, ENCLOSING_TOP, FRAME_BOTTOM, FRAME_GAP, FRAME_SIDE,
    FRAME_TOP, enclosing_of, frame_of, holds,
};
use crate::session::checks::parts::keys_in_order;
use crate::tutorial::course::courses;
use crate::tutorial::matching::{ObjectMatch, Place, find_object, is_vague_label};
use crate::tutorial::plan::{Plan, said, with};

/// The example, as the course file has it. The code of a course runs on a file that was kept only
/// (`course::keep`), so there is one.
pub(crate) fn example() -> Rc<Example> {
    courses().map_or_else(Rc::default, |kept| kept.c4.clone())
}

/// A box of the example (`BOXES[key]`).
pub(crate) fn spec(key: BoxKey) -> Rc<BoxSpec> {
    example().boxes.get(&key).cloned().unwrap_or_default()
}

/// What a line of the example says (`LINES[key].label`).
pub(crate) fn label_of(key: LineKey) -> String {
    let example = example();
    let line = example.lines.get(&key);
    line.map(|line| line.label.clone()).unwrap_or_default()
}

/// The place of a card in the grid, by column and row from 0 (`at`).
pub(crate) fn at(column: f64, row: f64) -> Point {
    Point {
        x: 40.0 + 340.0 * column,
        y: 40.0 + 300.0 * row,
    }
}

/// A place as an event has it.
pub(crate) fn point(at: Point) -> Value {
    json!({ "x": at.x, "y": at.y })
}

/// The view inside a box: its first one (`inside`).
pub(crate) fn inside(id: &str) -> String {
    format!("inside-{id}")
}

/// `matchOf`: how a box of the example is known in a workspace.
pub(crate) fn match_of(key: BoxKey) -> ObjectMatch {
    let of = spec(key);
    ObjectMatch {
        kind: Some(of.kind.clone()),
        names: Some(vec![of.name.clone()]),
        parent: Some(match of.within {
            None => Place::Top,
            Some(parent) => Place::In(Box::new(match_of(parent))),
        }),
    }
}

/// `boxId`: the id of a box of the example in a workspace.
pub(crate) fn box_id(ws: &Workspace, key: BoxKey) -> Option<String> {
    find_object(ws, &match_of(key)).map(|found| found.id.clone())
}

/// `namedView`: an added view of the Overview by its name, a deployment environment.
pub(crate) fn named_view<'w>(ws: &'w Workspace, name: &str) -> Option<&'w View> {
    ws.views.iter().map(|v| &**v).find(|v| {
        v.scope.is_none()
            && v.name.as_deref() == Some(name)
            && v.flow.is_none()
            && v.context.is_none()
            && v.interaction.is_none()
    })
}

/// `opened`: a view as it is opened, brought up to date.
pub(crate) fn opened(ws: &Workspace, view: &str) -> Applied<Option<View>> {
    Ok(find_view(open_view(ws, view)?.as_ref(), view).cloned())
}

/// `shownOn`: whether a box has a card on a view, as the view is when it is opened.
pub(crate) fn shown_on(ws: &Workspace, view: &str, id: &str) -> Applied<bool> {
    let opened = open_view(ws, view)?;
    Ok(find_view(&opened, view).is_some_and(|v| v.positions.contains_key(id)))
}

/// Where a box's card stands on a view, as the view is opened (`placeOn`).
pub(crate) fn place_on(ws: &Workspace, view: &str, id: &str) -> Applied<Option<Point>> {
    let opened = open_view(ws, view)?;
    Ok(find_view(&opened, view).and_then(|v| v.positions.get(id).copied()))
}

/// The change that puts a box on a view, at a place or where the model finds one.
pub(crate) fn put(plan: &mut Plan, view: &str, id: &str, at: Option<Point>) -> Applied<()> {
    plan.act(with(
        json!({ "type": "objectPlaced", "view": view, "object": id }),
        "at",
        at.map(point),
    ))
}

/// The change that moves one card.
pub(crate) fn move_card(plan: &mut Plan, view: &str, id: &str, to: Point) -> Applied<()> {
    plan.act(json!({
        "type": "objectsMoved", "view": view, "moves": [{ "object": id, "to": point(to) }],
    }))
}

/// `ensureNamedView`: an added view of the Overview, made when it is not there; its id.
pub(crate) fn ensure_named_view(plan: &mut Plan, name: &str) -> Applied<String> {
    if let Some(there) = named_view(&plan.state, name) {
        return Ok(there.id.clone());
    }
    plan.act(json!({ "type": "viewAdded", "view": ROOT_VIEW_ID, "name": name, "copy": false }))?;
    named_view(&plan.state, name)
        .map(|made| made.id.clone())
        .ok_or_else(|| boxes::unported("a view of the Overview that could not be made"))
}

/// `homeView`: the view a box of the example is made on.
fn home_view(plan: &mut Plan, of: &BoxSpec) -> Applied<Option<String>> {
    if let Some(parent) = of.within {
        return Ok(ensure_box(plan, parent)?.map(|parent| inside(&parent)));
    }
    Ok(Some(match &of.on {
        None => ROOT_VIEW_ID.to_string(),
        Some(name) => ensure_named_view(plan, name)?,
    }))
}

/// `ensureBox`: a box of the example, made where it belongs with its words and at its place when
/// it is not there (and the boxes it stands in first); what it lacks of its words is given. Its
/// id; none when it cannot be made.
pub(crate) fn ensure_box(plan: &mut Plan, key: BoxKey) -> Applied<Option<String>> {
    let of = spec(key);
    let Some(view) = home_view(plan, &of)? else {
        return Ok(None);
    };
    let Some(found) = box_id(&plan.state, key) else {
        return make_box(plan, &of, &view);
    };
    if !shown_on(&plan.state, &view, &found)? {
        put(plan, &view, &found, Some(of.at))?;
    }
    let Some(there) = object(&plan.state, &found) else {
        return Ok(Some(found));
    };
    let mut lacking = json!({});
    if !said(there.description.as_ref()) {
        lacking = with(lacking, "description", Some(of.description.as_str()));
    }
    if !said(there.technology.as_ref()) {
        lacking = with(lacking, "technology", of.technology.as_deref());
    }
    if of.external && there.external != Some(true) {
        lacking = with(lacking, "external", Some(true));
    }
    if there.instances.is_none() {
        lacking = with(lacking, "instances", of.instances.as_deref());
    }
    if lacking.as_object().is_some_and(|given| !given.is_empty()) {
        let name = there.name.clone();
        plan.act(
            json!({ "type": "objectEdited", "object": found, "name": name, "details": lacking }),
        )?;
    }
    Ok(Some(found))
}

/// The box of the example made on a view, and its card put at its place there.
fn make_box(plan: &mut Plan, of: &BoxSpec, view: &str) -> Applied<Option<String>> {
    let mut details = json!({ "description": of.description });
    details = with(details, "technology", of.technology.as_deref());
    details = with(details, "external", of.external.then_some(true));
    details = with(details, "shape", of.shape.as_deref());
    details = with(details, "instances", of.instances.as_deref());
    details = with(details, "uml", of.uml.clone());
    let made = plan.add(with(
        json!({
            "type": "objectAdded", "view": view, "kind": of.kind, "name": of.name,
            "details": details, "at": point(of.at),
        }),
        "size",
        of.size
            .map(|size| json!({ "width": size.width, "height": size.height })),
    ))?;
    let Some(made) = made else {
        return Ok(None);
    };
    // Where the model put it when the place was not free as it was added: moved there, when it is now.
    let on = opened(&plan.state, view)?;
    let now = on.as_ref().and_then(|v| v.positions.get(&made).copied());
    if let (Some(on), Some(now)) = (on, now)
        && now != of.at
    {
        // A card the view put around a smaller frame may stand there: out of the way first.
        let size = card_size(&on, &made);
        if view != ROOT_VIEW_ID {
            let wanted = Rect {
                x: of.at.x,
                y: of.at.y,
                width: size.width,
                height: size.height,
            };
            clear_around(plan, view, Some(wanted))?;
        }
        move_card(plan, view, &made, of.at)?;
    }
    Ok(Some(made))
}

/// `show`: puts a box of the example on a view at a place, when it has no card there yet.
pub(crate) fn show(plan: &mut Plan, view: &str, key: BoxKey, at: Point) -> Applied<()> {
    if let Some(id) = ensure_box(plan, key)?
        && !shown_on(&plan.state, view, &id)?
    {
        put(plan, view, &id, Some(at))?;
    }
    Ok(())
}

/// The first line from one box to another, either of which may not be there.
pub(crate) fn line_of<'w>(
    ws: &'w Workspace,
    from: Option<&str>,
    to: Option<&str>,
) -> Option<&'w Connection> {
    crate::tutorial::plan::line_between(ws, from?, to?)
}

/// `lineId`: the id of a line of the example in a workspace: the first from its one end to its
/// other.
pub(crate) fn line_id(ws: &Workspace, key: LineKey) -> Option<String> {
    let example = example();
    let line = example.lines.get(&key)?;
    let (from, to) = (box_id(ws, line.from), box_id(ws, line.to));
    line_of(ws, from.as_deref(), to.as_deref()).map(|found| found.id.clone())
}

/// `ensureLine`: a line of the example, made on its view when it is not there (its ends first,
/// and put on that view), labelled when its label is missing or says nothing, given the technology
/// and the line's style it lacks. Its id.
pub(crate) fn ensure_line(plan: &mut Plan, key: LineKey) -> Applied<Option<String>> {
    let Some(line) = example().lines.get(&key).cloned() else {
        return Ok(None);
    };
    let from = ensure_box(plan, line.from)?;
    let to = ensure_box(plan, line.to)?;
    let (Some(from), Some(to)) = (from, to) else {
        return Ok(None);
    };
    let there = plan.line(&from, &to).cloned();
    let found = if let Some(there) = there {
        let label = trim(there.label.as_deref().unwrap_or_default());
        let label_ok = !label.is_empty() && !is_vague_label(label);
        let lacks = line
            .technology
            .as_deref()
            .filter(|_| !said(there.technology.as_ref()));
        if !label_ok || lacks.is_some() {
            let label = if label_ok { label } else { &line.label };
            plan.act(with(
                json!({ "type": "connectionLabelled", "connection": there.id, "label": label }),
                "technology",
                lacks,
            ))?;
        }
        there
    } else {
        let owner = match line.on {
            None => None,
            Some(on) => ensure_box(plan, on)?,
        };
        let view = owner.map_or_else(|| ROOT_VIEW_ID.to_string(), |owner| inside(&owner));
        for end in [&from, &to] {
            if !shown_on(&plan.state, &view, end)? {
                put(plan, &view, end, None)?;
            }
        }
        let drawn = json!({
            "type": "connected", "view": view, "from": from, "to": to, "label": line.label,
        });
        let drawn = with(drawn, "technology", line.technology.as_deref());
        plan.act(with(drawn, "uml", line.uml.clone()))?;
        let Some(made) = plan.line(&from, &to).cloned() else {
            return Ok(None);
        };
        made
    };
    if line.line.is_some() && found.line != line.line {
        plan.act(json!({ "type": "connectionLined", "connection": found.id, "line": line.line }))?;
    }
    Ok(Some(found.id))
}

/// `boxes` of parts.ts: each of these boxes, there.
pub(crate) fn ensure_boxes(plan: &mut Plan, keys: &[BoxKey]) -> Applied<()> {
    for key in keys {
        ensure_box(plan, *key)?;
    }
    Ok(())
}

/// `lines` of parts.ts: each of these lines, there.
pub(crate) fn ensure_lines(plan: &mut Plan, keys: &[LineKey]) -> Applied<()> {
    for key in keys {
        ensure_line(plan, *key)?;
    }
    Ok(())
}

/// `deploy`: deploys a container or software system of the example in a deployment node of it
/// (J83), its card at a place there.
pub(crate) fn deploy(plan: &mut Plan, node: BoxKey, key: BoxKey, at: Option<Point>) -> Applied<()> {
    let node = ensure_box(plan, node)?;
    let id = ensure_box(plan, key)?;
    let (Some(node), Some(id)) = (node, id) else {
        return Ok(());
    };
    let view = inside(&node);
    let there = opened(&plan.state, &view)?
        .and_then(|v| v.deployed)
        .is_some_and(|deployed| deployed.contains(&id));
    if there {
        Ok(())
    } else {
        put(plan, &view, &id, at)
    }
}

/// `frame`: puts boxes of the example in a frame on a view, unless a frame of that name holds them
/// all.
pub(crate) fn frame(
    plan: &mut Plan,
    view: &str,
    keys: &[BoxKey],
    name: &str,
    what: &str,
) -> Applied<()> {
    let mut ids = Vec::new();
    for key in keys {
        ids.extend(ensure_box(plan, *key)?);
    }
    let held = opened(&plan.state, view)?
        .and_then(|v| v.groups)
        .and_then(|groups| groups.into_iter().find(|g| g.name == name))
        .is_some_and(|group| ids.iter().all(|id| group.members.contains(id)));
    if held {
        return Ok(());
    }
    plan.act(
        json!({ "type": "cardsGrouped", "view": view, "objects": ids, "name": name, "what": what }),
    )
}

/// `ensureDecision`: records a decision of the course, unless one of its title is there.
pub(crate) fn ensure_decision(plan: &mut Plan, key: DecisionKey) -> Applied<()> {
    let Some(said) = example().decisions.get(&key).cloned() else {
        return Ok(());
    };
    let mut there = plan.state.decisions.iter().flatten();
    if there.any(|d| d.title == said.title) {
        return Ok(());
    }
    let mut ids = Vec::new();
    for key in &said.boxes {
        ids.extend(ensure_box(plan, *key)?);
    }
    plan.act(json!({
        "type": "decisionAdded", "title": said.title, "date": said.date, "status": "accepted",
        "context": said.context, "decision": said.decision, "consequences": said.consequences,
        "boxes": ids,
    }))
}

/// `asDevice`: a box of the example drawn in the Device shape, when it is not yet.
pub(crate) fn as_device(plan: &mut Plan, key: BoxKey) -> Applied<()> {
    let id = ensure_box(plan, key)?;
    let Some(there) = id.and_then(|id| object(&plan.state, &id)) else {
        return Ok(());
    };
    if there.shape.as_deref() == Some("device") {
        return Ok(());
    }
    let change = json!({
        "type": "objectEdited", "object": there.id, "name": there.name,
        "details": { "shape": "device" },
    });
    plan.act(change)
}

fn overlaps(a: &Rect, b: &Rect, gap: f64) -> bool {
    a.x < b.x + b.width + gap
        && b.x < a.x + a.width + gap
        && a.y < b.y + b.height + gap
        && b.y < a.y + a.height + gap
}

/// `labelledFrame`: the frame of the box a view is inside as the editor draws it: around its
/// cards, and around the label of each line between two of them. The editor's layout engine puts a
/// label beside its line, on a side it picks, so the label is taken as lying on either side of the
/// line's middle. Its width is 7 pixels a letter, with the label's padding.
fn labelled_frame(ws: &Workspace, view: &View) -> Option<Rect> {
    view.scope.as_ref()?;
    let held: HashSet<&str> = view
        .positions
        .keys()
        .map(String::as_str)
        .filter(|id| holds(ws, view, id))
        .collect();
    let mut boxes = vec![frame_of(ws, view)];
    for line in &ws.model.connections {
        if !held.contains(line.from.as_str())
            || !held.contains(line.to.as_str())
            || line.from == line.to
        {
            continue;
        }
        let label = line.label.clone().filter(|label| !label.is_empty());
        let technology = line.technology.as_ref().filter(|t| !t.is_empty());
        let words: Vec<String> = label
            .into_iter()
            .chain(technology.map(|t| format!("[{t}]")))
            .collect();
        let words = words.join(" ");
        if words.is_empty() {
            continue;
        }
        let (a, b) = (card_box(view, &line.from), card_box(view, &line.to));
        let middle = Point {
            x: (a.x + a.width / 2.0 + b.x + b.width / 2.0) / 2.0,
            y: (a.y + a.height / 2.0 + b.y + b.height / 2.0) / 2.0,
        };
        let (width, height) = (length(&words) as f64 * 7.0 + 12.0, 22.0);
        boxes.push(Rect {
            x: middle.x - width - 4.0 - FRAME_SIDE,
            y: middle.y - height - 4.0 - FRAME_TOP,
            width: 2.0 * (width + 4.0 + FRAME_SIDE),
            height: 2.0 * (height + 4.0) + FRAME_TOP + FRAME_BOTTOM,
        });
    }
    Some(Rect::around(&boxes, 0.0, 0.0, 0.0))
}

/// `clearOfFrames`: cards around the frame of an opened box that its parts grew over, moved clear
/// of it. Each card closer to the frame than the view puts its neighbours goes to the row above
/// the frame or under it, whichever side it stood on, at the first free place from where it was.
/// Nothing changes where all is clear.
pub(crate) fn clear_of_frames(plan: &mut Plan) -> Applied<()> {
    let ids: Vec<String> = plan.state.views.iter().map(|v| v.id.clone()).collect();
    for id in ids {
        let opens = find_view(&plan.state, &id)
            .is_some_and(|v| v.scope.is_some() && v.flow.is_none() && v.interaction.is_none());
        if opens {
            clear_around(plan, &id, None)?;
        }
    }
    Ok(())
}

/// `clearAround`: moves the cards of a view that its box does not hold out of the way of its
/// frame, and of a place a part is wanted at; then those that are no other part of the box around
/// either out of the way of its boundary (J96).
fn clear_around(plan: &mut Plan, id: &str, also: Option<Rect>) -> Applied<()> {
    clear_of(plan, id, false, also)?;
    clear_of(plan, id, true, None)
}

/// `clearOf`: moves cards out of the way of the frame of a view's box, or of the boundary around
/// it.
fn clear_of(plan: &mut Plan, id: &str, boundary: bool, also: Option<Rect>) -> Applied<()> {
    let ws = open_view(&plan.state, id)?;
    let Some(view) = find_view(&ws, id) else {
        return Ok(());
    };
    let Some(own) = labelled_frame(&ws, view) else {
        return Ok(());
    };
    let (members, zone) = if boundary {
        let Some((_, members)) = enclosing_of(&ws, view) else {
            return Ok(());
        };
        let mut all = vec![own];
        all.extend(members.iter().map(|card| card_box(view, card)));
        let zone = Rect::around(&all, ENCLOSING_SIDE, ENCLOSING_TOP, ENCLOSING_BOTTOM);
        (members, zone)
    } else {
        (Vec::new(), own)
    };
    let frame = also.map_or(zone, |also| Rect::around(&[zone, also], 0.0, 0.0, 0.0));
    let middle = frame.y + frame.height / 2.0;
    let side = |card: &str| {
        let of = card_box(view, card);
        of.y + of.height / 2.0 - middle
    };
    let cards = keys_in_order(&view.positions);
    // The outermost first, so that each goes to a place the others have left.
    let mut in_the_way: Vec<&str> = cards
        .iter()
        .copied()
        .filter(|card| {
            overlaps(&card_box(view, card), &frame, FRAME_GAP)
                && !members.iter().any(|member| member == card)
                && !boxes::is_attached(view, card)
                && !holds(&ws, view, card)
        })
        .collect();
    in_the_way.sort_by(|a, b| side(b).abs().total_cmp(&side(a).abs()));
    if in_the_way.is_empty() {
        return Ok(());
    }
    let mut taken: Vec<Rect> = cards
        .iter()
        .filter(|card| !in_the_way.contains(card))
        .map(|card| card_box(view, card))
        .collect();
    let mut moves = Vec::new();
    for card in in_the_way {
        let was = card_box(view, card);
        let mut spot = was;
        spot.y = if side(card) < 0.0 {
            frame.y - FRAME_GAP - was.height
        } else {
            frame.y + frame.height + FRAME_GAP
        };
        while taken.iter().any(|other| overlaps(other, &spot, CARD_GAP))
            || overlaps(&spot, &frame, FRAME_GAP)
        {
            // So far out that a step is lost in the number: the reference never ends there.
            if spot.x + 340.0 == spot.x {
                return Err(boxes::unported("a card too far out to be moved clear"));
            }
            spot.x += 340.0;
        }
        taken.push(spot);
        moves.push(json!({ "object": card, "to": point(spot.at()) }));
    }
    drop(ws);
    plan.act(json!({ "type": "objectsMoved", "view": id, "moves": moves }))
}
