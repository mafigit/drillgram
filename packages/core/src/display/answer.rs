//! An answer about a live picture as JSON text, its numbers as JavaScript writes them: `40`, where
//! serde_json writes `40.0`. Most places and sizes are whole, and each is two letters less to
//! write here and to read there (#119).

use std::io::{Result, Write};

use serde::Serialize;
use serde_json::ser::{CompactFormatter, Formatter, Serializer};

/// From here on whole numbers are further apart than one, and written with an exponent.
const FAR: f64 = 9_007_199_254_740_992.0;

struct Whole;

impl Formatter for Whole {
    fn write_f64<W: ?Sized + Write>(&mut self, to: &mut W, value: f64) -> Result<()> {
        if value.trunc() == value && value.abs() < FAR {
            CompactFormatter.write_i64(to, value as i64)
        } else {
            CompactFormatter.write_f64(to, value)
        }
    }
}

pub(super) fn answer_text(answer: &impl Serialize) -> String {
    let mut text = Vec::with_capacity(128);
    let mut to = Serializer::with_formatter(&mut text, Whole);
    answer.serialize(&mut to).expect("an answer is JSON");
    String::from_utf8(text).expect("JSON is text")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_are_written_as_javascript_writes_them() {
        let numbers = [40.0, -7.0, 0.0, -0.0, 0.5, -20.25, 0.1 + 0.2, 1e-7, 9e15];
        let written = "[40,-7,0,0,0.5,-20.25,0.30000000000000004,1e-7,9000000000000000]";
        assert_eq!(answer_text(&numbers), written);
        // As far out as nothing on a diagram is, each still says the same number.
        for far in [FAR, -FAR, 1e21, f64::MAX] {
            assert_eq!(answer_text(&far).parse(), Ok(far));
        }
    }
}
