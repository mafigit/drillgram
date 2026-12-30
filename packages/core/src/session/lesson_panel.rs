//! The panel of a lesson for a native editor (#105), as apps/web `session/lessonShown.ts` and
//! `session/quizShown.ts` have it: where the learner is, the outline, the step with its text, its checks and the help
//! for it, its quiz, the end of the course, and which button stands out. What is open in the panel (`open`) and what the
//! learner is at in a quiz (`quiz`) the client keeps and hands in; how the panel is laid out is its own.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::client::want_courses;
use super::lesson::pressed::Open;
use super::lesson::{Bookmark, Standing, Tutorials, whole};
use super::shape_menus::said;
use super::{Fault, Session};
use crate::boxes::object;
use crate::js;
use crate::model::Workspace;
use crate::text::Measure;
use crate::tutorial::cards;
use crate::tutorial::course::{Courses, Entry, Place, Step, StepKind, Tutorial, courses, keep};
use crate::tutorial::quiz::{Graded, Quiz, out_of_order};
use crate::tutorial::touch::for_touch;

/// `QuizDraft`: what the learner is at in a quiz.
#[derive(Clone, Default, Deserialize, Serialize)]
pub(super) struct Draft {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    chosen: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    groups: Option<Map<String, Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    order: Option<Vec<String>>,
    /// The answer that was checked.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checked: Option<Value>,
    /// The card held.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    held: Option<String>,
}

pub(super) fn read<T: for<'de> Deserialize<'de>>(
    asked: &Value,
    what: &str,
) -> Result<Option<T>, Fault> {
    let Some(given) = asked.get(what).filter(|given| !given.is_null()) else {
        return Ok(None);
    };
    T::deserialize(given)
        .map(Some)
        .map_err(|why| Fault::Unported(format!("the {what} of a lesson: {why}")))
}

/// The course file, given with the question or before it.
pub(super) fn courses_of(asked: &Value) -> Result<std::rc::Rc<Courses>, Fault> {
    if let Some(file) = asked.get("courses") {
        keep(file.clone()).map_err(Fault::Refused)?;
    }
    courses().ok_or_else(|| Fault::Wants(vec![want_courses()]))
}

/// The client's workspaces, and its bookmarks.
pub(super) fn workspaces_of(asked: &Value) -> Result<cards::Asked, Fault> {
    cards::Asked::deserialize(json!({
        "bookmarks": asked["tutorials"]["bookmarks"],
        "workspaces": asked.get("workspaces").unwrap_or(&json!([])),
    }))
    .map_err(|why| Fault::Unported(format!("the workspaces of a lesson: {why}")))
}

/// `placeOfPart` of apps/web `session/lessonParts.ts`.
pub(super) struct PartPlace<'a> {
    /// The module the part begins with, and whether it is done in a workspace of its own.
    pub start: usize,
    pub fresh: bool,
    /// What a new workspace of it is called.
    pub name: &'a str,
    /// The workspace it had, by its id.
    id: Option<&'a str>,
    /// The one there is.
    pub there: Option<&'a cards::There>,
}

/// The workspace of the part that a module is in: the one it had, else the learner's own of its name.
pub(super) fn place_of_part<'a>(
    course: &'a Tutorial,
    entry: &'a Entry,
    bookmark: &'a Bookmark,
    part: usize,
    workspaces: &'a cards::Asked,
    to: usize,
) -> PartPlace<'a> {
    let start = course.part_start(to);
    // `partsOf`: the open part's workspace is the bookmark's.
    let id = if start == part {
        bookmark.said("workspace").as_str()
    } else {
        bookmark.said("parts")[start.to_string()].as_str()
    };
    let module = &course.modules[start];
    let name = module.fresh_name().unwrap_or(&entry.name);
    let there = id.and_then(|id| workspaces.workspaces.iter().find(|one| one.id == id));
    PartPlace {
        start,
        fresh: module.is_fresh(),
        name,
        id,
        there: there.or_else(|| workspaces.named(name)),
    }
}

/// `JumpPlace`: what a jump to a module does.
enum Jump<'a> {
    Here {
        own: bool,
    },
    There {
        name: &'a str,
        own: bool,
        here: &'a str,
    },
    New {
        name: &'a str,
    },
}

