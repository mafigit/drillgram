import DrillgramKit
import SwiftUI
import UIKit

/// A field of lines of Markdown (#122): a text view whose bar over the keyboard holds Undo, Redo,
/// Link, "Aa" and "+ lines", the last two putting the pad in the keyboard's place. What each key
/// does is `MarkdownPad`'s (DrillgramKit); every edit goes through `UITextInput`, so undo,
/// autocorrect and the field's own reader see it as typing.
struct MarkdownField: UIViewRepresentable {
  let title: String
  @Binding var text: String
  @Binding var focused: Bool
  /// Once it has the keys, its words selected to type over; then false.
  @Binding var selectAll: Bool
  var fixed = false

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  func makeUIView(context: Context) -> PadTextView {
    let view = PadTextView()
    view.delegate = context.coordinator
    view.text = text
    view.title = title
    view.onFocus = { now in
      if focused != now { focused = now }
    }
    return view
  }

  func updateUIView(_ view: PadTextView, context: Context) {
    context.coordinator.field = self
    if view.text != text, !view.isFirstResponder { view.text = text; view.textChanged() }
    view.isEditable = !fixed
    view.textColor = fixed ? .secondaryLabel : .label
    if focused, !view.isFirstResponder, !fixed {
      DispatchQueue.main.async {
        view.becomeFirstResponder()
        if selectAll { view.selectedRange = NSRange(location: 0, length: (view.text as NSString).length); selectAll = false }
      }
    } else if !focused, view.isFirstResponder {
      DispatchQueue.main.async { view.resignFirstResponder() }
    }
  }

  /// From one line to eight, then it scrolls.
  func sizeThatFits(_ proposal: ProposedViewSize, uiView: PadTextView, context: Context) -> CGSize? {
    let width = proposal.width ?? uiView.bounds.width
    guard width > 0 else { return nil }
    let fits = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
    let line = (uiView.font ?? .preferredFont(forTextStyle: .body)).lineHeight
    let most = ceil(line * 8 + uiView.textContainerInset.top + uiView.textContainerInset.bottom)
    let scrolls = fits > most
    if uiView.isScrollEnabled != scrolls { DispatchQueue.main.async { uiView.isScrollEnabled = scrolls } }
    return CGSize(width: width, height: min(fits, most))
  }

  final class Coordinator: NSObject, UITextViewDelegate {
    var field: MarkdownField
    init(_ field: MarkdownField) { self.field = field }

    func textViewDidChange(_ view: UITextView) {
      if field.text != view.text { field.text = view.text }
      (view as? PadTextView)?.textChanged()
    }

    func textViewDidChangeSelection(_ view: UITextView) { (view as? PadTextView)?.textChanged() }

    func textViewDidBeginEditing(_ view: UITextView) { (view as? PadTextView)?.onFocus(true) }

    func textViewDidEndEditing(_ view: UITextView) {
      if field.text != view.text { field.text = view.text }
      (view as? PadTextView)?.onFocus(false)
    }

    /// Return of the keyboard as the pad's: the next item of a list, or its end.
    func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText said: String) -> Bool {
      guard said == "\n", let pad = view as? PadTextView else { return true }
      let text = MarkdownPad.Text(view.text, selection: range.location..<range.location + range.length)
      let edit = MarkdownPad.newline(in: text)
      guard edit.replacement != "\n" || edit.range != text.selection else { return true }
      // At once: letters typed right after it come after it.
      pad.apply(edit)
      return false
    }
  }
}

/// What the bar and the pad read: the text and its selection, what can be undone, which page is
/// in the keyboard's place (none: the keyboard).
@Observable @MainActor final class PadState {
  var text = MarkdownPad.Text("", selection: 0..<0)
  var page: Int?
  var canUndo = false
  var canRedo = false
  /// How tall the keyboard was, upright and on its side: the pad takes its place.
  /// The size of a key's sign: the text's, at most 28 points, so that it stays inside its key.
  static var glyph: CGFloat { min(UIFontMetrics(forTextStyle: .body).scaledValue(for: 20), 28) }

