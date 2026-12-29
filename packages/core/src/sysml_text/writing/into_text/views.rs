//! SysML v2's views in an imported text, edited in place (`editSysmlViews` of `exportViews.ts`, SysML 8/10): its
//! `expose`s changed only where the boxes on it changed, its rendering and type set anew when its notation changed;
//! a view gone is taken out, a view new is written in its owner. A box the view's own filters leave out keeps them
//! off by the filters going into brackets on its other exposes; one the filters of its type leave out is exposed by
//! an unnamed view inside the view.

use std::collections::HashSet;
use std::rc::Rc;

use indexmap::IndexMap;
use serde_json::Value;

use super::rows::before;
use super::{IntoText, Role, unread, within};
use crate::js::is_space;
use crate::session::Fault;
use crate::sysml_layout::origin_of;
use crate::sysml_text::document::{Document, Element, ElementId};
use crate::sysml_text::errors::TOO_DEEP;
use crate::sysml_text::filters::Judged;
use crate::sysml_text::views::{
    ViewFilter, exposes, filtered, filters_of_texts, inherited_filters, is_exposing_subview,
    is_plain_alias, is_view, own_filters, same_place, shown_by, with_context, without,
};
use crate::sysml_text::writing::Owner;
use crate::sysml_text::writing::words::{list, text, texts};
use crate::sysml_views::written;

/// A kind of statement of a view's body that the view's data lists.
#[derive(Clone, Copy, PartialEq)]
enum Statements {
    Aliases,
    Filters,
    Viewpoints,
}

impl Statements {
    fn key(self) -> &'static str {
        match self {
            Statements::Aliases => "aliases",
            Statements::Filters => "filters",
            Statements::Viewpoints => "viewpoints",
        }
    }

    fn is(self, document: &Document, member: ElementId) -> bool {
        match self {
            Statements::Aliases => is_plain_alias(document, member),
            Statements::Filters => is_filter(document.element(member)),
            Statements::Viewpoints => matches!(
                document.element(member).metaclass,
                "SatisfyRequirementUsage" | "ViewpointUsage"
            ),
        }
    }

    /// Whether one is written after such a member: a filter after the exposes, a viewpoint after the filters.
    fn is_after(self, document: &Document, member: ElementId) -> bool {
        let element = document.element(member);
        self.is(document, member)
            || (self != Statements::Aliases && element.metaclass == "Expose")
            || (self == Statements::Viewpoints && is_filter(element))
    }

    fn read(self, said: &str) -> &str {
        match self {
            Statements::Aliases => without(said, "alias"),
            Statements::Filters => without(said, "filter"),
            Statements::Viewpoints => said,
        }
    }

    fn write(self, item: &str) -> String {
        match self {
            Statements::Aliases => format!("alias {item};"),
            Statements::Filters => format!("filter {item};"),
            Statements::Viewpoints => item.to_string(),
        }
    }
}

fn is_filter(element: &Element) -> bool {
    element.metaclass == "ElementFilter"
}

/// Where the view was read, as the member indexes with a `.` between them.
fn key_of(sysml: Option<&Value>) -> Option<String> {
    let path = list(Some(origin_of(sysml)?), "path").iter();
    Some(path.map(Value::to_string).collect::<Vec<_>>().join("."))
}

fn is_inside(at: &str, around: &str) -> bool {
    let rest = at.strip_prefix(around);
    rest.is_some_and(|rest| rest.starts_with('.'))
}

fn same_texts(a: Option<&Value>, b: Option<&Value>, key: &str) -> bool {
    texts(a, key).eq(texts(b, key))
}

fn metaclass(sysml: Option<&Value>) -> &str {
    text(sysml, "metaclass").unwrap_or("ViewUsage")
}

/// How a view names its type: a view is typed by it, a view def specializes it.
fn type_role(sysml: Option<&Value>) -> Role {
    match metaclass(sysml) {
        "ViewDefinition" => Role::Specialization,
        _ => Role::Typing,
    }
}

/// A view of the text that is still there, on its way into the text.
struct ViewEdit<'v> {
    /// Its place among the diagram's views, and what they said before.
    at: usize,
    was: &'v Value,
    text: ElementId,
    owner: Owner,
    label: String,
    /// The text read with the other texts of the workspace, where the views' filters find names too.
    context: &'v Rc<Document>,
}

