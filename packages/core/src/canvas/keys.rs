//! What a key does on the canvas (apps/web `components/canvas/keys.ts`), by where the keyboard is,
//! what is open and what is selected. The camera marks have their own keys (`marks`), which come
//! first.

use serde_json::{Value, json};

use super::cards::Direction;
use crate::js::{length, lower};
use crate::scene::geometry::{js_max, js_min};

/// A key pressed; `modified`: Ctrl or Cmd is held.
#[derive(Clone, Debug)]
pub struct Press {
    pub key: String,
    pub modified: bool,
    pub alt: bool,
    pub shift: bool,
}

/// Where the keyboard is.
#[derive(Clone, Debug, Default)]
pub struct Place {
    /// On nothing: the page itself, or a dialog that is going.
    pub nowhere: bool,
    /// In a field being typed in.
    pub field: bool,
    /// In a dialog that has the page wait behind it.
    pub modal: bool,
    /// In any dialog or menu: Escape is its own.
    pub dialog: bool,
    /// The line with the focus, itself and nothing on it.
    pub line: Option<String>,
    /// The card with the focus, and whether it opens.
    pub card: Option<(String, bool)>,
}

/// What is open, what plays and what is selected (`KeyScene`).
#[derive(Clone, Debug, Default)]
pub struct Before {
    pub picking: bool,
    pub typed_ahead: bool,
    pub icons: bool,
    /// A comment waits for its place on the canvas, or one is open (J17).
    pub commenting: bool,
    pub playing: Option<i64>,
    pub form: Option<Form>,
    /// The layout engine works on an Arrange (J32).
    pub arranging: bool,
    pub corner: bool,
    pub up: bool,
    pub comments: bool,
    pub locked: bool,
    pub past: bool,
    pub cards: usize,
    pub groupable: bool,
    pub item: bool,
}

/// The form that is open.
#[derive(Clone, Copy, Debug, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Form {
    Label,
    Card,
    Adding,
}

/// What a key does, if anything, and whether the browser does not get it too.
pub type Answer = (Option<Value>, bool);

fn does(what: &str) -> Value {
    json!({ "do": what })
}

/// The step a key goes on or back: in a flow that plays (J13), along the lines.
fn step_of(key: &str) -> Option<i64> {
    match key {
        "ArrowRight" | "ArrowDown" => Some(1),
        "ArrowLeft" | "ArrowUp" => Some(-1),
        _ => None,
    }
}

/// `keyPressed`: what a key pressed in the window does, wherever the keyboard is: the first of these
/// that is its.
pub fn key_pressed(press: &Press, place: &Place, before: &Before) -> Answer {
    let nothing = (None, false);
    let passed = |deed: Value| (Some(deed), false);
    let taken = |deed: Value| (Some(deed), true);
    let key = press.key.as_str();
    let (escape, plain) = (key == "Escape", !press.modified && !press.alt);
    // Escape leaves a quiz's pick mode (Tutorial 2/11), before anything else it would do.
    if escape && before.picking {
        return passed(does("stopPicking"));
    }
    // Typed while the form of a line drawn by "Connect to…" is on its way: its label.
    if before.typed_ahead && place.nowhere && plain {
        return match key {
            "Escape" => taken(does("leaveAhead")),
            "Enter" => taken(does("commitAhead")),
            "Backspace" => taken(does("shortenAhead")),
            _ if length(key) == 1 => taken(json!({ "do": "typeAhead", "text": key })),
            _ => nothing,
        };
    }
    // Escape leaves the icons, wherever the cursor is.
    if escape && before.icons {
        return passed(does("closeIcons"));
    }
    // Then the comment being placed or read, and nothing else (J17).
    if escape && before.commenting {
        return passed(does("leaveComment"));
    }
    // The search opens from anywhere, a field included.
    let small = lower(key);
    if press.modified && small == "k" {
        return taken(does("search"));
    }
    // A modal dialog has the keys while the page waits behind it; a field being typed in keeps its
    // own undo and its own Delete.
    if place.modal || place.field {
        return nothing;
    }
    // Playing a flow (J13): the arrow keys go on and back, Escape stops. A locked workspace plays too.
    if let Some(playing) = before.playing.filter(|_| plain) {
        if escape {
            return taken(does("play"));
        }
        if let Some(by) = step_of(key) {
            return taken(json!({ "do": "play", "to": playing + by }));
        }
    }
    // Escape closes the form that is open, wherever the cursor went (J127), then stops an Arrange under
    // way (J32), then closes the panel in the top right corner; a dialog or menu keeps its own.
    if escape && !place.dialog {
        match before.form {
            Some(Form::Label) => return passed(does("closeLabel")),
            Some(Form::Card) => return passed(does("closeCard")),
            Some(Form::Adding) => return passed(does("stopAdding")),
            None if before.arranging => return taken(does("stopArranging")),
            None if before.corner => return passed(does("closeCorner")),
            None => {}
        }
    }
    let delete = key == "Delete" || key == "Backspace";
    // On the line with the focus (J37): Enter opens its form, Delete deletes it.
    if let Some(line) = place.line.as_ref().filter(|_| plain) {
        if key == "Enter" {
            return taken(json!({ "do": "editLine", "line": line }));
        }
        if delete {
            return taken(json!({ "do": "deleteLine", "line": line }));
        }
    }
    // Enter opens the card with the focus, Alt+↑ goes up a level: as the magnifier and the breadcrumb do.
    if key == "Enter"
        && plain
        && let Some((card, true)) = &place.card
    {
        return taken(json!({ "do": "openCard", "card": card }));
    }
    if key == "ArrowUp" && press.alt && !press.modified {
        return if before.up {
            taken(does("goUp"))
        } else {
            nothing
        };
    }
    // "C" places a comment (J17): that is no change, a locked workspace takes it too.
    if before.comments && plain && small == "c" {
        return passed(does("comment"));
    }
    // The other keys change the workspace.
    if before.locked {
        return nothing;
    }
    if press.modified && small == "z" {
        return taken(does(if press.shift { "redo" } else { "undo" }));
    }
    if press.modified && small == "y" {
        return taken(does("redo"));
    }
    // Viewing the past (J149): undo and redo step along the log as ever; nothing else changes it.
    if before.past {
        return nothing;
    }
    if press.modified {
        return match small.as_str() {
            _ if before.cards == 0 => nothing,
            // Copy the selection: before the browser takes the key for a bookmark.
            "d" => taken(does("duplicate")),
            // Group the selection; with only cards from outside the frame selected, say why not.
            "g" if before.groupable => taken(does("group")),
            "g" => taken(does("whyNoGroup")),
            _ => nothing,
        };
    }
    if press.alt {
        return nothing;
    }
    match small.as_str() {
        // An item of a sequence or a timing diagram, else the selected cards or the chosen line.
        "delete" | "backspace" if before.item => passed(does("deleteItem")),
        "delete" | "backspace" => passed(does("deleteSelection")),
        "a" if press.shift => passed(does("arrange")),
        "n" | "/" => taken(does("addShape")),
        _ => nothing,
    }
}