/// All a lesson is shown from.
struct Panel<'a> {
    entry: &'a Entry,
    course: &'a Tutorial,
    step: &'a Step,
    now: &'a Standing,
    open: &'a Open,
    ws: &'a Workspace,
    workspace: &'a str,
    workspaces: &'a cards::Asked,
    /// `courseAfter`, and what its button says.
    next: Option<(&'a str, Value)>,
    draft: Option<Draft>,
    touch: bool,
}

/// `LESSON_WORDS` of apps/web `session/lessonShown.ts`: what the panel says at every step.
fn words() -> Value {
    json!({
        "lesson": "Lesson",
        "close": { "says": "Close the lesson", "about": "Close the lesson: your place is kept, and Resume lesson in the top bar opens it again" },
        "unfold": "Open the lesson",
        "fold": { "says": "Fold the lesson", "about": "Fold the lesson: the map gets its width back" },
        "outline": "The modules of the course",
        "done": "Done",
        "progress": "Course progress",
        "checks": "Checks",
        "clues": "Clues for this step",
        "open": "Steps still open",
        "cards": "Cards to sort",
        "order": "Order",
        "feedback": "Feedback",
        "more": "Show the whole step",
        "less": "Show less",
    })
}

/// `lessonClosed` of apps/web `tutorials/bookmark.ts`: the way back to a lesson that is closed (J168).
fn closed() -> Value {
    json!({ "closed": {
        "key": "reopen", "says": "Resume lesson",
        "about": "Resume lesson: the course of this workspace, where you left it",
    } })
}

/// `{do: "lesson", tutorials, workspaces, open?, quiz?, touch?, courses?}` → `LessonShown`, `{closed}` where the lesson of
/// this workspace is closed, or null where it has none.
pub(super) fn shown(
    session: &mut Session,
    asked: &Value,
    measure: &Measure,
) -> Result<Value, Fault> {
    let courses = courses_of(asked)?;
    let Some(tutorials) = read::<Tutorials>(asked, "tutorials")? else {
        return Ok(Value::Null);
    };
    let kept = tutorials.bookmark(session)?;
    if kept.is_some_and(|kept| !kept.says("open")) {
        return Ok(closed());
    }
    let open: Open = read(asked, "open")?.unwrap_or_default();
    let whole_course = open.outline || open.ended;
    let standing = Standing::of(session, &courses, &tutorials, measure, whole_course)?;
    let Some(now) = standing else {
        return Ok(Value::Null);
    };
    let entry = (now.bookmark.said("course").as_str()).and_then(|id| courses.named(id));
    let Some(entry) = entry else {
        return Ok(Value::Null);
    };
    let Some(course) = whole(entry)? else {
        return Ok(Value::Null);
    };
    let workspaces = workspaces_of(asked)?;
    let Some(step) = course.step(now.place) else {
        return Ok(Value::Null);
    };
    let next = if open.ended {
        cards::after(&courses, &entry.id, &workspaces)?
    } else {
        None
    };
    let panel = Panel {
        entry,
        course,
        step,
        now: &now,
        open: &open,
        ws: session.history.now(),
        workspace: &tutorials.workspace,
        workspaces: &workspaces,
        next,
        draft: read(asked, "quiz")?,
        touch: asked["touch"] == true,
    };
    panel.shown()
}

fn button(key: &str, says: &str, look: &str) -> Value {
    json!({ "key": key, "says": says, "look": look })
}

impl<'a> Panel<'a> {
    fn passed(&self) -> usize {
        self.now.checks.iter().filter(|one| one.pass()).count()
    }

    fn all_passed(&self) -> bool {
        !self.now.checks.is_empty() && self.passed() == self.now.checks.len()
    }

    /// Next is the button to press: every check passes, the quiz is answered right, or there is nothing to do.
    fn ready(&self) -> bool {
        match self.step.kind {
            StepKind::Quiz => self.now.result.as_ref().is_some_and(|graded| graded.right),
            StepKind::Read => true,
            _ => self.all_passed(),
        }
    }

    fn last_of_module(&self) -> bool {
        let Place { module, index } = self.now.place;
        index + 1 == self.course.modules[module].steps.len()
    }

