import Foundation
import Testing
@testable import DrillgramKit

/// The Markdown pad's rules (#122): text and selection in, one edit and the selection out. `|`
/// marks the cursor, `[` and `]` a selection, in the texts written here.
@Suite struct MarkdownPadTests {
  typealias Pad = MarkdownPad

  /// A text with its selection from `|` or `[…]`.
  func t(_ marked: String) -> Pad.Text {
    var s = marked
    if let bar = s.firstIndex(of: "|") {
      let at = s[..<bar].utf16.count
      s.remove(at: bar)
      return Pad.Text(s, selection: at..<at)
    }
    let open = s.firstIndex(of: "[")!
    let lower = s[..<open].utf16.count
    s.remove(at: open)
    let close = s.firstIndex(of: "]")!
    let upper = s[..<close].utf16.count
    s.remove(at: close)
    return Pad.Text(s, selection: lower..<upper)
  }

  /// The text written back with its selection.
  func w(_ text: Pad.Text) -> String {
    let u = Array(text.string.utf16)
    let before = String(decoding: u[..<text.selection.lowerBound], as: UTF16.self)
    if text.selection.isEmpty { return before + "|" + String(decoding: u[text.selection.lowerBound...], as: UTF16.self) }
    return before + "[" + String(decoding: u[text.selection], as: UTF16.self) + "]" + String(decoding: u[text.selection.upperBound...], as: UTF16.self)
  }

  func after(_ edit: Pad.Edit?, _ text: Pad.Text) -> String { edit.map { w($0.applied(to: text)) } ?? "none" }

  // MARK: Marks

  @Test func aMarkGoesAroundTheSelectionTheWordOrStandsEmpty() {
    #expect(after(Pad.toggle(.bold, in: t("a [big] dog")), t("a [big] dog")) == "a **[big]** dog")
    #expect(after(Pad.toggle(.italic, in: t("a b|ig dog")), t("a b|ig dog")) == "a *b|ig* dog")
    #expect(after(Pad.toggle(.strike, in: t("a |")), t("a |")) == "a ~~|~~")
    #expect(after(Pad.toggle(.code, in: t("run [ls -l]")), t("run [ls -l]")) == "run `[ls -l]`")
    // Spaces at the selection's edges stay outside the marks, which hold only the words.
    #expect(after(Pad.toggle(.bold, in: t("a[ big ]dog")), t("a[ big ]dog")) == "a[ **big** ]dog")
  }

  @Test func aMarkPressedAgainIsTakenOffAndIsShownAsOn() {
    for marked in ["a **b|ig** dog", "a **[big]** dog", "a [**big**] dog", "a **|**"] {
      #expect(Pad.isOn(.bold, in: t(marked)), "\(marked)")
    }
    #expect(after(Pad.toggle(.bold, in: t("a **b|ig** dog")), t("a **b|ig** dog")) == "a b|ig dog")
    #expect(after(Pad.toggle(.bold, in: t("a [**big**] dog")), t("a [**big**] dog")) == "a [big] dog")
    #expect(after(Pad.toggle(.italic, in: t("an *it|* and **bold**")), t("an *it|* and **bold**")) == "an it| and **bold**")
    #expect(!Pad.isOn(.italic, in: t("a **b|ig** dog")), "bold is no italic")
    #expect(Pad.isOn(.italic, in: t("a ***b|ig*** dog")) && Pad.isOn(.bold, in: t("a ***b|ig*** dog")))
    #expect(!Pad.isOn(.bold, in: t("a b|ig dog")))
  }

  // MARK: Lines

