//! `validateDiagram` (`diagram/model.ts`) for what a reader made of a text: what the reference
//! would refuse, in its words and in the order it asks. Worded here is what a reader can come to;
//! the whole of the rules, without words, is `imported::is_valid`, which the import onto a view asks
//! too. Where that says no and nothing here says why, the reading is given up rather than answered in
//! other words.

use serde_json::Value;

use super::is_element_id;
use super::pattern::give_up;
use crate::boxes::{
    BOX_SHAPES, COLUMN_KEYS, ELEMENT_KINDS, FILL_COLOURS, LINE_COLOURS, LINE_STYLES,
    VIEW_NOTATIONS, can_have_shape, tidy_instances,
};
use crate::frames::GROUP_STYLES;
use crate::imported::{self, Chains, in_order};
use crate::quick::{HashMap, HashSet};
use crate::uml_data::{PSEUDOSTATE_KINDS, UML_METACLASSES, element_has, is_connection_metaclass};
use crate::valid::{
    AGGREGATIONS, CONNECTOR_KINDS, GATE_ENDS, IMPORT_VISIBILITIES, INTERACTION_OPERATORS,
    MESSAGE_KINDS, PARAMETER_DIRECTIONS, UML_PARTS, UML_VISIBILITIES, absent_or_text, among,
    is_interaction_id, is_text, is_time, optional, said,
};

/// What is wrong, in words; none when nothing is.
type Problem = Option<String>;

/// The items of a list of the diagram.
fn items<'v>(of: &'v Value, key: &str) -> impl Iterator<Item = &'v Value> {
    of.get(key).and_then(Value::as_array).into_iter().flatten()
}

fn text<'v>(of: &'v Value, key: &str) -> &'v str {
    of.get(key).and_then(Value::as_str).unwrap_or("")
}

/// `String(of[key])`, of a text or nothing.
fn as_said<'v>(of: &'v Value, key: &str) -> &'v str {
    of.get(key).and_then(Value::as_str).unwrap_or("undefined")
}

/// `JSON.stringify(of[key])`.
fn quoted(of: &Value, key: &str) -> String {
    of.get(key)
        .map_or_else(|| "undefined".into(), Value::to_string)
}

/// Whether a part is there and none of a list.
fn unknown(list: &[&str], of: &Value, key: &str) -> bool {
    of.get(key).is_some() && !among(list, of.get(key))
}

/// Why the reference refuses a diagram a reader made; none when it takes it.
pub(crate) fn problem(diagram: &Value) -> Problem {
    let found = worded(diagram);
    if found.is_none() && !imported::read_file(diagram).is_ok_and(|read| imported::is_valid(&read))
    {
        give_up("a diagram the reference would refuse in words the core does not have yet");
    }
    found
}

fn worded(diagram: &Value) -> Problem {
    let all = || items(diagram, "elements");
    let mut ids: HashSet<&str> = HashSet::default();
    if let Some(found) = all().find_map(|one| id_problem(&mut ids, one)) {
        return Some(found);
    }
    let by_id: HashMap<&str, &Value> = all().map(|one| (text(one, "id"), one)).collect();
    all()
        .find_map(shape_problem)
        .or_else(|| all().find_map(table_problem))
        .or_else(|| {
            let mut chains = Chains::default();
            let inside = |id: &str| by_id.get(id)?.get("inside")?.as_str();
            all().find_map(|one| inside_problem(&ids, &mut chains, &inside, one))
        })
        .or_else(|| all().find_map(region_problem))
        .or_else(|| all().find_map(instances_problem))
        .or_else(|| all().find_map(fill_problem))
        .or_else(|| all().find_map(icons_problem))
        .or_else(|| all().find_map(|one| stuck_problem(&by_id, one)))
        .or_else(|| all().find_map(element_uml_problem))
        .or_else(|| constraints_problem(diagram, &by_id))
        .or_else(|| {
            unknown(VIEW_NOTATIONS, diagram, "notation")
                .then(|| format!("Unknown notation: {}", as_said(diagram, "notation")))
        })
        .or_else(|| {
            let problem = interaction_problem(diagram.get("interaction")?, &ids)?;
            Some(format!("The interaction {problem}"))
        })
        .or_else(|| referred_problem(diagram))
        .or_else(|| boundary_problem(diagram, &ids))
        .or_else(|| enclosing_problem(diagram, &ids))
        .or_else(|| frames_problem(diagram, &ids))
        .or_else(|| relationships_problem(diagram, &ids))
}

