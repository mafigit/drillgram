//! About how wide a run is that no embedded font draws, where nobody can measure it: the server runs
//! an agent's tools without a client (J201), and a card a step too tall is better than no card.
//! Never where a client measures.
//!
//! The shares are of the font's size, one for each kind of grapheme cluster. They were chosen by hand
//! and then held against the browsers on 2026-12-29: 400 texts of ten kinds (arrows and signs, Greek,
//! Japanese, Chinese, Korean, emoji, Arabic, Hebrew, Hindi, Thai) in Chromium and WebKit, with the
//! fonts of one Linux desktop. The mean width of a cluster there, Chromium's and WebKit's:
//!
//! | kind | here | measured |
//! |---|---|---|
//! | emoji | 1.25 | 1.25, 1.25 |
//! | ideographs, kana, Hangul | 1.00 | 0.98, 0.98 |
//! | arrows, mathematical and other signs | 0.85 | 0.78, 0.81 |
//! | capitals | 0.70 | 0.70, 0.70 |
//! | Burmese letters | 0.90 | 0.89, 0.89 |
//! | Devanagari, Khmer and Lao letters | 0.70 | 0.69, 0.72 and 0.64, in both |
//! | other letters | 0.58 | 0.61, 0.61 (Thai 0.55) |
//! | anything else | 0.40 | 0.40, 0.42 |
//!
//! Lao, Khmer and Burmese were measured on five or six words each: with the share of other letters
//! their cards were too low. How far off a card and an arranged diagram are with these shares is held in
//! js/__tests__/guessedWidths.spec.ts. macOS and Windows have other fonts and were not measured.

use unicode_properties::{
    GeneralCategoryGroup as Group, UnicodeEmoji, UnicodeGeneralCategory,
    general_category::GeneralCategory as Category,
};
use unicode_segmentation::UnicodeSegmentation;

use super::roles::Role;

const EMOJI: f64 = 1.25;
const WIDE: f64 = 1.0;
const SIGN: f64 = 0.85;
const CAPITAL: f64 = 0.7;
const BURMESE: f64 = 0.9;
const STACKED: f64 = 0.7;
const LETTER: f64 = 0.58;
const OTHER: f64 = 0.4;

/// About how wide a run is in a role, in pixels.
pub(crate) fn about(role: Role, run: &str) -> f64 {
    run.graphemes(true).map(share).sum::<f64>() * role.font().size
}

/// A cluster's share of the font's size.
fn share(cluster: &str) -> f64 {
    let any = |is: fn(char) -> bool| cluster.chars().any(is);
    if any(|c| c == '\u{fe0f}' || shown_as_emoji(c)) {
        EMOJI
    } else if cluster.chars().all(draws_nothing_alone) {
        0.0
    } else if any(wide) {
        WIDE
    } else if any(|c| c.general_category_group() == Group::Symbol) {
        SIGN
    } else if any(char::is_uppercase) {
        CAPITAL
    } else if any(|c| matches!(c, '\u{1000}'..='\u{109f}')) {
        BURMESE
    } else if any(stacked) {
        STACKED
    } else if any(|c| c.general_category_group() == Group::Letter) {
        LETTER
    } else {
        OTHER
    }
}

/// Whether a character is an emoji without a selector behind it (✅, not ✓).
fn shown_as_emoji(c: char) -> bool {
    use unicode_properties::emoji::EmojiStatus as Is;
    matches!(
        c.emoji_status(),
        Is::EmojiPresentation
            | Is::EmojiPresentationAndModifierBase
            | Is::EmojiPresentationAndEmojiComponent
            | Is::EmojiPresentationAndModifierAndEmojiComponent
    )
}

/// A mark over another character, a sign of direction, a joiner. Not a mark that stands beside one, as the
/// Burmese vowels ာ and ါ, which are clusters of their own and as wide as a letter.
fn draws_nothing_alone(c: char) -> bool {
    matches!(
        c.general_category(),
        Category::NonspacingMark | Category::EnclosingMark | Category::Format
    )
}

/// Devanagari, Lao and Khmer: letters joined with others and with signs beside them, wider than one alone.
fn stacked(c: char) -> bool {
    matches!(c, '\u{0900}'..='\u{097f}' | '\u{0e80}'..='\u{0eff}' | '\u{1780}'..='\u{17ff}')
}

/// Ideographs, kana, Hangul and the signs as wide as they.
fn wide(c: char) -> bool {
    matches!(c,
        '\u{1100}'..='\u{115f}' | '\u{2e80}'..='\u{a4cf}' | '\u{ac00}'..='\u{d7a3}' | '\u{f900}'..='\u{faff}'
        | '\u{fe30}'..='\u{fe6f}' | '\u{ff00}'..='\u{ff60}' | '\u{ffe0}'..='\u{ffe6}' | '\u{20000}'..='\u{3fffd}'
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn role() -> Role {
        Role::named("description").expect("a role")
    }

    #[test]
    fn a_cluster_is_as_wide_as_its_kind() {
        for (cluster, wide) in [
            ("🚀", EMOJI),
            ("✅", EMOJI),
            ("⚠️", EMOJI),
            ("👩‍💻", EMOJI),
            ("🇩🇪", EMOJI),
            ("注", WIDE),
            ("サ", WIDE),
            ("주", WIDE),
            ("。", WIDE),
            ("𠀋", WIDE),
            ("→", SIGN),
            ("≤", SIGN),
            ("✓", SIGN),
            ("⚠", SIGN),
            ("Ω", CAPITAL),
            ("ω", LETTER),
            ("ي", LETTER),
            ("क्षि", STACKED),
            ("ก", LETTER),
            ("ກ", STACKED),
            ("ក", STACKED),
            ("က", BURMESE),
            ("،", OTHER),
            ("\u{2067}", 0.0),
            ("\u{301}", 0.0),
            ("\u{102c}", BURMESE),
        ] {
            assert_eq!(share(cluster), wide, "{cluster:?}");
        }
    }

    #[test]
    fn a_run_is_as_wide_as_its_clusters_in_the_size_of_its_role() {
        let size = role().font().size;
        assert_eq!(about(role(), ""), 0.0);
        assert_eq!(about(role(), "→注🚀"), (SIGN + WIDE + EMOJI) * size);
    }
}
