import Foundation

/// The rules of the Markdown pad (#122), without UIKit: a text and its selection in, one edit (a
/// range of the text replaced, and the selection after) out, which the field makes through
/// `UITextInput` so that undo sees it as one step. Offsets are UTF-16, as `NSRange` has them; an
/// edit begins and ends between letters, never inside one (an emoji, a letter with its marks).
public enum MarkdownPad {
  public struct Text: Equatable, Sendable {
    public var string: String
    public var selection: Range<Int>
    public init(_ string: String, selection: Range<Int>) {
      self.string = string
      self.selection = selection
    }
  }

  public struct Edit: Equatable, Sendable {
    /// What is replaced, in the text before.
    public let range: Range<Int>
    public let replacement: String
    /// The selection after, in the text after.
    public let selection: Range<Int>

    public func applied(to text: Text) -> Text {
      let u = Array(text.string.utf16)
      let string = String(decoding: u[..<range.lowerBound], as: UTF16.self) + replacement + String(decoding: u[range.upperBound...], as: UTF16.self)
      return Text(string, selection: selection)
    }
  }

  public enum Mark: CaseIterable, Sendable {
    case bold, italic, strike, code
    var marker: String {
      switch self {
      case .bold: "**"
      case .italic: "*"
      case .strike: "~~"
      case .code: "`"
      }
    }
  }

  public enum LineKind: Equatable, Sendable { case body, heading(Int) }
  public enum ListKind: Equatable, Sendable { case bullet, numbered, task }

  // MARK: Marks

  /// Whether the selection stands in a span of `mark`, or every line's words it takes are one.
  public static func isOn(_ mark: Mark, in text: Text) -> Bool {
    if text.selection.isEmpty { return span(mark, in: text) != nil }
    let parts = parts(of: text.selection, in: text.string)
    return !parts.isEmpty && parts.allSatisfy { span(mark, in: Text(text.string, selection: $0)) != nil }
  }

  /// `mark` taken off the span the selection is in, else put around the selection's words on each
  /// line it takes (after the line's own marks; the spaces at their edges stay outside), the word
  /// the cursor is in, or empty with the cursor inside.
  public static func toggle(_ mark: Mark, in text: Text) -> Edit {
    let m = mark.marker.utf16.count
    let sel = text.selection
    let s = text.string
    if sel.isEmpty {
      if let span = span(mark, in: text) {
        return Edit(range: span, replacement: slice(s, span.lowerBound + m..<span.upperBound - m), selection: sel.lowerBound - m..<sel.lowerBound - m)
      }
      if let word = word(at: sel.lowerBound, in: s) {
        return Edit(range: word, replacement: mark.marker + slice(s, word) + mark.marker, selection: sel.lowerBound + m..<sel.lowerBound + m)
      }
      return Edit(range: sel, replacement: mark.marker + mark.marker, selection: sel.lowerBound + m..<sel.lowerBound + m)
    }
    let parts = parts(of: sel, in: s)
    // Only blanks or a line's own marks selected: the mark stands empty where the selection ends.
    guard !parts.isEmpty else {
      return Edit(range: sel.upperBound..<sel.upperBound, replacement: mark.marker + mark.marker, selection: sel.upperBound + m..<sel.upperBound + m)
    }
    let spans = parts.map { span(mark, in: Text(s, selection: $0)) }
    if spans.allSatisfy({ $0 != nil }) {
      let all = spans.map { $0! }
      if all.count == 1, sel.lowerBound >= all[0].lowerBound + m, sel.upperBound <= all[0].upperBound - m {
        return Edit(range: all[0], replacement: slice(s, all[0].lowerBound + m..<all[0].upperBound - m), selection: sel.lowerBound - m..<sel.upperBound - m)
      }
      var said = ""
      for (k, span) in all.enumerated() {
        said += slice(s, span.lowerBound + m..<span.upperBound - m)
        if k + 1 < all.count { said += slice(s, span.upperBound..<all[k + 1].lowerBound) }
      }
      return Edit(range: all.first!.lowerBound..<all.last!.upperBound, replacement: said, selection: sel.lowerBound..<sel.upperBound - 2 * m * all.count)
    }
    var said = ""
    for (k, part) in parts.enumerated() {
      said += mark.marker + slice(s, part) + mark.marker
      if k + 1 < parts.count { said += slice(s, part.upperBound..<parts[k + 1].lowerBound) }
    }
    let selection = parts == [sel] ? sel.lowerBound + m..<sel.upperBound + m : sel.lowerBound..<sel.upperBound + 2 * m * parts.count
    return Edit(range: parts.first!.lowerBound..<parts.last!.upperBound, replacement: said, selection: selection)
  }

