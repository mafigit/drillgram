//! How much a change goes through, counted for the tests below: boxes, lines and views looked at and
//! texts measured, not time, which a busy machine makes as long as it likes. Outside of tests nothing
//! is counted and the calls compile to nothing.

#[cfg(test)]
thread_local!(static DONE: std::cell::Cell<usize> = const { std::cell::Cell::new(0) });

/// So many boxes, lines or views were looked at, or texts measured.
#[inline(always)]
#[cfg_attr(not(test), expect(unused_variables))]
pub fn did(count: usize) {
    #[cfg(test)]
    DONE.with(|done| done.set(done.get() + count));
}

/// A change costs what the workspace is large, not the square of it: with 2,000 boxes one box added
/// took the core a second (#119). The model's twin: `diagram/__tests__/largeWorkspaces.spec.ts`.
#[cfg(test)]
pub(crate) mod tests {
    use serde_json::{Map, Value, json};

    use super::DONE;
    use crate::events::apply_event;
    use crate::model::Workspace;

    /// The boxes of one system of `large`, itself among them.
    const SYSTEM_BOXES: usize = 17;
    const SMALL: usize = 6;
    const LARGE: usize = 4 * SMALL;
    /// Four times the boxes: four times the work, and some room. The square of it would be sixteen
    /// times.
    pub(crate) const MOST: f64 = 5.5;

    pub(crate) fn work_of(run: impl FnOnce()) -> usize {
        DONE.set(0);
        run();
        DONE.get()
    }

    /// Whether the work grows with what there is to do, not with its square: `cost` says it of
    /// `small`, then of four times that.
    pub(crate) fn assert_grows_along(small: usize, cost: impl Fn(usize) -> usize) {
        let (little, much) = (cost(small), cost(4 * small));
        assert!(little >= small, "only {little} of work for {small}");
        let ratio = much as f64 / little as f64;
        assert!(ratio < MOST, "{ratio:.1} times the work: {little}, {much}");
    }

    /// Software systems on the Overview, each connected to the next, with four containers of three
    /// components each and a view inside every box that has parts.
    pub(crate) fn large(systems: usize) -> Workspace {
        let (mut objects, mut connections, mut views) = (vec![], vec![], vec![]);
        // A row of boxes on a view, each connected to the next.
        let mut row = |view: Value, kind: &str, parent: Option<&str>, ids: &[String]| {
            let mut view = view;
            let (mut positions, mut lines) = (Map::new(), vec![]);
            for (i, id) in ids.iter().enumerate() {
                let mut object = json!({ "id": id, "kind": kind, "name": id });
                if let Some(parent) = parent {
                    object["parent"] = json!(parent);
                }
                objects.push(object);
                positions.insert(id.clone(), json!({ "x": i % 12 * 320, "y": i / 12 * 240 }));
                if i > 0 {
                    let line = format!("to-{id}");
                    connections.push(json!({
                        "id": line, "from": ids[i - 1], "to": id, "label": "Hands on to",
                    }));
                    lines.push(line);
                }
            }
            view["positions"] = Value::Object(positions);
            view["connections"] = json!(lines);
            views.push(view);
        };
        let inside = |id: &str| json!({ "id": format!("inside-{id}"), "scope": id });
        let ids = |name: &str, count: usize| (0..count).map(|i| format!("{name}{i}")).collect();
        let all: Vec<String> = ids("system", systems);
        row(json!({ "id": "root" }), "softwareSystem", None, &all);
        for system in &all {
            let services: Vec<String> = ids(&format!("{system}-service"), 4);
            row(inside(system), "container", Some(system), &services);
            for service in &services {
                let parts: Vec<String> = ids(&format!("{service}-part"), 3);
                row(inside(service), "component", Some(service), &parts);
            }
        }
        serde_json::from_value(json!({
            "model": { "objects": objects, "connections": connections },
            "views": views,
        }))
        .expect("a workspace")
    }

