//! The signs of UML and SysML as the canvas draws them, from apps/web's `components/canvas/`: the
//! ends of a UML relationship (`umlEnds.ts`) and of a SysML one with the flows it carries
//! (`sysmlEnds.ts`), the lollipops and sockets of interfaces and an assembly's ball and socket
//! (`componentNodes.ts`), the control nodes of an activity (`activityNodes.ts`), the arrows of a
//! SysML port (`sysmlInterconnection.ts`) and the small signs of the key.

use serde_json::Value;

use crate::js::{hypot, number_string};
use crate::model::Point;
use crate::scene::geometry::{js_max, js_min};
use crate::uml::Side;

use super::tenth;

/// `r`: a number rounded to tenths, printed as JavaScript prints it.
fn r(value: f64) -> String {
    number_string(tenth(value))
}

/// `at`: a point `along` back from `p` the way `d` runs, and `across` to its side.
fn at(p: Point, d: Point, along: f64, across: f64) -> Point {
    Point {
        x: p.x - d.x * along - d.y * across,
        y: p.y - d.y * along + d.x * across,
    }
}

/// `path`: a polyline through the points, closed or not.
fn path(points: &[Point], closed: bool) -> String {
    let said: Vec<String> = points
        .iter()
        .map(|p| format!("{} {}", r(p.x), r(p.y)))
        .collect();
    format!("M {}{}", said.join(" L "), if closed { " Z" } else { "" })
}

/// `Math.hypot(...) || 1`.
fn length_or_one(x: f64, y: f64) -> f64 {
    match hypot(x, y) {
        l if l == 0.0 || l.is_nan() => 1.0,
        l => l,
    }
}

fn text<'v>(value: &'v Value, key: &str) -> Option<&'v str> {
    value.get(key).and_then(Value::as_str)
}

/// Truthy, as JavaScript reads a value.
pub(crate) fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|n| n != 0.0 && !n.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// `CONNECTION_KEYWORD[metaclass] !== undefined`: a relationship UML writes with a keyword.
pub(crate) fn has_connection_keyword(metaclass: Option<&str>) -> bool {
    matches!(
        metaclass,
        Some(
            "Include"
                | "Extend"
                | "Manifestation"
                | "Deployment"
                | "PackageImport"
                | "PackageMerge"
                | "ProfileApplication"
        )
    )
}

/// A text beside the end of a line: what it says, where, which point of it that is.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct EndText {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub anchor: &'static str,
}

/// `DrawnEnd` and `DrawnSysmlEnd`: an end's mark, its path, how it is filled, what goes with it.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct DrawnEnd {
    pub mark: &'static str,
    pub path: Option<String>,
    /// `hollow` or `filled`.
    pub fill: Option<&'static str>,
    /// A SysML feature typing's two dots, a redefinition's bar.
    pub extra: Option<String>,
    pub texts: Vec<EndText>,
}

/// `endMark`: the mark at one end of a UML relationship.
fn uml_end_mark(uml: &Value, source: bool) -> &'static str {
    let metaclass = text(uml, "metaclass");
    if !source && matches!(metaclass, Some("Generalization" | "Realization")) {
        return "triangle";
    }
    if !source
        && (matches!(metaclass, Some("Dependency" | "Transition"))
            || has_connection_keyword(metaclass))
    {
        return "arrow";
    }
    if !source && metaclass == Some("Extension") {
        return "filled-triangle";
    }
    if matches!(metaclass, Some("ControlFlow" | "ObjectFlow")) {
        return if !source {
            "arrow"
        } else if truthy(uml.get("interrupting")) {
            "lightning"
        } else {
            "none"
        };
    }
    if metaclass == Some("Connector") {
        return if !source && text(uml, "kind") == Some("delegation") {
            "arrow"
        } else {
            "none"
        };
    }
    if metaclass != Some("Association") {
        return "none";
    }
    let end = uml.get(if source { "source" } else { "target" });
    let aggregation = end.and_then(|e| e.get("aggregation"));
    let navigable = end.and_then(|e| e.get("navigable"));
    if aggregation.and_then(Value::as_str) == Some("composite") {
        "filled-diamond"
    } else if aggregation.and_then(Value::as_str) == Some("shared") {
        "hollow-diamond"
    } else if navigable == Some(&Value::Bool(true)) {
        "arrow"
    } else if navigable == Some(&Value::Bool(false)) {
        "cross"
    } else {
        "none"
    }
}