  /// The words a selection takes on each of its lines: after the line's own marks (a list's, a
  /// heading's), without the spaces at their edges; none where only blanks are.
  static func parts(of sel: Range<Int>, in s: String) -> [Range<Int>] {
    let lines = rows(of: s)
    let (first, last) = taken(sel, in: lines)
    let u = Array(s.utf16)
    var parts: [Range<Int>] = []
    for line in lines[first...last] {
      var lo = max(sel.lowerBound, line.start + parse(line.text).prefix.utf16.count), hi = min(sel.upperBound, line.end)
      while lo < hi && u[lo] == 32 { lo += 1 }
      while hi > lo && u[hi - 1] == 32 { hi -= 1 }
      if lo < hi { parts.append(lo..<hi) }
    }
    return parts
  }

  /// The span of `mark`, with its marks, that the selection stands in (inside them) or covers; or
  /// the empty pair the cursor stands in.
  static func span(_ mark: Mark, in text: Text) -> Range<Int>? {
    let sel = text.selection
    let lines = rows(of: text.string)
    let line = lines[index(of: sel.lowerBound, in: lines)]
    guard sel.upperBound <= line.end else { return nil }
    let m = mark.marker.utf16.count
    let u = Array(text.string.utf16)
    let marker = Array(mark.marker.utf16)
    let o = sel.lowerBound
    if sel.isEmpty, o - m >= line.start, o + m <= line.end, Array(u[o - m..<o]) == marker, Array(u[o..<o + m]) == marker,
       mark != .italic || ((o - 2 < line.start || u[o - 2] != 42) && (o + 1 >= line.end || u[o + 1] != 42)) {
      return o - m..<o + m
    }
    for span in spans(mark, in: Array(u[line.start..<line.end])).map({ $0.lowerBound + line.start..<$0.upperBound + line.start }) {
      if sel.lowerBound >= span.lowerBound + m && sel.upperBound <= span.upperBound - m { return span }
      if sel.lowerBound <= span.lowerBound && sel.upperBound >= span.upperBound && !sel.isEmpty { return span }
    }
    return nil
  }

  /// The spans of `mark` in a line, with their marks, as offsets into it: its marks paired from
  /// the left. Runs of `*` say bold (two), italic (one) or both (three: bold outside).
  static func spans(_ mark: Mark, in line: [UInt16]) -> [Range<Int>] {
    let star: UInt16 = 42, tick: UInt16 = 96, tilde: UInt16 = 126
    // Code first: nothing inside it is a mark.
    var code: [Range<Int>] = []
    var open: Int?
    for (i, c) in line.enumerated() where c == tick {
      if let o = open { code.append(o..<i + 1); open = nil } else { open = i }
    }
    if mark == .code { return code }
    func inCode(_ i: Int) -> Bool { code.contains { $0.contains(i) } }
    var marks: [(at: Int, length: Int)] = []
    var i = 0
    while i < line.count {
      let c = line[i]
      guard (c == star || c == tilde) && !inCode(i) else { i += 1; continue }
      var j = i
      while j < line.count && line[j] == c { j += 1 }
      let run = j - i
      if mark == .strike, c == tilde, run >= 2 { marks.append((i, 2)) }
      if c == star {
        if mark == .bold, run >= 2 { marks.append((i, run)) }
        if mark == .italic, run == 1 || run == 3 { marks.append((i, run)) }
      }
      i = j
    }
    var spans: [Range<Int>] = []
    var k = 0
    while k + 1 < marks.count {
      let a = marks[k], b = marks[k + 1]
      switch (mark, a.length) {
      case (.bold, 3): spans.append(a.at..<b.at + 2) // `***x***`: bold its two outer stars
      case (.italic, 3): spans.append(a.at + 2..<b.at + 1)
      case (.bold, _), (.strike, _): spans.append(a.at..<b.at + 2)
      default: spans.append(a.at..<b.at + 1)
      }
      k += 2
    }
    return spans
  }

