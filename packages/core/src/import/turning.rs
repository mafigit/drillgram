//! `Math.sin` and `Math.cos` of an angle within a turn or two, to the last bit as V8 computes them:
//! where a turned figure lies is a sum of them, and the reference's sums are compared whole. The
//! `libm` crate rounds the last bit the other way for one angle in a hundred, as other engines do.
//!
//! The method is the one of fdlibm (Sun Microsystems, 1993), whose polynomials every engine knows:
//! the angle less the nearest quarter turns, π/2 taken in two parts and more where it cancels, then
//! a polynomial for the rest and what rounding cost it.

/// The upper half of a number's bits, which orders numbers above 0 as the numbers are.
fn upper(n: f64) -> u32 {
    (n.abs().to_bits() >> 32) as u32
}

fn exponent(n: f64) -> i32 {
    (upper(n) >> 20) as i32
}

/// π/2: its first 33 bits, the next 33, the next 33, and after each of them what is left.
const QUARTER: [(f64, f64); 3] = [
    (1.570_796_326_734_125_6, 6.077_100_506_506_192e-11),
    (6.077_100_506_303_966e-11, 2.022_266_248_795_950_6e-21),
    (2.022_266_248_711_166_5e-21, 8.478_427_660_368_9e-32),
];

/// An angle as quarter turns and what is left of it, in two parts, the second what the first rounds off.
fn reduced(angle: f64) -> (i32, f64, f64) {
    let far = angle.abs();
    let top = upper(angle);
    // An eighth of a turn at most.
    if top <= 0x3fe9_21fb {
        return (0, angle, 0.0);
    }
    let turns = if top < 0x4002_d97c {
        1.0
    } else {
        (far * std::f64::consts::FRAC_2_PI + 0.5).trunc()
    };
    let mut rest = far - turns * QUARTER[0].0;
    let mut lost = turns * QUARTER[0].1;
    let mut first = rest - lost;
    // Near a quarter turn the difference has few bits left: more of π/2.
    for (step, most) in [(1, 16), (2, 49)] {
        if exponent(angle) - exponent(first) <= most {
            break;
        }
        let before = rest;
        lost = turns * QUARTER[step].0;
        rest = before - lost;
        lost = turns * QUARTER[step].1 - ((before - rest) - lost);
        first = rest - lost;
    }
    let second = (rest - first) - lost;
    if angle < 0.0 {
        (-(turns as i32), -first, -second)
    } else {
        (turns as i32, first, second)
    }
}

/// The sine of what is left, within an eighth of a turn.
fn sine(x: f64, y: f64) -> f64 {
    if upper(x) < 0x3e40_0000 {
        return x;
    }
    let z = x * x;
    let cube = z * x;
    let r = 8.333_333_333_322_49e-3
        + z * (-1.984_126_982_985_795e-4
            + z * (2.755_731_370_707_006_8e-6
                + z * (-2.505_076_025_340_686_3e-8 + z * 1.589_690_995_211_55e-10)));
    const THIRD: f64 = -1.666_666_666_666_663_2e-1;
    if y == 0.0 {
        x + cube * (THIRD + z * r)
    } else {
        x - ((z * (0.5 * y - cube * r) - y) - cube * THIRD)
    }
}

/// The cosine of what is left, within an eighth of a turn.
fn cosine(x: f64, y: f64) -> f64 {
    let top = upper(x);
    if top < 0x3e40_0000 {
        return 1.0;
    }
    let z = x * x;
    let r = z
        * (4.166_666_666_666_66e-2
            + z * (-1.388_888_888_887_411e-3
                + z * (2.480_158_728_947_673e-5
                    + z * (-2.755_731_435_139_066_3e-7
                        + z * (2.087_572_321_298_175e-9 + z * -1.135_964_755_778_819_5e-11)))));
    let rest = z * r - x * y;
    // From 0.3 on a part of the half square is taken off first, which one step does without rounding.
    if top < 0x3fd3_3333 {
        return 1.0 - (0.5 * z - rest);
    }
    let part = if top > 0x3fe9_0000 {
        0.28125
    } else {
        f64::from_bits(u64::from(top - 0x0020_0000) << 32)
    };
    (1.0 - part) - ((0.5 * z - part) - rest)
}

/// `Math.sin(angle)`.
pub(crate) fn sin(angle: f64) -> f64 {
    let (turns, x, y) = reduced(angle);
    match turns & 3 {
        0 => sine(x, y),
        1 => cosine(x, y),
        2 => -sine(x, y),
        _ => -cosine(x, y),
    }
}

