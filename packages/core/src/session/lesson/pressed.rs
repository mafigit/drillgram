//! What a press in the panel of a lesson does for a native editor (#105), as apps/web `composables/useLesson.ts`
//! (`press`) and `session/lessonParts.ts` have it: the learner's way through the course, "Do it for me", the quizzes, a
//! jump, and the parts of a course that are done in workspaces of their own. The client keeps what the answer gives back
//! (the bookmark, what is open in the panel, the draft of the quiz), shows what it says, and opens or makes the
//! workspace the course goes on in.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::{Before, Change, Run, Tutorials, grade, is_work, whole};
use crate::event::truthy;
use crate::session::lesson_panel::{
    Draft, answer, begun, courses_of, kept_answer, place_of_part, read, workspaces_of,
};
use crate::session::{Fault, Session, refused};
use crate::text::Measure;
use crate::tutorial::cards;
use crate::tutorial::course::{Place, Step};
use crate::tutorial::quiz::Quiz;

/// `LessonOpen`: what is open in the panel, for as long as its step is. What is not is left out of an answer.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default)]
pub(in crate::session) struct Open {
    #[serde(skip_serializing_if = "none")]
    pub hints: usize,
    #[serde(skip_serializing_if = "not")]
    pub gate: bool,
    #[serde(skip_serializing_if = "not")]
    pub back: bool,
    #[serde(skip_serializing_if = "not")]
    pub outline: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub jump: Option<usize>,
    #[serde(skip_serializing_if = "Map::is_empty")]
    pub unfolded: Map<String, Value>,
    #[serde(skip_serializing_if = "not")]
    pub ended: bool,
    #[serde(skip_serializing_if = "not")]
    pub picking: bool,
    /// The client's own while it is at it: over once a press is answered.
    #[serde(skip_serializing)]
    pub solving: bool,
    #[serde(skip_serializing_if = "not")]
    pub lit: bool,
    #[serde(skip_serializing)]
    pub going: bool,
}

#[expect(clippy::trivially_copy_pass_by_ref, reason = "serde hands it so")]
fn not(on: &bool) -> bool {
    !on
}

#[expect(clippy::trivially_copy_pass_by_ref, reason = "serde hands it so")]
fn none(of: &usize) -> bool {
    *of == 0
}

impl Open {
    /// A step opened begins with nothing open; the parts of the outline stay as they were folded.
    pub(super) fn step_opened(&mut self) {
        *self = Open {
            unfolded: std::mem::take(&mut self.unfolded),
            ..Open::default()
        };
    }
}

/// The learner at the panel: what their press may lead to beyond this workspace.
#[derive(Default)]
pub(in crate::session) struct Learner {
    workspaces: cards::Asked,
    /// An agent is paired with this workspace.
    paired: bool,
    /// The workspace that was made for the part gone to.
    made: Option<String>,
    /// `PartPressed`: the workspace the course goes on in.
    goes: Option<Value>,
}

/// `LessonPress`, a button by its key or what is pressed by its name, and what a client asks by itself: `begin` as a
/// workspace is opened, `check` a while after a change, `answer` for "Check answer".
#[derive(Deserialize)]
#[serde(untagged)]
enum Press {
    Key(String),
    Jump { jump: usize },
    Part { part: String, open: bool },
    Step { step: At },
    Show { show: String },
    Pick { pick: String },
}

#[derive(Deserialize)]
struct At {
    module: usize,
    index: usize,
}

/// `{do: "lessonPressed", tutorials, workspaces, open?, quiz?, press, at, paired?, made?, courses?}` →
/// `{open, quiz?, bookmark?, view?, panel?, preview?, perspective?, fit?, reveal?, lights?, closed?, goes?}`, or null where no
/// lesson is open here.
pub(in crate::session) fn pressed(
    session: &mut Session,
    asked: &Value,
    measure: &Measure,
) -> Result<Value, Fault> {
    session.before = Some(Box::new(Before::of(session)));
    let said = press(session, asked, measure);
    // Asked again with the widths it lacks, it does what it does once; and where no lesson is, nothing was done.
    let done = said.as_ref().is_ok_and(|said| !said.is_null()) && !crate::text::measure::lacking();
    if let Some(as_it_was) = session.before.take()
        && !done
    {
        as_it_was.restore(session);
    }
    session.settle();
    said
}

