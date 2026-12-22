//! What a SysML view's text says of its boxes (`packages/model/src/sysml/text/importViews.ts`) and
//! what an edit of its filters does (`viewFiltered.ts`, with `filterContext.ts`): the parser's side
//! of the event `viewSysmlSet`, which the web app runs in its worker of SysML text.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde_json::{Map, Value, json};

use super::cst::{Child, NodeId};
use super::document::{Document, Element, ElementId, parse};
use super::errors::{Fault, TOO_DEEP};
use super::filters::{At, Judged, Names, Verdict, condition_of, evaluate, parse_filter};
use super::parser::Language;
use crate::js;
use crate::model::{ModelObject, Workspace};

/// A filter of a view, ready to evaluate (`SysmlViewFilter`).
#[derive(Clone)]
pub struct ViewFilter {
    pub condition: At,
    pub names: Names,
    /// As it is written.
    pub text: String,
}

/// A filter that could not be evaluated for an element, and why.
#[derive(Clone, Debug, PartialEq)]
pub struct Undecided {
    pub filter: String,
    pub why: String,
}

/// An element an expose brings past its filters (`SysmlShown`).
pub struct Shown {
    pub element: ElementId,
    pub undecided: Option<Undecided>,
}

/// `isSysmlViewElement`.
pub fn is_view(element: &Element) -> bool {
    matches!(element.metaclass, "ViewUsage" | "ViewDefinition")
}

/// `isExposingSubview`: an unnamed view inside a view that says nothing but `expose`s, a part of the
/// view around it.
fn is_exposing_subview(document: &Document, element: &Element) -> bool {
    element.metaclass == "ViewUsage"
        && element
            .owner
            .is_some_and(|owner| is_view(document.element(owner)))
        && element.name.is_none()
        && element.short_name.is_none()
        && element.references.is_empty()
        && (element.members.iter()).all(|id| document.element(*id).metaclass == "Expose")
}

/// The exposes of the unnamed views inside a view that only expose (`exposingSubviews`).
pub fn exposes_of_subviews(document: &Document, view: ElementId) -> Vec<ElementId> {
    let members = document.element(view).members.iter();
    members
        .map(|id| document.element(*id))
        .filter(|member| is_exposing_subview(document, member))
        .flat_map(|subview| subview.members.iter().copied())
        .collect()
}

/// The `expose`s of a view itself.
pub fn exposes(document: &Document, view: ElementId) -> Vec<ElementId> {
    let members = document.element(view).members.iter().copied();
    members
        .filter(|id| document.element(*id).metaclass == "Expose")
        .collect()
}

/// `exposedBy`: the elements an `expose` exposes, in the order of the text.
fn exposed_by(document: &Document, expose: ElementId) -> Vec<ElementId> {
    fn all(document: &Document, element: ElementId, into: &mut Vec<ElementId>) {
        for member in &document.element(element).members {
            into.push(*member);
            all(document, *member, into);
        }
    }
    let expose = document.element(expose);
    let target = expose
        .reference("import")
        .and_then(|reference| document.resolve(reference));
    let (Some(target), Some(import)) = (target, &expose.import) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    if !import.namespace {
        found.push(target);
    }
    if import.recursive {
        all(document, target, &mut found);
    } else if import.namespace {
        found.extend(&document.element(target).members);
    }
    found
}

/// `filterText`: a condition as written, without the brackets of one after an expose.
fn filter_text(document: &Document, condition: NodeId) -> String {
    let printed = document.tree.print(Child::Node(condition));
    let text = js::trim(&printed);
    let text = text
        .strip_prefix('[')
        .map_or(text, |rest| rest.trim_start_matches(js::is_space));
    text.strip_suffix(']')
        .map_or(text, |rest| rest.trim_end_matches(js::is_space))
        .to_string()
}

fn filter_in(document: &Rc<Document>, owner: ElementId, node: NodeId) -> ViewFilter {
    ViewFilter {
        condition: At {
            document: Rc::clone(document),
            node,
        },
        names: Names::In(owner),
        text: filter_text(document, node),
    }
}

/// `ownFilters`: a view's own `filter`s, as written in its body.
pub fn own_filters(document: &Rc<Document>, view: ElementId) -> Vec<ViewFilter> {
    let members = document.element(view).members.iter();
    members
        .filter(|id| document.element(**id).metaclass == "ElementFilter")
        .filter_map(|id| {
            let node = condition_of(document, document.element(*id).node)?;
            Some(filter_in(document, *id, node))
        })
        .collect()
}