/// `Math.cos(angle)`.
pub(crate) fn cos(angle: f64) -> f64 {
    let (turns, x, y) = reduced(angle);
    match turns & 3 {
        0 => cosine(x, y),
        1 => -sine(x, y),
        2 => -cosine(x, y),
        _ => sine(x, y),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[allow(clippy::excessive_precision, clippy::approx_constant)]
    fn is_what_v8_says_to_the_last_bit() {
        // `Math.sin(angle)` and `Math.cos(angle)` of Node 26.
        for (angle, sine, cosine) in [
            (0.0, 0.0, 1.0),
            (1e-9, 1e-9, 1.0),
            (0.5, 0.479425538604203, 0.8775825618903728),
            (1.234, 0.9438182093746337, 0.33046510807172985),
            (1.5707963267948966, 1.0, 6.123233995736766e-17),
            (3.0, 0.1411200080598672, -0.9899924966004454),
            (3.141592653589793, 1.2246467991473532e-16, -1.0),
            (-1.0, -0.8414709848078965, 0.5403023058681398),
            (5.0, -0.9589242746631385, 0.28366218546322625),
            (6.2, -0.0830894028174964, 0.9965420970232175),
            (17.27875959474386, -1.0, -2.4499125789312946e-15),
            // By chance, about whole quarter turns, and where the method changes its way.
            (-6.999233015812576, -0.6564081744265199, 0.7544059308794195),
            (5.890703238030291, -0.3824829299028162, 0.923962557863119),
            (
                -2.9506784248867435,
                -0.18975659238423864,
                -0.9818311645322335,
            ),
            (-4.05228707150197, 0.7899297453419114, -0.6131973560152253),
            (
                3.2111892663925836,
                -0.06954044235578706,
                -0.9975791331403046,
            ),
            (0.4580002601528541, 0.4421553486104092, 0.8969384860151823),
            (
                -2.3896276109803596,
                -0.6830752428652418,
                -0.7303480078596716,
            ),
            (3.528742253095258, -0.3775505129783833, -0.9259889902961912),
            (3.571047771987992, -0.416375461856426, -0.9091927599600912),
            (0.5999038022011067, 0.56456307531305, 0.825389928453862),
            (2.5832035940062266, 0.52982063176165, -0.8481097205902584),
            (1.9028044626595477, 0.9453897140296272, -0.32594215530823806),
            (4.434603919011822, -0.961665191165604, -0.2742262935978649),
            (
                -3.6119331683087785,
                0.45318985124216826,
                -0.8914140220633179,
            ),
            (1.5707963267948966, 1.0, 6.123233995736766e-17),
            (1.5707964267948966, 0.999999999999995, -9.999999999715422e-8),
            (1.5707963267918965, 1.0, 3.0001058894820555e-12),
            (3.141592653589793, 1.2246467991473532e-16, -1.0),
            (
                3.1415928535897932,
                -1.9999999999430743e-7,
                -0.99999999999998,
            ),
            (3.1415926535867933, 2.9999450772170875e-12, -1.0),
            (4.71238898038469, -1.0, -1.8369701987210297e-16),
            (4.71238928038469, -0.999999999999955, 2.99999999769414e-7),
            (4.712388980381689, -1.0, -3.000450398766895e-12),
            (6.283185307179586, -2.4492935982947064e-16, 1.0),
            (6.2831857071795865, 3.9999999998860686e-7, 0.99999999999992),
            (6.283185307176586, -3.0005116311068526e-12, 1.0),
            (7.853981633974483, 1.0, 3.061616997868383e-16),
            (7.853982133974482, 0.999999999999875, -4.999999993196173e-7),
            (7.8539816339714825, 1.0, 3.00057286344681e-12),
            (9.42477796076938, 3.6739403974420594e-16, -1.0),
            (9.42477856076938, -5.99999999538801e-7, -0.99999999999982),
            (9.424777960766379, 3.000634095786767e-12, -1.0),
            (0.9, 0.7833269096274834, 0.6216099682706644),
            (0.79, 0.7103532724176078, 0.7038453156522361),
            (-0.95, -0.8134155047893737, 0.5816830894638835),
            (0.2, 0.19866933079506122, 0.9800665778412416),
            (0.3, 0.29552020666133955, 0.955336489125606),
            (0.75, 0.6816387600233341, 0.7316888688738209),
            (0.785, 0.706825181105366, 0.7073882691671998),
            (-2.5, -0.5984721441039564, -0.8011436155469337),
            (22.0, -0.008851309290403876, -0.9999608263946371),
            (-40.5, -0.33415117684842055, -0.9425194910508831),
            // Where the way for an angle that lost nothing gives another last bit.
            (0.491, 0.47150798556978823, 0.8818617916339955),
            (0.514, 0.4916643101914554, 0.8707848219186876),
            (0.624, 0.5842860174075053, 0.8115478111991162),
            (355.0, -0.00003014435335948845, -0.999999999545659),
        ] {
            assert_eq!((sin(angle), cos(angle)), (sine, cosine), "{angle}");
        }
    }
}
