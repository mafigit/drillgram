//! Cases and sequences read into boxes, lines and messages (`importCases.ts`, SysML 7/10).

use std::collections::HashMap;

use super::requirements::{
    Row, expression_nodes, is_first, is_subject_row, only_braces, other_row, other_rows, plain,
    subject_of,
};
use super::{BoxOf, Fields, has_words, is_word, trimmed_start};
use crate::js;
use crate::sysml::sysml_name;
use crate::sysml_text::document::{Document, Element, ElementId, Reference};

/// `CASE_BOXES`.
pub const BOXES: &[&str] = &[
    "UseCaseDefinition",
    "UseCaseUsage",
    "AnalysisCaseDefinition",
    "AnalysisCaseUsage",
    "VerificationCaseDefinition",
    "VerificationCaseUsage",
    "OccurrenceDefinition",
    "OccurrenceUsage",
];

/// `caseBoxMetaclass`: an actor is a part usage owned as an actor.
pub fn metaclass(element: &Element) -> Option<&'static str> {
    (element.membership.as_deref() == Some("actor") && element.metaclass == "PartUsage")
        .then_some("ActorUsage")
}

/// `caseIsBox`: not a stakeholder, not the requirements' anonymous verification of a verify.
pub fn is_box(document: &Document, id: ElementId) -> bool {
    let element = document.element(id);
    let verifies = || {
        let any: BoxOf = &|_| Some("box".to_string());
        super::requirements::lines(document, id, Some("owner"), any).is_some()
    };
    element.membership.as_deref() != Some("stakeholder")
        && !(element.metaclass == "VerificationCaseUsage" && element.name.is_none() && verifies())
}

/// `isCaseText`: its box keeps a subject and an objective.
pub fn is_case(element: &Element) -> bool {
    BOXES.contains(&element.metaclass) && element.metaclass.contains("Case")
}

/// `empty`: a body that holds nothing at all.
fn empty(document: &Document, element: &Element) -> bool {
    element.members.is_empty()
        && expression_nodes(document, element).is_empty()
        && only_braces(document, element)
}

/// `isVerify`: `verify R;`, and no more.
fn is_verify(document: &Document, id: ElementId) -> bool {
    let element = document.element(id);
    let said = document.text_of(id).strip_prefix("verify");
    element.metaclass == "RequirementUsage"
        && element.membership.as_deref() == Some("verify")
        && said.is_some_and(|rest| rest.starts_with(js::is_space))
        && element.name.is_none()
        && plain(element, false)
        && empty(document, element)
        && element.references.len() == 1
        && element.references[0].role == "referenceSubsetting"
}

/// `caseObjective`: a case's first objective, its doc and the boxes it verifies; none when it says
/// more, or names what is no box.
pub fn objective(
    document: &Document,
    id: ElementId,
    owner: ElementId,
    box_of: BoxOf,
) -> Option<(Option<String>, Vec<String>)> {
    let element = document.element(id);
    let case = document.element(owner);
    if !is_case(case)
        || element.membership.as_deref() != Some("objective")
        || element.metaclass != "RequirementUsage"
        || !is_first(document, id, owner, "objective")
        || element.name.is_some()
        || !element.references.is_empty()
        || !plain(element, false)
        || !expression_nodes(document, element).is_empty()
    {
        return None;
    }
    let annotation = |id: &ElementId| {
        let member = document.element(*id);
        let said = member.annotation.as_ref();
        said.filter(|said| member.metaclass == "Documentation" && said.locale.is_none())
    };
    let doc = element.members.first().and_then(annotation);
    let rest = &element.members[usize::from(doc.is_some())..];
    let statements: Vec<ElementId> = rest
        .iter()
        .copied()
        .filter(|one| matches!(other_row(document, *one), None | Some(Row::Stakeholders)))
        .collect();
    let verification = matches!(
        case.metaclass,
        "VerificationCaseDefinition" | "VerificationCaseUsage"
    );
    if !statements.iter().all(|one| is_verify(document, *one))
        || !(statements.is_empty() || verification)
    {
        return None;
    }
    let named = |one: &ElementId| box_of(&document.element(*one).references[0]);
    let verifies: Vec<Option<String>> = statements.iter().map(named).collect();
    let verifies = verifies.into_iter().collect::<Option<Vec<String>>>()?;
    Some((doc.map(|said| said.body.clone()), verifies))
}

/// `isCaseRow` but its objective: a case's subject.
pub fn is_subject(document: &Document, id: ElementId, owner: ElementId) -> bool {
    is_case(document.element(owner)) && is_subject_row(document, id, owner)
}

/// `caseData`: the parts of a case's box: its subject and its objective.
pub fn data(document: &Document, id: ElementId, box_of: BoxOf, into: &mut Fields) {
    let element = document.element(id);
    if !is_case(element) {
        return;
    }
    let mut found = None;
    for member in &element.members {
        let read = objective(document, *member, id, box_of).map(|(doc, _)| (*member, doc));
        found = found.or(read);
    }
    if let Some(subject) = subject_of(document, id) {
        into.insert("subject".into(), subject);
    }
    if let Some((objective, doc)) = found {
        if let Some(doc) = doc {
            into.insert("objective".into(), doc.into());
        }
        objective_rows(document, objective, into);
    }
}

