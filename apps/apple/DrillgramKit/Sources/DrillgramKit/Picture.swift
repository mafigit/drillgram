import CoreGraphics
import CoreText
import Foundation

/// A view as the core draws it: its display list (`display_list`, packages/core/src/display), the
/// text laid out with the core's fonts and drawn in the same faces (`Faces`), made ready to paint
/// once: paths read, colours known, each text a row of runs set in Core Text at the place and the
/// width the core gave them. Immutable, so the tiles' threads paint it at once.
public final class Picture: @unchecked Sendable {
  public let width: CGFloat
  public let height: CGFloat
  public let title: String
  /// Where the diagram stands in the picture: its units are the view's, moved by this.
  public let offset: CGPoint
  /// The runs no font of the core draws, measured here with Core Text in the rounds of `needs`.
  public let measured: [(role: String, run: String, width: Double)]
  /// How many texts the display list has.
  public let texts: Int
  let nodes: [Node]
  /// The signs of the key's entries (`data-key-sign`), by entry, in the picture's units.
  let signs: [String: Node]

  init(width: CGFloat, height: CGFloat, title: String, offset: CGPoint, measured: [(role: String, run: String, width: Double)], texts: Int, nodes: [Node], signs: [String: Node] = [:]) {
    self.width = width; self.height = height; self.title = title; self.offset = offset
    self.measured = measured; self.texts = texts; self.nodes = nodes; self.signs = signs
  }

  /// The sign of an entry of the key as the core draws it in this picture, a picture of its own
  /// with a point of room round it; nil for an entry this picture's key does not have.
  public func sign(of entry: String) -> Picture? {
    guard let node = signs[entry], !node.box.isNull else { return nil }
    let box = node.box.insetBy(dx: -1, dy: -1)
    let moved = Node.group(transform: CGAffineTransform(translationX: -box.minX, y: -box.minY), opacity: 1, nodes: [node], box: CGRect(origin: .zero, size: box.size))
    return Picture(width: box.width, height: box.height, title: entry, offset: .zero, measured: [], texts: 0, nodes: [moved])
  }

  /// The picture of a view of a workspace, its text measured by the core (`measure: "core"`) and
  /// what none of its fonts draws by Core Text in the role's font; with the pictures of `icons` the
  /// workspace names that `Icon` draws, offered to the core, the others left out as the web leaves
  /// out an icon it has no picture of. `forget`: the core forgets the widths it kept first, so
  /// that `measured` holds every run of the view no font of it draws.
  public static func of(workspace: Workspace, view: String, faces: Faces, icons: Icons? = nil, forget: Bool = false, input: Data = Data("{}".utf8)) throws -> Picture {
    let pictures = icons?.offered(for: workspace) ?? [:]
    var measured: [(role: String, run: String, width: Double)] = []
    let measure = { (needs: [(String, String)]) -> [Double] in
      needs.map { role, run in
        let font = Core.roles.first { $0.name == role } ?? Core.roles[0]
        let width = Faces.width(of: run, in: faces.clientFont(family: font.family, weight: font.weight, size: font.size))
        measured.append((role, run, width))
        return width
      }
    }
    let answer = try Core.measured("display_list", [
      ("workspace", workspace.json), ("view", Core.text(view)), ("input", input),
      ("measure", Core.text("core")), ("icons", try JSONSerialization.data(withJSONObject: pictures.keys.sorted())),
    ], forget: forget, measure: measure)
    let list: List
    do { list = try JSONDecoder().decode(List.self, from: answer) } catch { throw CoreError(try Core.said(answer)) }
    var maker = Maker(faces: faces, pictures: pictures)
    try maker.layOut(list.items, measure: measure)
    let nodes = list.items.compactMap { maker.node($0, Style()) }
    let offset = list.items.first { $0.type == "group" && $0.at != nil }?.at.map { CGPoint(x: $0.x, y: $0.y) } ?? .zero
    return Picture(width: list.width, height: list.height, title: list.title, offset: offset, measured: measured, texts: maker.count, nodes: nodes, signs: maker.signs)
  }