    /// What a person does to one box, card or line of the last system of `large`.
    pub(crate) fn changes(systems: usize) -> Vec<Value> {
        let system = format!("system{}", systems - 1);
        let service = format!("{system}-service3");
        let view = format!("inside-{service}");
        let part = |i: usize| format!("{service}-part{i}");
        let (box_, line) = (part(2), format!("to-{}", part(1)));
        vec![
            json!({ "type": "objectAdded", "view": view, "kind": "component", "name": "New" }),
            json!({ "type": "objectAdded", "view": "root", "kind": "softwareSystem", "name": "New" }),
            json!({ "type": "objectsMoved", "view": view, "moves": [{ "object": box_, "to": { "x": 640, "y": 400 } }] }),
            json!({ "type": "cardResized", "view": view, "object": part(0), "size": { "width": 260, "height": 140 } }),
            json!({ "type": "objectsCopied", "view": view, "copies": [{ "object": box_ }] }),
            json!({ "type": "cardsGrouped", "view": view, "objects": [box_, part(1)], "name": "Group" }),
            json!({ "type": "objectRenamed", "object": box_, "name": "Other" }),
            json!({ "type": "objectRenamed", "object": service, "name": "Other" }),
            json!({ "type": "objectEdited", "object": box_, "name": "Other", "details": { "description": "Else" } }),
            json!({ "type": "objectTagged", "object": box_, "group": "State", "tag": "New" }),
            json!({ "type": "objectMovedInto", "object": box_, "into": format!("{system}-service2") }),
            json!({ "type": "objectPlaced", "view": view, "object": "system0-service0-part0" }),
            json!({ "type": "objectsRemoved", "objects": [box_] }),
            json!({ "type": "objectsRemoved", "objects": [system] }),
            json!({ "type": "cardsRemoved", "view": view, "objects": [box_] }),
            json!({ "type": "connected", "view": view, "from": part(0), "to": box_, "label": "Asks" }),
            json!({ "type": "connectionLabelled", "connection": line, "label": "Says" }),
            json!({ "type": "connectionsRemoved", "connections": [line] }),
            json!({ "type": "viewAdded", "view": view, "name": "More", "copy": true }),
        ]
    }

    fn after(ws: &Workspace, event: &Value) -> Workspace {
        match apply_event(ws, event) {
            Ok(after) => after.into_owned(),
            Err(_) => panic!("not applied: {event}"),
        }
    }

    /// The containers with a UML port each, on their border and on the frame of their own view.
    fn with_ports(systems: usize) -> Workspace {
        let mut ws = large(systems);
        for s in 0..systems {
            for c in 0..4 {
                let event = json!({
                    "type": "portAdded", "view": format!("inside-system{s}"),
                    "object": format!("system{s}-service{c}"), "name": "api",
                });
                ws = after(&ws, &event);
            }
        }
        ws
    }

    /// The views of containers drawn as SysML's interconnection views, where parts go into their
    /// owners' cards.
    fn interconnected(systems: usize) -> Workspace {
        let mut ws = serde_json::to_value(large(systems)).expect("JSON");
        for view in ws["views"].as_array_mut().expect("views") {
            if view["id"]
                .as_str()
                .is_some_and(|id| id.contains("-service"))
            {
                view["notation"] = json!("sysmlInterconnection");
            }
        }
        serde_json::from_value(ws).expect("a workspace")
    }

    fn grows_with_the_workspace(of: fn(usize) -> Workspace) {
        let (small, large) = (of(SMALL), of(LARGE));
        let mut slow = vec![];
        for (was, now) in changes(SMALL).iter().zip(&changes(LARGE)) {
            let cost = |ws: &Workspace, event: &Value| {
                // As read from a file: no change before it has left it anything.
                let ws: Workspace = serde_json::from_value(serde_json::to_value(ws).expect("JSON"))
                    .expect("a workspace");
                let mut done = None;
                let work = work_of(|| done = Some(after(&ws, event)));
                assert!(done.as_ref() != Some(&ws), "changes nothing: {event}");
                work as f64
            };
            let ratio = cost(&large, now) / cost(&small, was);
            if ratio >= MOST {
                slow.push(format!("{ratio:.1} times the work: {now}"));
            }
        }
        assert!(slow.is_empty(), "{slow:#?}");
    }

    #[test]
    fn a_change_costs_no_more_than_the_workspace_is_larger() {
        assert_eq!(large(SMALL).model.objects.len(), SMALL * SYSTEM_BOXES);
        grows_with_the_workspace(large);
    }

    #[test]
    fn nor_does_one_of_boxes_with_ports() {
        grows_with_the_workspace(with_ports);
    }

    #[test]
    fn nor_does_one_drawn_in_sysml() {
        grows_with_the_workspace(interconnected);
    }

    #[test]
    fn a_card_that_is_arranged_is_held_against_those_near_it() {
        assert_grows_along(100, |cards| {
            let ws = large(cards);
            let to = json!({ "x": -400, "y": 0 });
            let card =
                json!({ "object": "system0", "to": to, "size": { "width": 220, "height": 120 } });
            let mut arranged = false;
            let work = work_of(|| {
                let after = crate::boxes::arrange_view(&ws, "root", Some(&json!([card])));
                arranged = matches!(after, Ok(std::borrow::Cow::Owned(_)));
            });
            assert!(arranged);
            work
        });
    }