fn id_problem<'v>(ids: &mut HashSet<&'v str>, element: &'v Value) -> Problem {
    let (id, kind) = (text(element, "id"), text(element, "kind"));
    if !is_element_id(id) {
        return Some(format!("Invalid element id: {}", quoted(element, "id")));
    }
    if !ids.insert(id) {
        return Some(format!("Duplicate element id: {id}"));
    }
    (element.get("technology").is_some() && matches!(kind, "person" | "softwareSystem" | "box"))
        .then(|| format!("A {kind} has no technology: {id}"))
}

fn shape_problem(element: &Value) -> Problem {
    element.get("shape")?;
    let (id, kind) = (text(element, "id"), text(element, "kind"));
    if unknown(BOX_SHAPES, element, "shape") {
        let shape = as_said(element, "shape");
        return Some(format!("Element {id} has an unknown shape: {shape}"));
    }
    (!can_have_shape(kind)).then(|| format!("A {kind} has no shape of its own to choose: {id}"))
}

/// `columnsProblem`, of columns of a table.
fn table_problem(element: &Value) -> Problem {
    element.get("columns")?;
    let id = text(element, "id");
    if text(element, "shape") != "table" {
        return Some(format!("Element {id} has columns but is no table"));
    }
    let problem = items(element, "columns").find_map(|column| {
        let name = text(column, "name");
        if !is_text(column.get("name")) {
            return Some("a column has no name".into());
        }
        if !absent_or_text(column.get("type")) {
            return Some(format!("the column {name} has an empty type"));
        }
        unknown(COLUMN_KEYS, column, "key").then(|| {
            let key = as_said(column, "key");
            format!("the column {name} has an unknown key: {key}")
        })
    })?;
    Some(format!("Element {id}: {problem}"))
}

fn inside_problem<'v>(
    ids: &HashSet<&str>,
    chains: &mut Chains<'v>,
    inside: &dyn Fn(&str) -> Option<&'v str>,
    element: &'v Value,
) -> Problem {
    let around = element.get("inside")?.as_str()?;
    let id = text(element, "id");
    if !ids.contains(around) {
        return Some(format!(
            "Element {id} stands inside an unknown element: {around}"
        ));
    }
    (!chains.end(id, inside)).then(|| format!("Element {id} stands inside itself"))
}

fn region_problem(element: &Value) -> Problem {
    element.get("region")?;
    let id = text(element, "id");
    if element.get("inside").is_none() {
        return Some(format!(
            "Element {id} stands in a region but inside no element"
        ));
    }
    (!is_text(element.get("region")))
        .then(|| format!("Element {id} stands in a region without a name"))
}

fn instances_problem(element: &Value) -> Problem {
    let instances = element.get("instances")?;
    let id = text(element, "id");
    if text(element, "kind") != "deploymentNode" {
        return Some(format!("Only a deployment node has instances: {id}"));
    }
    (tidy_instances(Some(instances)).as_deref() != instances.as_str())
        .then(|| format!("Element {id} has instances that are not a short count: {instances}"))
}

fn fill_problem(element: &Value) -> Problem {
    unknown(FILL_COLOURS, element, "fill").then(|| {
        let (id, fill) = (text(element, "id"), as_said(element, "fill"));
        format!("Element {id} has an unknown fill: {fill}")
    })
}