  // MARK: The display list as the core writes it

  struct List: Decodable {
    let width: CGFloat
    let height: CGFloat
    let title: String
    let items: [Item]
  }

  struct XY: Decodable { let x: CGFloat; let y: CGFloat }
  struct Arrowhead: Decodable { let head: String; let paint: Paint }
  struct Font: Decodable { let family: String?; let size: CGFloat; let weight: Double? }
  /// What an icon stands on in a dark theme (`Tile` of the core): white, its corners `r`, the icon
  /// `pad` in from its edges. Only in a live picture.
  public struct Tile: Decodable, Sendable, Equatable { let pad: CGFloat; let r: CGFloat }

  /// `Item` of packages/core/src/display/mod.rs: each field only where the core writes it.
  struct Item: Decodable {
    let type: String
    var x: CGFloat?, y: CGFloat?, width: CGFloat?, height: CGFloat?, r: CGFloat?
    var cx: CGFloat?, cy: CGFloat?, x1: CGFloat?, y1: CGFloat?, x2: CGFloat?, y2: CGFloat?
    var d: String?, at: XY?, end: Arrowhead?
    var text: String?, font: Font?, anchor: String?, middle: Bool?, italic: Bool?, underline: Bool?
    var letterSpacing: CGFloat?, keepSpaces: Bool?, strokeUnder: Bool?
    var name: String?, scale: CGFloat?, items: [Item]?, icon: String?
    var fill: Paint?, fillOpacity: CGFloat?, stroke: Paint?, strokeOpacity: CGFloat?, strokeWidth: CGFloat?
    var dash: String?, cap: String?, join: String?, opacity: CGFloat?, tile: Tile?
    /// What an item is (`dataOf`): `key-sign` names the key's entry a group draws the sign of.
    var data: [String: String]?
  }

  /// What a group gives what it holds, as SVG's attributes are inherited; SVG's defaults first.
  struct Style {
    var fill: Paint = .colour("#000")
    var fillOpacity: CGFloat = 1
    var stroke: Paint = .none
    var strokeOpacity: CGFloat = 1
    var strokeWidth: CGFloat = 1
    var dash: [CGFloat] = []
    var cap: CGLineCap = .butt
    var join: CGLineJoin = .miter

    func with(_ item: Item) -> Style {
      var s = self
      if let v = item.fill { s.fill = v }
      if let v = item.fillOpacity { s.fillOpacity = v }
      if let v = item.stroke { s.stroke = v }
      if let v = item.strokeOpacity { s.strokeOpacity = v }
      if let v = item.strokeWidth { s.strokeWidth = v }
      if let v = item.dash { s.dash = v.split { $0 == " " || $0 == "," }.compactMap { Double($0) }.map { CGFloat($0) } }
      if let v = item.cap { s.cap = v == "round" ? .round : v == "square" ? .square : .butt }
      if let v = item.join { s.join = v == "round" ? .round : v == "bevel" ? .bevel : .miter }
      return s
    }

    var fillInk: Ink? { fill == .none ? nil : Ink(paint: fill, opacity: fillOpacity) }
    var strokeInk: Ink? { stroke == .none ? nil : Ink(paint: stroke, opacity: strokeOpacity) }
    var line: Stroke { Stroke(width: strokeWidth, dash: dash, cap: cap, join: join) }
  }

  // MARK: Made ready to paint

  /// What is painted, in its parent's units, with the box it covers there. Its colours are paints,
  /// read in the theme it is painted in.
  indirect enum Node {
    case shape(path: CGPath, fill: Ink?, stroke: (Ink, Stroke)?, opacity: CGFloat, box: CGRect)
    case text(DrawnText, ink: Ink, halo: Ink?, opacity: CGFloat, box: CGRect)
    case group(transform: CGAffineTransform, opacity: CGFloat, nodes: [Node], box: CGRect)
    /// An icon's picture in its box, as the file draws it, in no theme's colours.
    case image(Icon, box: CGRect, tile: Tile?)

    var box: CGRect {
      switch self {
      case .shape(_, _, _, _, let box), .text(_, _, _, _, let box), .group(_, _, _, let box), .image(_, let box, _): box
      }
    }
  }

