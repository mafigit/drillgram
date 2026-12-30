//! `scene/part.ts`: a part of a diagram drawn by itself, for an agent that looks closer (J201). All of it is said in the
//! coordinates the cards stand in, which are those read_diagram answers.

use serde::Serialize;

use super::{Bounds, DisplayList, Drawing, bounds_of, cards, corner_of, lines};
use crate::model::Point;
use crate::scene::Scene;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct Area {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Area {
    fn bounds(&self) -> Bounds {
        Bounds {
            left: self.x,
            top: self.y,
            right: self.x + self.width,
            bottom: self.y + self.height,
        }
    }

    fn in_words(&self) -> String {
        let n = crate::js::number_string;
        format!(
            "x {}, y {}, width {}, height {}",
            n(self.x),
            n(self.y),
            n(self.width),
            n(self.height)
        )
    }
}

/// One of what is asked for: a card by its id, or a frame.
pub(crate) enum Around {
    Card(String),
    Frame(Area),
}

/// What is asked for (`Asked`): an area, or what is around cards and frames.
pub(crate) enum Asked {
    Area(Area),
    Around(Vec<Around>),
}

/// The room left around boxes that are asked for, so that the ends of their lines are seen and what they say.
const AROUND: f64 = 48.0;
/// The room the whole diagram has around it.
const MARGIN: f64 = 24.0;
/// How far something may be drawn beyond what it is counted to reach: a sign at the end of a line, a shadow, a stroke.
const BEYOND: f64 = 32.0;

/// Bounds with room around them, in whole pixels.
fn roomy(bounds: &Bounds, room: f64) -> Area {
    let (x, y) = ((bounds.left - room).floor(), (bounds.top - room).floor());
    Area {
        x,
        y,
        width: (bounds.right + room).ceil() - x,
        height: (bounds.bottom + room).ceil() - y,
    }
}

/// `wholeOf`: what all of the diagram takes.
pub(crate) fn whole_of(scene: &Scene, drawing: &Drawing) -> Area {
    roomy(&bounds_of(scene, drawing), MARGIN)
}

/// `areaOf`: the area a picture of the whole shows, its title and its key too.
pub(crate) fn area_of(scene: &Scene, drawing: &Drawing, list: &DisplayList) -> Area {
    let corner = corner_of(&bounds_of(scene, drawing));
    let short = |value: f64| crate::js::round(value * 100.0) / 100.0;
    Area {
        x: short(corner.x),
        y: short(corner.y),
        width: list.width,
        height: list.height,
    }
}

/// `partOf`: takes out of a scene what is not seen of it in the part that is asked for, cut to the diagram, and says which area that
/// is and what the whole takes; or why there is none.
pub(crate) fn part_of(
    scene: &mut Scene,
    drawing: &Drawing,
    asked: &Asked,
) -> Result<(Area, Area), String> {
    let whole = whole_of(scene, drawing);
    let wanted = match asked {
        Asked::Area(area) => roomy(&area.bounds(), 0.0),
        Asked::Around(around) => around_of(scene, drawing, around),
    };
    let (x, y) = (whole.x.max(wanted.x), whole.y.max(wanted.y));
    let area = Area {
        x,
        y,
        width: (whole.x + whole.width).min(wanted.x + wanted.width) - x,
        height: (whole.y + whole.height).min(wanted.y + wanted.height) - y,
    };
    if area.width <= 0.0 || area.height <= 0.0 {
        return Err(format!(
            "This area is outside of the diagram, which takes {}. Ask for one in it, or for boxes by name.",
            whole.in_words()
        ));
    }
    keep_in(scene, drawing, &area);
    Ok((area, whole))
}

fn around_of(scene: &Scene, drawing: &Drawing, around: &[Around]) -> Area {
    let mut bounds = Bounds::nothing();
    for one in around {
        match one {
            Around::Card(id) => {
                for card in scene.cards.iter().filter(|card| card.id == *id) {
                    cards::grow_by_card(&mut bounds, card, drawing);
                }
            }
            Around::Frame(frame) => bounds.grow(frame.x, frame.y, frame.width, frame.height),
        }
    }
    roomy(&bounds, AROUND)
}

fn reach_of(grow: impl FnOnce(&mut Bounds)) -> Bounds {
    let mut bounds = Bounds::nothing();
    grow(&mut bounds);
    bounds
}

/// `sceneIn`: leaves in a scene only what is seen in an area, or may be: a large diagram's other cards and lines would be
/// drawn for nothing.
fn keep_in(scene: &mut Scene, drawing: &Drawing, area: &Area) {
    let near = |b: Bounds| {
        b.left <= area.x + area.width + BEYOND
            && b.right >= area.x - BEYOND
            && b.top <= area.y + area.height + BEYOND
            && b.bottom >= area.y - BEYOND
    };
    let between = |a: Point, b: Point| {
        reach_of(|bounds| {
            bounds.grow(a.x, a.y, 0.0, 0.0);
            bounds.grow(b.x, b.y, 0.0, 0.0);
        })
    };
    scene
        .cards
        .retain(|card| near(reach_of(|b| cards::grow_by_card(b, card, drawing))));
    // A line to the frame says its course in its path alone.
    scene.connectors.retain(|line| {
        line.points.is_empty() || near(reach_of(|b| lines::grow_by_connector(b, line, drawing)))
    });
    scene.tethers.retain(|one| near(between(one.from, one.to)));
    scene
        .groups
        .retain(|g| near(reach_of(|b| b.grow(g.x, g.y, g.width, g.height))));
}
