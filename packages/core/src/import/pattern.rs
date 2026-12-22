//! JavaScript's regular expressions, as far as the reference's readers of imports use them: some
//! hundred patterns over five kinds of Mermaid diagram, several hundred more in the readers of D2,
//! PlantUML, draw.io and XMI. A pattern is written here letter for letter as the reference has it
//! (`pattern!(r"^title\s*:\s*(.*)$")`), so that the two can be held side by side, and matched the
//! way ECMAScript says: by backtracking, the first alternative first, groups forgotten at each new
//! round, a round that takes nothing given up.
//!
//! No crate: `regex` has no look-around and no backreferences, and takes other alternatives where a
//! pattern is ambiguous only by accident of its flags; the ones that do backtrack bring Unicode's
//! tables with them. What is here is small: it knows only what the patterns say.
//!
//! What it takes: literals and escapes, `.`, `\s \S \w \W \d \D`, `\p{L}` alone or with
//! `\p{N}` after it, classes, groups with and without a number (or a name, which is not kept),
//! `* + ? {n,m}` greedy and lazy, `|`, `^ $` (of the whole text: no pattern has the flag `m`),
//! `\b \B`, look-ahead, look-behind at one character, `\1`; the flags `i` (ASCII letters: every pattern with it has no
//! others), `s` and `u`. `g` is the caller's (`replace_all`, `find_all`). Characters are taken
//! whole, where JavaScript without `u` takes the two halves of an astral one apart: no pattern
//! counts single characters, so both match alike.
//!
//! A pattern that backtracks without end stops: the steps of one reading are counted, and past the
//! budget the reading gives up (`give_up`), as it does with any pattern this file cannot read.

use std::cell::{Cell, RefCell};

use crate::js::{is_letter_or_number, is_space};

thread_local! {
    static GIVEN_UP: RefCell<Option<String>> = const { RefCell::new(None) };
    static STEPS: Cell<u64> = const { Cell::new(0) };
}

/// The steps all patterns of one reading may take together: some seconds; fewer in the tests here.
const BUDGET: u64 = if cfg!(test) { 4_000_000 } else { 400_000_000 };
/// The places to come back to that one match may keep: some 32 MB.
const MOST_KEPT: usize = 1 << 20;

/// A new reading: nothing given up, no step taken.
pub(crate) fn begin() {
    GIVEN_UP.with(|cell| *cell.borrow_mut() = None);
    STEPS.with(|steps| steps.set(0));
}

/// Says that this reading meets what the core cannot answer as the reference does: whatever it goes
/// on to read, its answer is `{ "unported": why }`. The first reason stands.
pub(crate) fn give_up(why: &str) {
    GIVEN_UP.with(|cell| {
        cell.borrow_mut().get_or_insert_with(|| why.to_owned());
    });
}

/// Why this reading was given up, if it was.
pub(crate) fn given_up() -> Option<String> {
    GIVEN_UP.with(|cell| cell.borrow().clone())
}

#[derive(Clone, Debug)]
enum Item {
    Range(char, char),
    Digit(bool),
    Word(bool),
    Space(bool),
    Letter,
    LetterOrNumber,
}

pub(crate) fn is_word(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

impl Item {
    fn has(&self, c: char) -> bool {
        match self {
            Item::Range(from, to) => (*from..=*to).contains(&c),
            Item::Digit(yes) => c.is_ascii_digit() == *yes,
            Item::Word(yes) => is_word(c) == *yes,
            Item::Space(yes) => is_space(c) == *yes,
            // `\p{L}`: what is a letter or a number and no number.
            Item::Letter => is_letter_or_number(c) && !c.is_numeric(),
            Item::LetterOrNumber => is_letter_or_number(c),
        }
    }
}

/// The characters one place of a pattern takes.
#[derive(Clone, Debug)]
struct Set {
    items: Vec<Item>,
    negated: bool,
    /// Its answers for ASCII, worked out once.
    ascii: u128,
}

impl Set {
    fn new(items: Vec<Item>, negated: bool, fold: bool) -> Self {
        let mut set = Set {
            items,
            negated,
            ascii: 0,
        };
        for code in 0..128_u8 {
            let c = char::from(code);
            let other = if c.is_ascii_uppercase() {
                c.to_ascii_lowercase()
            } else {
                c.to_ascii_uppercase()
            };
            let found = set
                .items
                .iter()
                .any(|item| item.has(c) || (fold && item.has(other)));
            if found != negated {
                set.ascii |= 1 << code;
            }
        }
        set
    }

    fn has(&self, c: char) -> bool {
        let code = u32::from(c);
        if code < 128 {
            self.ascii >> code & 1 == 1
        } else {
            self.items.iter().any(|item| item.has(c)) != self.negated
        }
    }
}

#[derive(Clone, Debug)]
enum Node {
    One(Set),
    Sequence(Vec<Node>),
    Either(Vec<Node>),
    Group(Box<Node>, usize),
    Repeat {
        node: Box<Node>,
        least: u32,
        most: u32,
        greedy: bool,
    },
    Start,
    End,
    WordEdge(bool),
    Ahead(Box<Node>, bool),
    Behind(Set, bool),
    Again(usize),
}

#[derive(Clone, Debug)]
enum Op {
    One(usize),
    /// A run of characters of one set, taken as one step.
    Run {
        set: usize,
        least: u32,
        most: u32,
        greedy: bool,
    },
    Save(usize),
    /// Goes on at the first, and at the second when that fails.
    Split(usize, usize),
    Jump(usize),
    Start,
    End,
    WordEdge(bool),
    /// What follows up to the op it names is looked for ahead, and nothing taken.
    Ahead(bool, usize),
    Behind(usize, bool),
    Again(usize),
    /// Forgets the groups from the first to before the second.
    Forget(usize, usize),
    /// Notes where a round starts, and gives up a round that took nothing.
    Round(usize),
    Moved(usize),
    Done,
}

/// A pattern of the reference, ready to match.
pub(crate) struct Pattern {
    ops: Vec<Op>,
    sets: Vec<Set>,
    groups: usize,
    slots: usize,
    /// It starts at the start of the text only.
    anchored: bool,
    /// The characters a match starts with, where every match starts with one.
    first: Option<Vec<Set>>,
}

/// Where a pattern matched, and what its groups hold.
pub(crate) struct Found<'t> {
    text: &'t str,
    slots: Vec<usize>,
}