  /// A paint, at an opacity, on the paper it lies on.
  struct Ink: Equatable {
    var paint: Paint
    var opacity: CGFloat = 1
    var paper: Paper = .theme
  }

  /// What a card's ink lies on: light paper keeps it dark in every theme, as the canvas's CSS has
  /// it (main.css: `.object-card.has-fill` and `.is-note` set `--card-foreground` to the note's
  /// ink, a filled card its muted text too). The display list is the export's, which is light and
  /// says no such thing: a text or a line lies on the paper last drawn under its middle.
  enum Paper { case theme, filled, note }

  /// A text's key: the font it is measured in (a role, or none where no role has that font) and
  /// its text as SVG shows it.
  struct Key: Hashable { let role: String?; let family: String; let weight: Int; let size: CGFloat; let text: String }

  struct Maker {
    let faces: Faces
    let pictures: [String: Icon]
    /// Each text's runs: the run, whether the client draws it, its width.
    var laid: [Key: [(run: String, client: Bool, width: Double)]] = [:]
    var count = 0
    /// The grounds drawn so far, in the picture's units, and the paper each is.
    var papers: [(box: CGRect, paper: Paper)] = []
    /// The key's signs by entry, where they stand in the picture's units.
    var signs: [String: Node] = [:]

    init(faces: Faces, pictures: [String: Icon] = [:]) { self.faces = faces; self.pictures = pictures }

    /// A text's font and words as the item says them; SVG collapses blanks unless told to keep them.
    static func key(_ item: Item) -> Key {
      let family = item.font?.family ?? "sans", weight = Int(item.font?.weight ?? 400), size = item.font?.size ?? 16
      var text = (item.text ?? "").replacingOccurrences(of: "\t", with: " ")
      if item.keepSpaces == true {
        text = text.replacingOccurrences(of: "\n", with: " ")
      } else {
        text = text.replacingOccurrences(of: "\n", with: "").replacing(/\ {2,}/, with: " ").trimmingCharacters(in: CharacterSet(charactersIn: " "))
      }
      let role = Core.roles.first { $0.family == family && $0.weight == weight && $0.size == size }?.name
      return Key(role: role, family: family, weight: weight, size: size, text: text)
    }

    /// Every text of the list in runs, by the core (`runs`), and each run as wide as the core says
    /// (`width`), what it lacks measured in the rounds; a font no role has is measured by Core Text.
    mutating func layOut(_ items: [Item], measure: ([(String, String)]) -> [Double]) throws {
      var keys: [Key] = []
      func walk(_ items: [Item]) {
        for item in items {
          if item.type == "text" { keys.append(Maker.key(item)) }
          if let inner = item.items { walk(inner) }
        }
      }
      walk(items)
      let unique = Array(Set(keys))
      let runsRole = { (key: Key) in key.role ?? Core.roles.first { $0.family == key.family }!.name }
      let runsAsked = try JSONSerialization.data(withJSONObject: ["asks": unique.map { ["op": "runs", "role": runsRole($0), "text": $0.text] }])
      let ran = try Core.said(Core.ask("text_layout", runsAsked))
      guard let answers = ran["answers"] as? [[[String: Any]]], answers.count == unique.count else { throw CoreError(ran) }
      let runs = answers.map { $0.map { (run: $0["run"] as? String ?? "", client: $0["client"] as? Bool ?? true) } }
      // The widths of the runs in roles, asked of the core at once.
      var asks: [[String: String]] = [], index: [String: Int] = [:]
      for (key, its) in zip(unique, runs) {
        guard let role = key.role else { continue }
        for run in its where index["\(role)\u{0}\(run.run)"] == nil {
          index["\(role)\u{0}\(run.run)"] = asks.count
          asks.append(["op": "width", "role": role, "text": run.run])
        }
      }
      var widths: [Double] = []
      if !asks.isEmpty {
        let answer = try Core.measured("text_layout", [("asks", try JSONSerialization.data(withJSONObject: asks))], measure: measure)
        let said = try Core.said(answer)
        guard let all = said["answers"] as? [Double], all.count == asks.count else { throw CoreError(said) }
        widths = all
      }
      for (key, its) in zip(unique, runs) {
        laid[key] = its.map { run in
          let width: Double
          if let role = key.role, let at = index["\(role)\u{0}\(run.run)"] { width = widths[at] }
          else { width = Faces.width(of: run.run, in: run.client ? faces.clientFont(family: key.family, weight: key.weight, size: key.size) : font(of: run.run, key)) }
          return (run.run, run.client, width)
        }
      }
    }

