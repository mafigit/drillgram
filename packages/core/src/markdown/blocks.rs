//! The blocks of a text, by its lines: CommonMark's way of reading them, a container's lines taken
//! with what is left of them once its own marks are off.

use super::parts::{References, Title, blank, destination, name_of, title, title_goes_on};
use super::{Align, Block, Item, List};

type Written = Block<String>;

/// How deep blocks may lie in each other: what lies deeper is left out.
const DEEPEST: usize = 100;
/// The column of a line that belongs to a paragraph begun outside of what it stands in.
const LAZY: i32 = -1;

/// A line of the text as the block being read has it.
#[derive(Clone, Copy)]
struct Line {
    /// Where it begins, past the marks of the containers it is in, and past its blanks.
    from: usize,
    first: usize,
    /// Where it ends, before its line break.
    to: usize,
    /// How far in its first character stands, a tab going to the next fourth column.
    column: i32,
    /// How far in the line itself begins, from which its tabs count.
    origin: i32,
}

/// What reads on a line that may end it.
#[derive(Clone, Copy, PartialEq)]
enum In {
    Text,
    /// The definition of a link over lines.
    Definition,
    Quote,
    List,
    /// The rows of a table end where a quote's lines do.
    Table,
}

struct Reader<'t> {
    text: &'t str,
    bytes: &'t [u8],
    lines: Vec<Line>,
    /// How far in what is read must stand.
    indent: i32,
    /// How far in the list around it stands, where there is one.
    list: Option<i32>,
    /// Where the lines of the container end.
    end: usize,
    depth: usize,
    links: References,
}

/// The blocks of a text and the links defined in it.
pub(super) fn read(text: &str) -> (Vec<Written>, References) {
    let bytes = text.as_bytes();
    let mut lines = Vec::new();
    let mut from = 0;
    for line in text.split('\n') {
        let to = from + line.len();
        let (first, column) = past_blanks(bytes, from, to, 0);
        // What follows the last line break is no line of its own where it is blank.
        if to == text.len() && first == to {
            break;
        }
        lines.push(Line {
            from,
            first,
            to,
            column,
            origin: 0,
        });
        from = to + 1;
    }
    let mut reader = Reader {
        text,
        bytes,
        end: lines.len(),
        lines,
        indent: 0,
        list: None,
        depth: 0,
        links: References::new(),
    };
    let (blocks, _, _) = reader.blocks(0, reader.end);
    (blocks, reader.links)
}

/// Past the blanks at `at`, and how many columns they are when `column` is where they begin.
fn past_blanks(bytes: &[u8], mut at: usize, to: usize, column: i32) -> (usize, i32) {
    let mut width = 0;
    while at < to {
        match bytes[at] {
            b'\t' => width += 4 - (width + column) % 4,
            b' ' => width += 1,
            _ => break,
        }
        at += 1;
    }
    (at, width)
}

