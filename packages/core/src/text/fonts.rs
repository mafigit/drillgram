//! The fonts the core measures with: static instances of Geist and Geist Mono, one per subset of
//! the web's font files and weight, made by `bin/fonts` into `fonts/` with `faces.json` beside
//! them (the subsets' `unicode-range`s, in the order the web's CSS declares them). They carry
//! advances, kerning and substitutions, no outlines: the core measures, a client draws.

use std::sync::OnceLock;

use serde::Deserialize;

use super::roles::Family;

/// The instances, by the name `faces.json` gives each.
const FILES: [(&str, &[u8]); 27] = [
    (
        "geist-cyrillic-400.ttf",
        include_bytes!("../../fonts/geist-cyrillic-400.ttf"),
    ),
    (
        "geist-cyrillic-500.ttf",
        include_bytes!("../../fonts/geist-cyrillic-500.ttf"),
    ),
    (
        "geist-cyrillic-600.ttf",
        include_bytes!("../../fonts/geist-cyrillic-600.ttf"),
    ),
    (
        "geist-cyrillic-ext-400.ttf",
        include_bytes!("../../fonts/geist-cyrillic-ext-400.ttf"),
    ),
    (
        "geist-cyrillic-ext-500.ttf",
        include_bytes!("../../fonts/geist-cyrillic-ext-500.ttf"),
    ),
    (
        "geist-cyrillic-ext-600.ttf",
        include_bytes!("../../fonts/geist-cyrillic-ext-600.ttf"),
    ),
    (
        "geist-latin-400.ttf",
        include_bytes!("../../fonts/geist-latin-400.ttf"),
    ),
    (
        "geist-latin-500.ttf",
        include_bytes!("../../fonts/geist-latin-500.ttf"),
    ),
    (
        "geist-latin-600.ttf",
        include_bytes!("../../fonts/geist-latin-600.ttf"),
    ),
    (
        "geist-latin-ext-400.ttf",
        include_bytes!("../../fonts/geist-latin-ext-400.ttf"),
    ),
    (
        "geist-latin-ext-500.ttf",
        include_bytes!("../../fonts/geist-latin-ext-500.ttf"),
    ),
    (
        "geist-latin-ext-600.ttf",
        include_bytes!("../../fonts/geist-latin-ext-600.ttf"),
    ),
    (
        "geist-mono-cyrillic-400.ttf",
        include_bytes!("../../fonts/geist-mono-cyrillic-400.ttf"),
    ),
    (
        "geist-mono-cyrillic-600.ttf",
        include_bytes!("../../fonts/geist-mono-cyrillic-600.ttf"),
    ),
    (
        "geist-mono-cyrillic-ext-400.ttf",
        include_bytes!("../../fonts/geist-mono-cyrillic-ext-400.ttf"),
    ),
    (
        "geist-mono-cyrillic-ext-600.ttf",
        include_bytes!("../../fonts/geist-mono-cyrillic-ext-600.ttf"),
    ),
    (
        "geist-mono-latin-400.ttf",
        include_bytes!("../../fonts/geist-mono-latin-400.ttf"),
    ),
    (
        "geist-mono-latin-600.ttf",
        include_bytes!("../../fonts/geist-mono-latin-600.ttf"),
    ),
    (
        "geist-mono-latin-ext-400.ttf",
        include_bytes!("../../fonts/geist-mono-latin-ext-400.ttf"),
    ),
    (
        "geist-mono-latin-ext-600.ttf",
        include_bytes!("../../fonts/geist-mono-latin-ext-600.ttf"),
    ),
    (
        "geist-mono-symbols2-400.ttf",
        include_bytes!("../../fonts/geist-mono-symbols2-400.ttf"),
    ),
    (
        "geist-mono-symbols2-600.ttf",
        include_bytes!("../../fonts/geist-mono-symbols2-600.ttf"),
    ),
    (
        "geist-mono-vietnamese-400.ttf",
        include_bytes!("../../fonts/geist-mono-vietnamese-400.ttf"),
    ),
    (
        "geist-mono-vietnamese-600.ttf",
        include_bytes!("../../fonts/geist-mono-vietnamese-600.ttf"),
    ),
    (
        "geist-vietnamese-400.ttf",
        include_bytes!("../../fonts/geist-vietnamese-400.ttf"),
    ),
    (
        "geist-vietnamese-500.ttf",
        include_bytes!("../../fonts/geist-vietnamese-500.ttf"),
    ),
    (
        "geist-vietnamese-600.ttf",
        include_bytes!("../../fonts/geist-vietnamese-600.ttf"),
    ),
];