    func font(of run: String, _ key: Key, italic: Bool = false) -> CTFont {
      if let face = faces.face(of: run, family: key.family, weight: key.weight) { return faces.font(face: face, size: key.size, italic: italic) }
      return faces.clientFont(family: key.family, weight: key.weight, size: key.size, italic: italic)
    }

    /// An item as it is painted; `t` takes its units to the picture's.
    mutating func node(_ item: Item, _ inherited: Style, _ t: CGAffineTransform = .identity) -> Node? {
      let style = inherited.with(item)
      let opacity = item.opacity ?? 1
      switch item.type {
      case "rect":
        guard let x = item.x, let y = item.y, let w = item.width, let h = item.height else { return nil }
        let rect = CGRect(x: x, y: y, width: w, height: h), r = min(item.r ?? 0, w / 2, h / 2)
        return shape(r > 0 ? CGPath(roundedRect: rect, cornerWidth: r, cornerHeight: r, transform: nil) : CGPath(rect: rect, transform: nil), style, opacity, t)
      case "circle":
        guard let cx = item.cx, let cy = item.cy, let r = item.r else { return nil }
        return shape(CGPath(ellipseIn: CGRect(x: cx - r, y: cy - r, width: 2 * r, height: 2 * r), transform: nil), style, opacity, t)
      case "line":
        guard let x1 = item.x1, let y1 = item.y1, let x2 = item.x2, let y2 = item.y2 else { return nil }
        let path = CGMutablePath()
        path.move(to: CGPoint(x: x1, y: y1)); path.addLine(to: CGPoint(x: x2, y: y2))
        return shape(path, style, opacity, t)
      case "path":
        guard let d = item.d, let read = SVGPath.parse(d) else { return nil }
        let moved = item.at.map { CGAffineTransform(translationX: $0.x, y: $0.y) } ?? .identity
        let line = shape(read.path, style, opacity, moved.concatenating(t))
        var nodes = [line]
        if let end = item.end, let angle = read.angle, let head = arrowhead(end, at: read.end, angle: angle, width: style.strokeWidth) { nodes.append(head) }
        return nodes.count == 1 && moved == .identity ? line : group(moved, opacity: 1, nodes)
      case "shape":
        guard let name = item.name, let path = Shapes.path(named: name) else { return nil }
        let at = item.at.map { CGPoint(x: $0.x, y: $0.y) } ?? .zero
        let moved = CGAffineTransform(translationX: at.x, y: at.y).scaledBy(x: item.scale ?? 1, y: item.scale ?? 1)
        return group(moved, opacity: opacity, [shape(path, style, 1, moved.concatenating(t))])
      case "group":
        let at = item.at.map { CGPoint(x: $0.x, y: $0.y) } ?? .zero
        var moved = CGAffineTransform(translationX: at.x, y: at.y)
        if let s = item.scale { moved = moved.scaledBy(x: s, y: s) }
        let inner = moved.concatenating(t)
        let made = group(moved, opacity: opacity, (item.items ?? []).compactMap { node($0, style, inner) })
        if let entry = item.data?["key-sign"] {
          // In the picture's units: what holds it moves it by `t`.
          signs[entry] = t == .identity ? made : .group(transform: t, opacity: 1, nodes: [made], box: made.box.applying(t))
        }
        return made
      case "text": return text(item, style, opacity, t)
      case "image":
        guard let name = item.icon, let icon = pictures[name], let x = item.x, let y = item.y, let w = item.width, let h = item.height else { return nil }
        return .image(icon, box: CGRect(x: x, y: y, width: w, height: h), tile: item.tile)
      default: return nil
      }
    }

