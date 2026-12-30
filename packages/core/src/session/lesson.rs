//! The tools of the tutorials (slice 5 of #119): the lesson of a course in the session
//! (apps/web `composables/useLesson.ts`) and what an agent does with it (`lib/agentTutorials.ts`),
//! in the same words. The courses are `crate::tutorial`'s: their functions in Rust, their words from
//! the course file a client hands over once (`{want: "courses"}`).
//!
//! Which step is open, where the log stood as it began and what passed since is the session's
//! (`Lesson`). What a learner's way through a course is outlives the session and is the client's:
//! each call brings its bookmarks, and which panel and preview are open (`{want: "tutorials"}`),
//! and where one changed the answer carries it back to be kept, with what is to be shown
//! (`tutorials` beside `answer` or `refused`).
//!
//! A tool changes the workspace, then checks its step, and the key a check reads may need widths of
//! the client: `Before` keeps the session as it was, for these tools as for all, and `tool_json` puts
//! it back where a tool is to be asked again, or met what the core does not follow.

#[cfg(feature = "full")]
pub(super) mod pressed;

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde::Deserialize;
use serde_json::{Map, Value, json};

use super::client::{Given, want_courses};
use super::schema::{Schema, id, object, parse_args};
use super::{Answered, Fault, Opened, Session, refused};
use crate::boxes::unported;
use crate::event::{Applied, NotApplied, truthy};
use crate::history::History;
use crate::text::Measure;
use crate::tutorial::checks::{KeyEntry, Look, Nav, StepMark, Test, flat_events};
use crate::tutorial::course::{Courses, Entry, Place, Step, StepKind, Tutorial, Way, courses};
use crate::tutorial::progress::{CheckStatus, Now, Progress, run_checks};
use crate::tutorial::quiz::{self, Answer, grade};

/// The tools `run` runs.
pub(crate) const TOOLS: [&str; 6] = [
    "list_tutorials",
    "start_tutorial",
    "tutorial_status",
    "check_tutorial_step",
    "solve_tutorial_step",
    "load_tutorial_checkpoint",
];

/// What a client keeps and shows of the courses, as it is when a tool is called.
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct Tutorials {
    /// The open workspace's id.
    pub workspace: String,
    /// The bookmark of each course, by its id, as the client kept them (`drillgram.tutorials`).
    #[serde(default)]
    bookmarks: Value,
    /// The panel open beside the canvas, when one is.
    #[serde(default)]
    panel: Option<String>,
    /// The preview of colour vision, when there is one (`none`: there is not).
    #[serde(default)]
    preview: Option<String>,
}

impl Tutorials {
    /// The bookmark of the course the lesson has open, else of the first that opened in this workspace.
    pub(super) fn bookmark(&self, session: &Session) -> Applied<Option<Bookmark>> {
        let all = read_all(&self.bookmarks);
        let mut here = all
            .iter()
            .filter(|(_, one)| one["workspace"] == *self.workspace);
        let open = session.lesson.course.as_deref();
        let open = here.clone().find(|(course, _)| Some(*course) == open);
        let bookmark = open.or_else(|| here.next());
        bookmark.map(|(_, one)| Bookmark::read(one)).transpose()
    }
}

/// The lesson as it stands in this session (the refs of `useLesson`).
#[derive(Clone, Debug, Default)]
pub(crate) struct Lesson {
    /// The course that is loaded; none before the first tool that needs one.
    course: Option<String>,
    place: Place,
    /// Where the log stood as the step began: its action checks count from there.
    mark: StepMark,
    /// Where it stood when every check of the open step passed: an undo back before it takes the
    /// step's tick away.
    passed_at: Option<StepMark>,
    /// The action checks of the open step that passed: they stay passed.
    latched: HashSet<String>,
    /// A preview that "Do it for me" turned on.
    solved_preview: Option<String>,
    /// A step was opened here: the panel it worked in may be left open.
    visited: bool,
}

/// The session as it was before a tool ran: the history only once it changed.
#[derive(Clone, Debug)]
pub(crate) struct Before {
    view: String,
    lesson: Lesson,
    history: Option<History>,
}

impl Before {
    pub(crate) fn of(session: &Session) -> Before {
        Before {
            view: session.view.clone(),
            lesson: session.lesson.clone(),
            history: None,
        }
    }

    /// The history as it was, kept before the first change of the call.
    pub(crate) fn hold(&mut self, history: &History) {
        self.history.get_or_insert_with(|| history.clone());
    }

    /// Puts the session back.
    pub(crate) fn restore(self, session: &mut Session) {
        session.view = self.view;
        session.lesson = self.lesson;
        if let Some(history) = self.history {
            session.history = history;
        }
    }
}

/// `Bookmark`: where the learner is in a course, as the client kept it: what is not read here is
/// carried along.
#[derive(Clone, Debug)]
pub(crate) struct Bookmark {
    kept: Map<String, Value>,
}

/// A bookmark's fields, as far as the lesson reads them, to say that they are what it takes them for.
#[derive(Deserialize)]
struct Fields {
    #[serde(default, rename = "step")]
    _step: Option<String>,
    #[serde(rename = "finished")]
    _finished: Vec<String>,
    #[serde(rename = "seeded")]
    _seeded: Vec<String>,
    #[serde(default, rename = "loaded")]
    _loaded: Option<usize>,
    #[serde(default, rename = "parts")]
    _parts: Option<HashMap<String, String>>,
    #[serde(default, rename = "jump")]
    _jump: Option<Jump>,
}

