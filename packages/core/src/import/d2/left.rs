//! What a text of D2's says that Drillgram has no place for, counted while the board is made ours,
//! and said in words (`Left` of `diagram/d2Read.ts`).

use std::collections::HashSet;

use indexmap::IndexSet;

use super::super::report::{counted, left_out};
use super::board::{Board, FieldsSaid, Said};
use crate::js::{lower, trim};

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Of {
    Box,
    Edge,
    Board,
}

#[derive(Default)]
pub(super) struct Left {
    direction: Option<String>,
    directions: usize,
    layout: Option<String>,
    layouts: Vec<String>,
    icons: usize,
    tooltips: usize,
    annotations: usize,
    links: usize,
    positions: usize,
    label_positions: usize,
    sizes: usize,
    pub(super) shapes: Vec<String>,
    grids: usize,
    borders: usize,
    pub(super) colours: Vec<String>,
    animations: usize,
    solid: usize,
    several: usize,
    opacities: usize,
    styles: Vec<String>,
    arrowheads: usize,
    pub(super) both_ways: usize,
    pub(super) no_arrows: usize,
    pub(super) column_ends: usize,
    pub(super) constraints: Vec<String>,
    pub(super) nameless_members: usize,
    pub(super) notes: usize,
    pub(super) groups: usize,
    pub(super) sequences: usize,
    settings: Vec<String>,
}

fn yes(said: &Said) -> bool {
    !matches!(lower(trim(&said.text)).as_str(), "false" | "0" | "")
}

/// `"a", "b"`: each name once, as JSON writes it.
fn names<'n>(list: impl IntoIterator<Item = &'n String>) -> String {
    let once: IndexSet<&String> = list.into_iter().collect();
    let said: Vec<String> = once
        .into_iter()
        .map(|name| serde_json::Value::from(name.as_str()).to_string())
        .collect();
    said.join(", ")
}

fn listed_count(list: &[String], one: &str, many: &str) -> Option<String> {
    left_out(list.len(), one, many).map(|said| format!("{said} ({})", names(list)))
}

/// The one thing a setting is counted as, however many of its settings are said of one box.
fn counted_as(key: &str, of: Of) -> Option<&'static str> {
    let is = |name: &str| {
        key.strip_prefix(name)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
    };
    Some(match key {
        "icon.near" | "label.near" => "labelPositions",
        _ if is("icon") => "icons",
        _ if is("tooltip") => "tooltips",
        _ if is("annotation") => "annotations",
        _ if is("link") => "links",
        "near" | "top" | "left" | "elk-layer-constraint" => "positions",
        "width" | "height" => "sizes",
        "vertical-gap" | "horizontal-gap" => "grids",
        _ if key.starts_with("grid-") => "grids",
        _ if key.starts_with("source-arrowhead") => "source",
        _ if key.starts_with("target-arrowhead") => "target",
        "style.stroke" if of == Of::Box => "borders",
        "style.opacity" => "opacities",
        _ => return None,
    })
}

impl Left {
    fn count_of(&mut self, what: &str) -> &mut usize {
        match what {
            "labelPositions" => &mut self.label_positions,
            "icons" => &mut self.icons,
            "tooltips" => &mut self.tooltips,
            "annotations" => &mut self.annotations,
            "links" => &mut self.links,
            "positions" => &mut self.positions,
            "sizes" => &mut self.sizes,
            "grids" => &mut self.grids,
            "borders" => &mut self.borders,
            "opacities" => &mut self.opacities,
            "directions" => &mut self.directions,
            "animations" => &mut self.animations,
            "solid" => &mut self.solid,
            "several" => &mut self.several,
            _ => &mut self.arrowheads,
        }
    }