/// `umlDashed`: a relationship drawn dashed for what it is in UML.
pub(crate) fn uml_dashed(uml: Option<&Value>) -> bool {
    let Some(uml) = uml else {
        return false;
    };
    let metaclass = text(uml, "metaclass");
    matches!(metaclass, Some("Realization" | "Dependency" | "ObjectFlow"))
        || has_connection_keyword(metaclass)
}

/// The two ends of a line along its points: source and target, the tip and the way into it.
fn ends_of(points: &[Point]) -> [(bool, Point, Point); 2] {
    let last = points.len() - 1;
    let tip_of = |tip: Point, before: Point| {
        let length = length_or_one(tip.x - before.x, tip.y - before.y);
        Point {
            x: (tip.x - before.x) / length,
            y: (tip.y - before.y) / length,
        }
    };
    [
        (true, points[0], tip_of(points[0], points[1])),
        (false, points[last], tip_of(points[last], points[last - 1])),
    ]
}

/// `umlEnds`: the ends of a UML relationship drawn along these points, from source to target.
pub(crate) fn uml_ends(uml: &Value, points: &[Point]) -> Vec<DrawnEnd> {
    if points.len() < 2 {
        return Vec::new();
    }
    ends_of(points)
        .into_iter()
        .map(|(source, tip, d)| {
            let mark = uml_end_mark(uml, source);
            let mut drawn = DrawnEnd {
                mark,
                path: None,
                fill: None,
                extra: None,
                texts: Vec::new(),
            };
            match mark {
                "triangle" | "filled-triangle" => {
                    drawn.path = Some(path(
                        &[tip, at(tip, d, 14.0, 8.0), at(tip, d, 14.0, -8.0)],
                        true,
                    ));
                    drawn.fill = Some(if mark == "triangle" {
                        "hollow"
                    } else {
                        "filled"
                    });
                }
                "hollow-diamond" | "filled-diamond" => {
                    drawn.path = Some(path(
                        &[
                            tip,
                            at(tip, d, 9.0, 5.5),
                            at(tip, d, 18.0, 0.0),
                            at(tip, d, 9.0, -5.5),
                        ],
                        true,
                    ));
                    drawn.fill = Some(if mark == "filled-diamond" {
                        "filled"
                    } else {
                        "hollow"
                    });
                }
                "arrow" => {
                    drawn.path = Some(path(
                        &[at(tip, d, 11.0, 6.0), tip, at(tip, d, 11.0, -6.0)],
                        false,
                    ));
                }
                "cross" => {
                    drawn.path = Some(format!(
                        "{} {}",
                        path(&[at(tip, d, 8.0, 4.0), at(tip, d, 16.0, -4.0)], false),
                        path(&[at(tip, d, 8.0, -4.0), at(tip, d, 16.0, 4.0)], false)
                    ));
                }
                "lightning" => {
                    drawn.path = Some(path(
                        &[
                            at(tip, d, 10.0, 0.0),
                            at(tip, d, 16.0, 6.0),
                            at(tip, d, 20.0, -6.0),
                            at(tip, d, 26.0, 0.0),
                        ],
                        false,
                    ));
                }
                _ => {}
            }
            // Beside the end, clear of its mark: the multiplicity on one side, the role on the other.
            let end = uml.get(if source { "source" } else { "target" });
            let room = if mark == "none" { 12.0 } else { 26.0 };
            let mut beside = |said: Option<String>, way: f64| {
                let Some(said) = said.filter(|s| !s.is_empty()) else {
                    return;
                };
                let place = at(tip, d, room, 9.0 * way);
                let across = Point {
                    x: -d.y * way,
                    y: d.x * way,
                };
                let anchor = if across.x.abs() < 0.5 {
                    "middle"
                } else if across.x > 0.0 {
                    "start"
                } else {
                    "end"
                };
                let lift = if across.y.abs() > 0.5 {
                    4.0 * across.y.signum()
                } else {
                    0.0
                };
                drawn.texts.push(EndText {
                    text: said,
                    x: tenth(place.x),
                    y: tenth(place.y + lift),
                    anchor,
                });
            };
            let said = |key: &str| {
                end.and_then(|e| e.get(key))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            };
            beside(said("multiplicity"), 1.0);
            beside(said("role"), -1.0);
            // A flow's guard, in brackets, beside where it leaves (J106).
            if source && truthy(uml.get("guard")) {
                beside(Some(format!("[{}]", text(uml, "guard").unwrap_or(""))), 1.0);
            }
            drawn
        })
        .collect()
}

