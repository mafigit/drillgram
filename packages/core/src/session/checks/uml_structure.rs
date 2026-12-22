//! The hints of a component diagram and a composite structure (J109, `uml/structureHints.ts`):
//! where a port stands, what the interfaces a box names are, what a connector joins.

use super::parts::{Element, Hint, Layer, names, text, texts};
use super::uml::{by_name, called, metaclass_name, stray_ends};
use crate::session::diagram::specializes;

/// Whether a box of this metaclass may own ports: a class or a kind of one.
fn owns_ports(metaclass: &str) -> bool {
    specializes(metaclass, "Class")
}

/// The rules, in the reference's order.
pub(super) fn check(uml: &Layer) -> Vec<Hint> {
    let mut hints = port_owner(uml);
    hints.extend(provided_interface(uml));
    hints.extend(connector_end(uml));
    hints.extend(assembly_interfaces(uml));
    hints.extend(delegation_border(uml));
    hints
}

/// A port in no box, or on a box of UML that owns no ports; one drawn on a part is its type's.
fn port_owner(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for port in uml.objects.iter().filter(|o| o.metaclass == "Port") {
        let Some(parent) = port.parent() else {
            let said = format!(
                "{} stands in no box: UML gives a port to the class, component or node it belongs to",
                called(port)
            );
            hints.push(Hint::on_box("uml.port-owner", port.id(), said).info());
            continue;
        };
        let owner = uml.by_id.get(parent);
        let Some((owner, metaclass)) =
            owner.and_then(|o| Some((o, text(o.uml.as_ref()?, "metaclass")?)))
        else {
            continue;
        };
        if metaclass != "Property" && !owns_ports(metaclass) {
            let said = format!(
                "{} is on {} '{}': UML gives ports to classes, components and nodes, and shows them on parts",
                called(port),
                metaclass_name(metaclass),
                owner.name
            );
            hints.push(Hint::on_box("uml.port-owner", port.id(), said));
        }
    }
    hints
}

/// An interface provided or required by its name, when the box of that name is no interface.
fn provided_interface(uml: &Layer) -> Vec<Hint> {
    let named = by_name(uml);
    let mut hints = Vec::new();
    for o in &uml.objects {
        for (side, verb) in [("provided", "provides"), ("required", "requires")] {
            for name in texts(o.data, side) {
                let Some(others) = named.get(name) else {
                    continue;
                };
                if others.iter().any(|other| other.metaclass == "Interface") {
                    continue;
                }
                let said = format!(
                    "{} {verb} '{name}', which is {}, no interface: UML provides and requires interfaces only",
                    called(o),
                    called(others[0])
                );
                hints.push(Hint::on_box("uml.provided-interface", o.id(), said));
            }
        }
    }
    hints
}

/// A connector with an end that is no part or port, nor a component that stands for one.
fn connector_end(uml: &Layer) -> Vec<Hint> {
    let connectable =
        |end: &Element| matches!(end.metaclass, "Port" | "Property") || owns_ports(end.metaclass);
    let mut hints = Vec::new();
    for l in uml.lines.iter().filter(|l| l.metaclass == "Connector") {
        let which = ["which is no part or port", "which are no parts or ports"];
        if let Some((stray, which)) = stray_ends(l, connectable, which) {
            let said = format!(
                "{} ends at {stray}, {which}: UML's connector joins parts and ports, or the components that stand for them",
                l.called()
            );
            hints.push(Hint::on_line("uml.connector-end", &l.line.id, said));
        }
    }
    hints
}

/// An assembly whose end that requires names no interface its end that provides names.
fn assembly_interfaces(uml: &Layer) -> Vec<Hint> {
    let mut hints = Vec::new();
    for l in &uml.lines {
        if l.metaclass != "Connector" || text(l.data, "kind") != Some("assembly") {
            continue;
        }
        let required = texts(l.from.data, "required");
        let provided = texts(l.to.data, "provided");
        if required.is_empty()
            || provided.is_empty()
            || required.iter().any(|name| provided.contains(name))
        {
            continue;
        }
        let said = format!(
            "{} is an assembly of '{}', which requires {}, and '{}', which provides {}: UML's assembly joins an interface required to the same interface provided",
            l.called(),
            l.from.name(),
            names(required),
            l.to.name(),
            names(provided)
        );
        hints.push(Hint::on_line("uml.assembly-interfaces", &l.line.id, said));
    }
    hints
}

/// A delegation that crosses no border: neither end is a port of a box the other end stands in.
fn delegation_border(uml: &Layer) -> Vec<Hint> {
    // Whether `outer` is a port of a box that `inner` stands in, or is a port of a part of.
    let crosses = |outer: &Element, inner: &Element| {
        let Some(border) = outer.parent().filter(|_| outer.metaclass == "Port") else {
            return false;
        };
        let part = inner.parent().filter(|_| inner.metaclass == "Port");
        let around = part.and_then(|part| uml.by_id.get(part)?.parent.as_deref());
        inner.parent() == Some(border) || around == Some(border)
    };
    uml.lines
        .iter()
        .filter(|l| l.metaclass == "Connector" && text(l.data, "kind") == Some("delegation"))
        .filter(|l| !crosses(&l.from, &l.to) && !crosses(&l.to, &l.from))
        .map(|l| {
            let said = format!(
                "{} is a delegation that crosses no border: UML's delegation joins a port of a box to a part or port inside that box",
                l.called()
            );
            Hint::on_line("uml.delegation-border", &l.line.id, said)
        })
        .collect()
}
