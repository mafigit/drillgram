//! Raw DEFLATE (RFC 1951), unpacked, as `diagram/inflate.ts` takes it: a page of a draw.io file, and
//! the diagram a `.drawio.png` carries. No crate: one that unpacks streams brings more than this, and
//! says of a broken one other things than the reference does (which takes codes that are not whole).

use crate::import::Stop;
use crate::import::pattern::give_up;

/// The words for a page, or a text in a PNG, that cannot be unpacked.
pub(super) const CANNOT: &str = "This packed draw.io page cannot be unpacked. Open it in draw.io and save it again, or turn \"Compressed\" off in its File > Properties.";
/// The most one stream may unpack to. A thousandth of it, packed, is enough to say as much: the
/// reference goes on until its engine's memory is full.
const MOST: usize = 64 << 20;

/// Where each length code (257 to 285) starts, and how many more bits it reads.
const LENGTHS: [(u16, u8); 29] = [
    (3, 0),
    (4, 0),
    (5, 0),
    (6, 0),
    (7, 0),
    (8, 0),
    (9, 0),
    (10, 0),
    (11, 1),
    (13, 1),
    (15, 1),
    (17, 1),
    (19, 2),
    (23, 2),
    (27, 2),
    (31, 2),
    (35, 3),
    (43, 3),
    (51, 3),
    (59, 3),
    (67, 4),
    (83, 4),
    (99, 4),
    (115, 4),
    (131, 5),
    (163, 5),
    (195, 5),
    (227, 5),
    (258, 0),
];
/// The order the lengths of the code lengths' code come in.
const CODE_LENGTHS: [usize; 19] = [
    16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];

/// Where a distance code (0 to 29) starts, and how many more bits it reads.
fn distance(code: u16) -> (usize, u8) {
    match code {
        0..=3 => (usize::from(code) + 1, 0),
        _ => {
            let more = code / 2 - 1;
            (((2 + usize::from(code % 2)) << more) + 1, more as u8)
        }
    }
}

/// A Huffman code, canonical: how many codes there are of each length, and the symbols in order.
struct Code {
    counts: [u16; 16],
    symbols: Vec<u16>,
}

impl Code {
    fn new(lengths: &[u8]) -> Code {
        let mut counts = [0; 16];
        for length in lengths.iter().filter(|length| **length > 0) {
            counts[usize::from(*length)] += 1;
        }
        let mut symbols: Vec<u16> = (0..lengths.len() as u16)
            .filter(|symbol| lengths[usize::from(*symbol)] > 0)
            .collect();
        symbols.sort_by_key(|symbol| lengths[usize::from(*symbol)]);
        Code { counts, symbols }
    }
}

struct Bits<'b> {
    input: &'b [u8],
    at: usize,
    held: u32,
    count: u8,
}

impl Bits<'_> {
    fn take(&mut self, need: u8) -> Option<usize> {
        while self.count < need {
            self.held |= u32::from(*self.input.get(self.at)?) << self.count;
            self.at += 1;
            self.count += 8;
        }
        let value = self.held & ((1 << need) - 1);
        self.held >>= need;
        self.count -= need;
        Some(value as usize)
    }

    fn symbol(&mut self, code: &Code) -> Option<u16> {
        let (mut value, mut first, mut index) = (0, 0, 0);
        for count in &code.counts[1..] {
            value |= self.take(1)?;
            let count = usize::from(*count);
            if value - first < count {
                return Some(code.symbols[index + value - first]);
            }
            index += count;
            first = (first + count) << 1;
            value <<= 1;
        }
        None
    }

    /// The two codes a block brings of its own.
    fn codes(&mut self) -> Option<(Code, Code)> {
        let literals = self.take(5)? + 257;
        let distances = self.take(5)? + 1;
        let lengths = self.take(4)? + 4;
        if literals > 286 || distances > 30 {
            return None;
        }
        let mut of_lengths = [0; 19];
        for at in &CODE_LENGTHS[..lengths] {
            of_lengths[*at] = self.take(3)? as u8;
        }
        let of_lengths = Code::new(&of_lengths);
        let mut lengths: Vec<u8> = Vec::with_capacity(literals + distances);
        while lengths.len() < literals + distances {
            let (value, repeat) = match self.symbol(&of_lengths)? {
                16 => (*lengths.last()?, 3 + self.take(2)?),
                17 => (0, 3 + self.take(3)?),
                18 => (0, 11 + self.take(7)?),
                length => (length as u8, 1),
            };
            lengths.resize(lengths.len() + repeat, value);
        }
        if lengths.len() > literals + distances || lengths[256] == 0 {
            return None;
        }
        Some((
            Code::new(&lengths[..literals]),
            Code::new(&lengths[literals..]),
        ))
    }
}