const NOWHERE: usize = usize::MAX;

impl<'t> Found<'t> {
    pub(crate) fn start(&self) -> usize {
        self.slots[0]
    }

    pub(crate) fn end(&self) -> usize {
        self.slots[1]
    }

    /// `match[0]`.
    pub(crate) fn whole(&self) -> &'t str {
        &self.text[self.slots[0]..self.slots[1]]
    }

    /// `match[group]`: none for a group that took no part.
    pub(crate) fn get(&self, group: usize) -> Option<&'t str> {
        let (from, to) = (self.slots[2 * group], self.slots[2 * group + 1]);
        (from != NOWHERE && to != NOWHERE).then(|| &self.text[from..to])
    }

    /// `match[group] ?? ''`.
    pub(crate) fn or(&self, group: usize) -> &'t str {
        self.get(group).unwrap_or("")
    }
}

/// Reads a pattern; `None` for what is not taken here.
struct Reader<'p> {
    rest: std::iter::Peekable<std::str::Chars<'p>>,
    groups: usize,
    fold: bool,
    dot_all: bool,
    unicode: bool,
}

impl Reader<'_> {
    fn eat(&mut self, c: char) -> bool {
        self.rest.next_if_eq(&c).is_some()
    }

    fn either(&mut self) -> Option<Node> {
        let mut ways = vec![self.sequence()?];
        while self.eat('|') {
            ways.push(self.sequence()?);
        }
        Some(if ways.len() == 1 {
            ways.remove(0)
        } else {
            Node::Either(ways)
        })
    }

    fn sequence(&mut self) -> Option<Node> {
        let mut nodes = Vec::new();
        while let Some(&c) = self.rest.peek() {
            if c == '|' || c == ')' {
                break;
            }
            let node = self.term()?;
            nodes.push(self.repeated(node)?);
        }
        Some(Node::Sequence(nodes))
    }

    fn number(&mut self) -> Option<u32> {
        let mut said = String::new();
        while let Some(c) = self.rest.next_if(char::is_ascii_digit) {
            said.push(c);
        }
        said.parse().ok()
    }

    fn repeated(&mut self, node: Node) -> Option<Node> {
        let (least, most) = match self.rest.peek() {
            Some('*') => (0, u32::MAX),
            Some('+') => (1, u32::MAX),
            Some('?') => (0, 1),
            Some('{') => {
                self.rest.next();
                let least = self.number()?;
                let most = if self.eat(',') {
                    self.number().unwrap_or(u32::MAX)
                } else {
                    least
                };
                if self.rest.peek() != Some(&'}') {
                    return None;
                }
                (least, most)
            }
            _ => return Some(node),
        };
        self.rest.next();
        let greedy = !self.eat('?');
        Some(Node::Repeat {
            node: Box::new(node),
            least,
            most,
            greedy,
        })
    }

    fn one(&self, items: Vec<Item>, negated: bool) -> Node {
        Node::One(Set::new(items, negated, self.fold))
    }

    fn term(&mut self) -> Option<Node> {
        Some(match self.rest.next()? {
            '^' => Node::Start,
            '$' => Node::End,
            '.' if self.dot_all => self.one(Vec::new(), true),
            '.' => {
                let ends = ['\n', '\r', '\u{2028}', '\u{2029}'];
                self.one(ends.map(|c| Item::Range(c, c)).to_vec(), true)
            }
            '(' => return self.group(),
            '[' => {
                let set = self.class()?;
                Node::One(set)
            }
            '\\' => match self.rest.peek()? {
                'b' | 'B' => Node::WordEdge(self.rest.next()? == 'b'),
                '1'..='9' => Node::Again(self.number()? as usize),
                _ => {
                    let item = self.escaped()?;
                    self.one(vec![item], false)
                }
            },
            '*' | '+' | '?' | '{' => return None,
            c => self.one(vec![Item::Range(c, c)], false),
        })
    }

    fn group(&mut self) -> Option<Node> {
        let node = if self.eat('?') {
            match self.rest.next()? {
                ':' => self.either()?,
                sign @ ('=' | '!') => Node::Ahead(Box::new(self.either()?), sign == '='),
                '<' => {
                    let wanted = match self.rest.next()? {
                        '=' => true,
                        '!' => false,
                        // `(?<name>…)`: a group with a number, which is what it is asked by here.
                        _ => {
                            self.rest.by_ref().find(|c| *c == '>')?;
                            return self.numbered();
                        }
                    };
                    let Node::Sequence(mut nodes) = self.either()? else {
                        return None;
                    };
                    match (nodes.pop(), nodes.is_empty()) {
                        (Some(Node::One(set)), true) => Node::Behind(set, wanted),
                        _ => return None,
                    }
                }
                _ => return None,
            }
        } else {
            return self.numbered();
        };
        self.eat(')').then_some(node)
    }

    /// A group the match remembers, up to its bracket.
    fn numbered(&mut self) -> Option<Node> {
        self.groups += 1;
        let number = self.groups;
        let node = Node::Group(Box::new(self.either()?), number);
        self.eat(')').then_some(node)
    }

    /// What follows a `\`: a class of characters, or one.
    fn escaped(&mut self) -> Option<Item> {
        Some(match self.rest.next()? {
            'd' => Item::Digit(true),
            'D' => Item::Digit(false),
            'w' => Item::Word(true),
            'W' => Item::Word(false),
            's' => Item::Space(true),
            'S' => Item::Space(false),
            'p' if self.unicode => {
                // The reference asks for letters, or for letters and numbers in this order.
                let mut says = |what: &str| what.chars().all(|c| self.eat(c));
                if !says("{L}") {
                    return None;
                }
                let mut after = self.rest.clone();
                if after.next() != Some('\\') || after.next() != Some('p') {
                    return Some(Item::Letter);
                }
                if !"\\p{N}".chars().all(|c| self.eat(c)) {
                    return None;
                }
                Item::LetterOrNumber
            }
            c => {
                let c = match c {
                    'n' => '\n',
                    'r' => '\r',
                    't' => '\t',
                    c if c.is_ascii_alphanumeric() => return None,
                    c => c,
                };
                Item::Range(c, c)
            }
        })
    }

    fn class(&mut self) -> Option<Set> {
        let negated = self.eat('^');
        let mut items = Vec::new();
        loop {
            let item = match self.rest.next()? {
                ']' => return Some(Set::new(items, negated, self.fold)),
                '\\' => self.escaped()?,
                c => Item::Range(c, c),
            };
            // A dash between two characters is a range; before the `]` it is a dash.
            if let Item::Range(from, _) = item
                && self.rest.peek() == Some(&'-')
            {
                let mut after = self.rest.clone();
                after.next();
                if after.peek() != Some(&']') {
                    self.rest = after;
                    let to = match self.rest.next()? {
                        '\\' => match self.escaped()? {
                            Item::Range(to, _) => to,
                            _ => return None,
                        },
                        to => to,
                    };
                    if to < from {
                        return None;
                    }
                    items.push(Item::Range(from, to));
                    continue;
                }
            }
            items.push(item);
        }
    }
}

