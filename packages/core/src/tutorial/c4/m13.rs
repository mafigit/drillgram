//! Module 13 of the C4 course, notation in depth (`modules/m13.ts`): a colour with one meaning, a
//! look at the view in greyscale, even sizes, a code name explained, major versions only, one arrow
//! for each relationship, and a meaning for every entry of the key.

use serde_json::json;

use super::bike_share::{box_id, ensure_box, ensure_line, example, inside, line_id, opened};
use super::example::{BoxKey, LineKey, Said};
use super::lesson::{part, remove_lines};
use super::m05::technology_of;
use super::m12::{platform, way_in};
use crate::boxes::{CARD, object};
use crate::event::Applied;
use crate::js::trim;
use crate::model::{Connection, ModelObject, Size, View, Workspace};
use crate::session::checks::parts::keys_in_order;
use crate::tutorial::checks::{KeyEntry, looking, no, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::{
    ObjectMatch, find_object, has_minor_version, holds, major_versions,
};
use crate::tutorial::plan::{Solution, line_between, said, solution};
use crate::tutorial::view_key::tutorial_key;

/// The id of Ride Platform, by the names this module knows it by too.
fn platform_id(ws: &Workspace) -> Option<String> {
    let known = box_id(ws, BoxKey::RidePlatform);
    known.or_else(|| find_object(ws, &platform()).map(|o| o.id.clone()))
}

/// `platformView`: the view inside Ride Platform.
fn platform_view(ws: &Workspace) -> String {
    inside(&platform_id(ws).unwrap_or_default())
}

fn to_platform(ws: &Workspace) -> Applied<Way> {
    Ok(Way::view(platform_view(ws)))
}

/// What the key says an entry means.
fn meaning_in<'w>(ws: &'w Workspace, entry: &str) -> Option<&'w String> {
    ws.key.as_ref()?.meanings.get(entry)
}

/// `mobileLines`: the two lines over the mobile network.
fn mobile_lines(ws: &Workspace) -> [Option<&Connection>; 2] {
    [LineKey::GatewayCommands, LineKey::LockReports].map(|key| {
        let id = line_id(ws, key)?;
        ws.model
            .connections
            .iter()
            .map(|c| &**c)
            .find(|c| c.id == id)
    })
}

/// The colour of the first of them.
fn mobile_colour(ws: &Workspace) -> Option<String> {
    mobile_lines(ws)[0]?.colour.clone()
}

/// `coloured`: both lines in one colour, and its meaning in the key.
fn coloured() -> Solution {
    part(|plan| {
        ensure_line(plan, LineKey::GatewayCommands)?;
        ensure_line(plan, LineKey::LockReports)?;
        let mobile = &example().mobile;
        let lines = mobile_lines(&plan.state).into_iter().flatten();
        let bare: Vec<String> = lines
            .filter(|line| line.colour.is_none())
            .map(|line| line.id.clone())
            .collect();
        for id in bare {
            plan.act(json!({
                "type": "connectionColoured", "connection": id, "colour": mobile.colour,
            }))?;
        }
        let Some(colour) = mobile_colour(&plan.state) else {
            return Ok(());
        };
        let entry = format!("line-colour:{colour}");
        if meaning_in(&plan.state, &entry).is_some_and(|said| !said.is_empty()) {
            return Ok(());
        }
        plan.act(json!({
            "type": "keyMeaningSet", "entry": entry, "label": format!("Relationship, {colour}"),
            "meaning": mobile.meaning,
        }))
    })
}

/// `resized`: the cards of Ride Platform's view of another size than a card has.
fn resized(ws: &Workspace) -> Applied<Vec<String>> {
    let Some(view) = opened(ws, &platform_view(ws))? else {
        return Ok(Vec::new());
    };
    let Some(sizes) = &view.sizes else {
        return Ok(Vec::new());
    };
    let ids = keys_in_order(sizes).into_iter();
    Ok(ids
        .filter(|id| view.positions.contains_key(*id) && sizes[*id] != CARD)
        .map(str::to_string)
        .collect())
}

/// `bigCardSeed`, the fault of sizes: the Ride API's card made larger than the others.
fn big_card_seed() -> Solution {
    part(|plan| {
        let api = ensure_box(plan, BoxKey::RideApi)?;
        let view = opened(&plan.state, &platform_view(&plan.state))?;
        let (Some(api), Some(view)) = (api, view) else {
            return Ok(());
        };
        const BIG: Size = Size {
            width: 300.0,
            height: 170.0,
        };
        if view.sizes.as_ref().and_then(|sizes| sizes.get(&api)) == Some(&BIG) {
            return Ok(());
        }
        plan.act(json!({
            "type": "cardResized", "view": view.id, "object": api,
            "size": { "width": BIG.width, "height": BIG.height },
        }))
    })
}