/// What the exposes leave to write after the view's statements: the boxes an unnamed view inside it exposes, and that
/// view where it is kept.
#[derive(Default)]
struct Subview {
    boxes: Vec<usize>,
    kept: Option<ElementId>,
}

impl<'d> IntoText<'d> {
    fn view_sysml(&self, at: usize) -> Option<&'d Value> {
        self.writer.diagram.views[at].view.sysml.as_ref()
    }

    /// The place in the text of a view that was read from it, as `key_of` says it.
    fn key_in_text(&self, at: usize) -> Option<String> {
        let sysml = self.view_sysml(at);
        let origin = origin_of(sysml)?;
        (text(Some(origin), "source") == Some(self.source)).then(|| key_of(sysml))?
    }

    fn view_text_at(&self, sysml: Option<&Value>) -> Option<ElementId> {
        self.follow(origin_of(sysml)?.get("path"))
    }

    /// `inGoneBox`: whether a view's text stands in a box that is gone, and went from the text with it.
    fn in_gone_box(&self, sysml: Option<&Value>) -> bool {
        let around = |id: ElementId| self.document.element(id).owner;
        let first = self.view_text_at(sysml).and_then(around);
        let mut owners = std::iter::successors(first, |id| around(*id));
        owners.any(|owner| self.box_now(owner) == Some(None))
    }

    pub(super) fn views(&mut self, context: &[&str]) -> Result<(), Fault> {
        let base = list(Some(&self.base.diagram), "sysmlViews").to_vec();
        let views = self.writer.diagram.views.len();
        if base.is_empty() && views == 0 {
            return Ok(());
        }
        let context = with_context(&self.document, context).map_err(unread)?;
        let base: IndexMap<String, &Value> = (base.iter())
            .filter_map(|view| Some((key_of(view.get("sysml"))?, view)))
            .collect();
        let of_text = |into: &Self, at: usize| -> Option<(String, &Value)> {
            let key = into.key_in_text(at)?;
            let was = *base.get(&key)?;
            Some((key, was))
        };
        // The views of the text still there; a view inside one that goes goes with its text, and is new.
        let there: HashSet<String> = (0..views)
            .filter_map(|at| Some(of_text(self, at)?.0))
            .collect();
        let mut kept: HashSet<String> = HashSet::new();
        let mut fresh: HashSet<usize> = HashSet::new();
        for at in 0..views {
            let view = &self.writer.diagram.views[at];
            let sysml = self.view_sysml(at);
            let owner = view.owner;
            let owner = owner.and_then(|id| self.writer.names.tree.nodes.get(id).copied());
            let label = format!("The view \"{}\"", view.name);
            let is_view_at = |into: &Self, id: &ElementId| is_view(into.document.element(*id));
            let was = of_text(self, at).filter(|(key, _)| {
                let mut gone = base.keys().filter(|around| !there.contains(*around));
                !gone.any(|around| is_inside(key, around)) && !self.in_gone_box(sysml)
            });
            let found = was.and_then(|(key, was)| {
                let said = self.view_text_at(sysml)?;
                is_view_at(self, &said).then_some((key, was, said))
            });
            let Some((key, was, said)) = found else {
                fresh.insert(at);
                // Inside a view written anew: in its text already.
                if view.within.is_some_and(|around| fresh.contains(&around)) {
                    continue;
                }
                // Inside a view of the text: written in it.
                let around = view
                    .within
                    .filter(|around| of_text(self, *around).is_some());
                let around = around.and_then(|around| self.view_text_at(self.view_sysml(around)));
                let around = around.filter(|id| is_view_at(self, id));
                let written = self.writer.view_text(at, owner);
                match around {
                    Some(around) => {
                        let around = Some(self.node_of(around));
                        within(
                            &label,
                            self.editor.add_member(around, &written, before(None)),
                        )?;
                    }
                    // New: written in its owner, else at the top.
                    None => self.add_statement(&label, owner, &written)?,
                }
                continue;
            };
            kept.insert(key);
            self.edit_view(&ViewEdit {
                at,
                was,
                text: said,
                owner,
                label,
                context: &context,
            })?;
        }
        for (at, view) in &base {
            // One inside a view that goes is taken out with it; one in a box that goes, with the box.
            let sysml = view.get("sysml");
            let mut gone = base.keys().filter(|around| !kept.contains(*around));
            if kept.contains(at)
                || gone.any(|around| is_inside(at, around))
                || self.in_gone_box(sysml)
            {
                continue;
            }
            if let Some(said) = self.view_text_at(sysml) {
                let name = text(Some(view), "name").unwrap_or_default();
                self.remove(&format!("The view \"{name}\""), said)?;
            }
        }
        if context.too_deep() {
            return Err(unread(TOO_DEEP));
        }
        Ok(())
    }

    fn edit_view(&mut self, edit: &ViewEdit) -> Result<(), Fault> {
        let ViewEdit {
            at,
            was,
            text: said,
            owner,
            label,
            ..
        } = edit;
        let label = label.as_str();
        let view = &self.writer.diagram.views[*at];
        let (sysml, before_sysml) = (self.view_sysml(*at), was.get("sysml"));
        let node = self.node_of(*said);
        // Moved to another box, or out of the view it stood in: its text goes there.
        let owner_before = text(Some(was), "owner").and_then(|id| self.claim_of.get(id).copied());
        if view.within.is_none() && (*owner != owner_before || was.get("within").is_some()) {
            let target = self.handle(*owner);
            let place = match target {
                None => self.at_top(),
                Some(_) => before(None),
            };
            within(label, self.editor.move_member(node, target, place))?;
        }
        if Some(view.name) != text(Some(was), "name") {
            within(label, self.editor.rename(node, view.name))?;
        }
        let doc = text(sysml, "doc");
        if doc != text(before_sysml, "doc") {
            within(label, self.editor.set_doc(node, doc))?;
        }
        self.edit_statements(edit, Statements::Aliases)?;
        let subview = self.edit_exposes(edit)?;
        self.edit_statements(edit, Statements::Filters)?;
        self.edit_statements(edit, Statements::Viewpoints)?;
        self.write_subview(edit, subview)?;
        let [render, typed] = written(sysml, view.view.notation.as_deref());
        let [render_before, typed_before] = written(before_sysml, text(Some(was), "notation"));
        let typed: Vec<String> = typed.iter().map(ToString::to_string).collect();
        let role = type_role(sysml);
        if metaclass(sysml) != metaclass(before_sysml) {
            // `view v : T` and `view def v :> T`: its type taken off as the one, and written as the other.
            if typed_before.is_some() {
                let role = type_role(before_sysml);
                within(label, self.editor.set_references(node, role, &[]))?;
            }
            let now = match metaclass(sysml) {
                "ViewDefinition" => "ViewDefinition",
                _ => "ViewUsage",
            };
            within(label, self.editor.set_definition(node, now))?;
            if !typed.is_empty() {
                within(label, self.editor.set_references(node, role, &typed))?;
            }
        } else if typed.first().map(String::as_str) != typed_before {
            within(label, self.editor.set_references(node, role, &typed))?;
        }
        if render != render_before {
            let document = Rc::clone(&self.document);
            let mut members = document.element(*said).members.iter();
            let rendered = members.find(|id| {
                let member = document.element(**id);
                member.metaclass == "RenderingUsage"
                    && member.membership.as_deref() == Some("render")
            });
            if let Some(rendered) = rendered {
                self.remove(label, *rendered)?;
            }
            if let Some(render) = render {
                self.add_to_view(edit, &format!("render {render};"), None)?;
            }
        }
        Ok(())
    }

    fn add_to_view(
        &mut self,
        edit: &ViewEdit,
        said: &str,
        next: Option<ElementId>,
    ) -> Result<(), Fault> {
        let owner = Some(self.node_of(edit.text));
        let place = before(next.map(|next| self.node_of(next)));
        within(&edit.label, self.editor.add_member(owner, said, place)).map(|_| ())
    }

    /// `editStatements`: a view's aliases, filters or viewpoints, changed only where the list changed: one taken off
    /// goes from the text, one added is written after the last of its kind.
    fn edit_statements(&mut self, edit: &ViewEdit, kind: Statements) -> Result<(), Fault> {
        let (now, was) = (self.view_sysml(edit.at), edit.was.get("sysml"));
        if same_texts(now, was, kind.key()) {
            return Ok(());
        }
        let document = Rc::clone(&self.document);
        let members = &document.element(edit.text).members;
        for member in members {
            if kind.is(&document, *member) {
                let item = kind.read(document.text_of(*member));
                if !texts(now, kind.key()).any(|one| one == item) {
                    self.remove(&edit.label, *member)?;
                }
            }
        }
        let last = members
            .iter()
            .rposition(|member| kind.is_after(&document, *member));
        let next = match last {
            Some(last) => members.get(last + 1),
            None => (members.iter()).find(|id| document.element(**id).metaclass != "Documentation"),
        };
        for item in texts(now, kind.key()) {
            if !texts(was, kind.key()).any(|one| one == item) {
                self.add_to_view(edit, &kind.write(item), next.copied())?;
            }
        }
        Ok(())
    }

    /// An element of the text at its place in the text read with the others.
    fn in_context(&self, context: &Rc<Document>, element: ElementId) -> ElementId {
        same_place(&self.document, element, context).unwrap_or(element)
    }

    /// Whether filters let a box through, by the element of the imported text it was read from; none for a box new in
    /// the diagram, or of another text.
    fn lets_through(
        &self,
        context: &Rc<Document>,
        at: usize,
        filters: &[ViewFilter],
    ) -> Option<bool> {
        let origin = origin_of(self.writer.names.sysml(at))?;
        if text(Some(origin), "source") != Some(self.source) {
            return None;
        }
        let element = self.follow(origin.get("path"))?;
        let judged = Judged::Read(self.in_context(context, element));
        Some(filtered(context, judged, filters).is_some())
    }

    /// `editExposes`: a view's `expose`s, changed only where the boxes on it changed.
    fn edit_exposes(&mut self, edit: &ViewEdit) -> Result<Subview, Fault> {
        let document = Rc::clone(&self.document);
        let context = edit.context;
        let was = texts(Some(edit.was), "exposes");
        let was: HashSet<usize> = was
            .filter_map(|id| self.claim_of.get(id).copied())
            .collect();
        let nodes = &self.writer.names.tree.nodes;
        let shown = self.writer.diagram.views[edit.at].exposes.iter();
        let shown: Vec<usize> = shown.filter_map(|id| nodes.get(*id).copied()).collect();
        let now: HashSet<usize> = shown.iter().copied().collect();
        let members = &document.element(edit.text).members;
        let subviews = members.iter().copied();
        let subviews: Vec<ElementId> = subviews
            .filter(|id| is_exposing_subview(&document, document.element(*id)))
            .collect();
        if was == now {
            return Ok(Subview {
                boxes: Vec::new(),
                kept: subviews.first().copied(),
            });
        }
        let label = edit.label.as_str();
        let own_exposes = exposes(&document, edit.text);
        let mut covered: HashSet<usize> = HashSet::new();
        // The filters a view has now: as the text says while they are unchanged, else as the view says them, with
        // those it takes from its type.
        let view = self.in_context(context, edit.text);
        let sysml = self.view_sysml(edit.at);
        let inherited = inherited_filters(context, view);
        let own = own_filters(context, view);
        let is_filtered_as_before = same_texts(sysml, edit.was.get("sysml"), "filters");
        let mut filters = if is_filtered_as_before {
            own.clone()
        } else {
            let given: Vec<&str> = texts(sysml, "filters").collect();
            filters_of_texts(&given).map_err(unread)?
        };
        filters.extend(inherited.iter().cloned());
        // Whether an expose stays: it brings only boxes still on the view, or none (a name of the standard library).
        let stays = |into: &Self, expose: ElementId, applied: &[ViewFilter]| {
            let brought = shown_by(context, into.in_context(context, expose), applied);
            let boxes = brought
                .iter()
                .filter_map(|shown| into.box_now(same_place(context, shown.element, &document)?));
            let boxes: Option<Vec<usize>> =
                boxes.map(|one| one.filter(|at| now.contains(at))).collect();
            boxes
        };
        let mut left: Vec<ElementId> = Vec::new();
        for expose in &own_exposes {
            match stays(self, *expose, &filters) {
                Some(boxes) => {
                    covered.extend(boxes);
                    left.push(*expose);
                }
                None => self.remove(label, *expose)?,
            }
        }
        // An unnamed view inside it: its exposes meet no filter; one left with none goes.
        let mut kept = None;
        for subview in subviews {
            let members = &document.element(subview).members;
            let mut gone = Vec::new();
            for expose in members {
                match stays(self, *expose, &[]) {
                    Some(boxes) => covered.extend(boxes),
                    None => gone.push(*expose),
                }
            }
            if gone.len() == members.len() {
                self.remove(label, subview)?;
                continue;
            }
            kept = kept.or(Some(subview));
            for expose in gone {
                self.remove(label, expose)?;
            }
        }
        let adding: Vec<usize> = (shown.iter().copied())
            .filter(|at| !covered.contains(at))
            .collect();
        // `keptPastOwnFilters`: where a box added by hand is one the view's own filters leave out (and those of its
        // view def let through), the own filters go into brackets on the view's other exposes and out of its body, so
        // the box's plain `expose` keeps it there at the next import. A box new in the diagram has no text to judge:
        // the filters are moved for it too, where the view takes none from its type.
        let is_moved = is_filtered_as_before
            && !own.is_empty()
            && adding.iter().any(|at| {
                !self.lets_through(context, *at, &own).unwrap_or(false)
                    && (self.lets_through(context, *at, &inherited)).unwrap_or(inherited.is_empty())
            });
        let is_taken = |id: &ElementId| is_moved && is_filter(document.element(*id));
        if is_moved {
            let brackets: String = own.iter().map(|one| format!("[{}]", one.text)).collect();
            for expose in left {
                let said = document.text_of(expose);
                let said = (said.strip_suffix(';')).map_or(said, |s| s.trim_end_matches(is_space));
                let said = format!("{said}{brackets};");
                let node = self.node_of(expose);
                within(label, self.editor.replace_member(node, &said))?;
            }
            for member in members.iter().filter(|id| is_taken(id)) {
                self.remove(label, *member)?;
            }
        }
        // The filters a plain expose meets after this edit: none of its own where they went into brackets.
        let after = if is_moved { &inherited } else { &filters };
        // After the last expose, before what follows it (but the filters moved into the exposes); at the end when
        // nothing does.
        let last = own_exposes.last();
        let last = last.and_then(|last| members.iter().position(|id| id == last));
        let skipped = match last {
            None => "Documentation",
            Some(_) => "Expose",
        };
        let mut rest = members[last.map_or(0, |last| last + 1)..].iter();
        let next = rest.find(|id| !is_taken(id) && document.element(**id).metaclass != skipped);
        let mut boxes = Vec::new();
        for at in adding {
            if !after.is_empty() && self.lets_through(context, at, after) != Some(true) {
                boxes.push(at);
                continue;
            }
            let said = format!("expose {};", self.writer.name_in(edit.owner, at));
            self.add_to_view(edit, &said, next.copied())?;
        }
        Ok(Subview { boxes, kept })
    }

    /// `writeSubview`: the boxes the view's filters would leave out, exposed by an unnamed view inside it: the one
    /// there, else a new one at the end of its body.
    fn write_subview(&mut self, edit: &ViewEdit, subview: Subview) -> Result<(), Fault> {
        if subview.boxes.is_empty() {
            return Ok(());
        }
        let exposes = subview.boxes.iter();
        let exposes = exposes.map(|at| self.writer.name_in(edit.owner, *at));
        let exposes: Vec<String> = exposes.map(|name| format!("expose {name};")).collect();
        let Some(kept) = subview.kept else {
            let said = format!("view {{\n    {}\n}}", exposes.join("\n    "));
            return self.add_to_view(edit, &said, None);
        };
        let kept = Some(self.node_of(kept));
        for expose in exposes {
            within(
                &edit.label,
                self.editor.add_member(kept, &expose, before(None)),
            )?;
        }
        Ok(())
    }
}
