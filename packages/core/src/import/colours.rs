//! The colours of a file as ours: a name of CSS, `rgb()` or a value as `#rrggbb` (`cssColours.ts`),
//! and the nearest of the colours a line or a card can have (`nearestLineColour`,
//! `nearestFillColour` of `diagram/model.ts`), by hue.

use super::pattern::pattern;
use crate::boxes::{FILL_COLOURS, LINE_COLOURS};
use crate::js::{lower, round, trim};

/// `CSS_COLOURS`: facts of the standard (CSS Color Module Level 4), in the order of their names.
#[rustfmt::skip]
const CSS_COLOURS: &[(&str, u32)] = &[
    ("aliceblue", 0xf0f8ff), ("antiquewhite", 0xfaebd7), ("aqua", 0x00ffff),
    ("aquamarine", 0x7fffd4), ("azure", 0xf0ffff), ("beige", 0xf5f5dc), ("bisque", 0xffe4c4),
    ("black", 0x000000), ("blanchedalmond", 0xffebcd), ("blue", 0x0000ff), ("blueviolet", 0x8a2be2),
    ("brown", 0xa52a2a), ("burlywood", 0xdeb887), ("cadetblue", 0x5f9ea0), ("chartreuse", 0x7fff00),
    ("chocolate", 0xd2691e), ("coral", 0xff7f50), ("cornflowerblue", 0x6495ed),
    ("cornsilk", 0xfff8dc), ("crimson", 0xdc143c), ("cyan", 0x00ffff), ("darkblue", 0x00008b),
    ("darkcyan", 0x008b8b), ("darkgoldenrod", 0xb8860b), ("darkgray", 0xa9a9a9),
    ("darkgreen", 0x006400), ("darkgrey", 0xa9a9a9), ("darkkhaki", 0xbdb76b),
    ("darkmagenta", 0x8b008b), ("darkolivegreen", 0x556b2f), ("darkorange", 0xff8c00),
    ("darkorchid", 0x9932cc), ("darkred", 0x8b0000), ("darksalmon", 0xe9967a),
    ("darkseagreen", 0x8fbc8f), ("darkslateblue", 0x483d8b), ("darkslategray", 0x2f4f4f),
    ("darkslategrey", 0x2f4f4f), ("darkturquoise", 0x00ced1), ("darkviolet", 0x9400d3),
    ("deeppink", 0xff1493), ("deepskyblue", 0x00bfff), ("dimgray", 0x696969), ("dimgrey", 0x696969),
    ("dodgerblue", 0x1e90ff), ("firebrick", 0xb22222), ("floralwhite", 0xfffaf0),
    ("forestgreen", 0x228b22), ("fuchsia", 0xff00ff), ("gainsboro", 0xdcdcdc),
    ("ghostwhite", 0xf8f8ff), ("gold", 0xffd700), ("goldenrod", 0xdaa520), ("gray", 0x808080),
    ("green", 0x008000), ("greenyellow", 0xadff2f), ("grey", 0x808080), ("honeydew", 0xf0fff0),
    ("hotpink", 0xff69b4), ("indianred", 0xcd5c5c), ("indigo", 0x4b0082), ("ivory", 0xfffff0),
    ("khaki", 0xf0e68c), ("lavender", 0xe6e6fa), ("lavenderblush", 0xfff0f5),
    ("lawngreen", 0x7cfc00), ("lemonchiffon", 0xfffacd), ("lightblue", 0xadd8e6),
    ("lightcoral", 0xf08080), ("lightcyan", 0xe0ffff), ("lightgoldenrodyellow", 0xfafad2),
    ("lightgray", 0xd3d3d3), ("lightgreen", 0x90ee90), ("lightgrey", 0xd3d3d3),
    ("lightpink", 0xffb6c1), ("lightsalmon", 0xffa07a), ("lightseagreen", 0x20b2aa),
    ("lightskyblue", 0x87cefa), ("lightslategray", 0x778899), ("lightslategrey", 0x778899),
    ("lightsteelblue", 0xb0c4de), ("lightyellow", 0xffffe0), ("lime", 0x00ff00),
    ("limegreen", 0x32cd32), ("linen", 0xfaf0e6), ("magenta", 0xff00ff), ("maroon", 0x800000),
    ("mediumaquamarine", 0x66cdaa), ("mediumblue", 0x0000cd), ("mediumorchid", 0xba55d3),
    ("mediumpurple", 0x9370db), ("mediumseagreen", 0x3cb371), ("mediumslateblue", 0x7b68ee),
    ("mediumspringgreen", 0x00fa9a), ("mediumturquoise", 0x48d1cc), ("mediumvioletred", 0xc71585),
    ("midnightblue", 0x191970), ("mintcream", 0xf5fffa), ("mistyrose", 0xffe4e1),
    ("moccasin", 0xffe4b5), ("navajowhite", 0xffdead), ("navy", 0x000080), ("oldlace", 0xfdf5e6),
    ("olive", 0x808000), ("olivedrab", 0x6b8e23), ("orange", 0xffa500), ("orangered", 0xff4500),
    ("orchid", 0xda70d6), ("palegoldenrod", 0xeee8aa), ("palegreen", 0x98fb98),
    ("paleturquoise", 0xafeeee), ("palevioletred", 0xdb7093), ("papayawhip", 0xffefd5),
    ("peachpuff", 0xffdab9), ("peru", 0xcd853f), ("pink", 0xffc0cb), ("plum", 0xdda0dd),
    ("powderblue", 0xb0e0e6), ("purple", 0x800080), ("rebeccapurple", 0x663399), ("red", 0xff0000),
    ("rosybrown", 0xbc8f8f), ("royalblue", 0x4169e1), ("saddlebrown", 0x8b4513),
    ("salmon", 0xfa8072), ("sandybrown", 0xf4a460), ("seagreen", 0x2e8b57), ("seashell", 0xfff5ee),
    ("sienna", 0xa0522d), ("silver", 0xc0c0c0), ("skyblue", 0x87ceeb), ("slateblue", 0x6a5acd),
    ("slategray", 0x708090), ("slategrey", 0x708090), ("snow", 0xfffafa), ("springgreen", 0x00ff7f),
    ("steelblue", 0x4682b4), ("tan", 0xd2b48c), ("teal", 0x008080), ("thistle", 0xd8bfd8),
    ("tomato", 0xff6347), ("turquoise", 0x40e0d0), ("violet", 0xee82ee), ("wheat", 0xf5deb3),
    ("white", 0xffffff), ("whitesmoke", 0xf5f5f5), ("yellow", 0xffff00), ("yellowgreen", 0x9acd32),
];