/// A jump asked in another workspace of the course.
#[derive(Clone, Copy, Deserialize)]
struct Jump {
    module: usize,
    load: bool,
    #[serde(default)]
    index: usize,
}

/// `isBookmark`.
fn is_bookmark(value: &Value, course: &str) -> bool {
    value.is_object()
        && value["course"] == course
        && value["workspace"].is_string()
        && value["finished"].is_array()
        && value["seeded"].is_array()
        && (value["answers"].is_object() || value["answers"].is_array())
}

/// `readAll`: the bookmarks there are, by their courses.
pub(crate) fn read_all(kept: &Value) -> Vec<(&str, &Value)> {
    let Some(all) = kept.as_object() else {
        return Vec::new();
    };
    // `Object.values`: the names that are whole numbers first; no course has one.
    let named = all.iter().map(|(course, one)| (course.as_str(), one));
    named
        .filter(|(course, one)| is_bookmark(one, course))
        .collect()
}

impl Bookmark {
    fn read(value: &Value) -> Applied<Bookmark> {
        let odd = |why: &dyn std::fmt::Display| unported(&format!("a bookmark of a course: {why}"));
        Fields::deserialize(value).map_err(|why| odd(&why))?;
        let kept = value.as_object().cloned();
        Ok(Bookmark {
            kept: kept.ok_or_else(|| odd(&"no object"))?,
        })
    }

    /// `newBookmark`, with its part.
    pub(crate) fn new(course: &str, workspace: &str) -> Bookmark {
        let kept = json!({
            "course": course, "workspace": workspace, "open": true, "finished": [], "seeded": [],
            "answers": {}, "parts": { "0": workspace },
        });
        Bookmark {
            kept: kept.as_object().cloned().unwrap_or_default(),
        }
    }

    /// What it says under a name, for what the lesson only shows.
    pub(crate) fn said(&self, key: &str) -> &Value {
        self.kept.get(key).unwrap_or(&Value::Null)
    }

    /// The bookmark as the client keeps it.
    pub(crate) fn into_kept(self) -> Map<String, Value> {
        self.kept
    }

    fn text(&self, key: &str) -> Option<&str> {
        self.kept.get(key).and_then(Value::as_str)
    }

    pub(crate) fn says(&self, key: &str) -> bool {
        truthy(self.kept.get(key))
    }

    fn loaded(&self) -> Option<usize> {
        let loaded = self.kept.get("loaded").and_then(Value::as_u64);
        loaded.and_then(|n| usize::try_from(n).ok())
    }

    fn jump(&self) -> Option<Jump> {
        Jump::deserialize(self.kept.get("jump")?).ok()
    }

    fn list(&self, key: &str) -> impl Iterator<Item = &str> {
        let list = self.kept.get(key).and_then(Value::as_array);
        list.into_iter().flatten().filter_map(Value::as_str)
    }

    /// Changed, a field at a time.
    fn change(&mut self, change: Change) {
        for (key, value) in change {
            match value {
                Some(value) => self.kept.insert(key.to_string(), value),
                None => self.kept.shift_remove(key),
            };
        }
    }

    /// `partsOf`: the workspace of each part of the course, that of the open one too.
    fn parts(&self, part: usize) -> Map<String, Value> {
        let parts = self.kept.get("parts").and_then(Value::as_object);
        let mut parts = parts.cloned().unwrap_or_default();
        parts.insert(part.to_string(), json!(self.text("workspace")));
        parts
    }

    /// `forgetFrom`: without what was kept of a module and of those after it in its part.
    fn forgetting(&self, course: &Tutorial, module: usize) -> Change<'static> {
        let again = course.again_from(module);
        let answers = self.kept.get("answers").and_then(Value::as_object);
        let answers = answers.cloned().unwrap_or_default().into_iter();
        let answers: Map<String, Value> = answers
            .filter(|(step, _)| !again.contains(&step.as_str()))
            .collect();
        vec![
            ("finished", Some(self.without("finished", &again))),
            ("seeded", Some(self.without("seeded", &again))),
            ("answers", Some(Value::Object(answers))),
        ]
    }

    /// The list with one more.
    fn and(&self, key: &str, step: &str) -> Value {
        json!(self.list(key).chain([step]).collect::<Vec<_>>())
    }

    /// The list without some.
    fn without(&self, key: &str, steps: &[&str]) -> Value {
        json!(
            self.list(key)
                .filter(|id| !steps.contains(id))
                .collect::<Vec<_>>()
        )
    }
}

impl Progress for Bookmark {
    fn finished(&self, step: &str) -> bool {
        self.list("finished").any(|id| id == step)
    }

    fn seeded(&self, step: &str) -> bool {
        self.list("seeded").any(|id| id == step)
    }

    fn answer(&self, step: &str) -> Applied<Option<Answer>> {
        let answers = self.kept.get("answers");
        let Some(answer) = answers.and_then(|all| all.get(step)) else {
            return Ok(None);
        };
        Answer::deserialize(answer)
            .map(Some)
            .map_err(|why| unported(&format!("an answer kept of the quiz {step}: {why}")))
    }
}

/// What a bookmark is changed to; none: the field goes.
type Change<'c> = Vec<(&'c str, Option<Value>)>;

