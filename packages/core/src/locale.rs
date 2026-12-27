//! `a.localeCompare(b)` as ICU's root order has it, for names in Latin letters: spaces and
//! punctuation, then symbols, digits and letters, whatever the accents. ICU's whole table is not in
//! the core: what it cannot decide `compare` says; `order` puts it somewhere all the same, for a list
//! a person picks from.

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

/// A letter ICU puts beside letters of the alphabet, by those.
fn letters(c: char) -> Option<&'static str> {
    Some(match c {
        'ß' => "ss",
        'æ' => "ae",
        'Æ' => "AE",
        'œ' => "oe",
        'Œ' => "OE",
        'ø' => "o",
        'Ø' => "O",
        'ł' => "l",
        'Ł' => "L",
        'đ' => "d",
        'Đ' => "D",
        _ => return None,
    })
}

/// A name as `order` compares it: its letters, its accents (each letter's after it), its case.
#[derive(PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Key {
    places: Vec<(u8, u32)>,
    accents: Vec<u32>,
    cases: Vec<bool>,
}

/// Where a name stands among others in a list for a person: as `localeCompare` has names in Latin
/// letters, accents counting where the letters are alike and case where those are too. Signs the core
/// has no place for come after ASCII's and before the digits, letters of other scripts after the Latin
/// ones, each by their code points: near ICU's order, not always it.
pub(crate) fn order(name: &str) -> Key {
    let mut key = Key {
        places: Vec::new(),
        accents: Vec::new(),
        cases: Vec::new(),
    };
    let mut add = |c: char| {
        let at = match place(c) {
            Ok(None) => {
                if c >= '\u{300}' {
                    key.accents.push(c as u32);
                }
                return;
            }
            Ok(Some(at)) if at >= 100 => (3, at as u32),
            Ok(Some(at)) if c.is_ascii_digit() => (2, at as u32),
            Ok(Some(at)) => (0, at as u32),
            Err(()) if c.is_alphanumeric() => (4, c as u32),
            Err(()) => (1, c as u32),
        };
        key.places.push(at);
        key.accents.push(0);
        key.cases.push(c.is_uppercase());
    };
    for c in name.nfd() {
        match letters(c) {
            Some(alike) => {
                alike.chars().for_each(&mut add);
                // Told from the letters it stands beside, as by an accent.
                add('\u{338}');
            }
            None => add(c),
        }
    }
    key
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
    fn orders_a_list_by_letters_then_accents_then_case() {
        // As `list.sort((a, b) => a.localeCompare(b))` of Node 26 (ICU 78) gives them.
        let sorted = [
            "-dash",
            "– dash",
            "→ next",
            "3D",
            "a b",
            "ab",
            "Æon",
            "af",
            "apfel",
            "Apfel",
            "äpfel",
            "Äpfel",
            "ete",
            "Eté",
            "été",
            "Łódź",
            "lz",
            "Öl",
            "Ørsted",
            "Oz",
            "Strasse 10",
            "Straße 2",
            "zebra",
            "Яблоко",
            "日本",
        ];
        for pair in sorted.windows(2) {
            assert!(order(pair[0]) < order(pair[1]), "{pair:?}");
        }
        assert!(order("same") == order("same"));
    }

    #[test]
    fn says_what_it_cannot_decide() {
        assert_eq!(compare("a", "ä"), None);
        assert_eq!(compare("a", "A"), None);
        assert_eq!(compare("日", "a"), None);
        assert_eq!(compare("a日", "b日"), Some(Ordering::Less));
    }
}
