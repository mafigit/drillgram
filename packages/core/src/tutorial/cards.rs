//! The courses as they are offered (J159, J166), for a native app (#105), as apps/web
//! `session/courseCards.ts` has them: what the card of each says, and what its press opens or makes; and what a
//! workspace of a course says on Home and before it is deleted (`tutorials/bookmark.ts`, `courseOfWorkspace`).
//! Asked without a session, through `tutorial_step` with `do` (`ask.rs`): the client hands in the
//! bookmarks it keeps, by course, and the workspaces it has, and keeps the bookmark it is given.

use std::collections::HashSet;

use serde::Deserialize;
use serde_json::{Map, Value, json};

use super::course::{Courses, Entry, Tutorial};
use crate::boxes::unported;
use crate::event::Applied;
use crate::js;
use crate::session::lesson::{Bookmark, read_all};

/// A workspace there is; without a `role` it is the learner's own.
#[derive(Deserialize)]
pub(crate) struct There {
    pub id: String,
    pub name: String,
    #[serde(default)]
    role: Option<String>,
}

#[derive(Default, Deserialize)]
pub(crate) struct Asked {
    #[serde(default)]
    bookmarks: Value,
    #[serde(default)]
    pub workspaces: Vec<There>,
    /// The course pressed.
    #[serde(default)]
    course: String,
    #[serde(default)]
    review: bool,
    #[serde(default)]
    paired: bool,
    /// The workspace that was made for it.
    #[serde(default)]
    made: Option<String>,
}

/// Where the lesson was last (`Bookmark.at`).
#[derive(Deserialize)]
struct At {
    module: f64,
    modules: f64,
    #[serde(default)]
    step: Option<f64>,
    #[serde(default)]
    steps: Option<f64>,
    #[serde(default)]
    total: Option<f64>,
}

impl Asked {
    /// The course pressed, by its id.
    pub(super) fn course(&self) -> &str {
        &self.course
    }

    /// The bookmark of a course, as the client keeps it.
    fn kept(&self, course: &str) -> Option<&Value> {
        let kept = read_all(&self.bookmarks);
        kept.into_iter()
            .find_map(|(id, one)| (id == course).then_some(one))
    }

    /// The learner's own workspace of this name.
    pub(crate) fn named(&self, name: &str) -> Option<&There> {
        let own = |one: &There| one.role.as_deref().unwrap_or("owner") == "owner";
        self.workspaces
            .iter()
            .find(|one| one.name == name && own(one))
    }

    /// Whether the workspace the course was left in is there.
    fn left(&self, kept: Option<&Value>) -> bool {
        kept.is_some_and(|kept| {
            self.workspaces
                .iter()
                .any(|one| kept["workspace"] == one.id)
        })
    }
}

/// Finished once, and every step still done.
fn complete(kept: &Value) -> bool {
    kept["done"] == true && kept["complete"] != false
}

/// `progressOf` and `placeSaid` of a bookmark; none before the lesson said where it is. The first is none, too, of a
/// course without modules.
fn place(kept: &Value) -> Applied<Option<(Option<f64>, String)>> {
    let Some(at) = kept.get("at").filter(|at| !at.is_null()) else {
        return Ok(None);
    };
    let at = At::deserialize(at)
        .map_err(|why| unported(&format!("the place of a bookmark of a course: {why}")))?;
    let finished = kept["finished"].as_array().into_iter().flatten();
    let finished: HashSet<&str> = finished.filter_map(Value::as_str).collect();
    #[expect(
        clippy::cast_precision_loss,
        reason = "a course has some hundred steps"
    )]
    let finished = finished.len() as f64;
    let (progress, said) = match at.total.filter(|total| *total != 0.0) {
        Some(total) => {
            let done = js::number_string(finished.min(total));
            (
                (finished / total).min(1.0),
                format!("{done} of {} steps done", js::number_string(total)),
            )
        }
        None => {
            let steps = at.steps.filter(|steps| *steps != 0.0);
            let within = at.step.zip(steps).map_or(0.0, |(step, steps)| step / steps);
            let (module, modules) = (at.module + 1.0, at.modules);
            (
                ((at.module + within) / modules).min(1.0),
                format!(
                    "Module {} of {}",
                    js::number_string(module),
                    js::number_string(modules)
                ),
            )
        }
    };
    Ok(Some(((at.modules > 0.0).then_some(progress), said)))
}

/// `courseLength`.
fn length(minutes: &Value) -> String {
    let minutes = minutes.as_f64().unwrap_or(0.0);
    if minutes < 60.0 {
        return format!("About {} minutes", js::number_string(minutes));
    }
    let hours = js::number_string(js::round(minutes / 60.0));
    format!("About {hours} hours, over several sittings")
}

