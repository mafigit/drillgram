//! The links of a card's Markdown, for a live picture (`display/picture.rs`): those markdown-it
//! finds in plain text for the reference (apps/web `lib/markdown.ts`, `linkify: true`), which reads
//! an address with its scheme (`http:`, `https:`, `ftp:`, `mailto:`), one that starts with `//` and
//! an e-mail address without any, and an address as a page writes it (percent-encoded). Written
//! here by its rules, in words: where an address may start, what a host is, how far a path goes.
//! What it does not know for sure it refuses: a host in letters of another script, which would be
//! written in punycode, and a sign of which it does not know whether it is punctuation.
//! `js/__tests__/picture.spec.ts` compares both on generated Markdown.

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

const NOT_KNOWN: &str = "a link next to a sign the core does not know";
const FOREIGN: &str = "a link to a host in other letters";
const TOO_LONG: &str = "a word too long to look for links in";

fn class(c: char) -> Result<Class, &'static str> {
    if c.is_whitespace() || c.is_control() {
        return Ok(Class::Blank);
    }
    if c.is_ascii() {
        let letter = c.is_ascii_alphanumeric()
            || matches!(c, '$' | '+' | '<' | '=' | '>' | '^' | '`' | '|' | '~');
        return Ok(if letter { Class::Letter } else { Class::Sign });
    }
    if c.is_alphanumeric() {
        return Ok(Class::Letter);
    }
    match c as u32 {
        // ¡ § « ¶ · » ¿, dashes and quotes, … ‰ ′ ‹ › ‼ and the like, 、。〃 and the brackets beside them.
        0xA1 | 0xA7 | 0xAB | 0xB6 | 0xB7 | 0xBB | 0xBF => Ok(Class::Sign),
        0x2010..=0x2027 | 0x2030..=0x2043 | 0x2045..=0x2051 | 0x2053..=0x205E => Ok(Class::Sign),
        0x3001..=0x3003 | 0x3008..=0x3011 | 0x3014..=0x301F => Ok(Class::Sign),
        // The rest of Latin-1, marks on letters, invisible signs, currencies, arrows and pictures.
        0xA0..=0xFF | 0x300..=0x36F | 0x200B..=0x200F | 0x2060..=0x206F | 0x20A0..=0x20CF => {
            Ok(Class::Letter)
        }
        0x2190..=0x2307 | 0x2600..=0x2767 | 0xFE00..=0xFE0F | 0x1F000..=0x1FAFF => {
            Ok(Class::Letter)
        }
        _ => Err(NOT_KNOWN),
    }
}

/// How a link is found: by its `://` while the text is read, or looked for in it afterwards, with a
/// scheme or as a mailbox without any.
#[derive(Clone, Copy, PartialEq)]
enum By {
    Reading,
    Looking,
    Mailbox,
}

/// A stretch between blanks, its characters and what each is.
struct Run {
    chars: Vec<char>,
    classes: Vec<Class>,
}

impl Run {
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

    /// The labels of a host from `i`, by dots, and where they end; none where one is no label.
    fn labels(&self, i: usize) -> Option<(usize, usize)> {
        let mut at = i;
        let mut count = 0;
        loop {
            let from = at;
            while self.letter(at) || (at > from && self.at(at) == Some('-')) {
                at += 1;
            }
            if at == from || at - from > 63 || self.at(at - 1) == Some('-') {
                return None;
            }
            count += 1;
            if self.at(at) == Some('.') && self.letter(at + 1) {
                at += 1;
            } else {
                return Some((count, at));
            }
        }
    }

