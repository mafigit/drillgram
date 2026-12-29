//! What SysML's text calls the boxes of a diagram (`packages/model/src/sysml/tree.ts`): the name a box is found
//! by from where an element is written, as SysML finds names (owned, inherited, further out), and the names the
//! package at the end lists them by.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::words::{list, qualified, text};
use crate::scene::frames::sysml_keyword;
use crate::sysml_data::{is_action, is_state};
use crate::sysml_layout::{Diagram, Tree, origin_of};
use crate::sysml_text::reading::quoted;

/// What a name finds among the members of a box: a box, or a row of a compartment, which is none.
#[derive(Clone, Copy, PartialEq)]
enum Found {
    Box(usize),
    Row,
}

/// The boxes of a diagram by their names in the text.
pub(super) struct Names<'d> {
    diagram: &'d Diagram<'d>,
    pub tree: &'d Tree,
    names: Vec<String>,
    /// `calledName` of each.
    called: Vec<Option<String>>,
    /// The boxes the lines of a header run to, which each inherits from.
    generals: Vec<Vec<usize>>,
    redefined: Vec<Option<usize>>,
}

/// How long the name at the start of a text is, quoted or basic; none for no name.
pub(super) fn name_end(text: &str) -> Option<usize> {
    if text.starts_with('\'') {
        return quoted(text);
    }
    let starts = text.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_');
    let end = text.find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'));
    starts.then(|| end.unwrap_or(text.len()))
}

/// `replace(/\\(.)/g, '$1')`.
fn unescaped(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        let next = chars
            .peek()
            .filter(|next| c == '\\' && !matches!(next, '\n' | '\r' | '\u{2028}' | '\u{2029}'));
        out.push(next.copied().unwrap_or(c));
        if next.is_some() {
            chars.next();
        }
    }
    out
}

/// A name without the quotes it is written in.
pub(super) fn unquoted(name: &str) -> String {
    match name.strip_prefix('\'') {
        Some(rest) => unescaped(rest.strip_suffix('\'').unwrap_or(rest)),
        None => name.to_string(),
    }
}

/// `lastName`: the last name of one written, `Tasks::steer` or `tasks.'Front Wheel'`, unquoted.
fn last_name(written: &str) -> Option<String> {
    let written = written.trim_end_matches(crate::js::is_space);
    let mut starts = written.char_indices().map(|(at, _)| &written[at..]);
    starts
        .find(|rest| name_end(rest) == Some(rest.len()))
        .map(unquoted)
}

/// A name of one or more steps as SysML writes a type; from the top of the text where it says so.
struct Written {
    names: Vec<String>,
    is_global: bool,
}

/// `plainNames`: none for one that is conjugated or a chain.
fn plain_names(written: &str) -> Option<Written> {
    let (mut rest, is_global) = match written.strip_prefix("$::") {
        Some(rest) => (rest, true),
        None => (written, false),
    };
    let mut names = Vec::new();
    loop {
        let end = name_end(rest)?;
        names.push(unquoted(&rest[..end]));
        if end == rest.len() {
            return Some(Written { names, is_global });
        }
        rest = rest[end..].strip_prefix("::")?;
    }
}

/// The metaclasses the text writes without a name when the box is named by its keyword (`send x;`, `decide;`).
fn is_keyword_named(name: &str, sysml: Option<&Value>) -> bool {
    let metaclass = text(sysml, "metaclass").unwrap_or_default();
    matches!(
        metaclass,
        "PerformActionUsage"
            | "SendActionUsage"
            | "AcceptActionUsage"
            | "ForkNode"
            | "JoinNode"
            | "DecisionNode"
            | "MergeNode"
    ) && sysml_keyword(metaclass) == Some(name)
}

/// `nameFor`: a name for a box of no name of its own: its keyword's first word and a number, `accept1`, that is not
/// taken.
pub(super) fn name_for(metaclass: Option<&str>, is_taken: impl Fn(&str) -> bool) -> String {
    let is_behaviour = |m: &&str| {
        is_action(Some(m))
            || is_state(Some(m))
            || matches!(
                *m,
                "StartNode" | "DoneNode" | "ForkNode" | "JoinNode" | "DecisionNode" | "MergeNode"
            )
    };
    let keyword = metaclass.filter(is_behaviour).and_then(sysml_keyword);
    let base = keyword.and_then(|keyword| keyword.split(' ').next());
    let base = base.unwrap_or("action");
    let mut numbered = (1..).map(|number| format!("{base}{number}"));
    numbered.find(|name| !is_taken(name)).unwrap_or_default()
}

