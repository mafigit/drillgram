//! Module 11 of the C4 course, the landscape (`modules/m11.ts`): the people and systems of Bike
//! Share on the Overview, what the end of Finance's contract touches, and a frame for each
//! organisation.

use super::bike_share::{box_id, ensure_boxes, ensure_lines, frame, inside, opened};
use super::example::{BoxKey, LineKey};
use super::lesson::part;
use crate::boxes::{ancestors, object, unported};
use crate::event::Applied;
use crate::model::{ModelObject, ROOT_VIEW_ID, View, Workspace};
use crate::tutorial::checks::{Test, Verdict, line_says, looking, no, state};
use crate::tutorial::course::{Way, Written, pick, work};
use crate::tutorial::matching::{ObjectMatch, find_object, find_objects};
use crate::tutorial::plan::{said, solution};

// Who is who, each by a few names they may go by.

const TELEMETRY: &[&str] = &["Bike Telemetry", "Telemetry", "Bike Telemetry System"];
const FINANCE: &[&str] = &["Finance", "Accounting", "Finance System", "ERP"];
const DESK: &[&str] = &["Support Desk", "Help Desk", "Helpdesk", "Support"];
const FLEET: &[&str] = &["Fleet Management", "Fleet", "Fleet Manager"];
/// `OTHER_SYSTEMS`: Bike Share's other systems, as the landscape knows them.
const OTHER_SYSTEMS: [&[&str]; 4] = [TELEMETRY, FINANCE, DESK, FLEET];
const PLATFORM: &[&str] = &["Ride Platform", "Rides"];
const CITY: &[&str] = &["Journey Planner", "Journey Planning", "Trip Planner"];
const VENDORS: [&[&str]; 3] = [
    &["Payment Provider", "Payments"],
    &["Map Service", "Maps"],
    &[
        "Push & SMS Service",
        "Push and SMS Service",
        "Push & SMS",
        "SMS Service",
    ],
];

fn system(names: &[&str]) -> ObjectMatch {
    ObjectMatch::kind("softwareSystem").named(names).top()
}

fn person(names: &[&str]) -> ObjectMatch {
    ObjectMatch::kind("person").named(names).top()
}

fn agent() -> ObjectMatch {
    person(&["Support Agent", "Agent"])
}

fn technician() -> ObjectMatch {
    person(&["Fleet Technician", "Technician"])
}

fn adviser() -> ObjectMatch {
    person(&[
        "Tax Adviser",
        "Tax Advisor",
        "Adviser",
        "Advisor",
        "Tax Accountant",
    ])
}

/// A line a bullet asks for, by the boxes at its ends.
type Line = fn() -> (ObjectMatch, ObjectMatch);

/// `bothLabelled`: both lines of a bullet of the step say what they are for.
fn both_labelled(a: Line, b: Line) -> Test {
    state(move |ws| {
        for line in [a, b] {
            let (from, to) = line();
            if let Some(why) = line_says(ws, &from, &to)? {
                return no(why);
            }
        }
        Ok(None)
    })
}

/// `topOf`: the top box an object belongs to: itself on the Overview, else the box it stands in
/// there.
fn top_of<'w>(ws: &'w Workspace, id: &'w str) -> &'w str {
    let chain = ancestors(ws, Some(id));
    chain.last().map_or(id, |top| top.id.as_str())
}

/// `losingALine`: the boxes on the Overview that lose a line when a system goes, its parts' lines
/// too.
fn losing_a_line(ws: &Workspace, gone: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    for line in &ws.model.connections {
        let (from, to) = (top_of(ws, &line.from), top_of(ws, &line.to));
        let loses = match (from == gone, to == gone) {
            (true, false) => to,
            (false, true) => from,
            _ => continue,
        };
        if !found.iter().any(|id| id == loses) {
            found.push(loses.to_string());
        }
    }
    found
}

/// `overview`: the Overview as it is drawn: its cards and its frames.
fn overview(ws: &Workspace) -> Applied<View> {
    // The reference takes it to be there.
    opened(ws, ROOT_VIEW_ID)?.ok_or_else(|| unported("a workspace without an Overview"))
}