/// Icons are named as the app's own set names them: an icon the workspace holds (`own:…`) is none of a file.
fn icons_problem(element: &Value) -> Problem {
    let is_name = |icon: &Value| {
        let of_name = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-';
        (icon.as_str()).is_some_and(|name| {
            !name.is_empty() && !name.starts_with('-') && name.chars().all(of_name)
        })
    };
    let icons = element.get("icons")?;
    (!icons
        .as_array()
        .is_some_and(|icons| icons.iter().all(is_name)))
    .then(|| {
        let id = text(element, "id");
        format!("Element {id} has icons that are no names of icons")
    })
}

/// `isPortOf`: whether an element is a port, UML's or SysML's, which a box's border holds (J109).
fn is_port(element: &Value) -> bool {
    let is = |typed: &str, metaclass: &str| {
        (element.get(typed)).is_some_and(|data| text(data, "metaclass") == metaclass)
    };
    is("uml", "Port") || is("sysml", "PortUsage")
}

/// `portsOnThemselves`, of one port: whether what it is stuck on stands in or on it.
fn on_itself(by_id: &HashMap<&str, &Value>, port: &Value) -> bool {
    let mut passed = HashSet::default();
    let mut at = port.get("attachedTo").and_then(Value::as_str);
    while let Some(id) = at.filter(|id| passed.insert(*id)) {
        if id == text(port, "id") {
            return true;
        }
        at = by_id.get(id).and_then(|element| {
            let on = element.get("attachedTo").filter(|_| is_port(element));
            element.get("inside").or(on)?.as_str()
        });
    }
    false
}

/// Why a box that is stuck on another cannot be: only a sticky note is, and a port, on
/// what is there, no sticky note and nothing that stands in or on that port.
fn stuck_problem(by_id: &HashMap<&str, &Value>, element: &Value) -> Problem {
    let on = element.get("attachedTo")?.as_str()?;
    let id = text(element, "id");
    if text(element, "shape") != "stickyNote" && !is_port(element) {
        return Some(format!(
            "Element {id} is stuck on another but is no sticky note or port"
        ));
    }
    match by_id.get(on) {
        Some(other) if on != id => {
            if text(other, "shape") == "stickyNote" {
                return Some(format!("Sticky note {id} is stuck on another sticky note"));
            }
            (is_port(element) && on_itself(by_id, element))
                .then(|| format!("Port {id} is stuck on an element that stands in or on it: {on}"))
        }
        _ => Some(format!(
            "Sticky note {id} is stuck on an unknown element: {on}"
        )),
    }
}

fn element_uml_problem(element: &Value) -> Problem {
    let uml = element.get("uml")?;
    let id = text(element, "id");
    if let Some(problem) = uml_element_problem(uml) {
        return Some(format!("Element {id}: {problem}"));
    }
    uml.get("connection")
        .is_some()
        .then(|| format!("Element {id} names a connection: its relationship names it instead"))
}

/// `metaclassInWords`: "an instance specification".
fn in_words(metaclass: &str) -> String {
    let mut words = String::new();
    for c in metaclass.chars() {
        if c.is_ascii_uppercase() && words.ends_with(|before: char| before.is_ascii_lowercase()) {
            words.push(' ');
        }
        words.push(c.to_ascii_lowercase());
    }
    let article = if words.starts_with(['a', 'e', 'i', 'o', 'u']) {
        "an"
    } else {
        "a"
    };
    format!("{article} {words}")
}

/// `strayPartProblem`: the first part a box has that its metaclass has not.
fn stray_part(uml: &Value) -> Problem {
    /// The metaclasses with parts of their own, as `ELEMENT_PARTS` lists them.
    const OWNERS: &[&str] = &[
        "Pseudostate",
        "Class",
        "Component",
        "Port",
        "Property",
        "InstanceSpecification",
        "Profile",
        "InteractionUse",
        "Interaction",
        "Constraint",
    ];
    let metaclass = text(uml, "metaclass");
    let stray = UML_PARTS
        .iter()
        .find(|part| uml.get(**part).is_some() && !element_has(metaclass, part))?;
    let owners = OWNERS.iter().filter(|owner| element_has(owner, stray));
    let owners: Vec<String> = owners.map(|owner| in_words(owner)).collect();
    let said = match *stray {
        "kind" => "has a kind",
        "classifier" | "slots" => "has a classifier or slots",
        "applied" => "is applied",
        "type" => "has a type",
        "multiplicity" => "has a multiplicity",
        "provided" => "provides interfaces",
        "required" => "requires interfaces",
        "interaction" => "names an interaction",
        "specification" => "has a specification",
        _ => "constrains a connection",
    };
    Some(format!("only {} {said}", owners.join(" or ")))
}

