//! The hints of an object diagram and a deployment diagram (J110, `uml/instanceHints.ts`): an object
//! of a classifier there is, its slots, its links, a «device» on a node. An object names its
//! classifier, a slot its attribute, a link its association by their names, checked here.

use std::collections::HashMap;

use serde_json::Value;

use super::parts::{Element, Hint, Layer, ancestry, list, name_of, text, texts};
use super::profile::literal_of;
use super::uml::{by_name, called, generals_of, repeated, stray_ends};
use crate::session::diagram::{specializes, stereotype_for};
use crate::session::read::profiles_of;

type Named<'l, 'w> = HashMap<&'w str, Vec<&'l Element<'w>>>;

/// What an object's classifier's name means (`classifierNamed`).
enum Classifier<'l, 'w> {
    Is(&'l Element<'w>),
    /// A box of that name that is no classifier.
    Other(&'l Element<'w>),
    None,
}

fn classifier_named<'l, 'w>(named: &Named<'l, 'w>, name: &str) -> Classifier<'l, 'w> {
    let Some(others) = named.get(name) else {
        return Classifier::None;
    };
    let is = others
        .iter()
        .find(|o| specializes(o.metaclass, "Classifier"));
    is.map_or(Classifier::Other(others[0]), |o| Classifier::Is(o))
}

fn is_object(o: &Element) -> bool {
    o.metaclass == "InstanceSpecification"
}

/// An object with the classifier it is of, when there is one, and that classifier's attributes.
struct Typed<'l, 'w> {
    object: &'l Element<'w>,
    classifier: &'l Element<'w>,
    attributes: Vec<&'w Value>,
}

/// The rules, in the reference's order.
pub(super) fn check(uml: &Layer) -> Vec<Hint> {
    let named = by_name(uml);
    let typed = typed_objects(uml, &named);
    let mut hints = instance_classifier(uml, &named);
    hints.extend(slot_feature(&typed));
    hints.extend(slot_value_of_type(&typed));
    hints.extend(link_end(uml));
    hints.extend(link_association(uml, &named));
    hints.extend(device(uml));
    hints
}

/// An object of a classifier the workspace does not have, or of a box that is no classifier.
fn instance_classifier(uml: &Layer, named: &Named) -> Vec<Hint> {
    let mut hints = Vec::new();
    for o in uml.objects.iter().filter(|o| is_object(o)) {
        let Some(name) = text(o.data, "classifier") else {
            continue;
        };
        let of = format!("{} is of '{name}'", called(o));
        let why = "UML's object is an instance of a classifier";
        let hint = |said| Hint::on_box("uml.instance-classifier", o.id(), said);
        match classifier_named(named, name) {
            Classifier::Is(_) => {}
            Classifier::Other(other) => hints.push(hint(format!(
                "{of}, which is {}, no classifier: {why}",
                called(other)
            ))),
            Classifier::None => hints.push(
                hint(format!(
                    "{of}, which the workspace has no classifier of: {why}"
                ))
                .info(),
            ),
        }
    }
    hints
}

/// `typedObjects`: each object with its classifier and that one's attributes, its own first, then
/// those of the classifiers it specializes.
fn typed_objects<'l, 'w>(uml: &'l Layer<'w>, named: &Named<'l, 'w>) -> Vec<Typed<'l, 'w>> {
    // By every line of generalization, whatever its ends are (`generalizationChain`).
    let mut general: HashMap<&str, Vec<&str>> = HashMap::new();
    for c in &uml.ws.model.connections {
        if crate::uml::metaclass(c.uml.as_ref()) == Some("Generalization") {
            general.entry(&c.from).or_default().push(&c.to);
        }
    }
    let mut typed = Vec::new();
    for object in uml.objects.iter().filter(|o| is_object(o)) {
        let name = text(object.data, "classifier");
        let Some(Classifier::Is(classifier)) = name.map(|name| classifier_named(named, name))
        else {
            continue;
        };
        let attributes = ancestry(&general, classifier.id())
            .into_iter()
            .filter_map(|id| uml.by_id.get(id)?.uml.as_ref())
            .flat_map(|data| list(data, "attributes"))
            .collect();
        typed.push(Typed {
            object,
            classifier,
            attributes,
        });
    }
    typed
}

fn feature_of(slot: &Value) -> &str {
    text(slot, "feature").unwrap_or("undefined")
}

