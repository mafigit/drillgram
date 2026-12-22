//! Module 8 of the C4 course, code (`modules/m08.ts`): what a tool drew of Pricing cut down to the
//! three types that say what shape a tariff has.

use serde_json::{Map, Value, json};

use super::bike_share::{
    box_id, ensure_box, ensure_line, example, inside, move_card, point, put, shown_on, spec,
};
use super::example::{BoxKey, LineKey};
use super::lesson::{in_turn, part, parts_of, remove_boxes, role};
use crate::boxes::find_view;
use crate::event::Applied;
use crate::model::{Connection, ModelObject, Point, Size, Workspace};
use crate::tutorial::checks::{no, state};
use crate::tutorial::course::{Way, Written, work};
use crate::tutorial::matching::{find_object, same_name};
use crate::tutorial::plan::{Plan, Solution, line_between, with};

/// `MAX_CODE_BOXES`: at most this many boxes tell the story of the tariffs.
const MAX_CODE_BOXES: usize = 6;

/// `STORY`: the three types the view is about, with the other names that are right for them.
const TARIFF: (BoxKey, [&str; 3]) = (BoxKey::Tariff, ["ITariff", "Tariffs", "Tariff interface"]);
const TARIFFS: [(BoxKey, [&str; 3]); 2] = [
    (
        BoxKey::PerMinuteTariff,
        ["PerMinute", "Per Minute Tariff", "MinuteTariff"],
    ),
    (
        BoxKey::DayPassTariff,
        ["DayPass", "Day Pass Tariff", "DayPassTicket"],
    ),
];
const STORY: [(BoxKey, [&str; 3]); 3] = [TARIFF, TARIFFS[0], TARIFFS[1]];

/// `PRICE`: the operation every tariff answers, as Tariff names it.
fn price() -> Value {
    let uml = spec(BoxKey::Tariff).uml.clone().unwrap_or_default();
    uml.pointer("/operations/0").cloned().unwrap_or_default()
}

fn pricing_of(ws: &Workspace) -> Option<&ModelObject> {
    let names = ["Pricing Service", "Prices", "Price Calculator"];
    find_object(ws, &role(BoxKey::Pricing, &names))
}

/// `o.uml?.[key]` as text.
fn uml_text<'o>(uml: Option<&'o Value>, key: &str) -> Option<&'o str> {
    uml?.get(key)?.as_str()
}

/// `isCode`: a box of the kind or one drawn as a UML class or interface.
fn is_code(o: &ModelObject) -> bool {
    let metaclass = uml_text(o.uml.as_ref(), "metaclass");
    o.kind == "code" || matches!(metaclass, Some("Interface" | "Class"))
}

/// `typeOf`: a type of the story inside Pricing, by its name loosely, whatever kind it was drawn as.
fn type_of<'w>(ws: &'w Workspace, (key, names): &(BoxKey, [&str; 3])) -> Option<&'w ModelObject> {
    let name = &spec(*key).name;
    let parts = parts_of(ws, pricing_of(ws).map(|o| o.id.as_str()));
    let mut parts = parts.into_iter();
    parts.find(|o| same_name(&o.name, &[name]) || same_name(&o.name, names))
}

fn is_realization(line: &Connection) -> bool {
    uml_text(line.uml.as_ref(), "metaclass") == Some("Realization")
}

/// `gone`.
fn gone(key: BoxKey, why: &str) -> Option<String> {
    Some(format!(
        "{} is gone: Undo brings it back. {why}",
        spec(key).name
    ))
}

const NO_PRICING: &str = "There is no component Pricing yet";
const PROMISE: &str = "It is the promise every tariff keeps.";

/// `realised`: both tariffs realise Tariff.
fn realised(ws: &Workspace) -> Option<String> {
    let Some(tariff) = type_of(ws, &TARIFF) else {
        return gone(TARIFF.0, PROMISE);
    };
    TARIFFS.iter().find_map(|one| {
        let Some(of) = type_of(ws, one) else {
            return gone(one.0, "Both tariffs belong on this view.");
        };
        let (from, to) = (&of.name, &tariff.name);
        match line_between(ws, &of.id, &tariff.id) {
            None => Some(format!("There is no line from {from} to {to} yet")),
            Some(line) if is_realization(line) => None,
            Some(_) => Some(format!(
                "The line from {from} to {to} is no Realization yet: in its form, open Style and pick Realization under UML relationship"
            )),
        }
    })
}

/// The operations of a type, as its UML data has them.
fn operations_of(of: &ModelObject) -> Vec<Value> {
    let all = of.uml.as_ref().and_then(|uml| uml.get("operations"));
    all.and_then(Value::as_array).cloned().unwrap_or_default()
}

