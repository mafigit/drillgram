import CoreGraphics
import Foundation

/// An icon's SVG file, read into what Core Graphics draws, as a browser draws it in an `<img>`.
///
/// Apple has no public SVG renderer, so this reads the subset the icons of the library use: shapes
/// (`path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`) in groups, transforms,
/// fills and strokes with their opacities, rules, caps, joins and dashes, linear and radial
/// gradients, clip paths, `opacity`, `display` and `visibility`, presentation attributes, `style`
/// and a `<style>` of simple selectors. A file that uses anything else that draws (a filter, a
/// mask, `<use>`, text, a pattern, a marker, a selector it does not know, a property it does not
/// know) is refused, with why: the app then offers the core no picture for it, and the icon is
/// not drawn, as the web leaves out an icon with no picture. The file is read as it is, never
/// changed.
public final class Icon: @unchecked Sendable {
  /// Why a file is not read: the first thing in it this reader does not draw.
  public struct Refusal: Error, CustomStringConvertible {
    public let reason: String
    public var description: String { reason }
  }

  public let viewBox: CGRect
  /// The size the file asks for, for its aspect ratio.
  let size: CGSize
  let aspect: Aspect
  let nodes: [Node]
  /// Every colour the file paints in, solid or in a gradient's stops, as `#rrggbb`.
  public let colours: Set<String>

  init(viewBox: CGRect, size: CGSize, aspect: Aspect, nodes: [Node], colours: Set<String>) {
    self.viewBox = viewBox; self.size = size; self.aspect = aspect; self.nodes = nodes; self.colours = colours
  }

  /// Reads a file; throws a `Refusal` for one this reader does not draw as a browser does.
  public static func read(_ data: Data) throws -> Icon {
    let root = try XML.parse(data)
    var reader = Reader(root)
    return try reader.icon()
  }

  public static func read(_ svg: String) throws -> Icon { try read(Data(svg.utf8)) }

  /// Draws the icon into a box, as an `<img>` with `object-fit: contain` shows it: its aspect kept,
  /// in the middle, nothing outside the box.
  public func draw(in ctx: CGContext, rect: CGRect) {
    guard rect.width > 0, rect.height > 0, viewBox.width > 0, viewBox.height > 0 else { return }
    let ratio = size.width / size.height
    var box = rect
    if rect.width / rect.height > ratio { box.size.width = rect.height * ratio } else { box.size.height = rect.width / ratio }
    box.origin = CGPoint(x: rect.midX - box.width / 2, y: rect.midY - box.height / 2)
    ctx.saveGState()
    ctx.clip(to: box)
    ctx.concatenate(aspect.transform(viewBox, into: box))
    for node in nodes { node.draw(in: ctx) }
    ctx.restoreGState()
  }

  // MARK: What is drawn

  /// `preserveAspectRatio` of the root: where the view box goes in the box, and whether it covers it.
  struct Aspect {
    var x: CGFloat = 0.5, y: CGFloat = 0.5
    var none = false, slice = false

    func transform(_ view: CGRect, into box: CGRect) -> CGAffineTransform {
      var sx = box.width / view.width, sy = box.height / view.height
      if !none { let s = slice ? max(sx, sy) : min(sx, sy); sx = s; sy = s }
      let tx = box.minX + (box.width - view.width * sx) * x - view.minX * sx
      let ty = box.minY + (box.height - view.height * sy) * y - view.minY * sy
      return CGAffineTransform(a: sx, b: 0, c: 0, d: sy, tx: tx, ty: ty)
    }
  }

  /// A paint, ready: a colour, or a gradient with the transform from its units to the shape's.
  enum Painting {
    case colour(CGColor)
    case linear(CGGradient, from: CGPoint, to: CGPoint, transform: CGAffineTransform, alpha: CGFloat)
    case radial(CGGradient, focus: CGPoint, focusRadius: CGFloat, centre: CGPoint, radius: CGFloat, transform: CGAffineTransform, alpha: CGFloat)

