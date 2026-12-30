//! A course (`tutorial/types.ts`): what of it is plain data comes from the client as the course
//! file, written from the TypeScript (`packages/core/js/courses.ts`) and kept once for every
//! session; what is a function (the checks, the faults of a fix step, "Do it for me", where it
//! goes, what a pick wants) is Rust, by the step's id (`code_of`). The two are put together as the
//! file comes in, and a course they do not agree on says so instead of being run.

use std::cell::RefCell;
use std::rc::Rc;

use serde::Deserialize;
use serde_json::{Value, json};

use super::checks::Test;
use super::plan::Solution;
use super::quiz::{Pick, Quiz};
use crate::event::Applied;
use crate::model::Workspace;

/// Where "Do it for me" takes the learner (`Partial<Nav>`): a view, a panel, a preview.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Way {
    pub view: Option<String>,
    pub panel: Option<&'static str>,
    pub preview: Option<&'static str>,
}

impl Way {
    pub(crate) fn view(id: impl Into<String>) -> Way {
        Way {
            view: Some(id.into()),
            ..Way::default()
        }
    }

    pub(crate) fn panel(id: &'static str) -> Way {
        Way {
            panel: Some(id),
            ..Way::default()
        }
    }
}

type WayOf = Box<dyn Fn(&Workspace) -> Applied<Way>>;

/// What a do or a fix step works out: its checks by their ids, and its functions.
#[derive(Default)]
pub(crate) struct Work {
    pub checks: Vec<(&'static str, Test)>,
    pub seed: Option<Solution>,
    pub solve: Option<Solution>,
    pub nav: Option<WayOf>,
}

/// What a step works out, by its kind; a read step and a quiz whose answer is data have nothing.
pub(crate) enum Code {
    Work(Work),
    Pick(Pick),
}

/// The functions of a step, by its id: what a module of a course is written as.
pub(crate) struct Written {
    pub id: &'static str,
    pub code: Code,
}

/// A do or a fix step, to be given its functions.
pub(crate) fn work(id: &'static str) -> Written {
    Written {
        id,
        code: Code::Work(Work::default()),
    }
}

/// A quiz that picks boxes on the canvas: which are right, and what is said of any.
pub(crate) fn pick(
    id: &'static str,
    right: impl Fn(&Workspace) -> Applied<Vec<String>> + 'static,
    why: impl Fn(&Workspace, &str) -> Applied<String> + 'static,
) -> Written {
    Written {
        id,
        code: Code::Pick(Pick {
            right: Box::new(right),
            why: Box::new(why),
        }),
    }
}

impl Written {
    fn with(mut self, change: impl FnOnce(&mut Work)) -> Written {
        if let Code::Work(work) = &mut self.code {
            change(work);
        }
        self
    }

    pub(crate) fn check(self, id: &'static str, test: Test) -> Written {
        self.with(|work| work.checks.push((id, test)))
    }

    pub(crate) fn seed(self, seed: Solution) -> Written {
        self.with(|work| work.seed = Some(seed))
    }

    pub(crate) fn solve(self, solve: Solution) -> Written {
        self.with(|work| work.solve = Some(solve))
    }

    pub(crate) fn nav(self, nav: impl Fn(&Workspace) -> Applied<Way> + 'static) -> Written {
        self.with(|work| work.nav = Some(Box::new(nav)))
    }
}

/// The course file: the catalogue (`COURSES`) with each course that can be taken, and the example
/// the C4 course is about.
#[derive(Deserialize)]
struct CourseFile {
    courses: Vec<Entry>,
    c4: super::c4::example::Example,
}

/// A course in the catalogue (`CourseEntry`).
#[derive(Deserialize)]
pub(crate) struct Entry {
    pub id: String,
    pub name: String,
    pub about: String,
    pub minutes: Value,
    /// Its About card, in Markdown.
    #[serde(default)]
    pub card: Option<String>,
    /// The parts its outline groups the modules in (J159).
    #[serde(default)]
    pub parts: Option<Vec<PartNamed>>,
    /// The course itself; none while it is being written.
    #[serde(default)]
    pub tutorial: Option<Tutorial>,
}

/// A part of the outline, by the module it begins with.
#[derive(Deserialize)]
pub(crate) struct PartNamed {
    pub title: String,
    pub from: usize,
}

/// `Tutorial`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Tutorial {
    pub id: String,
    pub name: String,
    pub modules: Vec<Module>,
    /// The workspace at the start of each module (`checkpoints`).
    pub checkpoints: Vec<Value>,
    /// The step that teaches the notation's hints: they are kept quiet before it.
    #[serde(default)]
    hints_from: Option<String>,
    /// Where the file and the code say different things: the course is not run.
    #[serde(skip)]
    pub apart: Option<String>,
}

/// `Module`.
#[derive(Deserialize)]
pub(crate) struct Module {
    pub id: String,
    pub title: String,
    pub steps: Vec<Step>,
    #[serde(default)]
    pub remember: Option<String>,
    /// Done in a new workspace of its own: it begins a part of the course.
    #[serde(default)]
    fresh: Option<Value>,
}

