//! The canvas's pure rules (#119, slice 5 of "The session in the core"): where a fit puts the view,
//! the card an arrow key goes to, what a selection lights and fades, where labels go far out and the
//! bar over a card, what of the diagram is in sight, which cards a press, a rubber band or a frame's
//! name takes. Ported from apps/web `components/canvas/`, each file from its own, and compared with
//! it to the last bit (`js/__tests__/canvas.spec.ts`).
//!
//! Nothing here knows a session or keeps anything: a client that has the boxes asks with them
//! (`canvas_rule`, one rule by its name, as `room_rule` has the rooms'). The camera and the selection
//! of a session work by the same functions (`session/look.rs`).

pub mod bar;
pub mod camera;
pub mod cards;
pub mod fit;
pub mod focus;
pub mod labels;

use indexmap::IndexMap;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};

use crate::frames::Rect;
use crate::model::{Point, Size};
use crate::text::Measure;
use camera::{Limits, MinimapAsked, Padding};
use fit::Camera;
use focus::Line;
use labels::Around;

/// How far to zoom: to a zoom, or by a factor of the one there is (a press on the buttons, unsaid);
/// about a point of the canvas, its middle unsaid.
#[derive(Clone, Copy, Debug, Default)]
pub struct Zoom {
    pub to: Option<f64>,
    pub by: Option<f64>,
    pub at: Option<Point>,
}

impl Zoom {
    /// The view zoomed so, within the limits.
    pub fn of(self, camera: Camera, canvas: Size, limits: Limits) -> Camera {
        let zoom = match self.to {
            Some(to) => to,
            None => camera.zoom * self.by.unwrap_or(camera::ZOOM_STEP),
        };
        let middle = Point {
            x: (0.0 + canvas.width) / 2.0,
            y: (0.0 + canvas.height) / 2.0,
        };
        camera::zoomed(camera, zoom, self.at.unwrap_or(middle), limits)
    }
}

/// What a request says beside its name. Each field is read by its own type when it is asked for,
/// not as one shape per rule: serde writes the code of every shape anew, 100 KB of it for these.
pub(crate) struct Said(Map<String, Value>);

impl Said {
    pub(crate) fn read(input: &str) -> Result<Said, String> {
        serde_json::from_str(input)
            .map(Said)
            .map_err(|why| why.to_string())
    }

    /// A field that must be there.
    pub(crate) fn of<T: DeserializeOwned>(&mut self, field: &str) -> Result<T, String> {
        let value = self
            .0
            .remove(field)
            .ok_or_else(|| format!("`{field}` is missing"))?;
        serde_json::from_value(value).map_err(|why| format!("`{field}`: {why}"))
    }

    /// A field that may be left out, or be null.
    pub(crate) fn maybe<T: DeserializeOwned>(&mut self, field: &str) -> Result<Option<T>, String> {
        match self.0.get(field) {
            None | Some(Value::Null) => Ok(None),
            Some(_) => self.of(field).map(Some),
        }
    }

    pub(crate) fn list<T: DeserializeOwned>(&mut self, field: &str) -> Result<Vec<T>, String> {
        Ok(self.maybe(field)?.unwrap_or_default())
    }

    pub(crate) fn limits(&mut self) -> Result<Limits, String> {
        Ok(Limits {
            min: self.of("min")?,
            max: self.of("max")?,
        })
    }

    pub(crate) fn zoom(&mut self) -> Result<Zoom, String> {
        Ok(Zoom {
            to: self.maybe("to")?,
            by: self.maybe("by")?,
            at: self.maybe("at")?,
        })
    }

    fn around(&mut self) -> Result<Around, String> {
        Ok(Around {
            obstacles: self.of("obstacles")?,
            room: self.of("room")?,
            font: self.of("font")?,
            within: self.maybe("within")?,
        })
    }
}

pub(crate) fn said(answer: impl Serialize) -> String {
    serde_json::to_string(&answer).expect("an answer is JSON")
}

fn or_unported(answer: Result<impl Serialize, String>) -> String {
    match answer {
        Ok(answer) => said(answer),
        Err(why) => json!({ "unported": why }).to_string(),
    }
}

/// `{op, …, widths?, forget?}` → what the rule answers (js/canvas.ts says it of each); `{needs}`
/// where it measures text and lacks the width of a run no font of the core draws; `{unported: why}`
/// for what is too large to be on a canvas; `{error}` for a request that is no rule.
pub fn rule_json(input: &str) -> String {
    ruled(input).unwrap_or_else(|why| {
        json!({ "error": format!("the request is no rule of the canvas: {why}") }).to_string()
    })
}