/// `looksLikeCodeName`: whether a name is one word, capitalised, that says nothing of what the box
/// does by itself.
fn looks_like_code_name(name: &str) -> bool {
    let bytes = trim(name).as_bytes();
    let (Some(first), Some(rest)) = (bytes.first(), bytes.get(1..)) else {
        return false;
    };
    first.is_ascii_uppercase() && !rest.is_empty() && rest.iter().all(u8::is_ascii_lowercase)
}

/// A box with a code name that does not say what it does.
fn unexplained(o: &ModelObject) -> bool {
    matches!(
        o.kind.as_str(),
        "container" | "component" | "softwareSystem"
    ) && looks_like_code_name(&o.name)
        && !said(o.description.as_ref())
}

/// The box of the fault: a container called Spoke, wherever it stands.
fn spoke() -> ObjectMatch {
    ObjectMatch::kind("container").named(&[&example().spoke.name])
}

/// `codeNameSeed`, the fault of a code name: Spoke, a new container of Fleet Management that says
/// nothing of itself.
fn code_name_seed() -> Solution {
    part(|plan| {
        let fleet = ensure_box(plan, BoxKey::FleetManagement)?;
        let (Some(fleet), None) = (fleet, find_object(&plan.state, &spoke())) else {
            return Ok(());
        };
        let of = &example().spoke;
        plan.act(json!({
            "type": "objectAdded", "view": inside(&fleet), "kind": "container", "name": of.name,
            "details": { "technology": of.technology }, "at": { "x": 380, "y": 340 },
        }))
    })
}

/// `explained`: every box with a code name says what it does, and Spoke whose it is.
fn explained() -> Solution {
    part(|plan| {
        let example = example();
        let of = &example.spoke;
        let mut bare = plan.state.model.objects.clone();
        bare.retain(|o| unexplained(o));
        for one in bare {
            let says = match &of.description {
                Some(says) if one.name == of.name => says.clone(),
                _ => format!("{}: what it does, in a sentence.", one.name),
            };
            plan.act(json!({
                "type": "objectEdited", "object": one.id, "name": one.name,
                "details": { "description": says },
            }))?;
        }
        // Fleet Management's containers have an owner since module 12: Spoke too.
        let mut groups = plan.state.tags.iter().flatten();
        let group = groups.find(|g| g.name == example.owner);
        let (Some(group), Some(spoke)) = (group, find_object(&plan.state, &spoke())) else {
            return Ok(());
        };
        let tags: Vec<&String> = spoke.tags.iter().flatten().collect();
        if group.tags.iter().any(|tag| tags.contains(&&tag.id)) {
            return Ok(());
        }
        let id = spoke.id.clone();
        plan.act(json!({
            "type": "objectTagged", "object": id, "group": example.owner, "tag": "Fleet team",
        }))
    })
}

/// `platformContainers`: the containers of Ride Platform; without one, those that stand in no box.
fn platform_containers(ws: &Workspace) -> Vec<&ModelObject> {
    let platform = platform_id(ws);
    let all = ws.model.objects.iter().map(|o| &**o);
    all.filter(|o| o.kind == "container" && o.parent == platform)
        .collect()
}

/// A box that says another technology.
fn retold(o: &ModelObject, technology: &str) -> serde_json::Value {
    json!({
        "type": "objectEdited", "object": o.id, "name": o.name,
        "details": { "technology": technology },
    })
}

/// `versionsSeed`, the fault of versions: two containers with their exact versions.
fn versions_seed() -> Solution {
    part(|plan| {
        for exact in &example().exact_versions {
            let id = ensure_box(plan, exact.key)?;
            let of = id.and_then(|id| object(&plan.state, &id));
            if let Some(of) = of.filter(|of| of.technology.as_ref() != Some(&exact.technology)) {
                let change = retold(of, &exact.technology);
                plan.act(change)?;
            }
        }
        Ok(())
    })
}

/// `versionless`: the containers of the fault whose version is gone altogether ("Vue"), each with
/// what it should say ("Vue 3").
fn versionless(ws: &Workspace) -> Vec<(&ModelObject, String)> {
    let example = example();
    let exact = example.exact_versions.iter();
    exact
        .filter_map(|exact| {
            let of = box_id(ws, exact.key).and_then(|id| object(ws, &id))?;
            let bare = !technology_of(of).contains(|c: char| c.is_ascii_digit());
            bare.then(|| (of, major_versions(&exact.technology)))
        })
        .collect()
}

