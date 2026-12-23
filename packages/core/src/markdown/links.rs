//! Addresses in a text (markdown-it's, for the reference, apps/web `lib/markdown.ts`, `linkify:
//! true`): with their scheme (`http:`, `https:`, `ftp:`, `mailto:`), from `//` on, or a mailbox's
//! without any; and an address as a page writes it, percent-encoded, a host in letters of another
//! script in punycode, and as a person reads it. Written here by its rules, in words: where an
//! address may start, what a host is, how far a path goes.

/// What a character is to an address.
#[derive(Clone, Copy, PartialEq)]
enum Class {
    /// White space or a control character: no address goes over it.
    Blank,
    /// Punctuation, by Unicode.
    Sign,
    /// Anything else, a letter to these rules: `$` and an emoji too.
    Letter,
}

fn class(c: char) -> Class {
    if blank(c) {
        return Class::Blank;
    }
    if c.is_ascii() {
        let letter = c.is_ascii_alphanumeric()
            || matches!(c, '$' | '+' | '<' | '=' | '>' | '^' | '`' | '|' | '~');
        return if letter { Class::Letter } else { Class::Sign };
    }
    if super::sign(c).0 {
        Class::Sign
    } else {
        Class::Letter
    }
}

fn blank(c: char) -> bool {
    c.is_whitespace() || c.is_control()
}

/// A stretch between blanks, its characters and what each is.
struct Run {
    chars: Vec<char>,
    classes: Vec<Class>,
}

impl Run {
    fn of(word: &str) -> Run {
        let chars: Vec<char> = word.chars().collect();
        let classes = chars.iter().map(|&c| class(c)).collect();
        Run { chars, classes }
    }

    fn at(&self, i: usize) -> Option<char> {
        self.chars.get(i).copied()
    }

    /// The end of the text, or a blank.
    fn ends(&self, i: usize) -> bool {
        self.classes.get(i).is_none_or(|&c| c == Class::Blank)
    }

    /// `>`, `<` and `｜` part one text from another.
    fn parts(&self, i: usize) -> bool {
        matches!(self.at(i), Some('<' | '>' | '\u{FF5C}'))
    }

    /// A character a host's label may be made of besides `-`.
    fn letter(&self, i: usize) -> bool {
        self.classes.get(i) == Some(&Class::Letter) && !self.parts(i)
    }

    /// The same of a host's label, where a sign beyond the first 65,536 characters is one too.
    fn of_name(&self, i: usize) -> bool {
        self.letter(i) || (self.at(i) > Some('\u{FFFF}') && !self.ends(i))
    }

    fn starts_with(&self, i: usize, word: &str) -> bool {
        word.chars()
            .enumerate()
            .all(|(k, c)| self.at(i + k).is_some_and(|d| d.eq_ignore_ascii_case(&c)))
    }

    /// Whether a host may end before `i`: at the end, at a blank or a sign, but not before what
    /// would still be of its name (`-`, `_`, a port's `:`, a dot with more behind it).
    fn host_ends(&self, i: usize) -> bool {
        let sign = |i: usize| self.ends(i) || self.classes[i] == Class::Sign;
        if !(sign(i) || self.parts(i)) {
            return false;
        }
        match self.at(i) {
            Some('-' | '_') => false,
            Some(':') => !self.at(i + 1).is_some_and(|c| c.is_ascii_digit()),
            Some('.') => self.at(i + 1) != Some('-') && sign(i + 1),
            _ => true,
        }
    }

    /// Past a host of up to `most` labels from `i`, by dots, and past what `ended` takes with it.
    ///
    /// `rooted`: of two labels at least, the last without `-`, as a name on the internet ends. A
    /// sign beyond the first 65,536 characters may be of a label and may end a host: a last label
    /// is one character where it can be, else as long as it can be (one of a root the longest).
    fn labels(
        &self,
        i: usize,
        most: usize,
        rooted: bool,
        ended: &dyn Fn(usize) -> Option<usize>,
    ) -> Option<usize> {
        self.label(i, 1, most, rooted, ended)
    }