/// Writes the ops of a pattern.
struct Writer {
    ops: Vec<Op>,
    sets: Vec<Set>,
    slots: usize,
}

/// The numbers of the groups in a node, from the first to after the last.
fn groups_in(node: &Node) -> Option<(usize, usize)> {
    let all = |nodes: &[Node]| {
        nodes
            .iter()
            .filter_map(groups_in)
            .reduce(|a, b| (a.0.min(b.0), a.1.max(b.1)))
    };
    match node {
        Node::Sequence(nodes) | Node::Either(nodes) => all(nodes),
        Node::Group(node, number) => {
            Some((*number, groups_in(node).map_or(number + 1, |inner| inner.1)))
        }
        Node::Repeat { node, .. } | Node::Ahead(node, _) => groups_in(node),
        _ => None,
    }
}

impl Writer {
    fn set(&mut self, set: &Set) -> usize {
        self.sets.push(set.clone());
        self.sets.len() - 1
    }

    fn write(&mut self, node: &Node) {
        match node {
            Node::One(set) => {
                let set = self.set(set);
                self.ops.push(Op::One(set));
            }
            Node::Sequence(nodes) => nodes.iter().for_each(|node| self.write(node)),
            Node::Either(ways) => {
                let mut ends = Vec::new();
                for (at, way) in ways.iter().enumerate() {
                    if at + 1 == ways.len() {
                        self.write(way);
                        break;
                    }
                    let split = self.ops.len();
                    self.ops.push(Op::Done);
                    self.write(way);
                    ends.push(self.ops.len());
                    self.ops.push(Op::Done);
                    self.ops[split] = Op::Split(split + 1, self.ops.len());
                }
                for end in ends {
                    self.ops[end] = Op::Jump(self.ops.len());
                }
            }
            Node::Group(node, number) => {
                self.ops.push(Op::Save(2 * number));
                self.write(node);
                self.ops.push(Op::Save(2 * number + 1));
            }
            Node::Repeat {
                node,
                least,
                most,
                greedy,
            } => self.repeat(node, *least, *most, *greedy),
            Node::Start => self.ops.push(Op::Start),
            Node::End => self.ops.push(Op::End),
            Node::WordEdge(yes) => self.ops.push(Op::WordEdge(*yes)),
            Node::Ahead(node, wanted) => {
                let at = self.ops.len();
                self.ops.push(Op::Done);
                self.write(node);
                self.ops.push(Op::Done);
                self.ops[at] = Op::Ahead(*wanted, self.ops.len());
            }
            Node::Behind(set, wanted) => {
                let set = self.set(set);
                self.ops.push(Op::Behind(set, *wanted));
            }
            Node::Again(group) => self.ops.push(Op::Again(*group)),
        }
    }