/// `isInterconnectionFlow`: a flow or a succession flow.
fn is_interconnection_flow(metaclass: Option<&str>) -> bool {
    matches!(metaclass, Some("FlowUsage" | "SuccessionFlowUsage"))
}

/// `sysmlEndMark`: the mark at one end of a SysML relationship.
fn sysml_end_mark(sysml: &Value, source: bool) -> &'static str {
    let metaclass = text(sysml, "metaclass");
    if metaclass == Some("FeatureMembership") {
        return if source { "filled-diamond" } else { "none" };
    }
    if source {
        return "none";
    }
    match metaclass {
        Some("Specialization" | "Subsetting") => "triangle",
        Some("FeatureTyping") => "typing",
        Some("Redefinition") => "redefinition",
        Some(
            "Dependency"
            | "Satisfy"
            | "Verify"
            | "Derivation"
            | "Refinement"
            | "Require"
            | "Assume"
            | "Succession"
            | "Transition"
            | "Include"
            | "AllocationUsage"
            | "AllocationDefinition",
        ) => "arrow",
        other if is_interconnection_flow(other) => "filled-arrow",
        _ => "none",
    }
}

/// `sysmlDashed`: a SysML relationship drawn dashed for what it is.
pub(crate) fn sysml_dashed(sysml: Option<&Value>) -> bool {
    matches!(
        sysml.and_then(|s| text(s, "metaclass")),
        Some(
            "Dependency"
                | "Satisfy"
                | "Verify"
                | "Derivation"
                | "Refinement"
                | "Require"
                | "Assume"
                | "SuccessionFlowUsage"
                | "Include"
                | "AllocationUsage"
                | "AllocationDefinition"
        )
    )
}

/// `dot`: a small filled dot, as a path.
fn dot(centre: Point) -> String {
    let radius = 1.6;
    format!(
        "M {} {} a {radius} {radius} 0 1 0 {} 0 a {radius} {radius} 0 1 0 {} 0",
        r(centre.x - radius),
        r(centre.y),
        r(2.0 * radius),
        r(-2.0 * radius)
    )
}

/// `sysmlEnds`: the ends of a SysML relationship drawn along these points.
pub(crate) fn sysml_ends(sysml: &Value, points: &[Point]) -> Vec<DrawnEnd> {
    if points.len() < 2 {
        return Vec::new();
    }
    ends_of(points)
        .into_iter()
        .map(|(source, tip, d)| {
            let mark = sysml_end_mark(sysml, source);
            let mut drawn = DrawnEnd {
                mark,
                path: None,
                fill: None,
                extra: None,
                texts: Vec::new(),
            };
            if matches!(mark, "triangle" | "typing" | "redefinition") {
                drawn.path = Some(path(
                    &[tip, at(tip, d, 14.0, 8.0), at(tip, d, 14.0, -8.0)],
                    true,
                ));
                drawn.fill = Some("hollow");
            }
            if mark == "typing" {
                drawn.extra = Some(format!(
                    "{} {}",
                    dot(at(tip, d, 19.0, 5.0)),
                    dot(at(tip, d, 19.0, -5.0))
                ));
            }
            if mark == "redefinition" {
                drawn.extra = Some(path(
                    &[at(tip, d, 18.0, 8.0), at(tip, d, 18.0, -8.0)],
                    false,
                ));
            }
            if mark == "filled-diamond" {
                drawn.path = Some(path(
                    &[
                        tip,
                        at(tip, d, 9.0, 5.5),
                        at(tip, d, 18.0, 0.0),
                        at(tip, d, 9.0, -5.5),
                    ],
                    true,
                ));
                drawn.fill = Some("filled");
            }
            if mark == "arrow" {
                drawn.path = Some(path(
                    &[at(tip, d, 11.0, 6.0), tip, at(tip, d, 11.0, -6.0)],
                    false,
                ));
            }
            if mark == "filled-arrow" {
                drawn.path = Some(path(
                    &[tip, at(tip, d, 12.0, 6.0), at(tip, d, 12.0, -6.0)],
                    true,
                ));
                drawn.fill = Some("filled");
            }
            drawn
        })
        .collect()
}