/// `majors`: every version cut to its major part, and one that is gone put back.
fn majors() -> Solution {
    part(|plan| {
        let mut exact = platform_containers(&plan.state);
        exact.retain(|o| has_minor_version(technology_of(o)));
        let exact: Vec<_> = exact
            .into_iter()
            .map(|o| retold(o, &major_versions(technology_of(o))))
            .collect();
        for change in exact {
            plan.act(change)?;
        }
        let gone = versionless(&plan.state).into_iter();
        let gone: Vec<_> = gone.map(|(o, major)| retold(o, &major)).collect();
        for change in gone {
            plan.act(change)?;
        }
        Ok(())
    })
}

/// `replies`: the lines that only run back what an opposite line of the same technology implies.
fn replies(ws: &Workspace) -> Vec<&Connection> {
    const REPLY: &[&str] = &["answer", "repl", "respon", "return"];
    let technology = |c: &Connection| c.technology.clone().unwrap_or_default();
    let lines = &ws.model.connections;
    lines
        .iter()
        .map(|line| &**line)
        .filter(|line| {
            holds(line.label.as_deref().unwrap_or_default(), REPLY)
                && lines.iter().any(|other| {
                    other.from == line.to
                        && other.to == line.from
                        && technology(other) == technology(line)
                })
        })
        .collect()
}

/// `replySeed`, the fault of arrows: a second line from the Ride API back to the Ops Console.
fn reply_seed() -> Solution {
    part(|plan| {
        let api = ensure_box(plan, BoxKey::RideApi)?;
        let console = ensure_box(plan, BoxKey::OpsConsole)?;
        let platform = box_id(&plan.state, BoxKey::RidePlatform);
        let (Some(api), Some(console), Some(platform)) = (api, console, platform) else {
            return Ok(());
        };
        ensure_line(plan, LineKey::ConsoleCallsApi)?;
        if line_between(&plan.state, &api, &console).is_some() {
            return Ok(());
        }
        let Said { label, technology } = &example().reply_line;
        plan.act(json!({
            "type": "connected", "view": inside(&platform), "from": api, "to": console,
            "label": label, "technology": technology,
        }))
    })
}

/// `meaningOf`: what the key of Ride Platform's view says an entry means.
fn meaning_of(entry: &KeyEntry) -> String {
    let known = match entry.id.as_str() {
        "kind:person" => "Somebody who uses the software on the view: a rider or a member of staff",
        "kind:softwareSystem" => {
            "Software that one team builds and runs, or that another company runs for us"
        }
        "kind:container" => "A part of a software system that runs on its own or keeps data",
        "external" => "Run by another company or organisation, and only used here",
        "relationship" => "One box does something with the other, read along the arrow",
        "line-colour:orange" => return example().mobile.meaning.clone(),
        "shape:container:device" => "A piece of hardware with our firmware in it",
        "shape:container:cylinder" => "Keeps data: a database schema",
        "shape:container:queue" => "A topic or a queue that carries messages",
        "shape:container:bucket" => "Files in object storage",
        "decisions" => "Decisions recorded about the box",
        "group" => "Cards that belong together",
        _ => return format!("{}, as Bike Share uses it", entry.words),
    };
    known.to_string()
}

/// `unmeant`: every entry of a key that has no meaning yet, but those the editor adds for marks of
/// its own (`EDITOR_ENTRIES`), whose words explain them.
fn unmeant<'k>(ws: &Workspace, key: &'k [KeyEntry]) -> Vec<&'k KeyEntry> {
    let entries = key.iter();
    entries
        .filter(|entry| {
            !matches!(entry.id.as_str(), "lifted" | "to-frame") && !said(meaning_in(ws, &entry.id))
        })
        .collect()
}