    fn repeat(&mut self, node: &Node, least: u32, most: u32, greedy: bool) {
        if let Node::One(set) = node {
            let set = self.set(set);
            self.ops.push(Op::Run {
                set,
                least,
                most,
                greedy,
            });
            return;
        }
        let forget = groups_in(node).map(|(from, to)| Op::Forget(from, to));
        for _ in 0..least {
            self.ops.extend(forget.clone());
            self.write(node);
        }
        let round = self.slots;
        self.slots += 1;
        let body = |this: &mut Self| {
            let split = this.ops.len();
            this.ops.push(Op::Done);
            this.ops.push(Op::Round(round));
            this.ops.extend(forget.clone());
            this.write(node);
            this.ops.push(Op::Moved(round));
            split
        };
        let mut splits = Vec::new();
        if most == u32::MAX {
            let split = body(self);
            self.ops.push(Op::Jump(split));
            splits.push(split);
        } else {
            for _ in least..most {
                splits.push(body(self));
            }
        }
        let after = self.ops.len();
        for split in splits {
            self.ops[split] = if greedy {
                Op::Split(split + 1, after)
            } else {
                Op::Split(after, split + 1)
            };
        }
    }
}

/// The sets a match of a node starts with, and whether it may take nothing.
fn starts(node: &Node, into: &mut Vec<Set>) -> bool {
    match node {
        Node::One(set) => {
            into.push(set.clone());
            false
        }
        Node::Sequence(nodes) => nodes.iter().all(|node| starts(node, into)),
        Node::Either(ways) => {
            // Each way is asked, also after one that may take nothing.
            let empty: Vec<bool> = ways.iter().map(|way| starts(way, into)).collect();
            empty.contains(&true)
        }
        Node::Group(node, _) => starts(node, into),
        Node::Repeat { node, least, .. } => starts(node, into) || *least == 0,
        // What it says again may be nothing.
        Node::Again(_) => {
            into.push(Set::new(Vec::new(), true, false));
            true
        }
        Node::Start | Node::End | Node::WordEdge(_) | Node::Ahead(..) | Node::Behind(..) => true,
    }
}

/// A place to come back to.
enum Kept {
    At {
        op: usize,
        place: usize,
    },
    Slot {
        slot: usize,
        was: usize,
    },
    /// A greedy run: give one character back, down to `least`.
    Shorter {
        op: usize,
        place: usize,
        least: usize,
    },
    /// A lazy run: take one more, `more` at the most.
    Longer {
        op: usize,
        set: usize,
        place: usize,
        more: u32,
    },
}

fn before(text: &str, place: usize) -> Option<char> {
    text[..place].chars().next_back()
}

fn after(text: &str, place: usize) -> Option<char> {
    text[place..].chars().next()
}