  // MARK: Lines

  /// The kind of the cursor's line: a heading of its level, or body.
  public static func lineKind(in text: Text) -> LineKind {
    let lines = rows(of: text.string)
    if case .heading(let n) = parse(lines[index(of: text.selection.lowerBound, in: lines)].text).block { return .heading(n) }
    return .body
  }

  /// Every line selected a heading of `level`, or body for nil; a heading of that level already
  /// on all of them is taken off.
  public static func heading(_ level: Int?, in text: Text) -> Edit {
    lineEdit(text) { all in
      let off = level.map { n in all.allSatisfy { $0.block == .heading(n) } } ?? true
      return all.map { var p = $0; p.block = off ? .none : .heading(level!); return p }
    }
  }

  /// The kind of list every line selected is, if it is one kind.
  public static func listKind(in text: Text) -> ListKind? {
    let all = selectedLines(text).map { parse($0.text).block.list }
    guard let first = all.first, all.allSatisfy({ $0 == first }) else { return nil }
    return first
  }

  /// Every line selected an item of `kind` (numbers counting on from the item above), its other
  /// marks replaced; already all of that kind, they are taken off. Blank lines among several stay.
  public static func list(_ kind: ListKind, in text: Text) -> Edit {
    let lines = rows(of: text.string)
    let (first, _) = taken(text.selection, in: lines)
    var number = 1
    if first > 0, case .numbered(let n, _) = parse(lines[first - 1].text).block { number = n + 1 }
    return lineEdit(text) { all in
      let some = all.count > 1
      let off = all.filter { !(some && $0.isBlank) }.allSatisfy { $0.block.list == kind }
      return all.map { line in
        var p = line
        if some && p.isBlank { return p }
        if off { p.block = .none; return p }
        switch kind {
        case .bullet: p.block = .bullet
        case .numbered: p.block = .numbered(number, "."); number += 1
        case .task: p.block = .task(false)
        }
        return p
      }
    }
  }

  public static func isQuote(in text: Text) -> Bool { selectedLines(text).allSatisfy { parse($0.text).quote } }

  /// A quote's mark on every line selected, or off them all where all have it.
  public static func quote(in text: Text) -> Edit {
    lineEdit(text) { all in
      let off = all.allSatisfy(\.quote)
      return all.map { var p = $0; p.quote = !off; return p }
    }
  }

  /// Every line selected one step further in: as far as the words of the item above at its depth,
  /// else two spaces.
  public static func indent(in text: Text) -> Edit? {
    let lines = rows(of: text.string)
    let (first, _) = taken(text.selection, in: lines)
    let above = lines[..<first].map { parse($0.text) }
    return lineEdit(text) { all in
      all.map { line in
        var p = line
        let sibling = above.last { $0.indent.count <= p.indent.count && $0.block.list != nil }
        let step = sibling.map { $0.indent.count == p.indent.count ? $0.block.marker.count : 2 } ?? 2
        p.indent += String(repeating: " ", count: step)
        return p
      }
    }
  }

  /// Every line selected one step out, to the depth of the item it stands under; nil at the margin.
  public static func outdent(in text: Text) -> Edit? {
    let lines = rows(of: text.string)
    let (first, last) = taken(text.selection, in: lines)
    let parsed = lines.map { parse($0.text) }
    guard parsed[first...last].contains(where: { !$0.indent.isEmpty }) else { return nil }
    return lineEdit(text) { all in
      all.map { line in
        var p = line
        guard !p.indent.isEmpty else { return p }
        let parent = parsed[..<first].last { $0.indent.count < p.indent.count && $0.block.list != nil }
        p.indent = parent?.indent ?? String(p.indent.dropFirst(min(2, p.indent.count)))
        return p
      }
    }
  }

