//! What is in a text: marks around words, code, links, pictures, breaks.

use super::links;
use super::parts::{References, Title, destination, name_of, reference, title};
use super::{Mark, Span};

/// How deep marks are looked for in each other.
const DEEPEST: usize = 100;

/// A piece as it is read, before its marks are matched and links looked for in its words.
#[derive(Clone, Debug, PartialEq)]
enum Piece {
    Text(String),
    /// A sign written as `\*` or `&amp;`: a text of its own, no link goes over it.
    Sign(String),
    Done(Span),
}

/// A run's `*`, `_` or `~~` that may open or close.
struct Marks {
    mark: u8,
    /// How many of them stand together; none for `~~`, which the rule of three does not know.
    run: usize,
    /// Its piece.
    at: usize,
    opens: bool,
    closes: bool,
    /// The one that closes it.
    end: Option<usize>,
}

struct Reader<'t> {
    text: &'t str,
    bytes: &'t [u8],
    at: usize,
    end: usize,
    pieces: Vec<Piece>,
    /// The words read since the last piece.
    words: String,
    marks: Vec<Marks>,
    links: &'t References,
    /// How many links what is read stands in.
    linked: usize,
    depth: usize,
    /// Past what begins at a place, once it was looked past.
    past: Vec<usize>,
    /// Where a run of so many backticks starts, of all from the first place looked from.
    ticks: Vec<(usize, usize)>,
    ticked: usize,
}

/// The spans of a text.
pub(super) fn read(text: &str, links: &References) -> Vec<Span> {
    let mut reader = Reader::new(text, links);
    reader.run();
    finished(text, reader.pieces)
}

/// The spans of the text an item of a list starts with, and whether it is a task and done:
/// `[ ] ` or `[x] ` before it.
pub(super) fn read_item(text: &str, links: &References) -> (Option<bool>, Vec<Span>) {
    let mut reader = Reader::new(text, links);
    reader.run();
    let mut task = None;
    if let Some(Piece::Text(first)) = reader.pieces.first_mut() {
        task = match first.get(..4) {
            Some("[ ] ") => Some(false),
            Some("[x] " | "[X] ") => Some(true),
            _ => None,
        };
        if task.is_some() {
            first.drain(..4);
        }
    }
    (task, finished(text, reader.pieces))
}

/// What a character is beside a mark.
#[derive(Clone, Copy, PartialEq)]
enum Beside {
    Blank,
    Sign,
    Letter,
}

fn beside(c: Option<char>) -> Beside {
    let Some(c) = c else {
        return Beside::Blank;
    };
    if matches!(c, '\t'..='\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'..='\u{200A}' | '\u{202F}' | '\u{205F}' | '\u{3000}')
    {
        return Beside::Blank;
    }
    if c.is_ascii() {
        return if c.is_ascii_punctuation() {
            Beside::Sign
        } else {
            Beside::Letter
        };
    }
    if super::sign(c).1 {
        Beside::Sign
    } else {
        Beside::Letter
    }
}

impl<'t> Reader<'t> {
    fn new(text: &'t str, links: &'t References) -> Self {
        Reader {
            text,
            bytes: text.as_bytes(),
            at: 0,
            end: text.len(),
            pieces: Vec::new(),
            words: String::new(),
            marks: Vec::new(),
            links,
            linked: 0,
            depth: 0,
            past: vec![0; text.len() + 1],
            ticks: Vec::new(),
            ticked: usize::MAX,
        }
    }

    fn byte(&self, at: usize) -> Option<u8> {
        (at < self.end).then(|| self.bytes[at])
    }

    /// Ends the words read so far, and puts a piece after them.
    fn put(&mut self, piece: Piece) {
        self.said();
        self.pieces.push(piece);
    }

    fn said(&mut self) {
        if !self.words.is_empty() {
            let words = std::mem::take(&mut self.words);
            self.pieces.push(Piece::Text(words));
        }
    }

    /// Reads up to the end, and matches the marks met.
    fn run(&mut self) {
        while self.at < self.end {
            if self.depth < DEEPEST && self.one(false) {
                continue;
            }
            let c = self.text[self.at..].chars().next().expect("a character");
            self.words.push(c);
            self.at += c.len_utf8();
        }
        self.said();
        let marks = std::mem::take(&mut self.marks);
        matched(&mut self.pieces, marks);
    }

