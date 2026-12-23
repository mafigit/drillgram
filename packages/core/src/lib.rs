//! Drillgram's core: the workspace, its changes and, later, what a view shows and a person's
//! session, for the web (as WebAssembly) and for every native client (as a library). Only the
//! presentation is a client's own; everything that decides anything is here, once.
//!
//! Ported from the TypeScript code (`packages/model`), which stays the reference until its layer
//! is switched off: `js/__tests__/differential.spec.ts` applies the same events to the same
//! workspaces in both and compares the workspaces they give.
//!
//! Two builds of it: the full one, and without the feature `full` the small one the web app loads at
//! once: what applying events, undo, checking and reading a workspace and its log need. A module
//! with no `cfg` is in both, so it uses none that has one.

// What of the shared modules only the full build calls is no dead code: the full build tells of that.
#![cfg_attr(not(feature = "full"), allow(dead_code))]

pub(crate) mod between;
pub mod boundary;
pub mod boxes;
#[cfg(feature = "full")]
pub mod canvas;
pub mod comments;
#[cfg(feature = "full")]
pub mod communication;
#[cfg(feature = "full")]
mod compose;
pub mod constraint;
pub mod decisions;
#[cfg(feature = "full")]
pub mod deleting;
pub mod describe;
#[cfg(feature = "full")]
pub mod display;
pub mod event;
pub mod events;
pub mod examples;
#[cfg(feature = "full")]
pub mod flow_lines;
pub mod frames;
pub mod gather;
pub mod hints;
pub mod histories;
pub mod history;
pub mod icons;
#[cfg(feature = "full")]
pub mod import;
pub mod imported;
pub mod imported_interactions;
pub mod inherited;
pub mod interactions;
pub mod js;
#[cfg(feature = "full")]
pub mod keeping;
pub mod key;
#[cfg(feature = "full")]
pub mod layout;
pub mod lifted;
#[cfg(feature = "full")]
pub mod line_labels;
pub mod loaded;
#[cfg(feature = "full")]
mod locale;
#[cfg(feature = "full")]
mod markdown;
pub mod model;
pub mod navigate;
pub mod nesting;
#[cfg(feature = "full")]
pub mod ocl;
pub mod opened;
pub mod overview;
pub mod profile;
#[cfg(feature = "full")]
pub mod room;
#[cfg(feature = "full")]
pub mod scene;
#[cfg(feature = "full")]
pub mod session;
pub mod shared;
#[cfg(feature = "full")]
pub mod steps;
pub mod svg_drawing;
#[cfg(feature = "full")]
mod svg_icon;
pub mod sysml;
pub mod sysml_data;
pub mod sysml_layout;
#[cfg(feature = "full")]
pub mod sysml_text;
pub mod sysml_views;
pub mod tags;
#[cfg(feature = "full")]
pub mod text;
pub mod timing;
#[cfg(feature = "full")]
pub mod tutorial;
pub mod uml;
pub mod uml_data;
pub mod valid;
#[cfg(feature = "full")]
pub mod wasm;
pub(crate) mod work;
pub mod workspace_change;
pub mod workspace_file;
pub mod workspace_log;
#[cfg(feature = "full")]
mod yaml;