/// `featureProblem`; `what` with its article before it.
fn feature_problem(feature: &Value, article: &str, what: &str, of_type: &str) -> Problem {
    if !said(feature.get("name")) {
        return Some(format!("{article} {what} has no name"));
    }
    let called = format!("the {what} {}", text(feature, "name"));
    if !optional(feature.get(of_type)) {
        return Some(format!("{called} has an empty type"));
    }
    if unknown(UML_VISIBILITIES, feature, "visibility") {
        let visibility = as_said(feature, "visibility");
        return Some(format!("{called} has an unknown visibility: {visibility}"));
    }
    if !optional(feature.get("multiplicity")) {
        return Some(format!("{called} has an empty multiplicity"));
    }
    (!optional(feature.get("defaultValue"))).then(|| format!("{called} has an empty default"))
}

fn operation_problem(operation: &Value) -> Problem {
    feature_problem(operation, "an", "operation", "returnType").or_else(|| {
        items(operation, "parameters").find_map(|parameter| {
            feature_problem(parameter, "a", "parameter", "type").or_else(|| {
                unknown(PARAMETER_DIRECTIONS, parameter, "direction").then(|| {
                    let direction = as_said(parameter, "direction");
                    format!("a parameter has an unknown direction: {direction}")
                })
            })
        })
    })
}

/// `taggedValuesProblem`: a value each, said, by stereotype and tag.
fn tagged_problem(uml: &Value) -> Problem {
    let is_said = |name: &String| said(Some(&Value::from(name.as_str())));
    let tagged = uml.get("taggedValues")?.as_object()?;
    tagged.iter().find_map(|(stereotype, values)| {
        let values = values.as_object().filter(|_| is_said(stereotype));
        let Some(values) = values else {
            return Some(format!(
                "its tagged values of {stereotype} are no object of a stereotype"
            ));
        };
        values.iter().find_map(|(tag, value)| {
            if !is_said(tag) {
                return Some(format!("a tagged value of {stereotype} has no tag"));
            }
            (!said(Some(value))).then(|| format!("its tagged value {tag} of {stereotype} is empty"))
        })
    })
}

fn slot_problem(slot: &Value) -> Problem {
    if !said(slot.get("feature")) {
        return Some("a slot has no feature".into());
    }
    let feature = text(slot, "feature");
    (!optional(slot.get("value"))).then(|| format!("the slot {feature} has an empty value"))
}