    /// The settings of a box, a connection or the board that no part of ours took, each counted
    /// where it belongs.
    pub(super) fn account(&mut self, fields: &FieldsSaid, of: Of, used: &[&str]) {
        let mut once = HashSet::new();
        for (key, said) in fields {
            let key = key.as_str();
            if used.contains(&key) || key == "label" || key == "class" {
                continue;
            }
            let mut tally = counted_as(key, of);
            if tally.is_none() {
                match key {
                    "direction" if of == Of::Board => {
                        self.direction = Some(trim(&said.text).to_owned());
                    }
                    "direction" => tally = Some("directions"),
                    "layout" => {
                        let layout = trim(&said.text).to_owned();
                        if lower(&layout) == "grid" {
                            tally = Some("grids");
                        } else if of == Of::Board {
                            self.layout = Some(layout);
                        } else {
                            self.layouts.push(layout);
                        }
                    }
                    // How the layout is set up (a grid's columns): counted with it.
                    _ if key.starts_with("layout.") => {}
                    "style.animated" => tally = yes(said).then_some("animations"),
                    "style.3d" => tally = yes(said).then_some("solid"),
                    "style.multiple" => tally = yes(said).then_some("several"),
                    _ => match key.strip_prefix("style.") {
                        Some(_) if lower(trim(&said.text)) == "false" => {}
                        Some(style) => self.styles.push(style.to_owned()),
                        None => self.settings.push(key.to_owned()),
                    },
                }
            }
            if let Some(what) = tally
                && once.insert(what)
            {
                *self.count_of(what) += 1;
            }
        }
    }

    pub(super) fn words(&self, board: &Board) -> Vec<Option<String>> {
        let json = |said: &String| names([said]);
        let [layers, scenarios, steps] = &board.boards;
        let settings: Vec<String> = board.settings.iter().cloned().collect();
        vec![
            listed_count(layers, "layer", "layers"),
            listed_count(scenarios, "scenario", "scenarios"),
            listed_count(steps, "step", "steps"),
            listed_count(&board.imports, "import", "imports"),
            self.direction
                .as_ref()
                .map(|said| format!("the direction {}", json(said))),
            left_out(
                self.directions,
                "direction of a container",
                "directions of containers",
            ),
            self.layout
                .as_ref()
                .map(|said| format!("the layout {}", json(said))),
            listed_count(
                &self.layouts,
                "layout of a container",
                "layouts of containers",
            ),
            (!settings.is_empty()).then(|| format!("the D2 settings ({})", names(&settings))),
            left_out(self.icons, "icon", "icons"),
            left_out(self.tooltips, "tooltip", "tooltips"),
            left_out(self.annotations, "annotation", "annotations"),
            left_out(self.links, "link", "links"),
            left_out(self.positions, "position", "positions"),
            left_out(
                self.label_positions,
                "position of a label",
                "positions of labels",
            ),
            left_out(self.sizes, "size", "sizes"),
            listed_count(
                &self.shapes,
                "shape Drillgram does not have",
                "shapes Drillgram does not have",
            ),
            left_out(self.grids, "grid", "grids"),
            left_out(self.borders, "border colour", "border colours"),
            listed_count(
                &self.colours,
                "colour Drillgram does not read",
                "colours Drillgram does not read",
            ),
            left_out(self.animations, "animation", "animations"),
            left_out(self.solid, "box drawn in 3D", "boxes drawn in 3D"),
            left_out(
                self.several,
                "box drawn as several",
                "boxes drawn as several",
            ),
            left_out(self.opacities, "opacity", "opacities"),
            listed_count(&self.styles, "other style", "other styles"),
            left_out(self.arrowheads, "arrowhead", "arrowheads"),
            left_out(self.both_ways, "two-way connection", "two-way connections").map(|said| {
                let arrow = if self.both_ways == 1 {
                    "arrow"
                } else {
                    "arrows"
                };
                format!("the back {arrow} of {said}")
            }),
            left_out(
                self.no_arrows,
                "connection without arrows",
                "connections without arrows",
            ),
            left_out(
                board.branched,
                "connection to a connection",
                "connections to connections",
            ),
            left_out(self.column_ends, "connection", "connections")
                .map(|said| format!("the columns at the ends of {said}")),
            listed_count(&self.constraints, "column constraint", "column constraints"),
            left_out(
                self.nameless_members,
                "class member without a name",
                "class members without a name",
            ),
            left_out(self.notes, "note", "notes"),
            left_out(self.groups, "group of messages", "groups of messages"),
            left_out(self.sequences, "sequence diagram", "sequence diagrams")
                .map(|said| format!("the order of the messages of {said}")),
            (board.globs_not_applied > 0).then(|| {
                let said = counted(
                    board.globs_not_applied,
                    "glob with a filter Drillgram does not read",
                    "globs with filters Drillgram does not read",
                );
                let gives = &board.glob_settings_not_applied;
                if gives.is_empty() {
                    said
                } else {
                    format!("{said} (setting {})", names(gives))
                }
            }),
            listed_count(&self.settings, "other setting", "other settings"),
        ]
    }
}