/// `DrawnSysmlFlow`: a flow or a message a connection carries, as drawn on its line.
pub(crate) struct DrawnFlow {
    pub kind: String,
    pub direction: &'static str,
    pub path: String,
}

/// `sysmlFlowMarks`: the flows and messages a connection carries, a small filled arrow each,
/// around a third of the way along it from its source, 18 apart.
pub(crate) fn sysml_flow_marks(sysml: &Value, points: &[Point]) -> Vec<DrawnFlow> {
    let flows: &[Value] = sysml
        .get("flows")
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice);
    if flows.is_empty() || points.len() < 2 {
        return Vec::new();
    }
    let pieces: Vec<(Point, Point, f64)> = points
        .windows(2)
        .map(|pair| {
            (
                pair[0],
                pair[1],
                hypot(pair[1].x - pair[0].x, pair[1].y - pair[0].y),
            )
        })
        .collect();
    let total = pieces.iter().fold(0.0, |sum, piece| sum + piece.2);
    let along = |distance: f64| -> (Point, Point) {
        let mut left = js_max(0.0, js_min(total, distance));
        for (i, (from, to, length)) in pieces.iter().enumerate() {
            if left <= *length || i == pieces.len() - 1 {
                let length = if *length == 0.0 || length.is_nan() {
                    1.0
                } else {
                    *length
                };
                let d = Point {
                    x: (to.x - from.x) / length,
                    y: (to.y - from.y) / length,
                };
                return (
                    Point {
                        x: from.x + d.x * left,
                        y: from.y + d.y * left,
                    },
                    d,
                );
            }
            left -= length;
        }
        (points[0], Point { x: 1.0, y: 0.0 })
    };
    let start = total / 3.0 - ((flows.len() as f64 - 1.0) * 18.0) / 2.0;
    flows
        .iter()
        .enumerate()
        .map(|(index, flow)| {
            let (centre, d) = along(start + index as f64 * 18.0);
            let reversed = truthy(flow.get("isReversed"));
            let way = if reversed {
                Point { x: -d.x, y: -d.y }
            } else {
                d
            };
            let tip = Point {
                x: centre.x + way.x * 5.0,
                y: centre.y + way.y * 5.0,
            };
            DrawnFlow {
                kind: crate::js::value_string(flow.get("kind").unwrap_or(&Value::Null)),
                direction: if reversed { "back" } else { "forward" },
                path: path(
                    &[tip, at(tip, way, 10.0, 5.0), at(tip, way, 10.0, -5.0)],
                    true,
                ),
            }
        })
        .collect()
}

/// `InterfaceSign`: an interface drawn out of a card, in the card's own coordinates.
pub(crate) struct InterfaceSign {
    pub name: String,
    pub provided: bool,
    pub stalk: String,
    pub ball: Option<(f64, f64, f64)>,
    pub socket: Option<String>,
    pub label: EndText,
}

const STALK: f64 = 22.0;
const BALL: f64 = 5.0;
const SOCKET: f64 = 8.0;
const STEP: f64 = 26.0;
const FIRST: f64 = 28.0;

fn outwards(side: Side) -> Point {
    match side {
        Side::Right => Point { x: 1.0, y: 0.0 },
        Side::Left => Point { x: -1.0, y: 0.0 },
        Side::Top => Point { x: 0.0, y: -1.0 },
        Side::Bottom => Point { x: 0.0, y: 1.0 },
    }
}