impl Reader<'_> {
    fn empty(&self, line: usize) -> bool {
        self.lines
            .get(line)
            .is_none_or(|line| line.first >= line.to)
    }

    /// The text of a line past its blanks.
    fn line(&self, line: usize) -> &str {
        let line = self.lines[line];
        &self.text[line.first.min(line.to)..line.to]
    }

    /// How much further in than it must a line stands.
    fn over(&self, line: usize) -> i32 {
        self.lines[line].column - self.indent
    }

    /// The blocks between two lines: them, the line they end before, and whether no empty line
    /// parts them.
    fn blocks(&mut self, from: usize, to: usize) -> (Vec<Written>, usize, bool) {
        let mut blocks = Vec::new();
        let mut at = from;
        let mut parted = false;
        let mut tight = true;
        while at < to {
            while at < to && self.empty(at) {
                at += 1;
            }
            if at >= to || self.lines[at].column < self.indent {
                break;
            }
            if self.depth >= DEEPEST {
                at = to;
                break;
            }
            at = self.block(at, to, &mut blocks);
            // An empty line before the last block parts them; one after it does not yet.
            tight = !parted;
            if self.empty(at - 1) {
                parted = true;
            }
            if at < to && self.empty(at) {
                parted = true;
                at += 1;
            }
        }
        (blocks, at, tight)
    }

    /// Reads the block a line begins; the line after it.
    fn block(&mut self, at: usize, to: usize, blocks: &mut Vec<Written>) -> usize {
        if let Some((table, next)) = self.table(at, to) {
            blocks.push(table);
            return next;
        }
        if self.over(at) >= 4 {
            let (code, next) = self.indented(at, to);
            blocks.push(code);
            return next;
        }
        if let Some(fence) = self.fence(at) {
            let (code, next) = self.fenced(at, to, fence);
            blocks.push(code);
            return next;
        }
        if self.quotes(at) {
            let (quote, next) = self.quote(at, to);
            blocks.push(quote);
            return next;
        }
        if self.rules(at) {
            blocks.push(Block::Rule);
            return at + 1;
        }
        if self.marker(at).is_some() {
            let (list, next) = self.list(at, to);
            blocks.push(list);
            return next;
        }
        if let Some(next) = self.definition(at) {
            return next;
        }
        if let Some((level, text)) = self.heading(at) {
            blocks.push(Block::Heading(level, text.to_string()));
            return at + 1;
        }
        let (text, next) = self.paragraph(at, to);
        blocks.push(Block::Paragraph(text));
        next
    }

    /// Whether something else begins at a line, so that what is read ends before it.
    fn ends(&self, line: usize, what: In) -> bool {
        if self.over(line) >= 4 {
            return false;
        }
        if matches!(what, In::Text | In::Definition) && self.columns(line, self.end).is_some() {
            return true;
        }
        let heading = || what != In::List && self.heading(line).is_some();
        let list = || {
            if what == In::List {
                return false;
            }
            match self.marker(line) {
                Some(marker) if what == In::Text && self.over(line) >= 0 => {
                    // Text goes on where a list would begin with nothing or at another number.
                    let said = past_blanks(self.bytes, marker.to, self.lines[line].to, 0).0;
                    marker.number.is_none_or(|number| number == 1) && said < self.lines[line].to
                }
                Some(_) => true,
                None => false,
            }
        };
        self.fence(line).is_some() || self.quotes(line) || self.rules(line) || list() || heading()
    }

    fn paragraph(&self, at: usize, to: usize) -> (String, usize) {
        let mut next = at + 1;
        while next < to && !self.empty(next) {
            // A line far in is no code here, and one out of a container is its paragraph's still.
            let goes_on = self.over(next) > 3 || self.lines[next].column < 0;
            if !goes_on && self.ends(next, In::Text) {
                break;
            }
            next += 1;
        }
        let text = self.lines_of(at, next, self.indent);
        (text.trim_matches([' ', '\t', '\n']).to_string(), next)
    }

    /// The lines from one to another, less so many columns of blanks each.
    fn lines_of(&self, from: usize, to: usize, indent: i32) -> String {
        let mut text = String::new();
        for (i, line) in self.lines[from..to].iter().enumerate() {
            if i > 0 {
                text.push('\n');
            }
            let mut at = line.from;
            let mut width = 0;
            while at < line.to && width < indent {
                match self.bytes[at] {
                    b'\t' => width += 4 - (width + line.origin) % 4,
                    b' ' => width += 1,
                    // The mark of a list counts as so many blanks.
                    _ if at < line.first => width += 1,
                    _ => break,
                }
                at += 1;
            }
            // A tab that goes further than it had to.
            text.extend((indent..width).map(|_| ' '));
            text.push_str(self.text.get(at..line.to).unwrap_or(""));
        }
        text
    }

    fn indented(&self, at: usize, to: usize) -> (Written, usize) {
        let mut next = at + 1;
        let mut last = next;
        while next < to {
            if !self.empty(next) {
                if self.over(next) < 4 {
                    break;
                }
                last = next + 1;
            }
            next += 1;
        }
        (
            Block::Code(self.lines_of(at, last, self.indent + 4) + "\n"),
            last,
        )
    }

    /// The mark of a fence a line opens and how long it is.
    fn fence(&self, line: usize) -> Option<(u8, usize)> {
        let said = self.line(line);
        let mark = *said
            .as_bytes()
            .first()
            .filter(|b| matches!(b, b'`' | b'~'))?;
        let length = said.bytes().take_while(|&byte| byte == mark).count();
        let opens =
            self.over(line) < 4 && length >= 3 && !(mark == b'`' && said[length..].contains('`'));
        opens.then_some((mark, length))
    }

    fn fenced(&self, at: usize, to: usize, (mark, length): (u8, usize)) -> (Written, usize) {
        let mut next = at + 1;
        let mut closed = false;
        while next < to {
            if !self.empty(next) && self.over(next) < 0 {
                break;
            }
            let said = self.line(next);
            let run = said.bytes().take_while(|&byte| byte == mark).count();
            if self.over(next) < 4 && run >= length && said[run..].bytes().all(blank) {
                closed = true;
                break;
            }
            next += 1;
        }
        let mut code = self.lines_of(at + 1, next, self.lines[at].column);
        if next > at + 1 {
            // The last line has a line break of its own but for the text's end.
            if self.lines[next - 1].to < self.text.len() {
                code.push('\n');
            }
        }
        (Block::Code(code), next + usize::from(closed))
    }

    /// Whether a line is one of three marks or more: a rule.
    fn rules(&self, line: usize) -> bool {
        let said = self.line(line).as_bytes();
        let Some(&mark) = said.first().filter(|b| matches!(b, b'*' | b'-' | b'_')) else {
            return false;
        };
        let marks = said.iter().filter(|&&byte| byte == mark).count();
        self.over(line) < 4 && marks >= 3 && said.iter().all(|&byte| byte == mark || blank(byte))
    }

    fn heading(&self, line: usize) -> Option<(u8, &str)> {
        let said = self.line(line);
        let level = said.bytes().take_while(|&byte| byte == b'#').count();
        let rest = &said[level..];
        if self.over(line) >= 4
            || !(1..=6).contains(&level)
            || !rest.bytes().next().is_none_or(blank)
        {
            return None;
        }
        // The marks a heading may end in are none of its words.
        let rest = rest.trim_end_matches([' ', '\t']);
        let bare = rest.trim_end_matches('#');
        let said = if bare.len() < rest.len() && bare.ends_with([' ', '\t']) {
            bare
        } else {
            rest
        };
        Some((level as u8, said.trim_matches([' ', '\t'])))
    }

    fn quotes(&self, line: usize) -> bool {
        self.over(line) < 4 && self.line(line).starts_with('>')
    }

    fn quote(&mut self, at: usize, to: usize) -> (Written, usize) {
        let end = self.end;
        let mut kept: Vec<Line> = Vec::new();
        let mut next = at;
        let mut bare = false;
        while next < to && !self.empty(next) {
            let line = self.lines[next];
            let outside = line.column < self.indent;
            if self.line(next).starts_with('>') && !outside {
                kept.push(line);
                // The quote begins one past its mark, and one more where a blank stands there: a
                // space, or a column of a tab.
                let mut from = line.first + 1;
                let mut column = line.column + 1;
                let mut spaced = false;
                let mut split = 0;
                match self.bytes.get(from).filter(|_| from < line.to) {
                    Some(b' ') => {
                        from += 1;
                        column += 1;
                        spaced = true;
                    }
                    Some(b'\t') => {
                        spaced = true;
                        if (line.origin + column) % 4 == 3 {
                            from += 1;
                            column += 1;
                        } else {
                            split = 1;
                        }
                    }
                    _ => {}
                }
                let (first, width) =
                    past_blanks(self.bytes, from, line.to, column + line.origin + split);
                self.lines[next] = Line {
                    from,
                    first,
                    to: line.to,
                    column: width,
                    origin: line.column + 1 + i32::from(spaced),
                };
                bare = first >= line.to;
                next += 1;
                continue;
            }
            if bare {
                break;
            }
            if self.ends(next, In::Quote) {
                // What ends it bounds its paragraphs too: within a list the line stands less far in.
                self.end = next;
                if self.indent != 0 {
                    kept.push(line);
                    self.lines[next].column -= self.indent;
                }
                break;
            }
            kept.push(line);
            self.lines[next].column = LAZY;
            next += 1;
        }
        let indent = std::mem::replace(&mut self.indent, 0);
        self.depth += 1;
        let (blocks, after, _) = self.blocks(at, next);
        self.depth -= 1;
        self.indent = indent;
        self.end = end;
        self.lines[at..at + kept.len()].copy_from_slice(&kept);
        (Block::Quote(blocks), after)
    }
}