fn unpacked(input: &[u8]) -> Option<Vec<u8>> {
    let mut bits = Bits {
        input,
        at: 0,
        held: 0,
        count: 0,
    };
    let mut out: Vec<u8> = Vec::with_capacity((input.len() * 4).min(MOST));
    loop {
        let is_last = bits.take(1)? == 1;
        let (literals, distances) = match bits.take(2)? {
            0 => {
                // Stored: from the next byte, its length and that length's complement, then the bytes.
                (bits.held, bits.count) = (0, 0);
                let head = input.get(bits.at..bits.at + 4)?;
                let length = u16::from_le_bytes([head[0], head[1]]);
                if length != !u16::from_le_bytes([head[2], head[3]]) {
                    return None;
                }
                let from = bits.at + 4;
                bits.at = from + usize::from(length);
                out.extend_from_slice(input.get(from..bits.at)?);
                if is_last {
                    return Some(out);
                }
                continue;
            }
            1 => {
                let mut lengths = [8; 288];
                lengths[144..256].fill(9);
                lengths[256..280].fill(7);
                (Code::new(&lengths), Code::new(&[5; 30]))
            }
            2 => bits.codes()?,
            _ => return None,
        };
        loop {
            if out.len() > MOST {
                give_up("a packed text that unpacks to more than 64 MB");
                return None;
            }
            let symbol = bits.symbol(&literals)?;
            match symbol {
                0..256 => out.push(symbol as u8),
                256 => break,
                _ => {
                    let (base, more) = *LENGTHS.get(usize::from(symbol) - 257)?;
                    let length = usize::from(base) + bits.take(more)?;
                    let (base, more) = distance(bits.symbol(&distances)?);
                    let from = out.len().checked_sub(base + bits.take(more)?)?;
                    if from + length <= out.len() {
                        out.extend_from_within(from..from + length);
                    } else {
                        for at in from..from + length {
                            out.push(out[at]);
                        }
                    }
                }
            }
        }
        if is_last {
            return Some(out);
        }
    }
}

/// The bytes of a raw DEFLATE stream, unpacked, or the words the reference refuses it with.
pub(super) fn inflate(input: &[u8]) -> Result<Vec<u8>, Stop> {
    unpacked(input).ok_or_else(|| Stop::whole(CANNOT))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import::pattern::{begin, given_up};

    #[test]
    fn unpacks_each_kind_of_block() {
        // Stored, then with the fixed codes: "abc", and "aaaaaaaaaa" as a letter and one repeat.
        let stored = [0x01, 0x03, 0x00, 0xfc, 0xff, b'a', b'b', b'c'];
        assert_eq!(unpacked(&stored).as_deref(), Some(&b"abc"[..]));
        assert_eq!(
            unpacked(&[0x4b, 0x4c, 0x84, 0x01, 0x00]).as_deref(),
            Some(&b"aaaaaaaaaa"[..])
        );
    }

    #[test]
    fn refuses_a_broken_stream() {
        for broken in [
            &[][..],
            &[0x07],
            &[0x4b],
            &[0x01, 0x03, 0x00, 0xfc, 0xfe, b'a', b'b', b'c'],
            &[0x01, 0x03, 0x00, 0xfc, 0xff, b'a'],
        ] {
            assert!(matches!(inflate(broken), Err(Stop::Refused { .. })));
        }
    }

    #[test]
    fn knows_the_distances() {
        let known: Vec<(usize, u8)> = [0, 3, 4, 5, 6, 29].map(distance).to_vec();
        assert_eq!(known, [(1, 0), (4, 0), (5, 1), (7, 1), (9, 2), (24577, 13)]);
    }

    #[test]
    fn stops_before_the_memory_is_full() {
        // One block of the fixed codes: a letter, then 258 of it over and over (length code 285 is
        // 11000101, distance code 0 is 00000).
        begin();
        let mut bits: Vec<bool> = [true, true, false].to_vec();
        bits.extend([false, false, true, true, false, false, false, true]);
        for _ in 0..300_000 {
            bits.extend([true, true, false, false, false, true, false, true]);
            bits.extend([false; 5]);
        }
        let bytes: Vec<u8> = bits
            .chunks(8)
            .map(|chunk| {
                chunk
                    .iter()
                    .enumerate()
                    .map(|(at, bit)| u8::from(*bit) << at)
                    .sum()
            })
            .collect();
        assert!(unpacked(&bytes).is_none());
        assert!(given_up().is_some_and(|why| why.contains("64 MB")));
        begin();
    }
}