/// `halfCircle`: a half circle around a middle, open towards `open`: what holds a ball.
fn half_circle(middle: Point, open: Point, radius: f64) -> String {
    let points: Vec<String> = (0..=8)
        .map(|step| {
            let angle =
                -std::f64::consts::PI / 2.0 + (std::f64::consts::PI * f64::from(step)) / 8.0;
            let back = libm::cos(angle);
            let across = libm::sin(angle);
            let x = middle.x - open.x * radius * back - open.y * radius * across;
            let y = middle.y - open.y * radius * back + open.x * radius * across;
            format!("{} {}", r(x), r(y))
        })
        .collect();
    format!("M {}", points.join(" L "))
}

/// `sign`: one interface out of a point of a card's border, outwards.
fn interface_sign(name: &str, provided: bool, from: Point, out: Point) -> InterfaceSign {
    let middle = Point {
        x: from.x + out.x * STALK,
        y: from.y + out.y * STALK,
    };
    let room = if provided { BALL } else { SOCKET };
    let end = Point {
        x: middle.x - out.x * room,
        y: middle.y - out.y * room,
    };
    let beyond = Point {
        x: middle.x + out.x * (SOCKET + 4.0),
        y: middle.y + out.y * (SOCKET + 4.0),
    };
    let anchor = if out.x > 0.0 {
        "start"
    } else if out.x < 0.0 {
        "end"
    } else {
        "middle"
    };
    let lift = if out.y > 0.0 {
        6.0
    } else if out.y < 0.0 {
        -2.0
    } else {
        0.0
    };
    InterfaceSign {
        name: name.to_string(),
        provided,
        stalk: format!("M {} {} L {} {}", r(from.x), r(from.y), r(end.x), r(end.y)),
        ball: provided.then(|| (tenth(middle.x), tenth(middle.y), BALL)),
        socket: (!provided).then(|| half_circle(middle, out, SOCKET)),
        label: EndText {
            text: name.to_string(),
            x: tenth(beyond.x),
            y: tenth(beyond.y + lift),
            anchor,
        },
    }
}

/// The names of a list of the model, as JavaScript writes each in a template.
fn names(list: Option<&Value>) -> Vec<String> {
    list.and_then(Value::as_array)
        .map(|items| items.iter().map(crate::js::value_string).collect())
        .unwrap_or_default()
}

/// `interfaceSigns`: the interfaces a card provides and requires as they are drawn out of it. A
/// port's (`side`) all out of the side away from its box, around its middle; any other card's
/// provided ones out of its right, required ones out of its left, one under the other.
pub(crate) fn interface_signs(
    width: f64,
    height: f64,
    uml: &Value,
    side: Option<Side>,
) -> Vec<InterfaceSign> {
    let mut all: Vec<(String, bool)> = names(uml.get("provided"))
        .into_iter()
        .map(|name| (name, true))
        .collect();
    all.extend(
        names(uml.get("required"))
            .into_iter()
            .map(|name| (name, false)),
    );
    if let Some(side) = side {
        let out = outwards(side);
        let middle = Point {
            x: width / 2.0 + (out.x * width) / 2.0,
            y: height / 2.0 + (out.y * height) / 2.0,
        };
        let count = all.len() as f64;
        return all
            .iter()
            .enumerate()
            .map(|(at, (name, provided))| {
                let shift = (at as f64 - (count - 1.0) / 2.0) * STEP;
                interface_sign(
                    name,
                    *provided,
                    Point {
                        x: middle.x + out.y.abs() * shift,
                        y: middle.y + out.x.abs() * shift,
                    },
                    out,
                )
            })
            .collect();
    }
    let column = |provided: bool, x: f64, out: Point| -> Vec<InterfaceSign> {
        all.iter()
            .filter(|(_, way)| *way == provided)
            .enumerate()
            .map(|(at, (name, _))| {
                interface_sign(
                    name,
                    provided,
                    Point {
                        x,
                        y: js_min(FIRST + at as f64 * STEP, height - 6.0),
                    },
                    out,
                )
            })
            .collect()
    };
    let mut signs = column(true, width, outwards(Side::Right));
    signs.extend(column(false, 0.0, outwards(Side::Left)));
    signs
}

