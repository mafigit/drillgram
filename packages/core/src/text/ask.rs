//! Text through the boundary (`text_layout`, `text_roles`): JSON in, JSON out, for the web's
//! WebAssembly module and the iPad's `dg_ask` alike.
//!
//! The protocol, in rounds: the client asks for widths, lines, cuts or the room of cards. Where a
//! run no embedded font draws has no width yet, the core answers `{needs: [[role, run], …]}`
//! instead: every run it met, at once (a run it lacks counts as too wide, so a line is broken and a
//! cut goes on as far as they could, and the runs of every shorter try are asked for too; as wide
//! as its clusters once those are known, so that a line of them is asked for in one round). The
//! client measures them in its fonts and asks again with `widths: [[role, run, px], …]`; the core
//! keeps them (per role and run, for later asks too) and answers `{answers: […]}`, one per ask, or
//! needs more. Two or three rounds are the rule; a client gives up after a handful.
//!
//! `runs` says how a text is itemised, its blanks as canvas has them: which runs the core's fonts
//! draw and which the client's. A client draws its own runs in the font it measured them with.

use std::cell::RefCell;

use serde::Deserialize;
use serde_json::{Value, json};

use super::card::{CardText, card_fits, card_room};
use super::itemise::{Source, blanks, runs};
use super::measure::{ClientWidths, Measure, lacks_none};
use super::roles::{Family, Role};
use super::wrap::{truncate, wrap};
use crate::from_text::from_text;

/// How many widths of the client the core keeps at most; past it, it forgets them all first.
const KEPT: usize = 100_000;

thread_local! {
    static WIDTHS: RefCell<ClientWidths> = RefCell::new(ClientWidths::new());
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
enum Ask {
    Width {
        role: String,
        text: String,
    },
    Wrap {
        role: String,
        text: String,
        width: f64,
        most: Option<usize>,
    },
    Truncate {
        role: String,
        text: String,
        width: f64,
    },
    CardRoom {
        card: Box<CardText>,
    },
    CardFits {
        card: Box<CardText>,
        size: crate::model::Size,
    },
    Runs {
        role: String,
        text: String,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    #[serde(default)]
    asks: Vec<Ask>,
    #[serde(default)]
    widths: GivenWidths,
    #[serde(default)]
    forget: bool,
}

fn role(name: &str) -> Result<Role, String> {
    Role::named(name).ok_or_else(|| format!("there is no role \"{name}\""))
}

fn answer(measure: &Measure, ask: &Ask) -> Result<Value, String> {
    Ok(match ask {
        Ask::Width { role: name, text } => json!(measure.width(role(name)?, text)),
        Ask::Wrap {
            role: name,
            text,
            width,
            most,
        } => json!(wrap(measure, role(name)?, text, *width, *most)),
        Ask::Truncate {
            role: name,
            text,
            width,
        } => json!(truncate(measure, role(name)?, text, *width)),
        Ask::Runs { role: name, text } => {
            let family = role(name)?.font().family;
            let text = blanks(text);
            let runs: Vec<Value> = runs(family, &text)
                .into_iter()
                .map(|(source, run)| json!({ "run": run, "client": source == Source::Client }))
                .collect();
            Value::Array(runs)
        }
        Ask::CardRoom { card } => match card_room(measure, card) {
            Ok(size) => json!({ "width": size.width, "height": size.height }),
            Err(why) => json!({ "unported": why }),
        },
        Ask::CardFits { card, size } => match card_fits(measure, card, *size) {
            Ok(fits) => json!(fits),
            Err(why) => json!({ "unported": why }),
        },
    })
}

/// The widths a client gave, as `[role, run, px]`.
pub type GivenWidths = Vec<(String, String, f64)>;

/// Runs `measured` with a `Measure` on the widths the client gave before and now: `widths` kept
/// first (all forgotten before where `forget` says so, or where the store is full), then the runs
/// it lacked. Text the scene and the display list measure (`measure: "core"`) is measured so too,
/// on the same widths as `text_layout`'s.
pub fn measured<T>(
    widths: &[(String, String, f64)],
    forget: bool,
    measured: impl FnOnce(&Measure) -> T,
) -> Result<(T, Vec<(Role, String)>), String> {
    let (mut measured, mut answer) = (Some(measured), None);
    let needs = with_widths(widths, forget, &mut |measure| {
        answer = measured.take().map(|measured| measured(measure));
    })?;
    Ok((answer.expect("it ran, once"), needs))
}

/// The one body of `measured`, whose callers are many: 0.9 kB of a build for each of them else.
fn with_widths(
    widths: &[(String, String, f64)],
    forget: bool,
    run: &mut dyn FnMut(&Measure),
) -> Result<Vec<(Role, String)>, String> {
    WIDTHS.with(|kept| {
        let mut kept = kept.borrow_mut();
        if forget || kept.len() + widths.len() > KEPT {
            kept.forget();
        }
        for (name, run, width) in widths {
            let role = role(name)?;
            if !(width.is_finite() && *width >= 0.0) {
                return Err(format!("the width of \"{run}\" is no width: {width}"));
            }
            kept.give(role, run, *width);
        }
        let measure = Measure::new(&kept);
        lacks_none();
        run(&measure);
        lacks_none();
        Ok(measure.needs())
    })
}

/// `{needs: [[role, run], …]}`: the runs the client is to measure.
pub fn needs_json(needs: Vec<(Role, String)>) -> String {
    let needs: Vec<(&str, String)> = needs
        .into_iter()
        .map(|(role, run)| (role.name(), run))
        .collect();
    json!({ "needs": needs }).to_string()
}

/// `{asks, widths?, forget?}` → `{answers}`, `{needs}` or `{error}`.
pub fn layout_json(input: &str) -> String {
    let request: Request = match from_text(input) {
        Ok(request) => request,
        Err(error) => {
            return json!({ "error": format!("the request is no asks and widths: {error}") })
                .to_string();
        }
    };
    let laid = measured(&request.widths, request.forget, |measure| {
        request
            .asks
            .iter()
            .map(|ask| answer(measure, ask))
            .collect::<Result<Vec<Value>, String>>()
    });
    match laid {
        Err(error) | Ok((Err(error), _)) => json!({ "error": error }).to_string(),
        Ok((Ok(answers), needs)) if needs.is_empty() => json!({ "answers": answers }).to_string(),
        Ok((Ok(_), needs)) => needs_json(needs),
    }
}

/// The roles and their fonts: `[{role, family, weight, size}]`, `family` "sans" (Geist) or "mono"
/// (Geist Mono). A client measures a run of a role in that font, with its fallbacks.
pub fn roles_json(_input: &str) -> String {
    let roles: Vec<Value> = Role::all()
        .map(|role| {
            let font = role.font();
            let family = match font.family {
                Family::Sans => "sans",
                Family::Mono => "mono",
            };
            json!({ "role": role.name(), "family": family, "weight": font.weight, "size": font.size })
        })
        .collect();
    Value::Array(roles).to_string()
}
