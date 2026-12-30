//! Drillgram's core: the workspace, its changes and, later, what a view shows and a person's
//! session, for the web (as WebAssembly) and for every native client (as a library). Only the
//! presentation is a client's own; everything that decides anything is here, once.
//!
//! Ported from the TypeScript code (`packages/model`), which stays the reference until its layer
//! is switched off: `js/__tests__/differential.spec.ts` applies the same events to the same
//! workspaces in both and compares the workspaces they give.
//!
//! Four builds of it: the full one; without a feature the small one the web app loads at once, what
//! applying events, undo, checking and reading a workspace and its log need; with the feature
//! `canvas` that and what a page needs to draw a diagram and to edit on it; and with
//! `together-exports` the rule for two logs alone. A module with no `cfg` is
//! in all, so it uses none that has one. What of a module is in the canvas build's file its exported
//! functions decide (`wasm.rs`).

// What of the shared modules only the full build calls is no dead code: the full build tells of that.
#![cfg_attr(not(feature = "full"), allow(dead_code))]

pub(crate) mod between;
#[cfg(feature = "wasm-exports")]
pub mod boundary;
pub mod boxes;
pub(crate) mod by_place;
#[cfg(feature = "canvas")]
pub mod canvas;
#[cfg(feature = "full")]
pub mod catalogue;
#[cfg(feature = "canvas")]
mod clearance;
pub mod comments;
#[cfg(feature = "canvas")]
pub mod communication;
#[cfg(feature = "canvas")]
mod compose;
pub mod constraint;
#[cfg(any(feature = "wasm-exports", feature = "together-exports"))]
pub mod crossing;
pub mod decisions;
#[cfg(feature = "canvas")]
pub mod deleting;
pub mod describe;
#[cfg(feature = "canvas")]
pub mod display;
pub mod event;
pub mod events;
pub mod examples;
#[cfg(feature = "full")]
mod export;
#[cfg(feature = "canvas")]
pub mod flow_lines;
#[cfg(feature = "full")]
pub mod force_layout;
pub mod frames;
mod from_text;
pub mod gather;
pub mod hints;
pub mod histories;
pub mod history;
pub mod icons;
#[cfg(feature = "canvas")]
pub mod import;
pub mod imported;
pub mod imported_interactions;
pub mod inherited;
pub mod interactions;
pub mod js;
#[cfg(feature = "full")]
pub mod keeping;
pub mod key;
#[cfg(feature = "canvas")]
pub mod layout;
pub mod lifted;
#[cfg(feature = "canvas")]
pub mod line_labels;
#[cfg(feature = "full")]
pub mod lines_laid;
pub mod loaded;
#[cfg(feature = "canvas")]
mod locale;
#[cfg(feature = "canvas")]
mod markdown;
pub mod model;
pub mod navigate;
pub mod nesting;
#[cfg(feature = "canvas")]
pub mod ocl;
pub mod opened;
pub mod overview;
#[cfg(feature = "full")]
mod port_routes;
pub mod profile;
pub mod quick;
#[cfg(feature = "full")]
pub mod room;
#[cfg(feature = "canvas")]
pub mod scene;
#[cfg(feature = "canvas")]
pub mod session;
pub mod shared;
#[cfg(feature = "full")]
pub mod steps;
pub mod svg_drawing;
#[cfg(feature = "canvas")]
mod svg_icon;
pub mod sysml;
pub mod sysml_data;
pub mod sysml_layout;
#[cfg(feature = "canvas")]
pub mod sysml_text;
pub mod sysml_views;
pub mod tags;
#[cfg(feature = "canvas")]
pub mod text;
pub mod timing;
#[cfg(feature = "together")]
pub mod together;
#[cfg(feature = "together-exports")]
pub mod together_wasm;
#[cfg(feature = "canvas")]
pub mod tutorial;
pub mod uml;
pub mod uml_data;
pub mod valid;
#[cfg(feature = "canvas")]
pub mod wasm;
pub mod weight;
pub mod without_change;
pub(crate) mod work;
pub mod workspace_change;
pub mod workspace_file;
pub mod workspace_log;
#[cfg(feature = "canvas")]
mod yaml;