/// `umlElementProblem`, of the data a reader writes, whose lists are lists and flags `true`.
fn uml_element_problem(uml: &Value) -> Problem {
    let when = |wrong: bool, words: &str| wrong.then(|| words.to_owned());
    let unnamed = |list: &str, words: &str| {
        let wrong = items(uml, list).any(|name| !said(Some(name)));
        when(wrong, words)
    };
    if !among(UML_METACLASSES, uml.get("metaclass")) {
        let metaclass = as_said(uml, "metaclass");
        return Some(format!("it has an unknown UML metaclass: {metaclass}"));
    }
    if text(uml, "metaclass") == "Pseudostate" && !among(PSEUDOSTATE_KINDS, uml.get("kind")) {
        return Some(match uml.get("kind") {
            None => "it is a pseudostate of no kind".into(),
            Some(_) => format!(
                "it is a pseudostate of an unknown kind: {}",
                as_said(uml, "kind")
            ),
        });
    }
    stray_part(uml)
        .or_else(|| {
            unknown(UML_VISIBILITIES, uml, "visibility").then(|| {
                let visibility = as_said(uml, "visibility");
                format!("it has an unknown visibility: {visibility}")
            })
        })
        .or_else(|| {
            when(
                !optional(uml.get("classifier")),
                "it is an instance of an empty classifier",
            )
        })
        .or_else(|| tagged_problem(uml))
        .or_else(|| items(uml, "slots").find_map(slot_problem))
        .or_else(|| unnamed("stereotypes", "a stereotype has no name"))
        .or_else(|| {
            items(uml, "attributes").find_map(|one| feature_problem(one, "an", "attribute", "type"))
        })
        .or_else(|| items(uml, "operations").find_map(operation_problem))
        .or_else(|| unnamed("literals", "a literal has no name"))
        .or_else(|| when(!optional(uml.get("type")), "it has an empty type"))
        .or_else(|| {
            when(
                !optional(uml.get("multiplicity")),
                "it has an empty multiplicity",
            )
        })
        .or_else(|| {
            when(
                !absent_or_text(uml.get("specification")),
                "its specification is empty",
            )
        })
        .or_else(|| unnamed("provided", "a provided interface has no name"))
        .or_else(|| unnamed("required", "a required interface has no name"))
        .or_else(|| {
            let interaction = uml.get("interaction")?;
            (!is_interaction_id(Some(interaction))).then(|| {
                let id = as_said(uml, "interaction");
                format!("it names an interaction by an invalid id: {id}")
            })
        })
}

/// Each constraint a relationship names is a constraint of the diagram, on one relationship.
fn constraints_problem(diagram: &Value, by_id: &HashMap<&str, &Value>) -> Problem {
    let mut constraining: HashSet<&str> = HashSet::default();
    items(diagram, "relationships").find_map(|relationship| {
        let mut named = items(relationship, "constraints").filter_map(Value::as_str);
        named.find_map(|id| {
            let uml = by_id.get(id).and_then(|note| note.get("uml"));
            if uml.is_none_or(|uml| text(uml, "metaclass") != "Constraint") {
                let ends = ends_of(relationship);
                return Some(format!(
                    "The relationship {ends} names a constraint it has not: {id}"
                ));
            }
            (!constraining.insert(id))
                .then(|| format!("The constraint {id} is on two relationships"))
        })
    })
}

/// The interactions a diagram names, whole: their boxes, and what happens in them.
fn referred_problem(diagram: &Value) -> Problem {
    let referred = diagram.get("referred")?.as_object()?;
    referred.iter().find_map(|(id, one)| {
        let mut boxes: HashSet<&str> = HashSet::default();
        let wrong = items(one, "boxes").find(|of| {
            let id = text(of, "id");
            !is_element_id(id) || !boxes.insert(id) || !among(ELEMENT_KINDS, of.get("kind"))
        });
        if let Some(wrong) = wrong {
            let wrong = quoted(wrong, "id");
            return Some(format!("The interaction {id} has an invalid box: {wrong}"));
        }
        let problem = interaction_problem(one.get("interaction")?, &boxes)?;
        Some(format!("The interaction {id} {problem}"))
    })
}

/// Whether a boundary's members are elements, each once, in their order.
fn has_members_in_order(diagram: &Value, boundary: &Value) -> bool {
    let members: Vec<&str> = items(boundary, "members")
        .filter_map(Value::as_str)
        .collect();
    in_order(
        items(diagram, "elements").map(|one| text(one, "id")),
        &members,
    )
}

/// Whether a boundary's id is a box's. One without an id has passed for the word `undefined` before,
/// as JavaScript's patterns take it, and is no box's.
fn is_taken(boundary: &Value, ids: &HashSet<&str>) -> bool {
    boundary.get("id").is_some() && ids.contains(text(boundary, "id"))
}

