//! Drillgram's core: the workspace, its changes and, later, what a view shows and a person's
//! session, for the web (as WebAssembly) and for every native client (as a library). Only the
//! presentation is a client's own; everything that decides anything is here, once.
//!
//! Ported from the TypeScript code (`packages/model`), which stays the reference until its layer
//! is switched off: `js/__tests__/differential.spec.ts` applies the same events to the same
//! workspaces in both and compares the workspaces they give.

pub mod boxes;
pub mod canvas;
pub mod comments;
pub mod communication;
mod compose;
pub mod constraint;
pub mod decisions;
pub mod display;
pub mod event;
pub mod events;
pub mod examples;
pub mod flow_lines;
pub mod frames;
pub mod gather;
pub mod hints;
pub mod histories;
pub mod history;
pub mod icons;
pub mod import;
pub mod imported;
pub mod imported_interactions;
pub mod inherited;
pub mod interactions;
pub mod js;
pub mod keeping;
pub mod key;
pub mod layout;
pub mod lifted;
pub mod line_labels;
pub mod loaded;
mod locale;
pub mod model;
pub mod navigate;
pub mod nesting;
pub mod ocl;
pub mod opened;
pub mod overview;
pub mod profile;
pub mod room;
pub mod scene;
pub mod session;
pub mod steps;
pub mod svg_drawing;
mod svg_icon;
pub mod sysml;
pub mod sysml_data;
pub mod sysml_layout;
pub mod sysml_text;
pub mod sysml_views;
pub mod tags;
pub mod text;
pub mod timing;
pub mod tutorial;
pub mod uml;
pub mod uml_data;
pub mod valid;
pub mod wasm;
pub mod workspace_change;
pub mod workspace_file;
pub mod workspace_log;
mod yaml;
