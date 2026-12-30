//! What is painted, of SVGs as the core writes them: the pixels at places that say it. How whole diagrams look
//! beside the app's PNG was looked at by eye when this was made (docs/agents/server.md).

use base64::Engine;
use base64::engine::general_purpose::STANDARD;

const FONT: &str = "font-family=\"'Geist Static', sans-serif\"";

struct Painted {
    width: usize,
    pixels: Vec<u8>,
}

impl Painted {
    fn at(&self, x: usize, y: usize) -> [u8; 3] {
        let from = (y * self.width + x) * 4;
        self.pixels[from..from + 3].try_into().unwrap()
    }

    /// The box around all that is not white: left, top, right, bottom.
    fn ink(&self) -> Option<(usize, usize, usize, usize)> {
        let mut found: Option<(usize, usize, usize, usize)> = None;
        for (n, pixel) in self.pixels.as_chunks::<4>().0.iter().enumerate() {
            if pixel[..3] != [255, 255, 255] {
                let (x, y) = (n % self.width, n / self.width);
                let (l, t, r, b) = found.unwrap_or((x, y, x, y));
                found = Some((l.min(x), t.min(y), r.max(x), b.max(y)));
            }
        }
        found
    }
}

fn painted_in(inside: &str, scale: u32, band: u32) -> Painted {
    let svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">{inside}</svg>"#
    );
    let mut drawing = drillgram_paint::read(svg.into_bytes()).expect("an SVG");
    let mut pixels = Vec::new();
    drawing
        .paint(200 * scale, 100 * scale, band, |rows| pixels.extend(rows))
        .expect("room");
    assert_eq!(pixels.len() as u32, 200 * scale * 100 * scale * 4);
    Painted {
        width: 200 * scale as usize,
        pixels,
    }
}

fn painted(inside: &str) -> Painted {
    painted_in(inside, 1, 64)
}

fn image(icon: &str, place: &str) -> String {
    format!(
        r#"<image {place} preserveAspectRatio="xMidYMid meet" href="data:image/svg+xml;base64,{}"/>"#,
        STANDARD.encode(icon)
    )
}

const RED: [u8; 3] = [255, 0, 0];
const WHITE: [u8; 3] = [255, 255, 255];