    /// The steps done of all, 0 to 100, from the bookmark alone.
    fn progress(&self) -> u64 {
        let finished = self.now.bookmark.said("finished").as_array();
        let finished: Vec<&str> = finished
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect();
        let steps = || self.course.modules.iter().flat_map(|one| &one.steps);
        let done = steps().filter(|step| finished.contains(&step.id.as_str()));
        #[expect(
            clippy::cast_precision_loss,
            clippy::cast_possible_truncation,
            clippy::cast_sign_loss,
            reason = "some hundred steps, 0 to 100"
        )]
        let share = js::round(done.count() as f64 / steps().count() as f64 * 100.0) as u64;
        share
    }

    fn shown(&self) -> Result<Value, Fault> {
        let Place { module, index } = self.now.place;
        let modules = &self.course.modules;
        let step = format!("Step {} of {}", index + 1, modules[module].steps.len());
        let brief = if self.now.checks.is_empty() {
            step.clone()
        } else {
            let (passed, all) = (self.passed(), self.now.checks.len());
            format!("{step} · {passed} of {all} checks")
        };
        let (mut end, mut shown, mut foot) = (None, None, None);
        if self.open.ended {
            end = Some(self.end());
        } else {
            shown = Some(self.step_shown()?);
            foot = Some(self.foot());
        }
        Ok(Value::Object(said([
            (
                "where",
                Some(json!({
                    "module": format!("Module {} of {}", module + 1, modules.len()),
                    "title": modules[module].title, "step": step,
                })),
            ),
            ("brief", Some(json!(brief))),
            ("passed", Some(json!(self.all_passed()))),
            (
                "folded",
                self.now.bookmark.says("folded").then(|| json!(true)),
            ),
            ("progress", Some(json!(self.progress()))),
            (
                "hintsQuiet",
                self.course
                    .before_hints(self.now.place)
                    .then(|| json!(true)),
            ),
            ("outline", self.open.outline.then(|| self.outline())),
            ("end", end),
            ("step", shown),
            ("foot", foot),
            ("words", Some(words())),
        ])))
    }

    /// `jumpPlace` of apps/web `session/lessonParts.ts`.
    fn jump_place(&self, to: usize) -> Jump<'a> {
        let (course, part) = (self.course, self.now.part);
        let bookmark = &self.now.bookmark;
        let place = place_of_part(course, self.entry, bookmark, part, self.workspaces, to);
        if place.start == part || place.id == Some(self.workspace) {
            let own = course.modules[part].is_fresh() && !self.ws.model.objects.is_empty();
            return Jump::Here { own };
        }
        let mut all = self.workspaces.workspaces.iter();
        match place.there {
            Some(other) => Jump::There {
                name: &other.name,
                own: place.fresh,
                here: (all.find(|one| one.id == self.workspace))
                    .map_or("This workspace", |one| &one.name),
            },
            None => Jump::New { name: place.name },
        }
    }

    /// `outlineShown`: the course's parts, each with its modules; one part of all when it has none (J159).
    fn outline(&self) -> Value {
        let here = self.now.place.module;
        let modules = &self.course.modules;
        let done = |at: usize| self.now.done[at].iter().all(|done| *done);
        let line = |at: usize| {
            let title = &modules[at].title;
            Value::Object(said([
                ("at", Some(json!(at))),
                ("number", Some(json!((at + 1).to_string()))),
                ("title", Some(json!(title))),
                ("about", Some(json!(format!("Jump to {title}")))),
                ("done", Some(json!(done(at)))),
                ("here", (at == here).then(|| json!("You are here"))),
            ]))
        };
        let named: Vec<(&str, usize)> = match &self.entry.parts {
            Some(parts) => parts.iter().map(|p| (p.title.as_str(), p.from)).collect(),
            None => vec![("", 0)],
        };
        let parts = named.iter().enumerate().map(|(at, (title, from))| {
            let until = named.get(at + 1).map_or(modules.len(), |next| next.1);
            let within = *from..until.min(modules.len());
            // A part whose modules are all done is folded, unless the learner is in it.
            let folded = self.open.unfolded.get(*title).and_then(Value::as_bool);
            let open = folded.unwrap_or_else(|| within.clone().any(|at| at == here || !done(at)));
            let about = if title.is_empty() { "Modules".to_string() } else { format!("Modules: {title}") };
            json!({ "title": title, "about": about, "open": open, "modules": within.map(line).collect::<Vec<_>>() })
        });
        let to = self.open.jump.filter(|to| *to < modules.len());
        let asks = to.map(|to| {
            json!({
                "about": "Jump to a module",
                "says": jump_words(&modules[to].title, &self.jump_place(to)),
                "buttons": [button("cancel", "Cancel", "plain"), button("jump", "Jump", "strong")],
            })
        });
        Value::Object(said([
            ("parts", Some(json!(parts.collect::<Vec<_>>()))),
            ("asks", asks),
        ]))
    }

    /// `endShown`: done only when every step is, else it says so and leads to the first that are open (J159).
    fn end(&self) -> Value {
        const OFFERED: usize = 3;
        let modules = self.course.modules.iter().zip(&self.now.done).enumerate();
        let steps = modules.flat_map(|(module, (one, done))| {
            let steps = one.steps.iter().zip(done).enumerate();
            steps.map(move |(index, (step, done))| (Place { module, index }, step, *done))
        });
        let steps: Vec<(Place, &Step, bool)> = steps.collect();
        let open: Vec<_> = steps.iter().filter(|(_, _, done)| !done).collect();
        let left = !open.is_empty();
        let name = &self.course.name;
        let went = if left {
            "You went through"
        } else {
            "You finished"
        };
        let offered = open.iter().take(OFFERED).map(|(place, step, _)| {
            json!({
                "title": step.title, "about": format!("Open {}", step.title),
                "place": { "module": place.module, "index": place.index },
            })
        });
        let still = match open.len() {
            1 => "1 step is still open:".to_string(),
            some => format!("{some} steps are still open:"),
        };
        let more = (open.len() > OFFERED)
            .then(|| format!("{} more in the outline.", open.len() - OFFERED));
        let mut buttons = Vec::new();
        if let Some((course, says)) = &self.next {
            buttons
                .push(json!({ "key": "course", "says": says, "look": "strong", "course": course }));
        }
        let review = if self.next.is_some() {
            "plain"
        } else {
            "strong"
        };
        buttons.push(button("review", "Review the course", review));
        buttons.push(button("home", "Home", "plain"));
        let title = if left {
            "You reached the end"
        } else {
            "Course done"
        };
        Value::Object(said([
            ("done", Some(json!(!left))),
            ("title", Some(json!(title))),
            ("says", Some(json!(format!("{went} \"{name}\".")))),
            (
                "steps",
                Some(json!(format!(
                    "{} of {} steps done.",
                    steps.len() - open.len(),
                    steps.len()
                ))),
            ),
            (
                "open",
                left.then(|| {
                    Value::Object(said([
                        ("says", Some(json!(still))),
                        ("steps", Some(json!(offered.collect::<Vec<_>>()))),
                        ("more", more.map(Value::String)),
                    ]))
                }),
            ),
            (
                "then",
                (!left).then(|| {
                    json!("Every module is behind you. The outline still opens any of them, to look at it again.")
                }),
            ),
            ("buttons", Some(json!(buttons))),
        ]))
    }

    /// The help for the step, dimmed once every check is done (J166).
    fn help(&self) -> Value {
        let (step, open, off) = (self.step, self.open, self.all_passed());
        let mut buttons = Vec::new();
        if step.hints.len() > open.hints {
            let says = if open.hints == 0 {
                "Clue"
            } else {
                "Another clue"
            };
            buttons.push(json!({ "key": "clue", "says": says, "off": off }));
        }
        if let Some(anchor) = step.show_me.first() {
            buttons.push(json!({ "key": "show", "says": "Show me", "off": off, "on": open.lit, "lights": anchor }));
        }
        if step.work().is_some() {
            let mut solve =
                json!({ "key": "solve", "says": "Do it for me", "off": off || open.solving });
            if open.solving {
                solve["busy"] = json!(true);
            }
            buttons.push(solve);
        }
        let about =
            (off && !buttons.is_empty()).then(|| json!("Every check is done: no help needed"));
        Value::Object(said([("about", about), ("buttons", Some(json!(buttons)))]))
    }

    fn step_shown(&self) -> Result<Value, Fault> {
        let step = self.step;
        let fingers = |text: &str| {
            if self.touch {
                for_touch(text)
            } else {
                text.to_string()
            }
        };
        let text = match &step.touch {
            Some(touch) if self.touch => touch.clone(),
            _ => fingers(&step.text),
        };
        // An open check's reason, unless an open check above gave the same one (J159).
        let mut whys: Vec<&str> = Vec::new();
        let mut checks = Vec::new();
        for one in &self.now.checks {
            let why = one.why.as_deref().filter(|why| !why.is_empty());
            let why = why.filter(|why| !whys.contains(why));
            whys.extend(why);
            checks.push(Value::Object(said([
                ("id", Some(json!(one.id))),
                ("pass", Some(json!(one.pass()))),
                (
                    "sign",
                    Some(json!(if one.pass() { "Done:" } else { "Not done:" })),
                ),
                ("says", Some(json!(one.says))),
                ("why", why.map(|why| json!(why))),
            ])));
        }
        let quiz = match &step.quiz {
            None => None,
            Some(quiz) => {
                let kept = kept_answer(&self.now.bookmark, &step.id);
                let draft = self.draft.clone().unwrap_or_else(|| begun(quiz, kept));
                Some(self.quiz_shown(quiz, &draft)?)
            }
        };
        let clues: Vec<String> = (step.hints.iter().take(self.open.hints))
            .map(|hint| fingers(hint))
            .collect();
        // Once the module's last step is behind the learner: before, it gave a quiz's answer away (J159).
        let module = &self.course.modules[self.now.place.module];
        let remember = module.remember.as_deref().filter(|text| !text.is_empty());
        let remember = remember.filter(|_| self.last_of_module() && self.ready());
        Ok(Value::Object(said([
            ("id", Some(json!(step.id))),
            ("kind", Some(json!(step.kind.name()))),
            ("title", Some(json!(step.title))),
            (
                "pairAgain",
                self.now.bookmark.says("pairAgain").then(|| {
                    json!({
                        "says": "The course has a workspace of its own, so your agent was left behind: pair it again here with \"Connect agent\".",
                        "button": "Got it",
                    })
                }),
            ),
            ("text", Some(json!(text))),
            ("short", Some(json!(step.work().is_some()))),
            ("checks", Some(json!(checks))),
            ("quiz", quiz),
            ("clues", Some(json!(clues))),
            ("help", Some(self.help())),
            (
                "remember",
                remember.map(|text| json!({ "title": "What to remember", "text": text })),
            ),
        ])))
    }

    /// A question, else Back and Next or Finish.
    fn foot(&self) -> Value {
        let stay = button("stay", "Stay", "strong");
        if self.open.gate {
            let says = if self.step.kind == StepKind::Quiz {
                "The question is not answered right yet: continue anyway?".to_string()
            } else {
                let (passed, all) = (self.passed(), self.now.checks.len());
                format!("{passed} of {all} done: continue anyway?")
            };
            let anyway = button("anyway", "Continue anyway", "plain");
            return json!({ "asks": { "about": "Continue anyway?", "says": says, "buttons": [anyway, stay] } });
        }
        let Place { module, index } = self.now.place;
        let modules = &self.course.modules;
        if self.open.back
            && let Some(before) = module.checked_sub(1)
        {
            let says = back_words(&modules[before].title, &self.jump_place(before));
            let mut back = button("goBack", "Go back", "plain");
            if self.open.going {
                back["off"] = json!(true);
                back["busy"] = json!(true);
            }
            return json!({ "asks": { "about": "Back to the module before", "says": says, "buttons": [back, stay] } });
        }
        let mut back = button("back", "Back", "plain");
        if module == 0 && index == 0 {
            back["off"] = json!(true);
        }
        let look = if self.ready() { "strong" } else { "outline" };
        let on = if self.last_of_module() && module + 1 == modules.len() {
            button("finish", "Finish", look)
        } else {
            button("next", "Next", look)
        };
        json!({ "buttons": [back, on] })
    }

    /// `quizShown`.
    fn quiz_shown(&self, quiz: &Quiz, draft: &Draft) -> Result<Value, Fault> {
        let answer = answer(quiz, draft);
        let check = json!({ "says": "Check answer", "off": answer.is_none() });
        // What is said stands for the answer that was checked, as the client wrote it.
        let checked = draft.checked.as_ref().map(Value::to_string);
        let stands = matches!(quiz, Quiz::Pick { .. })
            || (checked.is_some() && checked == answer.as_ref().map(Value::to_string));
        let graded = self.now.result.as_ref();
        let feedback = |label: &dyn Fn(&str) -> String| {
            let graded = graded.filter(|_| stands)?;
            Some(feedback(quiz, graded, label))
        };
        let shown = match quiz {
            Quiz::Choose { question, options } => {
                let several = several(quiz);
                let chosen = draft.chosen.as_deref().unwrap_or_default();
                let all = options.iter().map(
                    |one| json!({ "id": one.id, "text": one.text, "chosen": chosen.contains(&one.id) }),
                );
                let how = if several {
                    "Choose every answer that fits."
                } else {
                    "Choose one."
                };
                said([
                    ("type", Some(json!("choose"))),
                    ("question", Some(json!(question))),
                    ("how", Some(json!(how))),
                    (
                        "options",
                        Some(json!({ "several": several, "all": all.collect::<Vec<_>>() })),
                    ),
                    ("check", Some(check)),
                    (
                        "feedback",
                        feedback(&|id| {
                            let one = options.iter().find(|one| one.id == id);
                            one.map_or(id, |one| &one.text).to_string()
                        }),
                    ),
                ])
            }
            Quiz::Sort {
                question,
                groups,
                cards,
            } => {
                let of = |id: &str| draft.groups.as_ref()?.get(id)?.as_str();
                let held = draft.held.as_deref();
                let within = |group: Option<&str>| {
                    let cards = cards.iter().filter(|card| of(&card.id) == group);
                    let card = cards.map(|card| {
                        json!({ "id": card.id, "text": card.text, "held": held == Some(card.id.as_str()) })
                    });
                    card.collect::<Vec<_>>()
                };
                let text = |id: &str| {
                    let card = cards.iter().find(|card| card.id == id);
                    card.map_or("", |card| card.text.as_str())
                };
                let shown = groups.iter().map(|group| {
                    let put = held.filter(|held| of(held) != Some(group.id.as_str()));
                    let put = put.map(|held| {
                        json!({ "says": "Put here", "about": format!("Put {} in {}", text(held), group.name) })
                    });
                    Value::Object(said([
                        ("id", Some(json!(group.id))),
                        ("name", Some(json!(group.name))),
                        ("cards", Some(json!(within(Some(&group.id))))),
                        ("put", put),
                    ]))
                });
                let how = if self.touch {
                    "Drag each card onto its group, or tap a card and then its group."
                } else {
                    "Drag each card onto its group, or click a card and then its group."
                };
                said([
                    ("type", Some(json!("sort"))),
                    ("question", Some(json!(question))),
                    ("how", Some(json!(how))),
                    ("cards", Some(json!(within(None)))),
                    (
                        "asks",
                        held.map(|held| {
                            json!(format!(
                                "Now choose the group that \"{}\" belongs in.",
                                text(held)
                            ))
                        }),
                    ),
                    ("groups", Some(json!(shown.collect::<Vec<_>>()))),
                    ("check", Some(check)),
                    (
                        "feedback",
                        feedback(&|id| {
                            let group = groups.iter().find(|one| of(id) == Some(one.id.as_str()));
                            match group {
                                Some(group) => format!("{} in {}", text(id), group.name),
                                None => text(id).to_string(),
                            }
                        }),
                    ),
                ])
            }
            Quiz::Order { question, items } => {
                let order = draft.order.as_deref().unwrap_or_default();
                let text = |id: &str| {
                    let one = items.iter().find(|one| one.id == id);
                    one.map_or(id, |one| &one.text).to_string()
                };
                let shown = order.iter().enumerate().map(|(at, id)| {
                    let text = text(id);
                    json!({
                        "id": id, "text": text,
                        "up": { "about": format!("Move {text} up"), "off": at == 0 },
                        "down": { "about": format!("Move {text} down"), "off": at + 1 == order.len() },
                    })
                });
                said([
                    ("type", Some(json!("order"))),
                    ("question", Some(json!(question))),
                    ("items", Some(json!(shown.collect::<Vec<_>>()))),
                    ("check", Some(check)),
                    ("feedback", feedback(&text)),
                ])
            }
            Quiz::Pick { question } => {
                let on = self.open.picking;
                // Of several boxes: how many right ones are found, of how many (#57).
                let right = graded.map_or(0, right_of);
                let of = right + graded.and_then(|graded| graded.missed).unwrap_or(0);
                let pick = said([
                    ("says", Some(json!("Pick on the canvas"))),
                    ("on", Some(json!(on))),
                    (
                        "status",
                        on.then(|| json!("Pick a box on the canvas. Escape stops picking.")),
                    ),
                    (
                        "found",
                        (of > 1).then(|| json!(format!("{right} of {of} found"))),
                    ),
                ]);
                said([
                    ("type", Some(json!("pick"))),
                    ("question", Some(json!(question))),
                    ("pick", Some(Value::Object(pick))),
                    (
                        "feedback",
                        feedback(&|id| {
                            object(self.ws, id).map_or_else(|| id.to_string(), |o| o.name.clone())
                        }),
                    ),
                ])
            }
        };
        Ok(Value::Object(shown))
    }
}