    /// Reads what begins here, if anything does; `quiet`: only looks past it.
    fn one(&mut self, quiet: bool) -> bool {
        match self.bytes[self.at] {
            b':' => self.address(quiet),
            b'\n' => self.line_break(quiet),
            b'\\' => self.escape(quiet),
            b'`' => self.code(quiet),
            b'*' | b'_' | b'~' if !quiet => self.marks(),
            b'[' => self.link(quiet),
            b'!' => self.picture(quiet),
            b'<' => self.bracketed(quiet),
            b'&' => self.reference(quiet),
            _ => false,
        }
    }

    /// Goes past what begins here without reading it, a character where nothing does.
    fn skip(&mut self) {
        let at = self.at;
        if self.past[at] > 0 {
            self.at = self.past[at];
            return;
        }
        if self.depth >= DEEPEST {
            self.at = self.end;
        } else {
            self.depth += 1;
            let read = self.one(true);
            self.depth -= 1;
            if !read {
                self.at += self.text[at..].chars().next().map_or(1, char::len_utf8);
            }
        }
        self.past[at] = self.at;
    }

    /// `://` after a scheme: an address, found while the text is read.
    fn address(&mut self, quiet: bool) -> bool {
        if self.linked > 0 || !self.text[self.at..self.end].starts_with("://") {
            return false;
        }
        let of_scheme = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '+' | '-');
        // Of the text before it as much is looked at as there are words read last, in UTF-16's
        // units: those very words, but for a place that is only looked past, where the words are
        // the ones before that. So the reference does.
        let mut units = self.words.encode_utf16().count();
        let near = |c: &char| {
            let near = units >= c.len_utf16();
            units = units.saturating_sub(c.len_utf16());
            near && of_scheme(*c)
        };
        let scheme = self.text[..self.at].chars().rev().take_while(near).count();
        let from = self.at - scheme;
        if scheme == 0 || !self.bytes[from].is_ascii_alphabetic() {
            return false;
        }
        let Some(length) = links::at_start(&self.text[from..]) else {
            return false;
        };
        // Marks at its end are marks.
        let said = self.text[from..from + length].trim_end_matches('*');
        if said.len() <= scheme {
            return false;
        }
        let Some(href) = links::written(said) else {
            return false;
        };
        if !quiet {
            self.words.truncate(self.words.len() - scheme);
            self.put_link(href, links::shown(said));
        }
        self.at = from + said.len();
        true
    }

    fn put_link(&mut self, href: String, words: String) {
        self.put(Piece::Done(Span::Open(Mark::Link(href.clone()))));
        self.pieces.push(Piece::Text(words));
        self.pieces.push(Piece::Done(Span::Close(Mark::Link(href))));
    }

    fn past_blanks(&mut self) {
        while matches!(self.byte(self.at), Some(b' ' | b'\t')) {
            self.at += 1;
        }
    }

    fn line_break(&mut self, quiet: bool) -> bool {
        if !quiet {
            let words = self.words.trim_end_matches(' ').len();
            self.words.truncate(words);
            self.put(Piece::Done(Span::Break));
        }
        self.at += 1;
        self.past_blanks();
        true
    }

    fn escape(&mut self, quiet: bool) -> bool {
        let Some(next) = self.byte(self.at + 1) else {
            return false;
        };
        if next == b'\n' {
            if !quiet {
                self.put(Piece::Done(Span::Break));
            }
            self.at += 2;
            self.past_blanks();
            return true;
        }
        if next == b' ' {
            // No sign, but a text of its own.
            if !quiet {
                self.put(Piece::Sign("\\".into()));
            }
            self.at += 1;
            return true;
        }
        let c = self.text[self.at + 1..]
            .chars()
            .next()
            .expect("a character");
        let to = self.at + 1 + c.len_utf8();
        if !quiet {
            let from = self.at + usize::from(c.is_ascii_punctuation());
            self.put(Piece::Sign(self.text[from..to].to_string()));
        }
        self.at = to;
        true
    }

    fn code(&mut self, quiet: bool) -> bool {
        let run = |at: usize| {
            let rest = &self.bytes[at..];
            rest.iter().take_while(|&&byte| byte == b'`').count()
        };
        let opens = run(self.at);
        let from = self.at + opens;
        let same = |tick: &&(usize, usize)| tick.0 == opens && tick.1 > self.at;
        if self.at < self.ticked || self.ticks.iter().any(|tick| same(&tick)) {
            let mut met = Vec::new();
            let mut at = from;
            while let Some(next) = self.text[at..].find('`') {
                let start = at + next;
                let length = run(start);
                at = start + length;
                if length == opens {
                    if !quiet {
                        let code = self.text[from..start].replace('\n', " ");
                        let bare = code.strip_prefix(' ').and_then(|c| c.strip_suffix(' '));
                        let bare = bare.filter(|bare| bare.bytes().any(|byte| byte != b' '));
                        let code = bare.map_or(code.clone(), str::to_string);
                        self.put(Piece::Done(Span::Code(code)));
                    }
                    self.at = at;
                    return true;
                }
                met.push((length, start));
            }
            // None closes it, nor any run this long before the end.
            if self.at < self.ticked {
                self.ticks = met;
                self.ticked = self.at;
            }
        }
        if !quiet {
            self.words.push_str(&self.text[self.at..from]);
        }
        self.at = from;
        true
    }

    /// A run of `*`, `_` or `~`.
    fn marks(&mut self) -> bool {
        let mark = self.bytes[self.at];
        let rest = &self.bytes[self.at..self.end];
        let length = rest.iter().take_while(|&&byte| byte == mark).count();
        if mark == b'~' && length < 2 {
            return false;
        }
        let to = self.at + length;
        let before = beside(self.text[..self.at].chars().next_back());
        let after = beside(self.text[to..self.end].chars().next());
        let opens = after != Beside::Blank && (after != Beside::Sign || before != Beside::Letter);
        let closes = before != Beside::Blank && (before != Beside::Sign || after != Beside::Letter);
        // `_` inside a word is a letter of it.
        let word = mark == b'_';
        let (opens, closes) = (
            opens && (!word || !closes || before == Beside::Sign),
            closes && (!word || !opens || after == Beside::Sign),
        );
        let (width, run) = if mark == b'~' { (2, 0) } else { (1, length) };
        if length % width == 1 {
            self.put(Piece::Text("~".into()));
        }
        for _ in 0..length / width {
            let at = self.at;
            self.put(Piece::Text(self.text[at..at + width].to_string()));
            self.marks.push(Marks {
                mark,
                run,
                at: self.pieces.len() - 1,
                opens,
                closes,
                end: None,
            });
        }
        self.at = to;
        true
    }

    /// Where the `]` is that closes the `[` at `from`; none where there is none or, where links may
    /// not lie in it, one does.
    fn closed(&mut self, from: usize, linkless: bool) -> Option<usize> {
        let at = std::mem::replace(&mut self.at, from + 1);
        let mut depth = 1;
        let mut found = None;
        while self.at < self.end {
            let mark = self.bytes[self.at];
            if mark == b']' {
                depth -= 1;
                if depth == 0 {
                    found = Some(self.at);
                    break;
                }
            }
            let before = self.at;
            self.skip();
            if mark == b'[' {
                if self.at == before + 1 {
                    depth += 1;
                } else if linkless {
                    break;
                }
            }
        }
        self.at = at;
        found
    }

    fn past_white(&self, mut at: usize) -> usize {
        while matches!(self.byte(at), Some(b' ' | b'\t' | b'\n')) {
            at += 1;
        }
        at
    }

    /// Where a link or a `picture` whose words end at `closed` leads, and past it.
    fn leads(&mut self, from: usize, closed: usize, picture: bool) -> Option<(String, usize)> {
        let mut at = closed + 1;
        if self.byte(at) == Some(b'(') {
            at = self.past_white(at + 1);
            if at >= self.end {
                return None;
            }
            let mut href = String::new();
            if let Some((to, address)) = destination(self.text, at, self.end) {
                if let Some(written) = links::written(&address) {
                    href = written;
                    at = to;
                }
                let start = at;
                at = self.past_white(at);
                if at > start
                    && let Title::To(to) = title(self.text, at, self.end)
                {
                    at = self.past_white(to);
                }
            }
            if self.byte(at) == Some(b')') {
                return Some((href, at + 1));
            }
            if picture {
                return None;
            }
            // No address: a link may still be one defined, by the name after what was read.
            at += 1;
        }
        if self.links.is_empty() {
            return None;
        }
        let mut name = "";
        let mut to = closed + 1;
        if self.byte(at) == Some(b'[')
            && let Some(end) = self.closed(at, false)
        {
            name = &self.text[at + 1..end];
            to = end + 1;
        }
        if name.is_empty() {
            name = &self.text[from..closed];
        }
        let href = self.links.get(&name_of(name))?;
        Some((href.clone(), to))
    }

    fn link(&mut self, quiet: bool) -> bool {
        let from = self.at + 1;
        let Some(closed) = self.closed(self.at, true) else {
            return false;
        };
        let Some((href, to)) = self.leads(from, closed, false) else {
            return false;
        };
        if !quiet {
            self.put(Piece::Done(Span::Open(Mark::Link(href.clone()))));
            let end = std::mem::replace(&mut self.end, closed);
            let marks = std::mem::take(&mut self.marks);
            self.at = from;
            self.linked += 1;
            self.depth += 1;
            self.run();
            self.depth -= 1;
            self.linked -= 1;
            self.marks = marks;
            self.end = end;
            self.pieces.push(Piece::Done(Span::Close(Mark::Link(href))));
        }
        self.at = to;
        true
    }

    fn picture(&mut self, quiet: bool) -> bool {
        if self.byte(self.at + 1) != Some(b'[') {
            return false;
        }
        let from = self.at + 2;
        let Some(closed) = self.closed(self.at + 1, false) else {
            return false;
        };
        let Some((_, to)) = self.leads(from, closed, true) else {
            return false;
        };
        if !quiet {
            let words = self.text[from..closed].to_string();
            self.put(Piece::Done(Span::Picture(words)));
        }
        self.at = to;
        true
    }

    /// An address in `<…>`.
    fn bracketed(&mut self, quiet: bool) -> bool {
        let rest = &self.text[self.at + 1..self.end];
        let Some(length) = rest
            .find(['<', '>'])
            .filter(|&at| rest.as_bytes()[at] == b'>')
        else {
            return false;
        };
        let said = &rest[..length];
        let href = if with_scheme(said) {
            links::written(said)
        } else if mailbox(said) {
            links::written(&format!("mailto:{said}"))
        } else {
            None
        };
        let Some(href) = href else {
            return false;
        };
        if !quiet {
            let shown = links::shown(said);
            self.put_link(href, shown);
        }
        self.at += length + 2;
        true
    }

    fn reference(&mut self, quiet: bool) -> bool {
        let Some((length, said)) = reference(&self.text[self.at..self.end]) else {
            return false;
        };
        if !quiet {
            self.put(Piece::Sign(said));
        }
        self.at += length;
        true
    }
}

