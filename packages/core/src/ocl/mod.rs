//! OCL 2.4 (OMG formal/14-02-03) in the core (#119, slice 3d): the constraints of a workspace read,
//! worked out and checked, as `packages/model/src/uml/ocl*.ts` do, word for word: what does not parse
//! and where, each reason, each value as it is printed.
//!
//! - `lex` and `parse`: the reference's parser, which Chevrotain runs from its grammar, by hand: it
//!   decides everything on the next token, but whether an iterator declares its variables.
//! - `value` and `evaluate`: OCL's values and its logic of three values (`oclEvaluate.ts`).
//! - `objects`: what `self` and `allInstances` are in a workspace (`oclModel.ts`), and the
//!   definitions and states laid over it (`oclLayers.ts`), an object a handle into the world it is of.
//! - `check`, `definitions` and `calls`: each constraint against what it is about (`oclCheck.ts`,
//!   `oclDefinitions.ts`, `oclCalls.ts`).
//! - `limits`: how deep and how long the core goes, and why it stops: the reference has a limit on
//!   the depth of a definition and the length of a range, ported as they are, and none on time.
//! - `ask`: the four questions of the differential (`ocl.spec.ts`).
//!
//! The reference keeps the answers of the last workspace it checked, by its model and interactions
//! alone, though a reason can name an interaction, whose name is its view's: after a view is
//! renamed it can say the old name. The core always answers for the workspace as it is.

pub mod ask;
mod calls;
pub(crate) mod check;
mod definitions;
mod evaluate;
mod lex;
mod limits;
pub(crate) mod objects;
mod parse;
mod value;

pub(crate) use limits::Stop;
pub(crate) use parse::{Unread, parse_document};
pub(crate) use value::number_of;
