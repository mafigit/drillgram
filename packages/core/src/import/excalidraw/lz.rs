//! `lzBase64Text`: a drawing packed with LZ-String's `compressToBase64`, as Excalidraw for Obsidian
//! keeps it by default, unpacked. Six bits a character, the most significant first; then codes of a
//! growing width into a dictionary of the strings seen so far, where 0 and 1 bring an 8- or 16-bit
//! character, and 2 ends the text.

use crate::import::pattern::give_up;

/// The most UTF-16 units a drawing unpacks to here. Each code may bring a string one longer than the
/// last, so that a few hundred kilobytes make gigabytes; there the reference runs out of memory.
const MOST: usize = 1 << 26;

struct Bits<'p> {
    packed: &'p [u8],
    at: usize,
    bit: u8,
}

fn six_bits(c: u8) -> Option<u8> {
    Some(match c {
        b'A'..=b'Z' => c - b'A',
        b'a'..=b'z' => c - b'a' + 26,
        b'0'..=b'9' => c - b'0' + 52,
        b'+' => 62,
        b'/' => 63,
        // 64, whose six bits are none.
        b'=' => 0,
        _ => return None,
    })
}

impl Bits<'_> {
    fn read(&mut self, width: u32) -> Option<usize> {
        let mut value = 0;
        for power in 0..width {
            let six = six_bits(*self.packed.get(self.at)?)?;
            if six & self.bit != 0 {
                value |= 1 << power;
            }
            self.bit >>= 1;
            if self.bit == 0 {
                self.bit = 32;
                self.at += 1;
            }
        }
        Some(value)
    }

    /// The character a code 0 (8 bits) or 1 (16 bits) brings.
    fn unit(&mut self, code: usize) -> Option<u16> {
        self.read(if code == 0 { 8 } else { 16 }).map(|n| n as u16)
    }
}

/// The text packed; none for what is not packed so.
pub(super) fn unpacked(packed: &str) -> Option<String> {
    let packed = packed.as_bytes();
    if packed.iter().any(|c| six_bits(*c).is_none()) {
        return None;
    }
    let mut bits = Bits {
        packed,
        at: 0,
        bit: 32,
    };
    let first = bits.read(2)?;
    if first == 2 {
        return Some(String::new());
    }
    let mut out = vec![bits.unit(first)?];
    // Each string of the dictionary is a stretch of what is unpacked: where it starts and how long
    // it is. The first three codes are signs.
    let mut dictionary: Vec<(usize, usize)> = vec![(0, 0), (0, 0), (0, 0), (0, 1)];
    let mut word = (0, 1);
    let mut width = 3;
    let mut enlarge_in = 4_usize;
    let mut enlarge = |width: &mut u32| {
        enlarge_in -= 1;
        if enlarge_in == 0 {
            enlarge_in = 1 << *width;
            *width += 1;
        }
    };
    loop {
        let code = bits.read(width)?;
        let at = out.len();
        let entry = match code {
            2 => break,
            0 | 1 => {
                out.push(bits.unit(code)?);
                dictionary.push((at, 1));
                enlarge(&mut width);
                (at, 1)
            }
            _ => {
                // The one not there yet is the last word and its first character again.
                let (from, length) = match dictionary.get(code) {
                    Some(entry) => *entry,
                    None if code == dictionary.len() => (word.0, word.1 + 1),
                    None => return None,
                };
                if at + length > MOST {
                    give_up("a packed drawing that unpacks to more than the core holds");
                    return None;
                }
                for k in 0..length {
                    out.push(out[from + k]);
                }
                (at, length)
            }
        };
        // The last word and the first character of this one, which follows it.
        dictionary.push((word.0, word.1 + 1));
        word = entry;
        enlarge(&mut width);
    }
    String::from_utf16(&out)
        .map_err(|_| give_up("a text with half of a character"))
        .ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import::pattern::{begin, given_up};

    #[test]
    fn unpacks_words_seen_before() {
        assert_eq!(
            unpacked("IY3AEwEbeinppGUg====").as_deref(),
            Some("aaaaaaa abab \u{65e5} abab")
        );
        assert_eq!(unpacked("Q===").as_deref(), Some(""));
        for broken in ["", "I", "IY3AEwEbein", "IY3A EwE", "!", "77777"] {
            assert_eq!(unpacked(broken), None, "{broken}");
        }
    }

    #[test]
    fn stops_before_the_memory_is_full() {
        // An `a`, then the code of the dictionary's next string over and over: each a character longer.
        begin();
        let mut bits: Vec<bool> = Vec::new();
        let mut put = |value: usize, width: u32| {
            bits.extend((0..width).map(|at| value >> at & 1 == 1));
        };
        put(0, 2);
        put(usize::from(b'a'), 8);
        let (mut code, mut width, mut enlarge_in) = (4, 3, 4);
        for _ in 0..20_000 {
            put(code, width);
            code += 1;
            enlarge_in -= 1;
            if enlarge_in == 0 {
                enlarge_in = 1 << width;
                width += 1;
            }
        }
        let signs = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let packed: String = bits
            .chunks(6)
            .map(|six| {
                let of = |at: usize| usize::from(six.get(at) == Some(&true)) << (5 - at);
                char::from(signs[(0..6).map(of).sum::<usize>()])
            })
            .collect();
        assert_eq!(unpacked(&packed), None);
        assert!(given_up().is_some_and(|why| why.contains("more than the core holds")));
        begin();
    }
}