/// A tool at its work on the lesson.
struct Run<'a> {
    session: &'a mut Session,
    at: &'a str,
    measure: &'a Measure<'a>,
    courses: Rc<Courses>,
    workspace: &'a str,
    /// The bookmark of the course that opened in this workspace.
    bookmark: Option<Bookmark>,
    panel: Option<String>,
    preview: Option<String>,
    /// The checks of the open step, as they were run last.
    checks: Vec<CheckStatus>,
    /// The view the faults of a fix step are on, on its way: `showFaults` is not waited for, so what
    /// the tool checks and says is of the view before, until a change was saved.
    shown: Option<String>,
    /// What the client is to keep and to show.
    told: Map<String, Value>,
    /// What is open in the panel of the lesson, where a learner presses in it.
    #[cfg(feature = "full")]
    open: pressed::Open,
    /// The learner at the panel; none where a tool runs.
    #[cfg(feature = "full")]
    learner: Option<pressed::Learner>,
}

/// Runs the tool of slice 5; `None` for another.
pub(crate) fn run(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    given: &Given,
    measure: &Measure,
) -> Option<Answered> {
    TOOLS
        .contains(&tool)
        .then(|| run_tutorial_tool(session, tool, args, given, measure))
}

/// `runTutorialTool`.
fn run_tutorial_tool(
    session: &mut Session,
    tool: &'static str,
    args: Option<&Value>,
    given: &Given,
    measure: &Measure,
) -> Answered {
    let schema = match tool {
        "start_tutorial" => object(vec![("tutorial_id", id())]),
        "load_tutorial_checkpoint" => {
            let module = Schema::Num {
                int: true,
                min: Some(0.0),
                max: Some(1000.0),
            };
            object(vec![
                ("module", module),
                ("overwrite", Schema::Bool.optional()),
            ])
        }
        _ => object(Vec::new()),
    };
    let args = parse_args(tool, &schema, args)?;
    let tutorials = match &given.client.tutorials {
        None => {
            // Both at once, so that they cost one round.
            let mut wants = vec![json!({ "want": "tutorials" })];
            if courses().is_none() {
                wants.push(want_courses());
            }
            return Err(Fault::Wants(wants));
        }
        Some(None) => {
            return refused(
                "This tab has no tutorials: open the workspace in the editor, not as a guest or read-only.",
            );
        }
        Some(Some(tutorials)) => tutorials,
    };
    let courses = courses().ok_or_else(|| Fault::Wants(vec![want_courses()]))?;
    if tool == "list_tutorials" {
        return Ok(list(&courses, tutorials));
    }
    let mut run = Run::begin(session, given.at, measure, courses, tutorials)?;
    let answer = match tool {
        "start_tutorial" => run.start(args.get("tutorial_id").and_then(Value::as_str)),
        "tutorial_status" => run.lesson_here().and_then(|_| run.status()),
        "check_tutorial_step" => run.check_step(),
        "solve_tutorial_step" => run.solve_step(),
        _ => run.load_checkpoint(
            args.get("module").and_then(Value::as_f64).unwrap_or(0.0) as usize,
            args.get("overwrite") == Some(&json!(true)),
        ),
    };
    run.arrive()?;
    let told = std::mem::take(&mut run.told);
    session.told = (!told.is_empty()).then_some(Value::Object(told));
    answer
}

/// `list_tutorials`.
fn list(courses: &Courses, tutorials: &Tutorials) -> Value {
    let kept = read_all(&tutorials.bookmarks);
    let courses = courses.all.iter().map(|course| {
        let kept = kept.iter().find(|(id, _)| *id == course.id);
        let here = kept.is_some_and(|(_, one)| one["workspace"] == *tutorials.workspace);
        json!({
            "id": course.id, "name": course.name, "about": course.about,
            "minutes": course.minutes, "available": course.tutorial.is_some(),
            "started": kept.is_some(), "here": here,
        })
    });
    json!({ "tutorials": courses.collect::<Vec<_>>() })
}

const NO_COURSE: &str = "This workspace is no tutorial's. Start one with start_tutorial in an empty workspace, or the user opens the course's workspace \
(Courses in the workspace menu, then Resume) and pairs the agent again there.";

/// The course a bookmark or a tool names, where its words and its functions agree.
pub(super) fn whole(entry: &Entry) -> Applied<Option<&Tutorial>> {
    match &entry.tutorial {
        Some(Tutorial {
            apart: Some(why), ..
        }) => Err(unported(&format!(
            "the course {} of the course file: {why}",
            entry.id
        ))),
        course => Ok(course.as_ref()),
    }
}

fn is_work(step: &Step) -> bool {
    matches!(step.kind, StepKind::Do | StepKind::Fix)
}

/// `checksForAgent`.
fn checks_said(checks: &[CheckStatus]) -> Value {
    let said = checks.iter().map(|check| {
        let mut said = json!({ "id": check.id, "says": check.says, "pass": check.pass() });
        if let Some(why) = &check.why {
            said["why"] = json!(why);
        }
        said
    });
    json!(said.collect::<Vec<_>>())
}