/// What a jump does, in words, before it is made: where, and what stays (#57).
fn jump_words(title: &str, to: &Jump) -> String {
    let to_module = format!("Jumping to \"{title}\"");
    match to {
        Jump::New { name } => format!(
            "{to_module} opens a new, empty workspace for it, \"{name}\". This workspace keeps its diagram."
        ),
        Jump::There {
            name, own: true, ..
        } => format!(
            "{to_module} opens your workspace \"{name}\" again, with your diagram as you left it."
        ),
        Jump::There { name, here, .. } => format!(
            "{to_module} opens the course's workspace \"{name}\" and puts the start of that module there. \"{here}\" keeps your diagram."
        ),
        Jump::Here { own: true } => format!(
            "{to_module} replaces your own diagram here with the start of that module. One undo brings it back."
        ),
        Jump::Here { own: false } => format!(
            "{to_module} replaces the diagram with the start of that module. One undo brings it back."
        ),
    }
}

/// What Back from the first step of a part does, in words (#62).
fn back_words(title: &str, to: &Jump) -> String {
    match to {
        Jump::There {
            name, own: true, ..
        } => {
            format!("Back opens your workspace \"{name}\" again, with your diagram as you left it.")
        }
        Jump::There { name, here, .. } => format!(
            "Back opens the course's workspace \"{name}\" as you left it, at the end of \"{title}\". \"{here}\" keeps your diagram."
        ),
        Jump::New { name } => format!(
            "Back opens a new workspace \"{name}\" with the start of \"{title}\". This workspace keeps its diagram."
        ),
        Jump::Here { .. } => String::new(),
    }
}