fn ruled(input: &str) -> Result<String, String> {
    let mut asked = Said::read(input)?;
    let widths = asked.list("widths")?;
    let forget = asked.maybe("forget")?.unwrap_or(false);
    let op: String = asked.of("op")?;
    let (answer, needs) =
        crate::text::ask::measured(&widths, forget, |measure| rule(&op, &mut asked, measure))?;
    if needs.is_empty() {
        answer
    } else {
        Ok(crate::text::ask::needs_json(needs))
    }
}

/// Of each box, what `rule` says.
fn each<T: Serialize>(boxes: Vec<Rect>, rule: impl Fn(&Rect) -> T) -> String {
    said(boxes.iter().map(rule).collect::<Vec<T>>())
}

fn rule(op: &str, o: &mut Said, measure: &Measure) -> Result<String, String> {
    Ok(match op {
        "constants" => said(json!({
            "titleRoom": fit::TITLE_ROOM,
            "toolbarHeight": fit::TOOLBAR_HEIGHT,
            "minZoom": fit::MIN_ZOOM,
            "minZoomNarrow": fit::MIN_ZOOM_NARROW,
            "maxZoom": camera::MAX_ZOOM,
            "readableZoom": fit::readable_zoom(),
            "zoomStep": camera::ZOOM_STEP,
            "said": camera::SAID,
        })),
        "bottom" => {
            let width = o.of("width")?;
            said(
                json!({ "toolbar": fit::toolbar_room(width), "covered": fit::covered_strip(width) }),
            )
        }
        "placeFit" => said(fit::place_fit(
            &o.list("cards")?,
            o.of("canvas")?,
            &o.of("room")?,
            &o.list("beyond")?,
        )),
        "viewShowing" => said(camera::view_showing(
            &o.list("cards")?,
            o.of("canvas")?,
            &o.of("room")?,
            &o.list("frames")?,
            &o.list("labels")?,
            o.maybe("drawn")?,
        )),
        "near" => said(camera::near(
            &o.list("boxes")?,
            o.of("canvas")?,
            o.of::<Padding>("padding")?,
            o.limits()?,
        )),
        "nearestThatWay" => said(cards::nearest_that_way(
            &o.of("from")?,
            &o.list("cards")?,
            o.of("direction")?,
        )),
        "rovingCard" => said(cards::roving_card(
            &o.list("cards")?,
            o.maybe::<String>("current")?.as_deref(),
        )),
        "alongToolbar" => {
            let order = cards::toolbar_order(&o.list("buttons")?);
            let to = cards::along_toolbar(&order, o.maybe("at")?, &o.of::<String>("key")?);
            said(json!({ "order": order, "to": to }))
        }
        "focusOf" => {
            let (cards, selected) = (o.list::<String>("cards")?, o.list::<String>("selected")?);
            let lines: Vec<Line> = o.list("lines")?;
            let attached: IndexMap<String, String> = o.maybe("attached")?.unwrap_or_default();
            let played: Option<Line> = o.maybe("played")?;
            said(focus::focus_of(
                cards.iter().map(String::as_str),
                &selected,
                &lines,
                &attached,
                played.as_ref(),
            ))
        }
        "leavingWith" => said(focus::leaving_with(
            &o.list("cards")?,
            &o.of::<String>("id")?,
        )),
        "movingWith" => said(focus::moving_with(
            &o.list("cards")?,
            &o.of::<String>("id")?,
        )),
        "bandTakes" => {
            let cards: Vec<cards::CardOf> = o.list("cards")?;
            said(cards::band_takes(
                cards.iter().map(|card| (card.id.as_str(), card.at())),
                o.of("band")?,
                o.of("camera")?,
            ))
        }
        "bandBox" => said(cards::band_box(
            o.of("start")?,
            o.of("to")?,
            o.of("camera")?,
        )),
        "groupTakes" => said(cards::group_takes(
            &o.list("groups")?,
            &o.of::<String>("id")?,
            &o.list("selected")?,
            o.of("besides")?,
        )),
        "pressed" => said(cards::pressed(
            &o.list("selected")?,
            &o.of::<String>("id")?,
            o.of("several")?,
        )),
        "sizes" => said(camera::sizes(o.of("zoom")?)),
        "shortLabel" => said(labels::short_label(&o.of::<String>("text")?)),
        "farLabels" => or_unported(labels::far_labels(
            measure,
            &o.list("labels")?,
            &o.around()?,
        )),
        "litLabels" => or_unported(labels::lit_labels(
            measure,
            &o.list("labels")?,
            &o.around()?,
        )),
        "outOfTheWay" => said(labels::out_of_the_way(measure, o.of("far")?, &o.of("lit")?)),
        "pointedLabel" => or_unported(labels::pointed_label(
            measure,
            &o.of("label")?,
            &o.list("lines")?,
            &o.around()?,
            &o.list("taken")?,
        )),
        "boxOfPlace" => said(labels::box_of_place(
            measure,
            &o.of("place")?,
            o.of("font")?,
        )),
        "placeBeside" => or_unported(bar::place_beside(&bar::Beside {
            card: o.of("card")?,
            size: o.of("size")?,
            cards: o.list("cards")?,
            labels: o.list("labels")?,
            own: o.list("own")?,
            tools: o.maybe("tools")?,
            panels: o.list("panels")?,
            room: o.of("room")?,
        })),
        "placeDocked" => or_unported(bar::place_docked(&bar::Docked {
            card: o.of("card")?,
            size: o.of("size")?,
            names: o.list("names")?,
            tools: o.maybe("tools")?,
            covers: o.list("covers")?,
            room: o.of("room")?,
        })),
        "zoomed" => said(o.zoom()?.of(o.of("camera")?, o.of("canvas")?, o.limits()?)),
        "panned" => said(camera::panned(o.of("camera")?, o.of("by")?)),
        "centred" => said(camera::centred(
            o.of("camera")?,
            &o.of("box")?,
            o.of("canvas")?,
        )),
        "inSight" => {
            let (camera, canvas) = (o.of("camera")?, o.of("canvas")?);
            let (corner, framed) = (o.maybe("corner")?, o.maybe("framed")?.unwrap_or(false));
            each(o.list("boxes")?, |b| {
                camera::in_sight(b, camera, canvas, corner, framed)
            })
        }
        "underKey" => {
            let (camera, canvas, key) = (o.of("camera")?, o.of("canvas")?, o.of("key")?);
            each(o.list("boxes")?, |b| {
                camera::under_key(b, camera, canvas, key)
            })
        }
        "onCanvas" => {
            let camera = o.of("camera")?;
            each(o.list("boxes")?, |b| camera::on_canvas(b, camera))
        }
        "panelsOver" => {
            let camera = o.of("camera")?;
            each(o.list("panels")?, |b| camera::panel_over(b, camera))
        }
        "partShown" => said(camera::part_shown(o.of("camera")?, o.of("canvas")?)),
        "sameView" => said(camera::same_view(o.of("a")?, o.of("b")?)),
        "minimapOf" => said(camera::minimap_of(MinimapAsked {
            cards: o.of("cards")?,
            corner_taken: o.of("cornerTaken")?,
            own_list: o.of("ownList")?,
            marks: o.of("marks")?,
            fits: o.of("fits")?,
        })),
        other => return Err(format!("no rule is called \"{other}\"")),
    })
}