/// How far Shift and an arrow key move a card, in px of the diagram: a step of the grid.
const KEY_STEP: i32 = 20;

/// Where the keyboard is on a card. `on`: on the card itself; `last`: on its last stop of Tab;
/// `bar`: the bar is drawn over it; `playing`: a flow has the arrow keys (J13).
#[derive(Clone, Copy, Debug)]
pub struct OnCard {
    pub on: bool,
    pub last: bool,
    pub bar: bool,
    pub playing: bool,
}

/// `keyOnCard` (J174): into the bar over the card, the card moved, or on to the next card that way.
pub fn key_on_card(press: &Press, o: OnCard) -> Option<Value> {
    if press.modified || press.alt {
        return None;
    }
    if press.key == "Tab" {
        return (!press.shift && o.bar && o.last).then(|| does("bar"));
    }
    let direction = match press.key.as_str() {
        "ArrowLeft" => Direction::Left,
        "ArrowRight" => Direction::Right,
        "ArrowUp" => Direction::Up,
        "ArrowDown" => Direction::Down,
        _ => return None,
    };
    if !o.on || o.playing {
        return None;
    }
    let (name, x, y) = match direction {
        Direction::Left => ("left", -KEY_STEP, 0),
        Direction::Right => ("right", KEY_STEP, 0),
        Direction::Up => ("up", 0, -KEY_STEP),
        Direction::Down => ("down", 0, KEY_STEP),
    };
    Some(if press.shift {
        json!({ "do": "move", "by": { "x": x, "y": y } })
    } else {
        json!({ "do": "go", "direction": name })
    })
}

/// `keyOnLine`: on the line at `at` of `count`: Tab out of the canvas, Shift and Tab back to what
/// stands before the lines, the arrow keys to the next line or the one before.
pub fn key_on_line(press: &Press, at: f64, count: f64) -> Option<Value> {
    if press.modified || press.alt || at < 0.0 {
        return None;
    }
    if press.key == "Tab" {
        return Some(does(if press.shift { "back" } else { "leave" }));
    }
    let step = step_of(&press.key).filter(|_| !press.shift)?;
    let to = js_max(0.0, js_min(count - 1.0, at + step as f64));
    Some(json!({ "do": "line", "to": to }))
}

/// `lineToEnter`: the line the keyboard comes to: the one left `last`, while it is there; else,
/// coming from before the lines (`forward`), the first, from behind them the last.
pub fn line_to_enter(lines: &[String], last: Option<&str>, forward: bool) -> Option<usize> {
    lines
        .iter()
        .position(|line| Some(line.as_str()) == last)
        .or_else(|| {
            let end = lines.len().checked_sub(1)?;
            Some(if forward { 0 } else { end })
        })
}

/// `keyInBar`: in the bar over a card, not in a menu of it: on to the lines, back to its card, or
/// along its buttons (`along_toolbar`).
pub fn key_in_bar(press: &Press) -> Option<&'static str> {
    if press.modified || press.alt {
        return None;
    }
    Some(match (press.key.as_str(), press.shift) {
        ("Tab", true) => "card",
        ("Tab", false) => "lines",
        _ => "along",
    })
}