impl Module {
    pub(crate) fn is_fresh(&self) -> bool {
        self.fresh.is_some()
    }

    /// What the workspace of its own is called.
    pub(crate) fn fresh_name(&self) -> Option<&str> {
        self.fresh.as_ref()?.get("name")?.as_str()
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum StepKind {
    Read,
    Do,
    Fix,
    Quiz,
}

impl StepKind {
    pub(crate) fn name(self) -> &'static str {
        match self {
            StepKind::Read => "read",
            StepKind::Do => "do",
            StepKind::Fix => "fix",
            StepKind::Quiz => "quiz",
        }
    }
}

/// `Step`, with its functions.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Step {
    pub id: String,
    pub kind: StepKind,
    pub title: String,
    pub text: String,
    /// What it says on a touch screen, where it differs.
    #[serde(default)]
    pub touch: Option<String>,
    /// The controls "Show me" points at.
    #[serde(default)]
    pub show_me: Vec<String>,
    #[serde(default)]
    pub hints: Vec<String>,
    #[serde(default)]
    checks: Vec<CheckSaid>,
    #[serde(default)]
    pub quiz: Option<Quiz>,
    #[serde(skip)]
    code: Option<Code>,
}

/// A check as the file has it: its kind, its id and what it asks, in words.
#[derive(Clone, Debug, Deserialize)]
struct CheckSaid {
    kind: String,
    id: String,
    says: String,
}

/// A check of a step (`Check`).
pub(crate) struct Check<'a> {
    pub id: &'a str,
    pub says: &'a str,
    pub test: &'a Test,
}

impl Step {
    pub(crate) fn work(&self) -> Option<&Work> {
        match &self.code {
            Some(Code::Work(work)) => Some(work),
            _ => None,
        }
    }

    pub(crate) fn pick(&self) -> Option<&Pick> {
        match &self.code {
            Some(Code::Pick(pick)) => Some(pick),
            _ => None,
        }
    }

    pub(crate) fn checks(&self) -> impl Iterator<Item = Check<'_>> {
        let tests = self.work().map_or(&[][..], |work| &work.checks);
        self.checks
            .iter()
            .zip(tests)
            .map(|(said, (_, test))| Check {
                id: &said.id,
                says: &said.says,
                test,
            })
    }

    /// `solveEvent`: "Do it for me" on the step, as one change; none for a step that is done.
    pub(crate) fn solve_event(&self, ws: &Workspace) -> Applied<Option<Value>> {
        let solve = self.work().and_then(|work| work.solve.as_ref());
        self.changes(solve, ws, |title| format!("Did \"{title}\" for me"))
    }

    /// `seedEvent`: the faults of a fix step as it begins, as one change.
    pub(crate) fn seed_event(&self, ws: &Workspace) -> Applied<Option<Value>> {
        let seed = self.work().and_then(|work| work.seed.as_ref());
        self.changes(seed, ws, |title| format!("Set up \"{title}\""))
    }

    fn changes(
        &self,
        solve: Option<&Solution>,
        ws: &Workspace,
        label: impl Fn(&str) -> String,
    ) -> Applied<Option<Value>> {
        let events = solve.map_or(Ok(Vec::new()), |solve| solve(ws))?;
        Ok((!events.is_empty()).then(
            || json!({ "type": "changesApplied", "label": label(&self.title), "events": events }),
        ))
    }

    /// Why the file's step and the code's are not one, where they are not.
    fn apart(&self) -> Option<String> {
        let id = &self.id;
        let kinds = |test: &Test| match test {
            Test::State(_) => "state",
            Test::Action(_) => "action",
        };
        match (self.kind, &self.code) {
            (StepKind::Read, None) => None,
            (StepKind::Quiz, code) => match (&self.quiz, code) {
                (Some(Quiz::Pick { .. }), Some(Code::Pick(_))) => None,
                (Some(Quiz::Pick { .. }), _) => Some(format!("no answer to the pick {id}")),
                (Some(_), None) => None,
                _ => Some(format!("another kind of quiz in {id}")),
            },
            (StepKind::Do | StepKind::Fix, Some(Code::Work(work))) => {
                let said = self.checks.iter().map(|c| (c.id.as_str(), c.kind.as_str()));
                let have = work.checks.iter().map(|(id, test)| (*id, kinds(test)));
                if !said.eq(have) {
                    Some(format!("other checks in {id}"))
                } else if work.solve.is_none() {
                    Some(format!("no solution of {id}"))
                } else if work.seed.is_some() != (self.kind == StepKind::Fix) {
                    Some(format!("faults of a step to fix alone in {id}"))
                } else {
                    None
                }
            }
            (_, _) => Some(format!("no code for {id}, or another kind of step")),
        }
    }
}

/// Where a step is in its course (`StepPlace`).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Place {
    pub module: usize,
    pub index: usize,
}