/// `parseFloat` of digits and dots; not a number where it starts with none.
fn parse_float(said: &str) -> f64 {
    pattern!(r"^(?:\d+\.?\d*|\.\d+)")
        .exec(said)
        .and_then(|found| found.whole().parse().ok())
        .unwrap_or(f64::NAN)
}

/// `colourAsHex`: a name of CSS or `rgb()` as `#rrggbb` or `#rrggbbaa`; any other text as it is,
/// trimmed and in lower case.
pub(crate) fn colour_as_hex(colour: &str) -> String {
    let said = lower(trim(colour));
    if let Ok(at) = CSS_COLOURS.binary_search_by(|(name, _)| (*name).cmp(&said)) {
        return format!("#{:06x}", CSS_COLOURS[at].1);
    }
    let Some(rgb) = pattern!(
        r"^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*([\d.]+%?))?\s*\)$"
    )
    .exec(&said) else {
        return said;
    };
    // `Math.max(0, Math.min(255, Math.round(n)))` in two digits: `NaN` as JavaScript writes it, which is no colour.
    let byte = |n: f64| {
        if n.is_nan() {
            "NaN".to_owned()
        } else {
            format!("{:02x}", round(n).clamp(0.0, 255.0) as u8)
        }
    };
    let alpha = rgb.get(4).map_or(String::new(), |alpha| {
        byte(if alpha.ends_with('%') {
            parse_float(alpha) / 100.0 * 255.0
        } else {
            parse_float(alpha) * 255.0
        })
    });
    format!(
        "#{}{}{}{alpha}",
        byte(parse_float(rgb.or(1))),
        byte(parse_float(rgb.or(2))),
        byte(parse_float(rgb.or(3)))
    )
}

