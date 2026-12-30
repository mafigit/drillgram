//! The steps of the courses through the boundary, one at a time (`tutorial_step`): what a step's
//! functions say of a workspace, without a session. A client's own lesson asks it where "Do it for
//! me" goes and how an answer is graded, and the reference is compared with it step by step. With
//! `do` the same name answers what the courses are offered with (`cards.rs`).

use serde::Deserialize;
use serde_json::{Map, Value, json};

use super::cards;
use super::checks::{KeyEntry, Look, Nav};
use super::course::{Step, courses, keep};
use super::progress::run_checks;
use super::quiz::{Answer, grade};
use crate::boxes::unported;
use crate::event::{Applied, NotApplied};
use crate::from_text::from_text;
use crate::model::Workspace;

#[derive(Deserialize)]
struct Asked {
    /// The course file, where the core is to keep one.
    #[serde(default)]
    courses: Option<Value>,
    course: String,
    step: String,
    workspace: Workspace,
    /// The view that is open; the Overview where none is said.
    #[serde(default)]
    view: Option<String>,
    #[serde(default)]
    panel: Option<String>,
    #[serde(default)]
    preview: Option<String>,
    /// The key of the open view.
    #[serde(default)]
    key: Vec<KeyEntry>,
    /// What was done since the step began.
    #[serde(default)]
    actions: Vec<Value>,
    /// An answer to grade, for a quiz.
    #[serde(default)]
    answer: Option<Answer>,
}

/// `{course, step, workspace, view?, panel?, preview?, key?, actions?, answer?, courses?}` →
/// `{checks, solve?, seed?, nav?}` of a step of work, `{right?, why?, graded?}` of a quiz,
/// `{unported}`, `{wants: [{want: "courses"}]}` or `{error}`.
///
/// `{do: "cards" | "places" | "press", …, courses?}` → what `cards.rs` says.
pub fn step_json(input: &str) -> String {
    let error = |why: String| json!({ "error": why }).to_string();
    match from_text::<Doing>(input) {
        Ok(Doing {
            what: Some(what),
            courses,
        }) => return offered(&what, input, courses),
        Err(why) => return error(format!("no step to ask after: {why}")),
        Ok(_) => {}
    }
    let mut asked: Asked = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("no step to ask after: {why}")),
    };
    if let Some(Err(why)) = asked.courses.take().map(keep) {
        return error(why);
    }
    let Some(courses) = courses() else {
        return json!({ "wants": [{ "want": "courses" }] }).to_string();
    };
    let course = courses.named(&asked.course);
    let Some(course) = course.and_then(|entry| entry.tutorial.as_ref()) else {
        return error(format!("no course {}", asked.course));
    };
    if let Some(apart) = &course.apart {
        return json!({ "unported": apart }).to_string();
    }
    let step = course.step_at(&asked.step).and_then(|at| course.step(at));
    let Some(step) = step else {
        return error(format!("no step {}", asked.step));
    };
    match said_of(step, &asked) {
        Ok(said) => said.to_string(),
        Err(NotApplied::Unported(why) | NotApplied::Odd(why)) => {
            json!({ "unported": why }).to_string()
        }
    }
}

/// What is asked beside a step, by its name.
#[derive(Deserialize)]
struct Doing {
    #[serde(default, rename = "do")]
    what: Option<String>,
    #[serde(default)]
    courses: Option<Value>,
}

/// The courses as they are offered.
fn offered(what: &str, input: &str, file: Option<Value>) -> String {
    let error = |why: String| json!({ "error": why }).to_string();
    let asked: cards::Asked = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("no courses to ask after: {why}")),
    };
    if let Some(Err(why)) = file.map(keep) {
        return error(why);
    }
    let Some(courses) = courses() else {
        return json!({ "wants": [{ "want": "courses" }] }).to_string();
    };
    let said = match what {
        "cards" => cards::cards(&courses, &asked),
        "places" => cards::places(&courses, &asked),
        "press" => match courses.named(asked.course()) {
            Some(course) => cards::pressed(course, &asked),
            None => return error(format!("no course {}", asked.course())),
        },
        _ => return error(format!("nothing of the courses is called {what}")),
    };
    match said {
        Ok(said) => said.to_string(),
        Err(NotApplied::Unported(why) | NotApplied::Odd(why)) => {
            json!({ "unported": why }).to_string()
        }
    }
}

fn said_of(step: &Step, asked: &Asked) -> Applied<Value> {
    let ws = &asked.workspace;
    let mut said = Map::new();
    if let Some(work) = step.work() {
        let nav = Nav {
            view: asked.view.clone().unwrap_or_else(|| "landscape".into()),
            panel: asked.panel.clone(),
            preview: asked.preview.clone(),
        };
        let key = || Ok(asked.key.clone());
        let checks = run_checks(step, &Look::new(ws, &nav, &key), &asked.actions)?;
        let checks: Vec<Value> = checks
            .iter()
            .map(|check| json!({ "id": check.id, "says": check.says, "why": check.why }))
            .collect();
        said.insert("checks".into(), json!(checks));
        if let Some(solve) = step.solve_event(ws)? {
            said.insert("solve".into(), solve);
        }
        if let Some(seed) = step.seed_event(ws)? {
            said.insert("seed".into(), seed);
        }
        if let Some(nav) = &work.nav {
            let way = nav(ws)?;
            let mut to = Map::new();
            let mut say = |key: &str, value: Option<&str>| {
                if let Some(value) = value {
                    to.insert(key.into(), json!(value));
                }
            };
            say("view", way.view.as_deref());
            say("panel", way.panel);
            say("preview", way.preview);
            said.insert("nav".into(), Value::Object(to));
        }
    }
    if let Some(pick) = step.pick() {
        let why = ws.model.objects.iter().map(|o| o.id.as_str());
        let why = why.chain(["no-such-box"]).map(|id| {
            let says = (pick.why)(ws, id)?;
            Ok((id.to_string(), json!(says)))
        });
        said.insert("right".into(), json!((pick.right)(ws)?));
        said.insert("why".into(), Value::Object(why.collect::<Applied<_>>()?));
    }
    if let (Some(quiz), Some(answer)) = (&step.quiz, &asked.answer) {
        let graded = grade(quiz, step.pick(), answer, ws)?;
        let graded = serde_json::to_value(graded);
        let graded = graded.map_err(|_| unported("an answer graded that is no JSON"))?;
        said.insert("graded".into(), graded);
    }
    Ok(Value::Object(said))
}
