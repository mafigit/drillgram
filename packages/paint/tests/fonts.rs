//! The letters stand where the core measured them: each is as wide in the painter's fonts as in the core's.

use skrifa::{Font, GlyphId};

fn font(path: String) -> Font {
    Font::new(std::fs::read(&path).expect(&path), 0).expect(&path)
}

fn advance(font: &Font, c: u32) -> Option<f32> {
    let sign = font
        .charmap()
        .map_unicode(c)
        .filter(|sign| *sign != GlyphId::NOTDEF)?;
    Some(font.glyph_metrics().h_advance(sign))
}

#[test]
fn a_letter_is_as_wide_as_the_core_measures_it() {
    let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/../core/fonts/");
    for (family, stem, weights) in [
        ("sans", "geist", &[400, 500, 600][..]),
        ("mono", "geist-mono", &[400, 600]),
    ] {
        for weight in weights {
            let ours = font(format!(
                "{}/fonts/{family}-{weight}.ttf",
                env!("CARGO_MANIFEST_DIR")
            ));
            for (subset, letters) in [
                ("latin", "AVoilà & 0123?"),
                ("latin-ext", "ŽžŁőş"),
                ("cyrillic", "Кінь"),
                ("vietnamese", "ệữ"),
            ] {
                let core = font(format!("{folder}{stem}-{subset}-{weight}.ttf"));
                for c in letters.chars() {
                    assert!(
                        advance(&ours, c.into()).is_some(),
                        "{family} {weight} has no {c}"
                    );
                }
                for (c, _) in core.charmap().unicodes() {
                    if let Some(wide) = advance(&ours, c) {
                        assert_eq!(Some(wide), advance(&core, c), "{family} {weight} {c:#x}");
                    }
                }
            }
        }
    }
}