#[test]
fn shapes_stand_on_white_where_the_file_says() {
    let p = painted(r##"<rect x="10" y="20" width="30" height="40" fill="#ff0000"/>"##);
    assert_eq!(p.at(20, 30), RED);
    assert_eq!(p.at(5, 5), WHITE);
    assert_eq!(p.ink(), Some((10, 20, 39, 59)));
}

/// Its box has no area.
#[test]
fn a_line_straight_across_is_there() {
    let p = painted(
        r##"<path d="M10 50H90" fill="none" stroke="#ff0000" stroke-width="2"/><line x1="150" y1="10" x2="150" y2="90" stroke="#ff0000" stroke-width="2"/>"##,
    );
    assert_eq!((p.at(50, 50), p.at(150, 50)), (RED, RED));
}

#[test]
fn a_text_stands_by_its_anchor_and_its_middle() {
    let text = |attributes: &str| {
        let p = painted(&format!(
            r#"<text x="100" y="50" {FONT} font-size="20" {attributes}>Shop &amp; go</text>"#
        ));
        p.ink().expect("letters")
    };
    let start = text("");
    let middle = text(r#"text-anchor="middle""#);
    let end = text(r#"text-anchor="end""#);
    assert!(start.0 >= 100 && end.2 <= 100, "{start:?} {end:?}");
    assert!((middle.0 + middle.2).abs_diff(200) <= 3, "{middle:?}");
    // On its base stand the letters, and the tail of the p is under it.
    assert!(start.1 < 40 && (51..57).contains(&start.3), "{start:?}");
    let central = text(r#"dominant-baseline="central""#);
    assert!((central.1 + central.3).abs_diff(104) <= 5, "{central:?}");
}

#[test]
fn letters_are_as_bold_as_asked_and_of_the_family_asked() {
    let ink = |weight: u32, family: &str| {
        let p = painted(&format!(
            r#"<text x="10" y="50" font-family="{family}" font-size="20" font-weight="{weight}">illi</text>"#
        ));
        let dark: u32 = p
            .pixels
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| 255 - u32::from(p[0]))
            .sum();
        (dark, p.ink().unwrap().2)
    };
    let (usual, bold) = (ink(400, "'Geist Static'"), ink(600, "'Geist Static'"));
    assert!(bold.0 > usual.0 * 11 / 10, "{usual:?} {bold:?}");
    // Of a font whose signs are all as wide, these are wider.
    assert!(ink(400, "'Geist Mono Static'").1 > usual.1 + 10);
}

#[test]
fn an_icon_fits_its_place_and_asks_for_nothing() {
    let wide = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10" fill="#ff0000"/></svg>"##;
    let p = painted(&image(wide, r#"x="10" y="10" width="40" height="40""#));
    assert_eq!(p.ink(), Some((10, 20, 49, 39)));
    let asking = r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><image width="20" height="10" href="/etc/passwd"/></svg>"#;
    let broken = "<svg";
    for icon in [asking, broken] {
        let place = r#"x="10" y="10" width="40" height="40""#;
        let p = painted(&format!("{}{}", image(icon, place), image(wide, place)));
        assert_eq!(p.ink(), Some((10, 20, 49, 39)), "{icon}");
    }
}

#[test]
fn what_is_see_through_lets_through_as_one() {
    let p = painted(
        r##"<g opacity="0.5"><rect width="50" height="50" fill="#ff0000"/><rect width="50" height="50" fill="#ff0000"/></g>"##,
    );
    let [r, g, b] = p.at(25, 25);
    assert!(
        r == 255 && (126..=129).contains(&g) && g == b,
        "{r} {g} {b}"
    );
}

/// The bands are seen in no picture.
#[test]
fn however_high_the_bands_the_picture_is_the_same() {
    let icon = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#2563eb" opacity="0.4"/></svg>"##;
    let inside = format!(
        r##"<g opacity="0.7"><rect x="4" y="4" width="190" height="90" rx="12" fill="#bfdbfe" stroke="#0a0a0a"/>
        <text x="100" y="33" {FONT} font-size="17" text-anchor="middle" font-style="italic" text-decoration="underline" stroke="#ffffff" stroke-width="4" paint-order="stroke">Žluťoučký кінь</text></g>
        <path d="M5 95C60 10 140 90 195 5" fill="none" stroke="#dc2626" stroke-width="1.5" stroke-dasharray="6 4"/>{}"##,
        image(icon, r#"x="80" y="40" width="50" height="50""#)
    );
    let whole = painted_in(&inside, 2, 200);
    for band in [64, 7, 1] {
        let banded = painted_in(&inside, 2, band);
        let apart: Vec<u8> = whole
            .pixels
            .iter()
            .zip(&banded.pixels)
            .map(|(a, b)| a.abs_diff(*b))
            .filter(|apart| *apart > 2)
            .collect();
        // A curve is cut where a band ends, which rounds: some pixels of its edges are a shade apart.
        assert!(
            apart.len() < banded.pixels.len() / 100 && apart.iter().all(|one| *one < 48),
            "bands of {band}: {} apart",
            apart.len()
        );
    }
}

#[test]
fn what_is_no_svg_is_none() {
    for text in ["", "<svg", "<html/>", "<svg><text x=\"1\"", "\u{0}"] {
        assert!(
            drillgram_paint::read(text.as_bytes().to_vec()).is_none(),
            "{text:?}"
        );
    }
    assert!(drillgram_paint::read(vec![0xff, 0xfe, b'<']).is_none());
}

/// Whether any of the pixels in a box is dark.
fn inked(it: &Painted, left: usize, right: usize) -> bool {
    (left..right).any(|x| (0..100).any(|y| it.at(x, y)[0] < 128))
}

#[test]
fn an_arrow_and_a_sign_are_drawn_and_what_no_font_has_is_a_frame_and_is_named() {
    let svg = |said: &str| {
        format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><text x="10" y="60" {FONT} font-size="40">{said}</text></svg>"#
        )
    };
    let without = |said: &str| {
        let drawing = drillgram_paint::read(svg(said).into_bytes()).expect("an SVG");
        drawing.without().to_vec()
    };
    for drawn in ["a → b", "≤ ⇒ ✓ ✗ ⚠\u{fe0f} ■ ★", "✅ ❌", "Ωμέγα"] {
        assert_eq!(without(drawn), [""; 0], "{drawn}");
    }
    assert_eq!(without("注 👩‍💻 注 🚀"), ["注", "👩‍💻", "🚀"]);

    // A frame: ink at its sides and none in its middle.
    let it = painted(&format!(
        r#"<text x="10" y="60" {FONT} font-size="40">注</text>"#
    ));
    assert!(inked(&it, 12, 18) && !(37..55).any(|y| it.at(30, y)[0] < 250));
    let arrow = painted(&format!(
        r#"<text x="10" y="60" {FONT} font-size="40">→</text>"#
    ));
    assert!(inked(&arrow, 20, 40));
}

#[test]
fn a_text_is_as_wide_as_the_core_is_told() {
    let said = "a → 注🚀 b";
    let wide = drillgram_paint::widths([
        (false, 400, said),
        (false, 400, "a "),
        (false, 400, "→"),
        (false, 400, " "),
        (false, 400, "注🚀"),
        (false, 400, " b"),
        (true, 600, "→"),
    ]);
    // Each part by itself, as the core measures them, is as wide as in the whole.
    assert!((wide[0] - wide[1..6].iter().sum::<f32>()).abs() < 1e-4);
    assert_eq!(wide[4], 1.0 + 1.25);
    assert!((wide[6] - 0.6).abs() < 1e-3);
    // And drawn so: what stands at its end ends there.
    let it = painted(&format!(
        r#"<text x="190" y="60" text-anchor="end" {FONT} font-size="20">注</text>"#
    ));
    let (left, _, right, _) = it.ink().expect("ink");
    assert!(
        (170..=173).contains(&left) && (187..=190).contains(&right),
        "{left} {right}"
    );
}