/// Whether one of them is Price, by its name loosely.
fn has_price(operations: &[Value]) -> bool {
    let price = price();
    let Some(price) = price.get("name").and_then(Value::as_str) else {
        return false;
    };
    let names = operations.iter().filter_map(|o| o.get("name")?.as_str());
    names.into_iter().any(|name| same_name(name, &[price]))
}

/// The visibility of a type that is not public.
fn hidden(of: &ModelObject) -> Option<&str> {
    uml_text(of.uml.as_ref(), "visibility").filter(|seen| *seen != "public")
}

/// `promised`: Tariff is public and names its one operation, Price; there is code nowhere but in
/// Pricing.
fn promised(ws: &Workspace) -> Option<String> {
    let Some(pricing) = pricing_of(ws) else {
        return Some(NO_PRICING.into());
    };
    let Some(tariff) = type_of(ws, &TARIFF) else {
        return gone(TARIFF.0, PROMISE);
    };
    let name = &tariff.name;
    if let Some(hidden) = hidden(tariff) {
        return Some(format!(
            "{name} is {hidden}: the whole Ride API calls it, so make it public"
        ));
    }
    if !has_price(&operations_of(tariff)) {
        let price = price();
        let price = price["name"].as_str().unwrap_or_default();
        return Some(format!(
            "{name} has no operation {price} yet: add it in the form of {name}"
        ));
    }
    let mut all = ws.model.objects.iter();
    let elsewhere = all.find(|o| is_code(o) && o.parent.as_ref() != Some(&pricing.id))?;
    Some(format!(
        "{} is code outside Pricing: this view is about one component",
        elsewhere.name
    ))
}

/// `drawn`: a type the tool drew inside Pricing, unless one of its name is there: its name and
/// words, no members.
fn drawn(
    plan: &mut Plan,
    pricing: &str,
    name: &str,
    details: Value,
    place: Point,
    size: Option<Size>,
) -> Applied<Option<String>> {
    let view = inside(pricing);
    let parts = parts_of(&plan.state, Some(pricing));
    let there = parts.iter().find(|o| o.name == name).map(|o| o.id.clone());
    if let Some(there) = there {
        if !shown_on(&plan.state, &view, &there)? {
            put(plan, &view, &there, Some(place))?;
        }
        return Ok(Some(there));
    }
    let made = plan.add(with(
        json!({
            "type": "objectAdded", "view": view, "kind": "code", "name": name, "details": details,
            "at": point(place),
        }),
        "size",
        size.map(|size| json!({ "width": size.width, "height": size.height })),
    ))?;
    if let Some(made) = &made {
        let on = find_view(&plan.state, &view);
        let now = on.and_then(|v| v.positions.get(made).copied());
        if now.is_some_and(|now| now != place) {
            move_card(plan, &view, made, place)?;
        }
    }
    Ok(made)
}

/// `drawnType`: a type of the story as the tool drew it: its name and its doc comment, none of its
/// members.
fn drawn_type(plan: &mut Plan, pricing: &str, key: BoxKey) -> Applied<()> {
    let of = spec(key);
    let details = json!({
        "technology": of.technology, "description": of.description,
        "uml": { "metaclass": uml_text(of.uml.as_ref(), "metaclass") },
    });
    drawn(plan, pricing, &of.name, details, of.at, of.size).map(drop)
}

/// `dumpSeed`, the fault of the fix step: every type the tool found in Pricing, twenty with the
/// tariffs, as a class diagram.
fn dump_seed() -> Solution {
    part(|plan| {
        let Some(pricing) = ensure_box(plan, BoxKey::Pricing)? else {
            return Ok(());
        };
        for (key, _) in STORY {
            drawn_type(plan, &pricing, key)?;
        }
        let example = example();
        let mut ids: Vec<(&str, Option<String>)> = Vec::new();
        for (name, place) in &example.dump {
            let details = json!({ "technology": "Go struct", "uml": { "metaclass": "Class" } });
            let made = drawn(plan, &pricing, name, details, *place, None)?;
            ids.push((name, made));
        }
        let view = inside(&pricing);
        let notation = find_view(&plan.state, &view).and_then(|v| v.notation.as_deref());
        if notation != Some("umlClass") {
            plan.act(json!({ "type": "viewNotationSet", "view": view, "notation": "umlClass" }))?;
        }
        let id = |name: &str| {
            let found = ids.iter().find(|(of, _)| *of == name);
            found.and_then(|(_, id)| id.clone())
        };
        let (tariff, factory) = (box_id(&plan.state, BoxKey::Tariff), id("TariffFactory"));
        let per_minute = box_id(&plan.state, BoxKey::PerMinuteTariff);
        let day_pass = box_id(&plan.state, BoxKey::DayPassTariff);
        for (from, to, label) in [
            (id("PricingHandler"), tariff, "Prices rides with"),
            (factory.clone(), per_minute, "Makes"),
            (factory, day_pass, "Makes"),
            (id("TariffRepository"), id("TariffRow"), "Loads"),
            (id("PriceCache"), id("Money"), "Keeps"),
        ] {
            let (Some(from), Some(to)) = (from, to) else {
                continue;
            };
            if plan.line(&from, &to).is_none() {
                plan.act(json!({
                    "type": "connected", "view": view, "from": from, "to": to, "label": label,
                    "uml": { "metaclass": "Dependency" },
                }))?;
            }
        }
        Ok(())
    })
}

