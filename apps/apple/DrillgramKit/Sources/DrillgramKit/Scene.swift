import CoreGraphics
import Foundation

/// What a view shows, to draw and to tap: its cards and its lines, in diagram units.
///
/// Drawn from the core's display list (`picture`, #116). What is tapped is still read here: cards
/// at their places at their sizes, as the core places them, and lines along the routes of the
/// core's scene (`scene_of_view`), matched to the connections by the cards they join and their
/// label, for the core's scene names neither; straight from border to border where none matches.
public struct Scene: Sendable {
  public struct Card: Sendable, Equatable {
    public let id: String
    public let name: String
    /// The last line of the card, as the web writes it (`cardType` in canvas/kinds.ts).
    public let type: String
    public let kind: String
    public var frame: CGRect
    /// Under a perspective, its tag of the group, "Team: Shop", as the core's scene says.
    public var badge: String? = nil
    /// Whether it offers a System Context view (J95), as the core's scene says: a box that stands on
    /// the Overview, and while locked only one whose view is made.
    public var context = false
    /// Whether it has containers inside, as the core's scene says: a software system that does
    /// offers "Compare with Docker Compose" (J100).
    public var containers = false
    /// Drawn pale by the core's picture, under a perspective (J12): a selection's veil leaves it.
    public var faded = false
    /// Its description as written, in Markdown.
    public var markdown: String? = nil
    /// Its text as the canvas reads it, its lines without their Markdown (for VoiceOver): asked of
    /// the core when read, not with every scene (a call a card, 41 ms a scene of 5,000).
    public var text: String? { markdown.flatMap { $0.isEmpty ? nil : Core.plainLines($0).joined(separator: "\n") } }
  }

  public struct Line: Sendable, Equatable {
    public let id: String
    public let from: String
    public let to: String
    public let label: String?
    public var points: [CGPoint]
    /// The box its label is drawn in on paper, where the core draws it; nil for no label.
    public var labelBox: CGRect? = nil

    /// The point halfway along its route.
    public var middle: CGPoint {
      let legs = zip(points, points.dropFirst()).map { ($0, $1, hypot($1.x - $0.x, $1.y - $0.y)) }
      var left = legs.reduce(0) { $0 + $1.2 } / 2
      for (a, b, length) in legs {
        if left <= length, length > 0 { return CGPoint(x: a.x + (b.x - a.x) * left / length, y: a.y + (b.y - a.y) * left / length) }
        left -= length
      }
      return points[0]
    }
  }

  public enum Hit: Hashable, Sendable { case card(String), line(String) }

  /// A line as the core's scene draws it: its route, its words, the box they are drawn in. On a
  /// flow, the line of its steps between two cards one way round ("1. Reads the basket").
  public struct Route: Sendable, Equatable {
    /// The id of the view's line it draws; none for a message of a sequence or a line to the frame.
    public let id: String?
    public let points: [CGPoint]
    public let label: String?
    public let labelBox: CGRect?
  }

  /// Every line of the core's scene.
  public let routes: [Route]

  /// The line of the scene of an id, as the core names it: a connection's id, `lifted <from>
  /// <to>`, `flow <from> <to>`.
  public func route(id: String) -> Route? { routes.first { $0.id == id } }

  /// The size of a card no one has resized (`CARD` in packages/model).
  public static let card = CGSize(width: 220, height: 120)

  public let cards: [Card]
  public let lines: [Line]
  public let bounds: CGRect
  /// What a fit shows: the cards and lines with the margin round them, though far out a name may
  /// stand past them (`LiveCanvas.whole`); inside `bounds`.
  public var whole: CGRect {
    guard let live, !live.whole.isEmpty, bounds.contains(live.whole) else { return bounds }
    return live.whole
  }
  /// The box the view looks into, for a view inside one.
  public let scope: String?
  /// The frame round the parts of the box a view looks into, as the core's scene draws it.
  public let frame: CGRect?
  /// The frames of the view's groups (J52), as the core's scene draws them: a name and a box.
  public let frames: [Frame]
  public struct Frame: Sendable, Equatable {
    public let name: String
    public let box: CGRect
  }
  /// The view as the core draws it, in units of the picture: the view's moved by `-bounds.origin`.
  /// None where the canvas paints the live picture.
  public let picture: Picture?
  /// The picture the core keeps of the view, which the canvas paints (`LiveCanvas`), in the view's pixels.
  public let live: LiveCanvas?
  /// Why there is no picture, where there are fonts to draw it with.
  public let failure: String?
  private let grid: Grid