  @Test func headingsAndBodyAreTheLinesKind() {
    #expect(after(Pad.heading(2, in: t("Pri|ces")), t("Pri|ces")) == "## Pri|ces")
    #expect(after(Pad.heading(1, in: t("## Pri|ces")), t("## Pri|ces")) == "# Pri|ces")
    #expect(after(Pad.heading(2, in: t("## Pri|ces")), t("## Pri|ces")) == "Pri|ces", "pressed again: body")
    #expect(after(Pad.heading(nil, in: t("### Pri|ces")), t("### Pri|ces")) == "Pri|ces")
    #expect(after(Pad.heading(3, in: t("[a\nb]")), t("[a\nb]")) == "[### a\n### b]")
    #expect(Pad.lineKind(in: t("#### x|")) == .heading(4))
    #expect(Pad.lineKind(in: t("x|")) == .body)
    #expect(Pad.lineKind(in: t("- [ ] x|")) == .body)
  }

  @Test func listsWorkOnEveryLineSelectedAndNumbersCountOn() {
    #expect(after(Pad.list(.bullet, in: t("[a\nb]")), t("[a\nb]")) == "[- a\n- b]")
    #expect(after(Pad.list(.numbered, in: t("[a\nb\nc]")), t("[a\nb\nc]")) == "[1. a\n2. b\n3. c]")
    #expect(after(Pad.list(.task, in: t("a|")), t("a|")) == "- [ ] a|")
    // One kind to another replaces its marks; the same kind again takes them off.
    #expect(after(Pad.list(.numbered, in: t("[- a\n- b]")), t("[- a\n- b]")) == "[1. a\n2. b]")
    #expect(after(Pad.list(.bullet, in: t("[- a\n- b]")), t("[- a\n- b]")) == "[a\nb]")
    #expect(after(Pad.list(.bullet, in: t("- [x] do|ne")), t("- [x] do|ne")) == "- do|ne")
    // Counting on from the item above.
    #expect(after(Pad.list(.numbered, in: t("1. a\n2. b\nc|")), t("1. a\n2. b\nc|")) == "1. a\n2. b\n3. c|")
    // A blank line among several selected is left as it is.
    #expect(after(Pad.list(.bullet, in: t("[a\n\nb]")), t("[a\n\nb]")) == "[- a\n\n- b]")
    #expect(Pad.listKind(in: t("[1. a\n2. b]")) == .numbered)
    #expect(Pad.listKind(in: t("[1. a\nb]")) == nil)
    #expect(Pad.listKind(in: t("- [ ] x|")) == .task)
  }

  @Test func aQuoteGoesOnEveryLineAndComesOffAgain() {
    #expect(after(Pad.quote(in: t("[a\nb]")), t("[a\nb]")) == "[> a\n> b]")
    #expect(after(Pad.quote(in: t("> a|")), t("> a|")) == "a|")
    #expect(Pad.isQuote(in: t("> a|")))
  }

  @Test func indentAndOutdentFollowTheItemAbove() {
    #expect(after(Pad.indent(in: t("- a\n- b|")), t("- a\n- b|")) == "- a\n  - b|")
    #expect(after(Pad.indent(in: t("1. a\n1. b|")), t("1. a\n1. b|")) == "1. a\n   1. b|", "under a number, as far in as its words")
    #expect(after(Pad.outdent(in: t("- a\n  - b|")), t("- a\n  - b|")) == "- a\n- b|")
    #expect(Pad.outdent(in: t("- a|")) == nil, "at the margin")
    #expect(after(Pad.indent(in: t("[- a\n- b]")), t("[- a\n- b]")) == "[  - a\n  - b]")
  }

  // MARK: Return

  @Test func returnInAListStartsTheNextItemAndInAnEmptyOneEndsIt() {
    #expect(after(Pad.newline(in: t("- a|")), t("- a|")) == "- a\n- |")
    #expect(after(Pad.newline(in: t("- [x] a|")), t("- [x] a|")) == "- [x] a\n- [ ] |", "a task unticked")
    #expect(after(Pad.newline(in: t("1. a|\n2. b")), t("1. a|\n2. b")) == "1. a\n2. |\n3. b", "the numbers below count on")
    #expect(after(Pad.newline(in: t("- a\n- |")), t("- a\n- |")) == "- a\n\n|", "a blank line, else the next words join the item")
    #expect(after(Pad.newline(in: t("  - a\n  - |")), t("  - a\n  - |")) == "  - a\n\n|")
    #expect(after(Pad.newline(in: t("a|b")), t("a|b")) == "a\n|b")
    #expect(after(Pad.newline(in: t("- a|b")), t("- a|b")) == "- a\n- |b")
  }