/// `inheritedFilters`: the filters a view takes from the views and view defs of the text it is typed
/// by or specializes, however far up.
pub fn inherited_filters(document: &Rc<Document>, view: ElementId) -> Vec<ViewFilter> {
    fn visit(
        document: &Rc<Document>,
        at: ElementId,
        seen: &mut Vec<ElementId>,
        found: &mut Vec<ViewFilter>,
    ) {
        if seen.len() > DEEPEST_VIEW {
            document.give_up();
            return;
        }
        for reference in &document.element(at).references {
            if !matches!(reference.role, "typing" | "specialization" | "subsetting") {
                continue;
            }
            let Some(general) = document.resolve(reference) else {
                continue;
            };
            if seen.contains(&general) || !is_view(document.element(general)) {
                continue;
            }
            seen.push(general);
            found.extend(own_filters(document, general));
            visit(document, general, seen, found);
        }
    }
    let (mut seen, mut found) = (vec![view], Vec::new());
    visit(document, view, &mut seen, &mut found);
    found
}

/// How many views a view may take filters from: the reference goes on to the end of its stack.
const DEEPEST_VIEW: usize = 500;

/// `filtersOfTexts`: filters written apart from the text, one that does not read left out.
fn filters_of_texts(texts: &[&str]) -> Result<Vec<ViewFilter>, Fault> {
    let mut found = Vec::new();
    for text in texts {
        if let Some(condition) = parse_filter(text)? {
            found.push(ViewFilter {
                condition,
                names: Names::ByName,
                text: (*text).to_string(),
            });
        }
    }
    Ok(found)
}

/// `filtered`: what a view's filters say of an element: left out (none), or kept, and undecided
/// where one of them could not be evaluated, the first of them.
pub fn filtered<'f>(
    document: &Rc<Document>,
    element: Judged,
    filters: impl IntoIterator<Item = &'f ViewFilter>,
) -> Option<Option<Undecided>> {
    let mut undecided = None;
    for filter in filters {
        match evaluate(document, &filter.condition, element, filter.names) {
            Verdict::Kept(true) => {}
            Verdict::Kept(false) => return None,
            Verdict::Undecided(why) => {
                undecided.get_or_insert_with(|| Undecided {
                    filter: js::collapse_spaces(&filter.text),
                    why,
                });
            }
        }
    }
    Some(undecided)
}

/// `shownBy`: the elements an `expose` brings onto a view: those its filter in brackets and the
/// view's filters keep.
pub fn shown_by(document: &Rc<Document>, expose: ElementId, filters: &[ViewFilter]) -> Vec<Shown> {
    let import = document.element(expose).import.as_ref();
    let own: Vec<ViewFilter> = import
        .map_or(&[][..], |import| &import.filters)
        .iter()
        .map(|node| filter_in(document, expose, *node))
        .collect();
    exposed_by(document, expose)
        .into_iter()
        .filter_map(|element| {
            let undecided = filtered(document, Judged::Read(element), own.iter().chain(filters))?;
            Some(Shown { element, undecided })
        })
        .collect()
}

/// `isPlainAlias`: an alias a view's data keeps, with no short name and no body:
/// `/^alias\s+[^<{;]+\sfor\s[^{;]+;$/`.
pub fn is_plain_alias(document: &Document, member: ElementId) -> bool {
    let fits = |text: &str| {
        let rest = text.strip_prefix("alias")?.strip_suffix(';')?;
        let mut named = rest.char_indices().filter(|(_, c)| js::is_space(*c));
        named
            .any(|(at, space)| {
                let (alias, after) = (&rest[..at], &rest[at + space.len_utf8()..]);
                let target = after
                    .strip_prefix("for")
                    .and_then(|after| after.strip_prefix(js::is_space));
                alias.starts_with(js::is_space)
                    && alias.chars().nth(1).is_some()
                    && !alias.contains(['<', '{', ';'])
                    && target.is_some_and(|t| !t.is_empty() && !t.contains(['{', ';']))
            })
            .then_some(())
    };
    document.element(member).metaclass == "Alias" && fits(document.text_of(member)).is_some()
}