/// `pointAlong`: the point at a part of a line's length, and the way the line runs there.
fn point_along(points: &[Point], part: f64) -> (Point, Point) {
    let lengths: Vec<f64> = points
        .windows(2)
        .map(|pair| hypot(pair[1].x - pair[0].x, pair[1].y - pair[0].y))
        .collect();
    let mut left = lengths.iter().fold(0.0, |sum, length| sum + length) * part;
    for (i, &length) in lengths.iter().enumerate() {
        if left > length && i < lengths.len() - 1 {
            left -= length;
            continue;
        }
        let (a, b) = (points[i], points[i + 1]);
        let d = if length == 0.0 {
            Point { x: 1.0, y: 0.0 }
        } else {
            Point {
                x: (b.x - a.x) / length,
                y: (b.y - a.y) / length,
            }
        };
        let gone = js_min(left, length);
        return (
            Point {
                x: a.x + d.x * gone,
                y: a.y + d.y * gone,
            },
            d,
        );
    }
    (points[0], Point { x: 1.0, y: 0.0 })
}

/// A box a label takes.
#[derive(Clone, Copy, Debug)]
pub(crate) struct LabelBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// `assemblySign`: the ball and the socket of an assembly connector on its line, in its middle or
/// the first place along it clear of its label. The ball's middle and radius, the socket's path.
pub(crate) fn assembly_sign(
    points: &[Point],
    clear: Option<LabelBox>,
) -> Option<((f64, f64, f64), String)> {
    if points.len() < 2 {
        return None;
    }
    let room = SOCKET + 2.0;
    let free = |at: Point| match clear {
        None => true,
        Some(c) => {
            at.x + room < c.x
                || at.x - room > c.x + c.width
                || at.y + room < c.y
                || at.y - room > c.y + c.height
        }
    };
    let places: Vec<(Point, Point)> = [0.5, 0.35, 0.65, 0.2, 0.8]
        .into_iter()
        .map(|part| point_along(points, part))
        .collect();
    let (at, d) = places
        .iter()
        .find(|place| free(place.0))
        .copied()
        .unwrap_or(places[0]);
    Some(((tenth(at.x), tenth(at.y), BALL), half_circle(at, d, SOCKET)))
}