fn boundary_problem(diagram: &Value, ids: &HashSet<&str>) -> Problem {
    let boundary = diagram.get("boundary")?;
    let (id, kind) = (as_said(boundary, "id"), text(boundary, "kind"));
    if !is_element_id(id) {
        return Some(format!("Invalid boundary id: {}", quoted(boundary, "id")));
    }
    if is_taken(boundary, ids) {
        return Some(format!("The boundary has an element's id: {id}"));
    }
    if !matches!(kind, "softwareSystem" | "container") {
        return Some(format!(
            "A boundary is a software system or a container, not a {kind}"
        ));
    }
    if !has_members_in_order(diagram, boundary) {
        return Some("The members of the boundary are known elements, each once, in the order of the elements".into());
    }
    let problem = uml_element_problem(boundary.get("uml")?)?;
    Some(format!("The boundary {id}: {problem}"))
}

fn enclosing_problem(diagram: &Value, ids: &HashSet<&str>) -> Problem {
    let enclosing = diagram.get("enclosing")?;
    let Some(boundary) = diagram.get("boundary") else {
        return Some("A boundary around (enclosing) needs a boundary inside it".into());
    };
    let (id, kind) = (as_said(enclosing, "id"), text(enclosing, "kind"));
    if !is_element_id(id) || is_taken(enclosing, ids) || enclosing.get("id") == boundary.get("id") {
        return Some(format!(
            "Invalid id of the boundary around (enclosing): {}",
            quoted(enclosing, "id")
        ));
    }
    if !matches!(kind, "softwareSystem" | "container") {
        return Some(format!(
            "A boundary around (enclosing) is a software system or a container, not a {kind}"
        ));
    }
    let inner: HashSet<&Value> = items(boundary, "members").collect();
    if !has_members_in_order(diagram, enclosing)
        || items(enclosing, "members").any(|id| inner.contains(id))
    {
        return Some("The members of the boundary around (enclosing) are known elements outside the boundary, each once, in the order of the elements".into());
    }
    let problem = uml_element_problem(enclosing.get("uml")?)?;
    Some(format!("The boundary around {id}: {problem}"))
}

fn frames_problem(diagram: &Value, ids: &HashSet<&str>) -> Problem {
    let known: HashSet<&str> = items(diagram, "frames")
        .map(|frame| text(frame, "id"))
        .collect();
    items(diagram, "frames").find_map(|frame| {
        let id = text(frame, "id");
        if unknown(GROUP_STYLES, frame, "style") {
            let style = as_said(frame, "style");
            return Some(format!("Frame {id} has an unknown style: {style}"));
        }
        if unknown(LINE_COLOURS, frame, "colour") {
            let colour = as_said(frame, "colour");
            return Some(format!("Frame {id} has an unknown colour: {colour}"));
        }
        if frame.get("parent").is_some() && !known.contains(text(frame, "parent")) {
            return Some(format!("Frame {id} stands in an unknown frame"));
        }
        items(frame, "members")
            .any(|member| !member.as_str().is_some_and(|member| ids.contains(member)))
            .then(|| format!("Frame {id} holds an unknown element"))
    })
}

fn ends_of(relationship: &Value) -> String {
    let (from, to) = (text(relationship, "from"), text(relationship, "to"));
    format!("{from} -> {to}")
}

fn relationships_problem(diagram: &Value, ids: &HashSet<&str>) -> Problem {
    let boundary = diagram.get("boundary").map(|one| text(one, "id"));
    let enclosing = diagram.get("enclosing").map(|one| text(one, "id"));
    let ends = |of: &'_ Value| ["from", "to"].map(|end| text(of, end).to_owned());
    if let Some(enclosing) = enclosing
        && items(diagram, "relationships").any(|one| ends(one).iter().any(|end| end == enclosing))
    {
        return Some("No relationship runs to or from the boundary around (enclosing)".into());
    }
    items(diagram, "relationships").find_map(|one| {
        let called = || format!("Relationship {}", ends_of(one));
        if unknown(LINE_COLOURS, one, "colour") {
            let colour = as_said(one, "colour");
            return Some(format!("{} has an unknown colour: {colour}", called()));
        }
        if unknown(LINE_STYLES, one, "line") {
            let line = as_said(one, "line");
            return Some(format!("{} has an unknown line: {line}", called()));
        }
        if let Some(problem) = one.get("uml").and_then(connection_problem) {
            return Some(format!("{}: {problem}", called()));
        }
        ends(one)
            .iter()
            .find(|end| !ids.contains(end.as_str()) && Some(end.as_str()) != boundary)
            .map(|end| format!("{} refers to an unknown element: {end}", called()))
    })
}