impl Pattern {
    /// `new RegExp(source, flags)`; one that is not taken here gives the reading up when it is asked.
    pub(crate) fn new(source: &str, flags: &str) -> Pattern {
        let mut reader = Reader {
            rest: source.chars().peekable(),
            groups: 0,
            fold: flags.contains('i'),
            dot_all: flags.contains('s'),
            unicode: flags.contains('u'),
        };
        let node = reader
            .either()
            .filter(|_| reader.rest.peek().is_none() && !(reader.fold && reader.unicode));
        let groups = reader.groups + 1;
        let mut writer = Writer {
            ops: Vec::new(),
            sets: Vec::new(),
            slots: 2 * groups,
        };
        let mut first = Vec::new();
        let mut anchored = false;
        let mut empty = true;
        if let Some(node) = &node {
            writer.write(node);
            writer.ops.push(Op::Done);
            empty = starts(node, &mut first);
            anchored =
                matches!(node, Node::Sequence(nodes) if matches!(nodes.first(), Some(Node::Start)));
        }
        Pattern {
            ops: writer.ops,
            sets: writer.sets,
            groups,
            slots: writer.slots,
            anchored,
            first: (!empty).then_some(first),
        }
    }

    /// Runs the ops from `op` at `place`; where it ended, if it did.
    fn run(
        &self,
        text: &str,
        mut op: usize,
        mut place: usize,
        slots: &mut [usize],
    ) -> Option<usize> {
        let mut kept: Vec<Kept> = Vec::new();
        let mut steps = STEPS.with(Cell::get);
        let found = loop {
            steps += 1;
            if steps > BUDGET || kept.len() > MOST_KEPT {
                give_up("a text whose reading tries more ways than the core follows");
                steps = BUDGET;
                break None;
            }
            let goes_on = match &self.ops[op] {
                Op::Done => break Some(place),
                Op::One(set) => match after(text, place) {
                    Some(c) if self.sets[*set].has(c) => {
                        place += c.len_utf8();
                        op += 1;
                        true
                    }
                    _ => false,
                },
                Op::Run {
                    set,
                    least,
                    most,
                    greedy,
                } => {
                    let taken = &self.sets[*set];
                    let most_now = if *greedy { *most } else { *least };
                    let (mut count, mut end, mut floor) = (0, place, place);
                    for c in text[place..].chars() {
                        if count == most_now || !taken.has(c) {
                            break;
                        }
                        count += 1;
                        end += c.len_utf8();
                        if count == *least {
                            floor = end;
                        }
                    }
                    steps += u64::from(count);
                    op += 1;
                    if count < *least {
                        false
                    } else {
                        if *greedy {
                            if end > floor {
                                kept.push(Kept::Shorter {
                                    op,
                                    place: end,
                                    least: floor,
                                });
                            }
                        } else if *most > *least {
                            kept.push(Kept::Longer {
                                op,
                                set: *set,
                                place: end,
                                more: most - least,
                            });
                        }
                        place = end;
                        true
                    }
                }
                Op::Save(slot) => {
                    kept.push(Kept::Slot {
                        slot: *slot,
                        was: slots[*slot],
                    });
                    slots[*slot] = place;
                    op += 1;
                    true
                }
                Op::Split(first, second) => {
                    kept.push(Kept::At { op: *second, place });
                    op = *first;
                    true
                }
                Op::Jump(to) => {
                    op = *to;
                    true
                }
                Op::Start => {
                    op += 1;
                    place == 0
                }
                Op::End => {
                    op += 1;
                    place == text.len()
                }
                Op::WordEdge(wanted) => {
                    op += 1;
                    let edge = before(text, place).is_some_and(is_word)
                        != after(text, place).is_some_and(is_word);
                    edge == *wanted
                }
                Op::Behind(set, wanted) => {
                    op += 1;
                    before(text, place).is_some_and(|c| self.sets[*set].has(c)) == *wanted
                }
                Op::Ahead(wanted, end) => {
                    STEPS.with(|cell| cell.set(steps));
                    let mut inner = slots.to_vec();
                    let found = self.run(text, op + 1, place, &mut inner).is_some();
                    steps = STEPS.with(Cell::get);
                    if found && *wanted {
                        for (slot, now) in inner.into_iter().enumerate() {
                            if slots[slot] != now {
                                kept.push(Kept::Slot {
                                    slot,
                                    was: slots[slot],
                                });
                                slots[slot] = now;
                            }
                        }
                    }
                    op = *end;
                    found == *wanted
                }
                Op::Again(group) => {
                    op += 1;
                    let (from, to) = (slots[2 * group], slots[2 * group + 1]);
                    let said = if from == NOWHERE || to == NOWHERE {
                        ""
                    } else {
                        &text[from..to]
                    };
                    let same = text[place..].starts_with(said);
                    if same {
                        place += said.len();
                    }
                    same
                }
                Op::Forget(from, to) => {
                    for (slot, now) in slots.iter_mut().enumerate().take(2 * to).skip(2 * from) {
                        if *now != NOWHERE {
                            kept.push(Kept::Slot { slot, was: *now });
                            *now = NOWHERE;
                        }
                    }
                    op += 1;
                    true
                }
                Op::Round(slot) => {
                    kept.push(Kept::Slot {
                        slot: *slot,
                        was: slots[*slot],
                    });
                    slots[*slot] = place;
                    op += 1;
                    true
                }
                Op::Moved(slot) => {
                    op += 1;
                    slots[*slot] != place
                }
            };
            if goes_on {
                continue;
            }
            // Back to the last place where there was another way.
            let back = loop {
                match kept.pop() {
                    None => break false,
                    Some(Kept::Slot { slot, was }) => slots[slot] = was,
                    Some(Kept::At { op: to, place: at }) => {
                        (op, place) = (to, at);
                        break true;
                    }
                    Some(Kept::Shorter {
                        op: to,
                        place: at,
                        least,
                    }) => {
                        let shorter = at - before(text, at).map_or(1, char::len_utf8);
                        if shorter > least {
                            kept.push(Kept::Shorter {
                                op: to,
                                place: shorter,
                                least,
                            });
                        }
                        (op, place) = (to, shorter);
                        break true;
                    }
                    Some(Kept::Longer {
                        op: to,
                        set,
                        place: at,
                        more,
                    }) => {
                        if let Some(c) = after(text, at).filter(|c| self.sets[set].has(*c)) {
                            let longer = at + c.len_utf8();
                            if more > 1 {
                                kept.push(Kept::Longer {
                                    op: to,
                                    set,
                                    place: longer,
                                    more: more - 1,
                                });
                            }
                            (op, place) = (to, longer);
                            break true;
                        }
                    }
                }
            };
            if !back {
                break None;
            }
        };
        STEPS.with(|cell| cell.set(steps));
        found
    }