  // MARK: Return

  /// Return: in a list item the next item (a task unticked, the numbers below counting on), in an
  /// empty one the end of the list; elsewhere a new line.
  public static func newline(in text: Text) -> Edit {
    let sel = text.selection
    let lines = rows(of: text.string)
    let at = index(of: sel.lowerBound, in: lines)
    let line = lines[at]
    let p = parse(line.text)
    let prefix = p.prefix.utf16.count
    guard p.block.list != nil, sel.upperBound <= line.end, sel.lowerBound >= line.start + prefix else {
      return Edit(range: sel, replacement: "\n", selection: sel.lowerBound + 1..<sel.lowerBound + 1)
    }
    // An empty item ends the list: a blank line after it, else the next line would be read as
    // part of the item above.
    if p.rest.allSatisfy({ $0 == " " }) {
      let said = p.quote ? "> " : ""
      let ended = said + "\n" + said
      return Edit(range: line.start..<line.end, replacement: ended, selection: line.start + ended.utf16.count..<line.start + ended.utf16.count)
    }
    var next = p
    next.rest = ""
    switch p.block {
    case .task: next.block = .task(false)
    case .numbered(let n, let d): next.block = .numbered(n + 1, d)
    default: break
    }
    let start = "\n" + next.text
    // The numbers of the items right below, at the same depth, count on.
    var renumbered = ""
    var end = sel.upperBound
    if case .numbered(var n, _) = next.block {
      end = line.end
      renumbered = slice(text.string, sel.upperBound..<line.end)
      for below in lines[(at + 1)...] {
        var q = parse(below.text)
        guard q.indent == p.indent, case .numbered(_, let d) = q.block else { break }
        n += 1
        q.block = .numbered(n, d)
        renumbered += "\n" + q.text
        end = below.end
      }
    }
    let cursor = sel.lowerBound + start.utf16.count
    return Edit(range: sel.lowerBound..<end, replacement: start + renumbered, selection: cursor..<cursor)
  }

  // MARK: Link

  /// Whether the selection stands in a link's `[words](address)`.
  public static func isLink(in text: Text) -> Bool { link(around: text) != nil }

  /// A link: the selected words its words, the cursor where the address belongs; a selected address
  /// its address, the cursor where the words belong. In a link already: its words alone.
  public static func link(in text: Text) -> Edit {
    if let (whole, words) = link(around: text) {
      let said = slice(text.string, words)
      let most = whole.lowerBound + said.utf16.count
      func at(_ o: Int) -> Int { min(max(whole.lowerBound, o - 1), most) }
      return Edit(range: whole, replacement: said, selection: at(text.selection.lowerBound)..<at(text.selection.upperBound))
    }
    var sel = text.selection
    if sel.isEmpty, let word = word(at: sel.lowerBound, in: text.string) { sel = word }
    let said = slice(text.string, sel)
    if said.contains("://") || said.hasPrefix("www.") || said.hasPrefix("mailto:") {
      return Edit(range: sel, replacement: "[](\(said))", selection: sel.lowerBound + 1..<sel.lowerBound + 1)
    }
    let cursor = sel.lowerBound + said.utf16.count + 3
    if said.isEmpty { return Edit(range: sel, replacement: "[]()", selection: sel.lowerBound + 1..<sel.lowerBound + 1) }
    return Edit(range: sel, replacement: "[\(said)]()", selection: cursor..<cursor)
  }

