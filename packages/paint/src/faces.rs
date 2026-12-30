//! The fonts (fonts/, made by bin/fonts): the page's letters, in one file for each family and weight, and one of signs
//! those have not.

pub struct Face {
    pub mono: bool,
    pub weight: u16,
    pub data: &'static [u8],
}

macro_rules! face {
    ($mono:expr, $weight:expr, $file:literal) => {
        Face {
            mono: $mono,
            weight: $weight,
            data: include_bytes!(concat!("../fonts/", $file)),
        }
    };
}

pub static FACES: &[Face] = &[
    face!(false, 400, "sans-400.ttf"),
    face!(false, 500, "sans-500.ttf"),
    face!(false, 600, "sans-600.ttf"),
    face!(true, 400, "mono-400.ttf"),
    face!(true, 600, "mono-600.ttf"),
    face!(false, 400, "signs.ttf"),
];

/// The face of the signs, for every family and weight.
pub const SIGNS: usize = 5;

/// The face CSS takes for a weight, of 400, 500 and 600 or of 400 and 600.
pub fn face_of(mono: bool, weight: u16) -> usize {
    let weight = match (mono, weight) {
        (_, 0..=400) | (true, 401..=500) => 400,
        (false, 401..=500) => 500,
        _ => 600,
    };
    FACES[..SIGNS]
        .iter()
        .position(|face| face.mono == mono && face.weight == weight)
        .expect("a face of each weight")
}