impl<'d> Names<'d> {
    pub fn of(diagram: &'d Diagram<'d>, tree: &'d Tree) -> Names<'d> {
        let count = diagram.elements.len();
        let (mut generals, mut redefined) = (vec![Vec::new(); count], vec![None; count]);
        for (from, to, line) in &diagram.lines {
            let metaclass = text(line.sysml.as_ref(), "metaclass");
            let (Some(&from), Some(&to)) = (tree.nodes.get(*from), tree.nodes.get(*to)) else {
                continue;
            };
            let inherits = [
                "Specialization",
                "Subsetting",
                "Redefinition",
                "FeatureTyping",
            ];
            if !metaclass.is_some_and(|m| inherits.contains(&m)) {
                continue;
            }
            generals[from].push(to);
            if metaclass == Some("Redefinition") && redefined[from].is_none() {
                redefined[from] = Some(to);
            }
        }
        let names = diagram.elements.iter().map(|e| e.object.name.clone());
        let mut names = Names {
            diagram,
            tree,
            names: names.collect(),
            called: Vec::new(),
            generals,
            redefined,
        };
        names.call();
        names
    }

    pub fn sysml(&self, at: usize) -> Option<&'d Value> {
        self.diagram.elements[at].object.sysml.as_ref()
    }

    pub fn metaclass(&self, at: usize) -> Option<&'d str> {
        text(self.sysml(at), "metaclass")
    }

    pub fn name(&self, at: usize) -> &str {
        &self.names[at]
    }

    pub fn parent(&self, at: usize) -> Option<usize> {
        self.tree.parent[at]
    }

    /// The box and those it stands in, from the box out.
    pub fn outward(&self, at: Option<usize>) -> impl Iterator<Item = usize> + '_ {
        std::iter::successors(at, |at| self.parent(*at))
    }

    pub fn is_keyword_named(&self, at: usize) -> bool {
        is_keyword_named(&self.names[at], self.sysml(at))
    }

    fn call(&mut self) {
        self.called = (0..self.names.len())
            .map(|at| self.called_name(at))
            .collect();
    }

    /// `calledName`: a box's own name, or, for one named by its keyword alone, that of what it performs, else
    /// that of what it redefines first; none for one called by nothing.
    fn called_name(&self, node: usize) -> Option<String> {
        let mut seen = HashSet::new();
        let mut next = Some(node);
        while let Some(at) = next.filter(|at| seen.insert(*at)) {
            if !self.is_keyword_named(at) {
                return Some(self.names[at].clone());
            }
            if let Some(short) = text(self.sysml(at), "shortName") {
                return (at != node).then(|| short.to_string());
            }
            if let Some(performed) = text(self.sysml(at), "performs").and_then(last_name) {
                return Some(performed);
            }
            next = self.redefined[at];
        }
        None
    }

    fn is_named(&self, at: usize, name: &str) -> bool {
        self.called[at].as_deref() == Some(name) || text(self.sysml(at), "shortName") == Some(name)
    }

    fn has_row(&self, at: usize, name: &str) -> bool {
        let rows = |key| list(self.sysml(at), key).iter();
        let mut rows = rows("attributes").chain(rows("ports"));
        rows.any(|row| text(Some(row), "name") == Some(name))
    }

    /// `writtenGenerals`: the names on a box that it inherits from, its type's and that of what it performs.
    fn written_generals(&self, at: usize) -> impl Iterator<Item = Written> + 'd {
        let sysml = self.sysml(at);
        let written = ["type", "performs"].into_iter();
        written.filter_map(move |key| plain_names(text(sysml, key)?))
    }

    /// `generalsOf`: the boxes a box inherits its members from, as far as the diagram knows them.
    fn generals_of(&self, at: usize) -> Vec<usize> {
        let mut all = self.generals[at].clone();
        for written in self.written_generals(at) {
            let scope = self.parent(at).filter(|_| !written.is_global);
            all.extend(self.find(scope, &written.names, Some(at), false));
        }
        let mut seen = HashSet::new();
        all.retain(|one| seen.insert(*one));
        all
    }

    fn inherits(&self, at: usize) -> bool {
        !self.generals[at].is_empty() || self.written_generals(at).next().is_some()
    }

    /// `mayInheritOther`: whether the names on a box may find another than `generals_of` tells, past an owner that
    /// inherits, or among the members of a box that does, where one more box has the name.
    fn may_inherit_other(&self, at: usize) -> bool {
        self.written_generals(at)
            .any(|Written { names, is_global }| {
                let scope = self.parent(at).filter(|_| !is_global);
                let first =
                    self.find_first(scope, &names[0], self.except_for(&names, Some(at)), false);
                if !is_global && self.has_other(&names[0], first.map(|(found, _)| found)) {
                    let until = first.and_then(|(_, at)| at);
                    let mut around = self.outward(self.parent(at));
                    if around
                        .by_ref()
                        .take_while(|at| Some(*at) != until)
                        .any(|at| self.inherits(at))
                    {
                        return true;
                    }
                }
                let mut found = first.map(|(found, _)| found);
                for name in &names[1..] {
                    let next = self.find_rest(found, std::slice::from_ref(name));
                    if next.is_none()
                        && found.is_some_and(|f| self.inherits(f))
                        && self.has_other(name, None)
                    {
                        return true;
                    }
                    found = next;
                }
                false
            })
    }

    /// Whether a box of the drawing beside this one has the name.
    fn has_other(&self, name: &str, than: Option<usize>) -> bool {
        let mut all = 0..self.names.len();
        all.any(|at| Some(at) != than && self.is_named(at, name))
    }

    /// `memberNamed`: a member of a box by name, an owned one, else one it inherits; `Row` too where two of the
    /// name come from two it inherits from.
    fn member_named(
        &self,
        at: usize,
        name: &str,
        except: Option<usize>,
        inherit: bool,
        seen: &mut HashSet<usize>,
    ) -> Option<Found> {
        if !seen.insert(at) {
            return None;
        }
        if self.has_row(at, name) {
            return Some(Found::Row);
        }
        let mut members = self.tree.children[at].iter().copied();
        let own = members.find(|one| Some(*one) != except && self.is_named(*one, name));
        if own.is_some() || !inherit {
            return own.map(Found::Box);
        }
        let mut inherited: Vec<Found> = Vec::new();
        for general in self.generals_of(at) {
            let found = self.member_named(general, name, except, inherit, seen);
            inherited.extend(found.filter(|found| !inherited.contains(found)));
        }
        match inherited[..] {
            [] => None,
            [one] => Some(one),
            _ => Some(Found::Row),
        }
    }

    /// `findFirst`: the first name of a name written in `scope`, outward among the members of each owner: the
    /// box it finds, and the owner it is found in (none: the top of the text).
    fn find_first(
        &self,
        scope: Option<usize>,
        name: &str,
        except: Option<usize>,
        inherit: bool,
    ) -> Option<(usize, Option<usize>)> {
        for at in self.outward(scope) {
            match self.member_named(at, name, except, inherit, &mut HashSet::new()) {
                Some(Found::Box(found)) => return Some((found, Some(at))),
                Some(Found::Row) => return None,
                None => {}
            }
        }
        let mut roots = self.tree.roots.iter().copied();
        let found = roots.find(|one| Some(*one) != except && self.is_named(*one, name));
        found.map(|found| (found, None))
    }

    /// `exceptFor`: whom a name written on an element does not find: itself; one that has a name may be gone through.
    fn except_for(&self, names: &[String], from: Option<usize>) -> Option<usize> {
        from.filter(|from| names.len() == 1 || self.is_keyword_named(*from))
    }

    fn find_rest(&self, first: Option<usize>, rest: &[String]) -> Option<usize> {
        rest.iter().try_fold(first?, |at, name| {
            let mut members = self.tree.children[at].iter().copied();
            members.find(|one| self.is_named(*one, name))
        })
    }

    fn find(
        &self,
        scope: Option<usize>,
        names: &[String],
        from: Option<usize>,
        inherit: bool,
    ) -> Option<usize> {
        let first = self.find_first(scope, &names[0], self.except_for(names, from), inherit)?;
        self.find_rest(Some(first.0), &names[1..])
    }

    /// `inheritsUntold`: whether what a box inherits can only be told by a name that is itself looked for there: a
    /// ring of headers and the owners they are written in, or a name in one of them that may find another box.
    fn inherits_untold(&self, node: usize) -> bool {
        let (mut open, mut done) = (HashSet::new(), HashSet::new());
        // What each box asked waits for, the last one asked at the end.
        let mut asked: Vec<(usize, Vec<usize>)> = Vec::new();
        let mut next = Some(node);
        loop {
            if let Some(at) = next.take() {
                if open.contains(&at) {
                    return true;
                }
                if !done.contains(&at) {
                    if self.may_inherit_other(at) {
                        return true;
                    }
                    let mut waits = self.generals_of(at);
                    let says = |key| text(self.sysml(at), key).is_some();
                    if !waits.is_empty() || says("type") || says("performs") {
                        waits.extend(self.outward(self.parent(at)));
                    }
                    open.insert(at);
                    asked.push((at, waits));
                }
            }
            let Some((at, waits)) = asked.last_mut() else {
                return false;
            };
            next = waits.pop();
            if next.is_none() {
                open.remove(at);
                done.insert(*at);
                asked.pop();
            }
        }
    }

    /// `sysmlFoundFor`: the box found by the name of a box where it stands: itself, or one called the same before it.
    fn found_for(&self, at: usize) -> Option<usize> {
        let name = self.called[at]
            .as_deref()
            .or(text(self.sysml(at), "shortName"))?;
        match self.parent(at) {
            None => {
                let mut roots = self.tree.roots.iter().copied();
                roots.find(|one| self.is_named(*one, name))
            }
            Some(parent) => {
                match self.member_named(parent, name, None, false, &mut HashSet::new()) {
                    Some(Found::Box(found)) => Some(found),
                    _ => None,
                }
            }
        }
    }

    /// `sysmlNameFinds`: whether a name finds a box from inside `scope`, not `except`.
    fn name_finds(&self, scope: Option<usize>, name: &str, except: usize) -> bool {
        let names = [name.to_string()];
        self.find(scope, &names, Some(except), true).is_some()
            || scope.is_some_and(|scope| self.has_row(scope, name))
    }

    /// `sysmlReferenceName`: how the text names a box from inside `scope`: its name alone where that finds it, else
    /// as many owners before it as it takes, else from the top (`$::`). `from` is the box the name is written on.
    pub fn reference(&self, scope: Option<usize>, from: Option<usize>, target: usize) -> String {
        let called = |at: usize| {
            let called = self.called[at].as_deref();
            called
                .or(text(self.sysml(at), "shortName"))
                .unwrap_or(&self.names[at])
        };
        let mut path: Vec<String> = self
            .outward(Some(target))
            .map(|at| called(at).into())
            .collect();
        path.reverse();
        for start in (0..path.len()).rev() {
            let names = &path[start..];
            let except = self.except_for(names, from);
            let Some((found, at)) = self.find_first(scope, &names[0], except, true) else {
                continue;
            };
            if self.find_rest(Some(found), &names[1..]) != Some(target) {
                continue;
            }
            let is_owned = at.is_none_or(|at| self.parent(found) == Some(at));
            if !is_owned && at.is_some_and(|at| self.inherits_untold(at)) {
                continue;
            }
            // Nor past an owner whose members cannot be told, where another box has the name: it may be one of them.
            let mut past = self.outward(scope).take_while(|one| Some(*one) != at);
            if !self.has_other(&names[0], Some(found)) || !past.any(|at| self.inherits_untold(at)) {
                return qualified(names);
            }
        }
        format!("$::{}", qualified(&path))
    }

    /// `giveName`: a name of its own for a box, `accept1`, that nothing finds yet from where it stands, nor is taken
    /// otherwise.
    pub fn give_name(&mut self, at: usize, is_taken: &dyn Fn(&str) -> bool) -> String {
        let name = name_for(self.metaclass(at), |name| {
            is_taken(name) || self.name_finds(self.parent(at), name, at)
        });
        self.names[at].clone_from(&name);
        // Who redefines it is called as it is.
        self.call();
        name
    }

    /// `withBehaviourNames`: a name for each new box of behaviour named by its keyword alone where the text could
    /// not name a box else: one a succession or a transition names, one whose own header names a box inside it,
    /// one any other line names or goes through that nothing finds.
    pub fn name_behaviour(&mut self) {
        let mut named: HashSet<usize> = HashSet::new();
        let (mut passed, mut is_passed) = (Vec::new(), HashSet::new());
        for (from, to, line) in &self.diagram.lines {
            let metaclass = text(line.sysml.as_ref(), "metaclass").unwrap_or_default();
            let ends = [from, to].map(|end| self.tree.nodes.get(*end).copied());
            if matches!(metaclass, "Succession" | "Transition") {
                named.extend(ends.into_iter().flatten());
            }
            let is_header = matches!(
                metaclass,
                "Specialization" | "Subsetting" | "Redefinition" | "FeatureTyping"
            );
            for end in if is_header { &ends[1..] } else { &ends[..] } {
                let around: Vec<usize> = self.outward(*end).collect();
                for at in around {
                    if is_passed.insert(at) {
                        passed.push(at);
                    }
                    if is_header && Some(at) == ends[0] {
                        named.insert(at);
                    }
                }
            }
        }
        let is_new = |names: &Names, at: usize| {
            names.is_keyword_named(at) && origin_of(names.sysml(at)).is_none()
        };
        for &at in &self.tree.order {
            if named.contains(&at) && is_new(self, at) {
                self.give_name(at, &|_| false);
            }
        }
        // Until each is found by its name: one that gets a name may be found in place of another in turn.
        let mut given = true;
        while given {
            given = false;
            for &at in &passed {
                let found = self.found_for(at);
                if found == Some(at) {
                    continue;
                }
                let nameless = [Some(at), found]
                    .into_iter()
                    .flatten()
                    .find(|one| is_new(self, *one));
                if let Some(nameless) = nameless {
                    self.give_name(nameless, &|_| false);
                    given = true;
                }
            }
        }
    }

    /// `sysmlDrawing`'s names: each box by its qualified name, a start and a done after their owner
    /// (`Drive::start`), one of no name in its text by the name the import gave it (`CheckFuel::decide2`); none for
    /// what stands in one of no name.
    pub fn in_package(&self) -> Vec<Option<String>> {
        let count = self.names.len();
        let mut qualified = vec![String::new(); count];
        let mut unnamed = vec![false; count];
        for &at in &self.tree.order {
            let origin = origin_of(self.sysml(at));
            unnamed[at] = origin.is_some_and(|origin| origin.get("qualifiedName").is_none());
            qualified[at] = self.names[at].clone();
            if let Some(parent) = self.parent(at) {
                unnamed[at] |= unnamed[parent];
                qualified[at] = format!("{}::{}", qualified[parent], self.names[at]);
            }
        }
        let mut ends: HashMap<usize, String> = HashMap::new();
        let mut taken: HashSet<String> = HashSet::new();
        for &at in &self.tree.order {
            let Some(parent) = self.parent(at).filter(|parent| !unnamed[*parent]) else {
                continue;
            };
            let end = match self.metaclass(at) {
                Some("StartNode") => Some("start"),
                Some("DoneNode") => Some("done"),
                _ => None,
            };
            let within = &qualified[parent];
            let name = match end {
                Some(end) => Some(format!("{within}::{end}")).filter(|name| !taken.contains(name)),
                None if !unnamed[at] => None,
                None => {
                    let siblings = self.tree.children[parent].iter().copied();
                    let siblings: HashSet<String> = siblings
                        .filter(|other| *other != at && !unnamed[*other])
                        .map(|other| format!("{within}::{}", self.names[other]))
                        .collect();
                    let base = format!("{within}::{}", self.names[at]);
                    let numbered = (2..).map(|number| format!("{base}{number}"));
                    let mut all = std::iter::once(base.clone()).chain(numbered);
                    all.find(|name| !taken.contains(name) && !siblings.contains(name))
                }
            };
            if let Some(name) = name {
                taken.insert(name.clone());
                ends.insert(at, name);
            }
        }
        let name = |at: usize| {
            ends.remove(&at)
                .or_else(|| (!unnamed[at]).then(|| qualified[at].clone()))
        };
        (0..count).map(name).collect()
    }
}

/// How long the qualified name at the start of a text is: `$::Commands::Start`.
pub(super) fn qualified_end(text: &str) -> Option<usize> {
    let mut end = if text.starts_with("$::") { 3 } else { 0 };
    end += name_end(&text[end..])?;
    while let Some(next) = text[end..].strip_prefix("::").and_then(name_end) {
        end += 2 + next;
    }
    Some(end)
}
