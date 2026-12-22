//! The text cut into lexemes, `parse/lexer.js`, for a text that is all there. Offsets are in
//! UTF-16 units, as JavaScript counts them.

/// What the lexer gives the parser: a stretch of the text, or one of its three signs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Lexeme {
    /// From, and how many units.
    Text(usize, usize),
    /// A document starts with the next lexeme.
    Document,
    /// The end of a flow collection that is not closed.
    FlowEnd,
    /// The next lexeme is a scalar.
    Scalar,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum State {
    Stream,
    BlockStart,
    Doc,
    Flow,
}

pub(super) const BOM: u16 = 0xfeff;

/// A character of ASCII as the unit it is.
pub(super) const fn u(c: char) -> u16 {
    c as u16
}

pub(super) struct Lexer<'t> {
    text: &'t [u16],
    pos: usize,
    state: State,
    /// `None` when the header gives no indentation.
    block_scalar_indent: Option<usize>,
    block_scalar_keep: bool,
    flow_key: bool,
    flow_level: usize,
    indent_next: usize,
    indent_value: usize,
    /// The end of the line looked at last, so that a long line is searched once.
    line_end: Option<usize>,
    out: Vec<Lexeme>,
}

/// `isEmpty`: the end, or white space.
fn is_empty(c: Option<u16>) -> bool {
    c.is_none_or(|c| c == u(' ') || c == u('\n') || c == u('\r') || c == u('\t'))
}

fn is_flow_indicator(c: Option<u16>) -> bool {
    c.is_some_and(|c| [',', '[', ']', '{', '}'].map(u).contains(&c))
}

fn is_blank(c: Option<u16>) -> bool {
    c == Some(u(' ')) || c == Some(u('\t'))
}

/// `isNotAnchorChar`.
fn ends_anchor(c: Option<u16>) -> bool {
    is_empty(c) || is_flow_indicator(c)
}

fn is_tag_char(c: u16) -> bool {
    u8::try_from(c).is_ok_and(|c| c.is_ascii_alphanumeric() || b"-#;/?:@&=+$_.!~*'()".contains(&c))
}

pub(super) fn is_hex(c: Option<&u16>) -> bool {
    c.is_some_and(|c| u8::try_from(*c).is_ok_and(|c| c.is_ascii_hexdigit()))
}

/// `text.indexOf(c, from)`.
fn index_of(text: &[u16], c: char, from: usize) -> Option<usize> {
    let from = from.min(text.len());
    text[from..]
        .iter()
        .position(|at| *at == u(c))
        .map(|n| from + n)
}

impl<'t> Lexer<'t> {
    pub(super) fn new(text: &'t [u16]) -> Self {
        Lexer {
            text,
            pos: 0,
            state: State::Stream,
            block_scalar_indent: None,
            block_scalar_keep: false,
            flow_key: false,
            flow_level: 0,
            indent_next: 0,
            indent_value: 0,
            line_end: None,
            out: Vec::new(),
        }
    }

    /// The lexemes of the next step; none at the end of the text.
    pub(super) fn next(&mut self) -> Option<Vec<Lexeme>> {
        if self.pos >= self.text.len() {
            return None;
        }
        self.state = match self.state {
            State::Stream => self.stream(),
            State::BlockStart => self.block_start(),
            State::Doc => self.document(),
            State::Flow => self.flow_collection(),
        };
        Some(std::mem::take(&mut self.out))
    }

    fn at(&self, index: usize) -> Option<u16> {
        self.text.get(index).copied()
    }

    fn char_at(&self, n: usize) -> Option<u16> {
        self.at(self.pos + n)
    }

    fn is(&self, index: usize, c: char) -> bool {
        self.at(index) == Some(u(c))
    }

    fn at_line_end(&self) -> bool {
        let mut i = self.pos;
        while is_blank(self.at(i)) {
            i += 1;
        }
        match self.at(i) {
            None => true,
            Some(c) if c == u('#') || c == u('\n') => true,
            Some(c) if c == u('\r') => self.is(i + 1, '\n'),
            Some(_) => false,
        }
    }

    /// Where the scalar goes on in the line that starts at `offset`; none when it does not.
    fn continue_scalar(&self, offset: usize) -> Option<usize> {
        if self.indent_next > 0 {
            let mut indent = 0;
            while self.is(offset + indent, ' ') {
                indent += 1;
            }
            let end = offset + indent;
            if self.is(end, '\r') && self.is(end + 1, '\n') {
                return Some(end + 1);
            }
            return (self.is(end, '\n') || indent >= self.indent_next).then_some(end);
        }
        (!self.is_marker(offset, '-') && !self.is_marker(offset, '.')).then_some(offset)
    }

