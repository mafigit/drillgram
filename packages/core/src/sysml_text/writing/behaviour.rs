//! Behaviour written as SysML v2 text (`exportBehaviour.ts`, SysML 6/10): an action, a state and a perform with
//! their parameters, a state's `entry`, `do` and `exit`, a send and an accept with what they say, a control node as
//! `fork f;`, an action's start as `first start;`, a state's as `entry;` with its successions after it, a done as
//! nothing (`then done;` names it); each succession and transition a statement of the owner of its source.

use super::words::{Described, Lines, again, is, list, member, spaced, text};
use super::{Line, Owner, Statement, Writer};
use crate::scene::frames::sysml_keyword;
use crate::sysml::sysml_name;
use crate::sysml_data::{is_behaviour_line, is_state};

pub(super) const STATE_ACTIONS: [&str; 3] = ["entry", "do", "exit"];

/// `isSysmlElse`.
pub(super) fn is_else(line: &Line) -> bool {
    line.metaclass() == Some("Succession") && line.text("guard") == Some("else")
}

/// ` if ready`, or nothing where it is not said.
fn after(word: &str, said: Option<&str>) -> String {
    said.map_or(String::new(), |said| format!(" {word} {said}"))
}

impl<'d> Writer<'d> {
    pub(super) fn in_state(&self, at: usize) -> bool {
        let parent = self.names.parent(at);
        is_state(parent.and_then(|parent| self.names.metaclass(parent)))
    }

    /// Whether a box is the start of a state machine: its successions stand right after its `entry;`.
    pub(super) fn is_entry(&self, at: usize) -> bool {
        self.names.metaclass(at) == Some("StartNode") && self.in_state(at)
    }

    /// `isStateElse`: an else in a state's body, where SysML has none: it is written as a transition.
    pub(super) fn is_state_else(&self, line: &Line) -> bool {
        is_else(line) && self.in_state(line.from)
    }

    /// How a statement names a box: `start` and `done` of its own owner as they are.
    pub(super) fn step_in(&self, owner: Owner, target: usize) -> String {
        let is_own = self.names.parent(target) == owner;
        match self.names.metaclass(target) {
            Some("StartNode") if is_own => "start".into(),
            Some("DoneNode") if is_own => "done".into(),
            _ => self.name_in(owner, target),
        }
    }

    /// `elseGuard`: none of the guards of the other lines from its state holds.
    fn else_guard(&self, line: &Line) -> Option<String> {
        let others = self.lines_from(line.from).filter(|one| {
            !std::ptr::eq(*one, line) && is_behaviour_line(one.metaclass()) && !is_else(one)
        });
        let guards: Vec<String> = others
            .filter_map(|one| one.text("guard"))
            .map(|guard| match guard.contains(crate::js::is_space) {
                true => format!("({guard})"),
                false => guard.to_string(),
            })
            .collect();
        match &guards[..] {
            [] => None,
            [guard] => Some(format!("not {guard}")),
            all => Some(format!("not ({})", all.join(" or "))),
        }
    }

    /// A succession or a transition as a fresh text writes it.
    pub(super) fn succession(&self, line: &Line) -> String {
        let owner = self.names.parent(line.from);
        let [from, to] = [line.from, line.to].map(|end| self.step_in(owner, end));
        self.succession_as(line, None, Some(&from), &to)
    }

    /// `statementText`: a succession or a transition as a statement in its owner, between ends of these names: with
    /// its name where it had one; one that follows its source without naming it (`then b;`) has no `from`. An else
    /// names none either, but in a state's body, where it is a transition.
    pub(super) fn succession_as(
        &self,
        line: &Line,
        name: Option<&str>,
        from: Option<&str>,
        to: &str,
    ) -> String {
        let named = name.map_or(String::new(), |name| format!("{name} "));
        if is_else(line) && !self.is_state_else(line) {
            return format!("else {to};");
        }
        let first = from.unwrap_or_default();
        if is_else(line) {
            let guard = after("if", self.else_guard(line).as_deref());
            return format!("transition {named}first {first}{guard} then {to};");
        }
        let guard = after("if", line.text("guard"));
        if line.metaclass() == Some("Transition") {
            let trigger = after("accept", line.text("trigger"));
            let effect = after("do", line.text("effect"));
            return format!("transition {named}first {first}{trigger}{guard}{effect} then {to};");
        }
        match (name, from) {
            (Some(name), _) => format!("succession {name} first {first}{guard} then {to};"),
            (None, Some(_)) => format!("first {first}{guard} then {to};"),
            (None, None) => format!("{guard} then {to};").trim_start().to_string(),
        }
    }

    /// A box as a member of a body or of the text, but a done; then the else successions from it.
    pub(super) fn member_of_text(
        &self,
        at: usize,
        owner: Owner,
        inside: &mut [Lines],
        members: &mut Vec<Lines>,
    ) {
        if self.names.metaclass(at) == Some("DoneNode") {
            return;
        }
        let said = std::mem::take(&mut inside[at]);
        members.push(self.as_end(owner, at, said));
        if owner.is_some() && self.is_entry(at) {
            members.extend(self.initial(at));
        }
        let lines = self.lines_from(at);
        let otherwise = lines.filter(|line| is_else(line) && !self.is_state_else(line));
        members.extend(otherwise.map(|line| member(&self.succession(line))));
    }

    /// The initial transitions of a state machine, from its start: `then Off;`.
    fn initial(&self, start: usize) -> impl Iterator<Item = Lines> {
        let owner = self.names.parent(start);
        let lines = self.lines_from(start);
        lines
            .filter(|line| is_behaviour_line(line.metaclass()) && !is_else(line))
            .map(move |line| member(&format!("then {};", self.step_in(owner, line.to))))
    }