fn right_of(graded: &Graded) -> usize {
    graded.said.iter().filter(|part| part.right).count()
}

/// What is said of each part of an answer, by what it is called, and a line after them.
fn feedback(quiz: &Quiz, graded: &Graded, label: &dyn Fn(&str) -> String) -> Value {
    let parts = graded.said.iter().map(|part| {
        let sign = if part.right { "Right" } else { "Not right" };
        json!({
            "id": part.id, "right": part.right, "says": format!("{sign}: {}.", label(&part.id)),
            "why": part.why,
        })
    });
    let missed = graded.missed.filter(|missed| *missed > 0);
    let last = match (quiz, missed) {
        _ if graded.right => (graded.said.len() > 1).then(|| "All of it is right.".to_string()),
        // One answer to choose: another one; of several, how many right ones are missing (#62).
        (Quiz::Choose { .. }, Some(missed)) => Some(if !several(quiz) {
            "Choose another answer.".to_string()
        } else if missed == 1 {
            "1 right answer is not chosen yet.".to_string()
        } else {
            format!("{missed} right answers are not chosen yet.")
        }),
        _ => None,
    };
    Value::Object(said([
        ("parts", Some(json!(parts.collect::<Vec<_>>()))),
        ("last", last.map(Value::String)),
    ]))
}