  // MARK: Link

  @Test func aLinksWordsAreTheSelectionAndTheCursorGoesWhereTheAddressBelongs() {
    #expect(after(Pad.link(in: t("see [the site]")), t("see [the site]")) == "see [the site](|)")
    #expect(after(Pad.link(in: t("see [https://example.org]")), t("see [https://example.org]")) == "see [|](https://example.org)")
    #expect(after(Pad.link(in: t("see si|te")), t("see si|te")) == "see [site](|)")
    #expect(after(Pad.link(in: t("see |")), t("see |")) == "see [|]()")
    #expect(Pad.isLink(in: t("a [si|te](x) b")))
    #expect(after(Pad.link(in: t("a [si|te](https://x.org) b")), t("a [si|te](https://x.org) b")) == "a si|te b", "pressed again: the words alone")
  }

  // MARK: Editing

  @Test func backspaceTakesAWholeLetter() {
    #expect(after(Pad.backspace(in: t("ab|")), t("ab|")) == "a|")
    #expect(after(Pad.backspace(in: t("a👍🏽|")), t("a👍🏽|")) == "a|")
    #expect(after(Pad.backspace(in: t("ae\u{301}|")), t("ae\u{301}|")) == "a|")
    #expect(after(Pad.backspace(in: t("a👨‍👩‍👧|b")), t("a👨‍👩‍👧|b")) == "a|b")
    #expect(after(Pad.backspace(in: t("a[bc]d")), t("a[bc]d")) == "a|d")
    #expect(Pad.backspace(in: t("|ab")) == nil)
  }

  @Test func linesAreDeletedMovedAndSelected() {
    #expect(after(Pad.deleteLines(in: t("a\nb|\nc")), t("a\nb|\nc")) == "a\n|c")
    #expect(after(Pad.deleteLines(in: t("a\nb|")), t("a\nb|")) == "a|")
    #expect(after(Pad.moveLines(up: true, in: t("a\nb|\nc")), t("a\nb|\nc")) == "b|\na\nc")
    #expect(after(Pad.moveLines(up: false, in: t("a\n[b\nc]\nd")), t("a\n[b\nc]\nd")) == "a\nd\n[b\nc]")
    #expect(Pad.moveLines(up: true, in: t("a|\nb")) == nil, "the first line goes no higher")
    #expect(Pad.moveLines(up: false, in: t("a\nb|")) == nil)
    var text = t("one t|wo\nthree")
    text.selection = Pad.selectMore(in: text)
    #expect(w(text) == "one [two]\nthree")
    text.selection = Pad.selectMore(in: text)
    #expect(w(text) == "[one two]\nthree")
    text.selection = Pad.selectMore(in: text)
    #expect(w(text) == "[one two\nthree]")
  }

  @Test func aBlockOfCodeAndARule() {
    #expect(after(Pad.codeBlock(in: t("[a\nb]")), t("[a\nb]")) == "```\n[a\nb]\n```")
    #expect(after(Pad.codeBlock(in: t("```\n[a\nb]\n```")), t("```\n[a\nb]\n```")) == "[a\nb]")
    #expect(after(Pad.codeBlock(in: t("|")), t("|")) == "```\n|\n```")
    #expect(Pad.isCodeBlock(in: t("```\na|\n```")))
    #expect(after(Pad.rule(in: t("a|")), t("a|")) == "a\n\n---\n|")
    #expect(after(Pad.rule(in: t("|")), t("|")) == "---\n|")
  }

  // MARK: Properties