/// `caseRowsOf`: a case's rows of its objective's, its concerns and frames.
pub fn objective_rows(document: &Document, objective: ElementId, into: &mut Fields) {
    other_rows(document, objective, into, &[Row::Concerns, Row::Frames]);
}

/// `includeLine`: the use case an include in a box names, and the line's label.
pub fn include(
    document: &Document,
    id: ElementId,
    box_of: BoxOf,
) -> Option<(String, Option<String>)> {
    let element = document.element(id);
    let [reference] = &element.references[..] else {
        return None;
    };
    if element.metaclass != "IncludeUseCaseUsage"
        || !plain(element, false)
        || !empty(document, element)
    {
        return None;
    }
    let fits = if has_words(document.text_of(id), &["include", "use", "case"]) {
        matches!(reference.role, "typing" | "subsetting" | "specialization")
    } else {
        reference.role == "referenceSubsetting" && element.name.is_none()
    };
    let to = fits.then(|| box_of(reference)).flatten()?;
    Some((to, element.name.clone()))
}

/// A message as read (`SysmlTextMessage`): between two lifelines, by their elements.
#[derive(Clone)]
pub struct Message {
    pub element: ElementId,
    pub from: ElementId,
    pub to: ElementId,
    pub text: String,
    /// The event occurrences it starts and ends at, by their names in their lifelines.
    pub from_event: Option<String>,
    pub to_event: Option<String>,
    pub by_events: bool,
}

type IsBox<'a> = &'a dyn Fn(ElementId) -> bool;

/// What a box of the text is named by.
fn name_of(element: &Element) -> Option<&str> {
    element.name.as_deref().or_else(|| element.effective_name())
}

/// `sysmlMessage`: a message of a sequence, its ends boxes that stand in its owner, or in a box
/// there at any depth, or event occurrences in them; none when it is no such message.
pub fn message(document: &Document, id: ElementId, is_box: IsBox) -> Option<Message> {
    let element = document.element(id);
    let text = document.text_of(id);
    if element.metaclass != "FlowUsage"
        || !(has_words(text, &["message"]) || has_words(text, &["then", "message"]))
        || !plain(element, false)
        || !empty(document, element)
    {
        return None;
    }
    let of = |role: &str| -> Vec<&Reference> {
        let references = element.references.iter();
        references.filter(|one| one.role == role).collect()
    };
    let (ends, payloads) = (of("end"), of("payload"));
    if !matches!(ends.len(), 0 | 2)
        || payloads.len() > 1
        || ends.len() + payloads.len() != element.references.len()
    {
        return None;
    }
    let here = element.owner.map_or(&document.elements[..], |owner| {
        &document.element(owner).members
    });
    let stands_here = |one: ElementId| {
        let mut at = one;
        while document.element(at).owner != element.owner {
            match document.element(at).owner {
                Some(owner) if is_box(owner) => at = owner,
                _ => return false,
            }
        }
        let lifeline = document.element(one);
        lifeline.owner == element.owner
            || (lifeline.metaclass != "PortUsage"
                && boxes_named(document, here, name_of(lifeline), is_box) == 1)
    };
    let lifeline = |reference: &Reference| -> Option<(ElementId, Option<String>)> {
        let mut found = found(document, reference, is_box)?;
        let mut event: Vec<&str> = Vec::new();
        while document.element(found).metaclass == "EventOccurrenceUsage" && !is_box(found) {
            event.insert(0, document.element(found).name.as_deref()?);
            found = document.element(found).owner?;
        }
        (is_box(found) && stands_here(found))
            .then(|| (found, (!event.is_empty()).then(|| event.join("."))))
    };
    // `printSysmlMessage`
    let said: Vec<String> = [
        element.name.as_deref().map(sysml_name),
        (payloads.first()).map(|payload| format!("of {}", payload_text(text, &payload.text))),
    ]
    .into_iter()
    .flatten()
    .collect();
    let said = said.join(" ");
    if ends.is_empty() {
        let from = event_lifeline(document, id, here, "sourceEvent", is_box);
        let to = event_lifeline(document, id, here, "targetEvent", is_box);
        let (from, to) = (from?, to?);
        return (stands_here(from) && stands_here(to)).then_some(Message {
            element: id,
            from,
            to,
            text: said,
            from_event: None,
            to_event: None,
            by_events: true,
        });
    }
    let (from, to) = (lifeline(ends[0]), lifeline(ends[1]));
    let ((from, from_event), (to, to_event)) = (from?, to?);
    Some(Message {
        element: id,
        from,
        to,
        text: said,
        from_event,
        to_event,
        by_events: false,
    })
}