impl<'a> Run<'a> {
    /// The lesson of this session as the client has it now.
    fn begin(
        session: &'a mut Session,
        at: &'a str,
        measure: &'a Measure<'a>,
        courses: Rc<Courses>,
        tutorials: &'a Tutorials,
    ) -> Result<Run<'a>, Fault> {
        let bookmark = tutorials.bookmark(session)?;
        let preview = tutorials.preview.clone();
        let mut run = Run {
            session,
            at,
            measure,
            courses,
            workspace: &tutorials.workspace,
            bookmark,
            panel: tutorials.panel.clone(),
            preview: preview.filter(|preview| preview != "none"),
            checks: Vec::new(),
            shown: None,
            told: Map::new(),
            #[cfg(feature = "full")]
            open: pressed::Open::default(),
            #[cfg(feature = "full")]
            learner: None,
        };
        run.follow();
        Ok(run)
    }

    /// Another course's bookmark, none, or one with a jump to make: the lesson begins anew, as the
    /// editor's does when it is opened.
    fn follow(&mut self) {
        let course = self.session.lesson.course.as_deref();
        let same = self
            .bookmark
            .as_ref()
            .is_some_and(|kept| kept.text("course") == course && kept.jump().is_none());
        if !same {
            self.session.lesson = Lesson::default();
        }
    }

    /// `markStep`: where the log stands.
    fn mark(&self) -> StepMark {
        StepMark::of(self.session.history.log(), self.session.history.cursor())
    }

    /// `tutorial.value`.
    fn tutorial<'c>(&self, courses: &'c Courses) -> Applied<Option<&'c Tutorial>> {
        let course = self.session.lesson.course.as_deref();
        match course.and_then(|id| courses.named(id)) {
            Some(entry) => whole(entry),
            None => Ok(None),
        }
    }

    /// The open course, for what is called only where one is.
    fn open_course<'c>(&self, courses: &'c Courses) -> Applied<&'c Tutorial> {
        let course = self.tutorial(courses)?;
        course.ok_or_else(|| unported("a lesson without its course"))
    }

    /// `loadedIn`: the module whose checkpoint was loaded last.
    fn loaded(&self) -> Applied<usize> {
        let Some(bookmark) = &self.bookmark else {
            return Ok(0);
        };
        if let Some(loaded) = bookmark.loaded() {
            return Ok(loaded);
        }
        let history = &self.session.history;
        let done = &history.log()[..history.cursor()];
        let course = bookmark.text("course").unwrap_or_default();
        match Tutorial::loaded_module(course, done) {
            None => Ok(0),
            Some(module) => module
                .as_u64()
                .and_then(|n| usize::try_from(n).ok())
                .ok_or_else(|| unported("a checkpoint of a module that is no number")),
        }
    }

    fn part(&self, course: &Tutorial) -> Applied<usize> {
        Ok(course.part_start(self.loaded()?))
    }

    /// Looks at the workspace as a check does: the diagram, where the learner is, and the key of
    /// the open view, worked out where it is asked for.
    fn looked<T>(&mut self, look: impl FnOnce(&Look) -> Applied<T>) -> Result<T, Fault> {
        let opened = self.session.opened()?;
        let session = &*self.session;
        let ws = session.history.shared(session.history.cursor());
        let nav = Nav {
            view: opened.view_id.clone(),
            panel: self.panel.clone(),
            preview: self.preview.clone(),
        };
        let key = || key_of(session, &opened, self.measure);
        Ok(look(&Look::new(&ws, &nav, &key))?)
    }

    /// Asks the course something of the learner's progress.
    fn progressed<T>(
        &mut self,
        course: &Tutorial,
        progress: &Bookmark,
        ask: impl FnOnce(&Now) -> Applied<T>,
    ) -> Result<T, Fault> {
        let part = self.part(course)?;
        self.looked(|look| {
            ask(&Now {
                look,
                progress,
                part,
            })
        })
    }

    /// `keep`: the bookmark changed and kept.
    fn keep(&mut self, change: Change) -> Result<(), Fault> {
        let Some(mut kept) = self.bookmark.clone() else {
            return Ok(());
        };
        kept.change(change);
        // A course finished once says so in the catalogue while every step of it is done; as
        // before while the course is not loaded yet.
        let courses = self.courses.clone();
        if kept.says("done")
            && let Some(course) = self.tutorial(&courses)?
        {
            let complete = self.progressed(course, &kept, |now| course.all_done(now))?;
            kept.kept.insert("complete".into(), json!(complete));
        }
        self.keep_bookmark(kept);
        Ok(())
    }

    /// `keepBookmark`.
    fn keep_bookmark(&mut self, kept: Bookmark) {
        self.told
            .insert("bookmark".into(), Value::Object(kept.kept.clone()));
        self.bookmark = Some(kept);
    }

    /// `store.dispatch`: a change of the lesson's own, as the learner's.
    fn dispatch(&mut self, event: &Value) -> Applied<()> {
        self.session
            .changing()?
            .record(event, self.at, None, None)?;
        Ok(())
    }

    /// `tab.commit`: a change as the agent's.
    fn commit(&mut self, event: &Value) -> Result<(), Fault> {
        self.session.commit(event, self.at)?;
        self.arrive()
    }

    /// The view on its way is there.
    fn arrive(&mut self) -> Result<(), Fault> {
        match self.shown.take() {
            Some(view) => self.go(&Way::view(view)),
            None => Ok(()),
        }
    }

    /// `lessonGo`: a view opened, a panel, a preview.
    fn go(&mut self, to: &Way) -> Result<(), Fault> {
        if let Some(view) = to.view.as_ref().filter(|view| !view.is_empty())
            && *view != self.session.opened()?.view_id
        {
            self.session.view.clone_from(view);
            self.told.insert("view".into(), json!(view));
        }
        match to.panel {
            Some("none") => self.panel = None,
            Some(panel @ ("hints" | "history" | "tags" | "decisions")) => {
                self.panel = Some(panel.to_string());
            }
            _ => {}
        }
        if let Some(panel) = to.panel {
            self.told.insert("panel".into(), json!(panel));
        }
        if let Some(preview) = to.preview {
            self.preview = (preview != "none").then(|| preview.to_string());
            self.told.insert("preview".into(), json!(preview));
        }
        Ok(())
    }

    /// `check`: runs the open step's checks. Once they all passed the step is finished and its
    /// checks stay passed, until an undo goes back before that moment; an action check that passed
    /// stays passed while the step is open.
    fn check(&mut self) -> Result<(), Fault> {
        self.checks = Vec::new();
        let courses = self.courses.clone();
        let Some(course) = self.tutorial(&courses)? else {
            return Ok(());
        };
        let step = course.step(self.session.lesson.place);
        let Some(step) = step.filter(|step| is_work(step)) else {
            return Ok(());
        };
        let bookmark = self.bookmark.as_ref();
        let mut finished = bookmark.is_some_and(|kept| kept.finished(&step.id));
        if finished
            && let Some(passed) = &self.session.lesson.passed_at
            && !passed.still_done(self.session.history.log(), self.session.history.cursor())
        {
            let kept = bookmark.map(|kept| kept.without("finished", &[&step.id]));
            self.keep(vec![("finished", kept)])?;
            self.session.lesson.passed_at = None;
            self.session.lesson.latched = HashSet::new();
            finished = false;
        }
        // What was done since the step began, for a step that asks after it.
        let history = &self.session.history;
        let mut actions = Vec::new();
        if step
            .checks()
            .any(|check| matches!(check.test, Test::Action(_)))
        {
            let mark = &self.session.lesson.mark;
            actions = mark.actions_since(history.log(), history.cursor());
        }
        let mut checks = self.looked(|look| run_checks(step, look, &actions))?;
        let latched = &mut self.session.lesson.latched;
        for check in &mut checks {
            if check.pass() && check.action {
                latched.insert(check.id.clone());
            }
            if finished || latched.contains(&check.id) {
                check.why = None;
            }
        }
        self.checks = checks;
        if !finished && self.all_passed() {
            let kept = self.bookmark.as_ref();
            let kept = kept.map(|kept| kept.and("finished", &step.id));
            self.keep(vec![("finished", kept)])?;
            self.session.lesson.passed_at = Some(self.mark());
        }
        Ok(())
    }

    fn all_passed(&self) -> bool {
        !self.checks.is_empty() && self.checks.iter().all(CheckStatus::pass)
    }

    /// `panelOf`: the panel a step works in: the one "Do it for me" opens for it.
    fn panel_of(&mut self, step: Option<&Step>) -> Applied<Option<&'static str>> {
        let Some(nav) = step.and_then(Step::work).and_then(|work| work.nav.as_ref()) else {
            return Ok(None);
        };
        match nav(self.session.history.now()) {
            Ok(way) => Ok(way.panel),
            Err(NotApplied::Odd(_)) => Ok(None),
            Err(why) => Err(why),
        }
    }

    /// `open`: opens a step: its checks run at once. A fix step's faults are put in place the
    /// first time, however it is reached, and shown.
    fn open(&mut self, to: Place) -> Result<(), Fault> {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let Some(next) = course.step(to) else {
            return Ok(());
        };
        if course.part_start(to.module) != self.part(course)? {
            #[cfg(feature = "full")]
            if self.learner.is_some() {
                return self.leave_for(to.module, None);
            }
            // `toPart`: another workspace, made or opened by the app. No tool comes here on a
            // bookmark the lesson kept.
            let why = "a step of a part of the course that is done in another workspace";
            return Err(Fault::Unported(why.into()));
        }
        if self.session.lesson.solved_preview.is_some()
            && self.preview == self.session.lesson.solved_preview
        {
            self.go(&Way {
                preview: Some("none"),
                ..Way::default()
            })?;
        }
        self.session.lesson.solved_preview = None;
        if let Some(panel) = self.panel.clone().filter(|_| self.session.lesson.visited) {
            let left = course.step(self.session.lesson.place);
            if self.panel_of(left)? == Some(panel.as_str())
                && self.panel_of(Some(next))? != Some(panel.as_str())
            {
                self.go(&Way::panel("none"))?;
            }
        }
        let mark = self.mark();
        let lesson = &mut self.session.lesson;
        lesson.visited = true;
        lesson.place = to;
        lesson.mark = mark;
        lesson.passed_at = None;
        lesson.latched = HashSet::new();
        #[cfg(feature = "full")]
        self.open.step_opened();
        let total: usize = course.modules.iter().map(|one| one.steps.len()).sum();
        let mut change: Change = vec![
            ("step", Some(json!(next.id))),
            ("end", None),
            (
                "at",
                Some(json!({
                    "module": to.module, "modules": course.modules.len(), "step": to.index,
                    "steps": course.modules[to.module].steps.len(), "total": total,
                })),
            ),
        ];
        let read = |kept: &&Bookmark| next.kind == StepKind::Read && !kept.finished(&next.id);
        if let Some(kept) = self.bookmark.as_ref().filter(read) {
            change.push(("finished", Some(kept.and("finished", &next.id))));
        }
        self.keep(change)?;
        let mut shown = None;
        let unseeded = |kept: &&Bookmark| next.kind == StepKind::Fix && !kept.seeded(&next.id);
        if let Some(kept) = self.bookmark.as_ref().filter(unseeded) {
            let seeded = kept.and("seeded", &next.id);
            let seed = next.seed_event(self.session.history.now())?;
            self.keep(vec![("seeded", Some(seeded))])?;
            if let Some(seed) = seed {
                self.dispatch(&seed)?;
                shown = self.faults_on(&seed)?;
                self.told.insert("fit".into(), json!(true));
            }
            self.session.lesson.mark = self.mark();
        }
        if shown.is_some() {
            self.shown = shown;
        }
        self.check()
    }

    /// `showFaults`: the view the faults a step put in place are on, when it is one, and there.
    fn faults_on(&mut self, seed: &Value) -> Applied<Option<String>> {
        let events = flat_events(seed);
        let views = events
            .iter()
            .filter_map(|event| event.get("view")?.as_str());
        let views: HashSet<&str> = views.collect();
        let mut views = views.into_iter();
        let (Some(view), None) = (views.next(), views.next()) else {
            return Ok(None);
        };
        let there = self
            .session
            .history
            .now()
            .views
            .iter()
            .any(|v| v.id == view);
        Ok(there.then(|| view.to_string()))
    }

    /// `resume`: where the course opens: at the first step not done.
    fn resume(&mut self) -> Result<(), Fault> {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let Some(kept) = self.bookmark.clone() else {
            return Ok(());
        };
        let loaded = self.loaded()?;
        let step = kept.text("step");
        let to = self.progressed(course, &kept, |now| course.resume_at(now, loaded, step))?;
        self.open(to)
    }

    /// `load`: the course of the bookmark, its lesson where it was left.
    fn load(&mut self) -> Result<(), Fault> {
        let courses = self.courses.clone();
        if self.session.lesson.course.is_some() {
            return Ok(());
        }
        let Some(kept) = self.bookmark.clone().filter(|kept| kept.says("open")) else {
            return Ok(());
        };
        let entry = kept.text("course").and_then(|id| courses.named(id));
        let Some(entry) = entry else {
            return Ok(());
        };
        let Some(course) = whole(entry)? else {
            return Ok(());
        };
        self.session.lesson.course = Some(entry.id.clone());
        if let Some(asked) = kept.jump() {
            let to = Place {
                module: asked.module,
                index: asked.index,
            };
            if course.step(to).is_none() {
                // The reference opens nothing and stands at the first step without having opened it.
                return Err(unported("a jump to a step the course does not have").into());
            }
            // A jump asked in another workspace: its module's start loaded here.
            self.keep(vec![("jump", None)])?;
            if asked.load
                && let Some(event) = course.checkpoint_event(asked.module)?
            {
                self.dispatch(&event)?;
            }
            self.open(to)?;
        } else {
            self.resume_kept()?;
        }
        self.review_asked()
    }

    /// `resumeKept`: where it was left, at the end of the course when it stood there.
    fn resume_kept(&mut self) -> Result<(), Fault> {
        let end = |kept: &Bookmark| kept.kept.get("end") == Some(&json!(true));
        let at_end = self.bookmark.as_ref().is_some_and(end);
        self.resume()?;
        if at_end {
            #[cfg(feature = "full")]
            {
                self.open.ended = true;
            }
            self.keep(vec![("end", Some(json!(true)))])?;
        }
        Ok(())
    }

    /// `reviewAsked`: the outline opens with the lesson, once.
    fn review_asked(&mut self) -> Result<(), Fault> {
        let asked = |kept: &Bookmark| kept.says("outline");
        if self.bookmark.as_ref().is_some_and(asked) {
            self.keep(vec![("outline", None), ("end", None)])?;
            #[cfg(feature = "full")]
            {
                self.open.ended = false;
                self.open.outline = true;
            }
        }
        Ok(())
    }

    /// `ready`: the course of this workspace, its lesson open and loaded; none in a workspace of
    /// no course.
    fn ready(&mut self) -> Result<bool, Fault> {
        let Some(kept) = &self.bookmark else {
            return Ok(false);
        };
        if kept.says("open") {
            // What the client's own lesson did since the last call, or as it opened: the view it
            // went to is there by now.
            if self.session.lesson.course.is_some() {
                self.catch_up()?;
            }
            self.load()?;
            self.arrive()?;
        } else {
            self.keep(vec![("open", Some(json!(true)))])?;
            if self.session.lesson.course.is_some() {
                self.resume()?;
            }
            self.load()?;
        }
        Ok(self.session.lesson.course.is_some())
    }

    /// The learner went to another step since the last call, in the client's own lesson, which
    /// kept it in the bookmark: it is opened here too.
    fn catch_up(&mut self) -> Result<(), Fault> {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let step = self.bookmark.as_ref().and_then(|kept| kept.text("step"));
        let Some(step) = step.map(str::to_string) else {
            return self.resume();
        };
        let open = course.step(self.session.lesson.place);
        if open.is_some_and(|open| open.id == step) {
            return Ok(());
        }
        match course.step_at(&step) {
            Some(to) => self.open(to),
            None => self.resume(),
        }
    }

    /// `lessonHere`.
    fn lesson_here(&mut self) -> Result<(), Fault> {
        if self.ready()? {
            Ok(())
        } else {
            refused(NO_COURSE)
        }
    }

    /// `start_tutorial`: `startHere`, in this workspace.
    fn start(&mut self, id: Option<&str>) -> Answered {
        let id = id.unwrap_or_default();
        let courses = self.courses.clone();
        let Some(entry) = courses.named(id) else {
            return refused(format!(
                "There is no tutorial {id}: list_tutorials names them."
            ));
        };
        let Some(course) = whole(entry)? else {
            return refused(format!(
                "\"{}\" is not ready yet: list_tutorials says which can be taken (available).",
                entry.name
            ));
        };
        if !self.session.history.now().model.objects.is_empty() {
            return refused(
                "start_tutorial works only in an empty workspace, and this one has boxes. A course started from the app opens a \
workspace of its own, which ends this pairing; so ask the user to start it with Courses in the workspace menu and to pair the \
agent again there, or to open an empty workspace and pair the agent there.",
            );
        }
        let Some(event) = course.checkpoint_event(0)? else {
            return refused(format!("\"{}\" has no start.", entry.name));
        };
        self.commit(&event)?;
        self.keep_bookmark(Bookmark::new(&entry.id, self.workspace));
        self.session.lesson.course = Some(entry.id.clone());
        self.resume()?;
        self.status()
    }

    /// `check_tutorial_step`.
    fn check_step(&mut self) -> Answered {
        self.lesson_here()?;
        let courses = self.courses.clone();
        let step = self.step(&courses)?;
        self.check()?;
        if self.checks.is_empty() {
            return refused(format!(
                "Step \"{}\" is a {} step: it has no checks. tutorial_status says what it asks.",
                step.title,
                step.kind.name()
            ));
        }
        Ok(json!({
            "step_id": step.id, "done": self.all_passed(), "checks": checks_said(&self.checks),
        }))
    }

    /// The open step.
    fn step<'c>(&self, courses: &'c Courses) -> Applied<&'c Step> {
        let course = self.open_course(courses)?;
        let step = course.step(self.session.lesson.place);
        step.ok_or_else(|| unported("a lesson without its step"))
    }

    /// `solve_tutorial_step`. The reference refuses a call while the lesson is at it already
    /// (`solving`): here one call ends before the next begins.
    fn solve_step(&mut self) -> Answered {
        self.lesson_here()?;
        let courses = self.courses.clone();
        let step = self.step(&courses)?;
        if step.kind == StepKind::Quiz {
            return refused(format!(
                "Step \"{}\" is a quiz: it is the user's to answer. Coach them, do not answer it.",
                step.title
            ));
        }
        if step.kind == StepKind::Read {
            return refused(format!(
                "Step \"{}\" is a read step: there is nothing to do on the diagram. The user goes on with Next.",
                step.title
            ));
        }
        let event = step.solve_event(self.session.history.now())?;
        if let Some(event) = &event {
            self.commit(event)?;
        }
        self.solved(step)?;
        Ok(json!({
            "step_id": step.id, "changed": event.is_some(), "done": self.all_passed(),
            "checks": checks_said(&self.checks),
        }))
    }

    /// The rest of `solve`, its change made: where the step leads, and its checks.
    fn solved(&mut self, step: &Step) -> Result<(), Fault> {
        if let Some(nav) = step.work().and_then(|work| work.nav.as_ref()) {
            let to = nav(self.session.history.now())?;
            self.go(&to)?;
            if let Some(preview) = to.preview.filter(|preview| *preview != "none") {
                self.session.lesson.solved_preview = Some(preview.to_string());
            }
        }
        self.check()
    }

    /// `load_tutorial_checkpoint`: `jump`, by an agent.
    fn load_checkpoint(&mut self, module: usize, overwrite: bool) -> Answered {
        self.lesson_here()?;
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let last = course.modules.len() - 1;
        if module > last {
            return refused(format!(
                "\"{}\" has no module {module}: its modules are 0 to {last}.",
                course.name
            ));
        }
        let part = self.part(course)?;
        // The diagram of a part of the learner's own is theirs: a jump replaces it only when they
        // said yes.
        let own = &course.modules[part];
        if own.is_fresh() && !self.session.history.now().model.objects.is_empty() && !overwrite {
            return refused(format!(
                "This workspace holds the user's own diagram, drawn for \"{}\": loading module {module} here \
replaces it (one undo brings it back). Ask the user first, and call again with overwrite: true only when they agree; or the user \
jumps from the outline of the lesson, which opens the course's own workspace for it where there is one.",
                own.title
            ));
        }
        let Some(event) = course.checkpoint_event(module)? else {
            return refused(format!(
                "Module {module} of \"{}\" has no checkpoint to load.",
                course.name
            ));
        };
        self.jump_here(module, |run| run.commit(&event))?;
        self.status()
    }

    /// `jump`, in this workspace: the module's start in place of the diagram, made by `change`, and its steps to be done
    /// again.
    fn jump_here(
        &mut self,
        module: usize,
        change: impl FnOnce(&mut Self) -> Result<(), Fault>,
    ) -> Result<(), Fault> {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let Some(kept) = self.bookmark.clone() else {
            return Err(Fault::Unported("a lesson without its bookmark".into()));
        };
        let mut parts = kept.parts(self.part(course)?);
        parts.insert(course.part_start(module).to_string(), json!(self.workspace));
        change(self)?;
        let mut again = kept.forgetting(course, module);
        again.push(("loaded", Some(json!(module))));
        again.push(("parts", Some(Value::Object(parts))));
        self.keep(again)?;
        self.open(Place { module, index: 0 })
    }

    /// `status`: where the lesson is, its step and its checks, run now.
    fn status(&mut self) -> Answered {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let place = self.session.lesson.place;
        let step = self.step(&courses)?;
        self.check()?;
        let Some(kept) = self.bookmark.clone() else {
            return Err(Fault::Unported("a lesson without its bookmark".into()));
        };
        // Which steps are done, each asked after once.
        let done = self.progressed(course, &kept, |now| course.steps_done(now))?;
        let module = &course.modules[place.module];
        let modules = course.modules.iter().zip(&done).enumerate();
        let modules: Vec<Value> = modules
            .map(|(at, (one, done))| {
                json!({
                    "index": at, "id": one.id, "title": one.title,
                    "done": done.iter().all(|done| *done),
                })
            })
            .collect();
        let mut said = json!({
            "tutorial_id": course.id,
            "name": course.name,
            "module": { "index": place.module, "id": module.id, "title": module.title },
            "modules": modules,
            "step": {
                "id": step.id, "title": step.title, "kind": step.kind.name(),
                "number": place.index + 1, "of": module.steps.len(), "text": step.text,
                "hints": step.hints, "done": done[place.module][place.index],
            },
        });
        if !self.checks.is_empty() {
            said["checks"] = checks_said(&self.checks);
        }
        if let Some(asked) = &step.quiz {
            let ws = self.session.history.now();
            let answer = kept.answer(&step.id)?;
            let graded = answer.map(|answer| grade(asked, step.pick(), &answer, ws));
            said["quiz"] = quiz::status(asked, graded.transpose()?.as_ref());
        }
        if place.index + 1 == module.steps.len()
            && let Some(remember) = &module.remember
        {
            said["remember"] = json!(remember);
        }
        let done = done.iter().flatten();
        said["steps"] = json!(done.clone().count());
        said["steps_done"] = json!(done.filter(|done| **done).count());
        Ok(said)
    }
}

