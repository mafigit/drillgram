//! What JavaScript does to text, done the same way: the TypeScript code is the reference, and a
//! Rust function that differs from it in one character gives another workspace.

/// White space as JavaScript's `trim` and `\s` know it: WhiteSpace and LineTerminator of
/// ECMAScript. Not Rust's `char::is_whitespace`, which takes U+0085 and leaves U+FEFF.
pub fn is_space(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'
            | '\u{000A}'
            | '\u{000B}'
            | '\u{000C}'
            | '\u{000D}'
            | '\u{0020}'
            | '\u{00A0}'
            | '\u{1680}'
            | '\u{2000}'
            ..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202F}'
                | '\u{205F}'
                | '\u{3000}'
                | '\u{FEFF}'
    )
}

/// Whether a plain object of JavaScript has a property of this name without being given it: what
/// `Object.prototype` holds, so `record[name]` is no `undefined`, and `__proto__`, no key at all.
pub fn inherited(name: &str) -> bool {
    matches!(
        name,
        "__proto__"
            | "constructor"
            | "hasOwnProperty"
            | "isPrototypeOf"
            | "propertyIsEnumerable"
            | "toLocaleString"
            | "toString"
            | "valueOf"
            | "__defineGetter__"
            | "__defineSetter__"
            | "__lookupGetter__"
            | "__lookupSetter__"
    )
}

/// `text.trim()`.
pub fn trim(text: &str) -> &str {
    text.trim_matches(is_space)
}

/// `text.toLowerCase()`: Unicode's full lower-case mapping, as both languages do it.
pub fn lower(text: &str) -> String {
    text.to_lowercase()
}

/// `text.replace(/\s+/g, ' ')`.
pub fn collapse_spaces(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_space = false;
    for c in text.chars() {
        if is_space(c) {
            if !in_space {
                out.push(' ');
            }
            in_space = true;
        } else {
            out.push(c);
            in_space = false;
        }
    }
    out
}

/// `[...text].slice(0, max).join('')`: at most `max` code points.
pub fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

/// `text.slice(0, max)`: at most `max` UTF-16 code units; none when that cuts a character in two,
/// which JavaScript keeps as half of one and no Rust string can hold.
pub fn slice_utf16(text: &str, max: usize) -> Option<String> {
    let mut units = 0;
    let mut out = String::new();
    for c in text.chars() {
        let width = c.len_utf16();
        if units + width > max {
            return (units == max).then_some(out);
        }
        units += width;
        out.push(c);
    }
    Some(out)
}

/// `text.length`: in UTF-16 code units, as JavaScript counts.
pub fn length(text: &str) -> usize {
    text.encode_utf16().count()
}

/// A name as names are compared: without the spaces around it, upper and lower case alike.
pub fn same_name(a: &str, b: &str) -> bool {
    lower(trim(a)) == lower(trim(b))
}

/// `Math.round(n)`: halves go up, towards positive infinity.
pub fn round(n: f64) -> f64 {
    let floor = n.floor();
    if n - floor >= 0.5 { floor + 1.0 } else { floor }
}

/// `Math.hypot(a, b)` as V8 computes it: scaled by the larger, summed with compensation, so that
/// distances compare as they do in the reference.
pub fn hypot(a: f64, b: f64) -> f64 {
    let (a, b) = (a.abs(), b.abs());
    if a == f64::INFINITY || b == f64::INFINITY {
        return f64::INFINITY;
    }
    if a.is_nan() || b.is_nan() {
        return f64::NAN;
    }
    let max = a.max(b);
    if max == 0.0 {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    let mut compensation = 0.0_f64;
    for n in [a / max, b / max] {
        let summand = n * n - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    sum.sqrt() * max
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trims_as_javascript_does() {
        assert_eq!(trim("\u{FEFF} a \u{00A0}"), "a");
        assert_eq!(trim("\u{0085}a"), "\u{0085}a");
    }

    #[test]
    fn collapses_runs_of_space() {
        assert_eq!(collapse_spaces("a \n\t b  c"), "a b c");
    }

    #[test]
    fn counts_as_javascript_does() {
        assert_eq!(length("a😀"), 3);
        assert_eq!(clip("a😀b", 2), "a😀");
    }
}