    fn label(
        &self,
        from: usize,
        count: usize,
        most: usize,
        rooted: bool,
        ended: &dyn Fn(usize) -> Option<usize>,
    ) -> Option<usize> {
        let mut to = from;
        while self.of_name(to) || (to > from && self.at(to) == Some('-')) {
            to += 1;
        }
        let whole = |to: usize| (1..=63).contains(&(to - from)) && self.of_name(to - 1);
        if count < most
            && self.at(to) == Some('.')
            && to > from
            && (whole(to) || self.punycode(from) == Some(to))
            && let Some(end) = self.label(to + 1, count + 1, most, rooted, ended)
        {
            return Some(end);
        }
        if rooted && count < 2 {
            return None;
        }
        if let Some(end) = self.punycode(from).and_then(ended) {
            return Some(end);
        }
        if to == from {
            return None;
        }
        if !rooted && let Some(end) = ended(from + 1) {
            return Some(end);
        }
        let dash = self.chars[from..to].iter().position(|&c| c == '-');
        let to = dash.filter(|_| rooted).map_or(to, |dash| from + dash);
        let mut ends = (from + 1..=to.min(from + 63)).rev();
        ends.find_map(|to| ended(to).filter(|_| whole(to)))
    }

    /// Past a label of another script said in ASCII at `from`, where one is; it may end in `-`.
    fn punycode(&self, from: usize) -> Option<usize> {
        let plain = |c: &&char| c.is_ascii_alphanumeric() || **c == '-';
        let said = self.chars.get(from + 4..)?;
        let length = said.iter().take(59).take_while(plain).count();
        (length > 0 && self.starts_with(from, "xn--")).then_some(from + 4 + length)
    }

    /// Past an address by its numbers in brackets (IPv6).
    fn numbered(&self, i: usize) -> Option<usize> {
        let inside = self.chars.get(i..)?.strip_prefix(&['['])?;
        let length = inside.iter().take(46).position(|&c| c == ']')?;
        let said: String = inside[..length].iter().collect();
        let known = said.parse::<std::net::Ipv6Addr>().is_ok();
        known.then_some(i + length + 2)
    }

    /// Past a port at `i`, where there is one; none for one no port can be.
    fn port(&self, i: usize) -> Option<usize> {
        if self.at(i) != Some(':') {
            return Some(i);
        }
        let digits: String = self.chars[i + 1..]
            .iter()
            .take_while(|c| c.is_ascii_digit())
            .collect();
        if digits.is_empty() {
            return Some(i);
        }
        let known = digits.len() < 5
            || (digits.len() == 5
                && !digits.starts_with('0')
                && digits.parse::<u32>().is_ok_and(|n| n <= 65_535));
        known.then_some(i + 1 + digits.len())
    }

    /// Past a bracket's own closing one, up to four of a kind in each other; none for one open.
    fn pair(&self, i: usize, close: char) -> Option<usize> {
        let open = self.at(i)?;
        let mut depth = 0;
        let mut at = i;
        while !self.ends(at) {
            let c = self.chars[at];
            at += 1;
            if c == open {
                depth += 1;
                if depth > 4 {
                    return None;
                }
            } else if c == close {
                depth -= 1;
                if depth == 0 {
                    return Some(at);
                }
            }
        }
        None
    }

    /// Past a quoted text of at most 100 characters.
    fn quoted(&self, i: usize) -> Option<usize> {
        let mark = self.at(i)?;
        let mut at = i + 1;
        while !self.ends(at) && self.at(at) != Some(mark) {
            at += 1;
        }
        let said = at - i - 1;
        (self.at(at) == Some(mark) && (1..=100).contains(&said)).then_some(at + 1)
    }

