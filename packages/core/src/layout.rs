//! The layout engine (`packages/layout`, crate `tidy-layout`, MPL-2.0) linked into the core: where
//! a card goes (`snap`), how the lines run (`route`), where all cards go (`arrange`). None of the
//! engine's code is here: this asks its public `api`, with two things of our own around it.
//!
//! A number is given to it as its own WebAssembly module would have read it (`as_read`), so the two
//! answer alike to the last bit. And what the engine cannot be asked safely is not asked: a panic
//! or an endless loop in the core takes every session with it, where in a worker of the web app it
//! takes one answer. The bounds lie well above what a diagram has; beyond them the answer is
//! `Failed::Beyond`, before the engine is called.

use serde_json::json;
use tidy_layout::api::{
    self, ArrangeRequest, ArrangeResponse, Card, Connection, RouteRequest, RouteResponse,
    SnapRequest, SnapResponse,
};

/// As many cards as are arranged or routed at once. The time of an arrange grows faster than the
/// square of them: 60 cards took the engine half a minute (2026-12-22), 100 some minutes, and the
/// core answers nothing else meanwhile. The largest example has 22.
pub const MOST_CARDS: usize = 100;
/// As many lines at once.
pub const MOST_LINES: usize = 500;
/// How far from the middle of the canvas a card may stand: ten times as far as a tool places one. The
/// engine steps along its lines by 4 (`clear_labels`, `make_room`), and from 2^55 on such a step
/// changes nothing: it would never come to the end.
pub const FURTHEST: f64 = 10_000_000.0;
/// How wide and high a diagram may be to be routed: `make_room` keeps every place of a label along
/// its line, some 85 bytes a pixel, so a line as long as this takes 85 MB at most.
pub const WIDEST: f64 = 1_000_000.0;
/// How long the longer sides of all cards may be together to be arranged: the engine sets groups of
/// cards aside by 100,000 while it packs them (`pack`, `AWAY`), and takes them for out of the way.
pub const LONGEST: f64 = 100_000.0;
/// How large a label may be, each way.
pub const LONGEST_LABEL: f64 = 10_000.0;
/// How many cells of the engine's grid one card may cover: it looks at each of them for each place
/// it tries (`fill_placement_points`). A cell is about a card, or half as large again as the
/// smallest side where the cards differ much.
pub const MOST_CELLS: f64 = 40_000.0;

/// Why the engine gave no answer.
#[derive(Clone, Debug, PartialEq)]
pub enum Failed {
    /// What the engine said: it throws this in the web app (`LayoutEngineError`).
    Said(String),
    /// It was not asked, and why.
    Beyond(String),
}

/// A number as the engine's own module reads it from the JSON the web app sends: its shortest
/// digits as a whole number, divided by a power of ten (`serde_json` without `float_roundtrip`),
/// which can land one step beside it; and no negative zero.
fn as_read(n: f64) -> f64 {
    if !n.is_finite() || n.fract() == 0.0 {
        return n + 0.0;
    }
    let text = format!("{:e}", n.abs());
    let (digits, exponent) = text
        .split_once('e')
        .expect("a number in digits and a power");
    let after = digits.find('.').map_or(0, |dot| digits.len() - dot - 1);
    let whole: u64 = (digits.replace('.', "").parse()).expect("17 digits at most");
    let exponent: i32 = exponent.parse().expect("a whole power");
    let mut down = after as i32 - exponent;
    let mut read = whole as f64;
    while down > 308 {
        read /= 1e308;
        down -= 308;
    }
    let power: f64 = format!("1e{down}").parse().expect("a power of ten");
    (read / power).copysign(n)
}

fn read_cards(cards: &mut [Card]) {
    for card in cards {
        for n in [&mut card.x, &mut card.y, &mut card.width, &mut card.height] {
            *n = as_read(*n);
        }
    }
}

fn read_lines(lines: &mut [Connection]) {
    for label in lines.iter_mut().filter_map(|line| line.label.as_mut()) {
        label.width = as_read(label.width);
        label.height = as_read(label.height);
    }
}

fn beyond<T>(why: String) -> Result<T, Failed> {
    Err(Failed::Beyond(why))
}

/// Whether every card stands where the engine can tell places apart.
fn near(cards: &[Card]) -> Result<(), Failed> {
    let far = |n: f64| n.abs() > FURTHEST;
    match cards.iter().find(|card| far(card.x) || far(card.y)) {
        Some(card) => beyond(format!(
            "a card {FURTHEST} px or more from the middle of the canvas, too far out for the layout engine: {}, {}",
            card.x, card.y
        )),
        None => Ok(()),
    }
}