  /// The link the selection is in on its line, and its words.
  static func link(around text: Text) -> (whole: Range<Int>, words: Range<Int>)? {
    let lines = rows(of: text.string)
    let line = lines[index(of: text.selection.lowerBound, in: lines)]
    let u = Array(Array(text.string.utf16)[line.start..<line.end])
    var i = 0
    while i < u.count {
      guard u[i] == 91 /* [ */, let close = u[(i + 1)...].firstIndex(of: 93 /* ] */), close + 1 < u.count, u[close + 1] == 40 /* ( */,
            let end = u[(close + 2)...].firstIndex(of: 41 /* ) */) else { i += 1; continue }
      let whole = line.start + i..<line.start + end + 1
      if text.selection.lowerBound > whole.lowerBound && text.selection.upperBound < whole.upperBound {
        return (whole, line.start + i + 1..<line.start + close)
      }
      i = end + 1
    }
    return nil
  }

  // MARK: Editing

  /// The selection, or the whole letter before the cursor; nil at the start.
  public static func backspace(in text: Text) -> Edit? {
    let sel = text.selection
    if !sel.isEmpty { return Edit(range: sel, replacement: "", selection: sel.lowerBound..<sel.lowerBound) }
    guard sel.lowerBound > 0 else { return nil }
    let s = text.string
    guard let before = s.indices.last(where: { $0.utf16Offset(in: s) < sel.lowerBound }) else { return nil }
    let from = before.utf16Offset(in: s)
    return Edit(range: from..<sel.lowerBound, replacement: "", selection: from..<from)
  }

  /// The lines selected deleted, the cursor where the next begins.
  public static func deleteLines(in text: Text) -> Edit {
    let lines = rows(of: text.string)
    let (first, last) = taken(text.selection, in: lines)
    if last + 1 < lines.count {
      return Edit(range: lines[first].start..<lines[last + 1].start, replacement: "", selection: lines[first].start..<lines[first].start)
    }
    if first > 0 {
      let end = lines[first - 1].end
      return Edit(range: end..<lines[last].end, replacement: "", selection: end..<end)
    }
    return Edit(range: 0..<lines[last].end, replacement: "", selection: 0..<0)
  }

  /// The lines selected moved over the line above or under the line below, the selection along;
  /// nil where there is none.
  public static func moveLines(up: Bool, in text: Text) -> Edit? {
    let lines = rows(of: text.string)
    let (first, last) = taken(text.selection, in: lines)
    if up {
      guard first > 0 else { return nil }
      let other = lines[first - 1]
      let block = slice(text.string, lines[first].start..<lines[last].end)
      let shift = other.text.utf16.count + 1
      return Edit(range: other.start..<lines[last].end, replacement: block + "\n" + other.text,
                  selection: text.selection.lowerBound - shift..<text.selection.upperBound - shift)
    }
    guard last + 1 < lines.count else { return nil }
    let other = lines[last + 1]
    let block = slice(text.string, lines[first].start..<lines[last].end)
    let shift = other.text.utf16.count + 1
    // A selection reaching the start of the line below ends where the moved lines end, if last.
    let end = lines[first].start + other.text.utf16.count + 1 + block.utf16.count + (last + 2 < lines.count ? 1 : 0)
    return Edit(range: lines[first].start..<other.end, replacement: other.text + "\n" + block,
                selection: min(text.selection.lowerBound + shift, end)..<min(text.selection.upperBound + shift, end))
  }

  /// The selection made larger: the word, then the lines, then all.
  public static func selectMore(in text: Text) -> Range<Int> {
    let sel = text.selection
    let lines = rows(of: text.string)
    let (first, last) = taken(sel, in: lines)
    let line = lines[first].start..<lines[last].end
    if let word = word(at: sel.lowerBound, in: text.string), sel.lowerBound >= word.lowerBound, sel.upperBound <= word.upperBound, sel != word { return word }
    if sel != line { return line }
    return 0..<text.string.utf16.count
  }

  /// Whether the lines selected stand between two fences of code.
  public static func isCodeBlock(in text: Text) -> Bool { fences(text) != nil }