/// `boxesNamed`: how many boxes among these members, at any depth through boxes, are named so.
fn boxes_named(
    document: &Document,
    members: &[ElementId],
    name: Option<&str>,
    is_box: IsBox,
) -> usize {
    let boxes = members.iter().filter(|id| is_box(**id));
    boxes
        .map(|id| {
            let member = document.element(*id);
            usize::from(name_of(member) == name)
                + boxes_named(document, &member.members, name, is_box)
        })
        .sum()
}

/// `payloadText`: a message's payload as written, with how many of it where the text says so.
fn payload_text(text: &str, payload: &str) -> String {
    // `text.search(/\bof\b/)`, from the start where there is none.
    let word = |at: usize| !text[..at].ends_with(is_word) && !text[at + 2..].starts_with(is_word);
    let of = text
        .match_indices("of")
        .map(|(at, _)| at)
        .find(|at| word(*at));
    let of = of.unwrap_or(0);
    let many = text[of..].find(payload).and_then(|at| {
        // `/^\s*\[[^\[\]]*\]/`
        let after = &text[of + at + payload.len()..];
        let open = after.trim_start_matches(js::is_space).strip_prefix('[')?;
        let close = open
            .find(['[', ']'])
            .filter(|at| open[*at..].starts_with(']'))?;
        Some(&after[..after.len() - open.len() + close + 1])
    });
    format!("{payload}{}", many.unwrap_or_default())
}

/// `eventLifeline`: the one box whose event occurrence says where a message of no ends starts or ends.
fn event_lifeline(
    document: &Document,
    id: ElementId,
    here: &[ElementId],
    end: &str,
    is_box: IsBox,
) -> Option<ElementId> {
    fn walk(
        document: &Document,
        members: &[ElementId],
        is_box: IsBox,
        says: &dyn Fn(ElementId) -> bool,
        found: &mut Vec<ElementId>,
    ) {
        for id in members.iter().copied().filter(|id| is_box(*id)) {
            let member = document.element(id);
            if member.members.iter().any(|one| says(*one)) {
                found.push(id);
            }
            walk(document, &member.members, is_box, says, found);
        }
    }
    let name = document.element(id).name.as_deref()?;
    // `isEndEvent`: `event m.sourceEvent;`, and no more.
    let says = |one: ElementId| {
        let member = document.element(one);
        let [reference] = &member.references[..] else {
            return false;
        };
        member.metaclass == "EventOccurrenceUsage"
            && member.name.is_none()
            && member.members.is_empty()
            && reference.role == "referenceSubsetting"
            && reference.path == [[name], [end]]
    };
    let mut found = Vec::new();
    walk(document, here, is_box, &says, &mut found);
    match found[..] {
        [one] => Some(one),
        _ => None,
    }
}

/// What a name of a sequence finds: a box, itself or by what stands for it, else what it finds.
fn found(document: &Document, reference: &Reference, is_box: IsBox) -> Option<ElementId> {
    (document.resolve_to(reference, is_box)).or_else(|| document.resolve(reference))
}

/// `messageSuccession`: `first pong then ping;` between two messages of one owner, and no more.
pub fn succession(
    document: &Document,
    id: ElementId,
    is_box: IsBox,
) -> Option<(ElementId, ElementId)> {
    let element = document.element(id);
    let first = document
        .text_of(id)
        .strip_prefix("first")
        .and_then(trimmed_start);
    if element.metaclass != "SuccessionAsUsage"
        || first.is_none()
        || element.name.is_some()
        || !plain(element, false)
        || !empty(document, element)
        || element.after_then
        || element.references.len() != 2
        || element.references.iter().any(|one| one.role != "end")
    {
        return None;
    }
    let ends = [0, 1].map(|at| found(document, &element.references[at], is_box));
    let [Some(first), Some(then)] = ends else {
        return None;
    };
    let fits = |one: ElementId| {
        let message_of = document.element(one);
        message_of.owner == element.owner
            && message_of.name.is_some()
            && message(document, one, is_box).is_some()
    };
    (first != then && fits(first) && fits(then)).then_some((first, then))
}

/// `sysmlMessageOrder` of `messageOrderPairs`: messages in the order `then` and the successions
/// between them give, else in the order they come.
pub fn in_order(
    document: &Document,
    messages: &[Message],
    successions: &[(ElementId, ElementId)],
) -> Vec<Message> {
    let index: HashMap<ElementId, usize> = (messages.iter().enumerate())
        .map(|(at, message)| (message.element, at))
        .collect();
    let thens = (1..messages.len())
        .filter(|at| document.element(messages[*at].element).after_then)
        .map(|at| (at - 1, at));
    let said = successions
        .iter()
        .filter_map(|(first, then)| Some((*index.get(first)?, *index.get(then)?)));
    let pairs: Vec<(usize, usize)> = thens.chain(said).filter(|(a, b)| a != b).collect();
    let mut left: Vec<usize> = (0..messages.len()).collect();
    let mut order = Vec::new();
    while !left.is_empty() {
        let waits = |at: usize| pairs.iter().any(|(a, b)| *b == at && left.contains(a));
        let free = left.iter().position(|at| !waits(*at)).unwrap_or(0);
        order.push(messages[left.remove(free)].clone());
    }
    order
}