fn few(cards: &[Card], lines: &[Connection]) -> Result<(), Failed> {
    if cards.len() > MOST_CARDS {
        return beyond(format!(
            "{} cards for the layout engine at once: the core asks it for {MOST_CARDS} at most",
            cards.len()
        ));
    }
    if lines.len() > MOST_LINES {
        return beyond(format!(
            "{} lines for the layout engine at once: the core asks it for {MOST_LINES} at most",
            lines.len()
        ));
    }
    let long = |line: &Connection| {
        (line.label).is_some_and(|label| label.width.max(label.height) > LONGEST_LABEL)
    };
    if lines.iter().any(long) {
        return beyond(format!(
            "a label more than {LONGEST_LABEL} px long, too long for the layout engine"
        ));
    }
    Ok(())
}

/// The place nearest to the wanted one where a card keeps its gap to all others. It looks at a
/// hundred rings of the grid at most, whatever the cards are.
pub fn snap(mut request: SnapRequest) -> Result<SnapResponse, Failed> {
    near(&request.cards)?;
    read_cards(&mut request.cards);
    read_lines(&mut request.connections);
    request.wanted.x = as_read(request.wanted.x);
    request.wanted.y = as_read(request.wanted.y);
    request.cell_size = request.cell_size.map(as_read);
    if request.wanted.x.abs().max(request.wanted.y.abs()) > FURTHEST {
        return beyond(format!(
            "a place {FURTHEST} px or more from the middle of the canvas, too far out for the layout engine"
        ));
    }
    api::snap(&request).map_err(Failed::Said)
}

/// The routes of the lines around the cards, and a place for each label.
pub fn route(mut request: RouteRequest) -> Result<RouteResponse, Failed> {
    few(&request.cards, &request.connections)?;
    near(&request.cards)?;
    let span = |from: fn(&Card) -> f64, to: fn(&Card) -> f64| {
        let low = request.cards.iter().map(from).fold(f64::INFINITY, f64::min);
        let high = (request.cards.iter().map(to)).fold(f64::NEG_INFINITY, f64::max);
        high - low
    };
    let wide = span(|card| card.x, |card| card.x + card.width);
    let wide = wide.max(span(|card| card.y, |card| card.y + card.height));
    if wide > WIDEST {
        return beyond(format!(
            "a diagram {wide} px wide or high: the core has lines routed over {WIDEST} at most"
        ));
    }
    read_cards(&mut request.cards);
    read_lines(&mut request.connections);
    api::route(&request).map_err(Failed::Said)
}

/// Places for all cards.
pub fn arrange(mut request: ArrangeRequest) -> Result<ArrangeResponse, Failed> {
    few(&request.cards, &request.connections)?;
    near(&request.cards)?;
    let long: f64 = (request.cards.iter())
        .map(|card| card.width.max(card.height))
        .sum();
    if long > LONGEST {
        return beyond(format!(
            "cards {long} px long together: the core has {LONGEST} arranged at most"
        ));
    }
    let sides = request.cards.iter().map(|card| (card.width, card.height));
    let smallest = (sides.clone()).fold(f64::INFINITY, |least, (w, h)| least.min(w.min(h)));
    // `compute_cell_size`, where the cards differ much; else a card is about a cell.
    let cell = (1.5 * smallest).max(10.0);
    if sides
        .map(|(w, h)| (w / cell) * (h / cell))
        .any(|cells| cells > MOST_CELLS)
    {
        return beyond(
            "a card too large beside the smallest for the grid of the layout engine".into(),
        );
    }
    read_cards(&mut request.cards);
    read_lines(&mut request.connections);
    api::arrange(&request).map_err(Failed::Said)
}

fn answer<Request, Response>(
    input: &str,
    what: &str,
    ask: impl FnOnce(Request) -> Result<Response, Failed>,
) -> String
where
    Request: serde::de::DeserializeOwned,
    Response: serde::Serialize,
{
    // Not `from_text`: what is no request is refused in the engine's words, and this is not in the small build.
    let asked = serde_json::from_str::<Request>(input)
        .map_err(|why| Failed::Said(format!("not {what} request: {why}")));
    match asked.and_then(ask) {
        Ok(response) => serde_json::to_string(&response).expect("the answer is plain data"),
        Err(Failed::Said(error)) => json!({ "error": error }).to_string(),
        Err(Failed::Beyond(why)) => json!({ "unported": why }).to_string(),
    }
}

/// The engine's own `snap`, from and to JSON; `{unported}` beyond the bounds.
pub fn snap_json(input: &str) -> String {
    answer(input, "a snap", snap)
}

/// The engine's own `route`, from and to JSON; `{unported}` beyond the bounds.
pub fn route_json(input: &str) -> String {
    answer(input, "a route", route)
}

/// The engine's own `arrange`, from and to JSON; `{unported}` beyond the bounds.
pub fn arrange_json(input: &str) -> String {
    answer(input, "an arrange", arrange)
}
