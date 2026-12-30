import CoreGraphics
import Foundation

/// Cards dragged by hand (#105, E2): what the web shows while cards are held and the one change
/// letting them go makes are the core's (`session_look`'s `drag` and `drop`, the web's
/// session/drag.ts); the app draws what it says and says nothing of its own.
extension Session {
  /// A place of the canvas, in its pixels.
  public struct Point: Decodable, Sendable, Equatable {
    public let x: Double
    public let y: Double
    public var cg: CGPoint { CGPoint(x: x, y: y) }
  }

  /// A box of the canvas, in its pixels.
  public struct Box: Decodable, Sendable, Equatable {
    public let x: Double
    public let y: Double
    public let width: Double
    public let height: Double
    public var cg: CGRect { CGRect(x: x, y: y, width: width, height: height) }
  }

  /// A line that shows cards are in line, or a gap as wide as another (`CanvasGuide`): at `at`
  /// across, from `from` to `to` along.
  public struct Guide: Decodable, Sendable, Equatable {
    public let upright: Bool
    public let at: Double
    public let from: Double
    public let to: Double
  }

  /// What is shown while cards are held (`CardsHeld`).
  public struct Held: Decodable, Sendable, Equatable {
    public struct Card: Decodable, Sendable, Equatable {
      public let card: String
      public let at: Point
    }
    public struct Group: Decodable, Sendable, Equatable {
      public let group: String
      public let box: Box
    }
    public struct Frames: Decodable, Sendable, Equatable {
      public let frame: Box?
      public let enclosing: Box?
      public let groups: [Group]
      enum Keys: String, CodingKey { case frame, enclosing, groups }
      init(frame: Box?, enclosing: Box?, groups: [Group]) { (self.frame, self.enclosing, self.groups) = (frame, enclosing, groups) }
      public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        frame = try c.decodeIfPresent(Box.self, forKey: .frame)
        enclosing = try c.decodeIfPresent(Box.self, forKey: .enclosing)
        groups = try c.decodeIfPresent([Group].self, forKey: .groups) ?? []
      }
    }
    /// Every card that goes with the hand and where it is shown: those dragged, then what is stuck on them.
    public let cards: [Card]
    /// Where the one card dragged would lie were it let go now; none for several.
    public let lands: Point?
    /// The card a sticky note would stick on.
    public let over: String?
    public let guides: [Guide]
    public let gaps: [Guide]
    public let frames: Frames
  }

  /// What letting cards go made (`CardsDropped`), and what stands around the view then.
  public struct Dropped: Sendable {
    public struct Glide: Decodable, Sendable, Equatable {
      public let card: String
      public let from: Point
      public let to: Point
    }
    /// The view changed by it: one step of the history.
    public let moved: Bool
    /// Why the cards go back to where they were, in the core's words.
    public let refused: String?
    /// The cards not shown where they lie then: from where to where each goes.
    public let glides: [Glide]
    public let shown: Shown
  }

  /// What the cards a hand on `card` moves show with the hand gone from `from` to `to` (canvas
  /// pixels), `selected` the cards selected then; none where the card stays put.
  public func drag(_ card: String, selected: [String], from: CGPoint, to: CGPoint) throws -> Held? {
    try select(selected)
    let answer = try look("drag", [("card", Core.text(card)), ("from", Self.point(from)), ("to", Self.point(to))])
    return try JSONDecoder().decode(Held?.self, from: answer)
  }

  /// The cards let go: the one change the core makes of it, with the clock (`drop`).
  public func drop(_ card: String, selected: [String], from: CGPoint, to: CGPoint) throws -> Dropped? {
    try select(selected)
    return try dropped(try look("drop", [("card", Core.text(card)), ("from", Self.point(from)), ("to", Self.point(to)), clock]))
  }

  /// The cards moved a step without a hand: Shift and an arrow key, VoiceOver's "Move left".
  public func drop(_ card: String, selected: [String], by: CGSize) throws -> Dropped? {
    try select(selected)
    return try dropped(try look("drop", [("card", Core.text(card)), ("by", Self.point(CGPoint(x: by.width, y: by.height))), clock]))
  }

  private var clock: (String, Data) { ("at", Core.text(ISO8601DateFormatter.withFractionalSeconds.string(from: Date()))) }

  private func dropped(_ answer: Data) throws -> Dropped? {
    struct Said: Decodable { let moved: Bool; let refused: String?; let glides: [Dropped.Glide] }
    guard let said = try JSONDecoder().decode(Said?.self, from: answer) else { return nil }
    return Dropped(moved: said.moved, refused: said.refused, glides: said.glides, shown: try shown())
  }

  /// A message or a state change, which a hand drags along its rows or its time (J107, J115).
  public struct Item: Sendable, Equatable {
    /// "message" or "stateChange".
    public let type: String
    public let id: String
    public init(type: String, id: String) { (self.type, self.id) = (type, id) }
    var json: Data { (try? JSONSerialization.data(withJSONObject: ["type": type, "id": id], options: .sortedKeys)) ?? Data() }
  }

  /// What a message or a state change in the hand shows (`ItemHeld`): how far it is drawn from where
  /// it stands, up or down over the rows or along the time; `press`, it moved so little that
  /// letting go is a press; `lands`, the row or the time letting go takes it to.
  public struct ItemHeld: Decodable, Sendable, Equatable {
    public let by: Point
    public let press: Bool?
    public let lands: Double?
  }

  /// What letting it go came to (`ItemDropped`): a press, the change made, or why none is made.
  public struct ItemDropped: Decodable, Sendable, Equatable {
    public let press: Bool?
    public let moved: Bool?
    public let refused: String?
  }

  /// The item taken at `from`, the hand now at `to` (the view's pixels); none where it cannot be
  /// dragged: not on the view open, or the diagram locked.
  public func dragItem(_ item: Item, from: CGPoint, to: CGPoint) throws -> ItemHeld? {
    try JSONDecoder().decode(ItemHeld?.self, from: try look("dragItem", [("item", item.json), ("from", Self.point(from)), ("to", Self.point(to))]))
  }

  /// The item let go at `to`: one step of the history, with the clock.
  public func dropItem(_ item: Item, from: CGPoint, to: CGPoint) throws -> ItemDropped? {
    try JSONDecoder().decode(ItemDropped?.self, from: try look("dropItem", [("item", item.json), ("from", Self.point(from)), ("to", Self.point(to)), clock]))
  }

  /// What an action on the cards selected is applied to (`session_look`'s `acts`, the web's
  /// `selectedGroupable`): those that can stand in a frame, and whether one of them stands in one.
  public struct Acts: Decodable, Sendable, Equatable {
    public let group: [String]
    public let grouped: Bool
    /// Why "Group" takes none of them, in the web's words (`noGroup`).
    public let noGroup: String?
  }

  public func acts(on card: String, selected: [String]) throws -> Acts {
    try select(selected)
    return try JSONDecoder().decode(Acts.self, from: try look("acts", [("card", Core.text(card))]))
  }

  /// What a selection does to the rest of the view (J22, `session_look`'s `focus`, the web's
  /// `focusOf`): the cards and the lines that fade, a perspective's cards among them, and the lines
  /// whose dots run.
  public struct Focus: Decodable, Sendable, Equatable {
    public let cards: [String]
    public let edges: [String]
    public let flowing: [String]
    public static let none = Focus(cards: [], edges: [], flowing: [])
  }

  /// The cards selected held by the session (`select`), and what that fades.
  public func focus(selected: [String]) throws -> Focus {
    try select(selected)
    return try JSONDecoder().decode(Focus.self, from: try look("focus", []))
  }

  /// What Delete does with what is selected (`session_look`'s `deletion`, the web's canvas/deletion.ts):
  /// the cards at once, after a question that says what goes with them, or some left off this view
  /// (a card from outside the box the view is of) and the rest deleted after; or the line.
  public enum Deletion: Equatable, Sendable {
    case remove([String])
    case ask(cards: [String], title: String, text: String)
    case leaveOff(cards: [String], rest: [String], title: String)
    case line(String)
  }

  /// Of these cards; `left`: those to be left off are, the rest is asked after. None where nothing
  /// of them is on the view, or while locked.
  public func deletion(cards: [String], left: Bool = false) throws -> Deletion? {
    try Self.deletion(try look("deletion", [("cards", try JSONSerialization.data(withJSONObject: cards)), ("left", Data("\(left)".utf8))]))
  }

  /// Of a line; none for one that stands for lines inside its cards.
  public func deletion(line: String) throws -> Deletion? {
    _ = try look("line", [("line", Core.text(line))])
    return try Self.deletion(try look("deletion", []))
  }

  static func deletion(_ answer: Data) throws -> Deletion? {
    guard let said = try JSONSerialization.jsonObject(with: answer, options: .fragmentsAllowed) as? [String: Any] else { return nil }
    let cards = said["cards"] as? [String] ?? [], title = said["title"] as? String ?? ""
    switch said["do"] as? String {
    case "remove": return .remove(cards)
    case "ask": return .ask(cards: cards, title: title, text: said["text"] as? String ?? "")
    case "leaveOff": return .leaveOff(cards: cards, rest: said["rest"] as? [String] ?? [], title: title)
    case "line": return (said["line"] as? String).map(Deletion.line)
    default: return nil
    }
  }

  /// What Delete deletes, in the title of its button (`deletionTitle`): these cards, else the line.
  public func deletionTitle(cards: [String]) throws -> String {
    try select(cards)
    return try JSONDecoder().decode(String.self, from: try look("deletionTitle", []))
  }

  public func deletionTitle(line: String) throws -> String {
    _ = try look("line", [("line", Core.text(line))])
    return try JSONDecoder().decode(String.self, from: try look("deletionTitle", []))
  }

  /// The cards selected on the open view, as the core's look holds them: a drag moves them.
  func select(_ cards: [String]) throws {
    _ = try look("select", [("cards", try JSONSerialization.data(withJSONObject: cards))])
  }

  /// What a line drawn from one card onto another makes on a flow (J13, `session_look`'s
  /// `connected`, the web's `lineDrawn`): the connection the next step goes along, `back` where it
  /// runs the other way; or why none, in the core's words. Nothing is changed.
  public struct StepPicked: Decodable, Sendable, Equatable {
    public struct Step: Decodable, Sendable, Equatable { public let connection: String; public let back: Bool }
    public let step: Step?
    public let refused: String?
  }

  public func stepPicked(from: String, onto: String) throws -> StepPicked {
    try JSONDecoder().decode(StepPicked.self, from: try look("connected", [("card", Core.text(from)), ("onto", Core.text(onto))]))
  }

  /// A line in the hand from a card's handle (J194, `LineHeld`): from the handle to the middle of
  /// the card that takes it, else to the hand; `left`, it has left its own card, given back at the
  /// next step; `makes` "line", "step" or "message", or `refused` in the core's words.
  public struct LineHeld: Decodable, Sendable, Equatable {
    public let from: Point
    public let to: Point
    public let left: Bool
    public let over: String?
    public let makes: String?
    public let refused: String?
  }

  /// None where no line starts at `card`: not shown, or locked. `to` in the canvas's pixels.
  public func lineHeld(_ card: String, to: CGPoint, left: Bool) throws -> LineHeld? {
    try JSONDecoder().decode(LineHeld?.self, from: try look("connect", [("card", Core.text(card)), ("to", Self.point(to)), ("left", Data("\(left)".utf8))]))
  }

  /// What letting the line go made (`LineDropped`): the line, one change with the clock; on a flow
  /// the connection a step goes along, nothing changed; or why none, in the core's words.
  public struct LineDropped: Decodable, Sendable, Equatable {
    public struct Message: Decodable, Sendable, Equatable { public let from: String; public let to: String }
    public let line: String?
    public let step: StepPicked.Step?
    public let message: Message?
    public let refused: String?
  }

  public func lineDropped(_ card: String, to: CGPoint, left: Bool) throws -> LineDropped {
    let answer = try look("connected", [("card", Core.text(card)), ("to", Self.point(to)), ("left", Data("\(left)".utf8)), clock])
    return try JSONDecoder().decode(LineDropped?.self, from: answer) ?? LineDropped(line: nil, step: nil, message: nil, refused: nil)
  }

  /// A key pressed on the canvas (J35), by the web's names ("n", "/", "ArrowUp", "Delete"), with
  /// what is held: `modified` Command or Control.
  public struct KeyPress: Sendable, Equatable {
    public let key: String
    public var modified = false, alt = false, shift = false
    public init(key: String, modified: Bool = false, alt: Bool = false, shift: Bool = false) {
      (self.key, self.modified, self.alt, self.shift) = (key, modified, alt, shift)
    }

    /// A letter or sign by the web's name (`KeyboardEvent.key`): what is typed (`typed`), Shift
    /// included, unless Command, Control or Option is held: then the key without its modifiers.
    public static func typed(_ typed: String, without bare: String, modified: Bool, alt: Bool) -> String {
      modified || alt ? bare : typed
    }
  }

  /// What a key does on the canvas (`session_look`'s `key`, the web's keyPressed): its deed's `do`
  /// ("duplicate", "group", "whyNoGroup", "addShape", "comment", "goUp" …), by the session's
  /// selection, lock and level; `past`: a past version is shown; `comments`: comments are offered.
  /// None where it does nothing. Nothing is changed: the client does the deed.
  public func keyDeed(_ press: KeyPress, past: Bool = false, comments: Bool = false) throws -> String? {
    let pressed = try JSONSerialization.data(withJSONObject: ["key": press.key, "mod": press.modified, "alt": press.alt, "shift": press.shift])
    let open = try JSONSerialization.data(withJSONObject: ["past": past, "comments": comments])
    struct Said: Decodable { struct Deed: Decodable { let `do`: String }; let deed: Deed? }
    return try JSONDecoder().decode(Said.self, from: try look("key", [("press", pressed), ("where", Data("{}".utf8)), ("open", open)])).deed?.do
  }

  /// A step of `session_look`, in the rounds of `text_layout`; `{unported}` and an error are thrown.
  func look(_ step: String, _ members: [(String, Data)]) throws -> Data {
    let answer = try Core.measured("session_look", [it, ("do", Core.text(step))] + members, measure: Core.measuredWith(Faces.bundled))
    if answer.first == UInt8(ascii: "{"), let said = try? Core.said(answer) {
      if let why = said["unported"] as? String { throw CoreError.unported(why) }
      if said["error"] != nil { throw CoreError(said) }
    }
    return answer
  }

  static func point(_ p: CGPoint) -> Data { Data(#"{"x":\#(Double(p.x)),"y":\#(Double(p.y))}"#.utf8) }
}

/// What a drag shows over the tiles, worked out of the core's answer alone: the outlines of the
/// cards where they are held, the landing, the guides, the gaps and the frames, in the canvas's
/// pixels.
public struct DragPicture: Equatable {
  public var outlines: [CGRect] = []
  public var landing: CGRect?
  /// The card a sticky note would stick on.
  public var over: CGRect?
  /// Each guide and each gap as a segment.
  public var guides: [(CGPoint, CGPoint)] = []
  public var gaps: [(CGPoint, CGPoint)] = []
  /// The frames around the cards where they are shown: the opened box's, the enclosure, the groups.
  public var frames: [CGRect] = []

  /// `cards` are the scene's frames: the core says where the held cards are, not how large.
  public init(_ held: Session.Held, cards: [String: CGRect]) {
    outlines = held.cards.compactMap { one in cards[one.card].map { CGRect(origin: one.at.cg, size: $0.size) } }
    if let lands = held.lands, let lead = held.cards.first, let card = cards[lead.card] { landing = CGRect(origin: lands.cg, size: card.size) }
    over = held.over.flatMap { cards[$0] }
    let segment = { (guide: Session.Guide) -> (CGPoint, CGPoint) in
      guide.upright ? (CGPoint(x: guide.at, y: guide.from), CGPoint(x: guide.at, y: guide.to))
        : (CGPoint(x: guide.from, y: guide.at), CGPoint(x: guide.to, y: guide.at))
    }
    guides = held.guides.map(segment)
    gaps = held.gaps.map(segment)
    frames = [held.frames.frame, held.frames.enclosing].compactMap { $0?.cg } + held.frames.groups.map(\.box.cg)
  }

  public static func == (a: DragPicture, b: DragPicture) -> Bool {
    let same = { (x: [(CGPoint, CGPoint)], y: [(CGPoint, CGPoint)]) in x.count == y.count && zip(x, y).allSatisfy { $0.0 == $1.0 && $0.1 == $1.1 } }
    return a.outlines == b.outlines && a.landing == b.landing && a.over == b.over && same(a.guides, b.guides) && same(a.gaps, b.gaps) && a.frames == b.frames
  }
}

/// What a drag shows while the hand moves: the hand's own way until the core answers, the core's
/// answer while it answers, and the hand's way again where an answer is none (the card stays put,
/// the call failed): the outline never stands still under a moving finger.
public struct DragFollow: Equatable {
  /// The cards the hand moves, the one under it first.
  public let cards: [String]
  /// The core's newest answer, while it holds the cards.
  public private(set) var held: Session.Held?
  /// How far the hand is from where it went down, in the scene's units.
  public private(set) var by: CGSize = .zero

  public init(cards: [String]) { self.cards = cards }

  /// The hand moved: drawn at once by its own way, unless the core holds the cards.
  public mutating func moved(by: CGSize) { self.by = by }

  /// The core's answer to a step: none gives the cards back to the hand.
  public mutating func answered(_ answer: Session.Held?) { held = answer }

  /// How far the card `lead`, which stood at `was`, is shown from there: where the core holds it,
  /// else as far as the hand went.
  public func offset(of lead: String, from was: CGRect?) -> CGSize? {
    guard let held else { return by }
    guard let was, let at = held.cards.first(where: { $0.card == lead })?.at else { return nil }
    return CGSize(width: at.x - was.minX, height: at.y - was.minY)
  }

  /// What to draw: the core's picture, else the outlines where the hand has the cards.
  public func picture(cards frames: [String: CGRect]) -> DragPicture {
    if let held { return DragPicture(held, cards: frames) }
    var byHand = DragPicture(Session.Held.none, cards: [:])
    byHand.outlines = cards.compactMap { frames[$0]?.offsetBy(dx: by.width, dy: by.height) }
    return byHand
  }
}

extension Session.Held {
  /// Nothing held: no card, guide, gap or frame.
  static let none = Session.Held(cards: [], lands: nil, over: nil, guides: [], gaps: [], frames: .init(frame: nil, enclosing: nil, groups: []))
}