/// The lesson as a panel shows it (`lesson_panel.rs`), its checks run as they are now.
#[cfg(feature = "full")]
pub(super) struct Standing {
    pub place: Place,
    pub bookmark: Bookmark,
    pub checks: Vec<CheckStatus>,
    /// How the answer kept for the open quiz is graded.
    pub result: Option<quiz::Graded>,
    /// Which steps are done, by their module; empty where nobody asked.
    pub done: Vec<Vec<bool>>,
    /// Where the part of the course this workspace is for begins.
    pub part: usize,
}

#[cfg(feature = "full")]
impl Standing {
    /// Of the course of this workspace, its lesson open; none in a workspace of no course, or where the lesson is
    /// closed. The session stays as it is: a lesson nobody opened yet, or a step the checks finish, is told by
    /// the tools.
    pub(super) fn of(
        session: &mut Session,
        courses: &Rc<Courses>,
        tutorials: &Tutorials,
        measure: &Measure,
        wants_done: bool,
    ) -> Result<Option<Standing>, Fault> {
        session.before = Some(Box::new(Before::of(session)));
        let stands = Standing::worked_out(session, courses, tutorials, measure, wants_done);
        if let Some(as_it_was) = session.before.take() {
            as_it_was.restore(session);
        }
        session.settle();
        stands
    }