    /// `behaviourMembers`: a box's parameters, a state's actions, its boxes, a state's start with its successions
    /// after it, and the statements of the lines that start in it.
    pub(super) fn behaviour(
        &self,
        at: usize,
        inside: Option<&mut [Lines]>,
        members: &mut Vec<Lines>,
    ) {
        let sysml = self.names.sysml(at);
        members.extend(list(sysml, "parameters").iter().map(parameter));
        // A state whose entry action says more than `entry;` starts there: its start is no `entry;` of its own.
        let children = &self.names.tree.children[at];
        let mut starts = children
            .iter()
            .copied()
            .filter(|child| self.is_entry(*child));
        let start = text(sysml, "entry").and_then(|_| starts.next());
        for which in STATE_ACTIONS {
            let Some(action) = text(sysml, which) else {
                continue;
            };
            members.push(member(&format!("{which} {action};")));
            if which == "entry" {
                let start = start.filter(|_| inside.is_some());
                members.extend(start.into_iter().flat_map(|start| self.initial(start)));
            }
        }
        let Some(inside) = inside else {
            return;
        };
        for &child in children {
            if Some(child) != start {
                self.member_of_text(child, Some(at), inside, members);
            }
        }
        let lines = self.lines_in(Statement::Behaviour, Some(at));
        members.extend(lines.map(|line| member(&self.succession(line))));
    }

    /// `behaviourElement`: a box as its lines, a perform, a send, an accept, a control node and a parallel state in
    /// their own words.
    pub(super) fn behaviour_element(&self, at: usize, mut described: Described) -> Lines {
        let sysml = self.names.sysml(at);
        let Some(metaclass) = self.names.metaclass(at) else {
            return described.written();
        };
        let said = |key: &str| text(sysml, key).map(str::to_string);
        let with = |word: &str, key: &str| text(sysml, key).map(|said| format!("{word} {said}"));
        let keyword = sysml_keyword(metaclass).unwrap_or_default();
        let header = match metaclass {
            "StartNode" => {
                return member(if self.in_state(at) {
                    "entry;"
                } else {
                    "first start;"
                });
            }
            "ForkNode" | "JoinNode" | "DecisionNode" | "MergeNode" => {
                spaced(&[Some(keyword.into()), named(&described, keyword, "")])
            }
            "PerformActionUsage" => {
                let many = described.multiplicity.take();
                let typed = described.typed.take();
                let typed = typed.map(|typed| format!(" : {typed}"));
                let typed =
                    typed.unwrap_or_default() + &many.map_or(String::new(), |m| format!("[{m}]"));
                // `perform steer;` names what it performs alone; a perform of its own name says it after `::>`.
                let is_own = described.name != keyword
                    || described.short_name.is_some()
                    || !typed.is_empty();
                match said("performs") {
                    Some(performs) if !is_own => {
                        let named = named(&described, keyword, "");
                        spaced(&[Some("perform".into()), some(&performs), named])
                    }
                    performs => spaced(&[
                        Some(keyword.into()),
                        named(&described, keyword, &typed),
                        performs.map(|performs| format!("::> {performs}")),
                    ]),
                }
            }
            "SendActionUsage" => spaced(&[
                named(&described, keyword, "").map(|name| format!("action {name}")),
                Some(keyword.into()),
                some(text(sysml, "payload").unwrap_or("()")),
                with("via", "via"),
                with("to", "receiver"),
            ]),
            "AcceptActionUsage" => spaced(&[
                named(&described, keyword, "").map(|name| format!("action {name}")),
                Some(keyword.into()),
                some(text(sysml, "payload").unwrap_or("when true")),
                with("via", "via"),
            ]),
            "StateDefinition" | "StateUsage" if is(sysml, "isParallel") => {
                return parallel(&described.written().join("\n"));
            }
            _ => return described.written(),
        };
        again(described.with_body(header))
    }
}

/// `parameterDescription`: `in item fuel : Fuel;`.
pub(super) fn parameter(row: &serde_json::Value) -> Lines {
    let row = Described::row("ItemUsage", row);
    Described {
        direction: row.direction.or(Some("in")),
        is_conjugated: false,
        ..row
    }
    .written()
}

/// A part that says something: an empty one is left out.
fn some(said: &str) -> Option<String> {
    (!said.is_empty()).then(|| said.to_string())
}

/// `named`: `<'s1'> name :> a :>> b`, or no name for a box named as its keyword says; none for nothing.
fn named(described: &Described, keyword: &str, typed: &str) -> Option<String> {
    let short = described
        .short_name
        .map(|short| format!("<{}>", sysml_name(short)));
    let name = (described.name != keyword).then(|| sysml_name(described.name));
    let declared = spaced(&[short, name]) + typed;
    let header = |sign: &str, names: &[String]| {
        (!names.is_empty()).then(|| format!("{sign} {}", names.join(", ")))
    };
    some(&spaced(&[
        some(crate::js::trim(&declared)),
        header(":>", &described.specializes),
        header(":>>", &described.redefines),
    ]))
}

/// A state that is parallel says so before its body, which SysML wants there, an empty one too.
fn parallel(written: &str) -> Lines {
    let (first, rest) = match written.split_once('\n') {
        Some((first, rest)) => (first, format!("\n{rest}")),
        None => (written, String::new()),
    };
    member(&if let Some(head) = first.strip_suffix(" {") {
        format!("{head} parallel {{{rest}")
    } else if let Some(head) = first.strip_suffix(';') {
        format!("{head} parallel {{ }}{rest}")
    } else {
        written.to_string()
    })
}