/// `SignPart`: a part of a sign, filled with the line's colour (`line`), the canvas's, or not.
pub(crate) type SignPart = (String, &'static str);

/// `circle` of activityNodes.ts.
fn activity_circle(cx: f64, cy: f64, radius: f64) -> String {
    format!(
        "M{} {}A{} {} 0 1 1 {} {}A{} {} 0 1 1 {} {}Z",
        r(cx - radius),
        r(cy),
        r(radius),
        r(radius),
        r(cx + radius),
        r(cy),
        r(radius),
        r(radius),
        r(cx - radius),
        r(cy)
    )
}

/// `activitySign`: the sign of a control node in a card `w` wide and `h` high.
pub(crate) fn activity_sign(node: &str, w: f64, h: f64) -> Vec<SignPart> {
    let (cx, cy, radius) = (w / 2.0, h / 2.0, js_min(w, h) / 2.0 - 1.0);
    match node {
        "InitialNode" => vec![(activity_circle(cx, cy, radius), "line")],
        "ActivityFinalNode" => vec![
            (activity_circle(cx, cy, radius), "canvas"),
            (activity_circle(cx, cy, radius * 0.6), "line"),
        ],
        "FlowFinalNode" => {
            let d = radius * std::f64::consts::FRAC_1_SQRT_2;
            vec![
                (activity_circle(cx, cy, radius), "canvas"),
                (
                    format!(
                        "M{} {}L{} {}M{} {}L{} {}",
                        r(cx - d),
                        r(cy - d),
                        r(cx + d),
                        r(cy + d),
                        r(cx + d),
                        r(cy - d),
                        r(cx - d),
                        r(cy + d)
                    ),
                    "none",
                ),
            ]
        }
        "DecisionNode" | "MergeNode" => vec![(
            format!(
                "M{} 1L{} {}L{} {}L1 {}Z",
                r(w / 2.0),
                r(w - 1.0),
                r(h / 2.0),
                r(w / 2.0),
                r(h - 1.0),
                r(h / 2.0)
            ),
            "canvas",
        )],
        "ForkNode" | "JoinNode" => vec![(
            format!("M0 {}H{}V{}H0Z", r(h / 2.0 - 6.0), r(w), r(h / 2.0 + 6.0)),
            "line",
        )],
        _ => Vec::new(),
    }
}

/// `activityKeyParts`: a node of an activity as the key draws it, in a box 20 wide and 14 high.
pub(crate) fn activity_key_parts(node: &str) -> Vec<SignPart> {
    const ACTION: &str =
        "M5 1H15A4 4 0 0 1 19 5V9A4 4 0 0 1 15 13H5A4 4 0 0 1 1 9V5A4 4 0 0 1 5 1Z";
    match node {
        "Action" => vec![(ACTION.into(), "none")],
        "CallBehaviorAction" => vec![
            (ACTION.into(), "none"),
            ("M13 6V11M10.5 11V8.5H15.5V11".into(), "none"),
        ],
        "ObjectNode" => vec![("M1 1H19V13H1Z".into(), "none")],
        "ForkNode" | "JoinNode" => vec![("M1 5H19V9H1Z".into(), "line")],
        _ => activity_sign(node, 20.0, 14.0),
    }
}

/// `structureKeyParts`: a sign of a component diagram or a composite structure, for the key.
pub(crate) fn structure_key_parts(sign: &str) -> Vec<SignPart> {
    let parts: &[(&str, &'static str)] = match sign {
        "component" => &[
            ("M1 1H19V13H1Z", "none"),
            (
                "M12 3.5H17V9.5H12ZM10.5 4.5H13V5.8H10.5ZM10.5 7H13V8.3H10.5Z",
                "none",
            ),
        ],
        "part" => &[("M1 1H19V13H1Z", "none"), ("M4 5H16M4 9H12", "none")],
        "port" => &[("M1 4H11V13H1Z", "none"), ("M7 1.5H12.5V7H7Z", "canvas")],
        "provided" => &[
            ("M1 7H10", "none"),
            ("M10 7A4 4 0 1 0 18 7A4 4 0 1 0 10 7Z", "canvas"),
        ],
        "required" => &[
            ("M1 7H11", "none"),
            ("M17 1.5A5.5 5.5 0 0 0 17 12.5", "none"),
        ],
        "assembly" => &[
            ("M0 7H20", "none"),
            ("M10 2A5 5 0 0 0 10 12", "none"),
            ("M9.5 7A3 3 0 1 0 15.5 7A3 3 0 1 0 9.5 7Z", "canvas"),
        ],
        "delegation" => &[("M0 7H19", "none"), ("M14 3.5L19 7L14 10.5", "none")],
        "connector" => &[("M0 7H20", "none")],
        _ => &[],
    };
    parts
        .iter()
        .map(|(d, fill)| (d.to_string(), *fill))
        .collect()
}

/// `interactionNodeKeyParts`: a node of an interaction overview as the key draws it.
pub(crate) fn interaction_node_key_parts(node: &str) -> Vec<&'static str> {
    let mut parts = vec!["M1 1H19V13H1Z", "M1 6H7L9 4V1"];
    if node == "Interaction" {
        parts.push("M11 7H17M11 10H17");
    }
    parts
}

/// `sysmlKeyParts`: a SysML entry's sign as paths in a box 20 wide and 14 high: the path, whether
/// it is filled with the line's colour, whether it is dashed.
pub(crate) fn sysml_key_parts(look: &str) -> Vec<(&'static str, &'static str, bool)> {
    const USAGE: &str = "M5 1H15A4 4 0 0 1 19 5V9A4 4 0 0 1 15 13H5A4 4 0 0 1 1 9V5A4 4 0 0 1 5 1Z";
    const TRIANGLE: (&str, &str, bool) = ("M19 7L13 3V11Z", "none", false);
    match look {
        "definition" => vec![("M1 1H19V13H1Z", "none", false)],
        "subject" => vec![
            ("M0.5 0.5H19.5V13.5H0.5Z", "none", false),
            ("M2 3H8", "none", false),
            (
                "M7 5.5H17A2 2 0 0 1 19 7.5V10A2 2 0 0 1 17 12H7A2 2 0 0 1 5 10V7.5A2 2 0 0 1 7 5.5Z",
                "none",
                false,
            ),
        ],
        "actor" => vec![
            (
                "M8.5 2.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0",
                "none",
                false,
            ),
            ("M10 4V9M6 6H14M10 9L7 13M10 9L13 13", "none", false),
        ],
        "inherited" => vec![(USAGE, "none", false), ("M7 9L10 5L13 9", "none", false)],
        "usage" => vec![(USAGE, "none", false)],
        "direction" => vec![
            ("M0 7H5M15 7H20M5 2H15V12H5Z", "none", false),
            ("M13 7L8 4V10Z", "line", false),
        ],
        "Specialization" | "Subsetting" => vec![("M0 7H13", "none", false), TRIANGLE],
        "FeatureTyping" => vec![
            ("M0 7H13", "none", false),
            TRIANGLE,
            (
                "M9.6 4a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M9.6 10a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
                "line",
                false,
            ),
        ],
        "Redefinition" => vec![
            ("M0 7H13", "none", false),
            TRIANGLE,
            ("M10 3V11", "none", false),
        ],
        "Dependency"
        | "Satisfy"
        | "Verify"
        | "Derivation"
        | "Refinement"
        | "Require"
        | "Assume"
        | "Include"
        | "AllocationUsage"
        | "AllocationDefinition" => vec![
            ("M0 7H19", "none", true),
            ("M14 3.5L19 7L14 10.5", "none", false),
        ],
        "FeatureMembership" => vec![
            ("M9 7H20", "none", false),
            ("M1 7L5 4L9 7L5 10Z", "line", false),
        ],
        "Succession" | "Transition" => vec![
            ("M0 7H19", "none", false),
            ("M14 3.5L19 7L14 10.5", "none", false),
        ],
        "FlowUsage" => vec![
            ("M0 7H13", "none", false),
            ("M19 7L13 3.5V10.5Z", "line", false),
        ],
        "SuccessionFlowUsage" => vec![
            ("M0 7H13", "none", true),
            ("M19 7L13 3.5V10.5Z", "line", false),
        ],
        "BindingConnectorAsUsage" => vec![
            ("M0 7H7M13 7H20", "none", false),
            ("M8 5H12M8 9H12", "none", false),
        ],
        _ => vec![("M0 7H20", "none", false)],
    }
}

/// Where an arrow points, on the screen (`Heading`).
pub(crate) fn port_arrows(direction: Option<&str>, side: Option<Side>) -> Vec<&'static str> {
    let Some(direction) = direction else {
        return Vec::new();
    };
    let inward = match side.unwrap_or(Side::Left) {
        Side::Left => "right",
        Side::Right => "left",
        Side::Top => "down",
        Side::Bottom => "up",
    };
    let turned = match inward {
        "left" => "right",
        "right" => "left",
        "up" => "down",
        _ => "up",
    };
    match direction {
        "in" => vec![inward],
        "out" => vec![turned],
        _ => vec![inward, turned],
    }
}

/// `portArrowPath`: an arrow head in a square `size` wide, a small filled triangle pointing that way.
pub(crate) fn port_arrow_path(heading: &str, size: f64) -> String {
    let (c, h) = (size / 2.0, size * 0.28);
    let (tip, back, back2) = match heading {
        "right" => ((c + h, c), (c - h, c - h), (c - h, c + h)),
        "left" => ((c - h, c), (c + h, c - h), (c + h, c + h)),
        "down" => ((c, c + h), (c - h, c - h), (c + h, c - h)),
        _ => ((c, c - h), (c - h, c + h), (c + h, c + h)),
    };
    // No offset: `x + 0`, `y + 0`.
    let at = |(x, y): (f64, f64)| format!("{} {}", r(x + 0.0), r(y + 0.0));
    format!("M {} L {} L {} Z", at(tip), at(back), at(back2))
}