    /// A shape; one filled with a ground is paper for what is drawn over it.
    mutating func shape(_ path: CGPath, _ style: Style, _ opacity: CGFloat, _ t: CGAffineTransform) -> Node {
      let bounds = path.boundingBoxOfPath
      var fill = style.fillInk, stroke = style.strokeInk.map { ($0, style.line) }
      var box = bounds
      if stroke != nil { box = box.insetBy(dx: -style.strokeWidth, dy: -style.strokeWidth) }
      let middle = CGPoint(x: bounds.midX, y: bounds.midY).applying(t)
      if fill != nil { fill!.paper = paper(of: fill!.paint, at: middle) }
      // The list grounds an external card (and the key's sign of one) in `muted`; the canvas in `--external`.
      if fill?.paint == .token("muted") { fill!.paint = .token("external") }
      if stroke != nil { stroke!.0.paper = paper(of: stroke!.0.paint, at: middle) }
      switch style.fill {
      case .fill: papers.append((bounds.applying(t), .filled))
      case .token("note"): papers.append((bounds.applying(t), .note))
      case .token("card"), .token("muted"), .token("canvas"), .token("popover"): papers.append((bounds.applying(t), .theme))
      default: break
      }
      return .shape(path: path, fill: fill, stroke: stroke, opacity: opacity, box: box)
    }

    /// The paper a card's ink lies on at a point of the picture; only its ink asks.
    func paper(of paint: Paint, at point: CGPoint) -> Paper {
      guard paint == .token("card-foreground") || paint == .token("muted-foreground") else { return .theme }
      return papers.last { $0.box.contains(point) }?.paper ?? .theme
    }

    func group(_ transform: CGAffineTransform, opacity: CGFloat, _ nodes: [Node]) -> Node {
      let box = nodes.reduce(CGRect.null) { $0.union($1.box) }.applying(transform)
      return .group(transform: transform, opacity: opacity, nodes: nodes, box: box)
    }

    /// The export's marker (svg.ts `marker`): a closed or open head of two strokes, in units of the
    /// line's stroke (16 of its 20 a stroke's width), pointing along the line's end.
    func arrowhead(_ end: Arrowhead, at point: CGPoint, angle: CGFloat, width: CGFloat) -> Node? {
      guard end.paint != .none else { return nil }
      let ink = Ink(paint: end.paint)
      let k = width * 16 / 20
      let t = CGAffineTransform(translationX: point.x, y: point.y).rotated(by: angle).scaledBy(x: k, y: k)
      let head = CGMutablePath()
      head.addLines(between: [CGPoint(x: -5, y: -4), .zero, CGPoint(x: -5, y: 4)], transform: t)
      let closed = end.head == "closed"
      if closed { head.closeSubpath() }
      let stroke = Stroke(width: k, dash: [], cap: .round, join: .round)
      return .shape(path: head, fill: closed ? ink : nil, stroke: (ink, stroke), opacity: 1, box: head.boundingBoxOfPath.insetBy(dx: -k, dy: -k))
    }