/// `unframed`: why the Overview is not yet in organisation frames.
fn unframed(ws: &Workspace) -> Verdict {
    let view = overview(ws)?;
    let groups = view.groups.as_deref().unwrap_or_default();
    if groups.is_empty() {
        return no("The Overview has no frames yet");
    }
    let framed = |id: &String| groups.iter().any(|g| g.members.contains(id));
    let mut all = ws.model.objects.iter();
    let loose = all.find(|o| {
        o.parent.is_none()
            && view.positions.contains_key(&o.id)
            && o.kind != "box"
            && !framed(&o.id)
            && o.external != Some(true)
    });
    if let Some(loose) = loose {
        return no(format!("{} stands in no organisation's frame", loose.name));
    }
    // The City and the vendors are external, yet the text gives each a frame of its own, apart
    // from Bike Share's.
    let platform = find_object(ws, &system(PLATFORM));
    let others = std::iter::once((CITY, "the City"));
    for (names, who) in others.chain(VENDORS.map(|names| (names, "the vendors"))) {
        let Some(of) = find_object(ws, &system(names)) else {
            continue;
        };
        let Some(own) = groups.iter().find(|g| g.members.contains(&of.id)) else {
            return no(format!(
                "{} stands in no organisation's frame: {who} get a frame of their own",
                of.name
            ));
        };
        if platform.is_some_and(|platform| own.members.contains(&platform.id)) {
            return no(format!(
                "{} is not Bike Share's: put it in a frame of its own organisation",
                of.name
            ));
        }
    }
    Ok(None)
}

/// Ride Platform and Bike Share's other systems stand in one frame.
fn in_one_frame(ws: &Workspace) -> Verdict {
    let view = overview(ws)?;
    let Some(platform) = find_object(ws, &system(PLATFORM)) else {
        return no("There is no Ride Platform on the Overview");
    };
    let mut groups = view.groups.iter().flatten();
    let Some(own) = groups.find(|g| g.members.contains(&platform.id)) else {
        return no("Ride Platform stands in no frame yet");
    };
    let others = OTHER_SYSTEMS.iter();
    let mut others = others.filter_map(|names| find_object(ws, &system(names)));
    let apart = others.find(|o| !own.members.contains(&o.id));
    Ok(apart.map(|apart| {
        format!(
            "{} is Bike Share's too: put it in the frame with Ride Platform",
            apart.name
        )
    }))
}

/// `adviserWithVendors`: why the Tax Adviser is not yet with the vendors, external.
fn adviser_with_vendors(ws: &Workspace) -> Verdict {
    let Some(adviser) = find_object(ws, &adviser()) else {
        return no("There is no Tax Adviser on the Overview");
    };
    let view = overview(ws)?;
    let mut groups = view.groups.iter().flatten();
    let own = groups.find(|g| g.members.contains(&adviser.id));
    let mut vendors = VENDORS
        .iter()
        .filter_map(|names| find_object(ws, &system(names)));
    if !own.is_some_and(|own| vendors.any(|o| own.members.contains(&o.id))) {
        return no(format!(
            "{} works for a supplier: put them in the frame of the vendors",
            adviser.name
        ));
    }
    if adviser.external == Some(true) {
        return Ok(None);
    }
    no(format!(
        "{} is not Bike Share's staff: mark them external",
        adviser.name
    ))
}

/// Finance on the Overview, whose contract the quiz lets run out.
fn finance(ws: &Workspace) -> Option<&ModelObject> {
    find_object(ws, &system(FINANCE))
}

fn to_overview(_: &Workspace) -> Applied<Way> {
    Ok(Way::view(ROOT_VIEW_ID))
}