  /// Texts of words, emoji, combining marks, lists and blank lines, with a selection on letters.
  static func random(_ g: inout some RandomNumberGenerator) -> Pad.Text {
    let pieces = ["word", "two", "👍🏽", "e\u{301}", "👨‍👩‍👧", "- ", "1. ", "> ", " ", "\n", "日本", "**", "x"]
    let s = (0..<Int.random(in: 0...12, using: &g)).map { _ in pieces.randomElement(using: &g)! }.joined()
    let bounds = Array(s.indices.map { $0.utf16Offset(in: s) }) + [s.utf16.count]
    let a = bounds.randomElement(using: &g)!, b = bounds.randomElement(using: &g)!
    return Pad.Text(s, selection: min(a, b)..<max(a, b))
  }

  /// Every edit begins, ends and leaves its selection between letters, never inside one.
  func whole(_ edit: Pad.Edit?, _ text: Pad.Text) -> Bool {
    guard let edit else { return true }
    let old = Set(text.string.indices.map { $0.utf16Offset(in: text.string) } + [text.string.utf16.count])
    let new = edit.applied(to: text)
    let now = Set(new.string.indices.map { $0.utf16Offset(in: new.string) } + [new.string.utf16.count])
    return old.contains(edit.range.lowerBound) && old.contains(edit.range.upperBound)
      && now.contains(new.selection.lowerBound) && now.contains(new.selection.upperBound)
  }

  /// Whether an edge of the selection stands in a line's own marks (its indent, `- `, `> `): the
  /// pad puts it at the line's words, and pressed again cannot know it stood in them.
  func inMarks(_ text: Pad.Text) -> Bool {
    let lines = Pad.rows(of: text.string)
    func inside(_ o: Int, lower: Bool) -> Bool {
      let line = lines[Pad.index(of: o, in: lines)]
      let prefix = Pad.parse(line.text).prefix.utf16.count
      guard prefix > 0 else { return false }
      if o == line.start { return !(lower && !text.selection.isEmpty) }
      return o < line.start + prefix
    }
    return inside(text.selection.lowerBound, lower: true) || inside(text.selection.upperBound, lower: false)
  }

  @Test func onAndOffAgainGivesTheSameTextAndSelection() {
    var g = SystemRandomNumberGenerator()
    for _ in 0..<3000 {
      let text = Self.random(&g)
      // A text with marks of its own may be read otherwise once one more stands in it.
      guard !text.string.contains("*") && !text.string.contains("`") && !text.string.contains("~"), !inMarks(text) else { continue }
      // Only blanks selected: the mark stands empty at its end, a cursor, which the next press keeps.
      if !text.selection.isEmpty && Pad.parts(of: text.selection, in: text.string).isEmpty { continue }
      for mark in [Pad.Mark.bold, .italic, .strike, .code] {
        let on = Pad.toggle(mark, in: text).applied(to: text)
        #expect(Pad.isOn(mark, in: on), "\(mark) on in \(w(on).debugDescription)")
        let off = Pad.toggle(mark, in: on).applied(to: on)
        #expect(off == text, "\(mark): \(w(text).debugDescription) → \(w(on).debugDescription) → \(w(off).debugDescription)")
      }
      for kind in [Pad.ListKind.bullet, .numbered, .task] where Pad.listKind(in: text) == nil && !text.string.contains("- ") && !text.string.contains("1. ") {
        let on = Pad.list(kind, in: text).applied(to: text)
        let off = Pad.list(kind, in: on).applied(to: on)
        #expect(off == text, "\(kind): \(w(text).debugDescription) → \(w(on).debugDescription) → \(w(off).debugDescription)")
      }
      if !text.string.contains(">") {
        let on = Pad.quote(in: text).applied(to: text)
        #expect(Pad.quote(in: on).applied(to: on) == text, "quote: \(w(text).debugDescription)")
      }
    }
  }

  @Test func aLineUpThenDownAgainGivesTheSameTextAndSelection() {
    var g = SystemRandomNumberGenerator()
    for _ in 0..<3000 {
      let text = Self.random(&g)
      guard let up = Pad.moveLines(up: true, in: text) else { continue }
      let moved = up.applied(to: text)
      let back = Pad.moveLines(up: false, in: moved)
      #expect(back?.applied(to: moved) == text, "\(w(text).debugDescription) → \(w(moved).debugDescription)")
    }
  }

