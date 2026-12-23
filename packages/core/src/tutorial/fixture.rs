//! The functions of the fixture course, "How courses work" (apps/web `tutorials/fixture/course.ts`).

use serde_json::json;

use super::checks::{described, has_object, line_says, no, no_c4_hint, state};
use super::course::{Written, pick, work};
use super::matching::{ObjectMatch, same_name};
use super::plan::{WantedObject, ensure_connection, ensure_object, said, solution};
use crate::boxes::object;
use crate::model::{ModelObject, ROOT_VIEW_ID, Workspace};

/// `ownSystem`: a software system of the learner's own: any but Ride Platform.
fn own_system(ws: &Workspace) -> Option<&ModelObject> {
    let mut all = ws.model.objects.iter().map(|o| &**o);
    all.find(|o| o.kind == "softwareSystem" && !same_name(&o.name, &["Ride Platform"]))
}

fn ride_platform() -> ObjectMatch {
    ObjectMatch::kind("softwareSystem").named(&["Ride Platform"])
}

fn named(name: &str) -> ObjectMatch {
    ObjectMatch::default().named(&[name])
}

/// Ride Platform as the first step asks for it.
const PLATFORM: WantedObject = WantedObject {
    view: ROOT_VIEW_ID,
    kind: "softwareSystem",
    name: "Ride Platform",
    description: Some("Lets riders find, unlock and pay for a bike."),
};

/// The Rider, described when a step asks for that.
const fn rider(description: Option<&'static str>) -> WantedObject<'static> {
    WantedObject {
        view: ROOT_VIEW_ID,
        kind: "person",
        name: "Rider",
        description,
    }
}

pub(crate) fn steps() -> Vec<Written> {
    vec![
        work("add-platform")
            .check("platform", has_object(|| ride_platform().top()))
            .check("platform-described", described(ride_platform))
            .solve(solution(|plan| ensure_object(plan, &PLATFORM).map(drop))),
        work("mend-line")
            .seed(solution(|plan| {
                let from = ensure_object(plan, &rider(None))?;
                let to = ensure_object(plan, &PLATFORM)?;
                let (Some(from), Some(to)) = (from, to) else {
                    return Ok(());
                };
                plan.act(json!({
                    "type": "connected", "view": ROOT_VIEW_ID, "from": from, "to": to,
                    "label": "uses",
                }))
            }))
            .check(
                "line-says",
                state(|ws| line_says(ws, &named("Rider"), &named("Ride Platform"))),
            )
            .check(
                "rider-described",
                no_c4_hint("c4.description", || named("Rider")),
            )
            .solve(solution(|plan| {
                let who = rider(Some("Somebody who rents a bike for a ride."));
                let from = ensure_object(plan, &who)?;
                let to = ensure_object(plan, &PLATFORM)?;
                let (from, to) = (from.as_deref(), to.as_deref());
                ensure_connection(plan, ROOT_VIEW_ID, from, to, "Finds and rents bikes with")
            })),
        pick(
            "pick-person",
            |ws| {
                let people = ws.model.objects.iter().filter(|o| o.kind == "person");
                Ok(people.map(|o| o.id.clone()).collect())
            },
            |ws, id| {
                Ok(match object(ws, id) {
                    Some(one) if one.kind == "person" => {
                        format!("{} is a person, somebody who uses the platform.", one.name)
                    }
                    one => format!(
                        "{} is no person: it is software that people use.",
                        one.map_or("This box", |one| &one.name)
                    ),
                })
            },
        ),
        work("own-system")
            .check(
                "own-system",
                state(|ws| match own_system(ws) {
                    Some(_) => Ok(None),
                    None => no("There is no software system of your own yet"),
                }),
            )
            .check(
                "own-described",
                state(|ws| match own_system(ws) {
                    None => no("There is no software system of your own yet"),
                    Some(own) if said(own.description.as_ref()) => Ok(None),
                    Some(own) => no(format!("{} has no description yet", own.name)),
                }),
            )
            .solve(solution(|plan| {
                let own = WantedObject {
                    view: ROOT_VIEW_ID,
                    kind: "softwareSystem",
                    name: "Book Club",
                    description: Some("Lends books between neighbours."),
                };
                ensure_object(plan, &own).map(drop)
            })),
    ]
}