fn press(session: &mut Session, asked: &Value, measure: &Measure) -> Result<Value, Fault> {
    let courses = courses_of(asked)?;
    let Some(press) = read::<Press>(asked, "press")? else {
        return refused("Nothing was pressed.");
    };
    let Some(at) = asked["at"].as_str() else {
        return refused("A press needs its time.");
    };
    let Some(tutorials) = read::<Tutorials>(asked, "tutorials")? else {
        return Ok(Value::Null);
    };
    let mut run = Run::begin(session, at, measure, courses, &tutorials)?;
    run.open = read(asked, "open")?.unwrap_or_default();
    run.learner = Some(Learner {
        workspaces: workspaces_of(asked)?,
        paired: asked["paired"] == true,
        made: asked["made"].as_str().map(str::to_string),
        goes: None,
    });
    let key = |said: &str| matches!(&press, Press::Key(key) if key == said);
    let Some(kept) = &run.bookmark else {
        return Ok(Value::Null);
    };
    let mut quiz = read::<Draft>(asked, "quiz")?;
    let mut more = Map::new();
    if key("reopen") || key("begin") {
        if key("reopen") {
            run.keep(vec![("open", Some(json!(true)))])?;
        } else if !kept.says("open") {
            return Ok(Value::Null);
        }
        run.begins()?;
        quiz = None;
    } else {
        if !kept.says("open") || !run.ready()? {
            return Ok(Value::Null);
        }
        run.check()?;
        let was = run.session.lesson.place;
        run.pressed(press, &mut quiz, &mut more)?;
        // Another step begins its quiz anew, and so does one that was put away.
        let open = run.bookmark.as_ref().is_some_and(|kept| kept.says("open"));
        if run.session.lesson.place != was || run.open.ended || !open {
            quiz = None;
        }
    }
    run.arrive()?;
    let mut said = std::mem::take(&mut run.told);
    said.append(&mut more);
    if let Some(goes) = run.learner.take().and_then(|learner| learner.goes) {
        if goes.get("opens").is_some() {
            // The one it goes on with is whole.
            said.shift_remove("bookmark");
            quiz = None;
        }
        said.insert("goes".into(), goes);
    }
    said.insert("open".into(), json!(run.open));
    if let Some(quiz) = quiz {
        said.insert("quiz".into(), json!(quiz));
    }
    Ok(Value::Object(said))
}