    /// Whether `---` or `...` stands there, with nothing or white space after it.
    fn is_marker(&self, offset: usize, c: char) -> bool {
        (0..3).all(|n| self.is(offset + n, c)) && is_empty(self.at(offset + 3))
    }

    /// The end of the line the lexer is at, without its line break.
    fn line(&mut self) -> usize {
        let end = match self.line_end {
            Some(end) if end >= self.pos => end,
            _ => {
                let end = index_of(self.text, '\n', self.pos).unwrap_or(self.text.len());
                self.line_end = Some(end);
                end
            }
        };
        // The last line keeps a `\r` at its end: it ends in no line break.
        if end < self.text.len() && end > 0 && self.is(end - 1, '\r') {
            end - 1
        } else {
            end
        }
    }

    fn stream(&mut self) -> State {
        let end = self.line();
        if self.char_at(0) == Some(BOM) && self.pos < end {
            self.push_count(1);
        }
        let start = self.pos;
        if start < end && self.is(start, '%') {
            let mut directive = end;
            let mut comment = index_of(&self.text[..end], '#', start);
            while let Some(at) = comment {
                if at > start && is_blank(self.at(at - 1)) {
                    directive = at - 1;
                    break;
                }
                comment = index_of(&self.text[..end], '#', at + 1);
            }
            while directive > start && is_blank(self.at(directive - 1)) {
                directive -= 1;
            }
            self.push_count(directive - start);
            self.push_spaces(true);
            self.push_to(end, false);
            // The line break is left for the next round.
            return State::Stream;
        }
        if self.at_line_end() {
            self.push_spaces(true);
            self.push_to(end, false);
            self.push_newline();
            return State::Stream;
        }
        self.out.push(Lexeme::Document);
        self.line_start()
    }

    fn line_start(&mut self) -> State {
        for (c, next) in [('-', State::Doc), ('.', State::Stream)] {
            if self.is_marker(self.pos, c) {
                self.push_count(3);
                self.indent_value = 0;
                self.indent_next = 0;
                return next;
            }
        }
        self.indent_value = self.push_spaces(false);
        if self.indent_next > self.indent_value && !is_empty(self.char_at(1)) {
            self.indent_next = self.indent_value;
        }
        self.block_start()
    }

    fn block_start(&mut self) -> State {
        if ['-', '?', ':'].iter().any(|c| self.is(self.pos, *c)) && is_empty(self.char_at(1)) {
            self.push_count(1);
            let n = 1 + self.push_spaces(true);
            self.indent_next = self.indent_value + 1;
            self.indent_value += n;
            return State::BlockStart;
        }
        State::Doc
    }

    fn document(&mut self) -> State {
        self.push_spaces(true);
        let end = self.line();
        self.push_indicators();
        let c = if self.pos < end {
            self.char_at(0)
        } else {
            None
        };
        match c.and_then(|c| char::from_u32(c.into())) {
            Some('#') => {
                self.push_to(end, false);
                self.push_newline();
                self.line_start()
            }
            None if c.is_none() => {
                self.push_newline();
                self.line_start()
            }
            Some('{' | '[') => {
                self.push_count(1);
                self.flow_key = false;
                self.flow_level = 1;
                State::Flow
            }
            Some('}' | ']') => {
                self.push_count(1);
                State::Doc
            }
            Some('*') => {
                self.push_until(ends_anchor);
                State::Doc
            }
            Some('"' | '\'') => self.quoted_scalar(),
            Some('|' | '>') => {
                self.block_scalar_header();
                self.push_spaces(true);
                self.push_to(end, false);
                self.push_newline();
                self.block_scalar()
            }
            _ => self.plain_scalar(),
        }
    }

    fn flow_collection(&mut self) -> State {
        let mut indent = None;
        loop {
            let newline = self.push_newline();
            let mut spaces = 0;
            if newline > 0 {
                spaces = self.push_spaces(false);
                self.indent_value = spaces;
                indent = Some(spaces);
            }
            spaces += self.push_spaces(true);
            if newline + spaces == 0 {
                break;
            }
        }
        let end = self.line();
        let first = if self.pos < end {
            self.char_at(0)
        } else {
            None
        };
        if let Some(indent) = indent
            && ((indent < self.indent_next && first != Some(u('#')))
                || (indent == 0
                    && (self.is_line_marker(end, '-') || self.is_line_marker(end, '.'))))
        {
            // The end of the collection at the indentation of its start is no error here.
            let at_end = indent + 1 == self.indent_next
                && self.flow_level == 1
                && (first == Some(u(']')) || first == Some(u('}')));
            if !at_end {
                self.flow_level = 0;
                self.out.push(Lexeme::FlowEnd);
                return self.line_start();
            }
        }
        while self.pos < end && self.is(self.pos, ',') {
            self.push_count(1);
            self.push_spaces(true);
            self.flow_key = false;
        }
        self.push_indicators();
        let c = if self.pos < end {
            self.char_at(0)
        } else {
            None
        };
        match c.and_then(|c| char::from_u32(c.into())) {
            None if c.is_none() => State::Flow,
            Some('#') => {
                self.push_to(end, false);
                State::Flow
            }
            Some('{' | '[') => {
                self.push_count(1);
                self.flow_key = false;
                self.flow_level += 1;
                State::Flow
            }
            Some('}' | ']') => {
                self.push_count(1);
                self.flow_key = true;
                self.flow_level = self.flow_level.saturating_sub(1);
                if self.flow_level > 0 {
                    State::Flow
                } else {
                    State::Doc
                }
            }
            Some('*') => {
                self.push_until(ends_anchor);
                State::Flow
            }
            Some('"' | '\'') => {
                self.flow_key = true;
                self.quoted_scalar()
            }
            Some(':')
                if self.flow_key
                    || is_empty(self.char_at(1))
                    || self.char_at(1) == Some(u(',')) =>
            {
                self.flow_key = false;
                self.push_count(1);
                self.push_spaces(true);
                State::Flow
            }
            _ => {
                self.flow_key = false;
                self.plain_scalar()
            }
        }
    }