  /// How wide and tall the window is: the keys grow with the text only as far as a row still fits
  /// across, and the four rows of a page in the pad.
  var width: CGFloat = 390
  var tall: CGFloat = 844
  /// The window's room at its foot (the home indicator's), inside the pad.
  var foot: CGFloat = 0
  /// A key's side for `units` keys and `fixed` points of gaps and margins across: as large as the
  /// text asks (`scaled`), no larger than the row has room for, nor than four rows have in the
  /// keyboard's height or half the window, never under 44 points.
  func side(_ scaled: CGFloat, units: CGFloat, fixed: CGFloat) -> CGFloat {
    let room = max(keyboard(wide: width > tall), tall / 2)
    return max(44, min(scaled, 64, (width - fixed) / units, (room - PadState.around - foot) / 4))
  }
  /// What a page takes besides its four rows of keys: its gaps and margins, the dots under it.
  static let around: CGFloat = 3 * 8 + 20 + 17 + 4
  var heights: [Bool: CGFloat] = [false: UIDevice.current.userInterfaceIdiom == .pad ? 320 : 260, true: UIDevice.current.userInterfaceIdiom == .pad ? 400 : 190]
  func keyboard(wide: Bool) -> CGFloat { heights[wide] ?? 260 }
  /// The pad's height: the keyboard's, or more where four rows of the keys the text asks for need
  /// it, so that none is cut off.
  func height(wide: Bool) -> CGFloat {
    let scaled = UIFontMetrics(forTextStyle: .body).scaledValue(for: 44)
    let side = max(self.side(scaled, units: PadPageOne.units, fixed: PadPageOne.fixed), self.side(scaled, units: PadPageTwo.units, fixed: PadPageTwo.fixed))
    return max(keyboard(wide: wide), (4 * side + PadState.around + foot).rounded(.up))
  }
}

/// The text view of a Markdown field: the bar over the keyboard, the pad in its place.
final class PadTextView: UITextView {
  let state = PadState()
  var title = "" {
    didSet {
      accessibilityIdentifier = title
      accessibilityLabel = title
    }
  }
  var onFocus: (Bool) -> Void = { _ in }
  private let prompt = UILabel()
  private var bar: UIView?
  private var pad: PadInputView?
  private var keyboardShortcuts: ([UIBarButtonItemGroup], [UIBarButtonItemGroup])?