#[cfg(test)]
mod tests {
    use super::rule_json;

    #[test]
    fn a_request_that_is_no_rule_says_what_is_wrong_and_what_is_too_large_why() {
        let wrong = |request: &str| rule_json(request);
        assert!(wrong("[").contains("is no rule of the canvas"));
        assert!(wrong("{}").contains("`op` is missing"));
        assert!(wrong(r#"{"op":"paint"}"#).contains(r#"no rule is called \"paint\""#));
        assert!(wrong(r#"{"op":"sizes","zoom":"near"}"#).contains("`zoom`: invalid type"));
        let huge = r#"{"op":"placeBeside","card":{"x":0,"y":0,"width":1e9,"height":10},"size":{"width":200,"height":40},"room":{"width":900,"height":700}}"#;
        assert!(rule_json(huge).starts_with(r#"{"unported":"a bar over a card"#));
    }

    #[test]
    fn a_fit_of_no_card_and_of_one_as_large_as_nothing_answers() {
        let fit = |cards: &str| {
            rule_json(&format!(
                r#"{{"op":"placeFit","cards":{cards},"canvas":{{"width":0,"height":0}},"room":{{}}}}"#
            ))
        };
        assert_eq!(fit("[]"), r#"{"x":0.0,"y":0.0,"zoom":1.0,"whole":true}"#);
        let point = fit(r#"[{"x":0,"y":0,"width":0,"height":0}]"#);
        assert!(point.ends_with(r#""whole":false}"#), "{point}");
    }
}