/// `umlConnectionProblem`, of the data a reader writes.
fn connection_problem(uml: &Value) -> Problem {
    let metaclass = as_said(uml, "metaclass");
    if !is_connection_metaclass(metaclass) {
        return Some(format!("it has an unknown UML metaclass: {metaclass}"));
    }
    if !optional(uml.get("extensionPoint")) {
        return Some("it has an empty extension point".into());
    }
    let mut parts = ["trigger", "guard", "effect"].into_iter();
    if let Some(part) = parts.find(|part| !optional(uml.get(*part))) {
        return Some(format!("its {part} is empty"));
    }
    if unknown(IMPORT_VISIBILITIES, uml, "visibility") {
        let visibility = as_said(uml, "visibility");
        return Some(format!("it has an unknown visibility: {visibility}"));
    }
    if !optional(uml.get("association")) {
        return Some("its association is empty".into());
    }
    if unknown(CONNECTOR_KINDS, uml, "kind") {
        let kind = as_said(uml, "kind");
        return Some(format!("it is a connector of an unknown kind: {kind}"));
    }
    ["source", "target"].into_iter().find_map(|which| {
        let end = uml.get(which)?;
        let empty = ["multiplicity", "role"]
            .into_iter()
            .find(|part| !optional(end.get(*part)));
        if let Some(part) = empty {
            return Some(format!("its {which} end has an empty {part}"));
        }
        unknown(AGGREGATIONS, end, "aggregation").then(|| {
            let aggregation = as_said(end, "aggregation");
            format!("its {which} end has an unknown aggregation: {aggregation}")
        })
    })
}

/// What `interactionProblem` gathers while it reads the fragments.
struct Fragments<'v> {
    objects: HashSet<&'v str>,
    ids: HashSet<&'v str>,
    refs: HashSet<&'v str>,
    /// The messages on a gate of a ref: their ids and the ref's.
    gated: Vec<(&'v str, &'v str)>,
}

/// `interactionProblem` (`uml/interaction.ts`), of an interaction a reader wrote; its lifelines are
/// among `boxes`.
pub(crate) fn interaction_problem(interaction: &Value, boxes: &HashSet<&str>) -> Problem {
    let mut read = Fragments {
        objects: HashSet::default(),
        ids: HashSet::default(),
        refs: HashSet::default(),
        gated: Vec::new(),
    };
    for lifeline in items(interaction, "lifelines") {
        let object = text(lifeline, "object");
        if !boxes.contains(object) {
            return Some(format!("has a lifeline that is no card of it: {object}"));
        }
        if !read.objects.insert(object) {
            return Some(format!("has two lifelines of {object}"));
        }
    }
    if let Some(problem) = fragments_problem(interaction, &mut read) {
        return Some(problem);
    }
    let mut gated = read.gated.iter();
    if let Some((id, _)) = gated.find(|(_, on)| !read.refs.contains(on)) {
        return Some(format!(
            "has a message on a gate of what is no ref of it: {id}"
        ));
    }
    timing_problem(interaction, &read.objects)
}

fn fragments_problem<'v>(of: &'v Value, read: &mut Fragments<'v>) -> Problem {
    items(of, "fragments").find_map(|f| {
        let id = text(f, "id");
        if id.is_empty() {
            return Some("has a fragment without an id".into());
        }
        if !read.ids.insert(id) {
            return Some(format!("has two fragments with the id {id}"));
        }
        if f.get("kind").is_some() {
            message_problem(f, id, read)
        } else {
            combined_problem(f, id, read)
        }
    })
}

