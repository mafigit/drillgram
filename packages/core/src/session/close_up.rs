//! The part of a diagram an agent asks to see (J201): `export_diagram`'s arguments, and the boxes among them found
//! (`askedPart` of apps/web session/closeUp.ts).

use serde_json::Value;

use super::Fault;
use super::schema::{Schema, parse_args};
use crate::display::part::{Area, Around, Asked};
use crate::js::lower;
use crate::model::{ModelObject, View, Workspace};
use crate::scene::Scene;

/// What `export_diagram` was asked to show: all, or an area or boxes.
pub(crate) enum Part {
    Whole,
    Area(Area),
    Boxes(Vec<String>),
}

const FORMATS: &[&str] = &[
    "mermaid", "d2", "plantuml", "svg", "png", "xmi", "sysml", "markdown",
];

fn schema() -> Schema {
    let number = |min: f64, max: f64| Schema::Num {
        int: false,
        min: Some(min),
        max: Some(max),
    };
    let coordinate = || number(-1_000_000.0, 1_000_000.0);
    let extent = || number(1.0, 2_000_000.0);
    Schema::Object {
        fields: vec![
            ("format", Schema::Enum(FORMATS)),
            ("size", Schema::Enum(&["model", "full"]).optional()),
            (
                "boxes",
                Schema::Array {
                    item: Box::new(Schema::text(Some(1.0), 500.0)),
                    min: Some(1.0),
                    max: Some(100.0),
                    refines: Vec::new(),
                }
                .optional(),
            ),
            (
                "area",
                Schema::Object {
                    fields: vec![
                        ("x", coordinate()),
                        ("y", coordinate()),
                        ("width", extent()),
                        ("height", extent()),
                    ],
                    refines: Vec::new(),
                }
                .optional(),
            ),
        ],
        refines: vec![
            (
                |args| args.get("boxes").is_none() || args.get("area").is_none(),
                "Supply either boxes or an area, not both.",
            ),
            (
                |args| {
                    args.get("boxes").is_none() && args.get("area").is_none()
                        || matches!(args["format"].as_str(), Some("png" | "svg"))
                },
                "Only a picture shows a part of the diagram: ask for png or svg, or leave out boxes and area.",
            ),
        ],
    }
}

/// The format and the part a call of `export_diagram` asks for.
pub(super) fn asked_of(args: Option<&Value>) -> Result<(String, Part), Fault> {
    let args = parse_args("export_diagram", &schema(), args)?;
    let format = args["format"].as_str().unwrap_or_default().to_string();
    let part = if let Some(area) = args.get("area") {
        let side = |key: &str| area[key].as_f64().unwrap_or(f64::NAN);
        Part::Area(Area {
            x: side("x"),
            y: side("y"),
            width: side("width"),
            height: side("height"),
        })
    } else if let Some(boxes) = args.get("boxes").and_then(Value::as_array) {
        let said = boxes.iter().filter_map(Value::as_str);
        Part::Boxes(said.map(str::to_string).collect())
    } else {
        Part::Whole
    };
    Ok((format, part))
}

/// The most boxes a refusal names.
const NAMED: usize = 10;

impl Part {
    /// What of a view's scene that is; none for all of it.
    pub(super) fn asked(
        &self,
        ws: &Workspace,
        view: &View,
        scene: &Scene,
    ) -> Result<Option<Asked>, Fault> {
        let boxes = match self {
            Part::Whole => return Ok(None),
            Part::Area(area) => return Ok(Some(Asked::Area(*area))),
            Part::Boxes(boxes) => boxes,
        };
        // The box the view is inside, and the one around that, stand there as frames.
        let mut frames: Vec<(&str, Area)> = Vec::new();
        if let (Some(about), Some(b)) = (
            crate::scene::frames::framed_of(ws, view),
            scene.boundary.as_ref(),
        ) {
            let frame = Area {
                x: b.x,
                y: b.y,
                width: b.width,
                height: b.height,
            };
            frames.push((&about.id, frame));
        }
        if let (Some((around, _)), Some(b)) = (
            crate::opened::enclosing_of(ws, view),
            scene.enclosing.as_ref(),
        ) {
            let frame = Area {
                x: b.x,
                y: b.y,
                width: b.width,
                height: b.height,
            };
            frames.push((&around.id, frame));
        }
        let cards: std::collections::HashSet<&str> =
            scene.cards.iter().map(|card| card.id.as_str()).collect();
        let frame_of = |id: &str| {
            let found = frames.iter().find(|(framed, _)| *framed == id);
            found.map(|(_, frame)| *frame)
        };
        let here: Vec<&ModelObject> = (ws.model.objects.iter().map(|o| &**o))
            .filter(|o| cards.contains(o.id.as_str()) || frame_of(&o.id).is_some())
            .collect();
        let mut around = Vec::new();
        for said in boxes {
            let id = found(ws, &here, said)?;
            around.push(match frame_of(id).filter(|_| !cards.contains(id)) {
                Some(frame) => Around::Frame(frame),
                None => Around::Card(id.to_string()),
            });
        }
        Ok(Some(Asked::Around(around)))
    }
}

/// The box of the view that an id or a name says. A name is found as a workspace's is: whatever its case, the whole of it before a part.
fn found<'w>(ws: &'w Workspace, here: &[&'w ModelObject], said: &str) -> Result<&'w str, Fault> {
    if let Some(found) = here.iter().find(|o| o.id == said) {
        return Ok(&found.id);
    }
    let name = lower(said);
    let whole: Vec<&ModelObject> = (here.iter().copied())
        .filter(|o| lower(&o.name) == name)
        .collect();
    let fit = if whole.is_empty() {
        let objects = &ws.model.objects;
        if objects
            .iter()
            .any(|o| o.id == said || lower(&o.name) == name)
        {
            return refused(format!(
                "\"{said}\" is not on this view. find_usages says which views a box is on: open one of those."
            ));
        }
        (here.iter().copied())
            .filter(|o| lower(&o.name).contains(&name))
            .collect()
    } else {
        whole
    };
    match fit.as_slice() {
        [one] => Ok(&one.id),
        [] => refused(format!(
            "No box on this view fits \"{said}\". read_diagram lists them."
        )),
        several => {
            let mut words = format!(
                "{} boxes on this view fit \"{said}\". Ask for the one you mean by its ID:",
                several.len()
            );
            for one in several.iter().take(NAMED) {
                words += &format!("\n- \"{}\" ({}): {}", one.name, one.kind, one.id);
            }
            if several.len() > NAMED {
                words += "\nand more: read_diagram lists them all.";
            }
            refused(words)
        }
    }
}

fn refused<'w>(words: String) -> Result<&'w str, Fault> {
    Err(Fault::Refused(words))
}