  /// The lines selected put between fences of code, or taken out of the fences they stand in.
  public static func codeBlock(in text: Text) -> Edit {
    let lines = rows(of: text.string)
    let (first, last) = taken(text.selection, in: lines)
    if let (open, close) = fences(text) {
      let block = slice(text.string, lines[first].start..<lines[last].end)
      let shift = lines[open].text.utf16.count + 1
      return Edit(range: lines[open].start..<lines[close].end, replacement: block,
                  selection: text.selection.lowerBound - shift..<text.selection.upperBound - shift)
    }
    let block = slice(text.string, lines[first].start..<lines[last].end)
    return Edit(range: lines[first].start..<lines[last].end, replacement: "```\n" + block + "\n```",
                selection: text.selection.lowerBound + 4..<text.selection.upperBound + 4)
  }

  static func fences(_ text: Text) -> (Int, Int)? {
    let lines = rows(of: text.string)
    let (first, last) = taken(text.selection, in: lines)
    guard first > 0, last + 1 < lines.count, lines[first - 1].text.hasPrefix("```"), lines[last + 1].text == "```" else { return nil }
    return (first - 1, last + 1)
  }

  /// A rule on a line of its own under the cursor's line, a blank line before it: else the line
  /// above would be read as a heading.
  public static func rule(in text: Text) -> Edit {
    let lines = rows(of: text.string)
    let (_, last) = taken(text.selection, in: lines)
    let line = lines[last]
    let blankAbove = line.text.isEmpty && (last == 0 || lines[last - 1].text.isEmpty)
    let said: String
    let place: Range<Int>
    if line.text.isEmpty {
      said = (blankAbove ? "" : "\n") + "---\n"
      place = line.start..<line.end
    } else {
      said = "\n\n---\n"
      place = line.end..<line.end
    }
    let cursor = place.lowerBound + said.utf16.count
    return Edit(range: place, replacement: said, selection: cursor..<cursor)
  }

  // MARK: Lines read

  struct Line { let start: Int; let end: Int; let text: String }

  static func rows(of s: String) -> [Line] {
    var out: [Line] = []
    var start = 0
    var i = 0
    let u = Array(s.utf16)
    for c in u {
      if c == 10 {
        out.append(Line(start: start, end: i, text: String(decoding: u[start..<i], as: UTF16.self)))
        start = i + 1
      }
      i += 1
    }
    out.append(Line(start: start, end: u.count, text: String(decoding: u[start...], as: UTF16.self)))
    return out
  }

  static func index(of offset: Int, in lines: [Line]) -> Int { lines.lastIndex { $0.start <= offset } ?? 0 }

  /// The lines a selection takes: one that it only reaches the start of is not one of them.
  static func taken(_ sel: Range<Int>, in lines: [Line]) -> (Int, Int) {
    let first = index(of: sel.lowerBound, in: lines)
    var last = index(of: sel.upperBound, in: lines)
    if last > first, !sel.isEmpty, lines[last].start == sel.upperBound { last -= 1 }
    return (first, last)
  }

  static func selectedLines(_ text: Text) -> [Line] {
    let lines = rows(of: text.string)
    let (first, last) = taken(text.selection, in: lines)
    return Array(lines[first...last])
  }

  static func slice(_ s: String, _ r: Range<Int>) -> String { String(decoding: Array(s.utf16)[r], as: UTF16.self) }

  /// The word the offset stands in or at the edge of: letters, digits, `_` and `'`.
  static func word(at offset: Int, in s: String) -> Range<Int>? {
    func isWord(_ c: Character) -> Bool { c.isLetter || c.isNumber || c == "_" || c == "'" }
    let chars = s.indices.map { (at: $0.utf16Offset(in: s), c: s[$0]) }
    guard let here = chars.firstIndex(where: { $0.at >= offset }) ?? (chars.isEmpty ? nil : chars.count) else { return nil }
    var lo = here, hi = here
    while lo > 0 && isWord(chars[lo - 1].c) { lo -= 1 }
    while hi < chars.count && isWord(chars[hi].c) { hi += 1 }
    guard lo < hi else { return nil }
    let end = hi < chars.count ? chars[hi].at : s.utf16.count
    return chars[lo].at..<end
  }