impl Tutorial {
    /// Gives each step its functions, and says where the two do not agree.
    fn join(&mut self, mut code: Vec<Written>) {
        for step in self.modules.iter_mut().flat_map(|m| &mut m.steps) {
            if let Some(at) = code.iter().position(|one| one.id == step.id) {
                step.code = Some(code.swap_remove(at).code);
            }
            self.apart = self.apart.take().or_else(|| step.apart());
        }
        if let Some(left) = code.first() {
            let left = format!("no step {}", left.id);
            self.apart = self.apart.take().or(Some(left));
        }
        if self.modules.iter().any(|m| m.steps.is_empty()) || self.modules.is_empty() {
            self.apart = self.apart.take().or(Some("a module without a step".into()));
        }
    }

    pub(crate) fn step(&self, at: Place) -> Option<&Step> {
        self.modules.get(at.module)?.steps.get(at.index)
    }

    /// `stepAt`: a step of the course by its id.
    pub(crate) fn step_at(&self, id: &str) -> Option<Place> {
        self.modules.iter().enumerate().find_map(|(module, one)| {
            let index = one.steps.iter().position(|step| step.id == id)?;
            Some(Place { module, index })
        })
    }

    /// `beforeHints`: whether a step comes before the one that teaches the notation's hints (J166).
    pub(crate) fn before_hints(&self, place: Place) -> bool {
        let from = self.hints_from.as_deref().and_then(|id| self.step_at(id));
        from.is_some_and(|from| (place.module, place.index) < (from.module, from.index))
    }

    /// `partStart`: where the part of the course that a module is in begins: the last module up to
    /// it that is done in a workspace of its own, else the first.
    pub(crate) fn part_start(&self, module: usize) -> usize {
        (1..=module.min(self.modules.len() - 1))
            .rev()
            .find(|&at| self.modules[at].is_fresh())
            .unwrap_or(0)
    }

    /// `checkpointEvent`: "Jump to module": the event that loads its stored checkpoint, checked as
    /// a saved workspace; none when there is none or it is no workspace.
    pub(crate) fn checkpoint_event(&self, module: usize) -> Applied<Option<Value>> {
        let Some(ws) = crate::loaded::brought(self.checkpoints.get(module))? else {
            return Ok(None);
        };
        Ok(Some(json!({
            "type": "checkpointLoaded", "tutorial": self.id, "module": module, "workspace": ws,
        })))
    }

    /// `loadedModule`: the module whose checkpoint was loaded last in what is done of a log.
    pub(crate) fn loaded_module<'l>(course: &str, done: &'l [Value]) -> Option<&'l Value> {
        let events = done.iter().rev().filter_map(|entry| entry.get("event"));
        let is = |event: &Value, key: &str, said: &str| {
            event.get(key).and_then(Value::as_str) == Some(said)
        };
        events
            .into_iter()
            .find(|e| is(e, "type", "checkpointLoaded") && is(e, "tutorial", course))
            .and_then(|event| event.get("module"))
    }
}

/// The courses a client gave, with their functions.
pub(crate) struct Courses {
    pub all: Vec<Entry>,
    pub c4: Rc<super::c4::example::Example>,
}

impl Courses {
    /// `courseNamed`.
    pub(crate) fn named(&self, id: &str) -> Option<&Entry> {
        self.all.iter().find(|course| course.id == id)
    }
}

thread_local! {
    /// The course file as it was given last, for every session.
    static COURSES: RefCell<Option<Rc<Courses>>> = const { RefCell::new(None) };
}

/// The functions of a course, by its id; none for one the core has none of.
fn code_of(course: &str) -> Vec<Written> {
    match course {
        "fixture" => super::fixture::steps(),
        "c4" => super::c4::steps(),
        _ => Vec::new(),
    }
}

/// Keeps the course file for this call and all after it, or says why it is none.
pub(crate) fn keep(file: Value) -> Result<(), String> {
    let file: CourseFile =
        serde_json::from_value(file).map_err(|why| format!("no course file: {why}"))?;
    file.c4.whole()?;
    let mut all = file.courses;
    for entry in &mut all {
        if let Some(tutorial) = &mut entry.tutorial {
            tutorial.join(code_of(&entry.id));
        }
    }
    let kept = Courses {
        all,
        c4: Rc::new(file.c4),
    };
    COURSES.set(Some(Rc::new(kept)));
    Ok(())
}

/// The courses, where a client has given them.
pub(crate) fn courses() -> Option<Rc<Courses>> {
    COURSES.with_borrow(Clone::clone)
}

#[cfg(test)]
mod tests {
    use super::*;

    // The courses have one module of a workspace of its own each.
    #[test]
    fn a_part_begins_at_the_last_module_up_to_it_with_a_workspace_of_its_own() {
        let module = |fresh: bool| {
            let mut one = json!({ "id": "m", "title": "M", "steps": [] });
            if fresh {
                one["fresh"] = json!({ "name": "New" });
            }
            one
        };
        let modules = [true, false, true, false, true, false].map(module);
        let course = json!({
            "id": "c", "name": "C", "checkpoints": [],
            "modules": modules,
        });
        let course: Tutorial = serde_json::from_value(course).expect("a course");
        let parts: Vec<usize> = (0..6).map(|at| course.part_start(at)).collect();
        assert_eq!(parts, [0, 0, 2, 2, 4, 4]);
        assert_eq!(course.part_start(9), 4);
    }
}