    /// `line.startsWith('---') && isEmpty(line[3])`, of the line up to `end`.
    fn is_line_marker(&self, end: usize, c: char) -> bool {
        let line = &self.text[self.pos.min(end)..end];
        line.len() >= 3 && line[..3].iter().all(|at| *at == u(c)) && is_empty(line.get(3).copied())
    }

    fn quoted_scalar(&mut self) -> State {
        let single = self.is(self.pos, '\'');
        let quote = if single { '\'' } else { '"' };
        let mut end = index_of(self.text, quote, self.pos + 1);
        if single {
            while let Some(at) = end
                && self.is(at + 1, '\'')
            {
                end = index_of(self.text, '\'', at + 2);
            }
        } else {
            while let Some(at) = end {
                let slashes = self.text[..at]
                    .iter()
                    .rev()
                    .take_while(|c| **c == u('\\'))
                    .count();
                if slashes % 2 == 0 {
                    break;
                }
                end = index_of(self.text, '"', at + 1);
            }
        }
        // Line breaks within the quotes only; none is looked for where they are not closed:
        // `substring(0, -1)` is empty.
        let quoted = &self.text[..end.unwrap_or(0)];
        let mut newline = index_of(quoted, '\n', self.pos);
        while let Some(at) = newline {
            let Some(next) = self.continue_scalar(at + 1) else {
                break;
            };
            newline = index_of(quoted, '\n', next);
        }
        let end = match newline {
            // A line less indented than it has to be.
            Some(at) => at - if self.is(at - 1, '\r') { 2 } else { 1 },
            None => end.unwrap_or(self.text.len()),
        };
        self.push_to((end + 1).max(self.pos), false);
        self.after_scalar()
    }

    fn after_scalar(&self) -> State {
        if self.flow_level > 0 {
            State::Flow
        } else {
            State::Doc
        }
    }

    fn block_scalar_header(&mut self) {
        self.block_scalar_indent = None;
        self.block_scalar_keep = false;
        let mut i = self.pos + 1;
        while let Some(c) = self.at(i) {
            if c == u('+') {
                self.block_scalar_keep = true;
            } else if c > u('0') && c <= u('9') {
                self.block_scalar_indent = Some(usize::from(c - u('0')) - 1);
            } else if c != u('-') {
                break;
            }
            i += 1;
        }
        self.push_until(|c| is_empty(c) || c == Some(u('#')));
    }

    fn block_scalar(&mut self) -> State {
        // One past the last line break: `nl + 1`, which is this place when there is none yet.
        let mut after = self.pos;
        let mut indent = 0;
        let mut i = self.pos;
        while let Some(c) = self.at(i) {
            if c == u(' ') {
                indent += 1;
            } else if c == u('\n') {
                after = i + 1;
                indent = 0;
            } else if !(c == u('\r') && self.is(i + 1, '\n')) {
                break;
            }
            i += 1;
        }
        if indent >= self.indent_next {
            self.indent_next = match self.block_scalar_indent {
                None => indent,
                Some(given) => given + self.indent_next.max(1),
            };
            while let Some(next) = self.continue_scalar(after) {
                match index_of(self.text, '\n', next) {
                    Some(at) => after = at + 1,
                    None => {
                        after = self.text.len() + 1;
                        break;
                    }
                }
            }
        }
        // Tabs that indent a line too little are taken with the scalar, which says so.
        let mut i = after;
        while self.is(i, ' ') {
            i += 1;
        }
        if self.is(i, '\t') {
            while self.at(i).is_some_and(|c| is_empty(Some(c))) {
                i += 1;
            }
            after = i;
        } else if !self.block_scalar_keep {
            // The empty lines at its end are none of its.
            while after >= 2 {
                let at = |i: usize| self.at(i);
                let mut i = after as isize - 2;
                let get = |i: isize| usize::try_from(i).ok().and_then(at);
                if get(i) == Some(u('\r')) {
                    i -= 1;
                }
                let last = i;
                while get(i) == Some(u(' ')) {
                    i -= 1;
                }
                if get(i) == Some(u('\n'))
                    && i >= self.pos as isize
                    && i + 1 + indent as isize > last
                {
                    after = i as usize + 1;
                } else {
                    break;
                }
            }
        }
        self.out.push(Lexeme::Scalar);
        self.push_to(after.min(self.text.len()), true);
        self.line_start()
    }