  @Test func nothingEverCutsALetter() {
    var g = SystemRandomNumberGenerator()
    for _ in 0..<3000 {
      let text = Self.random(&g)
      var edits: [Pad.Edit?] = [Pad.Mark.bold, .italic, .strike, .code].map { Pad.toggle($0, in: text) }
      edits += [Pad.ListKind.bullet, .numbered, .task].map { Pad.list($0, in: text) }
      edits += [1, 2, 3, 4, 5, nil].map { Pad.heading($0, in: text) }
      edits += [Pad.quote(in: text), Pad.indent(in: text), Pad.outdent(in: text), Pad.newline(in: text), Pad.link(in: text), Pad.backspace(in: text),
                Pad.deleteLines(in: text), Pad.moveLines(up: true, in: text), Pad.moveLines(up: false, in: text), Pad.codeBlock(in: text), Pad.rule(in: text)]
      for edit in edits { #expect(whole(edit, text), "\(w(text).debugDescription): \(String(describing: edit))") }
      let more = Pad.selectMore(in: text)
      let at = Set(text.string.indices.map { $0.utf16Offset(in: text.string) } + [text.string.utf16.count])
      #expect(at.contains(more.lowerBound) && at.contains(more.upperBound))
    }
  }
}

/// What the core makes of the pad's text: each key's mark read on a card as the canvas draws it
/// (the live picture's text items, as PainterTests read the display list's).
@Suite(.serialized) struct MarkdownPadReadTests {
  typealias Pad = MarkdownPad

  /// The text items of Ad Network's card text, its description being `text`.
  func drawn(_ text: String) async throws -> [[String: Any]] {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.change("edit_box", Arguments(["box_id": "AdNetwork", "description": text]))
    _ = try await session.keepPicture()
    let answer = try await session.piecesAnswer(zoom: nil)
    let top = try JSONSerialization.jsonObject(with: answer) as! [String: Any]
    var found: [[String: Any]] = []
    // The card's text is its group of the part `text`.
    func walk(_ items: [[String: Any]], inText: Bool) {
      for item in items {
        if inText { found.append(item) }
        if let inner = item["items"] as? [[String: Any]] { walk(inner, inText: inText || item["part"] as? String == "text") }
      }
    }
    for piece in top["pieces"] as! [[String: Any]] where piece["thing"] as? String == "AdNetwork" && piece["of"] as? String != "line" {
      walk(piece["items"] as! [[String: Any]], inText: false)
    }
    return found
  }

  func run(_ words: String, in items: [[String: Any]]) -> [String: Any]? { items.first { $0["text"] as? String == words } }
  func font(_ item: [String: Any]?) -> (family: String, weight: Double, size: Double)? {
    guard let f = item?["font"] as? [String: Any] else { return nil }
    return (f["family"] as? String ?? "sans", (f["weight"] as? NSNumber)?.doubleValue ?? 400, (f["size"] as? NSNumber)?.doubleValue ?? 0)
  }

  /// The pad's edit of `marked` (`|` the cursor, `[…]` a selection), as text.
  func pad(_ marked: String, _ key: (Pad.Text) -> Pad.Edit?) -> String {
    let text = MarkdownPadTests().t(marked)
    return key(text)!.applied(to: text).string
  }

  @Test func eachMarkIsReadAsItsKeySays() async throws {
    let bold = try await drawn(pad("a [big] dog", { Pad.toggle(.bold, in: $0) }))
    #expect(font(run("big", in: bold))?.weight == 700)
    let italic = try await drawn(pad("a [big] dog", { Pad.toggle(.italic, in: $0) }))
    #expect(run("big", in: italic)?["italic"] as? Bool == true)
    let strike = try await drawn(pad("a [big] dog", { Pad.toggle(.strike, in: $0) }))
    #expect(run("big", in: strike)?["struck"] as? Bool == true)
    let code = try await drawn(pad("a [big] dog", { Pad.toggle(.code, in: $0) }))
    #expect(font(run("big", in: code))?.family == "mono")
    let plain = try await drawn("a big dog")
    #expect(font(run("a big dog", in: plain))?.weight == 400 && run("a big dog", in: plain)?["italic"] == nil, "unmarked: one run, plain")
  }