/// Whether an address in `<…>` has a scheme, whatever it is, and nothing a page would not take.
fn with_scheme(said: &str) -> bool {
    let Some((scheme, rest)) = said.split_once(':') else {
        return false;
    };
    let letter = |c: char| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-');
    (2..=32).contains(&scheme.len())
        && scheme.starts_with(|c: char| c.is_ascii_alphabetic())
        && scheme.chars().all(letter)
        && !rest.contains(|c: char| c <= ' ')
}

/// Whether what stands in `<…>` is the address of a mailbox, by HTML's rule.
fn mailbox(said: &str) -> bool {
    let Some((name, host)) = said.split_once('@') else {
        return false;
    };
    let of_name = |c: char| c.is_ascii_alphanumeric() || ".!#$%&'*+/=?^_`{|}~-".contains(c);
    let label = |label: &str| {
        (1..=63).contains(&label.len())
            && label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
            && !label.starts_with('-')
            && !label.ends_with('-')
    };
    !name.is_empty() && name.chars().all(of_name) && host.split('.').all(label)
}

/// Matches the marks of a text, CommonMark's way: each that closes with the nearest before it that
/// opens, and what stands open between them is text.
fn matched(pieces: &mut [Piece], mut marks: Vec<Marks>) {
    // Those that may still open, the last on top, and how far down a kind was looked for in vain.
    let mut open: Vec<usize> = Vec::new();
    let mut looked: std::collections::HashMap<(u8, bool, usize), usize> = Default::default();
    // Where the run begins that a mark stands in: it closes none of its own run.
    let mut run_from = 0;
    let mut last: Option<usize> = None;
    for i in 0..marks.len() {
        let (mark, run, opens) = (marks[i].mark, marks[i].run, marks[i].opens);
        let same = last.is_some_and(|last| {
            marks[last].mark == mark && marks[last].at + 1 == marks[i].at && last + 1 == i
        });
        if !same {
            run_from = i;
        }
        last = Some(i);
        if marks[i].closes {
            let key = (mark, opens, run % 3);
            let least = looked.get(&key).copied().unwrap_or(0);
            let fits = |&&at: &&usize| {
                let of = &marks[at];
                let odd = (of.closes || opens)
                    && (of.run + run).is_multiple_of(3)
                    && !(of.run.is_multiple_of(3) && run.is_multiple_of(3));
                at < run_from && at >= least && of.mark == mark && of.opens && !odd
            };
            if let Some(&opener) = open.iter().rev().find(fits) {
                open.truncate(open.iter().position(|&at| at == opener).unwrap_or(0));
                marks[opener].end = Some(i);
                marks[opener].closes = false;
                marks[i].opens = false;
                last = None;
                continue;
            }
            looked.insert(key, run_from);
        }
        if marks[i].opens {
            open.push(i);
        }
    }
    struck(pieces, &marks);
    let mut i = marks.len();
    while i > 0 {
        i -= 1;
        let Some(end) = marks[i].end.filter(|_| marks[i].mark != b'~') else {
            continue;
        };
        // Two beside each other at both ends are one that is strong.
        let strong = i > 0
            && marks[i - 1].end == Some(end + 1)
            && marks[i - 1].mark == marks[i].mark
            && marks[i - 1].at + 1 == marks[i].at
            && marks[end + 1].at == marks[end].at + 1;
        let kind = if strong { Mark::Strong } else { Mark::Slanted };
        pieces[marks[i].at] = Piece::Done(Span::Open(kind.clone()));
        pieces[marks[end].at] = Piece::Done(Span::Close(kind));
        if strong {
            i -= 1;
            pieces[marks[i].at] = Piece::Text(String::new());
            pieces[marks[end + 1].at] = Piece::Text(String::new());
        }
    }
}