    /// Past what a path goes on with at `i`; none where it ends.
    fn step(&self, i: usize) -> Option<usize> {
        let c = self.at(i)?;
        let same = self.chars[i..].iter().take_while(|&&d| d == c).count();
        // A sign that ends a sentence is of the path only with more behind it.
        let more = |at: usize| !self.ends(at);
        match c {
            '[' => self.pair(i, ']'),
            '(' => self.pair(i, ')'),
            '{' => self.pair(i, '}'),
            '"' => self.quoted(i),
            '\'' => self
                .quoted(i)
                .or_else(|| (self.of_name(i + 1) || self.at(i + 1) == Some('-')).then_some(i + 1)),
            '.' if same > 1 => {
                let at = i + same + usize::from(self.at(i + same) == Some(':'));
                let goes = self
                    .at(at)
                    .is_some_and(|c| c.is_ascii_alphanumeric() || matches!(c, '%' | '/' | '&'));
                (same <= 20 && goes).then_some(at + 1)
            }
            '-' => Some(i + 1),
            '.' | ',' | ';' => more(i + 1).then_some(i + 1),
            '!' => (same <= 20 && more(i + same)).then_some(i + same),
            '?' => (same == 1 && more(i + 1)).then_some(i + 1),
            '\\' | '/' | ':' | '%' | '@' | '#' | '&' | '=' | '_' | '~' | '*' => Some(i + 1),
            _ => self.letter(i).then_some(i + 1),
        }
    }

    /// Past a path, a query or a fragment at `i`, where there is one.
    fn path(&self, i: usize) -> usize {
        if !matches!(self.at(i), Some('/' | '?' | '#')) {
            return i;
        }
        let mut at = i + 1;
        while let Some(next) = self.step(at) {
            at = next;
        }
        if at > i + 1 || self.at(i) == Some('/') {
            at
        } else {
            i
        }
    }

    /// Past a host with its port and its path at `i`; `dotted`: a host without a scheme, which has
    /// a dot in it or is `localhost`.
    fn place(&self, i: usize, dotted: bool) -> Option<usize> {
        let ended = |at: usize| self.port(at).filter(|&at| self.host_ends(at));
        if dotted
            && self.starts_with(i, "localhost")
            && let Some(at) = ended(i + "localhost".len())
        {
            return Some(self.path(at));
        }
        if let Some(at) = self.numbered(i).and_then(ended) {
            return Some(self.path(at));
        }
        self.labels(i, 11, dotted, &ended).map(|at| self.path(at))
    }

    /// What the name of a mailbox may be made of, besides single dots inside it.
    fn of_mailbox(&self, i: usize) -> bool {
        self.at(i).is_some_and(|c| {
            c.is_ascii_alphanumeric() || (c.is_ascii() && "-!#$%&'*+/=?^_`{|}~".contains(c))
        })
    }

    /// Whether `from..to` is the name of a mailbox.
    fn mailbox(&self, from: usize, to: usize) -> bool {
        (1..=64).contains(&(to - from))
            && (from..to).all(|i| {
                self.of_mailbox(i)
                    || (self.at(i) == Some('.') && i > from && i + 1 < to && self.of_mailbox(i + 1))
            })
    }

    /// Past the address of a mailbox at `i`, after `mailto:`.
    fn mail(&self, i: usize) -> Option<usize> {
        let mut at = i;
        while self.of_mailbox(at) || self.at(at) == Some('.') {
            at += 1;
        }
        if self.at(at) != Some('@') || !self.mailbox(i, at) {
            return None;
        }
        self.labels(at + 1, 5, false, &|end| self.host_ends(end).then_some(end))
    }

    /// The scheme an address may start with at `i`: past it.
    fn scheme(&self, i: usize) -> Option<usize> {
        ["http:", "https:", "ftp:", "//", "mailto:"]
            .into_iter()
            .find(|scheme| self.starts_with(i, scheme))
            .map(|scheme| i + scheme.len())
    }

    /// Past an address whose scheme runs from `i` to `at`.
    fn address(&self, i: usize, at: usize) -> Option<usize> {
        match self.chars[i].to_ascii_lowercase() {
            '/' if i > 0 && matches!(self.chars[i - 1], ':' | '/') => None,
            '/' => self.place(at, true),
            'm' => self.mail(at),
            _ if self.starts_with(at, "//") => self.place(at + 2, false),
            _ => None,
        }
    }