/// `LINE_COLOUR_HEX`, in the order of `LINE_COLOURS`.
pub(crate) const LINE_HEX: &[&str] = &[
    "#dc2626", "#ea580c", "#ca8a04", "#16a34a", "#0d9488", "#2563eb", "#9333ea", "#db2777",
];
/// `FILL_COLOUR_HEX`, in the order of `FILL_COLOURS`; the last, grey, has no hue.
const FILL_HEX: &[&str] = &[
    "#fee685", "#fed7aa", "#fecaca", "#fbcfe8", "#e9d5ff", "#bfdbfe", "#99f6e4", "#bbf7d0",
];

struct Hue {
    hue: f64,
    strength: f64,
    light: f64,
    tint: bool,
}

/// `hueOf`: the hue, the strength and the light of `#rgb` or `#rrggbb`, with an alpha or not; none
/// for a colour that is not there (an alpha of 0) or is none.
fn hue_of(hex: &str) -> Option<Hue> {
    let digits: Vec<f64> = hex
        .strip_prefix('#')?
        .chars()
        .map(|c| c.to_digit(16).map(f64::from))
        .collect::<Option<_>>()?;
    let parts: Vec<f64> = match digits.len() {
        3 | 4 => digits.iter().map(|d| d * 17.0).collect(),
        6 | 8 => digits
            .chunks(2)
            .map(|pair| pair[0] * 16.0 + pair[1])
            .collect(),
        _ => return None,
    };
    if parts.get(3) == Some(&0.0) {
        return None;
    }
    let (r, g, b) = (parts[0] / 255.0, parts[1] / 255.0, parts[2] / 255.0);
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    let light = (max + min) / 2.0;
    if max == min {
        return Some(Hue {
            hue: 0.0,
            strength: 0.0,
            light,
            tint: false,
        });
    }
    let hue = if max == r {
        ((g - b) / (max - min)) % 6.0
    } else if max == g {
        (b - r) / (max - min) + 2.0
    } else {
        (r - g) / (max - min) + 4.0
    };
    let saturation = (max - min) / (1.0 - (2.0 * light - 1.0).abs());
    let tint = saturation >= 0.5 && max - min >= 0.04;
    Some(Hue {
        hue: (hue * 60.0 + 360.0) % 360.0,
        strength: (max - min) / max,
        light,
        tint,
    })
}

/// The colour whose hue is nearest, the first of those as near.
fn nearest(hue: f64, names: &[&'static str], hexes: &[&str]) -> Option<&'static str> {
    let mut best: Option<(f64, &'static str)> = None;
    for (name, hex) in names.iter().zip(hexes) {
        let apart = (hue_of(hex)?.hue - hue).abs();
        let apart = apart.min(360.0 - apart);
        if best.is_none_or(|(least, _)| apart < least) {
            best = Some((apart, name));
        }
    }
    best.map(|(_, name)| name)
}

/// `nearestLineColour`: one of our names, or the colour nearest by hue; none for a grey, black,
/// white or no colour.
pub(crate) fn nearest_line_colour(colour: &str) -> Option<&'static str> {
    let said = lower(trim(colour));
    if let Some(ours) = LINE_COLOURS.iter().find(|name| **name == said) {
        return Some(ours);
    }
    let found = hue_of(&colour_as_hex(&said)).filter(|found| found.strength >= 0.25)?;
    nearest(found.hue, LINE_COLOURS, LINE_HEX)
}

/// `nearestFillColour`: one of our names, or the paper nearest by hue; none for white or no
/// colour, grey for a grey or black, and a pale tint the colour it is a tint of.
pub(crate) fn nearest_fill_colour(colour: &str) -> Option<&'static str> {
    let said = lower(trim(colour));
    if let Some(ours) = FILL_COLOURS.iter().find(|name| **name == said) {
        return Some(ours);
    }
    let found = hue_of(&colour_as_hex(&said))?;
    if found.strength < 0.12 && !found.tint {
        return (found.light <= 0.96).then_some("grey");
    }
    nearest(found.hue, FILL_COLOURS, FILL_HEX)
}