/// `~~` around words.
fn struck(pieces: &mut [Piece], marks: &[Marks]) {
    let mut lone = Vec::new();
    for of in marks.iter().filter(|of| of.mark == b'~') {
        let Some(end) = of.end else {
            continue;
        };
        pieces[of.at] = Piece::Done(Span::Open(Mark::Struck));
        let end = marks[end].at;
        pieces[end] = Piece::Done(Span::Close(Mark::Struck));
        if end > 0 && matches!(&pieces[end - 1], Piece::Text(text) if text == "~") {
            lone.push(end - 1);
        }
    }
    // Of an odd number of them the odd one stands behind the marks it came with.
    while let Some(at) = lone.pop() {
        let closes = |piece: &Piece| *piece == Piece::Done(Span::Close(Mark::Struck));
        let more = pieces[at + 1..].iter().take_while(|p| closes(p)).count();
        pieces.swap(at, at + more);
    }
}

/// The spans of what was read of a text: words that stand together in one, the links in them found.
fn finished(text: &str, pieces: Vec<Piece>) -> Vec<Span> {
    // Texts beside each other are one, a sign apart is its own.
    let mut joined: Vec<Piece> = Vec::with_capacity(pieces.len());
    for piece in pieces {
        match (joined.last_mut(), piece) {
            (Some(Piece::Text(before)), Piece::Text(more)) => before.push_str(&more),
            (_, piece) => joined.push(piece),
        }
    }
    let mut spans: Vec<Span> = Vec::with_capacity(joined.len());
    let looks = links::any_in(text);
    // In the words of a link none is looked for, from its end back to where the nearest link
    // starts: what stands before a `<http://…>` in a link's words is looked at.
    let mut within = false;
    let mut linked: Vec<bool> = Vec::with_capacity(joined.len());
    for piece in joined.iter().rev() {
        match piece {
            Piece::Done(Span::Open(Mark::Link(_))) => within = false,
            Piece::Done(Span::Close(Mark::Link(_))) => within = true,
            _ => {}
        }
        linked.push(within);
    }
    let mut after_sign = false;
    for (piece, linked) in joined.into_iter().zip(linked.into_iter().rev()) {
        let sign = matches!(piece, Piece::Sign(_));
        match piece {
            Piece::Sign(said) => push(&mut spans, &said),
            Piece::Text(said) => {
                let mut from = 0;
                let found = if looks && !linked {
                    links::in_text(&said)
                } else {
                    Vec::new()
                };
                for link in found {
                    // What looks like one right after a sign is none.
                    if after_sign && link.from == 0 {
                        continue;
                    }
                    push(&mut spans, &said[from..link.from]);
                    spans.push(Span::Open(Mark::Link(link.href.clone())));
                    push(&mut spans, &link.shown);
                    spans.push(Span::Close(Mark::Link(link.href)));
                    from = link.to;
                }
                push(&mut spans, &said[from..]);
            }
            Piece::Done(span) => spans.push(span),
        }
        after_sign = sign;
    }
    spans
}

/// Words after what was said last.
fn push(spans: &mut Vec<Span>, said: &str) {
    match spans.last_mut() {
        _ if said.is_empty() => {}
        Some(Span::Text(before)) => before.push_str(said),
        _ => spans.push(Span::Text(said.to_string())),
    }
}