    /// The mailboxes between `from` and `to` said without a scheme: each from where to where.
    fn mailboxes(&self) -> Vec<(usize, usize)> {
        let mut found = Vec::new();
        for sign in (0..self.chars.len()).filter(|&i| self.chars[i] == '@') {
            let mut from = sign;
            while from > 0 && (self.of_mailbox(from - 1) || self.chars[from - 1] == '.') {
                from -= 1;
            }
            let free = from == 0
                || self.parts(from - 1)
                || self.ends(from - 1)
                || matches!(self.chars[from - 1], '"' | '(');
            if !free || !self.mailbox(from, sign) {
                continue;
            }
            let ended = |end: usize| self.host_ends(end).then_some(end);
            if let Some(end) = self.labels(sign + 1, 5, true, &ended) {
                found.push((from, end));
            }
        }
        found
    }

    /// The addresses in the run, from where to where, and whether one is a mailbox said without a
    /// scheme: the first that starts first and of two that start alike the longer.
    fn addresses(&self) -> Vec<(usize, usize, bool)> {
        let mailboxes = self.mailboxes();
        let mut found: Vec<(usize, usize, bool)> = Vec::new();
        let mut taken = 0;
        // Past the last scheme looked at: the sign before the next is not of it.
        let mut looked = 0;
        // A scheme after the next mailbox, looked at again once that is taken.
        let mut waiting: Option<(usize, usize)> = None;
        loop {
            let mailbox = mailboxes.iter().copied().find(|&(from, _)| from >= taken);
            let mut schemed = None;
            loop {
                let next = waiting.take().or_else(|| {
                    let start = looked.max(taken.saturating_sub(1));
                    let found = (start..self.chars.len()).find_map(|before| {
                        if before == 0
                            && let Some(at) = self.scheme(0)
                        {
                            return Some((0, at));
                        }
                        let sign = self.classes[before] != Class::Letter || self.parts(before);
                        // Of a sign beyond the first 65,536 characters only half is looked at again
                        // once an address ended with it.
                        let half = before + 1 == taken && self.chars[before] > '\u{FFFF}';
                        if !sign || half || self.chars[before] == '_' {
                            return None;
                        }
                        self.scheme(before + 1).map(|at| (before + 1, at))
                    });
                    looked = found.map_or(self.chars.len(), |(_, at)| at);
                    found
                });
                let Some((from, at)) = next else {
                    break;
                };
                if from < taken {
                    continue;
                }
                if mailbox.is_some_and(|(first, _)| from > first) {
                    waiting = Some((from, at));
                    break;
                }
                if let Some(end) = self.address(from, at) {
                    schemed = Some((from, end));
                    break;
                }
            }
            let first = match (schemed, mailbox) {
                (Some(a), Some(b)) if b.0 < a.0 || (b.0 == a.0 && b.1 > a.1) => (b.0, b.1, true),
                (Some(a), _) => (a.0, a.1, false),
                (None, Some(b)) => (b.0, b.1, true),
                (None, None) => return found,
            };
            taken = first.1;
            found.push(first);
        }
    }
}

/// A link found in a text: where it is, in bytes, its address as a page writes it and its words.
pub(crate) struct Found {
    pub from: usize,
    pub to: usize,
    pub href: String,
    pub shown: String,
}

/// The words of a text an address may be in, each with where it starts.
fn runs(text: &str) -> impl Iterator<Item = (usize, &str, Run)> {
    let mut start = 0;
    text.split(blank).filter_map(move |word| {
        let from = start;
        let end = from + word.len();
        start = end + text[end..].chars().next().map_or(0, char::len_utf8);
        (word.contains("//") || word.contains('@')).then(|| (from, word, Run::of(word)))
    })
}