  init() {
    super.init(frame: .zero, textContainer: nil)
    font = .preferredFont(forTextStyle: .body)
    adjustsFontForContentSizeCategory = true
    backgroundColor = .clear
    isScrollEnabled = false
    textContainerInset = UIEdgeInsets(top: 4, left: 0, bottom: 4, right: 0)
    textContainer.lineFragmentPadding = 0
    setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    prompt.text = "None"
    prompt.font = font
    prompt.adjustsFontForContentSizeCategory = true
    prompt.textColor = .placeholderText
    prompt.isAccessibilityElement = false
    addSubview(prompt)
    let bar = PadBarHost(state: state, view: self)
    inputAccessoryView = bar
    self.bar = bar
    NotificationCenter.default.addObserver(self, selector: #selector(keyboardWillChange(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
  }

  required init?(coder: NSCoder) { fatalError("not from a storyboard") }

  private var wasWide: Bool?

  override func layoutSubviews() {
    super.layoutSubviews()
    if let width = window?.bounds.width, state.width != width { state.width = width }
    if let tall = window?.bounds.height, state.tall != tall { state.tall = tall }
    if let foot = window?.safeAreaInsets.bottom, state.foot != foot { state.foot = foot }
    // Turned with the pad up: as tall as the keyboard is that way, once.
    if window != nil, wasWide != wide {
      wasWide = wide
      if state.page != nil, let pad {
        pad.fit(state.height(wide: wide))
        DispatchQueue.main.async { self.reloadInputViews() }
      }
    }
    prompt.frame = CGRect(x: textContainerInset.left, y: textContainerInset.top, width: bounds.width, height: prompt.intrinsicContentSize.height)
  }

  /// The keyboard's height without the bar, while it is the keyboard: the pad's height.
  @objc private func keyboardWillChange(_ note: Notification) {
    guard isFirstResponder, state.page == nil, let end = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue else { return }
    let tall = end.height - (inputAccessoryView?.bounds.height ?? 0)
    if tall > 120 { state.heights[wide] = tall }
  }

  /// Whether the window lies on its side.
  var wide: Bool { (window?.bounds.width ?? 0) > (window?.bounds.height ?? 1) }

  func textChanged() {
    prompt.isHidden = !text.isEmpty
    let range = selectedRange
    state.text = MarkdownPad.Text(text, selection: range.location..<range.location + range.length)
    state.canUndo = undoManager?.canUndo ?? false
    state.canRedo = undoManager?.canRedo ?? false
  }

  // MARK: The pad in the keyboard's place

  /// Page 1 ("Aa") or 2 ("+ lines") in the keyboard's place; the same again, or nil, the keyboard.
  func show(page: Int?) {
    let now = page == state.page ? nil : page
    state.page = now
    if let now {
      let pad = self.pad ?? PadInputView(state: state, view: self)
      self.pad = pad
      pad.fit(state.height(wide: wide))
      inputView = pad
    } else {
      inputView = nil
    }
    // The iPad's bar of shortcuts over the keyboard would stand over the pad: the bar above has Undo.
    let shortcuts = now == nil ? keyboardShortcuts : ([], [])
    if now != nil, keyboardShortcuts == nil { keyboardShortcuts = (inputAssistantItem.leadingBarButtonGroups, inputAssistantItem.trailingBarButtonGroups) }
    if let (leading, trailing) = shortcuts {
      inputAssistantItem.leadingBarButtonGroups = leading
      inputAssistantItem.trailingBarButtonGroups = trailing
    }
    reloadInputViews()
    // The keys are the field's still: told again, as the keyboard comes back in the pad's place.
    UIAccessibility.post(notification: .layoutChanged, argument: self)
  }

  override func resignFirstResponder() -> Bool {
    let done = super.resignFirstResponder()
    if done, state.page != nil { show(page: state.page) }
    return done
  }

  // MARK: Edits

  /// One edit of the pad's rules, through `UITextInput`: one step of undo.
  func apply(_ edit: MarkdownPad.Edit?) {
    UIDevice.current.playInputClick()
    guard let edit, let range = textRange(edit.range) else { return }
    undoManager?.beginUndoGrouping()
    replace(range, withText: edit.replacement)
    undoManager?.endUndoGrouping()
    select(edit.selection)
    delegate?.textViewDidChange?(self)
  }

  func select(_ range: Range<Int>) {
    let most = (text as NSString).length
    selectedRange = NSRange(location: min(range.lowerBound, most), length: min(range.count, most - min(range.lowerBound, most)))
    textChanged()
  }

  private func textRange(_ range: Range<Int>) -> UITextRange? {
    guard let start = position(from: beginningOfDocument, offset: range.lowerBound), let end = position(from: beginningOfDocument, offset: range.upperBound) else { return nil }
    return textRange(from: start, to: end)
  }

  func press(_ key: PadKey) {
    let now = state.text
    switch key {
    case .undo: UIDevice.current.playInputClick(); undoManager?.undo(); delegate?.textViewDidChange?(self)
    case .redo: UIDevice.current.playInputClick(); undoManager?.redo(); delegate?.textViewDidChange?(self)
    case .mark(let mark): apply(MarkdownPad.toggle(mark, in: now))
    case .heading(let level): apply(MarkdownPad.heading(level, in: now))
    case .list(let kind): apply(MarkdownPad.list(kind, in: now))
    case .quote: apply(MarkdownPad.quote(in: now))
    case .indent: apply(MarkdownPad.indent(in: now))
    case .outdent: apply(MarkdownPad.outdent(in: now))
    case .link: apply(MarkdownPad.link(in: now))
    case .backspace: apply(MarkdownPad.backspace(in: now))
    case .newline: apply(MarkdownPad.newline(in: now))
    case .codeBlock: apply(MarkdownPad.codeBlock(in: now))
    case .rule: apply(MarkdownPad.rule(in: now))
    case .table: break
    case .deleteLines: apply(MarkdownPad.deleteLines(in: now))
    case .moveUp: apply(MarkdownPad.moveLines(up: true, in: now))
    case .moveDown: apply(MarkdownPad.moveLines(up: false, in: now))
    case .selectMore: UIDevice.current.playInputClick(); select(MarkdownPad.selectMore(in: now))
    case .cursor(let way): UIDevice.current.playInputClick(); move(way)
    }
  }

  /// The cursor a letter left or right, a line up or down as the lines are seen.
  private func move(_ way: UITextLayoutDirection) {
    guard let range = selectedTextRange else { return }
    if !range.isEmpty, way == .left || way == .right {
      let at = way == .left ? range.start : range.end
      selectedTextRange = textRange(from: at, to: at)
    } else if let at = position(from: way == .left || way == .up ? range.start : range.end, in: way, offset: 1) {
      selectedTextRange = textRange(from: at, to: at)
    }
    textChanged()
  }

  /// Whether the key can do anything now: dimmed where it cannot.
  func can(_ key: PadKey) -> Bool {
    let now = state.text
    switch key {
    case .undo: return state.canUndo
    case .redo: return state.canRedo
    case .outdent: return MarkdownPad.outdent(in: now) != nil
    case .moveUp: return MarkdownPad.moveLines(up: true, in: now) != nil
    case .moveDown: return MarkdownPad.moveLines(up: false, in: now) != nil
    case .backspace: return MarkdownPad.backspace(in: now) != nil
    // The core does not size a card with a table on the iPad yet (`unported: the room of a table`).
    case .table: return false
    default: return true
    }
  }

  /// Whether the key's mark is where the cursor is: shown as on.
  func isOn(_ key: PadKey) -> Bool {
    let now = state.text
    switch key {
    case .mark(let mark): return MarkdownPad.isOn(mark, in: now)
    case .heading(let level): return MarkdownPad.lineKind(in: now) == (level.map { .heading($0) } ?? .body)
    case .list(let kind): return MarkdownPad.listKind(in: now) == kind
    case .quote: return MarkdownPad.isQuote(in: now)
    case .link: return MarkdownPad.isLink(in: now)
    case .codeBlock: return MarkdownPad.isCodeBlock(in: now)
    default: return false
    }
  }

  // MARK: A keyboard of its own

  override var keyCommands: [UIKeyCommand]? {
    [UIKeyCommand(title: "Bold", action: #selector(boldKey), input: "b", modifierFlags: .command),
     UIKeyCommand(title: "Italic", action: #selector(italicKey), input: "i", modifierFlags: .command),
     UIKeyCommand(title: "Link", action: #selector(linkKey), input: "k", modifierFlags: .command)]
  }

  @objc private func boldKey() { press(.mark(.bold)) }
  @objc private func italicKey() { press(.mark(.italic)) }
  @objc private func linkKey() { press(.link) }
}

/// A key of the bar or the pad.
enum PadKey: Hashable {
  case undo, redo, link, backspace, newline, quote, indent, outdent, codeBlock, rule, table, deleteLines, moveUp, moveDown, selectMore
  case mark(MarkdownPad.Mark)
  case heading(Int?)
  case list(MarkdownPad.ListKind)
  case cursor(UITextLayoutDirection)

  /// What VoiceOver says, and the journeys press ("pad: Bold").
  var name: String {
    switch self {
    case .undo: "Undo"
    case .redo: "Redo"
    case .link: "Link"
    case .backspace: "Delete"
    case .newline: "Return"
    case .quote: "Quote"
    case .indent: "Indent"
    case .outdent: "Outdent"
    case .codeBlock: "Code block"
    case .rule: "Rule"
    case .table: "Table"
    case .deleteLines: "Delete line"
    case .moveUp: "Line up"
    case .moveDown: "Line down"
    case .selectMore: "Select"
    case .mark(.bold): "Bold"
    case .mark(.italic): "Italic"
    case .mark(.strike): "Strikethrough"
    case .mark(.code): "Code"
    case .heading(nil): "Body"
    case .heading(let n?): "Heading \(n)"
    case .list(.bullet): "Bulleted list"
    case .list(.numbered): "Numbered list"
    case .list(.task): "Task list"
    case .cursor(.left): "Cursor left"
    case .cursor(.right): "Cursor right"
    case .cursor(.up): "Cursor up"
    case .cursor(.down): "Cursor down"
    case .cursor: "Cursor"
    }
  }

  var symbol: String? {
    switch self {
    case .undo: "arrow.uturn.backward"
    case .redo: "arrow.uturn.forward"
    case .link: "link"
    case .backspace: "delete.backward"
    case .newline: "return"
    case .quote: "text.quote"
    case .indent: "increase.indent"
    case .outdent: "decrease.indent"
    case .codeBlock: "curlybraces"
    case .rule: "minus"
    case .table: "tablecells"
    case .deleteLines: "trash"
    case .moveUp: "arrow.up"
    case .moveDown: "arrow.down"
    case .selectMore: "selection.pin.in.out"
    case .mark(.bold): "bold"
    case .mark(.italic): "italic"
    case .mark(.strike): "strikethrough"
    case .mark(.code): "chevron.left.forwardslash.chevron.right"
    case .list(.bullet): "list.bullet"
    case .list(.numbered): "list.number"
    case .list(.task): "checklist"
    case .cursor(.left): "chevron.left"
    case .cursor(.right): "chevron.right"
    case .cursor(.up): "chevron.up"
    case .cursor(.down): "chevron.down"
    default: nil
    }
  }

  /// Held, it goes on: backspace and the cursor.
  var repeats: Bool {
    switch self {
    case .backspace, .cursor: true
    default: false
    }
  }
}

// MARK: The bar over the keyboard

/// The bar, floating over the keyboard or the pad.
final class PadBarHost: UIInputView {
  // Frames, no constraints: turning, UIKit laid the constraints out on Core Animation's thread
  // and the app crashed (2026-12-24).
  init(state: PadState, view: PadTextView) {
    super.init(frame: CGRect(x: 0, y: 0, width: 320, height: 60), inputViewStyle: .default)
    backgroundColor = .clear
    autoresizingMask = [.flexibleWidth]
    let host = UIHostingController(rootView: PadBar(state: state, view: view))
    host.view.backgroundColor = .clear
    host.view.frame = bounds
    host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(host.view)
  }

  required init?(coder: NSCoder) { fatalError("not from a storyboard") }
}

struct PadBar: View {
  let state: PadState
  let view: PadTextView
  @ScaledMetric(relativeTo: .body) private var scaled: CGFloat = 44
  private var side: CGFloat { state.side(scaled, units: 6, fixed: 24 + 12 + 8 + 8 + 16) }

  var body: some View {
    HStack(spacing: 8) {
      HStack(spacing: 2) {
        key(.undo)
        key(.redo)
        key(.link)
        page(1, "Aa", label: "Text styles", symbol: nil)
        page(2, nil, label: "Blocks", symbol: "text.badge.plus")
      }
      .padding(.horizontal, 6)
      .background(.regularMaterial, in: Capsule())
      .overlay(Capsule().strokeBorder(.separator, lineWidth: 0.5))
      Spacer(minLength: 0)
      Button { _ = view.resignFirstResponder() } label: {
        Image(systemName: "checkmark").font(.system(size: PadState.glyph, weight: .semibold)).frame(width: side, height: side)
      }
      .buttonStyle(.plain)
      .foregroundStyle(.white)
      .background(Color.accentColor, in: Circle())
      .accessibilityLabel("Done")
      .accessibilityIdentifier("Done typing")
    }
    .padding(.horizontal, 12)
    .padding(.vertical, 6)
  }

  func key(_ key: PadKey) -> some View {
    Button { view.press(key) } label: {
      // As large as the key has room for: the text's size would outgrow it.
      Image(systemName: key.symbol ?? "questionmark").font(.system(size: PadState.glyph)).frame(width: side, height: side).contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .frame(width: side, height: side)
    .disabled(!view.can(key))
    .opacity(view.can(key) ? 1 : 0.35)
    .accessibilityLabel(key.name)
    .accessibilityIdentifier("pad: \(key.name)")
  }

  func page(_ number: Int, _ words: String?, label: String, symbol: String?) -> some View {
    let on = state.page == number
    return Button { view.show(page: number) } label: {
      Group {
        if let words { Text(words).font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.5) } else { Image(systemName: symbol ?? "plus").font(.system(size: PadState.glyph)) }
      }
      .frame(width: side, height: side)
      .background(on ? Color.accentColor.opacity(0.2) : .clear, in: Circle())
      .foregroundStyle(on ? Color.accentColor : .primary)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .frame(width: side, height: side)
    .accessibilityLabel(label)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier("pad: \(label)")
  }
}

// MARK: The pad

/// The pad in the keyboard's place: as tall as the keyboard was, two pages, the system's click.
final class PadInputView: UIInputView, UIInputViewAudioFeedback {
  private let host: UIHostingController<PadPages>
  private let state: PadState
  var enableInputClicksWhenVisible: Bool { true }


  init(state: PadState, view: PadTextView) {
    host = UIHostingController(rootView: PadPages(state: state, view: view))
    self.state = state
    super.init(frame: CGRect(x: 0, y: 0, width: 320, height: state.height(wide: false)), inputViewStyle: .keyboard)
    autoresizingMask = [.flexibleWidth]
    host.view.backgroundColor = .clear
    host.view.frame = bounds
    host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(host.view)
  }

  /// As tall as the keyboard was, kept so as it changes (turned on its side).
  func fit(_ height: CGFloat) {
    guard abs(frame.height - height) > 0.5 else { return }
    frame.size.height = height
  }

  required init?(coder: NSCoder) { fatalError("not from a storyboard") }
}

struct PadPages: View {
  let state: PadState
  let view: PadTextView

  var body: some View {
    let page = Binding(get: { state.page ?? 1 }, set: { if state.page != nil { state.page = $0 } })
    VStack(spacing: 4) {
      TabView(selection: page) {
        ScrollView { PadPageOne(state: state, view: view).padding(10) }.tag(1)
        ScrollView { PadPageTwo(state: state, view: view).padding(10) }.tag(2)
      }
      .tabViewStyle(.page(indexDisplayMode: .never))
      HStack(spacing: 8) {
        ForEach([1, 2], id: \.self) { n in
          Circle().fill(n == page.wrappedValue ? Color.primary : Color.secondary.opacity(0.4)).frame(width: 7, height: 7)
        }
      }
      .accessibilityElement()
      .accessibilityLabel("Page \(page.wrappedValue) of 2")
      .accessibilityIdentifier("pad: page")
      .padding(.bottom, 6)
    }
    // Its own ground: the keyboard's glass let the form behind show through the keys.
    .background(Color(.systemGroupedBackground))
  }
}

/// Keys standing in a rounded group with one outline.
struct KeyGroup<Content: View>: View {
  @ViewBuilder let content: Content
  var body: some View {
    HStack(spacing: 0) { content }
      .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
      .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color(.separator), lineWidth: 0.5))
  }
}

/// One key of the pad: its sign or words, filled where its mark is on, dimmed where it can do
/// nothing; held, backspace and the cursor go on.
struct PadKeyView: View {
  let key: PadKey
  let state: PadState
  let view: PadTextView
  var words: String? = nil
  var size: Font = .body
  var wide = false
  /// Its side, as the page has room for; `units` of it wide (a wide key: as wide as it may be).
  var side: CGFloat = 44
  var units: CGFloat = 1
  @State private var held: Task<Void, Never>?

  var body: some View {
    let on = view.isOn(key), can = view.can(key)
    _ = state.text
    return Group {
      if let words { Text(words).font(size.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.5) } else { Image(systemName: key.symbol ?? "questionmark").font(.system(size: PadState.glyph)) }
    }
    .padding(.horizontal, words == nil ? 0 : 4)
    .frame(minWidth: wide ? side : nil, idealWidth: side * units, maxWidth: wide ? .infinity : side * units, minHeight: side, maxHeight: side)
    .fixedSize(horizontal: !wide, vertical: true)
    .background(on ? Color.accentColor.opacity(0.22) : .clear, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    .foregroundStyle(on ? Color.accentColor : .primary)
    .opacity(can ? 1 : 0.35)
    .contentShape(Rectangle())
    .onTapGesture { if can, !key.repeats { view.press(key) } }
    .onLongPressGesture(minimumDuration: 0.35, maximumDistance: 30, perform: {}, onPressingChanged: { pressing in
      guard key.repeats, can else { return }
      held?.cancel()
      guard pressing else { held = nil; return }
      view.press(key)
      held = Task { @MainActor in
        try? await Task.sleep(for: .milliseconds(400))
        while !Task.isCancelled {
          view.press(key)
          try? await Task.sleep(for: .milliseconds(70))
        }
      }
    })
    .accessibilityElement()
    .accessibilityLabel(key.name)
    .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
    .accessibilityAction { if can { view.press(key) } }
    .accessibilityIdentifier("pad: \(key.name)")
    .disabled(!can)
  }
}

/// Page 1: headings and body, the marks, lists and indent, link and return.
struct PadPageOne: View {
  let state: PadState
  let view: PadTextView

  @ScaledMetric(relativeTo: .body) private var scaled: CGFloat = 44
  /// Its widest row: five headings and "Body", half as wide again, and their gaps.
  static let units: CGFloat = 6.5, fixed: CGFloat = 20 + 8 + 12
  private var side: CGFloat { state.side(scaled, units: Self.units, fixed: Self.fixed) }

  func k(_ key: PadKey, _ words: String? = nil, size: Font = .body, wide: Bool = false, units: CGFloat = 1) -> PadKeyView {
    PadKeyView(key: key, state: state, view: view, words: words, size: size, wide: wide, side: side, units: units)
  }

  var body: some View {
    VStack(spacing: 8) {
      HStack(spacing: 8) {
        KeyGroup {
          k(.heading(1), "H1", size: .title2)
          k(.heading(2), "H2", size: .title3)
          k(.heading(3), "H3", size: .headline)
          k(.heading(4), "H4", size: .subheadline)
          k(.heading(5), "H5", size: .footnote)
        }
        KeyGroup { k(.heading(nil), "Body", size: .subheadline, units: 1.5) }.clipShape(Capsule())
      }
      HStack(spacing: 8) {
        KeyGroup { k(.mark(.bold)); k(.mark(.italic)); k(.mark(.strike)); k(.mark(.code)) }
        Spacer(minLength: 0)
      }
      HStack(spacing: 8) {
        KeyGroup { k(.list(.bullet)); k(.list(.numbered)); k(.list(.task)) }
        KeyGroup { k(.outdent); k(.indent) }
        Spacer(minLength: 0)
        KeyGroup { k(.backspace) }
      }
      HStack(spacing: 8) {
        KeyGroup { k(.link) }
        Spacer(minLength: 0)
        KeyGroup { k(.newline, wide: true) }.frame(maxWidth: 160)
      }
    }
  }
}

/// Page 2: the line moved, lists and blocks, the cursor, the line deleted or selected.
struct PadPageTwo: View {
  let state: PadState
  let view: PadTextView

  @ScaledMetric(relativeTo: .body) private var scaled: CGFloat = 44
  /// Its widest row: two crosses and the blocks between, seven keys, and their gaps.
  static let units: CGFloat = 7, fixed: CGFloat = 20 + 20 + 16 + 12
  private var side: CGFloat { state.side(scaled, units: Self.units, fixed: Self.fixed) }

  func k(_ key: PadKey) -> PadKeyView { PadKeyView(key: key, state: state, view: view, side: side) }

  /// Four keys as a cross, one each way.
  func cross(_ up: PadKey, _ left: PadKey, _ right: PadKey, _ down: PadKey) -> some View {
    VStack(spacing: 2) {
      KeyGroup { k(up) }
      HStack(spacing: 2) {
        KeyGroup { k(left) }
        Color.clear.frame(width: 8, height: 8)
        KeyGroup { k(right) }
      }
      KeyGroup { k(down) }
    }
  }

  var body: some View {
    VStack(spacing: 8) {
      HStack(alignment: .top, spacing: 10) {
        cross(.moveUp, .outdent, .indent, .moveDown)
          .accessibilityElement(children: .contain)
          .accessibilityLabel("Move the line")
        VStack(spacing: 8) {
          KeyGroup { k(.list(.bullet)); k(.list(.numbered)); k(.list(.task)) }
          KeyGroup { k(.codeBlock); k(.rule) }
          KeyGroup { k(.quote); k(.table) }
        }
        cross(.cursor(.up), .cursor(.left), .cursor(.right), .cursor(.down))
          .accessibilityElement(children: .contain)
          .accessibilityLabel("Move the cursor")
      }
      HStack(spacing: 8) {
        KeyGroup { k(.deleteLines); k(.selectMore) }
        Spacer(minLength: 0)
        KeyGroup { k(.backspace); k(.newline) }
      }
    }
  }
}