pub(super) fn steps() -> Vec<Written> {
    use BoxKey::*;
    vec![
        work("landscape-open")
            .check(
                "landscape-opened",
                looking(|look| {
                    let platform = box_id(look.ws, RidePlatform);
                    if platform.is_some_and(|id| look.nav.view == inside(&id)) {
                        return Ok(None);
                    }
                    no("Ride Platform is not open yet")
                }),
            )
            .solve(solution(|_| Ok(())))
            .nav(|ws| {
                let platform = box_id(ws, RidePlatform).unwrap_or_default();
                Ok(Way::view(inside(&platform)))
            }),
        work("landscape-systems")
            .check(
                "landscape-systems",
                state(|ws| {
                    for names in OTHER_SYSTEMS {
                        let found = find_objects(ws, &system(names));
                        if found.is_empty() {
                            return no(format!(
                                "There is no software system \"{}\" on the Overview yet",
                                names[0]
                            ));
                        }
                        let bare = found.iter().find(|o| !said(o.description.as_ref()));
                        if let Some(bare) = bare {
                            return no(format!("{} does not say what it does yet", bare.name));
                        }
                    }
                    Ok(None)
                }),
            )
            .check(
                "landscape-adviser",
                state(|ws| match find_object(ws, &adviser()) {
                    None => no("There is no person \"Tax Adviser\" yet"),
                    Some(found) if said(found.description.as_ref()) => Ok(None),
                    Some(found) => no(format!("{} does not say who they are yet", found.name)),
                }),
            )
            .solve(part(|plan| {
                let boxes = [
                    TaxAdviser,
                    Finance,
                    SupportDesk,
                    FleetManagement,
                    BikeTelemetry,
                ];
                ensure_boxes(plan, &boxes)
            }))
            .nav(to_overview),
        work("landscape-lines")
            .check(
                "landscape-support",
                both_labelled(
                    || (agent(), system(DESK)),
                    || (system(DESK), system(PLATFORM)),
                ),
            )
            .check(
                "landscape-fleet",
                both_labelled(
                    || (technician(), system(FLEET)),
                    || (system(FLEET), system(TELEMETRY)),
                ),
            )
            .check(
                "landscape-finance",
                both_labelled(
                    || (system(PLATFORM), system(FINANCE)),
                    || (adviser(), system(FINANCE)),
                ),
            )
            .solve(part(|plan| {
                let lines = [
                    LineKey::AgentAnswers,
                    LineKey::DeskLooksUp,
                    LineKey::TechnicianFleet,
                    LineKey::FleetReadsTelemetry,
                    LineKey::PlatformBooks,
                    LineKey::AdviserFiles,
                    LineKey::DeskCallsApi,
                    LineKey::ApiSendsTakings,
                ];
                ensure_lines(plan, &lines)
            }))
            .nav(to_overview),
        pick(
            "landscape-impact",
            |ws| Ok(finance(ws).map_or_else(Vec::new, |gone| losing_a_line(ws, &gone.id))),
            |ws, id| {
                let gone = finance(ws);
                if gone.is_some_and(|gone| gone.id == id) {
                    return Ok(
                        "That is Finance itself: it is replaced, it does not lose a line.".into(),
                    );
                }
                let name = object(ws, id).map_or("This box", |o| &o.name);
                let loses = gone
                    .is_some_and(|gone| losing_a_line(ws, &gone.id).iter().any(|one| one == id));
                Ok(if loses {
                    format!(
                        "{name} has a line to or from Finance, or one of its parts does: the new package must take it over."
                    )
                } else {
                    format!("{name} has no line to Finance: the change of package passes it by.")
                })
            },
        ),
        work("landscape-frames")
            .check("landscape-framed", state(unframed))
            .check("landscape-own", state(in_one_frame))
            .check("landscape-adviser-vendor", state(adviser_with_vendors))
            .solve(part(|plan| {
                let ours = [
                    FleetTechnician,
                    SupportAgent,
                    FleetManagement,
                    RidePlatform,
                    Finance,
                    BikeTelemetry,
                    SupportDesk,
                ];
                frame(plan, ROOT_VIEW_ID, &ours, "Bike Share", "Organisation")?;
                frame(
                    plan,
                    ROOT_VIEW_ID,
                    &[JourneyPlanner],
                    "City",
                    "Organisation",
                )?;
                let vendors = [PaymentProvider, MapService, PushSms, TaxAdviser];
                frame(plan, ROOT_VIEW_ID, &vendors, "Vendors", "Organisations")
            }))
            .nav(to_overview),
    ]
}