/// The one member of a view with this body, when it reads as one.
fn one_member(body: &str) -> Result<Option<(Rc<Document>, ElementId)>, Fault> {
    let text = format!("view v {{\n    {body}\n}}\n");
    let document = match parse(&text, Language::Sysml) {
        Err(Fault::Unread(_)) => return Ok(None),
        read => read?,
    };
    let first = document.elements.first();
    let members = first.map_or(&[][..], |id| &document.element(*id).members);
    let member = match members {
        [one] => *one,
        _ => return Ok(None),
    };
    Ok(Some((document, member)))
}

/// `readsAsViewpoint`: a `satisfy …;` or a `viewpoint …`, one statement.
fn reads_as_viewpoint(text: &str) -> Result<bool, Fault> {
    Ok(one_member(text)?.is_some_and(|(document, member)| {
        matches!(
            document.element(member).metaclass,
            "SatisfyRequirementUsage" | "ViewpointUsage"
        ) && document.text_of(member) == js::trim(text)
    }))
}

/// `readsAsAlias`: as SysML writes one after `alias`, one statement.
fn reads_as_alias(text: &str) -> Result<bool, Fault> {
    Ok(
        one_member(&format!("alias {text};"))?.is_some_and(|(document, member)| {
            is_plain_alias(&document, member)
                && document.text_of(member) == format!("alias {};", js::trim(text))
        }),
    )
}

/// What an edit of a SysML view says (`SysmlViewEditAnswer`): what does not read, else what its
/// filters say of its boxes, where they change.
#[derive(Default)]
pub struct Edit {
    pub problem: Option<(&'static str, String)>,
    /// `{shown, undecided?}` (`SysmlViewFiltered`).
    pub filtered: Option<Value>,
}

impl Edit {
    pub fn json(&self) -> Value {
        let mut out = Map::new();
        if let Some((field, problem)) = &self.problem {
            out.insert(
                "problem".into(),
                json!({ "field": field, "problem": problem }),
            );
        }
        if let Some(filtered) = &self.filtered {
            out.insert("filtered".into(), filtered.clone());
        }
        Value::Object(out)
    }
}

/// Why an edit is not the core's to answer.
type Edited<T> = Result<T, String>;

fn said(fault: Fault) -> String {
    match fault {
        Fault::Unported(why) => why.to_string(),
        Fault::Unread(_) => "a SysML text that does not read".to_string(),
    }
}

/// The texts of a list of a view's change, none where it says nothing of it.
fn texts<'v>(of: &'v Value, key: &str) -> Edited<Vec<&'v str>> {
    let strange = || format!("a SysML view's {key} that are no list of texts");
    match of.get(key) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| item.as_str().ok_or_else(strange))
            .collect(),
        Some(_) => Err(strange()),
    }
}

/// `sysmlViewChangeProblem`: what is wrong with a change of a view's filters, viewpoints and
/// aliases, in words; nothing when each reads.
pub(crate) fn change_problem(change: &Value) -> Edited<Option<(&'static str, String)>> {
    for filter in texts(change, "filters")? {
        if parse_filter(filter).map_err(said)?.is_none() {
            return Ok(Some((
                "filters",
                format!(
                    "The filter '{filter}' does not read as a SysML expression, as written after filter: @Safety and (as Safety).isMandatory"
                ),
            )));
        }
    }
    for viewpoint in texts(change, "viewpoints")? {
        if !reads_as_viewpoint(viewpoint).map_err(said)? {
            return Ok(Some((
                "viewpoints",
                format!(
                    "The viewpoint '{viewpoint}' does not read as one statement: satisfy requirement s : Structure;"
                ),
            )));
        }
    }
    for alias in texts(change, "aliases")? {
        if !reads_as_alias(alias).map_err(said)? {
            return Ok(Some((
                "aliases",
                format!(
                    "The alias '{alias}' does not read as SysML writes one after alias: Eng for Car::engine"
                ),
            )));
        }
    }
    Ok(None)
}

/// How many texts read together the reference keeps (`filterContext.ts` `READ`). With more, one is
/// read twice, and what the first said is another text's to it.
const KEPT_CONTEXTS: usize = 4;

/// The SysML texts of a workspace, each read once, with the others after it.
struct Texts<'w> {
    ws: &'w Workspace,
    /// By the text's place in the workspace; none for one that does not read.
    read: HashMap<usize, Option<Rc<Document>>>,
    together: Vec<(Vec<&'w str>, Rc<Document>)>,
}

