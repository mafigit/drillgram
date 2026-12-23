//! What the modules of the C4 course share (apps/web `tutorials/c4/lesson.ts`): a few ways of
//! writing their checks and solutions.

use serde_json::json;

use super::bike_share::{clear_of_frames, match_of, spec};
use super::example::BoxKey;
use crate::boxes::object;
use crate::event::Applied;
use crate::model::{Connection, ModelObject, Workspace};
use crate::tutorial::matching::ObjectMatch;
use crate::tutorial::plan::{Plan, Solution, said, solution};

/// `part`: a solution written on a plan: its changes, then the cards its new parts grew a frame
/// over moved clear.
pub(crate) fn part(build: impl Fn(&mut Plan) -> Applied<()> + 'static) -> Solution {
    solution(move |plan| {
        build(plan)?;
        clear_of_frames(plan)
    })
}

/// `inTurn`: solutions played one after the other, as one.
pub(crate) fn in_turn(solutions: impl IntoIterator<Item = Solution>) -> Solution {
    let solutions: Vec<Solution> = solutions.into_iter().collect();
    solution(move |plan| {
        for solve in &solutions {
            plan.play(solve)?;
        }
        Ok(())
    })
}

/// `role`: how a box of the example is known, with other names that are right for it too.
pub(crate) fn role(key: BoxKey, names: &[&str]) -> ObjectMatch {
    let mut known = match_of(key);
    let names = names.iter().map(|name| name.to_string());
    known.names = Some(
        std::iter::once(spec(key).name.clone())
            .chain(names)
            .collect(),
    );
    known
}

/// `partsOf`: the boxes standing right inside one.
pub(crate) fn parts_of<'w>(ws: &'w Workspace, parent: Option<&str>) -> Vec<&'w ModelObject> {
    let Some(parent) = parent else {
        return Vec::new();
    };
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| o.parent.as_deref() == Some(parent))
        .collect()
}

/// `linesBetween`: the lines between two boxes, either way round.
pub(crate) fn lines_between<'w>(ws: &'w Workspace, a: &str, b: &str) -> Vec<&'w Connection> {
    let all = ws.model.connections.iter().map(|c| &**c);
    all.filter(|c| (c.from == a && c.to == b) || (c.from == b && c.to == a))
        .collect()
}

/// `nameOf`: a box's name, or a stand-in.
pub(crate) fn name_of(ws: &Workspace, id: Option<&str>) -> String {
    id.and_then(|id| object(ws, id))
        .map_or_else(|| "the box".to_string(), |o| o.name.clone())
}

/// `wordsLacking`: what a box lacks of its words: its technology, its description.
pub(crate) fn words_lacking(object: &ModelObject) -> Option<String> {
    if !said(object.technology.as_ref()) {
        return Some(format!("{} has no technology yet", object.name));
    }
    if !said(object.description.as_ref()) {
        return Some(format!("{} does not say what it does yet", object.name));
    }
    None
}

/// Takes these lines away, when there are any.
pub(crate) fn remove_lines(plan: &mut Plan, gone: impl Fn(&Connection) -> bool) -> Applied<()> {
    let there = plan.state.model.connections.iter();
    let ids: Vec<String> = there.filter(|c| gone(c)).map(|c| c.id.clone()).collect();
    if ids.is_empty() {
        return Ok(());
    }
    plan.act(json!({ "type": "connectionsRemoved", "connections": ids }))
}

/// Takes these boxes away, when there are any.
pub(crate) fn remove_boxes(plan: &mut Plan, ids: Vec<String>) -> Applied<()> {
    if ids.is_empty() {
        return Ok(());
    }
    plan.act(json!({ "type": "objectsRemoved", "objects": ids }))
}

/// Says something else on a line, by its id.
pub(crate) fn relabel(plan: &mut Plan, line: &str, label: &str) -> Applied<()> {
    plan.act(json!({ "type": "connectionLabelled", "connection": line, "label": label }))
}