/// The links in a plain text.
pub(super) fn in_text(text: &str) -> Vec<Found> {
    let mut found = Vec::new();
    for (start, word, run) in runs(text) {
        let bytes: Vec<usize> = word
            .char_indices()
            .map(|(at, _)| at)
            .chain([word.len()])
            .collect();
        for (from, to, mailbox) in run.addresses() {
            let said = &word[bytes[from]..bytes[to]];
            let scheme = if mailbox { "mailto:" } else { "" };
            let address = format!("{scheme}{said}");
            if let Some(href) = written(&address) {
                let shown = shown(&address);
                let shown = shown.strip_prefix(scheme).unwrap_or(&shown).to_string();
                found.push(Found {
                    from: start + bytes[from],
                    to: start + bytes[to],
                    href,
                    shown,
                });
            }
        }
    }
    found
}

/// Whether there is what looks like an address in a text.
pub(super) fn any_in(text: &str) -> bool {
    runs(text).any(|(_, _, run)| !run.addresses().is_empty())
}

/// How long the address is a text starts with, its scheme with it.
pub(super) fn at_start(text: &str) -> Option<usize> {
    let word = text.split(blank).next().unwrap_or("");
    let run = Run::of(word);
    let end = run.address(0, run.scheme(0)?)?;
    Some(run.chars[..end].iter().map(|c| c.len_utf8()).sum())
}

/// Where the parts of an address are that its host stands between.
#[derive(Default)]
struct Host {
    from: usize,
    to: usize,
    /// What stands before it, without the `@` of nobody.
    before: usize,
    /// Its port with the `:`, where it has one.
    port: std::ops::Range<usize>,
    /// Where what could be no host goes on, up to the port, and what stands after that.
    left: usize,
    after: usize,
    /// Whether it may be said in letters or in punycode: in addresses of the web and of mailboxes.
    named: bool,
}

fn host(address: &str) -> Host {
    let of_scheme = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '+' | '-');
    let scheme = address.len() - address.trim_start_matches(of_scheme).len();
    let scheme = match address[scheme..].starts_with(':') && scheme > 0 {
        true => &address[..=scheme],
        false => "",
    };
    let named = ["", "http:", "https:", "mailto:"].contains(&scheme);
    let slashed = ["", "http:", "https:", "ftp:", "gopher:", "file:"].contains(&scheme);
    let mut from = scheme.len();
    if address[from..].starts_with("//") {
        from += 2;
    } else if slashed {
        return Host::default();
    }
    let to = |from: usize, ends: &[char]| {
        address[from..]
            .find(ends)
            .map_or(address.len(), |at| from + at)
    };
    let whole = &address[from..to(from, &['/', '?', '#'])];
    let sign = whole.rfind('@').map_or(0, |at| at + 1);
    let before = if sign == 1 { from } else { from + sign };
    from += sign;
    let ends = [
        '%', '/', '?', ';', '#', '\'', '{', '}', '|', '\\', '^', '`', '<', '>', '"', ' ', '\r',
        '\n', '\t',
    ];
    let mut after = to(from, &ends);
    if address[from..after].ends_with(':') {
        after -= 1;
    }
    let said = &address[from..after];
    let digits = said.trim_end_matches(|c: char| c.is_ascii_digit());
    let (end, port) = match digits.strip_suffix(':') {
        // A port of no digits is none.
        Some(name) if digits.len() == said.len() => (from + name.len(), after..after),
        Some(name) => (from + name.len(), from + name.len()..after),
        None => (after, after..after),
    };
    let said = &address[from..end];
    let host = |to: usize| Host {
        from,
        to,
        before,
        port: port.clone(),
        left: end,
        after,
        named,
    };
    if said.starts_with('[') && said.ends_with(']') {
        return host(end);
    }
    // A host ends where a part of it is no name.
    let mut at = from;
    for part in said.split('.') {
        let of_name = |c: char| c.is_ascii_alphanumeric() || "+_-".contains(c);
        let long = part.encode_utf16().count() > 63;
        if long || part.contains(|c: char| c.is_ascii() && !of_name(c)) {
            let plain = part.bytes().take_while(|&byte| of_name(byte.into()));
            return host(at + plain.take(63).count());
        }
        at += part.len() + 1;
    }
    host(end)
}