/// `realisation`: a line of the example drawn as a Realization, also when it is there as some
/// other line.
fn realisation(key: LineKey) -> Solution {
    part(move |plan| {
        let id = ensure_line(plan, key)?;
        let mut lines = plan.state.model.connections.iter();
        let line = lines.find(|c| Some(&c.id) == id.as_ref());
        let Some(line) = line.filter(|line| !is_realization(line)) else {
            return Ok(());
        };
        let uml = line.uml.clone().unwrap_or_else(|| json!({}));
        let id = line.id.clone();
        plan.act(json!({
            "type": "connectionTyped", "connection": id,
            "uml": with(uml, "metaclass", Some("Realization")),
        }))
    })
}

/// `promise`: Tariff with its one operation, and public.
fn promise() -> Solution {
    part(|plan| {
        let Some(tariff) = type_of(&plan.state, &TARIFF) else {
            return Ok(());
        };
        let mut operations = operations_of(tariff);
        let has = has_price(&operations);
        if has && hidden(tariff).is_none() {
            return Ok(());
        }
        let mut uml = match &tariff.uml {
            Some(Value::Object(uml)) => uml.clone(),
            _ => Map::new(),
        };
        uml.shift_remove("visibility");
        uml.insert("metaclass".into(), json!("Interface"));
        if !has {
            operations.push(price());
        }
        uml.insert("operations".into(), json!(operations));
        let change = json!({
            "type": "objectEdited", "object": tariff.id, "name": tariff.name,
            "details": { "uml": uml },
        });
        plan.act(change)
    })
}

fn to_pricing(ws: &Workspace) -> Applied<Way> {
    let pricing = box_id(ws, BoxKey::Pricing).unwrap_or_default();
    Ok(Way::view(inside(&pricing)))
}

pub(super) fn steps() -> Vec<Written> {
    vec![
        work("code-dump")
            .seed(dump_seed())
            .check(
                "trimmed",
                state(|ws| {
                    let Some(pricing) = pricing_of(ws) else {
                        return no(NO_PRICING);
                    };
                    if type_of(ws, &TARIFF).is_none() {
                        let why = "It is the promise every tariff keeps, so it stays.";
                        return Ok(gone(TARIFF.0, why));
                    }
                    for one in &TARIFFS {
                        if type_of(ws, one).is_none() {
                            let why = "The next developer copies the tariffs there are, so both stay.";
                            return Ok(gone(one.0, why));
                        }
                    }
                    let parts = parts_of(ws, Some(&pricing.id)).len();
                    if parts <= MAX_CODE_BOXES {
                        return Ok(None);
                    }
                    no(format!(
                        "Pricing still shows {parts} boxes: at most {MAX_CODE_BOXES} tell the story of the tariffs"
                    ))
                }),
            )
            .solve(part(|plan| {
                let Some(pricing) = box_id(&plan.state, BoxKey::Pricing) else {
                    return Ok(());
                };
                let kept: Vec<Option<&str>> = STORY
                    .iter()
                    .map(|one| type_of(&plan.state, one).map(|o| o.id.as_str()))
                    .collect();
                let parts = parts_of(&plan.state, Some(&pricing));
                let rest = parts.iter().filter(|o| !kept.contains(&Some(&o.id)));
                let rest = rest.map(|o| o.id.clone()).collect();
                remove_boxes(plan, rest)?;
                for one in STORY {
                    if type_of(&plan.state, &one).is_none() {
                        drawn_type(plan, &pricing, one.0)?;
                    }
                }
                Ok(())
            }))
            .nav(to_pricing),
        work("code-realise")
            .check("realise", state(|ws| Ok(realised(ws))))
            .solve(in_turn([
                realisation(LineKey::PerMinuteIsTariff),
                realisation(LineKey::DayPassIsTariff),
            ]))
            .nav(to_pricing),
        work("code-promise")
            .check("promise", state(|ws| Ok(promised(ws))))
            .solve(promise())
            .nav(to_pricing),
    ]
}
