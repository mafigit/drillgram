//! Maps and sets that hash their keys with a short sum: `HashMap`, `HashSet`, `IndexMap` and
//! `IndexSet` as elsewhere, made with `default()` instead of `new()`.
//!
//! Nearly every key is an id, and opening a large workspace looks up some hundred thousand of them.
//! Rust's own way of hashing (SipHash) guards a server from who sends keys that all fall on one place;
//! it was a third of what a change took and a sixth of opening, and in WebAssembly it guards nothing:
//! its secret is the same two numbers in every page. Nothing may walk a `HashMap` or a `HashSet`
//! where the order shows; it never could, for on a phone it is another one each time.

use std::hash::{BuildHasherDefault, Hasher};

pub type HashMap<K, V> = std::collections::HashMap<K, V, BuildHasherDefault<Quick>>;
pub type HashSet<K> = std::collections::HashSet<K, BuildHasherDefault<Quick>>;
pub type IndexMap<K, V> = indexmap::IndexMap<K, V, BuildHasherDefault<Quick>>;
pub type IndexSet<K> = indexmap::IndexSet<K, BuildHasherDefault<Quick>>;

/// Eight bytes at a time, each turned into what came before and multiplied by an odd number (2⁶⁴ by
/// the golden ratio), which carries every bit upwards; the end carries the upper bits down again, as
/// a table takes its place from the lowest bits and tells keys apart by the highest.
#[derive(Clone, Copy, Default)]
pub struct Quick(u64);

const BY: u64 = 0x9E37_79B9_7F4A_7C15;

impl Quick {
    fn add(&mut self, word: u64) {
        self.0 = (self.0.rotate_left(5) ^ word).wrapping_mul(BY);
    }
}

impl Hasher for Quick {
    /// Not written anew at every map: it is most of what hashing takes in the build.
    #[inline(never)]
    fn write(&mut self, bytes: &[u8]) {
        let (words, rest) = bytes.as_chunks::<8>();
        for word in words {
            self.add(u64::from_le_bytes(*word));
        }
        // The length with the rest, so that "a" and "a\0" are not alike.
        self.add(rest.iter().fold(bytes.len() as u64, |last, byte| {
            last << 8 | u64::from(*byte)
        }));
    }

    fn write_u8(&mut self, n: u8) {
        self.add(n.into());
    }

    fn write_u32(&mut self, n: u32) {
        self.add(n.into());
    }

    fn write_u64(&mut self, n: u64) {
        self.add(n);
    }

    fn write_usize(&mut self, n: usize) {
        self.add(n as u64);
    }

    fn finish(&self) -> u64 {
        (self.0 ^ self.0 >> 32).wrapping_mul(BY)
    }
}

#[cfg(test)]
mod tests {
    use std::hash::BuildHasher;

    use super::HashMap;

    /// The most keys that share one place of a table twice as large as there are keys, and the most
    /// that share what a table tells the keys of a place apart by (hashbrown: the highest 7 bits).
    fn crowds(keys: &[String]) -> (usize, usize) {
        let by = HashMap::<&str, ()>::default();
        let size = (keys.len() * 2).next_power_of_two();
        let (mut places, mut tags) = (vec![0; size], vec![0; 128]);
        for key in keys {
            let sum = by.hasher().hash_one(key.as_str());
            places[sum as usize & (size - 1)] += 1;
            tags[(sum >> 57) as usize] += 1;
        }
        (
            places.into_iter().max().unwrap_or(0),
            tags.into_iter().max().unwrap_or(0),
        )
    }

    /// Ids as they are in workspaces: counted up, made by a browser, long with one end alike, and
    /// short. By chance 10,000 keys on 32,768 places come to five or six on the fullest one, and 78
    /// to a tag.
    #[test]
    fn ids_spread_over_a_table() {
        let many = 0..10_000_u64;
        let uuid = |n: u64| {
            let (a, b) = (n.wrapping_mul(super::BY), (n + 7).wrapping_mul(super::BY));
            format!(
                "{:08x}-{:04x}-4{:03x}-8{:03x}-{:012x}",
                a as u32,
                a as u16,
                a >> 52,
                b >> 52,
                b >> 16
            )
        };
        for (kind, keys) in [
            (
                "counted",
                many.clone().map(|n| format!("o{n}")).collect::<Vec<_>>(),
            ),
            (
                "counted at the front",
                many.clone()
                    .map(|n| format!("{n}-of-a-long-name"))
                    .collect(),
            ),
            (
                "counted in the middle",
                many.clone()
                    .map(|n| format!("Part {n:05}x.3.1 of all"))
                    .collect(),
            ),
            ("made by a browser", many.clone().map(uuid).collect()),
            ("numbers alone", many.map(|n| n.to_string()).collect()),
        ] {
            let (place, tag) = crowds(&keys);
            assert!(place <= 8, "{kind}: {place} on one place");
            assert!(tag <= 160, "{kind}: {tag} with one tag");
        }
    }

    #[test]
    fn keys_that_differ_in_their_length_alone_are_told_apart() {
        let by = HashMap::<&str, ()>::default();
        let sums: std::collections::BTreeSet<u64> = (0..40)
            .map(|n| by.hasher().hash_one("\0".repeat(n).as_str()))
            .collect();
        assert_eq!(sums.len(), 40);
    }
}