/// An address with its host said by `label`, as it stands where that cannot be.
fn hosted(address: &str, label: impl Fn(&str) -> Option<String>) -> String {
    let host = host(address);
    let said = &address[host.from..host.to];
    let around = |said: &str| {
        let [before, port, left, after] = [
            &address[..host.before],
            &address[host.port.clone()],
            &address[host.to..host.left],
            &address[host.after..],
        ];
        format!("{before}{said}{port}{left}{after}")
    };
    if said.encode_utf16().count() > 255 {
        return around("");
    }
    // The brackets are for numbers, which have a `:`.
    let inside = said
        .strip_prefix('[')
        .and_then(|said| said.strip_suffix(']'));
    let said = inside.unwrap_or(said);
    let labels = said.split(['.', '\u{3002}', '\u{FF0E}', '\u{FF61}']);
    let labels: Option<Vec<String>> = labels.map(label).collect();
    let said = match labels {
        Some(labels) if host.named => labels.join("."),
        _ => said.to_string(),
    };
    match inside.is_some() && said.contains(':') {
        true => around(&format!("[{said}]")),
        false => around(&said),
    }
}

/// An address as a page writes it (`normalizeLink`), none for one that could run code
/// (`validateLink`): what is no plain character percent-encoded, what already is left as it is.
pub(super) fn written(address: &str) -> Option<String> {
    let address = hosted(crate::js::trim(address), |label| {
        if label.is_ascii() {
            Some(label.to_string())
        } else {
            Some(format!("xn--{}", punycode::encode(label)?))
        }
    });
    let mut href = String::with_capacity(address.len());
    let bytes = address.as_bytes();
    let host = host(&address);
    let numbered = address[host.from..host.to].starts_with('[');
    for (i, &byte) in bytes.iter().enumerate() {
        if numbered && (i == host.from || i + 1 == host.to) {
            href.push(byte as char);
            continue;
        }
        let escape = byte == b'%'
            && bytes.get(i + 1).is_some_and(u8::is_ascii_hexdigit)
            && bytes.get(i + 2).is_some_and(u8::is_ascii_hexdigit);
        if escape || byte.is_ascii_alphanumeric() || b";/?:@&=+$,-_.!~*'()#".contains(&byte) {
            href.push(byte as char);
        } else {
            href.push_str(&format!("%{byte:02X}"));
        }
    }
    let said = href.to_ascii_lowercase();
    let runs = ["vbscript:", "javascript:", "file:", "data:"]
        .iter()
        .any(|scheme| said.starts_with(scheme));
    let picture = ["gif", "png", "jpeg", "webp"]
        .iter()
        .any(|kind| said.starts_with(&format!("data:image/{kind};")));
    (!runs || picture).then_some(href)
}

/// An address as a person reads it (`normalizeLinkText`): its host in its own letters, what is
/// percent-encoded as it is said, but for the signs that would then mean something else.
pub(super) fn shown(address: &str) -> String {
    let address = hosted(crate::js::trim(address), |label| {
        match label.strip_prefix("xn--") {
            Some(label) => punycode::decode(&label.to_lowercase()),
            None => Some(label.to_string()),
        }
    });
    let mut said = String::with_capacity(address.len());
    let mut rest = address.as_str();
    while let Some(at) = rest.find('%') {
        said.push_str(&rest[..at]);
        rest = &rest[at..];
        let mut bytes = Vec::new();
        while let Some(byte) = rest
            .get(..3)
            .and_then(|escape| escape.strip_prefix('%'))
            .filter(|digits| digits.bytes().all(|byte| byte.is_ascii_hexdigit()))
            .and_then(|digits| u8::from_str_radix(digits, 16).ok())
        {
            bytes.push(byte);
            rest = &rest[3..];
        }
        if bytes.is_empty() {
            said.push('%');
            rest = &rest[1..];
        }
        decoded(&bytes, &mut said);
    }
    said + rest
}