    /// A line of text: its runs one after the other from where its anchor puts the core's width,
    /// each set in the face the core measured it in, or in Core Text's fallback for the client's.
    mutating func text(_ item: Item, _ style: Style, _ opacity: CGFloat, _ t: CGAffineTransform) -> Node? {
      count += 1
      let key = Maker.key(item)
      guard let runs = laid[key], let x = item.x, let y = item.y else { return nil }
      var ink = style.fillInk ?? Ink(paint: .colour("#000"))
      let italic = item.italic == true, spacing = item.letterSpacing ?? 0
      let clusters = { (run: String) in CGFloat(run.count) * spacing }
      let width = runs.reduce(0) { $0 + CGFloat($1.width) + clusters($1.run) }
      let primary = faces.clientFont(family: key.family, weight: key.weight, size: key.size)
      let ascent = CTFontGetAscent(primary), descent = CTFontGetDescent(primary)
      // `dominant-baseline: central`: the middle of the em box at y.
      let baseline = item.middle == true ? y + (ascent - descent) / 2 : y
      let start = x - width * (item.anchor == "middle" ? 0.5 : item.anchor == "end" ? 1 : 0)
      let halo = item.strokeUnder == true ? style.strokeInk.map { ($0, style.line) } : nil
      var at = start, drawn: [DrawnRun] = []
      for run in runs where !run.run.isEmpty {
        let font = run.client ? faces.clientFont(family: key.family, weight: key.weight, size: key.size, italic: italic) : self.font(of: run.run, key, italic: italic)
        let face = run.client ? "client" : faces.face(of: run.run, family: key.family, weight: key.weight)?.name ?? "client"
        // Its colour is the context's: the theme's, when it is painted.
        let line = Faces.line(run.run, in: font, colour: nil, spacing: spacing)
        let runWidth = CGFloat(run.width) + clusters(run.run)
        drawn.append(DrawnRun(text: run.run, face: face, size: key.size, weight: key.weight, origin: CGPoint(x: at, y: baseline), width: runWidth, line: line))
        at += runWidth
      }
      var underline: CGRect?
      if item.underline == true {
        let thickness = max(CTFontGetUnderlineThickness(primary), 0.5)
        underline = CGRect(x: start, y: baseline - CTFontGetUnderlinePosition(primary) - thickness / 2, width: width, height: thickness)
      }
      let text = DrawnText(text: key.text, width: width, runs: drawn, underline: underline, haloWidth: halo?.1.width ?? 0)
      let grow = halo?.1.width ?? 0
      let box = CGRect(x: start - grow, y: baseline - ascent - grow, width: width + 2 * grow, height: ascent + descent + 2 * grow)
      ink.paper = paper(of: ink.paint, at: CGPoint(x: box.midX, y: box.midY).applying(t))
      return .text(text, ink: ink, halo: halo?.0, opacity: opacity, box: box)
    }
  }
}

/// How a path is stroked.
public struct Stroke: Equatable, Sendable {
  public let width: CGFloat
  public let dash: [CGFloat]
  public let cap: CGLineCap
  public let join: CGLineJoin
}

/// One run of a text: set in one font, at its baseline's start, as wide as the core says.
public struct DrawnRun: @unchecked Sendable {
  public let text: String
  /// The face's name (`geist-latin-600`), or "client" for a run Core Text falls back for.
  public let face: String
  public let size: CGFloat
  public let weight: Int
  public var origin: CGPoint
  public let width: CGFloat
  /// Set in the context's colour.
  public let line: CTLine
}

/// A text of the display list as it is drawn: its runs, and a line under it where it is underlined.
public struct DrawnText: @unchecked Sendable {
  public let text: String
  public let width: CGFloat
  public var runs: [DrawnRun]
  public var underline: CGRect?
  /// How wide its outline is drawn first, where it is drawn over a stroke (`paint-order: stroke`); 0 for none.
  public let haloWidth: CGFloat

  /// The same text with its places moved: what a surface records.
  public func moved(by t: CGAffineTransform) -> DrawnText {
    var moved = self
    for i in moved.runs.indices { moved.runs[i].origin = moved.runs[i].origin.applying(t) }
    moved.underline = underline?.applying(t)
    return moved
  }
}