/// Whether several options are right: they are chosen with check boxes.
fn several(quiz: &Quiz) -> bool {
    matches!(quiz, Quiz::Choose { options, .. } if options.iter().filter(|one| one.right).count() > 1)
}

/// The answer the bookmark has of a quiz.
pub(super) fn kept_answer<'b>(bookmark: &'b Bookmark, step: &str) -> Option<&'b Value> {
    bookmark.said("answers").get(step)
}

/// `quizDraft`: what a quiz begins with: the answer kept, else nothing chosen, and items out of their order.
pub(super) fn begun(quiz: &Quiz, kept: Option<&Value>) -> Draft {
    let of = |kind: &str| kept.filter(|kept| kept["type"] == kind);
    let list = |kept: &Value, key: &str| {
        let list = kept[key].as_array().into_iter().flatten();
        let list = list.filter_map(Value::as_str).map(str::to_string);
        list.collect::<Vec<_>>()
    };
    let mut draft = Draft {
        checked: kept.cloned(),
        ..Draft::default()
    };
    match quiz {
        Quiz::Choose { .. } => {
            draft.chosen = Some(of("choose").map_or_else(Vec::new, |kept| list(kept, "chosen")));
        }
        Quiz::Sort { .. } => {
            let groups = of("sort").and_then(|kept| kept["groups"].as_object());
            draft.groups = Some(groups.cloned().unwrap_or_default());
        }
        Quiz::Order { items, .. } => {
            let mixed = || {
                out_of_order(items)
                    .iter()
                    .map(|one| one.id.clone())
                    .collect()
            };
            draft.order = Some(of("order").map_or_else(mixed, |kept| list(kept, "order")));
        }
        Quiz::Pick { .. } => {}
    }
    draft
}