    fn from<'t>(&self, text: &'t str, from: usize) -> Option<Found<'t>> {
        if self.ops.is_empty() {
            give_up("a pattern the core cannot read");
            return None;
        }
        let mut place = from;
        let mut slots = vec![NOWHERE; self.slots];
        loop {
            let next = after(text, place);
            let may = match (&self.first, next) {
                (None, _) => true,
                (Some(first), Some(c)) => first.iter().any(|set| set.has(c)),
                (Some(_), None) => false,
            };
            if may {
                if let Some(end) = self.run(text, 0, place, &mut slots) {
                    slots[0] = place;
                    slots[1] = end;
                    slots.truncate(2 * self.groups);
                    return Some(Found { text, slots });
                }
                slots.fill(NOWHERE);
            }
            if self.anchored {
                return None;
            }
            place += next?.len_utf8();
        }
    }

    /// `pattern.exec(text)`.
    pub(crate) fn exec<'t>(&self, text: &'t str) -> Option<Found<'t>> {
        self.from(text, 0)
    }

    /// `pattern.test(text)`.
    pub(crate) fn test(&self, text: &str) -> bool {
        self.exec(text).is_some()
    }

    /// `[...text.matchAll(pattern)]`.
    pub(crate) fn find_all<'t>(&self, text: &'t str) -> Vec<Found<'t>> {
        let mut all = Vec::new();
        let mut place = 0;
        while let Some(found) = self.from(text, place) {
            place = found.end();
            if found.start() == place {
                // It took nothing: the next is looked for one character on.
                match after(text, place) {
                    Some(c) => place += c.len_utf8(),
                    None => {
                        all.push(found);
                        break;
                    }
                }
            }
            all.push(found);
        }
        all
    }

    fn replaced<'t>(
        text: &'t str,
        all: Vec<Found<'t>>,
        with: impl Fn(&Found<'t>) -> String,
    ) -> String {
        let mut made = String::with_capacity(text.len());
        let mut place = 0;
        for found in all {
            made.push_str(&text[place..found.start()]);
            made.push_str(&with(&found));
            place = found.end();
        }
        made.push_str(&text[place..]);
        made
    }

    /// `text.replace(pattern, with)`, the pattern without the flag `g`.
    pub(crate) fn replace<'t>(&self, text: &'t str, with: impl Fn(&Found<'t>) -> String) -> String {
        Self::replaced(text, self.exec(text).into_iter().collect(), with)
    }

    /// `text.replace(pattern, with)`, the pattern with the flag `g`.
    pub(crate) fn replace_all<'t>(
        &self,
        text: &'t str,
        with: impl Fn(&Found<'t>) -> String,
    ) -> String {
        Self::replaced(text, self.find_all(text), with)
    }

    /// `text.split(pattern)`, for a pattern without groups that never matches nothing.
    pub(crate) fn split<'t>(&self, text: &'t str) -> Vec<&'t str> {
        let mut parts = Vec::new();
        let mut place = 0;
        for found in self.find_all(text) {
            parts.push(&text[place..found.start()]);
            place = found.end();
        }
        parts.push(&text[place..]);
        parts
    }
}

