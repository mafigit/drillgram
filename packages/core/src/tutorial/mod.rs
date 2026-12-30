//! Courses (#119): the engine of packages/model's `tutorial/` and the functions of every course
//! that can be taken (apps/web `tutorials/`), so that a client without JavaScript checks a step,
//! does it for the learner and jumps between modules by the same rules and in the same words.
//!
//! What of a course is plain data (its texts, hints, quizzes and checkpoints, the example's words)
//! is not here: it is written once, in the TypeScript, and comes in as the course file
//! (`course::keep`, js/courses.ts). What is a function there is one here, by its step's id.

pub mod ask;
mod c4;
pub(crate) mod cards;
pub(crate) mod checks;
pub(crate) mod course;
mod fixture;
pub(crate) mod matching;
pub(crate) mod plan;
pub(crate) mod progress;
pub(crate) mod quiz;
pub(crate) mod touch;
mod view_key;