    func fill(_ path: CGPath, rule: CGPathFillRule, in ctx: CGContext) {
      switch self {
      case .colour(let colour):
        ctx.setFillColor(colour)
        ctx.addPath(path)
        ctx.fillPath(using: rule)
      case .linear(let gradient, let from, let to, let t, let alpha):
        ctx.saveGState()
        ctx.addPath(path); ctx.clip(using: rule)
        ctx.setAlpha(alpha)
        ctx.concatenate(t)
        ctx.drawLinearGradient(gradient, start: from, end: to, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        ctx.restoreGState()
      case .radial(let gradient, let focus, let focusRadius, let centre, let radius, let t, let alpha):
        ctx.saveGState()
        ctx.addPath(path); ctx.clip(using: rule)
        ctx.setAlpha(alpha)
        ctx.concatenate(t)
        ctx.drawRadialGradient(gradient, startCenter: focus, startRadius: focusRadius, endCenter: centre, endRadius: radius, options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        ctx.restoreGState()
      }
    }
  }

  struct Line {
    var width: CGFloat, cap: CGLineCap, join: CGLineJoin, miter: CGFloat, dash: [CGFloat], phase: CGFloat
  }

  struct Shape {
    let path: CGPath
    let fill: Painting?
    let evenOdd: Bool
    let stroke: (Painting, Line)?
    let strokeFirst: Bool

    func draw(in ctx: CGContext) {
      if strokeFirst { drawStroke(ctx) }
      fill?.fill(path, rule: evenOdd ? .evenOdd : .winding, in: ctx)
      if !strokeFirst { drawStroke(ctx) }
    }

    func drawStroke(_ ctx: CGContext) {
      guard let (painting, line) = stroke else { return }
      if case .colour(let colour) = painting {
        ctx.setStrokeColor(colour)
        ctx.setLineWidth(line.width); ctx.setLineCap(line.cap); ctx.setLineJoin(line.join); ctx.setMiterLimit(line.miter)
        ctx.setLineDash(phase: line.phase, lengths: line.dash)
        ctx.addPath(path)
        ctx.strokePath()
        return
      }
      let dashed = line.dash.isEmpty ? path : path.copy(dashingWithPhase: line.phase, lengths: line.dash)
      let outline = dashed.copy(strokingWithWidth: line.width, lineCap: line.cap, lineJoin: line.join, miterLimit: line.miter)
      painting.fill(outline, rule: .winding, in: ctx)
    }
  }

  final class Node {
    let transform: CGAffineTransform
    let opacity: CGFloat
    let clip: CGPath?
    let shape: Shape?
    let children: [Node]

    init(transform: CGAffineTransform, opacity: CGFloat, clip: CGPath?, shape: Shape?, children: [Node]) {
      self.transform = transform; self.opacity = opacity; self.clip = clip; self.shape = shape; self.children = children
    }

    func draw(in ctx: CGContext) {
      ctx.saveGState()
      ctx.concatenate(transform)
      if let clip { ctx.addPath(clip); ctx.clip(using: .winding) }
      if opacity < 1 { ctx.setAlpha(opacity); ctx.beginTransparencyLayer(auxiliaryInfo: nil) }
      shape?.draw(in: ctx)
      for child in children { child.draw(in: ctx) }
      if opacity < 1 { ctx.endTransparencyLayer() }
      ctx.restoreGState()
    }
  }
}

// MARK: Reading

/// An element of the file: its name in the SVG namespace (nil for one of another namespace), its
/// attributes, what it holds.
final class XElement {
  let name: String?
  let attributes: [String: String]
  var children: [XElement] = []
  var text = ""
  init(name: String?, attributes: [String: String]) { self.name = name; self.attributes = attributes }
}

enum XML {
  static let svg = "http://www.w3.org/2000/svg"

  static func parse(_ data: Data) throws -> XElement {
    let parser = XMLParser(data: data)
    let delegate = Delegate()
    parser.delegate = delegate
    parser.shouldResolveExternalEntities = false
    guard parser.parse(), let root = delegate.root else { throw Icon.Refusal(reason: "not well-formed XML") }
    return root
  }

  final class Delegate: NSObject, XMLParserDelegate {
    var root: XElement?
    var stack: [(XElement, [String: String])] = []

    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
      var spaces = stack.last?.1 ?? [:]
      for (key, value) in attributes where key == "xmlns" || key.hasPrefix("xmlns:") { spaces[key == "xmlns" ? "" : String(key.dropFirst(6))] = value }
      let parts = name.split(separator: ":", maxSplits: 1)
      let prefix = parts.count == 2 ? String(parts[0]) : "", local = String(parts.last ?? "")
      let element = XElement(name: spaces[prefix] == XML.svg ? local : nil, attributes: attributes)
      if let parent = stack.last?.0 { parent.children.append(element) } else { root = element }
      stack.append((element, spaces))
    }

    func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) { stack.removeLast() }
    func parser(_ parser: XMLParser, foundCharacters string: String) { stack.last?.0.text += string }
    func parser(_ parser: XMLParser, foundCDATA data: Data) { stack.last?.0.text += String(decoding: data, as: UTF8.self) }
  }
}

/// The properties of SVG and CSS this reader knows, and how.
enum Properties {
  static let inherited: Set<String> = [
    "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap",
    "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "clip-rule",
    "visibility", "color", "paint-order", "marker", "marker-start", "marker-mid", "marker-end",
  ]
  static let own: Set<String> = [
    "opacity", "clip-path", "display", "mask", "filter", "stop-color", "stop-opacity", "mix-blend-mode",
    "vector-effect", "transform-origin",
  ]
  /// What changes nothing a shape draws: text, filters' and images' properties, rendering hints.
  static let inert: Set<String> = [
    "font", "font-family", "font-size", "font-style", "font-variant", "font-weight", "font-stretch", "font-size-adjust",
    "font-feature-settings", "font-variant-ligatures", "font-variant-position", "font-variant-caps",
    "font-variant-numeric", "font-variant-alternates", "font-variant-east-asian", "font-kerning",
    "text-anchor", "text-align", "text-indent", "text-decoration", "text-decoration-line", "text-decoration-style",
    "text-decoration-color", "text-transform", "text-orientation", "text-rendering", "letter-spacing", "word-spacing",
    "line-height", "writing-mode", "direction", "baseline-shift", "dominant-baseline", "alignment-baseline",
    "unicode-bidi", "white-space", "shape-padding", "shape-inside", "inline-size", "block-progression", "kerning",
    "enable-background", "color-interpolation", "color-interpolation-filters", "color-rendering", "color-profile",
    "shape-rendering", "image-rendering", "solid-color", "solid-opacity", "flood-color", "flood-opacity",
    "lighting-color", "overflow", "isolation", "clip", "cursor", "pointer-events", "transition", "mask-type",
    "glyph-orientation-horizontal", "glyph-orientation-vertical", "margin", "margin-top", "margin-right",
    "margin-bottom", "margin-left", "padding", "flex", "flex-grow", "flex-shrink", "flex-basis",
  ]
  static func known(_ name: String) -> Bool { inherited.contains(name) || own.contains(name) || inert.contains(name) || name.hasPrefix("-") }

