//! Moments as the client's clock gives them (milliseconds since 1970) and as they are written
//! down. The core has no clock and knows no zone: both are the client's.

const DAY: f64 = 86_400_000.0;
/// The last moment JavaScript has (`new Date(8.64e15)`), and with a minus the first.
const LAST: f64 = 8.64e15;

/// The days from 1970-01-01 to the first of a month, in the calendar carried on both ways.
fn days_before(year: i64, month: i64) -> i64 {
    // A year from March on: the day that some years have more is its last.
    let year = if month <= 2 { year - 1 } else { year };
    let from_march = (month + 9) % 12;
    let century = year.div_euclid(400);
    let of_century = year.rem_euclid(400);
    let of_year = (153 * from_march + 2) / 5;
    century * 146_097 + of_century * 365 + of_century / 4 - of_century / 100 + of_year - 719_468
}

/// The year, the month (from 1) and the day of a moment.
pub fn date(at: f64) -> (i64, i64, i64) {
    let days = (at / DAY).floor() as i64 + 719_468;
    let century = days.div_euclid(146_097);
    let day = days.rem_euclid(146_097);
    let year = (day - day / 1460 + day / 36_524 - day / 146_096) / 365;
    let of_year = day - (365 * year + year / 4 - year / 100);
    let from_march = (5 * of_year + 2) / 153;
    let month = (from_march + 2) % 12 + 1;
    let year = century * 400 + year + i64::from(month <= 2);
    (year, month, of_year - (153 * from_march + 2) / 5 + 1)
}

/// `new Date(at).toISOString()`; none for what is no moment, where that throws.
pub fn iso(at: f64) -> Option<String> {
    if at.is_nan() || at.abs() > LAST {
        return None;
    }
    let at = at.trunc();
    let (year, month, day) = date(at);
    let of_day = at.rem_euclid(DAY) as i64;
    let year = match year {
        0..=9999 => format!("{year:04}"),
        _ => format!("{}{:06}", if year < 0 { '-' } else { '+' }, year.abs()),
    };
    Some(format!(
        "{year}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        of_day / 3_600_000,
        of_day / 60_000 % 60,
        of_day / 1000 % 60,
        of_day % 1000
    ))
}

/// Takes `count` digits off the front.
fn digits(text: &mut &str, count: usize) -> Option<i64> {
    let (number, rest) = text.split_at_checked(count)?;
    if !number.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    *text = rest;
    number.parse().ok()
}

fn taken(text: &mut &str, sign: char) -> bool {
    match text.strip_prefix(sign) {
        Some(rest) => {
            *text = rest;
            true
        }
        None => false,
    }
}

/// `Date.parse` of a moment as programs write one (ISO 8601 with its zone, or a day alone); none
/// for any other text, of which only the engine knows what it makes.
pub fn parse(text: &str) -> Option<f64> {
    let mut text = text;
    let year = if taken(&mut text, '+') {
        digits(&mut text, 6)?
    } else if taken(&mut text, '-') {
        -digits(&mut text, 6)?
    } else {
        digits(&mut text, 4)?
    };
    let mut part = |sign: char, most: i64| {
        (taken(&mut text, sign))
            .then(|| digits(&mut text, 2))
            .flatten()
            .filter(|n| *n <= most)
    };
    let month = part('-', 12).filter(|n| *n >= 1)?;
    let day = part('-', 31).filter(|n| *n >= 1)?;
    let mut at = (days_before(year, month) + day - 1) as f64 * DAY;
    if text.is_empty() {
        return Some(at);
    }
    let mut part = |sign: char, most: i64| {
        (taken(&mut text, sign))
            .then(|| digits(&mut text, 2))
            .flatten()
            .filter(|n| *n <= most)
    };
    at += part('T', 23)? as f64 * 3_600_000.0;
    at += part(':', 59)? as f64 * 60_000.0;
    if text.starts_with(':') {
        taken(&mut text, ':');
        at += digits(&mut text, 2).filter(|n| *n <= 59)? as f64 * 1000.0;
        if taken(&mut text, '.') {
            let long = text.bytes().take_while(u8::is_ascii_digit).count();
            // Milliseconds; what is finer is left out.
            let written = format!("{:0<3}", text.get(..long.min(3)).filter(|t| !t.is_empty())?);
            at += written.parse::<f64>().ok()?;
            text = &text[long..];
        }
    }
    if text == "Z" {
        return Some(at);
    }
    let ahead = if taken(&mut text, '+') {
        1.0
    } else if taken(&mut text, '-') {
        -1.0
    } else {
        return None;
    };
    let hours = digits(&mut text, 2).filter(|n| *n <= 23)?;
    taken(&mut text, ':').then_some(())?;
    let minutes = digits(&mut text, 2).filter(|n| *n <= 59)?;
    text.is_empty()
        .then_some(at - ahead * (hours * 60 + minutes) as f64 * 60_000.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_reads_moments_as_javascript_does() {
        for (at, said) in [
            (0.0, "1970-01-01T00:00:00.000Z"),
            (-1.0, "1969-12-31T23:59:59.999Z"),
            (1_772_323_200_000.0, "2026-03-01T00:00:00.000Z"),
            (1_709_164_800_123.0, "2024-02-29T00:00:00.123Z"),
            (253_402_300_799_999.0, "9999-12-31T23:59:59.999Z"),
            (253_402_300_800_000.0, "+010000-01-01T00:00:00.000Z"),
            (-62_198_755_200_000.0, "-000001-01-01T00:00:00.000Z"),
            (8.64e15, "+275760-09-13T00:00:00.000Z"),
        ] {
            assert_eq!(iso(at).as_deref(), Some(said));
            assert_eq!(parse(said), Some(at), "{said}");
        }
        assert_eq!(iso(8.64e15 + 1.0), None);
        assert_eq!(iso(f64::NAN), None);
        assert_eq!(parse("2026-03-01"), Some(1_772_323_200_000.0));
        assert_eq!(
            parse("2026-03-01T01:30:00+01:30"),
            Some(1_772_323_200_000.0)
        );
        assert_eq!(parse("2026-02-28T23:00-01:00"), Some(1_772_323_200_000.0));
        assert_eq!(
            parse("2026-03-01T00:00:00.12345Z"),
            Some(1_772_323_200_123.0)
        );
        assert_eq!(parse("2026-03-01T00:00:00.5Z"), Some(1_772_323_200_500.0));
        for said in [
            "",
            "yesterday",
            "2026-03-01T00:00",
            "2026-13-01",
            "2026-3-1",
            "2026-03-01T00:00:00.Z",
            "2026-03-01T00:00:00Z ",
        ] {
            assert_eq!(parse(said), None, "{said:?}");
        }
    }
}