    /// Whether the last label before `end` is one a name on the internet may end in: without `-`.
    fn rooted(&self, end: usize) -> bool {
        self.chars[..end]
            .iter()
            .rev()
            .take_while(|&&c| c != '.')
            .all(|&c| c != '-')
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
                .or_else(|| (self.letter(i + 1) || self.at(i + 1) == Some('-')).then_some(i + 1)),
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
        let (count, at) = self.labels(i)?;
        if count > 11 || (dotted && (count < 2 || !self.rooted(at))) {
            return None;
        }
        ended(at).map(|at| self.path(at))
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
        let (count, end) = self.labels(at + 1)?;
        (count <= 5 && self.host_ends(end)).then_some(end)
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
            if let Some((count, end)) = self.labels(sign + 1)
                && (2..=5).contains(&count)
                && self.rooted(end)
                && self.host_ends(end)
            {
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
                        if !sign || self.chars[before] == '_' {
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

    fn part(&self, from: usize, to: usize) -> Run {
        Run {
            chars: self.chars[from..to].to_vec(),
            classes: self.classes[from..to].to_vec(),
        }
    }

    /// The links markdown-it finds: while it reads the text those with `://`, then what is left of
    /// the text between them is looked through.
    fn links(&self) -> Vec<(usize, usize, By)> {
        let mut found: Vec<(usize, usize, By)> = Vec::new();
        let mut read = 0;
        let mut i = 0;
        while i < self.chars.len() {
            if self.starts_with(i, "://") {
                let of_scheme = |c: char| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.');
                let mut from = i;
                while from > read && i - from < 10 && of_scheme(self.chars[from - 1]) {
                    from -= 1;
                }
                let rest = self.part(from, self.chars.len());
                let address = (from < i && self.chars[from].is_ascii_alphabetic())
                    .then(|| rest.scheme(0))
                    .flatten()
                    .and_then(|at| rest.address(0, at));
                if let Some(end) = address {
                    self.between(read, from, &mut found);
                    found.push((from, from + end, By::Reading));
                    read = from + end;
                    i = read;
                    continue;
                }
            }
            i += 1;
        }
        self.between(read, self.chars.len(), &mut found);
        found
    }

    fn between(&self, from: usize, to: usize, found: &mut Vec<(usize, usize, By)>) {
        let links = self.part(from, to).addresses();
        found.extend(links.into_iter().map(|(a, b, mailbox)| {
            let by = if mailbox { By::Mailbox } else { By::Looking };
            (from + a, from + b, by)
        }));
    }
}

/// A link found in a plain text: where it is, in bytes, and its address as a page writes it.
pub(crate) struct Found {
    pub from: usize,
    pub to: usize,
    pub href: String,
    /// Found by its `://` while the text is read, not looked for in it afterwards.
    pub schemed: bool,
}

/// The words of a text an address may be in, each with where it starts.
fn runs(text: &str) -> impl Iterator<Item = Result<(usize, &str, Run), &'static str>> {
    let blank = |c: char| c.is_whitespace() || c.is_control();
    let mut start = 0;
    text.split(blank).filter_map(move |word| {
        let from = start;
        let end = from + word.len();
        start = end + text[end..].chars().next().map_or(0, char::len_utf8);
        if !word.contains("//") && !word.contains('@') {
            return None;
        }
        let chars: Vec<char> = word.chars().collect();
        if chars.len() > 1000 {
            return Some(Err(TOO_LONG));
        }
        let classes: Result<Vec<Class>, _> = chars.iter().map(|&c| class(c)).collect();
        Some(classes.map(|classes| (from, word, Run { chars, classes })))
    })
}

/// The links in a plain text.
pub(crate) fn links_in(text: &str) -> Result<Vec<Found>, &'static str> {
    let mut found = Vec::new();
    for run in runs(text) {
        let (from, word, run) = run?;
        let bytes: Vec<usize> = word
            .char_indices()
            .map(|(at, _)| at)
            .chain([word.len()])
            .collect();
        for (a, b, by) in run.links() {
            let said = &word[bytes[a]..bytes[b]];
            let href = if by == By::Mailbox {
                written(&format!("mailto:{said}"))?
            } else {
                written(said)?
            };
            if let Some(href) = href {
                let (from, to) = (from + bytes[a], from + bytes[b]);
                let schemed = by == By::Reading;
                found.push(Found {
                    from,
                    to,
                    href,
                    schemed,
                });
            }
        }
    }
    Ok(found)
}

/// Whether there is what looks like an address in a text.
pub(crate) fn any_in(text: &str) -> Result<bool, &'static str> {
    for run in runs(text) {
        if !run?.2.addresses().is_empty() {
            return Ok(true);
        }
    }
    Ok(false)
}