impl<'w> Texts<'w> {
    fn new(ws: &'w Workspace) -> Texts<'w> {
        Texts {
            ws,
            read: HashMap::new(),
            together: Vec::new(),
        }
    }

    /// Whether a name was looked up deeper than the core goes in one of them.
    fn too_deep(&self) -> bool {
        self.read
            .values()
            .flatten()
            .any(|document| document.too_deep())
    }

    fn sources(&self) -> &'w [Value] {
        self.ws.sysml_sources.as_deref().unwrap_or_default()
    }

    /// `textOf`: where an element of a SysML text of the workspace is; none for one not read from a
    /// text that is there.
    fn of(&mut self, origin: Option<&Value>) -> Edited<Option<(Rc<Document>, ElementId)>> {
        let Some(origin) = origin else {
            return Ok(None);
        };
        let strange = || "a SysML origin or text the reducer never makes".to_string();
        let source = origin
            .get("source")
            .and_then(Value::as_str)
            .ok_or_else(strange)?;
        let id_of = |one: &'w Value| one.get("id").and_then(Value::as_str);
        let Some(at) = self
            .sources()
            .iter()
            .position(|one| id_of(one) == Some(source))
        else {
            return Ok(None);
        };
        let document = match self.read.get(&at) {
            Some(read) => read.clone(),
            None => {
                let read = self.with_context(at, source)?;
                self.read.insert(at, read.clone());
                read
            }
        };
        let Some(document) = document else {
            return Ok(None);
        };
        let path = origin
            .get("path")
            .and_then(Value::as_array)
            .ok_or_else(strange)?;
        let mut members = &document.elements;
        let mut found = None;
        for index in path {
            // A member there is none of: `members[1.5]`, `members[-1]`.
            let index = index.as_f64().filter(|n| *n >= 0.0 && n.fract() == 0.0);
            let Some(id) = index.and_then(|n| members.get(n as usize)) else {
                return Ok(None);
            };
            found = Some(*id);
            members = &document.element(*id).members;
        }
        Ok(found.map(|id| (Rc::clone(&document), id)))
    }

    /// `documentOf` and `withContext`: a text read with the other texts of the workspace after it;
    /// the text alone where there are none, or they do not read together.
    fn with_context(&mut self, at: usize, id: &str) -> Edited<Option<Rc<Document>>> {
        let text_of = |one: &'w Value| {
            let text = one.get("text").and_then(Value::as_str);
            text.ok_or_else(|| "a SysML text that is no text".to_string())
        };
        let read = |text: &str| match parse(text, Language::Sysml) {
            Ok(document) => Ok(Some(document)),
            Err(Fault::Unread(_)) => Ok(None),
            Err(fault) => Err(said(fault)),
        };
        let own = text_of(&self.sources()[at])?;
        let Some(alone) = read(own)? else {
            return Ok(None);
        };
        let mut texts = vec![own];
        for one in self.sources() {
            let text = text_of(one)?;
            if one.get("id").and_then(Value::as_str) != Some(id) && text != own {
                texts.push(text);
            }
        }
        if texts.len() == 1 {
            return Ok(Some(alone));
        }
        // Two sources of one text are one document in the reference too.
        if let Some((_, known)) = self.together.iter().find(|(known, _)| *known == texts) {
            return Ok(Some(Rc::clone(known)));
        }
        if self.together.len() == KEPT_CONTEXTS {
            return Err(format!(
                "boxes of more than {KEPT_CONTEXTS} SysML texts: what the filters say depends on which of them the reference still keeps (filterContext.ts READ)"
            ));
        }
        let document = read(&texts.join("\n"))?.unwrap_or(alone);
        self.together.push((texts, Rc::clone(&document)));
        Ok(Some(document))
    }
}

/// The origin of a box: where its element was read.
fn origin_of(object: &ModelObject) -> Option<&Value> {
    object.sysml.as_ref()?.get("origin")
}

