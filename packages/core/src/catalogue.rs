//! The catalogue of examples (J90) as the web's dialog shows it (apps/web `lib/exampleCatalogue.ts`), for
//! a client without the web's TypeScript (#105): its sections, and of each example what it shows, its
//! views, its icons and the small picture of its Overview, which is any workspace's (`lib/previews.ts`,
//! J160). In the full build alone; the examples themselves are `examples.rs`.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::boxes::{card_size, find_view};
use crate::display::answer::answer_text;
use crate::event::NotApplied;
use crate::examples::{edition_of, example_workspace};
use crate::from_text::from_text;
use crate::js;
use crate::model::{Connection, ROOT_VIEW_ID, Workspace};
use crate::quick::{HashMap, HashSet};

/// What the catalogue says of an example (`EXAMPLES` of the model's `catalogue.ts`).
struct Told {
    id: &'static str,
    name: &'static str,
    about: &'static str,
    brief: &'static str,
}

/// `EXAMPLE_GROUPS` with the examples of each, both in the catalogue's order.
const GROUPS: &[(&str, &[Told])] = &[
    (
        "C4",
        &[Told {
            id: "bookshop",
            name: "Bookshop",
            about: "A made-up online bookshop in every C4 diagram: the landscape, containers, components, a flow and a deployment.",
            brief: "An online bookshop, in every C4 diagram",
        }],
    ),
    (
        "AWS",
        &[
            Told {
                id: "aws-three-tier",
                name: "Three-tier web app",
                about: "A web app on ECS behind a load balancer, in two Availability Zones with their subnets, RDS and ElastiCache.",
                brief: "ECS, a load balancer and RDS in two zones",
            },
            Told {
                id: "aws-serverless",
                name: "Serverless API",
                about: "An order API with API Gateway, Lambda and DynamoDB, sign-in by Cognito and events through EventBridge and SQS.",
                brief: "API Gateway, Lambda, DynamoDB and events",
            },
            Told {
                id: "aws-data-lake",
                name: "Data lake",
                about: "Click events through Kinesis into S3, cleaned by Glue, governed by Lake Formation and queried with Athena.",
                brief: "Kinesis, S3, Glue and Athena",
            },
        ],
    ),
    (
        "Google Cloud",
        &[
            Told {
                id: "gcp-cloud-run",
                name: "Web app on Cloud Run",
                about: "Cloud Run behind a global load balancer with Cloud CDN, Cloud SQL and Memorystore in a VPC network, jobs over Pub/Sub.",
                brief: "Cloud Run, Cloud SQL and Memorystore",
            },
            Told {
                id: "gcp-gke",
                name: "Microservices on GKE",
                about: "Services in two namespaces of a GKE cluster, in a subnet of a VPC network, with Cloud SQL, Memorystore and Pub/Sub.",
                brief: "Services in a GKE cluster, with Pub/Sub",
            },
            Told {
                id: "gcp-analytics",
                name: "Analytics pipeline",
                about: "Events over Pub/Sub, streamed by Dataflow into BigQuery, models run by Composer, dashboards in Looker Studio.",
                brief: "Pub/Sub, Dataflow, BigQuery and Looker",
            },
        ],
    ),
];

/// At most this many icons beside a name (`MOST_ICONS`).
const MOST_ICONS: usize = 6;
/// At most this many cards and lines in a picture, the first ones placed (`PREVIEW_BOXES`, `PREVIEW_LINES`).
const PREVIEW_BOXES: usize = 60;
const PREVIEW_LINES: usize = 90;
/// The least a picture's frame shows (`SMALLEST`), so that one card is not blown up.
const SMALLEST: (f64, f64) = (1800.0, 620.0);

/// `Preview`: a workspace's Overview, small: a box for each card and a line from middle to middle.
#[derive(Serialize)]
struct Preview {
    width: f64,
    height: f64,
    boxes: Vec<[f64; 4]>,
    lines: Vec<[f64; 4]>,
}