/// An address as a page writes it (`normalizeLink`), none for one that could run code
/// (`validateLink`): what is no plain character percent-encoded, what already is left as it is.
pub(crate) fn written(address: &str) -> Result<Option<String>, &'static str> {
    let address = crate::js::trim(address);
    let said = address.to_ascii_lowercase();
    let runs = ["vbscript:", "javascript:", "file:", "data:"]
        .iter()
        .any(|scheme| said.starts_with(scheme));
    let picture = ["gif", "png", "jpeg", "webp"]
        .iter()
        .any(|kind| said.starts_with(&format!("data:image/{kind};")));
    if runs && !picture {
        return Ok(None);
    }
    // Its host, where it has one, is a name as it stands: another script's would be punycode.
    let scheme = address
        .find(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '.' | '+' | '-')))
        .filter(|&at| at > 0 && address[at..].starts_with(':'))
        .map_or("", |at| &address[..=at]);
    let rest = &address[scheme.len()..];
    let slashed = ["", "http:", "https:", "ftp:", "gopher:", "file:"]
        .contains(&scheme.to_ascii_lowercase().as_str());
    if rest.starts_with("//") || !slashed {
        let rest = rest.strip_prefix("//").unwrap_or(rest);
        let host = &rest[..rest.find(['/', '?', '#']).unwrap_or(rest.len())];
        let host = host.rsplit_once('@').map_or(host, |(_, host)| host);
        let (name, port) = host.split_once(':').unwrap_or((host, ""));
        let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '_' | '.');
        if name.len() > 255
            || !name.chars().all(plain)
            || name.split('.').any(|label| label.len() > 63)
            || !port.chars().all(|c| c.is_ascii_digit())
        {
            return Err(FOREIGN);
        }
    }
    let mut href = String::with_capacity(address.len());
    let bytes = address.as_bytes();
    for (i, &byte) in bytes.iter().enumerate() {
        let escape = byte == b'%'
            && bytes.get(i + 1).is_some_and(u8::is_ascii_hexdigit)
            && bytes.get(i + 2).is_some_and(u8::is_ascii_hexdigit);
        if escape || byte.is_ascii_alphanumeric() || b";/?:@&=+$,-_.!~*'()#".contains(&byte) {
            href.push(byte as char);
        } else {
            href.push_str(&format!("%{byte:02X}"));
        }
    }
    Ok(Some(href))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(text: &str) -> Vec<(&str, String)> {
        links_in(text)
            .expect("read")
            .into_iter()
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
        ] {
            assert_eq!(found(text), [], "{text}");
        }
    }

    #[test]
    fn refuses_what_it_does_not_know() {
        let why = |text: &str| links_in(text).err();
        assert_eq!(why("https://bücher.example"), Some(FOREIGN));
        assert_eq!(why("https://a.example/\u{0F3A}"), Some(NOT_KNOWN));
        assert_eq!(
            why(&format!("https://a.example/{}", "x".repeat(1000))),
            Some(TOO_LONG)
        );
    }

    #[test]
    fn writes_an_address_as_a_page_does_and_none_that_runs_code() {
        let href = |address| written(address).expect("known");
        assert_eq!(href("/a b/ü%20%x"), Some("/a%20b/%C3%BC%20%25x".into()));
        assert_eq!(href("JavaScript:alert(1)"), None);
        assert_eq!(href("data:text/html,x"), None);
        assert_eq!(
            href("data:image/png;base64,AA"),
            Some("data:image/png;base64,AA".into())
        );
    }
}