const DESCRIBED: &str = include_str!("../../fonts/faces.json");

#[derive(Deserialize)]
struct Described {
    upem: f64,
    families: Families,
}

#[derive(Deserialize)]
struct Families {
    sans: DescribedFamily,
    mono: DescribedFamily,
}

#[derive(Deserialize)]
struct DescribedFamily {
    faces: Vec<DescribedFace>,
}

#[derive(Deserialize)]
struct DescribedFace {
    subset: String,
    files: indexmap::IndexMap<String, String>,
    ranges: Vec<(u32, u32)>,
}

/// The boldest instance of both families.
const BOLDEST: u16 = 600;

/// A subset of a family: the characters it is for, and its instance at each weight.
pub struct Face {
    pub subset: String,
    ranges: Vec<(u32, u32)>,
    weights: Vec<(u16, rustybuzz::Face<'static>)>,
}

impl Face {
    /// Whether its `unicode-range` holds a character.
    pub fn in_range(&self, c: char) -> bool {
        let c = c as u32;
        self.ranges
            .iter()
            .any(|&(first, last)| first <= c && c <= last)
    }

    /// Its instance at a weight, the boldest for what is bolder. Every face has every other
    /// weight of its family.
    pub fn at(&self, weight: u16) -> &rustybuzz::Face<'static> {
        &self
            .weights
            .iter()
            .find(|(w, _)| *w == weight.min(BOLDEST))
            .expect("the family has the weight of every role")
            .1
    }

    /// Whether it has a glyph of its own for a character (any of its weights: they hold the same).
    pub fn has_glyph(&self, c: char) -> bool {
        self.weights[0].1.glyph_index(c).is_some()
    }
}

/// The faces of both families, each in the order of the web's CSS, and the units of an em.
pub struct Fonts {
    pub upem: f64,
    sans: Vec<Face>,
    mono: Vec<Face>,
}

impl Fonts {
    /// The faces of a family, in the order the CSS declares them.
    pub fn faces(&self, family: Family) -> &[Face] {
        match family {
            Family::Sans => &self.sans,
            Family::Mono => &self.mono,
        }
    }
}

fn bytes_of(name: &str) -> &'static [u8] {
    FILES
        .iter()
        .find(|(file, _)| *file == name)
        .unwrap_or_else(|| panic!("fonts/{name} is embedded"))
        .1
}

fn family(described: DescribedFamily) -> Vec<Face> {
    described
        .faces
        .into_iter()
        .map(|face| Face {
            subset: face.subset,
            ranges: face.ranges,
            weights: face
                .files
                .iter()
                .map(|(weight, file)| {
                    let weight = weight.parse().expect("a weight is a number");
                    let font = rustybuzz::Face::from_slice(bytes_of(file), 0)
                        .unwrap_or_else(|| panic!("fonts/{file} is a font"));
                    (weight, font)
                })
                .collect(),
        })
        .collect()
}

/// The fonts, read once.
pub fn fonts() -> &'static Fonts {
    static FONTS: OnceLock<Fonts> = OnceLock::new();
    FONTS.get_or_init(|| {
        let described: Described =
            serde_json::from_str(DESCRIBED).expect("fonts/faces.json is read");
        Fonts {
            upem: described.upem,
            sans: family(described.families.sans),
            mono: family(described.families.mono),
        }
    })
}

#[cfg(test)]
pub(super) fn embedded_files() -> Vec<&'static str> {
    FILES.iter().map(|(name, _)| *name).collect()
}