    fn plain_scalar(&mut self) -> State {
        let in_flow = self.flow_level > 0;
        // One past the last character of the scalar.
        let mut end = self.pos;
        let mut i = self.pos;
        while let Some(c) = self.at(i) {
            if c == u(':') {
                let next = self.at(i + 1);
                if is_empty(next) || (in_flow && is_flow_indicator(next)) {
                    break;
                }
                end = i + 1;
            } else if is_empty(Some(c)) {
                let mut newline = c == u('\n');
                if c == u('\r') {
                    if self.is(i + 1, '\n') {
                        i += 1;
                        newline = true;
                    } else {
                        end = i + 1;
                    }
                }
                let next = self.at(i + 1);
                if next == Some(u('#')) || (in_flow && is_flow_indicator(next)) {
                    break;
                }
                if newline {
                    let Some(next) = self.continue_scalar(i + 1) else {
                        break;
                    };
                    // On, but so that a ` #` is still seen.
                    i = i.max(next.saturating_sub(2));
                }
            } else {
                if in_flow && is_flow_indicator(Some(c)) {
                    break;
                }
                end = i + 1;
            }
            i += 1;
        }
        self.out.push(Lexeme::Scalar);
        self.push_to(end, true);
        self.after_scalar()
    }

    fn push_count(&mut self, n: usize) -> usize {
        if n > 0 {
            let n_there = n.min(self.text.len() - self.pos);
            self.out.push(Lexeme::Text(self.pos, n_there));
            self.pos += n;
        }
        n
    }

    fn push_to(&mut self, end: usize, allow_empty: bool) -> usize {
        let end = end.min(self.text.len());
        if end > self.pos {
            return self.push_count(end - self.pos);
        }
        if allow_empty {
            self.out.push(Lexeme::Text(self.pos, 0));
        }
        0
    }

    fn push_indicators(&mut self) {
        loop {
            match self.char_at(0).and_then(|c| char::from_u32(c.into())) {
                Some('!') => {
                    self.push_tag();
                }
                Some('&') => {
                    self.push_until(ends_anchor);
                }
                Some('-' | '?' | ':') => {
                    let in_flow = self.flow_level > 0;
                    let next = self.char_at(1);
                    if !(is_empty(next) || (in_flow && is_flow_indicator(next))) {
                        return;
                    }
                    if !in_flow {
                        self.indent_next = self.indent_value + 1;
                    } else if self.flow_key {
                        self.flow_key = false;
                    }
                    self.push_count(1);
                }
                _ => return,
            }
            self.push_spaces(true);
        }
    }

    fn push_tag(&mut self) -> usize {
        if self.char_at(1) == Some(u('<')) {
            let mut i = self.pos + 2;
            while !is_empty(self.at(i)) && !self.is(i, '>') {
                i += 1;
            }
            let end = if self.is(i, '>') { i + 1 } else { i };
            return self.push_to(end, false);
        }
        let mut i = self.pos + 1;
        while let Some(c) = self.at(i) {
            if is_tag_char(c) {
                i += 1;
            } else if c == u('%') && is_hex(self.text.get(i + 1)) && is_hex(self.text.get(i + 2)) {
                i += 3;
            } else {
                break;
            }
        }
        self.push_to(i, false)
    }

    fn push_newline(&mut self) -> usize {
        if self.is(self.pos, '\n') {
            self.push_count(1)
        } else if self.is(self.pos, '\r') && self.is(self.pos + 1, '\n') {
            self.push_count(2)
        } else {
            0
        }
    }

    fn push_spaces(&mut self, tabs: bool) -> usize {
        let mut n = 0;
        while self.char_at(n) == Some(u(' ')) || (tabs && self.char_at(n) == Some(u('\t'))) {
            n += 1;
        }
        self.push_count(n)
    }

    fn push_until(&mut self, ends: fn(Option<u16>) -> bool) -> usize {
        let mut i = self.pos;
        while !ends(self.at(i)) {
            i += 1;
        }
        self.push_to(i, false)
    }
}