/// The mark of a list's item: past it, itself, and the number of a numbered one.
struct Marker {
    to: usize,
    mark: u8,
    number: Option<u32>,
}

impl Reader<'_> {
    /// The mark of an item a line begins with; none for one that belongs to the list around it.
    fn marker(&self, line: usize) -> Option<Marker> {
        let outside = self
            .list
            .is_some_and(|list| self.lines[line].column - list >= 4)
            && self.over(line) < 0;
        if self.over(line) >= 4 || outside {
            return None;
        }
        self.mark(line)
    }

    fn mark(&self, line: usize) -> Option<Marker> {
        let said = self.line(line).as_bytes();
        let digits = said.iter().take_while(|byte| byte.is_ascii_digit()).count();
        let mark = *said.get(digits)?;
        let number = match digits {
            0 if matches!(mark, b'*' | b'-' | b'+') => None,
            1..=9 if matches!(mark, b'.' | b')') => self.line(line)[..digits].parse().ok(),
            _ => return None,
        };
        let after = said.get(digits + 1).copied();
        after.is_none_or(blank).then_some(Marker {
            to: self.lines[line].first + digits + 1,
            mark,
            number,
        })
    }

    fn list(&mut self, at: usize, to: usize) -> (Written, usize) {
        let mut marker = self.mark(at).expect("a list begins with a mark");
        let (mark, from) = (marker.mark, marker.number);
        let mut items = Vec::new();
        let mut tight = true;
        let mut ended_empty = false;
        let mut next = at;
        while next < to {
            let line = self.lines[next];
            let begins = line.column + (marker.to - line.first) as i32;
            let (first, width) = past_blanks(self.bytes, marker.to, line.to, begins + line.origin);
            let bare = first >= line.to;
            // Text more than four columns past the mark is code, one past it.
            let past = if bare || width > 4 { 1 } else { width };
            let list = self.list.replace(self.indent);
            let indent = std::mem::replace(&mut self.indent, begins + past);
            self.lines[next].first = first;
            self.lines[next].column = begins + width;
            self.depth += 2;
            let (blocks, after, together) = if bare && self.empty(next + 1) {
                (Vec::new(), (next + 2).min(to), true)
            } else {
                self.blocks(next, to)
            };
            self.depth -= 2;
            self.list = list;
            self.indent = indent;
            self.lines[next] = line;
            if !together || ended_empty {
                tight = false;
            }
            ended_empty = after - next > 1 && self.empty(after - 1);
            items.push(Item { task: None, blocks });
            next = after;
            if next >= to
                || self.lines[next].column < self.indent
                || self.over(next) >= 4
                || self.ends(next, In::List)
            {
                break;
            }
            match self.mark(next) {
                Some(another)
                    if another.mark == mark && another.number.is_some() == from.is_some() =>
                {
                    marker = another;
                }
                _ => break,
            }
        }
        // Without paragraphs there is nothing to have room between.
        let said = |item: &Item<String>| {
            let mut blocks = item.blocks.iter();
            blocks.any(|block| matches!(block, Block::Paragraph(_)))
        };
        let tight = tight || !items.iter().any(said);
        (Block::List(List { from, tight, items }), next)
    }

    /// A line that goes on a definition begun before it.
    fn goes_on(&self, line: usize) -> Option<&str> {
        if line >= self.end || self.empty(line) {
            return None;
        }
        let far = self.over(line) > 3 || self.lines[line].column < 0;
        (far || !self.ends(line, In::Definition)).then(|| self.line(line))
    }

    /// Reads the definition of a link (`[name]: address "title"`); the line after it.
    fn definition(&mut self, at: usize) -> Option<usize> {
        if self.over(at) >= 4 || !self.line(at).starts_with('[') {
            return None;
        }
        let mut said = self.line(at).to_string();
        let mut next = at + 1;
        let more = |said: &mut String, next: &mut usize| {
            let line = self.goes_on(*next)?;
            said.push('\n');
            said.push_str(line);
            *next += 1;
            Some(())
        };
        // Its name, over lines.
        let mut i = 1;
        let named = loop {
            match said.as_bytes().get(i) {
                None => {
                    more(&mut said, &mut next)?;
                    continue;
                }
                Some(b'[') => return None,
                Some(b']') => break i,
                Some(b'\\') => i += 1,
                _ => {}
            }
            i += 1;
        };
        if said.as_bytes().get(named + 1) != Some(&b':') {
            return None;
        }
        let past = |said: &mut String, next: &mut usize, mut i: usize| {
            loop {
                match said.as_bytes().get(i).copied() {
                    None if more(said, next).is_none() => return i,
                    None => {}
                    Some(b' ' | b'\t' | b'\n') => i += 1,
                    _ => return i,
                }
            }
        };
        i = past(&mut said, &mut next, named + 2);
        let (addressed, address) = destination(&said, i, said.len())?;
        let href = super::links::written(&address)?;
        let line = next;
        // A title, on the same line or the next; without one the definition ends with the address.
        i = past(&mut said, &mut next, addressed);
        let mut ended = title(&said, i, said.len());
        while let Title::Open(mark) = ended {
            let from = said.len();
            if more(&mut said, &mut next).is_none() {
                break;
            }
            ended = title_goes_on(&said, from, said.len(), mark);
        }
        let rest_blank = |said: &str, from: usize| {
            let line = said[from..].split('\n').next().unwrap_or("");
            line.bytes().all(blank)
        };
        match ended {
            Title::To(to) if i > addressed && rest_blank(&said, to) => {}
            // After an empty title nothing may stand.
            Title::To(to) if i > addressed && to == i + 2 => return None,
            _ => {
                if !rest_blank(&said, addressed) {
                    return None;
                }
                next = line;
            }
        }
        let name = name_of(&said[1..named]);
        if name.is_empty() {
            return None;
        }
        self.links.entry(name).or_insert(href);
        Some(next)
    }

    /// The columns of the table a line is the head of, by the line of dashes under it.
    fn columns(&self, at: usize, to: usize) -> Option<(Vec<Align>, Vec<String>)> {
        if at + 2 > to || self.over(at + 1) < 0 || self.over(at + 1) >= 4 {
            return None;
        }
        let under = self.line(at + 1);
        let bytes = under.as_bytes();
        let drawn = |byte: &u8| matches!(byte, b'|' | b'-' | b':');
        // A dash and a blank begin a list.
        if !bytes.first().is_some_and(drawn)
            || !bytes.get(1).is_some_and(|b| drawn(b) || blank(*b))
            || (bytes[0] == b'-' && blank(bytes[1]))
            || !bytes.iter().all(|b| drawn(b) || blank(*b))
        {
            return None;
        }
        let parts: Vec<&str> = under.split('|').collect();
        let mut aligns = Vec::new();
        for (i, part) in parts.iter().enumerate() {
            let part = crate::js::trim(part);
            if part.is_empty() {
                if i == 0 || i + 1 == parts.len() {
                    continue;
                }
                return None;
            }
            let dashes = part.strip_prefix(':').unwrap_or(part);
            let dashes = dashes.strip_suffix(':').unwrap_or(dashes);
            if dashes.is_empty() || !dashes.bytes().all(|byte| byte == b'-') {
                return None;
            }
            aligns.push(match (part.starts_with(':'), part.ends_with(':')) {
                (true, true) => Align::Middle,
                (true, false) => Align::Left,
                (false, true) => Align::Right,
                (false, false) => Align::None,
            });
        }
        let head = crate::js::trim(self.line(at));
        if !head.contains('|') || self.over(at) >= 4 {
            return None;
        }
        let head = cells(head);
        (!head.is_empty() && head.len() == aligns.len()).then_some((aligns, head))
    }

    fn table(&mut self, at: usize, to: usize) -> Option<(Written, usize)> {
        let (aligns, head) = self.columns(at, to)?;
        let mut rows = vec![head];
        let mut next = at + 2;
        // Cells a row leaves out are made up for, but not without end.
        let mut made_up = 0usize;
        while next < to {
            if self.over(next) < 0 || self.ends(next, In::Table) {
                break;
            }
            let line = crate::js::trim(self.line(next));
            if line.is_empty() || self.over(next) >= 4 {
                break;
            }
            let mut row = cells(line);
            made_up += aligns.len().saturating_sub(row.len());
            if made_up > 0x10000 {
                break;
            }
            row.resize(aligns.len(), String::new());
            rows.push(row);
            next += 1;
        }
        Some((Block::Table(rows, aligns), next))
    }
}

/// The cells of a table's row: parted by `|`, which `\|` says in one.
fn cells(line: &str) -> Vec<String> {
    let mut cells = vec![String::new()];
    let mut escaped = false;
    for c in line.chars() {
        let cell = cells.last_mut().expect("a cell");
        if c == '|' && escaped {
            cell.pop();
            cell.push('|');
        } else if c == '|' {
            cells.push(String::new());
        } else {
            cell.push(c);
        }
        escaped = c == '\\';
    }
    if cells.first().is_some_and(String::is_empty) {
        cells.remove(0);
    }
    if cells.last().is_some_and(String::is_empty) {
        cells.pop();
    }
    cells
        .into_iter()
        .map(|cell| crate::js::trim(&cell).to_string())
        .collect()
}