/// A pattern of the reference, letter for letter, with its flags: `pattern!(r"^a+$", "i")`.
macro_rules! pattern {
    ($source:expr) => {
        $crate::import::pattern::pattern!($source, "")
    };
    ($source:expr, $flags:expr) => {{
        static PATTERN: std::sync::OnceLock<$crate::import::pattern::Pattern> =
            std::sync::OnceLock::new();
        PATTERN.get_or_init(|| $crate::import::pattern::Pattern::new($source, $flags))
    }};
}
pub(crate) use pattern;

#[cfg(test)]
mod tests {
    use super::*;

    /// A pattern, its flags, a text, and its groups where it matches, the whole match first.
    type Case = (
        &'static str,
        &'static str,
        &'static str,
        Option<&'static [Option<&'static str>]>,
    );

    /// What `new RegExp(pattern, flags).exec(text)` gives, written down from Node.
    #[rustfmt::skip]
    const EXEC: &[Case] = &[
        (r"a|ab|abc", "", "abc", Some(&[Some("a")])),
        (r"a|ab|abc", "", "xab", Some(&[Some("a")])),
        (r"(a+)+$", "", "aaab", None),
        (r"(a+)+$", "", "baaa", Some(&[Some("aaa"), Some("aaa")])),
        (r"(a*)*", "", "aab", Some(&[Some("aa"), Some("aa")])),
        (r"(a*)*", "", "b", Some(&[Some(""), None])),
        (r"(?:a?)*?b", "", "aab", Some(&[Some("aab")])),
        (r"(?:(a)|b)*", "", "ab", Some(&[Some("ab"), None])),
        (r"(?:(a)|b)*", "", "ba", Some(&[Some("ba"), Some("a")])),
        (r"(z)((a+)?(b+)?(c))*", "", "zaacbbbcac", Some(&[Some("zaacbbbcac"), Some("z"), Some("ac"), Some("a"), None, Some("c")])),
        (r"a{2,3}", "", "a", None),
        (r"a{2,3}", "", "aaaa", Some(&[Some("aaa")])),
        (r"a{2,3}?", "", "aaaa", Some(&[Some("aa")])),
        (r"a{2}", "", "aaa", Some(&[Some("aa")])),
        (r"(.*?)(b*)$", "", "aabb", Some(&[Some("aabb"), Some("aa"), Some("bb")])),
        (r"(.*?)(b*)$", "", "", Some(&[Some(""), Some(""), Some("")])),
        (r"^.*$", "", "a\nb", None),
        (r"^.*$", "", "a\r", None),
        (r"^.*$", "", "x\u{2028}", None),
        (r"^.*$", "", "ok", Some(&[Some("ok")])),
        (r"^.*$", "s", "a\nb", Some(&[Some("a\nb")])),
        (r#"(["'])(.*?)\1"#, "", "say \"it's\" now", Some(&[Some("\"it's\""), Some("\""), Some("it's")])),
        (r#"(["'])(.*?)\1"#, "", "'a\"b'", Some(&[Some("'a\"b'"), Some("'"), Some("a\"b")])),
        (r"(b)?\1a", "", "a", Some(&[Some("a"), None])),
        (r"(b)?\1a", "", "bba", Some(&[Some("bba"), Some("b")])),
        (r"a(?=b)", "", "aab", Some(&[Some("a")])),
        (r"a(?=b)", "", "ac", None),
        (r"a(?!b)", "", "aab", Some(&[Some("a")])),
        (r"a(?!b)", "", "ab", None),
        (r"(?=(a+))a*b\1", "", "baaabac", Some(&[Some("aba"), Some("a")])),
        (r"(?<!x)a", "", "xaa", Some(&[Some("a")])),
        (r"(?<!x)a", "", "a", Some(&[Some("a")])),
        (r"(?<!x)a", "", "xa", None),
        (r"(?<=x)a", "", "axa", Some(&[Some("a")])),
        (r"\bfoo\b", "", "a foo.", Some(&[Some("foo")])),
        (r"\bfoo\b", "", "afoo", None),
        (r"\bfoo\b", "", "foo", Some(&[Some("foo")])),
        (r"\bfoo\b", "", "\u{e9}foo", Some(&[Some("foo")])),
        (r"\Boo", "", "foo", Some(&[Some("oo")])),
        (r"\Boo", "", "oo", None),
        (r"[^\s\w]", "", "a b_-", Some(&[Some("-")])),
        (r"[^\s\w]", "", "ab", None),
        (r"[\]\-a]+", "", "x-]a", Some(&[Some("-]a")])),
        (r"[a-]+", "", "x-a-", Some(&[Some("-a-")])),
        (r"[^]]", "", "a]", Some(&[Some("a]")])),
        (r"[^]]", "", "x", None),
        (r"[^]*", "", "a\nb", Some(&[Some("a\nb")])),
        (r"\s+", "", "a\u{a0}\u{feff}\u{3000}b", Some(&[Some("\u{a0}\u{feff}\u{3000}")])),
        (r"\s+", "", "a\u{200b}b", None),
        (r"\s+", "", "a\u{85}b", None),
        (r"[A-Z]+", "i", "xyZ9", Some(&[Some("xyZ")])),
        (r"[A-Z]+", "i", "k\u{212a}", Some(&[Some("k")])),
        (r"\w+", "i", "\u{17f}a", Some(&[Some("a")])),
        (r"[^a]", "i", "Aab", Some(&[Some("b")])),
        (r"[\p{L}\p{N}_]+", "u", "-\u{65e5}\u{672c}\u{663}x-", Some(&[Some("\u{65e5}\u{672c}\u{663}x")])),
        (r"[\p{L}\p{N}_]+", "u", "\u{1d49c}b", Some(&[Some("\u{1d49c}b")])),
        (r"[\p{L}\p{N}_]+", "u", "\u{1c5}\u{b2}", Some(&[Some("\u{1c5}\u{b2}")])),
        (r"[\p{L}_$]+", "u", "\u{663}x\u{65e5}\u{1d49c}\u{663}", Some(&[Some("x\u{65e5}\u{1d49c}")])),
        (r"[\p{L}_$]+", "u", "\u{2160}\u{b2}9", None),
        (r"(?<one>a)(?:(?<two>b)|c)(d)", "", "acd", Some(&[Some("acd"), Some("a"), None, Some("d")])),
        (r"(?<one>a)(?:(?<two>b)|c)(d)", "", "abd", Some(&[Some("abd"), Some("a"), Some("b"), Some("d")])),
        (r"^[\d.]+%?$", "", "50%", Some(&[Some("50%")])),
        (r"^[\d.]+%?$", "", "\u{663}", None),
        (r"x*", "", "aaa", Some(&[Some("")])),
        (r"x*", "", "xx", Some(&[Some("xx")])),
        (r"()|a", "", "a", Some(&[Some(""), Some("")])),
        (r"(?:|a)+", "", "aa", Some(&[Some("aa")])),
        (r"(a)|(b)", "", "b", Some(&[Some("b"), None, Some("b")])),
        (r"(?:(a)|(b)|c)+", "", "abc", Some(&[Some("abc"), None, None])),
        (r"^(?:a|ab)(?:c|bcd)(d*)$", "", "abcd", Some(&[Some("abcd"), Some("")])),
    ];

    #[test]
    fn matches_as_javascript_does() {
        begin();
        for (source, flags, text, expected) in EXEC {
            let pattern = Pattern::new(source, flags);
            let found = pattern.exec(text);
            let groups: Option<Vec<Option<&str>>> =
                found.map(|found| (0..found.slots.len() / 2).map(|at| found.get(at)).collect());
            assert_eq!(
                groups.as_deref(),
                *expected,
                "/{source}/{flags} on {text:?}"
            );
        }
        assert_eq!(given_up(), None);
    }

    #[test]
    fn replaces_each_match_also_those_that_take_nothing() {
        let each = |source: &str, text: &str| {
            Pattern::new(source, "").replace_all(text, |found| format!("<{}>", found.whole()))
        };
        assert_eq!(each("x*", "axxb"), "<>a<xx><>b<>");
        assert_eq!(each("", "a\u{65e5}b"), "<>a<>\u{65e5}<>b<>");
        assert_eq!(each(r"\s*,\s*", "a , b,c,"), "a< , >b<,>c<,>");
        assert_eq!(
            Pattern::new(r"\s*,\s*", "").split("a , b,c,"),
            ["a", "b", "c", ""]
        );
        assert_eq!(Pattern::new("a", "").replace("aa", |_| "b".into()), "ba");
    }

    #[test]
    fn gives_up_a_pattern_that_goes_back_without_end() {
        begin();
        let slow = Pattern::new("^(?:a|a)+b", "");
        assert!(!slow.test(&"a".repeat(64)));
        assert!(given_up().is_some());
        begin();
        assert!(slow.test("aab"));
        assert_eq!(given_up(), None, "a new reading has steps of its own");
    }

    #[test]
    fn gives_up_a_pattern_it_cannot_read() {
        begin();
        for source in [
            "(?<name",
            r"[\p{Lu}]",
            "a**",
            "(a",
            r"\u0041",
            "[b-a]",
            "a{,2}",
        ] {
            begin();
            let _ = Pattern::new(source, "").test("a");
            assert!(given_up().is_some(), "{source}");
        }
    }
}
