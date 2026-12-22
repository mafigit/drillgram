//! `a.localeCompare(b)` as ICU's root order has it, for names in Latin letters: spaces and
//! punctuation, then symbols, digits and letters, whatever the accents. ICU's whole table is not in
//! the core: what it cannot decide it says.

use std::cmp::Ordering;

use unicode_normalization::UnicodeNormalization;

/// The characters of ASCII before the letters, in ICU's order; those between a tab and a carriage
/// return come before them, the other control characters count for nothing.
const BEFORE_LETTERS: &str = " _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$0123456789";

/// A character's place in the order; `Ok(None)` for one that only counts where all else is alike
/// (an accent), an error for one whose place the core does not know.
fn place(c: char) -> Result<Option<usize>, ()> {
    match c {
        '\t'..='\r' => Ok(Some(c as usize - '\t' as usize)),
        '\u{300}'..='\u{36F}' | '\0'..='\u{8}' | '\u{E}'..='\u{1F}' | '\u{7F}' => Ok(None),
        'a'..='z' | 'A'..='Z' => Ok(Some(100 + c.to_ascii_lowercase() as usize)),
        c => BEFORE_LETTERS.find(c).map(|at| Some(at + 10)).ok_or(()),
    }
}

/// Which of two names comes first; `None` where that hangs on a character the core has no place
/// for, or on accents or case alone.
pub(crate) fn compare(a: &str, b: &str) -> Option<Ordering> {
    if a == b {
        return Some(Ordering::Equal);
    }
    let places = |text: &str| -> Vec<Result<usize, ()>> {
        text.nfd().filter_map(|c| place(c).transpose()).collect()
    };
    let (a, b) = (places(a), places(b));
    for at in 0..a.len().max(b.len()) {
        let order = match (a.get(at), b.get(at)) {
            (Some(Ok(a)), Some(Ok(b))) => a.cmp(b),
            (Some(Err(())), _) | (_, Some(Err(()))) => return None,
            (None, _) => Ordering::Less,
            (_, None) => Ordering::Greater,
        };
        if order != Ordering::Equal {
            return Some(order);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn puts_names_as_icu_does() {
        // As `list.sort((a, b) => a.localeCompare(b))` of Node 26 (ICU 78) gives them.
        let sorted = [
            "", "\t", "\n", " ", "_", "-", ",", ";", ":", "!", "?", ".", "'", "\"", "(", ")", "[",
            "]", "{", "}", "@", "*", "/", "\\", "&", "#", "%", "`", "^", "+", "<", "=", ">", "|",
            "~", "$", "0", "10", "9", "a", "a b", "a-b", "ab", "äc", "b", "zz",
        ];
        for (i, a) in sorted.iter().enumerate() {
            for (j, b) in sorted.iter().enumerate() {
                assert_eq!(compare(a, b), Some(i.cmp(&j)), "{a:?} {b:?}");
            }
        }
    }

    #[test]
    fn says_what_it_cannot_decide() {
        assert_eq!(compare("a", "ä"), None);
        assert_eq!(compare("a", "A"), None);
        assert_eq!(compare("日", "a"), None);
        assert_eq!(compare("a日", "b日"), Some(Ordering::Less));
    }
}