/// `quizAnswer`: the answer as it stands; none while it is not whole, and none of a pick.
pub(super) fn answer(quiz: &Quiz, draft: &Draft) -> Option<Value> {
    match quiz {
        Quiz::Choose { .. } => {
            let chosen = draft.chosen.as_ref().filter(|chosen| !chosen.is_empty())?;
            Some(json!({ "type": "choose", "chosen": chosen }))
        }
        Quiz::Sort { cards, .. } => {
            let none = Map::new();
            let groups = draft.groups.as_ref().unwrap_or(&none);
            let whole = cards.iter().all(|card| groups.contains_key(&card.id));
            whole.then(|| json!({ "type": "sort", "groups": groups }))
        }
        Quiz::Order { .. } => {
            Some(json!({ "type": "order", "order": draft.order.as_deref().unwrap_or_default() }))
        }
        Quiz::Pick { .. } => None,
    }
}

/// `QuizPress`: a press in a quiz that is no answer yet.
#[derive(Deserialize)]
#[serde(untagged)]
enum Press {
    Choose { choose: String },
    Hold { hold: String },
    Put { put: String, card: Option<String> },
    Move { r#move: String, by: i64 },
}

/// `{do: "quizPressed", course, step, quiz?, answer?, press, courses?}` → `{quiz}`, the draft after the press; `answer`:
/// the one kept, where no draft is there yet.
pub(super) fn quiz_pressed(asked: &Value) -> Result<Value, Fault> {
    let courses = courses_of(asked)?;
    let text = |key: &str| asked[key].as_str().unwrap_or_default();
    let entry = courses.named(text("course"));
    let course = entry.map(whole).transpose()?.flatten();
    let step = course.and_then(|course| course.step(course.step_at(text("step"))?));
    let Some(quiz) = step.and_then(|step| step.quiz.as_ref()) else {
        return Err(Fault::Refused(format!(
            "There is no quiz {}.",
            text("step")
        )));
    };
    let Some(press) = read::<Press>(asked, "press")? else {
        return Err(Fault::Refused("Nothing was pressed.".into()));
    };
    let kept = asked.get("answer").filter(|answer| !answer.is_null());
    let draft = read(asked, "quiz")?.unwrap_or_else(|| begun(quiz, kept));
    Ok(json!({ "quiz": pressed(quiz, draft, press) }))
}

/// `quizPressed`: the draft after a press.
fn pressed(quiz: &Quiz, mut draft: Draft, press: Press) -> Draft {
    match press {
        Press::Choose { choose } => {
            let chosen = draft.chosen.get_or_insert_default();
            if !several(quiz) {
                *chosen = vec![choose];
            } else if chosen.contains(&choose) {
                chosen.retain(|id| *id != choose);
            } else {
                chosen.push(choose);
            }
        }
        Press::Hold { hold } => {
            draft.held = (draft.held.as_ref() != Some(&hold)).then_some(hold);
        }
        Press::Put { put, card } => {
            if let Some(card) = card.or_else(|| draft.held.clone()) {
                draft.held = None;
                let groups = draft.groups.get_or_insert_default();
                groups.insert(card, json!(put));
            }
        }
        Press::Move { r#move: id, by } => {
            let order = draft.order.get_or_insert_default();
            let at = order.iter().position(|one| *one == id);
            let to = at.and_then(|at| at.checked_add_signed(isize::try_from(by).ok()?));
            if let (Some(at), Some(to)) = (at, to.filter(|to| *to < order.len())) {
                order.swap(at, to);
            }
        }
    }
    draft
}
