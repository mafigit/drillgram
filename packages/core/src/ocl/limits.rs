//! How far the core works an expression out. The reference has no limit of its own on time, and on
//! depth its engine's: beyond some two thousand calls V8 throws, and the evaluation says
//! `Maximum call stack size exceeded`, where depends on the engine, on what called it and on how
//! often the code ran before. The core never overflows its own stack and never runs on for ever: it
//! counts, and beyond these limits, all well inside what the reference answers (measured in Node 26:
//! 156 brackets, 204 arguments, 1793 calls in a chain), it answers `{unported}` with one of these
//! reasons, and nothing is changed.

/// Why the core does not work an expression out: words of its own, for `{unported}`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Stop(pub &'static str);

pub(crate) const TOO_DEEP: Stop = Stop(
    "OCL nested deeper than the core reads, where the reference's answer is up to its engine's stack",
);
pub(crate) const TOO_DEEP_TO_RUN: Stop = Stop(
    "OCL worked out deeper than the core goes, where the reference's answer is up to its engine's stack",
);
pub(crate) const TOO_LONG: Stop = Stop(
    "OCL that takes longer to work out than the core goes on, which the reference sets no limit",
);
pub(crate) const TOO_LARGE: Stop =
    Stop("OCL with a text or a collection larger than the core keeps");
pub(crate) const TOO_MANY_AT_ONCE: Stop =
    Stop("OCL over more items at once than the reference's engine is sure to pass to a function");
pub(crate) const NO_VALUE: Stop = Stop(
    "OCL that reads an iterator's variable no item is given to, which the reference answers in its engine's words",
);
pub(crate) const ANY_ORDER: Stop = Stop(
    "OCL that sorts by keys that have no order among them, which the reference's engine puts as it goes",
);
pub(crate) const INHERITED: Stop = Stop("OCL that reads a name every object of JavaScript has");
pub(crate) const ODD_DATA: Stop = Stop("OCL on UML data that is not as the model writes it");
pub(crate) const ODD_INTERACTION: Stop =
    Stop("OCL on an interaction that is not as the model writes one");

/// What nesting costs while a text is read, and how much of it is read: about a hundred
/// expressions in one another, 1,600 times `not`, 400 types.
pub(crate) const NESTING: u32 = 1_600;
pub(crate) const NESTED_EXPRESSION: u32 = 16;
pub(crate) const NESTED_SIGN: u32 = 1;
pub(crate) const NESTED_TYPE: u32 = 4;

/// The calls of the reference's evaluator in one another the core goes along with; V8 takes 1,793
/// or more. An iterator's body takes several.
pub(crate) const CALLS: u32 = 1_500;
pub(crate) const BODY_CALLS: u32 = 7;
pub(crate) const DEFINITION_CALLS: u32 = 4;
/// Arguments of one call (`Math.max(...items)`) share that stack: so many take the room of one call.
const ARGUMENTS_A_CALL: usize = 57;
const CALLS_WITH_ARGUMENTS: usize = 1_900;

/// The core's own calls of `evaluate` in one another: what its stack holds (ocl.spec.ts goes there).
pub(crate) const LEVELS: u32 = 450;
/// Interaction uses walked into in one another.
pub(crate) const USES: usize = 60;

/// What one question may take, in steps of about a comparison each: some seconds at most.
pub(crate) const STEPS: u64 = 150_000_000;
pub(crate) const NODE: u64 = 10;
pub(crate) const ITEM: u64 = 4;
/// What stays in memory until the end counts by its room: a result, a call walked by or an
/// interaction use walked into, a use a result names, an object of a state.
pub(crate) const RESULT: u64 = 300;
pub(crate) const CALL: u64 = 1_000;
pub(crate) const USE: u64 = 500;
pub(crate) const KEPT: u64 = 50;

pub(crate) const TEXT: usize = 8_000_000;
pub(crate) const ITEMS: usize = 1_000_000;
/// Values in one another; the reference prints and compares 3,000.
pub(crate) const VALUES: u16 = 400;

/// Whether the reference's engine passes this many items to a function at this depth.
pub(crate) fn at_once(items: usize, calls: u32) -> Result<(), Stop> {
    if items / ARGUMENTS_A_CALL + calls as usize > CALLS_WITH_ARGUMENTS {
        return Err(TOO_MANY_AT_ONCE);
    }
    Ok(())
}