fn message_problem<'v>(f: &'v Value, id: &'v str, read: &mut Fragments<'v>) -> Problem {
    if !among(MESSAGE_KINDS, f.get("kind")) {
        let kind = as_said(f, "kind");
        return Some(format!("has a message of an unknown kind: {kind}"));
    }
    let wrong = if !read.objects.contains(text(f, "from")) || !read.objects.contains(text(f, "to"))
    {
        "between what are no lifelines of it"
    } else if !is_text(f.get("text")) {
        "without text"
    } else if !absent_or_text(f.get("operation")) {
        "with an invalid operation"
    } else if !absent_or_text(f.get("connection")) {
        "with an invalid connection"
    } else if f.get("at").is_some() && !is_time(f.get("at")) {
        "at an invalid time"
    } else if f
        .get("gate")
        .is_some_and(|gate| !among(GATE_ENDS, gate.get("end")) || !is_text(gate.get("name")))
    {
        "on an invalid gate"
    } else {
        let on = f.get("gate").and_then(|gate| gate.get("ref")?.as_str());
        read.gated.extend(on.map(|on| (id, on)));
        return None;
    };
    Some(format!("has a message {wrong}: {id}"))
}

fn combined_problem<'v>(f: &'v Value, id: &'v str, read: &mut Fragments<'v>) -> Problem {
    let operator = as_said(f, "operator");
    if operator == "ref" {
        read.refs.insert(id);
    }
    if !INTERACTION_OPERATORS.contains(&operator) {
        return Some(format!(
            "has a fragment with an unknown operator: {operator}"
        ));
    }
    let has_operands = items(f, "operands").next().is_some();
    let shaped = if operator == "ref" {
        !has_operands && is_text(f.get("text"))
    } else {
        has_operands
    };
    if !shaped {
        return Some(format!("has an invalid {operator} fragment: {id}"));
    }
    if !absent_or_text(f.get("text")) {
        return Some(format!("has a fragment with an invalid text: {id}"));
    }
    if f.get("interaction").is_some() && !is_interaction_id(f.get("interaction")) {
        return Some(format!(
            "has a fragment that names an interaction by an invalid id: {id}"
        ));
    }
    let covers = f.get("covers").and_then(Value::as_array);
    let covers_lifelines = |covers: &Vec<Value>| {
        let mut ids = covers.iter().map(Value::as_str);
        !covers.is_empty() && ids.all(|id| id.is_some_and(|id| read.objects.contains(id)))
    };
    if !covers.is_none_or(covers_lifelines) {
        return Some(format!(
            "has a fragment that covers what are no lifelines of it: {id}"
        ));
    }
    items(f, "operands").find_map(|operand| {
        if !absent_or_text(operand.get("guard")) {
            return Some(format!("has an operand with an invalid guard in {id}"));
        }
        fragments_problem(operand, read)
    })
}

/// `timingProblem` (`uml/timing.ts`): an interaction's state changes and its constraints.
fn timing_problem(interaction: &Value, lifelines: &HashSet<&str>) -> Problem {
    let changes = ("stateChanges", "state change");
    [changes, ("timeConstraints", "constraint")]
        .into_iter()
        .find_map(|(key, what)| {
            let mut ids: HashSet<&str> = HashSet::default();
            items(interaction, key).find_map(|item| {
                let id = text(item, "id");
                if id.is_empty() {
                    return Some(format!("has a {what} without an id"));
                }
                if !ids.insert(id) {
                    return Some(format!("has two {what}s with the id {id}"));
                }
                if !lifelines.contains(text(item, "lifeline")) {
                    return Some(format!("has a {what} of what is no lifeline of it: {id}"));
                }
                let fits = if key == changes.0 {
                    is_time(item.get("at")) && is_text(item.get("state"))
                } else {
                    let time = |key: &str| item.get(key).and_then(Value::as_f64);
                    let to = item.get("to");
                    is_time(item.get("from"))
                        && (to.is_none() || (is_time(to) && time("to") >= time("from")))
                        && is_text(item.get("text"))
                };
                (!fits).then(|| format!("has an invalid {what}: {id}"))
            })
        })
}