/// Bytes as the text they are; one that is of none as U+FFFD, and a sign of addresses still encoded.
fn decoded(bytes: &[u8], said: &mut String) {
    let mut at = 0;
    while let Some(&byte) = bytes.get(at) {
        if byte.is_ascii() {
            if b";/?:@&=+$,#%".contains(&byte) {
                said.push_str(&format!("%{byte:02X}"));
            } else {
                said.push(byte as char);
            }
            at += 1;
            continue;
        }
        let (length, bits) = match byte {
            0xC0..=0xDF => (2, u32::from(byte & 0x1F)),
            0xE0..=0xEF => (3, u32::from(byte & 0x0F)),
            0xF0..=0xF7 => (4, u32::from(byte & 0x07)),
            _ => (1, 0),
        };
        let more = bytes.get(at + 1..at + length).unwrap_or(&[]);
        if length == 1 || more.len() + 1 < length || more.iter().any(|b| b & 0xC0 != 0x80) {
            said.push('\u{FFFD}');
            at += 1;
            continue;
        }
        let code = more
            .iter()
            .fold(bits, |code, b| code << 6 | u32::from(b & 0x3F));
        let least = [0, 0, 0x80, 0x800, 0x10000][length];
        match char::from_u32(code).filter(|_| code >= least) {
            Some(c) => said.push(c),
            None => said.extend((0..length).map(|_| '\u{FFFD}')),
        }
        at += length;
    }
}

/// Names of hosts in letters of any script, written in those of ASCII (RFC 3492).
mod punycode {
    const BASE: u32 = 36;
    const LEAST: u32 = 1;
    const MOST: u32 = 26;

    /// How the weights of digits go on after a letter was put in, `first`: the first one.
    fn adapted(delta: u32, count: u32, first: bool) -> u32 {
        let mut delta = if first { delta / 700 } else { delta / 2 };
        delta += delta / count;
        let mut k = 0;
        while delta > (BASE - LEAST) * MOST / 2 {
            delta /= BASE - LEAST;
            k += BASE;
        }
        k + (BASE - LEAST + 1) * delta / (delta + 38)
    }

    fn threshold(k: u32, bias: u32) -> u32 {
        k.saturating_sub(bias).clamp(LEAST, MOST)
    }

    pub fn encode(label: &str) -> Option<String> {
        let letters: Vec<u32> = label.chars().map(u32::from).collect();
        let mut said: String = label.chars().filter(char::is_ascii).collect();
        let basic = said.len() as u32;
        if basic > 0 {
            said.push('-');
        }
        let (mut next, mut delta, mut bias, mut done) = (128u32, 0u32, 72u32, basic);
        while (done as usize) < letters.len() {
            let least = letters.iter().copied().filter(|&c| c >= next).min()?;
            delta = delta.checked_add((least - next).checked_mul(done + 1)?)?;
            next = least;
            for &letter in &letters {
                if letter < next {
                    delta = delta.checked_add(1)?;
                }
                if letter != next {
                    continue;
                }
                let mut rest = delta;
                let mut k = BASE;
                loop {
                    let t = threshold(k, bias);
                    if rest < t {
                        break;
                    }
                    said.push(digit(t + (rest - t) % (BASE - t)));
                    rest = (rest - t) / (BASE - t);
                    k += BASE;
                }
                said.push(digit(rest));
                bias = adapted(delta, done + 1, done == basic);
                delta = 0;
                done += 1;
            }
            delta += 1;
            next += 1;
        }
        Some(said)
    }

    fn digit(value: u32) -> char {
        char::from(if value < 26 {
            b'a' + value as u8
        } else {
            b'0' + (value - 26) as u8
        })
    }