/// `sysmlViewFiltered`: what a view's filters, after a change, say of its boxes; none for a view that
/// is no SysML view, or one whose filters do not change.
pub(crate) fn view_filtered(
    ws: &Workspace,
    view_id: &str,
    change: &Value,
) -> Edited<Option<Value>> {
    let view = ws.views.iter().find(|one| one.id == view_id);
    let Some((view, before)) = view.and_then(|view| Some((view, view.sysml.as_ref()?))) else {
        return Ok(None);
    };
    let Some(sysml) = crate::sysml_views::changed_view(view, before, change) else {
        return Ok(None);
    };
    if crate::sysml_views::same_list(&sysml, before, "filters") {
        return Ok(None);
    }
    let objects: HashMap<&str, &ModelObject> = (ws.model.objects.iter())
        .map(|object| (object.id.as_str(), object))
        .collect();
    let mut sources = Texts::new(ws);
    let own = sources.of(sysml.get("origin"))?;
    let own = own.filter(|(document, element)| is_view(document.element(*element)));
    let inherited = own.as_ref().map_or_else(Vec::new, |(document, element)| {
        inherited_filters(document, *element)
    });
    // `Object.keys(positions)`: those that are array indices first.
    let placed =
        crate::uml_data::js_object(view.positions.keys().map(|k| (k.clone(), Value::Null)));
    let mut candidates: Vec<&str> = placed
        .keys()
        .filter_map(|id| objects.get_key_value(id.as_str()))
        .map(|(id, _)| *id)
        .collect();
    let mut past: HashSet<&str> = HashSet::new();
    if let Some((document, element)) = &own {
        // The boxes of the text by their elements, for what the view's `expose`s bring.
        let mut box_of: HashMap<ElementId, &str> = HashMap::new();
        for object in &ws.model.objects {
            if let Some((read, element)) = sources.of(origin_of(object))?
                && Rc::ptr_eq(&read, document)
            {
                box_of.insert(element, &object.id);
            }
        }
        // Exposed by an unnamed view inside it: past every filter of the view.
        for expose in exposes_of_subviews(document, *element) {
            for shown in shown_by(document, expose, &[]) {
                past.extend(
                    box_of
                        .get(&shown.element)
                        .filter(|id| candidates.contains(id)),
                );
            }
        }
        let mut filters = filters_of_texts(&texts(before, "filters")?).map_err(said)?;
        filters.extend(inherited.iter().cloned());
        for expose in exposes(document, *element) {
            for shown in shown_by(document, expose, &[]) {
                // Brought by the text, and left out by the filters before: it comes back where the
                // new ones keep it.
                let Some(id) = box_of.get(&shown.element) else {
                    continue;
                };
                let judged = Judged::Read(shown.element);
                if !candidates.contains(id) && filtered(document, judged, &filters).is_none() {
                    candidates.push(id);
                }
            }
        }
    }
    let given = filters_of_texts(&texts(&sysml, "filters")?).map_err(said)?;
    let nothing = parse("", Language::Sysml).map_err(said)?;
    let (mut shown, mut undecided) = (Vec::new(), Vec::new());
    for id in candidates {
        if past.contains(id) {
            shown.push(id);
            continue;
        }
        // `verdictOf`: by the element the box was read from, else by its metaclass alone.
        let object = objects[id];
        let verdict = match sources.of(origin_of(object))? {
            Some((document, element)) => {
                // The filters a view takes from its type are found in the view's text: only for
                // boxes of that text.
                let of_view = own
                    .as_ref()
                    .is_some_and(|(own, _)| Rc::ptr_eq(own, &document));
                let from_type = if of_view { &inherited[..] } else { &[] };
                filtered(
                    &document,
                    Judged::Read(element),
                    given.iter().chain(from_type),
                )
            }
            None => {
                let metaclass = object
                    .sysml
                    .as_ref()
                    .and_then(|sysml| sysml.get("metaclass"));
                let metaclass = match metaclass {
                    None | Some(Value::Null) => "Element",
                    Some(Value::String(metaclass)) => metaclass,
                    Some(_) => return Err("a metaclass that is no text".to_string()),
                };
                filtered(&nothing, Judged::Drawn(metaclass), &given)
            }
        };
        let Some(open) = verdict else {
            continue;
        };
        shown.push(id);
        if let Some(open) = open {
            undecided.push(json!({ "box": id, "filter": open.filter, "why": open.why }));
        }
    }
    if sources.too_deep() {
        return Err(said(TOO_DEEP));
    }
    let mut out = json!({ "shown": shown });
    if !undecided.is_empty() {
        out["undecided"] = Value::Array(undecided);
    }
    Ok(Some(out))
}

/// What an edit of a SysML view says, as the web app's worker answers it (`viewEdit` of
/// `workers/sysml.worker.ts`): what does not read, else what its filters say of its boxes. An error
/// says why it is not the core's to answer.
pub fn edit(ws: &Workspace, view: &str, change: &Value) -> Edited<Edit> {
    if let Some(problem) = change_problem(change)? {
        return Ok(Edit {
            problem: Some(problem),
            filtered: None,
        });
    }
    Ok(Edit {
        problem: None,
        filtered: view_filtered(ws, view, change)?,
    })
}