  /// A line as the pad reads it: how far in, a quote's mark, what block it is, its words.
  struct Parsed {
    enum Block: Equatable {
      case none, heading(Int), bullet, numbered(Int, String), task(Bool)
      var marker: String {
        switch self {
        case .none: ""
        case .heading(let n): String(repeating: "#", count: n) + " "
        case .bullet: "- "
        case .numbered(let n, let d): "\(n)\(d) "
        case .task(let done): done ? "- [x] " : "- [ ] "
        }
      }
      var list: ListKind? {
        switch self {
        case .bullet: .bullet
        case .numbered: .numbered
        case .task: .task
        default: nil
        }
      }
    }
    var indent: String
    var quote: Bool
    var block: Block
    var rest: String
    var prefix: String { indent + (quote ? "> " : "") + block.marker }
    var text: String { prefix + rest }
    var isBlank: Bool { block == .none && !quote && rest.allSatisfy { $0 == " " } }
  }

  static func parse(_ line: String) -> Parsed {
    var s = Substring(line)
    let indent = String(s.prefix { $0 == " " || $0 == "\t" })
    s = s.dropFirst(indent.count)
    var quote = false
    if s.hasPrefix("> ") { quote = true; s = s.dropFirst(2) } else if s == ">" { quote = true; s = "" }
    var block = Parsed.Block.none
    if s.hasPrefix("- [ ] ") || s.hasPrefix("* [ ] ") { block = .task(false); s = s.dropFirst(6) }
    else if s.hasPrefix("- [x] ") || s.hasPrefix("- [X] ") || s.hasPrefix("* [x] ") { block = .task(true); s = s.dropFirst(6) }
    else if s.hasPrefix("- ") || s.hasPrefix("* ") || s.hasPrefix("+ ") { block = .bullet; s = s.dropFirst(2) }
    else if let digits = s.firstIndex(where: { !$0.isASCII || !$0.isNumber }), digits > s.startIndex, s.distance(from: s.startIndex, to: digits) <= 9,
            s[digits...].hasPrefix(". ") || s[digits...].hasPrefix(") "), let n = Int(s[..<digits]) {
      block = .numbered(n, String(s[digits]))
      s = s[s.index(digits, offsetBy: 2)...]
    } else if indent.count < 4, let hashes = s.firstIndex(where: { $0 != "#" }), (1...6).contains(s.distance(from: s.startIndex, to: hashes)), s[hashes] == " " {
      block = .heading(s.distance(from: s.startIndex, to: hashes))
      s = s[s.index(after: hashes)...]
    }
    return Parsed(indent: indent, quote: quote, block: block, rest: String(s))
  }

  /// The lines selected rewritten by `change`, one edit over them all; the selection follows its
  /// words, the start of a selection at a line's start staying there, a cursor in a line's marks
  /// going to its words.
  static func lineEdit(_ text: Text, _ change: ([Parsed]) -> [Parsed]) -> Edit {
    let lines = rows(of: text.string)
    let (first, last) = taken(text.selection, in: lines)
    let old = lines[first...last].map { parse($0.text) }
    let new = change(old)
    var starts: [Int] = []
    var at = lines[first].start
    for p in new { starts.append(at); at += p.text.utf16.count + 1 }
    let replacement = new.map(\.text).joined(separator: "\n")
    let delta = replacement.utf16.count - (lines[last].end - lines[first].start)
    func map(_ o: Int, lower: Bool) -> Int {
      if o < lines[first].start { return o }
      if o > lines[last].end { return o + delta }
      let k = (first...last).last { lines[$0].start <= o }! - first
      let inLine = o - lines[first + k].start
      if lower && inLine == 0 && !text.selection.isEmpty { return starts[k] }
      let oldPrefix = old[k].prefix.utf16.count, newPrefix = new[k].prefix.utf16.count
      return starts[k] + newPrefix + max(0, inLine - oldPrefix)
    }
    let lower = map(text.selection.lowerBound, lower: true)
    let upper = text.selection.isEmpty ? lower : map(text.selection.upperBound, lower: false)
    return Edit(range: lines[first].start..<lines[last].end, replacement: replacement, selection: lower..<max(lower, upper))
  }
}