  /// Attributes that say whether an element is drawn at all, by what the reader supports: refused.
  /// Any other attribute that is no property is read where it counts, or ignored, as a browser
  /// ignores what it does not know.
  static let conditions: Set<String> = ["requiredFeatures", "requiredExtensions", "systemLanguage"]
}

/// A CSS rule of a `<style>`: what it selects and what it says, in its order.
struct Rule {
  struct Selector { var type: String?; var classes: [String]; var id: String? }
  let selector: Selector
  let specificity: Int
  let order: Int
  let declarations: [(String, String)]

  func matches(_ element: XElement) -> Bool {
    if let type = selector.type, type != element.name { return false }
    if let id = selector.id, element.attributes["id"] != id { return false }
    if !selector.classes.isEmpty {
      let classes = Set((element.attributes["class"] ?? "").split(whereSeparator: \.isWhitespace).map(String.init))
      if !selector.classes.allSatisfy(classes.contains) { return false }
    }
    return true
  }

  static func parse(_ css: String, from order: Int) throws -> [Rule] {
    let plain = css.replacing(/\/\*[\s\S]*?\*\//, with: "")
    var rules: [Rule] = [], order = order
    for block in plain.split(separator: "}") {
      let parts = block.split(separator: "{", maxSplits: 1)
      let head = parts.first.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) } ?? ""
      if parts.count < 2 { guard head.isEmpty else { throw Icon.Refusal(reason: "CSS: \(head)") }; continue }
      if head.hasPrefix("@") { throw Icon.Refusal(reason: "CSS at-rule") }
      let declarations = try declarationsOf(String(parts[1]))
      for text in head.split(separator: ",") {
        let one = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let m = one.wholeMatch(of: /(\*|[A-Za-z][\w-]*)?((?:[.#][\w-]+)*)/), !one.isEmpty else { throw Icon.Refusal(reason: "CSS selector \(one)") }
        var selector = Selector(type: m.1.map(String.init).flatMap { $0 == "*" ? nil : $0 }, classes: [], id: nil)
        for part in String(m.2).matches(of: /([.#])([\w-]+)/) {
          if part.1 == "." { selector.classes.append(String(part.2)) } else { selector.id = String(part.2) }
        }
        let specificity = (selector.id != nil ? 10_000 : 0) + selector.classes.count * 100 + (selector.type != nil ? 1 : 0)
        rules.append(Rule(selector: selector, specificity: specificity, order: order, declarations: declarations))
        order += 1
      }
    }
    return rules
  }

  /// `name: value; …`, every name one this reader knows.
  static func declarationsOf(_ text: String) throws -> [(String, String)] {
    try text.split(separator: ";").compactMap { declaration in
      let pair = declaration.split(separator: ":", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
      guard pair.count == 2, !pair[0].isEmpty else {
        if pair.allSatisfy(\.isEmpty) { return nil }
        throw Icon.Refusal(reason: "CSS declaration \(declaration)")
      }
      let name = pair[0].lowercased()
      if pair[1].contains("!important") { throw Icon.Refusal(reason: "CSS !important") }
      guard Properties.known(name) else { throw Icon.Refusal(reason: "property \(name)") }
      return (name, pair[1])
    }
  }
}

/// Reads the file's elements into what is drawn, refusing what it does not draw.
struct Reader {
  typealias Computed = [String: String]

  let root: XElement
  var rules: [Rule] = []
  var ids: [String: XElement] = [:]
  var viewport = CGSize(width: 100, height: 100)
  var colours: Set<String> = []

  init(_ root: XElement) { self.root = root }

  mutating func icon() throws -> Icon {
    guard root.name == "svg" else { throw Icon.Refusal(reason: "no SVG root") }
    var order = 0
    func collect(_ element: XElement) throws {
      if let id = element.attributes["id"], ids[id] == nil { ids[id] = element }
      if element.name == "style" {
        if let media = element.attributes["media"], !media.isEmpty, media != "all" { throw Icon.Refusal(reason: "style for a medium") }
        let found = try Rule.parse(element.text, from: order)
        order += found.count
        rules += found
      }
      for child in element.children where child.name != nil { try collect(child) }
    }
    try collect(root)
    rules.sort { ($0.specificity, $0.order) < ($1.specificity, $1.order) }

    let width = try size(root.attributes["width"]), height = try size(root.attributes["height"])
    var viewBox: CGRect
    if let box = root.attributes["viewBox"] {
      let n = try numbers(box)
      guard n.count == 4, n[2] > 0, n[3] > 0 else { throw Icon.Refusal(reason: "viewBox \(box)") }
      viewBox = CGRect(x: n[0], y: n[1], width: n[2], height: n[3])
    } else {
      guard let width, let height, width > 0, height > 0 else { throw Icon.Refusal(reason: "no viewBox and no size") }
      viewBox = CGRect(x: 0, y: 0, width: width, height: height)
    }
    viewport = viewBox.size
    let size = (width != nil && height != nil && width! > 0 && height! > 0) ? CGSize(width: width!, height: height!) : viewBox.size
    let aspect = try aspectOf(root.attributes["preserveAspectRatio"])
    if root.attributes["transform"] != nil { throw Icon.Refusal(reason: "transform on the root") }
    let computed = try compute(root, parent: [:])
    var nodes: [Icon.Node] = []
    if let node = try group(root, computed, children: root.children, transform: .identity) { nodes.append(node) }
    return Icon(viewBox: viewBox, size: size, aspect: aspect, nodes: nodes, colours: colours)
  }

  // MARK: Elements

  /// What draws nothing where it stands: definitions, descriptions, what only a reference draws.
  static let notDrawn: Set<String> = [
    "defs", "title", "desc", "metadata", "style", "linearGradient", "radialGradient", "clipPath", "mask", "filter",
    "marker", "pattern", "symbol", "script", "view", "cursor", "font", "font-face", "glyph", "missing-glyph",
    "hkern", "vkern", "color-profile",
  ]
  static let shapes: Set<String> = ["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]

  mutating func node(_ element: XElement, _ parent: Computed) throws -> Icon.Node? {
    guard let name = element.name, !Reader.notDrawn.contains(name) else { return nil }
    guard name == "g" || Reader.shapes.contains(name) else { throw Icon.Refusal(reason: "<\(name)>") }
    let computed = try compute(element, parent: parent)
    if computed["display"] == "none" { return nil }
    let transform = try transformOf(element.attributes["transform"])
    if name == "g" { return try group(element, computed, children: element.children, transform: transform) }
    guard let path = try geometry(element) else { return nil }
    try refuseUnsupported(computed, shape: true)
    let hidden = computed["visibility"] == "hidden" || computed["visibility"] == "collapse"
    let box = path.boundingBoxOfPath
    let fill = hidden ? nil : try painting(computed["fill"] ?? "black", opacity: try fraction(computed["fill-opacity"]), computed, box: box)
    var stroke: (Icon.Painting, Icon.Line)?
    if !hidden, let painted = try painting(computed["stroke"] ?? "none", opacity: try fraction(computed["stroke-opacity"]), computed, box: box) {
      let line = try lineOf(computed)
      if line.width > 0 { stroke = (painted, line) }
    }
    let order = (computed["paint-order"] ?? "normal").split(separator: " ")
    let strokeFirst = order.first == "stroke" || (order.first == "markers" && order.dropFirst().first == "stroke")
    let shape = Icon.Shape(path: path, fill: fill, evenOdd: computed["fill-rule"] == "evenodd", stroke: stroke, strokeFirst: strokeFirst)
    return Icon.Node(transform: transform, opacity: try fraction(computed["opacity"]), clip: try clipOf(computed, box: box), shape: shape, children: [])
  }

  mutating func group(_ element: XElement, _ computed: Computed, children: [XElement], transform: CGAffineTransform) throws -> Icon.Node? {
    try refuseUnsupported(computed, shape: false)
    var nodes: [Icon.Node] = []
    for child in children { if let node = try node(child, computed) { nodes.append(node) } }
    let box = nodes.reduce(CGRect.null) { $0.union(Reader.bounds(of: $1)) }
    return Icon.Node(transform: transform, opacity: try fraction(computed["opacity"]), clip: try clipOf(computed, box: box), shape: nil, children: nodes)
  }

  static func bounds(of node: Icon.Node) -> CGRect {
    var box = node.shape?.path.boundingBoxOfPath ?? .null
    for child in node.children { box = box.union(bounds(of: child)) }
    return box.isNull ? box : box.applying(node.transform)
  }

  func refuseUnsupported(_ c: Computed, shape: Bool) throws {
    for name in ["mask", "filter"] where (c[name] ?? "none") != "none" { throw Icon.Refusal(reason: name) }
    if shape { for name in ["marker", "marker-start", "marker-mid", "marker-end"] where (c[name] ?? "none") != "none" { throw Icon.Refusal(reason: "marker") } }
    if let blend = c["mix-blend-mode"], blend != "normal" { throw Icon.Refusal(reason: "mix-blend-mode") }
    if let effect = c["vector-effect"], effect != "none" { throw Icon.Refusal(reason: "vector-effect") }
    if c["transform-origin"] != nil { throw Icon.Refusal(reason: "transform-origin") }
  }

  /// A shape's outline in its own units; nil for one that draws nothing.
  func geometry(_ element: XElement) throws -> CGPath? {
    let a = element.attributes
    if a["pathLength"] != nil { throw Icon.Refusal(reason: "pathLength") }
    let n = { (key: String) throws -> CGFloat in try self.length(a[key]) ?? 0 }
    switch element.name {
    case "path":
      guard let d = a["d"], !d.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
      guard let read = SVGPath.parse(d) else { throw Icon.Refusal(reason: "a path it cannot read") }
      return read.path
    case "rect":
      let w = try n("width"), h = try n("height")
      guard w > 0, h > 0 else { return nil }
      var rx = try length(a["rx"]), ry = try length(a["ry"])
      if rx == nil { rx = ry }
      if ry == nil { ry = rx }
      let cx = min(max(rx ?? 0, 0), w / 2), cy = min(max(ry ?? 0, 0), h / 2)
      let rect = CGRect(x: try n("x"), y: try n("y"), width: w, height: h)
      return cx > 0 && cy > 0 ? CGPath(roundedRect: rect, cornerWidth: cx, cornerHeight: cy, transform: nil) : CGPath(rect: rect, transform: nil)
    case "circle":
      let r = try n("r")
      guard r > 0 else { return nil }
      return CGPath(ellipseIn: CGRect(x: try n("cx") - r, y: try n("cy") - r, width: 2 * r, height: 2 * r), transform: nil)
    case "ellipse":
      let rx = try n("rx"), ry = try n("ry")
      guard rx > 0, ry > 0 else { return nil }
      return CGPath(ellipseIn: CGRect(x: try n("cx") - rx, y: try n("cy") - ry, width: 2 * rx, height: 2 * ry), transform: nil)
    case "line":
      let path = CGMutablePath()
      path.move(to: CGPoint(x: try n("x1"), y: try n("y1")))
      path.addLine(to: CGPoint(x: try n("x2"), y: try n("y2")))
      return path
    case "polyline", "polygon":
      var list = try numbers(a["points"] ?? "", lenient: true)
      if list.count % 2 == 1 { list.removeLast() }
      guard list.count >= 4 else { return nil }
      let path = CGMutablePath()
      path.addLines(between: stride(from: 0, to: list.count, by: 2).map { CGPoint(x: list[$0], y: list[$0 + 1]) })
      if element.name == "polygon" { path.closeSubpath() }
      return path
    default: return nil
    }
  }

  // MARK: Properties

  /// An element's properties: those it inherits, its presentation attributes, the rules of the
  /// `<style>` that select it, its `style`, in that order.
  func compute(_ element: XElement, parent: Computed) throws -> Computed {
    var own: [String: String] = [:]
    for (key, value) in element.attributes {
      if key.hasPrefix("xmlns") || key.hasPrefix("data-") || key.hasPrefix("aria-") { continue }
      if key.contains(":") && key != "xlink:href" && !key.hasPrefix("xml:") { continue }
      if Properties.known(key) { own[key] = value.trimmingCharacters(in: .whitespaces); continue }
      if Properties.conditions.contains(key) { throw Icon.Refusal(reason: "attribute \(key)") }
    }
    for rule in rules where rule.matches(element) { for (key, value) in rule.declarations { own[key] = value } }
    if let style = element.attributes["style"] { for (key, value) in try Rule.declarationsOf(style) { own[key] = value } }
    var computed: Computed = [:]
    for name in Properties.inherited { if let value = parent[name] { computed[name] = value } }
    for (key, value) in own {
      if value == "inherit" { computed[key] = parent[key]; continue }
      if value == "initial" || value == "unset" { throw Icon.Refusal(reason: "\(value)") }
      computed[key] = value
    }
    return computed
  }

  /// A paint (`fill`, `stroke`) at an opacity, for a shape of that box; nil for none.
  mutating func painting(_ text: String, opacity: CGFloat, _ computed: Computed, box: CGRect) throws -> Icon.Painting? {
    let value = text.trimmingCharacters(in: .whitespaces)
    if value.lowercased().hasPrefix("url(") {
      guard let m = value.firstMatch(of: /url\(\s*['"]?#([^'")\s]+)['"]?\s*\)\s*(.*)/) else { throw Icon.Refusal(reason: "paint \(value)") }
      let fallback = String(m.2).trimmingCharacters(in: .whitespaces)
      guard let element = ids[String(m.1)] else { return fallback.isEmpty ? nil : try painting(fallback, opacity: opacity, computed, box: box) }
      guard element.name == "linearGradient" || element.name == "radialGradient" else { throw Icon.Refusal(reason: "paint of a <\(element.name ?? "?")>") }
      return try gradient(element, opacity: opacity, box: box)
    }
    guard let colour = try colour(value, current: computed["color"]) else { return nil }
    return .colour(colour.copy(alpha: colour.alpha * opacity)!)
  }

  mutating func colour(_ text: String, current: String?) throws -> CGColor? {
    let value = text.trimmingCharacters(in: .whitespaces).lowercased()
    if value == "none" { return nil }
    if value == "currentcolor" { return try colour(current ?? "black", current: "black") }
    guard let colour = CSSColour.read(value) else { throw Icon.Refusal(reason: "colour \(text)") }
    if colour.alpha > 0 { colours.insert(CSSColour.hex(colour)) }
    return colour
  }

  /// A gradient, its attributes and stops taken along its `href`s where it has none of its own.
  mutating func gradient(_ element: XElement, opacity: CGFloat, box: CGRect) throws -> Icon.Painting? {
    var chain = [element], seen: Set<ObjectIdentifier> = [ObjectIdentifier(element)]
    while let href = chain.last!.attributes["href"] ?? chain.last!.attributes["xlink:href"] {
      guard href.hasPrefix("#"), let next = ids[String(href.dropFirst())], next.name == "linearGradient" || next.name == "radialGradient" else {
        throw Icon.Refusal(reason: "gradient's href \(href)")
      }
      guard seen.insert(ObjectIdentifier(next)).inserted else { break }
      chain.append(next)
    }
    let attribute = { (key: String) in chain.lazy.compactMap { $0.attributes[key] }.first }
    let stopsOf = chain.first { $0.children.contains { $0.name == "stop" } }?.children.filter { $0.name == "stop" } ?? []
    if let spread = attribute("spreadMethod"), spread != "pad" { throw Icon.Refusal(reason: "spreadMethod \(spread)") }
    for one in chain { _ = try compute(one, parent: [:]) }
    var stops: [(CGFloat, CGColor)] = []
    var last: CGFloat = 0
    for stop in stopsOf {
      let c = try compute(stop, parent: [:])
      var offset = try fraction(stop.attributes["offset"] ?? "0", clamp: true)
      offset = max(offset, last); last = offset
      let base = try colour(c["stop-color"] ?? "black", current: c["color"]) ?? CGColor(gray: 0, alpha: 0)
      stops.append((offset, base.copy(alpha: base.alpha * (try fraction(c["stop-opacity"])))!))
    }
    guard let first = stops.first else { return nil }
    if stops.count == 1 { return .colour(first.1.copy(alpha: first.1.alpha * opacity)!) }
    let bbox = (attribute("gradientUnits") ?? "objectBoundingBox") == "objectBoundingBox"
    if bbox && (box.width <= 0 || box.height <= 0) { return nil }
    let units = bbox ? CGAffineTransform(a: box.width, b: 0, c: 0, d: box.height, tx: box.minX, ty: box.minY) : .identity
    let t = try transformOf(attribute("gradientTransform")).concatenating(units)
    let gradient = CGGradient(colorsSpace: CSSColour.srgb, colors: stops.map(\.1) as CFArray, locations: stops.map(\.0))!
    let lastColour = stops.last!.1
    let me = self
    let coordinate = { (key: String, fallback: String, across: CGFloat) throws -> CGFloat in try me.gradientLength(attribute(key) ?? fallback, bbox: bbox, across: across) }
    let w = viewport.width, h = viewport.height, diagonal = sqrt((w * w + h * h) / 2)
    if chain[0].name == "linearGradient" {
      let from = CGPoint(x: try coordinate("x1", "0%", w), y: try coordinate("y1", "0%", h))
      let to = CGPoint(x: try coordinate("x2", "100%", w), y: try coordinate("y2", "0%", h))
      if from == to { return .colour(lastColour.copy(alpha: lastColour.alpha * opacity)!) }
      return .linear(gradient, from: from, to: to, transform: t, alpha: opacity)
    }
    let centre = CGPoint(x: try coordinate("cx", "50%", w), y: try coordinate("cy", "50%", h))
    let radius = try coordinate("r", "50%", diagonal)
    if radius <= 0 { return .colour(lastColour.copy(alpha: lastColour.alpha * opacity)!) }
    let focus = CGPoint(x: attribute("fx") != nil ? try coordinate("fx", "", w) : centre.x, y: attribute("fy") != nil ? try coordinate("fy", "", h) : centre.y)
    return .radial(gradient, focus: focus, focusRadius: try coordinate("fr", "0%", diagonal), centre: centre, radius: radius, transform: t, alpha: opacity)
  }

  /// A clip path's outline in the element's units; nil for none.
  func clipOf(_ computed: Computed, box: CGRect) throws -> CGPath? {
    guard let value = computed["clip-path"], value != "none" else { return nil }
    guard let m = value.wholeMatch(of: /url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/) else { throw Icon.Refusal(reason: "clip-path \(value)") }
    // A reference to nothing clips nothing away, as a browser has it.
    guard let element = ids[String(m.1)] else { return nil }
    guard element.name == "clipPath" else { throw Icon.Refusal(reason: "clip-path to a <\(element.name ?? "?")>") }
    let own = try compute(element, parent: [:])
    if (own["clip-path"] ?? "none") != "none" { throw Icon.Refusal(reason: "a clip path clipped") }
    var t = try transformOf(element.attributes["transform"])
    if element.attributes["clipPathUnits"] == "objectBoundingBox" {
      t = t.concatenating(CGAffineTransform(a: box.width, b: 0, c: 0, d: box.height, tx: box.minX, ty: box.minY))
    }
    var clip: CGPath?
    for child in element.children {
      guard let name = child.name, !["title", "desc", "metadata"].contains(name) else { continue }
      guard Reader.shapes.contains(name) else { throw Icon.Refusal(reason: "<\(name)> in a clip path") }
      let c = try compute(child, parent: own)
      if c["display"] == "none" || c["visibility"] == "hidden" || c["visibility"] == "collapse" { continue }
      if (c["clip-path"] ?? "none") != "none" { throw Icon.Refusal(reason: "a clip path's shape clipped") }
      guard let path = try geometry(child) else { continue }
      var moved = try transformOf(child.attributes["transform"]).concatenating(t)
      guard let placed = path.copy(using: &moved) else { continue }
      let normal = placed.normalized(using: c["clip-rule"] == "evenodd" ? .evenOdd : .winding)
      clip = clip.map { $0.union(normal) } ?? normal
    }
    return clip ?? CGPath(rect: .zero, transform: nil)
  }

  func lineOf(_ c: Computed) throws -> Icon.Line {
    let width = try length(c["stroke-width"]) ?? 1
    let cap: CGLineCap = switch c["stroke-linecap"] ?? "butt" {
    case "butt": .butt
    case "round": .round
    case "square": .square
    default: throw Icon.Refusal(reason: "stroke-linecap")
    }
    let join: CGLineJoin = switch c["stroke-linejoin"] ?? "miter" {
    case "miter": .miter
    case "round": .round
    case "bevel": .bevel
    default: throw Icon.Refusal(reason: "stroke-linejoin")
    }
    let miter = max(1, try length(c["stroke-miterlimit"]) ?? 4)
    var dash: [CGFloat] = []
    if let text = c["stroke-dasharray"], text != "none" {
      if text.contains("%") { throw Icon.Refusal(reason: "stroke-dasharray in %") }
      dash = try numbers(text.replacingOccurrences(of: "px", with: ""))
      if dash.contains(where: { $0 < 0 }) || dash.reduce(0, +) <= 0 { dash = [] }
      if dash.count % 2 == 1 { dash += dash }
    }
    return Icon.Line(width: width, cap: cap, join: join, miter: miter, dash: dash, phase: try length(c["stroke-dashoffset"]) ?? 0)
  }

  // MARK: Values

  /// A length in user units: a number, `px` or not; nil for none.
  func length(_ text: String?) throws -> CGFloat? {
    guard var value = text?.trimmingCharacters(in: .whitespaces), !value.isEmpty else { return nil }
    if value.hasSuffix("px") { value.removeLast(2) }
    guard let number = Double(value) else { throw Icon.Refusal(reason: "length \(text!)") }
    return CGFloat(number)
  }

  /// The root's width or height: absolute units read, a percentage none.
  func size(_ text: String?) throws -> CGFloat? {
    guard let value = text?.trimmingCharacters(in: .whitespaces), !value.isEmpty, !value.hasSuffix("%") else { return nil }
    // An `em` of an image is the browser's 16 px.
    let units: [(String, CGFloat)] = [("px", 1), ("pt", 4.0 / 3), ("pc", 16), ("mm", 96 / 25.4), ("cm", 96 / 2.54), ("in", 96), ("rem", 16), ("em", 16)]
    for (unit, factor) in units where value.hasSuffix(unit) {
      guard let number = Double(value.dropLast(unit.count)) else { break }
      return CGFloat(number) * factor
    }
    guard let number = Double(value) else { throw Icon.Refusal(reason: "size \(value)") }
    return CGFloat(number)
  }

  /// A gradient's coordinate: a fraction of the box, or user units, a percentage of `across`.
  func gradientLength(_ text: String, bbox: Bool, across: CGFloat) throws -> CGFloat {
    let value = text.trimmingCharacters(in: .whitespaces)
    if value.hasSuffix("%") {
      guard let n = Double(value.dropLast()) else { throw Icon.Refusal(reason: "gradient \(text)") }
      return CGFloat(n) / 100 * (bbox ? 1 : across)
    }
    return try length(value) ?? 0
  }

  /// An opacity or an offset: a number or a percentage, 0 to 1; 1 for none.
  func fraction(_ text: String?, clamp: Bool = true) throws -> CGFloat {
    guard let value = text?.trimmingCharacters(in: .whitespaces), !value.isEmpty else { return 1 }
    let n: Double?
    if value.hasSuffix("%") { n = Double(value.dropLast()).map { $0 / 100 } } else { n = Double(value) }
    guard let n else { throw Icon.Refusal(reason: "number \(value)") }
    return min(1, max(0, CGFloat(n)))
  }

  func numbers(_ text: String, lenient: Bool = false) throws -> [CGFloat] {
    var found: [CGFloat] = []
    var rest = Substring(text)
    while true {
      rest = rest.drop { $0.isWhitespace || $0 == "," }
      if rest.isEmpty { break }
      guard let m = rest.prefixMatch(of: /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/), let n = Double(m.0) else {
        if lenient { break }
        throw Icon.Refusal(reason: "numbers \(text)")
      }
      found.append(CGFloat(n))
      rest = rest[m.range.upperBound...]
    }
    return found
  }

  func transformOf(_ text: String?) throws -> CGAffineTransform {
    guard let text, !text.trimmingCharacters(in: .whitespaces).isEmpty else { return .identity }
    var t = CGAffineTransform.identity
    var rest = Substring(text)
    while true {
      rest = rest.drop { $0.isWhitespace || $0 == "," }
      if rest.isEmpty { break }
      guard let m = rest.prefixMatch(of: /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/) else { throw Icon.Refusal(reason: "transform \(text)") }
      let n = try numbers(String(m.2))
      let one: CGAffineTransform
      switch (m.1, n.count) {
      case ("matrix", 6): one = CGAffineTransform(a: n[0], b: n[1], c: n[2], d: n[3], tx: n[4], ty: n[5])
      case ("translate", 1): one = CGAffineTransform(translationX: n[0], y: 0)
      case ("translate", 2): one = CGAffineTransform(translationX: n[0], y: n[1])
      case ("scale", 1): one = CGAffineTransform(scaleX: n[0], y: n[0])
      case ("scale", 2): one = CGAffineTransform(scaleX: n[0], y: n[1])
      case ("rotate", 1): one = CGAffineTransform(rotationAngle: n[0] * .pi / 180)
      case ("rotate", 3): one = CGAffineTransform(translationX: n[1], y: n[2]).rotated(by: n[0] * .pi / 180).translatedBy(x: -n[1], y: -n[2])
      case ("skewX", 1): one = CGAffineTransform(a: 1, b: 0, c: tan(n[0] * .pi / 180), d: 1, tx: 0, ty: 0)
      case ("skewY", 1): one = CGAffineTransform(a: 1, b: tan(n[0] * .pi / 180), c: 0, d: 1, tx: 0, ty: 0)
      default: throw Icon.Refusal(reason: "transform \(text)")
      }
      // Each function applies inside the ones before it.
      t = one.concatenating(t)
      rest = rest[m.range.upperBound...]
    }
    return t
  }

  func aspectOf(_ text: String?) throws -> Icon.Aspect {
    var aspect = Icon.Aspect()
    guard let words = text?.split(whereSeparator: \.isWhitespace).map(String.init), !words.isEmpty else { return aspect }
    var list = words
    if list.first == "defer" { list.removeFirst() }
    guard let align = list.first else { return aspect }
    if align == "none" { aspect.none = true } else {
      guard let m = align.wholeMatch(of: /x(Min|Mid|Max)Y(Min|Mid|Max)/) else { throw Icon.Refusal(reason: "preserveAspectRatio \(align)") }
      let place = ["Min": 0.0, "Mid": 0.5, "Max": 1.0]
      aspect.x = place[String(m.1)]!; aspect.y = place[String(m.2)]!
    }
    if list.count > 1 { aspect.slice = list[1] == "slice" }
    return aspect
  }
}

/// CSS colours: hex, `rgb()`, `hsl()`, and the named ones.
enum CSSColour {
  static let srgb = CGColorSpace(name: CGColorSpace.sRGB)!

  static func hex(_ colour: CGColor) -> String {
    let c = colour.converted(to: srgb, intent: .defaultIntent, options: nil)!.components!
    return "#" + c.prefix(3).map { String(format: "%02x", Int(($0 * 255).rounded())) }.joined()
  }

  static func read(_ value: String) -> CGColor? {
    if value == "transparent" { return CGColor(colorSpace: srgb, components: [0, 0, 0, 0]) }
    if let m = value.wholeMatch(of: /color\(\s*display-p3\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?)\s*)?\)/),
       let r = Double(m.1), let g = Double(m.2), let b = Double(m.3) {
      let alpha = m.4.flatMap { Double($0) }.map { m.5 == "%" ? $0 / 100 : $0 } ?? 1
      return CGColor(colorSpace: CGColorSpace(name: CGColorSpace.displayP3)!, components: [r, g, b, min(1, max(0, alpha))].map { CGFloat($0) })
    }
    if value.hasPrefix("#") {
      let digits = Array(value.dropFirst())
      guard [3, 4, 6, 8].contains(digits.count), digits.allSatisfy(\.isHexDigit) else { return nil }
      let full = digits.count <= 4 ? digits.flatMap { [$0, $0] } : digits
      let v = stride(from: 0, to: full.count, by: 2).map { CGFloat(Int(String(full[$0..<$0 + 2]), radix: 16)!) / 255 }
      return CGColor(colorSpace: srgb, components: [v[0], v[1], v[2], v.count > 3 ? v[3] : 1])
    }
    if let m = value.wholeMatch(of: /(rgba?|hsla?)\(([^)]*)\)/) {
      let parts = String(m.2).split { $0 == "," || $0 == " " || $0 == "/" }.map(String.init)
      guard parts.count == 3 || parts.count == 4 else { return nil }
      func number(_ s: String, percent: CGFloat) -> CGFloat? {
        if s.hasSuffix("%") { return Double(s.dropLast()).map { CGFloat($0) / 100 * percent } }
        return Double(s.replacingOccurrences(of: "deg", with: "")).map { CGFloat($0) }
      }
      let alpha = parts.count == 4 ? number(parts[3], percent: 1) : 1
      guard let alpha else { return nil }
      if m.1.hasPrefix("rgb") {
        guard let r = number(parts[0], percent: 255), let g = number(parts[1], percent: 255), let b = number(parts[2], percent: 255) else { return nil }
        return CGColor(colorSpace: srgb, components: [r, g, b].map { min(255, max(0, $0)) / 255 } + [min(1, max(0, alpha))])
      }
      guard let h = number(parts[0], percent: 360), let s = number(parts[1], percent: 1), let l = number(parts[2], percent: 1) else { return nil }
      let f = { (n: CGFloat) -> CGFloat in
        let k = (n + h / 30).truncatingRemainder(dividingBy: 12), a = s * min(l, 1 - l)
        return l - a * max(-1, min(k - 3, 9 - k, 1))
      }
      return CGColor(colorSpace: srgb, components: [f(0), f(8), f(4), min(1, max(0, alpha))])
    }
    return named[value].map { read("#" + $0)! }
  }

  static let named: [String: String] = {
    let list = """
    aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4
    black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0
    chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff
    darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9
    darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000
    darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f
    darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969
    dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc
    ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080
    honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa
    lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff
    lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1
    lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899
    lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000
    mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371
    mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585
    midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080
    oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa
    palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f
    pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f
    royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee
    sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa
    springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0
    violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32
    """.split(whereSeparator: \.isWhitespace).map(String.init)
    return Dictionary(uniqueKeysWithValues: stride(from: 0, to: list.count, by: 2).map { (list[$0], list[$0 + 1]) })
  }()
}