  /// A view of a workspace through a lens, drawn by the core with the bundled fonts (none where
  /// there are none) and the icons the app carries. Its cards are those the core's scene shows.
  /// With `live`, the picture the core keeps of the view, the display list is not drawn: the canvas
  /// paints the live picture, and its room is the scene's.
  public init(workspace: Workspace, view id: String, faces: Faces? = Faces.bundled, icons: Icons? = Icons.bundled, lens: Lens = Lens(), hidden: Set<String> = [], live: LiveCanvas? = nil) {
    self.live = live
    guard let view = workspace.views.first(where: { $0.id == id }) else {
      cards = []; lines = []; routes = []; bounds = .zero; scope = nil; frame = nil; frames = []; picture = nil; failure = nil; grid = Grid(cards: [], lines: []); return
    }
    scope = view.scope
    let boxes = Dictionary(workspace.model.objects.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    var cards = workspace.model.objects.compactMap { box -> Card? in
      guard let at = view.positions[box.id] else { return nil }
      return Card(id: box.id, name: box.name, type: Scene.type(of: box), kind: box.kind, frame: CGRect(origin: at, size: view.sizes[box.id] ?? Scene.card), markdown: box.description)
    }
    let frames = Dictionary(cards.map { ($0.id, $0.frame) }, uniquingKeysWith: { a, _ in a })
    let shown = Set(view.connections)
    var lines = workspace.model.connections.compactMap { c -> Line? in
      guard shown.contains(c.id), boxes[c.from] != nil, let a = frames[c.from], let b = frames[c.to] else { return nil }
      return Line(id: c.id, from: c.from, to: c.to, label: c.label, points: Scene.between(a, b))
    }
    var picture: Picture?, failure: String?, boundary: CGRect?, routes: [Route] = [], groupFrames: [Frame] = []
    if let faces {
      do {
        let input = try lens.input(in: workspace, hidden: hidden)
        if live == nil { picture = try Picture.of(workspace: workspace, view: id, faces: faces, icons: icons, input: input) }
        let seen = try Scene.seen(workspace: workspace, view: id, faces: faces, input: input)
        cards = Scene.shown(cards, seen: seen.cards)
        boundary = seen.boundary.map { CGRect(x: $0.x, y: $0.y, width: $0.width, height: $0.height) }
        groupFrames = (seen.groups ?? []).map { Frame(name: $0.name, box: CGRect(x: $0.x, y: $0.y, width: $0.width, height: $0.height)) }
        let left = Set(cards.map(\.id))
        (lines, routes) = try Scene.routed(lines.filter { left.contains($0.from) && left.contains($0.to) }, connectors: seen.connectors, faces: faces)
        lines += Scene.lifted(routes, cards: left)
      } catch { failure = "\(error)" }
    }
    self.cards = cards
    self.frame = boundary
    self.frames = groupFrames
    self.routes = routes
    self.lines = lines
    self.picture = picture
    self.failure = failure
    if let live, !live.bounds.isEmpty {
      bounds = live.bounds
    } else if let picture {
      bounds = CGRect(x: -picture.offset.x, y: -picture.offset.y, width: picture.width, height: picture.height)
    } else {
      let all = (cards.map(\.frame) + lines.map { Scene.box(of: $0.points) }).reduce(CGRect.null) { $0.union($1) }
      bounds = all.isNull ? .zero : all.insetBy(dx: -40, dy: -40)
    }
    grid = Grid(cards: self.cards, lines: lines)
  }

  struct XY: Decodable { let x: CGFloat; let y: CGFloat }
  struct Connector: Decodable { let id: String?; let points: [XY]; let label: String?; let labelAt: XY? }
  struct Badge: Decodable { let group: String; let tag: String }
  struct SeenCard: Decodable { let id: String; let x: CGFloat; let y: CGFloat; let width: CGFloat; let height: CGFloat; let perspective: Badge?; let context: Bool?; let containers: Bool?; let faded: Bool? }
  struct Boundary: Decodable { let x: CGFloat; let y: CGFloat; let width: CGFloat; let height: CGFloat }
  struct SeenGroup: Decodable { let name: String; let x: CGFloat; let y: CGFloat; let width: CGFloat; let height: CGFloat }
  struct Seen: Decodable { let cards: [SeenCard]; let connectors: [Connector]; let boundary: Boundary?; let groups: [SeenGroup]? }

  /// The core's scene of the view (`scene_of_view`) as the reader sees it, measured by the core.
  static func seen(workspace: Workspace, view: String, faces: Faces, input: Data) throws -> Seen {
    let answer = try Core.measured("scene_of_view", [("workspace", workspace.json), ("view", Core.text(view)), ("input", input), ("measure", Core.text("core"))], measure: Core.measuredWith(faces))
    do { return try JSONDecoder().decode(Seen.self, from: answer) } catch { throw CoreError(try Core.said(answer)) }
  }

  /// The cards the core's scene shows, by the ids of their boxes, where it draws them, each with
  /// its badge of a perspective, in the order of the model: a card the lens leaves out is none.
  static func shown(_ cards: [Card], seen: [SeenCard]) -> [Card] {
    let byId = Dictionary(seen.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    return cards.compactMap { card in
      guard let drawn = byId[card.id] else { return nil }
      var shown = card
      shown.frame = CGRect(x: drawn.x, y: drawn.y, width: drawn.width, height: drawn.height)
      shown.badge = drawn.perspective.map { "\($0.group): \($0.tag)" }
      shown.context = drawn.context ?? false
      shown.containers = drawn.containers ?? false
      shown.faded = drawn.faded ?? false
      return shown
    }
  }

  /// The lines along the routes of the core's scene, their labels in the boxes the core draws them
  /// in (`labelSize`: the label's width in the role `label`, 6 px each side, 22 high).
  static func routed(_ lines: [Line], connectors: [Connector], faces: Faces) throws -> ([Line], [Route]) {
    let measure = Core.measuredWith(faces)
    let labels = Array(Set(connectors.compactMap(\.label).filter { !$0.isEmpty }))
    var widths: [String: CGFloat] = [:]
    if !labels.isEmpty {
      let asks = try JSONSerialization.data(withJSONObject: labels.map { ["op": "width", "role": "label", "text": $0] })
      let said = try Core.said(try Core.measured("text_layout", [("asks", asks)], measure: measure))
      guard let all = said["answers"] as? [Double], all.count == labels.count else { throw CoreError(said) }
      for (label, width) in zip(labels, all) { widths[label] = CGFloat(width) }
    }
    let box = { (label: String?, at: XY?) -> CGRect? in
      guard let label, let width = widths[label], let at else { return nil }
      return CGRect(x: at.x - width / 2 - 6, y: at.y - 11, width: width + 12, height: 22)
    }
    let routes = connectors.map { Route(id: $0.id, points: $0.points.map { CGPoint(x: $0.x, y: $0.y) }, label: $0.label, labelBox: box($0.label, $0.labelAt)) }
    let byId = Dictionary(routes.compactMap { route in route.id.map { ($0, route) } }, uniquingKeysWith: { a, _ in a })
    // Each line of the view along the scene's line of its id; one the scene does not draw stays
    // straight from card to card.
    return (lines.map { line in
      guard let route = byId[line.id], route.points.count > 1 else { return line }
      var routed = line
      routed.points = route.points
      routed.labelBox = route.labelBox
      return routed
    }, routes)
  }


  /// Whether the scene has what was selected.
  public func has(_ hit: Hit) -> Bool {
    switch hit {
    case .card(let id): cards.contains { $0.id == id }
    case .line(let id): lines.contains { $0.id == id }
    }
  }

  /// The lines the core draws for the connections inside two cards (`lifted A B`, J18): read, and
  /// changed where they were made.
  static func lifted(_ routes: [Route], cards: Set<String>) -> [Line] {
    routes.compactMap { route in
      guard let id = route.id, route.points.count > 1 else { return nil }
      let ends = id.split(separator: " ").map(String.init)
      guard ends.count == 3, ends[0] == "lifted", cards.contains(ends[1]), cards.contains(ends[2]) else { return nil }
      return Line(id: id, from: ends[1], to: ends[2], label: route.label, points: route.points, labelBox: route.labelBox)
    }
  }

  /// What a press takes, as the core answers it (`Session.hit`), in this scene's terms: a card, a
  /// sticky note or a port by its box, a line by its id (`lifted A B` one lifted from below); what
  /// the scene has none of is nothing.
  public func taken(_ answer: Session.Hit) -> Hit? {
    guard let taken = answer.hit, let thing = taken.thing else { return nil }
    switch taken.of {
    case "card", "note", "port": return has(.card(thing)) ? .card(thing) : nil
    case "line": return has(.line(thing)) ? .line(thing) : nil
    default: return nil
    }
  }

  /// The card on top at a point, by the cards' frames alone: where there is no live picture to ask.
  public func card(at point: CGPoint) -> String? {
    grid.at(point).cards.last { cards[$0].frame.contains(point) }.map { cards[$0].id }
  }

  /// A line by the cards it joins: "Customer → Support Desk".
  public func name(of line: Line) -> String {
    let named = { (id: String) in cards.first { $0.id == id }?.name ?? id }
    return "\(named(line.from)) → \(named(line.to))"
  }

  /// What is said of a line: its label, if it has one, and the cards it joins.
  public func said(of line: Line) -> String {
    guard let label = line.label, !label.isEmpty else { return name(of: line) }
    return "\(label), \(name(of: line))"
  }

  /// The lines from a card and to it.
  public func lines(of card: String) -> [Line] { lines.filter { $0.from == card || $0.to == card } }

  static func type(of box: Workspace.Box) -> String {
    switch box.kind {
    case "box": return ""
    case "code": return box.technology ?? "Code"
    default:
      let kinds = ["person": "person", "softwareSystem": "system", "container": "container", "component": "component", "infrastructureNode": "infrastructure node", "deploymentNode": "deployment node"]
      let kind = box.external == true ? "external \(kinds[box.kind] ?? box.kind)" : box.kind == "softwareSystem" ? "software system" : kinds[box.kind] ?? box.kind
      let said = kind.prefix(1).uppercased() + kind.dropFirst()
      return box.technology.map { "\(said): \($0)" } ?? said
    }
  }

  /// The straight line between the middles of two cards, from border to border.
  static func between(_ a: CGRect, _ b: CGRect) -> [CGPoint] {
    let from = CGPoint(x: a.midX, y: a.midY), to = CGPoint(x: b.midX, y: b.midY)
    return [border(of: a, towards: to), border(of: b, towards: from)]
  }

  static func border(of r: CGRect, towards p: CGPoint) -> CGPoint {
    let dx = p.x - r.midX, dy = p.y - r.midY
    if dx == 0 && dy == 0 { return CGPoint(x: r.midX, y: r.midY) }
    let t = min(dx == 0 ? .infinity : r.width / 2 / abs(dx), dy == 0 ? .infinity : r.height / 2 / abs(dy))
    return CGPoint(x: r.midX + dx * t, y: r.midY + dy * t)
  }

  /// How far from a bend a line is pressed for it.
  static let clearOfBends: CGFloat = 12

  /// Where a tap finds a line: the point of its route nearest its middle (along it) that no card
  /// covers, a card lying over a line taking the tap, and no bend; its middle where cards cover all of it.
  public func spot(of line: Line) -> CGPoint {
    let legs = zip(line.points, line.points.dropFirst()).map { ($0, $1, hypot($1.x - $0.x, $1.y - $0.y)) }
    let half = legs.reduce(0) { $0 + $1.2 } / 2
    // A bend is no spot: another line can run straight through it and be taken there instead.
    let bends = line.points.dropFirst().dropLast()
    var best: (CGPoint, CGFloat)?, bent: (CGPoint, CGFloat)?, along: CGFloat = 0
    for (a, b, length) in legs {
      for step in stride(from: 0, through: length, by: 2) {
        let p = length == 0 ? a : CGPoint(x: a.x + (b.x - a.x) * step / length, y: a.y + (b.y - a.y) * step / length)
        let off = abs(along + step - half)
        guard !grid.at(p).cards.contains(where: { cards[$0].frame.insetBy(dx: -1, dy: -1).contains(p) }) else { continue }
        let atBend = bends.contains { hypot(p.x - $0.x, p.y - $0.y) < Scene.clearOfBends }
        if atBend { if off < (bent?.1 ?? .infinity) { bent = (p, off) } } else if off < (best?.1 ?? .infinity) { best = (p, off) }
      }
      along += length
    }
    return best?.0 ?? bent?.0 ?? line.middle
  }

  /// A line's frame to find it by: its box widened by `slop` and grown to be centred on its spot,
  /// which lies on the line where the middle of a bent line's box may not.
  public func frame(of line: Line, slop: CGFloat) -> CGRect {
    let box = Scene.box(of: line.points).insetBy(dx: -slop, dy: -slop), m = spot(of: line)
    let w = max(m.x - box.minX, box.maxX - m.x), h = max(m.y - box.minY, box.maxY - m.y)
    return CGRect(x: m.x - w, y: m.y - h, width: 2 * w, height: 2 * h)
  }

  static func box(of points: [CGPoint]) -> CGRect {
    points.dropFirst().reduce(CGRect(origin: points[0], size: .zero)) { $0.union(CGRect(origin: $1, size: .zero)) }
  }

  static func near(_ p: CGPoint, _ points: [CGPoint], _ slop: CGFloat) -> Bool {
    zip(points, points.dropFirst()).contains { a, b in
      let d = CGPoint(x: b.x - a.x, y: b.y - a.y), length = d.x * d.x + d.y * d.y
      let t = length == 0 ? 0 : max(0, min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / length))
      return hypot(p.x - a.x - t * d.x, p.y - a.y - t * d.y) <= slop
    }
  }

  /// Cards and lines by the square cells of 512 units they touch, for taps and for drawing tiles.
  struct Grid: Sendable {
    static let cell: CGFloat = 512
    private var cards: [Int: [Int]] = [:]
    private var lines: [Int: [Int]] = [:]

    init(cards all: [Card], lines allLines: [Line]) {
      for (i, card) in all.enumerated() { for k in Grid.cells(card.frame) { cards[k, default: []].append(i) } }
      for (i, line) in allLines.enumerated() { for k in Grid.cells(Scene.box(of: line.points).insetBy(dx: -8, dy: -8)) { lines[k, default: []].append(i) } }
    }

    static func key(_ x: Int, _ y: Int) -> Int { y &* 1_000_003 &+ x }
    static func cells(_ r: CGRect) -> [Int] {
      (Int(floor(r.minY / cell))...Int(floor(r.maxY / cell))).flatMap { y in (Int(floor(r.minX / cell))...Int(floor(r.maxX / cell))).map { key($0, y) } }
    }
    func at(_ p: CGPoint) -> (cards: [Int], lines: [Int]) {
      let k = Grid.key(Int(floor(p.x / Grid.cell)), Int(floor(p.y / Grid.cell)))
      return (cards[k] ?? [], lines[k] ?? [])
    }
  }
}