    fn worked_out(
        session: &mut Session,
        courses: &Rc<Courses>,
        tutorials: &Tutorials,
        measure: &Measure,
        wants_done: bool,
    ) -> Result<Option<Standing>, Fault> {
        // Of a change that is taken back at once.
        let at = "1970-01-01T00:00:00.000Z";
        let mut run = Run::begin(session, at, measure, courses.clone(), tutorials)?;
        let open = run.bookmark.as_ref().is_some_and(|kept| kept.says("open"));
        if !open || !run.ready()? {
            return Ok(None);
        }
        run.check()?;
        let (Some(course), Some(kept)) = (run.tutorial(courses)?, run.bookmark.clone()) else {
            return Ok(None);
        };
        let done = if wants_done {
            run.progressed(course, &kept, |now| course.steps_done(now))?
        } else {
            Vec::new()
        };
        let step = run.step(courses)?;
        let result = match (&step.quiz, kept.answer(&step.id)?) {
            (Some(asked), Some(answer)) => {
                let ws = run.session.history.now();
                Some(grade(asked, step.pick(), &answer, ws)?)
            }
            _ => None,
        };
        Ok(Some(Standing {
            place: run.session.lesson.place,
            checks: std::mem::take(&mut run.checks),
            result,
            done,
            part: run.part(course)?,
            bookmark: kept,
        }))
    }
}

/// The key of the open view, as the editor lists it.
fn key_of(session: &Session, opened: &Opened, measure: &Measure) -> Applied<Vec<KeyEntry>> {
    let entries = super::read::key_now(session, opened, measure).map_err(|fault| match fault {
        Fault::Unported(why) | Fault::Refused(why) => unported(&why),
        Fault::Wants(_) => unported("a key that wants something of the client"),
    })?;
    let text = |entry: &Value, key: &str| entry[key].as_str().unwrap_or_default().to_string();
    Ok(entries
        .iter()
        .map(|entry| KeyEntry {
            id: text(entry, "id"),
            words: text(entry, "label"),
        })
        .collect())
}