    /// A history of 200 changes to 2,000 boxes took the core 1.5 seconds to read, most of it to copy
    /// what no change had touched: the parts a change leaves alone are the ones of the workspace
    /// before it, found here by where their ids lie in memory.
    #[test]
    fn a_change_copies_only_what_it_changes() {
        fn copied<'w>(
            before: impl Iterator<Item = &'w String>,
            after: impl Iterator<Item = &'w String>,
        ) -> usize {
            let before: std::collections::HashSet<_> = before.map(|id| id.as_ptr()).collect();
            after.filter(|id| !before.contains(&id.as_ptr())).count()
        }
        let ws = large(LARGE);
        let mut much = vec![];
        for change in &changes(LARGE) {
            let after = after(&ws, change);
            let (was, is) = (&ws.model, &after.model);
            let copied = copied(
                was.objects.iter().map(|o| &o.id),
                is.objects.iter().map(|o| &o.id),
            ) + copied(
                was.connections.iter().map(|c| &c.id),
                is.connections.iter().map(|c| &c.id),
            ) + copied(
                ws.views.iter().map(|v| &v.id),
                after.views.iter().map(|v| &v.id),
            );
            // A box added comes with its view, one taken out leaves the views it stood on and the
            // ends of its lines; the workspace has 400 boxes, as many lines and 120 views.
            if copied > 12 {
                much.push(format!("{copied} parts copied: {change}"));
            }
        }
        assert!(much.is_empty(), "{much:#?}");
    }

    /// A view that has nothing of a deleted box stays the part it is; one that has it anywhere, also
    /// where no version of the app would leave it without a card, lets go of it.
    #[test]
    fn a_deleted_box_goes_from_every_view_that_has_it_anywhere() {
        let gone = "gone";
        let views = [
            json!({ "id": "line", "connections": ["to-gone"] }),
            json!({ "id": "size", "sizes": { gone: { "width": 9, "height": 9 } } }),
            json!({ "id": "group", "groups": [{ "id": "g", "name": "G", "members": [gone, "stays"] }] }),
            json!({ "id": "deployed", "deployed": [gone, "stays"] }),
            json!({ "id": "around", "around": [gone, "stays"] }),
            json!({ "id": "left", "leftOff": [gone, "stays"] }),
            json!({ "id": "card", "positions": { gone: { "x": 0, "y": 0 } } }),
            json!({ "id": "none", "positions": { "stays": { "x": 0, "y": 0 } } }),
            json!({ "id": "other", "groups": [{ "id": "g", "name": "G", "members": ["stays"] }] }),
        ]
        .map(|mut view| {
            for (part, empty) in [("positions", json!({})), ("connections", json!([]))] {
                if view.get(part).is_none() {
                    view[part] = empty;
                }
            }
            view
        });
        let ws: Workspace = serde_json::from_value(json!({
            "model": {
                "objects": [
                    { "id": gone, "kind": "person", "name": "Gone" },
                    { "id": "stays", "kind": "person", "name": "Stays" },
                ],
                "connections": [{ "id": "to-gone", "from": "stays", "to": gone, "label": "" }],
            },
            "views": views,
        }))
        .expect("a workspace");
        let after = after(&ws, &json!({ "type": "objectsRemoved", "objects": [gone] }));
        for (was, is) in ws.views.iter().zip(&after.views) {
            assert!(
                !serde_json::to_string(is).expect("JSON").contains(gone),
                "{is:?}"
            );
            assert_eq!(
                was.same(is),
                was.id == "none" || was.id == "other",
                "{}",
                was.id
            );
        }
    }

    #[test]
    fn each_box_is_found_in_one_look() {
        let cost = |systems: usize| {
            let ws = large(systems);
            work_of(|| {
                for object in ws.model.objects.iter().rev() {
                    assert_eq!(ws.model.object(&object.id), Some(&**object));
                }
            }) as f64
        };
        assert!(cost(LARGE) / cost(SMALL) < MOST);
    }

    /// The places of a list that was changed since are not believed.
    #[test]
    fn a_box_is_found_where_it_stands_now() {
        let mut ws = large(SMALL);
        let ask = |ws: &Workspace| {
            for (at, object) in ws.model.objects.iter().enumerate() {
                assert_eq!(ws.model.place(&object.id), Some(at));
            }
        };
        ask(&ws);
        assert!(ws.model.places.held());
        let gone = ws.model.objects.remove(3);
        assert_eq!(ws.model.place(&gone.id), None);
        ask(&ws);
        ws.model.objects.push(gone);
        ask(&ws);
        ws.model.objects.reverse();
        ask(&ws);
    }
}