/// Both lines over the mobile network have one colour, and no other line on the view has it.
fn one_colour(ws: &Workspace) -> Applied<Option<String>> {
    let [Some(commands), Some(reports)] = mobile_lines(ws) else {
        return no("There are no lines between the Lock Gateway and the Smart Lock");
    };
    let colour = match (&commands.colour, &reports.colour) {
        (Some(colour), Some(other)) if colour == other => colour,
        _ => return no("Give both lines between the Lock Gateway and the Smart Lock one colour"),
    };
    let view: Option<View> = opened(ws, &platform_view(ws))?;
    let mut lines = ws.model.connections.iter();
    let other = lines.find(|c| {
        c.colour.as_ref() == Some(colour)
            && c.id != commands.id
            && c.id != reports.id
            && view.as_ref().is_some_and(|v| v.connections.contains(&c.id))
    });
    // A line without a label is called what the reference calls it.
    Ok(other.map(|other| {
        format!(
            "\"{}\" is {colour} too: one colour, one meaning",
            other.label.as_deref().unwrap_or("undefined")
        )
    }))
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("notation-colour")
            .check("notation-orange", state(one_colour))
            .check(
                "notation-orange-key",
                state(|ws| {
                    let Some(colour) = mobile_colour(ws) else {
                        return no("The lines over the mobile network have no colour yet");
                    };
                    let means = meaning_in(ws, &format!("line-colour:{colour}"));
                    if means.is_some_and(|means| !means.is_empty()) {
                        return Ok(None);
                    }
                    no(format!("The key does not say yet what {colour} means"))
                }),
            )
            .solve(coloured())
            .nav(to_platform),
        work("notation-preview")
            .check(
                "notation-previewed",
                looking(|look| match look.nav.preview.as_deref() {
                    None | Some("none") => no(
                        "The canvas is still in full colour: choose a preview under Colour vision",
                    ),
                    Some(_) => Ok(None),
                }),
            )
            .solve(solution(|_| Ok(())))
            .nav(|_| {
                Ok(Way {
                    preview: Some("greyscale"),
                    ..Way::default()
                })
            }),
        work("notation-sizes")
            .seed(big_card_seed())
            .check(
                "notation-even",
                state(|ws| {
                    let first = resized(ws)?.into_iter().next();
                    Ok(first.map(|first| {
                        format!(
                            "{} is larger than the others, and the key does not say why",
                            object(ws, &first).map_or("A card", |o| &o.name)
                        )
                    }))
                }),
            )
            .solve(part(|plan| {
                let view = platform_view(&plan.state);
                for id in resized(&plan.state)? {
                    plan.act(json!({
                        "type": "cardResized", "view": view, "object": id,
                        "size": { "width": CARD.width, "height": CARD.height },
                    }))?;
                }
                Ok(())
            }))
            .nav(to_platform),
        work("notation-codename")
            .seed(code_name_seed())
            .check(
                "notation-code-name",
                state(|ws| {
                    let mut all = ws.model.objects.iter();
                    Ok(all.find(|o| unexplained(o)).map(|bare| {
                        format!(
                            "\"{}\" tells a stranger nothing: give it a description",
                            bare.name
                        )
                    }))
                }),
            )
            .solve(explained())
            .nav(|ws| way_in(ws, BoxKey::FleetManagement)),
        work("notation-versions")
            .seed(versions_seed())
            .check(
                "notation-majors",
                state(|ws| {
                    let parts = platform_containers(ws);
                    let exact = parts.iter().find(|o| has_minor_version(technology_of(o)));
                    if let Some(exact) = exact {
                        return no(format!(
                            "{} says {}: keep the major version alone",
                            exact.name,
                            technology_of(exact)
                        ));
                    }
                    let gone = versionless(ws).into_iter().next();
                    Ok(gone.map(|(gone, major)| {
                        format!(
                            "{} says {}: keep its major version, {major}",
                            gone.name,
                            gone.technology.as_deref().unwrap_or("nothing")
                        )
                    }))
                }),
            )
            .solve(majors())
            .nav(to_platform),
        work("notation-arrows")
            .seed(reply_seed())
            .check(
                "notation-one-arrow",
                state(|ws| {
                    Ok(replies(ws).first().map(|reply| {
                        format!(
                            "\"{}\" only says that an answer comes back: the line the other way implies it",
                            reply.label.as_deref().unwrap_or_default()
                        )
                    }))
                }),
            )
            .solve(part(|plan| {
                let gone: Vec<String> =
                    replies(&plan.state).iter().map(|c| c.id.clone()).collect();
                remove_lines(plan, |c| gone.contains(&c.id))
            })),
        work("notation-key")
            .check(
                "notation-key-meant",
                looking(|look| {
                    if look.nav.view != platform_view(look.ws) {
                        return no("Open Ride Platform's view: its key is the one to explain");
                    }
                    let open = unmeant(look.ws, look.key()?);
                    let more = if open.len() > 1 {
                        format!(", nor {} more", open.len() - 1)
                    } else {
                        String::new()
                    };
                    Ok(open.first().map(|open| {
                        format!(
                            "The key does not say yet what \"{}\" means{more}",
                            open.words
                        )
                    }))
                }),
            )
            .solve(solution(|plan| {
                // What the key of the open view lists, as the workspace says it.
                let Some(view) = opened(&plan.state, &platform_view(&plan.state))? else {
                    return Ok(());
                };
                let shown = tutorial_key(&plan.state, &view.id)?;
                let open: Vec<KeyEntry> =
                    unmeant(&plan.state, &shown).into_iter().cloned().collect();
                for entry in open {
                    if said(meaning_in(&plan.state, &entry.id)) {
                        continue;
                    }
                    plan.act(json!({
                        "type": "keyMeaningSet", "entry": entry.id, "label": entry.words,
                        "meaning": meaning_of(&entry),
                    }))?;
                }
                Ok(())
            }))
            .nav(to_platform),
    ]
}
