//! The functions of the C4 course (apps/web `tutorials/c4`): 17 modules on Bike Share, each in a
//! file of its own, as in the TypeScript. The words of its steps and the example's data are in the
//! course file.

mod bike_share;
pub(crate) mod example;
mod lesson;
mod m00;
mod m01;
mod m02;
mod m03;
mod m04;
mod m05;
mod m06;
mod m07;
mod m08;
mod m09;
mod m10;
mod m11;
mod m12;
mod m13;
mod m14;
mod m15;
mod m16;
mod parts;
mod seeds;

use super::course::Written;

/// Every step of the course that works something out.
pub(crate) fn steps() -> Vec<Written> {
    [
        m00::steps(),
        m01::steps(),
        m02::steps(),
        m03::steps(),
        m04::steps(),
        m05::steps(),
        m06::steps(),
        m07::steps(),
        m08::steps(),
        m09::steps(),
        m10::steps(),
        m11::steps(),
        m12::steps(),
        m13::steps(),
        m14::steps(),
        m15::steps(),
        m16::steps(),
    ]
    .into_iter()
    .flatten()
    .collect()
}