  @Test func eachHeadingIsReadAsItsLevelAndBodyAsText() async throws {
    for (level, size) in [(1, 14.0), (2, 13.0), (3, 12.0), (4, 11.0), (5, 11.0)] {
      let items = try await drawn(pad("Pri|ces", { Pad.heading(level, in: $0) }))
      let said = font(run("Prices", in: items))
      #expect(said?.weight == 600 && said?.size == size, "H\(level): \(String(describing: said))")
    }
    let body = try await drawn(pad("## Pri|ces", { Pad.heading(nil, in: $0) }))
    #expect(font(run("Prices", in: body))?.weight == 400)
  }

  @Test func listsQuotesCodeAndRulesAreReadAsTheirKeysSay() async throws {
    let bullets = try await drawn(pad("[a\nb]", { Pad.list(.bullet, in: $0) }))
    #expect(bullets.filter { $0["type"] as? String == "circle" }.count == 2, "two bullets")
    let numbers = try await drawn(pad("[a\nb]", { Pad.list(.numbered, in: $0) }))
    #expect(run("1.", in: numbers) != nil && run("2.", in: numbers) != nil)
    let tasks = try await drawn(pad("[a\nb]", { Pad.list(.task, in: $0) }))
    #expect(tasks.filter { $0["type"] as? String == "rect" && ($0["width"] as? NSNumber)?.doubleValue == 9 }.count == 2, "two boxes")
    let ended = try await drawn(pad("- a\n- |", { Pad.newline(in: $0) }) + "b")
    #expect(ended.filter { $0["type"] as? String == "circle" }.count == 1 && run("b", in: ended) != nil, "return in an empty item: the list ended, b a paragraph")
    let next = try await drawn(pad("- a|", { Pad.newline(in: $0) }) + "b")
    #expect(next.filter { $0["type"] as? String == "circle" }.count == 2 && run("b", in: next) != nil, "return: the next item")
    let nested = try await drawn(pad("- a\n- b|", { Pad.indent(in: $0) }))
    let dots = nested.filter { $0["type"] as? String == "circle" }.compactMap { ($0["cx"] as? NSNumber)?.doubleValue }
    #expect(dots.count == 2 && dots[1] > dots[0], "indented: the second bullet further in: \(dots)")
    let quote = try await drawn(pad("a|", { Pad.quote(in: $0) }))
    #expect(run("a", in: quote)?["italic"] as? Bool == true && quote.contains { $0["type"] as? String == "rect" && ($0["width"] as? NSNumber)?.doubleValue == 2 })
    let block = try await drawn(pad("[a]", { Pad.codeBlock(in: $0) }))
    #expect(font(run("a", in: block))?.family == "mono" && run("a", in: block)?["keepSpaces"] as? Bool == true)
    let rule = try await drawn(pad("a|", { Pad.rule(in: $0) }) + "b")
    #expect(rule.contains { $0["type"] as? String == "rect" && ($0["height"] as? NSNumber)?.doubleValue == 1 }, "a rule")
    #expect(run("a", in: rule) != nil && run("b", in: rule) != nil, "a paragraph, not a heading over a line")
    #expect(font(run("a", in: rule))?.weight == 400)
  }

  @Test func aLinkIsReadAsALink() async throws {
    let link = try await drawn(pad("see [the site]", { Pad.link(in: $0) }).replacingOccurrences(of: "()", with: "(https://example.org)"))
    #expect(link.contains { ($0["text"] as? String)?.contains("site") == true && $0["links"] != nil })
  }
}