impl Run<'_> {
    /// The lesson of the workspace opened: `load`, or where a course pressed again leads (`pressCourse`).
    fn begins(&mut self) -> Result<(), Fault> {
        if self.session.lesson.course.is_none() {
            return self.load();
        }
        self.resume_kept()?;
        self.review_asked()
    }

    /// `press` of the lesson.
    fn pressed(
        &mut self,
        press: Press,
        quiz: &mut Option<Draft>,
        more: &mut Map<String, Value>,
    ) -> Result<(), Fault> {
        let courses = self.courses.clone();
        let step = self.step(&courses)?;
        let key = match press {
            Press::Key(key) => key,
            Press::Jump { jump } => {
                self.open.jump = Some(jump);
                return Ok(());
            }
            Press::Part { part, open } => {
                self.open.unfolded.insert(part, json!(open));
                return Ok(());
            }
            Press::Step { step } => {
                let to = Place {
                    module: step.module,
                    index: step.index,
                };
                return self.open_step(to);
            }
            Press::Show { show } => {
                self.lights(Some(&show), more);
                return Ok(());
            }
            Press::Pick { pick } => return self.pick(step, &pick),
        };
        match key.as_str() {
            "check" => {}
            "clue" => self.open.hints += 1,
            "show" => self.lights(step.show_me.first(), more),
            "solve" => self.solve(step, more)?,
            "cancel" => self.open.jump = None,
            "jump" => self.jump()?,
            "anyway" if self.last()? => self.finish()?,
            "anyway" => self.forward(more)?,
            "goBack" => {
                self.open.back = false;
                if let Some(before) = self.session.lesson.place.module.checked_sub(1) {
                    let last = self.open_course(&courses)?.modules[before].steps.len() - 1;
                    self.leave_for(before, Some(last))?;
                }
            }
            "stay" => (self.open.gate, self.open.back) = (false, false),
            "back" => self.back()?,
            "next" if self.last()? => {}
            "next" | "finish" if self.not_done(step)? => self.open.gate = true,
            "next" => self.forward(more)?,
            "finish" => self.finish()?,
            "review" => {
                self.open.ended = false;
                self.keep(vec![("end", None)])?;
                self.open.outline = true;
            }
            "outline" => self.open.outline = !self.open.outline,
            "fold" => {
                let folded = self
                    .bookmark
                    .as_ref()
                    .is_some_and(|kept| kept.says("folded"));
                self.keep(vec![("folded", Some(json!(!folded)))])?;
            }
            "close" => {
                self.open.ended = false;
                self.open.unfolded = Map::new();
                self.keep(vec![("open", Some(json!(false)))])?;
                more.insert(
                    "closed".into(),
                    json!({ "says": "Lesson closed. Your place is kept.", "button": "Reopen" }),
                );
            }
            "pairedAgain" => self.keep(vec![("pairAgain", Some(json!(false)))])?,
            "picking" => self.open.picking = !self.open.picking,
            "answer" => {
                if let Some(asked) = &step.quiz {
                    let kept = self.bookmark.as_ref();
                    let kept = kept.and_then(|kept| kept_answer(kept, &step.id));
                    let mut draft = quiz.take().unwrap_or_else(|| begun(asked, kept));
                    if let Some(given) = answer(asked, &draft) {
                        draft.checked = Some(given.clone());
                        self.answer_quiz(step, given)?;
                    }
                    *quiz = Some(draft);
                }
            }
            other => return refused(format!("A lesson has no button {other}.")),
        }
        Ok(())
    }

    /// `showMe`: a control lit, by its name.
    fn lights(&mut self, name: Option<&String>, more: &mut Map<String, Value>) {
        self.open.lit = name.is_some();
        if let Some(name) = name {
            more.insert("lights".into(), json!(name));
        }
    }

    /// The last step of the course is open.
    fn last(&self) -> Result<bool, Fault> {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let Place { module, index } = self.session.lesson.place;
        Ok(module + 1 == course.modules.len() && index + 1 == course.modules[module].steps.len())
    }

    /// `notDone`: checks of the open step are open, or its quiz is not answered right.
    fn not_done(&mut self, step: &Step) -> Result<bool, Fault> {
        let Some(asked) = &step.quiz else {
            return Ok(!self.checks.is_empty() && !self.all_passed());
        };
        let kept = self.bookmark.as_ref();
        let answer = kept.map_or(Ok(None), |kept| super::Progress::answer(kept, &step.id))?;
        let Some(answer) = answer else {
            return Ok(true);
        };
        Ok(!grade(asked, step.pick(), &answer, self.session.history.now())?.right)
    }

    /// `forward`, asked or not needed to be.
    fn forward(&mut self, more: &mut Map<String, Value>) -> Result<(), Fault> {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let Place { module, index } = self.session.lesson.place;
        if index + 1 < course.modules[module].steps.len() {
            return self.open(Place {
                module,
                index: index + 1,
            });
        }
        // A module begins with no panel beside the canvas, and no perspective.
        self.panel = None;
        self.told.insert("panel".into(), json!("none"));
        more.insert("perspective".into(), json!("none"));
        self.open(Place {
            module: module + 1,
            index: 0,
        })
    }

    fn back(&mut self) -> Result<(), Fault> {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let Place { module, index } = self.session.lesson.place;
        if index > 0 {
            return self.open(Place {
                module,
                index: index - 1,
            });
        }
        let Some(before) = module.checked_sub(1) else {
            return Ok(());
        };
        // The module before is in another workspace of the course: said first, as a jump is (#62).
        if course.part_start(before) != self.part(course)? {
            self.open.gate = false;
            self.open.back = true;
            return Ok(());
        }
        self.open(Place {
            module: before,
            index: course.modules[before].steps.len() - 1,
        })
    }

    /// `openStep`: a step by its place, in the workspace of its part as it was left.
    fn open_step(&mut self, to: Place) -> Result<(), Fault> {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        if course.step(to).is_none() {
            return Ok(());
        }
        if course.part_start(to.module) == self.part(course)? {
            return self.open(to);
        }
        self.leave_for(to.module, Some(to.index))
    }

    fn finish(&mut self) -> Result<(), Fault> {
        self.open.gate = false;
        self.keep(vec![
            ("done", Some(json!(true))),
            ("end", Some(json!(true))),
        ])?;
        self.open.ended = true;
        Ok(())
    }

    /// `solve` by the learner: one change, which one undo takes back, the last card it put on the open view brought into
    /// sight.
    fn solve(&mut self, step: &Step, more: &mut Map<String, Value>) -> Result<(), Fault> {
        if !is_work(step) {
            return Ok(());
        }
        if let Some(event) = step.solve_event(self.session.history.now())? {
            let boxes = |session: &mut Session| {
                let ws = session.history.now();
                let ids = ws.model.objects.iter().map(|one| one.id.clone());
                ids.collect::<Vec<String>>()
            };
            let before: HashSet<String> = boxes(self.session).into_iter().collect();
            self.dispatch(&event)?;
            let mut made = boxes(self.session).into_iter().rev();
            let opened = self.session.opened()?;
            let shown = &opened.view().positions;
            let last = made.find(|id| !before.contains(id) && shown.contains_key(id));
            if let Some(last) = last {
                more.insert("reveal".into(), json!(last));
            }
        }
        self.solved(step)
    }

    fn answer_quiz(&mut self, step: &Step, given: Value) -> Result<(), Fault> {
        let (Some(asked), Some(kept)) = (&step.quiz, self.bookmark.clone()) else {
            return Ok(());
        };
        let answers = kept.kept.get("answers").and_then(Value::as_object);
        let mut answers = answers.cloned().unwrap_or_default();
        answers.insert(step.id.clone(), given);
        let mut now = kept.clone();
        now.change(vec![("answers", Some(Value::Object(answers.clone())))]);
        let answer = super::Progress::answer(&now, &step.id)?;
        let ws = self.session.history.now();
        let graded = answer.map(|answer| grade(asked, step.pick(), &answer, ws));
        let right = graded.transpose()?.is_some_and(|graded| graded.right);
        // Answered right, the quiz is a step done (J166).
        now.change(vec![(
            "finished",
            Some(kept.without("finished", &[&step.id])),
        )]);
        let finished = if right {
            now.and("finished", &step.id)
        } else {
            now.said("finished").clone()
        };
        self.keep(vec![
            ("answers", Some(Value::Object(answers))),
            ("finished", Some(finished)),
        ])
    }

    /// `pick`: one box answers at once where one is right; else each is added and taken away.
    fn pick(&mut self, step: &Step, object: &str) -> Result<(), Fault> {
        let (true, Some(Quiz::Pick { .. }), Some(pick)) =
            (self.open.picking, &step.quiz, step.pick())
        else {
            return Ok(());
        };
        let one = (pick.right)(self.session.history.now())?.len() == 1;
        let kept = self.bookmark.as_ref();
        let kept = kept.and_then(|kept| kept_answer(kept, &step.id));
        let kept = kept.filter(|kept| kept["type"] == "pick");
        let before = kept.and_then(|kept| kept["picked"].as_array());
        let before: Vec<&str> = (before.into_iter().flatten())
            .filter_map(Value::as_str)
            .collect();
        let picked: Vec<&str> = if one {
            vec![object]
        } else if before.contains(&object) {
            before.into_iter().filter(|id| *id != object).collect()
        } else {
            before.into_iter().chain([object]).collect()
        };
        let given = json!({ "type": "pick", "picked": picked });
        self.answer_quiz(step, given)?;
        if one {
            self.open.picking = false;
        }
        Ok(())
    }

    /// `jump`, to the module that was asked about.
    fn jump(&mut self) -> Result<(), Fault> {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let Some(to) = self
            .open
            .jump
            .take()
            .filter(|to| *to < course.modules.len())
        else {
            return Ok(());
        };
        let Some(event) = course.checkpoint_event(to)? else {
            return Ok(());
        };
        let start = course.part_start(to);
        let part = self.part(course)?;
        let parts = self.bookmark.as_ref().map(|kept| kept.parts(part));
        let there = parts.and_then(|parts| parts.get(&start.to_string()).cloned());
        if start != part && there != Some(json!(self.workspace)) {
            return self.leave_for(to, None);
        }
        self.jump_here(to, |run| Ok(run.dispatch(&event)?))
    }

    /// `partPressed`: to a module of another part of the course, in the workspace of that part (#57), at its step `index`
    /// with the workspace as it was left, or with the module begun anew. The learner's own diagram is never replaced: a
    /// part of their own opens again as it is, at its first module.
    pub(super) fn leave_for(&mut self, to: usize, index: Option<usize>) -> Result<(), Fault> {
        let courses = self.courses.clone();
        let course = self.open_course(&courses)?;
        let part = self.part(course)?;
        let (Some(learner), Some(kept)) = (self.learner.take(), self.bookmark.clone()) else {
            return Ok(());
        };
        let Some(entry) = courses.named(kept.text("course").unwrap_or_default()) else {
            return Ok(());
        };
        whole(entry)?;
        let done = self.progressed(course, &kept, |now| course.done_in_part(now))?;
        // What was done in the part that is left counts on from the other (`keptPart`).
        let mut progress = kept.clone();
        for step in done {
            let finished = progress.and("finished", step);
            progress.change(vec![("finished", Some(finished))]);
        }
        let place = place_of_part(course, entry, &kept, part, &learner.workspaces, to);
        let steps = &course.modules[to].steps;
        let step = |at: usize| steps.get(at).map(|step| json!(step.id));
        // A jump forgets the module's steps: a course finished once is not done any more (#64).
        let mut again = progress.forgetting(course, to);
        if truthy(kept.kept.get("done")) {
            again.push(("complete", Some(json!(false))));
        }
        let goes_on = |workspace: &str| -> Change<'static> {
            let mut parts = kept.parts(part);
            parts.insert(place.start.to_string(), json!(workspace));
            let mut change = vec![
                ("workspace", Some(json!(workspace))),
                ("parts", Some(Value::Object(parts))),
                ("open", Some(json!(true))),
            ];
            if learner.paired {
                change.push(("pairAgain", Some(json!(true))));
            }
            change
        };
        let goes = if let Some(made) = &learner.made {
            progress.change(again);
            progress.change(goes_on(made));
            progress.change(vec![("loaded", Some(json!(to))), ("step", step(0))]);
            Some(json!({ "opens": made, "bookmark": progress.into_kept() }))
        } else if let Some(there) = place.there {
            let load = index.is_none() && !(place.fresh && to == place.start);
            if load {
                progress.change(again);
            }
            progress.change(goes_on(&there.id));
            let mut jump = json!({ "module": to, "load": load });
            if let Some(index) = index {
                jump["index"] = json!(index);
            }
            // A part of the learner's own opened again, or a module to begin or to go on in: that one.
            progress.change(vec![
                ("loaded", Some(json!(to))),
                ("step", step(index.unwrap_or(0))),
                ("jump", Some(jump)),
            ]);
            Some(json!({ "opens": there.id, "bookmark": progress.into_kept() }))
        } else {
            let name = place.name;
            course.checkpoint_event(to)?.map(|event| {
                json!({ "makes": {
                    "name": name, "event": event, "failed": format!("\"{name}\" could not be made."),
                } })
            })
        };
        self.learner = Some(Learner { goes, ..learner });
        Ok(())
    }
}
