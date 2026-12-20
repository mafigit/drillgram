import CoreGraphics
import Foundation

/// What a view shows, to draw and to tap: its cards and its lines, in diagram units.
///
/// A stand-in until the core gives the display list (#105): cards at their places at their sizes,
/// lines straight from border to border. The web's scene (apps/web/src/scene) says much more.
public struct Scene: Sendable {
  public struct Card: Sendable, Equatable {
    public let id: String
    public let name: String
    /// The last line of the card, as the web writes it (`cardType` in canvas/kinds.ts).
    public let type: String
    public let kind: String
    public let frame: CGRect
  }

  public struct Line: Sendable, Equatable {
    public let id: String
    public let from: String
    public let to: String
    public let label: String?
    public let points: [CGPoint]
  }

  public enum Hit: Hashable, Sendable { case card(String), line(String) }

  /// The size of a card no one has resized (`CARD` in packages/model).
  public static let card = CGSize(width: 220, height: 120)

  public let cards: [Card]
  public let lines: [Line]
  public let bounds: CGRect
  /// The box the view looks into, for a view inside one.
  public let scope: String?
  private let grid: Grid

  public init(workspace: Workspace, view id: String) {
    guard let view = workspace.views.first(where: { $0.id == id }) else {
      cards = []; lines = []; bounds = .zero; scope = nil; grid = Grid(cards: [], lines: []); return
    }
    scope = view.scope
    let boxes = Dictionary(workspace.model.objects.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    cards = workspace.model.objects.compactMap { box in
      guard let at = view.positions[box.id] else { return nil }
      return Card(id: box.id, name: box.name, type: Scene.type(of: box), kind: box.kind, frame: CGRect(origin: at, size: view.sizes[box.id] ?? Scene.card))
    }
    let frames = Dictionary(cards.map { ($0.id, $0.frame) }, uniquingKeysWith: { a, _ in a })
    let shown = Set(view.connections)
    lines = workspace.model.connections.compactMap { c in
      guard shown.contains(c.id), boxes[c.from] != nil, let a = frames[c.from], let b = frames[c.to] else { return nil }
      return Line(id: c.id, from: c.from, to: c.to, label: c.label, points: Scene.between(a, b))
    }
    let all = (cards.map(\.frame) + lines.map { Scene.box(of: $0.points) }).reduce(CGRect.null) { $0.union($1) }
    bounds = all.isNull ? .zero : all.insetBy(dx: -40, dy: -40)
    grid = Grid(cards: cards, lines: lines)
  }

  /// What a tap at a point hits: the card on top there, else a line within `slop`.
  public func hit(_ point: CGPoint, slop: CGFloat = 8) -> Hit? {
    let near = grid.at(point)
    if let i = near.cards.last(where: { cards[$0].frame.contains(point) }) { return .card(cards[i].id) }
    if let i = near.lines.last(where: { Scene.near(point, lines[$0].points, slop) }) { return .line(lines[i].id) }
    return nil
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

  /// The same as `hit`, by looking at every card and line: what the grid must agree with.
  func hitByLookingAtEverything(_ point: CGPoint, slop: CGFloat = 8) -> Hit? {
    if let card = cards.last(where: { $0.frame.contains(point) }) { return .card(card.id) }
    if let line = lines.last(where: { Scene.near(point, $0.points, slop) }) { return .line(line.id) }
    return nil
  }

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