/// `courseShown`.
fn card(course: &Entry, asked: &Asked) -> Applied<Value> {
    let kept = asked.kept(&course.id);
    let resumable = asked.left(kept) || asked.named(&course.name).is_some();
    let kept = kept.filter(|_| resumable);
    let finished = kept.is_some_and(|kept| kept["done"] == true);
    let whole = kept.is_some_and(complete);
    let place = kept.map_or(Ok(None), place)?;
    let place = place.and_then(|(progress, said)| progress.map(|at| (at, said)));
    let mut said = Map::new();
    let mut say = |key: &str, value: Value| said.insert(key.to_string(), value);
    say("id", json!(course.id));
    say("name", json!(course.name));
    say("about", json!(course.about));
    if whole {
        say("mark", json!("Course done"));
    } else {
        if finished && place.is_some() {
            say("mark", json!("Finished"));
        }
        let far = place.as_ref().map(|(_, said)| said.clone());
        say(
            "says",
            json!(far.unwrap_or_else(|| length(&course.minutes))),
        );
        if let Some((progress, _)) = &place {
            // `Math.round`; a whole number, said as JavaScript writes it.
            #[expect(clippy::cast_possible_truncation, reason = "0 to 100")]
            let at = js::round(progress * 100.0) as i64;
            say(
                "progress",
                json!({ "at": at, "about": format!("Progress in {}", course.name) }),
            );
        }
    }
    let button = |key: &str, says: &str, look: &str| json!({ "key": key, "says": says, "about": format!("{says} {}", course.name), "look": look });
    if course.tutorial.is_some() {
        let mut buttons = Vec::new();
        if finished && !whole {
            buttons.push(button("review", "Review", "plain"));
        }
        buttons.push(if whole {
            button("open", "Review", "outline")
        } else if resumable {
            button("open", "Resume", "strong")
        } else {
            button("open", "Start", "outline")
        });
        say("buttons", json!(buttons));
    } else {
        say("buttons", json!([]));
        say("none", json!("Being written"));
    }
    if let Some(card) = &course.card {
        say("card", json!(card));
    }
    Ok(Value::Object(said))
}

/// The course after one, to go on with at its end (`courseAfter`), and what the button of its card that goes on says.
pub(crate) fn after<'c>(
    courses: &'c Courses,
    id: &str,
    asked: &Asked,
) -> Applied<Option<(&'c str, Value)>> {
    let after = courses.all.iter().skip_while(|course| course.id != id);
    let next = after.skip(1).find(|course| course.tutorial.is_some());
    let Some(next) = next else {
        return Ok(None);
    };
    let card = card(next, asked)?;
    let button = card["buttons"].as_array().and_then(|all| all.last());
    Ok(button.map(|button| (next.id.as_str(), button["about"].clone())))
}

/// `{do: "cards", bookmarks, workspaces}` → the catalogue: its `title`, what it is `about`, and `courses`.
pub(super) fn cards(courses: &Courses, asked: &Asked) -> Applied<Value> {
    let cards = courses.all.iter().map(|course| card(course, asked));
    let cards: Vec<Value> = cards.collect::<Applied<_>>()?;
    Ok(json!({
        "title": "Courses",
        "about": "Learn by doing, in the editor itself. A course opens in a workspace of its own: your diagrams stay as they are.",
        "courses": cards,
    }))
}

/// `courseOfWorkspace`: `{do: "places", bookmarks, workspaces}` → of each workspace a course made its `id`, what its row
/// on Home `says`, and what `goes` with it when it is deleted.
pub(super) fn places(courses: &Courses, asked: &Asked) -> Applied<Value> {
    let all = read_all(&asked.bookmarks);
    let mut said = Vec::new();
    for There { id, .. } in &asked.workspaces {
        // The first that names it counts, its course there or not.
        let in_parts = |kept: &Value| match &kept["parts"] {
            Value::Object(parts) => parts.values().any(|one| one == id),
            _ => false,
        };
        let kept = all
            .iter()
            .find(|(_, kept)| kept["workspace"] == *id || in_parts(kept));
        let Some((course, kept)) = kept.and_then(|(of, kept)| Some((courses.named(of)?, *kept)))
        else {
            continue;
        };
        let here = kept["workspace"] == *id;
        let place = if here { place(kept)? } else { None };
        let says = place.map_or_else(
            || "Course".to_string(),
            |(_, place)| format!("Course · {place}"),
        );
        let goes = format!("Your place in \"{}\" goes with it.", course.name);
        said.push(json!({ "id": id, "says": says, "goes": goes }));
    }
    Ok(json!(said))
}

/// `coursePressed`: `{do: "press", course, review?, paired?, made?, bookmarks, workspaces}` →
/// `{opens, bookmark}`, `{makes: {name, event}}`, or `null` for a course that is being written.
pub(super) fn pressed(course: &Entry, asked: &Asked) -> Applied<Value> {
    let begins = |workspace: &str| {
        let mut bookmark = Bookmark::new(&course.id, workspace).into_kept();
        if asked.paired {
            bookmark.insert("pairAgain".into(), json!(true));
        }
        json!({ "opens": workspace, "bookmark": bookmark })
    };
    if let Some(made) = &asked.made {
        return Ok(begins(made));
    }
    let kept = asked.kept(&course.id);
    if let Some(kept) = kept.filter(|kept| asked.left(Some(kept))) {
        let mut bookmark = kept.clone();
        bookmark["open"] = json!(true);
        if asked.review || complete(kept) {
            bookmark["outline"] = json!(true);
        }
        return Ok(json!({ "opens": kept["workspace"], "bookmark": bookmark }));
    }
    let Some(tutorial) = &course.tutorial else {
        return Ok(Value::Null);
    };
    if let Some(before) = asked.named(&course.name) {
        return Ok(begins(&before.id));
    }
    let event = first(tutorial)?;
    Ok(json!({ "makes": { "name": course.name, "event": event } }))
}

/// The one change a course's workspace begins with.
fn first(tutorial: &Tutorial) -> Applied<Value> {
    if let Some(apart) = &tutorial.apart {
        return Err(unported(apart));
    }
    let event = tutorial.checkpoint_event(0)?;
    event.ok_or_else(|| unported("a course without a start"))
}