/// `PreviewFrame`: the part of the plane a picture is drawn in.
#[derive(Serialize)]
struct Frame {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// A picture and its frame; neither where nothing is on the Overview.
#[derive(Default, Serialize)]
struct Pictured {
    #[serde(skip_serializing_if = "Option::is_none")]
    preview: Option<Preview>,
    #[serde(skip_serializing_if = "Option::is_none")]
    frame: Option<Frame>,
}

/// `previewOfWorkspace`.
fn preview_of(ws: &Workspace) -> Option<Preview> {
    let view = find_view(ws, ROOT_VIEW_ID)?;
    let placed = || view.positions.iter().take(PREVIEW_BOXES);
    let left = placed().map(|(_, at)| at.x).reduce(f64::min)?;
    let top = placed().map(|(_, at)| at.y).reduce(f64::min)?;
    let mut middles: HashMap<&str, (f64, f64)> = HashMap::default();
    let boxes: Vec<[f64; 4]> = placed()
        .map(|(id, at)| {
            let (x, y) = (js::round(at.x - left), js::round(at.y - top));
            let size = card_size(view, id);
            middles.insert(id, (x + size.width / 2.0, y + size.height / 2.0));
            [x, y, size.width, size.height]
        })
        .collect();
    let connections: HashMap<&str, &Connection> = (ws.model.connections.iter())
        .map(|one| (one.id.as_str(), &**one))
        .collect();
    let lines = (view.connections.iter())
        .filter_map(|id| {
            let line = connections.get(id.as_str())?;
            let (from, to) = (
                middles.get(line.from.as_str())?,
                middles.get(line.to.as_str())?,
            );
            Some([from.0, from.1, to.0, to.1].map(js::round))
        })
        .take(PREVIEW_LINES)
        .collect();
    let most = |of: fn(&[f64; 4]) -> f64| boxes.iter().map(of).fold(f64::NEG_INFINITY, f64::max);
    Some(Preview {
        width: most(|[x, _, width, _]| x + width),
        height: most(|[_, y, _, height]| y + height),
        lines,
        boxes,
    })
}

/// `previewFrame`: room around the cards, a tenth of the larger side.
fn frame_of(preview: &Preview) -> Frame {
    let room = preview.width.max(preview.height) * 0.1;
    let width = (preview.width + 2.0 * room).max(SMALLEST.0);
    let height = (preview.height + 2.0 * room).max(SMALLEST.1);
    Frame {
        x: (preview.width - width) / 2.0,
        y: (preview.height - height) / 2.0,
        width,
        height,
    }
}

fn pictured(ws: &Workspace) -> Pictured {
    let preview = preview_of(ws);
    Pictured {
        frame: preview.as_ref().map(frame_of),
        preview,
    }
}

#[derive(Serialize)]
struct Says {
    views: String,
    preview: String,
    add: String,
}

/// `CatalogueExample`.
#[derive(Serialize)]
struct Shown {
    id: &'static str,
    name: &'static str,
    about: &'static str,
    brief: &'static str,
    edition: Option<f64>,
    views: Vec<String>,
    icons: Vec<String>,
    says: Says,
    #[serde(flatten)]
    pictured: Pictured,
}

#[derive(Serialize)]
struct Section {
    group: &'static str,
    examples: Vec<Shown>,
}

fn shown(told: &Told) -> Result<Shown, NotApplied> {
    let ws = example_workspace(told.id, None)?
        .ok_or_else(|| NotApplied::Odd(format!("no example {}", told.id)))?;
    // `overviewViews`: "Structure", then those added to it.
    let views: Vec<String> = std::iter::once("Structure".to_string())
        .chain(
            (ws.views.iter())
                .filter(|view| view.scope.is_none())
                .filter_map(|view| view.name.clone()),
        )
        .collect();
    let mut seen = HashSet::default();
    let icons: Vec<String> = (ws.model.objects.iter())
        .filter(|object| object.shape.as_deref() == Some("icon"))
        .flat_map(|object| object.icons.iter().flatten())
        .filter(|icon| seen.insert(icon.as_str()))
        .take(MOST_ICONS)
        .cloned()
        .collect();
    Ok(Shown {
        id: told.id,
        name: told.name,
        about: told.about,
        brief: told.brief,
        edition: edition_of(told.id),
        says: Says {
            views: format!("Views: {}", views.join(", ")),
            preview: format!("{}: its Overview", told.name),
            add: format!("Add {}", told.name),
        },
        views,
        icons,
        pictured: pictured(&ws),
    })
}

/// `exampleCatalogue`. Builds every example.
fn catalogue() -> Result<Vec<Section>, NotApplied> {
    (GROUPS.iter())
        .map(|(group, told)| {
            let examples = told.iter().map(shown).collect::<Result<_, _>>()?;
            Ok(Section { group, examples })
        })
        .collect()
}

/// Folded, this many examples beside "Blank workspace" (`FOLDED` of the web's StartSomethingNew.vue).
const FOLDED: usize = 3;

/// "Start something new" on Home (J160, J164), as the web's StartSomethingNew.vue and HomePage.vue
/// show it: the tiles first on a first visit and Recent last; once a workspace was opened, Recent
/// first and the tiles folded to Blank, the first examples and "All examples", which `unfolded`
/// asks for all of. The words of each tile; the examples by their ids, in the catalogue's order.
fn start(workspaces: &[Value], unfolded: bool) -> Value {
    let returning = workspaces.iter().any(|one| !one["openedAt"].is_null());
    let all: Vec<Value> = (GROUPS.iter())
        .flat_map(|(group, told)| {
            told.iter()
                .map(move |one| json!({ "id": one.id, "tag": format!("Example · {group}") }))
        })
        .collect();
    let count = all.len();
    let folded = returning && !unfolded && count > FOLDED;
    json!({
        "title": "Start something new",
        "order": if returning { ["recent", "start"] } else { ["start", "recent"] },
        "blank": { "label": "Blank workspace", "hint": "Empty, to draw from scratch" },
        "examples": if folded { all[..FOLDED].to_vec() } else { all },
        "more": if folded { json!({ "label": "All examples", "hint": format!("{count} examples") }) } else { Value::Null },
    })
}

/// What is asked of the examples, by `do`: `catalogue` → `{groups: [{group, examples: [{id, name, about,
/// brief, edition, views, icons, says, preview?, frame?}]}]}`; `preview` `{workspace}` → `{preview?,
/// frame?}`, the small picture of any workspace's Overview, with `says` where it is asked with its
/// `name`; `start` `{workspaces, unfolded?}` → Home's
/// "Start something new" (`start`).
pub fn rule_json(input: &str) -> String {
    #[derive(Deserialize)]
    struct Asked {
        r#do: String,
        workspace: Option<Workspace>,
        workspaces: Option<Vec<Value>>,
        unfolded: Option<bool>,
        name: Option<String>,
    }
    #[derive(Serialize)]
    struct Catalogue {
        groups: Vec<Section>,
    }
    let error = |why: String| json!({ "error": why }).to_string();
    let asked: Asked = match from_text(input) {
        Ok(asked) => asked,
        Err(why) => return error(format!("nothing asked of the examples: {why}")),
    };
    match (asked.r#do.as_str(), &asked.workspace) {
        ("catalogue", _) => match catalogue() {
            Ok(groups) => answer_text(&Catalogue { groups }),
            Err(fault) => error(format!("{fault:?}")),
        },
        ("preview", Some(ws)) => match &asked.name {
            // Said by its name, as the web's WorkspaceRows.vue says a row's picture (J160).
            Some(name) => {
                let mut said: Value = from_text(&answer_text(&pictured(ws))).unwrap_or_default();
                said["says"] = json!(format!("{name}: its Overview"));
                said.to_string()
            }
            None => answer_text(&pictured(ws)),
        },
        ("start", _) => start(
            asked.workspaces.as_deref().unwrap_or_default(),
            asked.unfolded.unwrap_or(false),
        )
        .to_string(),
        (other, _) => error(format!("the examples answer no {other} like this")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    use crate::examples::EXAMPLE_IDS;

    #[test]
    fn a_workspace_s_picture_is_said_by_its_name() {
        let ws = example_workspace("bookshop", None).unwrap().unwrap();
        let asked = json!({ "do": "preview", "workspace": ws, "name": "Harbour map" }).to_string();
        let answer: Value = from_text(&rule_json(&asked)).unwrap();
        assert_eq!(answer["says"], "Harbour map: its Overview");
        assert!(answer["preview"]["boxes"].as_array().unwrap().len() > 3);
    }

    #[test]
    fn start_something_new_folds_once_a_workspace_was_opened() {
        let first: Value = from_text(&rule_json(
            r#"{"do":"start","workspaces":[{"openedAt":null}]}"#,
        ))
        .unwrap();
        assert_eq!(first["title"], "Start something new");
        assert_eq!(
            first["order"],
            json!(["start", "recent"]),
            "on a first visit the tiles come first"
        );
        assert_eq!(
            first["blank"],
            json!({ "label": "Blank workspace", "hint": "Empty, to draw from scratch" })
        );
        assert_eq!(
            first["examples"].as_array().unwrap().len(),
            7,
            "unfolded: all of them"
        );
        assert_eq!(
            first["examples"][1],
            json!({ "id": "aws-three-tier", "tag": "Example · AWS" })
        );
        assert!(first["more"].is_null());
        let back: Value = from_text(&rule_json(r#"{"do":"start","workspaces":[{"openedAt":null},{"openedAt":"2026-12-28T10:00:00.000Z"}]}"#)).unwrap();
        assert_eq!(
            back["order"],
            json!(["recent", "start"]),
            "once one was opened, Recent first"
        );
        let ids: Vec<&str> = back["examples"]
            .as_array()
            .unwrap()
            .iter()
            .map(|one| one["id"].as_str().unwrap())
            .collect();
        assert_eq!(
            ids,
            ["bookshop", "aws-three-tier", "aws-serverless"],
            "folded: the first three"
        );
        assert_eq!(
            back["more"],
            json!({ "label": "All examples", "hint": "7 examples" })
        );
    }

    #[test]
    fn has_every_example_in_the_order_of_the_catalogue() {
        let ids = GROUPS
            .iter()
            .flat_map(|(_, told)| told.iter().map(|e| e.id));
        assert!(ids.eq(EXAMPLE_IDS.iter().copied()));
    }

    #[test]
    fn every_example_has_its_views_and_a_picture_in_its_frame() {
        let answer: Value = from_text(&rule_json(r#"{"do":"catalogue"}"#)).unwrap();
        for one in (answer["groups"].as_array().unwrap().iter())
            .flat_map(|group| group["examples"].as_array().unwrap())
        {
            assert_eq!(one["views"][0], "Structure");
            assert!(one["preview"]["boxes"].as_array().unwrap().len() > 3);
            assert!(one["frame"]["width"].as_f64() > one["preview"]["width"].as_f64());
        }
    }
}