    pub fn decode(said: &str) -> Option<String> {
        let (basic, rest) = match said.rfind('-') {
            Some(at) => (&said[..at], &said[(at + usize::from(at > 0))..]),
            None => ("", said),
        };
        if !said.is_ascii() {
            return None;
        }
        let mut letters: Vec<char> = basic.chars().collect();
        let (mut next, mut at, mut bias) = (128u32, 0u32, 72u32);
        let mut digits = rest.bytes().peekable();
        while digits.peek().is_some() {
            let before = at;
            let (mut weight, mut k) = (1u32, BASE);
            loop {
                let value = match digits.next()? {
                    byte @ b'a'..=b'z' => u32::from(byte - b'a'),
                    byte @ b'0'..=b'9' => u32::from(byte - b'0') + 26,
                    _ => return None,
                };
                at = at.checked_add(value.checked_mul(weight)?)?;
                let t = threshold(k, bias);
                if value < t {
                    break;
                }
                weight = weight.checked_mul(BASE - t)?;
                k += BASE;
            }
            let count = letters.len() as u32 + 1;
            bias = adapted(at - before, count, before == 0);
            next = next.checked_add(at / count)?;
            at %= count;
            letters.insert(at as usize, char::from_u32(next)?);
            at += 1;
        }
        Some(letters.into_iter().collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(text: &str) -> Vec<(&str, String)> {
        let found = in_text(text).into_iter();
        found
            .map(|link| (&text[link.from..link.to], link.href))
            .collect()
    }

    #[test]
    fn finds_what_a_person_writes_and_leaves_the_sentence_s_own_signs() {
        assert_eq!(
            found("See https://x.example/a?b=c, (http://y.example:80/(z)) and me@example.org."),
            [
                ("https://x.example/a?b=c", "https://x.example/a?b=c".into()),
                ("http://y.example:80/(z)", "http://y.example:80/(z)".into()),
                ("me@example.org", "mailto:me@example.org".into()),
            ]
        );
    }

    #[test]
    fn finds_none_where_none_is_said() {
        for text in [
            "// a comment",
            "a//b",
            "http://",
            "x@y",
            "https://a.b:99999",
            "ahttp://",
            "http://[1::2::3]",
        ] {
            assert_eq!(found(text), [], "{text}");
        }
    }

    #[test]
    fn finds_hosts_in_other_scripts_and_by_their_numbers() {
        assert_eq!(
            found("https://bücher.example/ü //例え.テスト http://[::1]:80/"),
            [
                (
                    "https://bücher.example/ü",
                    "https://xn--bcher-kva.example/%C3%BC".into()
                ),
                ("//例え.テスト", "//xn--r8jz45g.xn--zckzah".into()),
                ("http://[::1]:80/", "http://[::1]:80/".into()),
            ]
        );
    }

    #[test]
    fn writes_an_address_as_a_page_does_and_none_that_runs_code() {
        assert_eq!(written("/a b/ü%20%x"), Some("/a%20b/%C3%BC%20%25x".into()));
        assert_eq!(written("JavaScript:alert(1)"), None);
        assert_eq!(written("data:text/html,x"), None);
        let picture = "data:image/png;base64,AA";
        assert_eq!(written(picture), Some(picture.into()));
    }

    #[test]
    fn shows_an_address_as_a_person_reads_it() {
        let shown = |address| super::shown(address);
        assert_eq!(
            shown("http://xn--bcher-kva.example/%C3%BC%2F%20a"),
            "http://bücher.example/ü%2F a"
        );
        assert_eq!(
            shown("http://x.example/%FF%zz"),
            "http://x.example/\u{FFFD}%zz"
        );
    }

    #[test]
    fn says_names_in_punycode_and_back() {
        // Of RFC 3492's own examples (7.1).
        for (name, said) in [
            ("他们为什么不说中文", "ihqwcrb4cv8a8dqg056pqjye"),
            (
                "почемужеонинеговорятпорусски",
                "b1abfaaepdrnnbgefbadotcwatmq2g4l",
            ),
            ("3年b組金八先生", "3b-ww4c5e180e575a65lsy2b"),
        ] {
            assert_eq!(punycode::encode(name).as_deref(), Some(said));
            assert_eq!(punycode::decode(said).as_deref(), Some(name));
        }
    }
}