/// A slot of an attribute the object's classifier has not, and an attribute filled in two slots.
fn slot_feature(typed: &[Typed]) -> Vec<Hint> {
    let mut hints = Vec::new();
    for one in typed {
        let slots = list(one.object.data, "slots");
        let mut hint =
            |said: String| hints.push(Hint::on_box("uml.slot-feature", one.object.id(), said));
        let known = |name: &str| one.attributes.iter().any(|a| name_of(a) == name);
        for name in slots.iter().map(feature_of).filter(|name| !known(name)) {
            hint(format!(
                "{} has a slot '{name}', which {} has no attribute of: UML fills a slot for an attribute of the object's classifier",
                called(one.object),
                called(one.classifier)
            ));
        }
        for (feature, count) in repeated(slots.iter().map(feature_of)) {
            hint(format!(
                "{} has {count} slots '{feature}': UML fills an attribute in one slot",
                called(one.object)
            ));
        }
    }
    hints
}

/// A slot's value that is no literal of its attribute's type; `null` is of any.
fn slot_value_of_type(typed: &[Typed]) -> Vec<Hint> {
    let mut hints = Vec::new();
    for one in typed {
        for slot in list(one.object.data, "slots") {
            let feature = feature_of(slot);
            let attribute = one.attributes.iter().find(|a| name_of(a) == feature);
            let (Some(value), Some(kind)) =
                (text(slot, "value"), attribute.and_then(|a| text(a, "type")))
            else {
                continue;
            };
            if value != "null" && literal_of(kind, value) == Some(false) {
                let said = format!(
                    "{} has '{feature} = {value}', which is no {kind}, the type of '{feature}': UML wants a value of the attribute's type",
                    called(one.object)
                );
                hints.push(Hint::on_box("uml.slot-value", one.object.id(), said));
            }
        }
    }
    hints
}

/// A link with an end that is no object.
fn link_end(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for l in uml.lines.iter().filter(|l| l.metaclass == "Link") {
        let which = ["which is no object", "which are no objects"];
        if let Some((stray, which)) = stray_ends(l, is_object, which) {
            let said = format!(
                "{} ends at {stray}, {which}: UML's link joins objects",
                l.called()
            );
            hints.push(Hint::on_line("uml.link-end", &l.line.id, said));
        }
    }
    hints
}

/// A link between objects that is of no association, of one the workspace does not have, or of one
/// that does not join the objects' classes, or classes they specialize.
fn link_association(uml: &Layer, named: &Named) -> Vec<Hint> {
    let general = generals_of(uml);
    let class_of = |o: &Element| match classifier_named(named, text(o.data, "classifier")?) {
        Classifier::Is(found) => Some(*found),
        _ => None,
    };
    let mut hints = Vec::new();
    for l in uml.lines.iter().filter(|l| l.metaclass == "Link") {
        if !is_object(&l.from) || !is_object(&l.to) {
            continue;
        }
        let hint = |said: String| {
            let said = format!("{} {said}", l.called());
            Hint::on_line("uml.link-association", &l.line.id, said)
        };
        let Some(name) = text(l.data, "association") else {
            let said = "names no association: UML's link is an instance of an association";
            hints.push(hint(said.into()).info());
            continue;
        };
        let mut associations = uml
            .lines
            .iter()
            .filter(|a| a.metaclass == "Association" && a.line.label.as_deref() == Some(name))
            .peekable();
        if associations.peek().is_none() {
            hints.push(hint(format!(
                "is of '{name}', which the workspace has no association of: UML's link is an instance of an association"
            )));
            continue;
        }
        let (Some(a), Some(b)) = (class_of(&l.from), class_of(&l.to)) else {
            continue;
        };
        let (up, down) = (ancestry(&general, a.id()), ancestry(&general, b.id()));
        let joins = associations.any(|c| {
            let (from, to) = (c.from.id(), c.to.id());
            (up.contains(&from) && down.contains(&to)) || (up.contains(&to) && down.contains(&from))
        });
        if !joins {
            hints.push(hint(format!(
                "is of '{name}', which does not join '{}' and '{}', the classes of its objects: UML's link joins objects of the classes its association joins",
                a.name(),
                b.name()
            )));
        }
    }
    hints
}

/// «device» on what is no node, unless a profile of the workspace defines it.
fn device(uml: &Layer) -> Vec<Hint> {
    let profiles = profiles_of(uml.ws);
    uml.objects
        .iter()
        .filter(|o| texts(o.data, "stereotypes").contains(&"device") && o.metaclass != "Node")
        .filter(|o| stereotype_for(uml.ws, o.id(), "device", &profiles).is_none())
        .map(|o| {
            let said = format!(
                "{} has «device»: UML's device is a node of hardware, so «device» goes on a node only",
                called(o)
            );
            Hint::on_box("uml.device", o.id(), said)
        })
        .collect()
}
