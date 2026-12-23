import CoreGraphics
import CoreText
import Foundation
import Testing
@testable import DrillgramKit

/// The repository, from this file: apps/apple/DrillgramKit/Tests/DrillgramKitTests/.
let repository = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
/// The page's fonts, which the app bundles as they are.
let faces = try! Faces(directory: repository.appendingPathComponent("apps/web/src/assets/fonts"))

/// What a painter drew, call by call, in the picture's units.
final class Recording: Surface {
  enum Call {
    case fill(CGPath, CGColor)
    case stroke(CGPath, CGColor, Stroke)
    case text(DrawnText, CGColor)
    case bar(CGRect)
    case image(Icon, CGRect)
  }

  var calls: [Call] = []
  private var transforms: [CGAffineTransform] = [.identity]
  var layers = 0

  func save() { transforms.append(transforms.last!) }
  func restore() { transforms.removeLast() }
  func concat(_ t: CGAffineTransform) { transforms[transforms.count - 1] = t.concatenating(transforms.last!) }
  func beginLayer(opacity: CGFloat) { layers += 1; save() }
  func endLayer() { restore() }
  func fill(_ path: CGPath, _ colour: CGColor) {
    var t = transforms.last!
    calls.append(.fill(path.copy(using: &t)!, colour))
  }
  func stroke(_ path: CGPath, _ colour: CGColor, _ style: Stroke) {
    var t = transforms.last!
    calls.append(.stroke(path.copy(using: &t)!, colour, style))
  }
  func text(_ text: DrawnText, _ colour: CGColor, halo: CGColor?) { calls.append(.text(text.moved(by: transforms.last!), colour)) }
  func bar(_ rect: CGRect, _ colour: CGColor) { calls.append(.bar(rect.applying(transforms.last!))) }
  func image(_ icon: Icon, in rect: CGRect) { calls.append(.image(icon, rect.applying(transforms.last!))) }

  var texts: [DrawnText] { inks.map(\.0) }
  /// Each text drawn with its colour.
  var inks: [(DrawnText, CGColor)] { calls.compactMap { if case .text(let t, let c) = $0 { (t, c) } else { nil } } }
  /// Each icon drawn, in its box.
  var images: [(Icon, CGRect)] { calls.compactMap { if case .image(let i, let r) = $0 { (i, r) } else { nil } } }
  var fills: [(CGPath, CGColor)] { calls.compactMap { if case .fill(let p, let c) = $0 { (p, c) } else { nil } } }
  var strokes: [(CGPath, CGColor, Stroke)] { calls.compactMap { if case .stroke(let p, let c, let s) = $0 { (p, c, s) } else { nil } } }
}

/// `#rrggbb` of a colour.
func hex(_ colour: CGColor) -> String {
  let c = colour.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil)!.components!
  return "#" + c.prefix(3).map { String(format: "%02x", Int(($0 * 255).rounded())) }.joined()
}

@Suite struct PainterTests {
  /// Three cards, a line with a label, a card with Markdown in its text and one emoji in a name.
  static let small = try! Workspace(json: Data(#"""
  {"model":{"objects":[
    {"id":"Customer","kind":"person","name":"Customer"},
    {"id":"Shop","kind":"softwareSystem","name":"Shop 🚚","description":"**Fast** delivery, _every_ day"},
    {"id":"Bank","kind":"softwareSystem","name":"Bank","external":true}],
   "connections":[{"id":"c1","from":"Customer","to":"Shop","label":"Buys from"},{"id":"c2","from":"Shop","to":"Bank"}]},
   "views":[{"id":"landscape","positions":{"Customer":{"x":40,"y":40},"Shop":{"x":40,"y":360},"Bank":{"x":440,"y":360}},"connections":["c1","c2"]}]}
  """#.utf8))

  let scene = Scene(workspace: PainterTests.small, view: "landscape", faces: faces)
  /// The core keeps the widths it was given on each thread: drawn with them forgotten, the picture
  /// says every run the app measured, whichever test ran on the thread before.
  let fresh = try! Picture.of(workspace: PainterTests.small, view: "landscape", faces: faces, forget: true)

  func painted() throws -> Recording {
    let picture = try #require(scene.picture, "drawn: \(scene.failure ?? "")")
    let surface = Recording()
    Painter.paint(picture, on: surface, visible: CGRect(x: 0, y: 0, width: picture.width, height: picture.height), scale: 1)
    return surface
  }

  /// Where a card stands in the picture: the diagram is moved into it as the display list says.
  func frame(_ id: String) throws -> CGRect {
    let card = try #require(scene.cards.first { $0.id == id })
    return card.frame.offsetBy(dx: -scene.bounds.minX, dy: -scene.bounds.minY)
  }

  @Test func theCoreIsAskedOnlyForTheRunsNoneOfItsFontsDrawsAndTheirWidthsAreCoreTexts() throws {
    let picture = fresh
    #expect(picture.measured.map(\.run).contains("🚚"), "the emoji is measured by the app: \(picture.measured)")
    #expect(!picture.measured.contains { $0.run.contains("Shop") || $0.run.contains("Customer") }, "text the core's fonts draw is the core's to measure")
    let truck = try #require(picture.measured.first { $0.run == "🚚" })
    let font = faces.clientFont(family: "sans", weight: 600, size: 15)
    #expect(abs(truck.width - Faces.width(of: "🚚", in: font)) < 0.001)
  }

  @Test func eachTextIsDrawnInTheFacesOfThePageAtThePlaceTheCoreLaidItOut() throws {
    let drawn = try painted()
    let customer = try #require(drawn.texts.first { $0.text == "Customer" })
    #expect(customer.runs.map(\.face) == ["geist-latin-600"])
    #expect(customer.runs[0].size == 15)
    // Centred on its card, as the core centred it, by the core's width.
    let card = try frame("Customer")
    #expect(abs(customer.runs[0].origin.x + customer.width / 2 - card.midX) < 0.01)
    let label = try #require(drawn.texts.first { $0.text == "Buys from" })
    #expect(label.runs.map(\.face) == ["geist-latin-500"] && label.runs[0].size == 12)
    // The Markdown of the card's text, as plain lines, in the text's font.
    let markdown = drawn.texts.filter { $0.runs.first?.size == 11 }.map(\.text).joined(separator: " ")
    #expect(markdown.contains("Fast delivery, every day"), "\(drawn.texts.map(\.text))")
    #expect(!drawn.texts.contains { $0.text.contains("**") })
  }

  @Test func anEmojiIsDrawnByCoreTextBetweenTheRunsOfTheCoresFontsAsWideAsMeasured() throws {
    let drawn = try painted()
    let name = try #require(drawn.texts.first { $0.text == "Shop 🚚" })
    #expect(name.runs.map(\.text) == ["Shop ", "🚚"])
    #expect(name.runs.map(\.face) == ["geist-latin-600", "client"])
    let measured = try #require(fresh.measured.first { $0.run == "🚚" })
    #expect(abs(name.runs[1].origin.x - name.runs[0].origin.x - name.runs[0].width) < 0.001, "the emoji starts where the core's run ends")
    #expect(abs(name.runs[1].width - measured.width) < 0.001)
    #expect(abs(name.width - name.runs[0].width - name.runs[1].width) < 0.001)
  }

  @Test func theCardsAndTheLinesAreDrawnAsTheDisplayListSays() throws {
    let drawn = try painted()
    let card = try frame("Customer")
    // The card's box, white, where the card stands.
    #expect(drawn.fills.contains { path, colour in hex(colour) == "#ffffff" && abs(path.boundingBoxOfPath.midX - card.midX) < 1 && abs(path.boundingBoxOfPath.width - card.width) < 2 })
    // The line from the Customer down to the Shop, in the muted colour, and its arrowhead filled at its end.
    let shop = try frame("Shop")
    let line = try #require(drawn.strokes.first { path, _, style in style.width == 1.5 && path.boundingBoxOfPath.minY >= card.maxY - 1 && path.boundingBoxOfPath.maxY <= shop.minY + 1 && path.boundingBoxOfPath.height > 100 })
    #expect(hex(line.1) == hex(Palette.colour(of: .token("muted-foreground"))!))
    #expect(drawn.fills.contains { path, colour in hex(colour) == hex(line.1) && abs(path.boundingBoxOfPath.maxY - shop.minY) < 2 && path.boundingBoxOfPath.width < 16 })
    // The label on paper over the line.
    let label = try #require(drawn.texts.first { $0.text == "Buys from" })
    #expect(drawn.fills.contains { path, colour in hex(colour) == hex(Palette.colour(of: .token("canvas"))!) && path.boundingBoxOfPath.contains(CGPoint(x: label.runs[0].origin.x + 1, y: label.runs[0].origin.y - 2)) })
  }

  @Test func everyTextOfTheDisplayListIsDrawnAndOnlyWhatLiesInSight() throws {
    let picture = try #require(scene.picture)
    let all = Recording()
    Painter.paint(picture, on: all, visible: CGRect(x: 0, y: 0, width: picture.width, height: picture.height), scale: 1)
    #expect(all.texts.count == picture.texts, "one drawn text a text of the list")
    let card = try frame("Bank"), part = Recording()
    Painter.paint(picture, on: part, visible: card.insetBy(dx: 20, dy: 20), scale: 1)
    #expect(part.texts.map(\.text).contains("Bank") && !part.texts.map(\.text).contains("Customer"))
  }

  @Test func textUnderEightPixelsOfTheScreenIsABar() throws {
    let picture = try #require(scene.picture)
    let far = Recording()
    Painter.paint(picture, on: far, visible: CGRect(x: 0, y: 0, width: picture.width, height: picture.height), scale: 0.3)
    #expect(far.texts.isEmpty && far.calls.contains { if case .bar = $0 { true } else { false } })
  }

  /// A view the core does not draw yet says so, and draws nothing of its own instead.
  @Test func aViewOfNothingHasAnEmptyPicture() throws {
    let empty = Scene(workspace: PainterTests.small, view: "no-such-view", faces: faces)
    #expect(empty.cards.isEmpty)
  }
}

/// The fonts the app draws with are those the core measures with: a run drawn in a bundled face is
/// as wide as the core says (`text_layout`), within 0.15 px, at every weight and in Geist Mono.
@Suite struct FacesTests {
  static let samples = ["Support Desk", "Warehouse Worker – Shipping Carrier", "Größe, Ölfeld & Straße", "Привет, мир", "Tiếng Việt có dấu", "AVATAR Type 0123456789", "fi fl ffi — “quotes”"]

  func coreWidth(_ role: String, _ text: String) throws -> Double {
    let request = try JSONSerialization.data(withJSONObject: ["asks": [["op": "width", "role": role, "text": text]]])
    let answer = try #require(try JSONSerialization.jsonObject(with: Core.ask("text_layout", request)) as? [String: Any])
    return try #require((answer["answers"] as? [Double])?.first, "\(answer)")
  }

  @Test(arguments: [("small", 400), ("label", 500), ("name", 600), ("constraint", 400), ("operator", 600)])
  func aRunInABundledFaceIsAsWideAsTheCoreSays(role: String, weight: Int) throws {
    let font = try #require(Core.roles.first { $0.name == role })
    #expect(font.weight == weight)
    for sample in FacesTests.samples {
      let runs = try #require(faces.runs(of: sample, family: font.family, weight: font.weight))
      let drawn = runs.reduce(0.0) { $0 + Faces.width(of: $1.text, in: faces.font(face: $1.face, size: font.size)) }
      let said = try coreWidth(role, sample)
      #expect(abs(drawn - said) < 0.15, "\(role) \(sample): Core Text \(drawn), the core \(said)")
    }
  }

  @Test func theFacesAreTheStaticInstancesTheCoreMeasuresWith() throws {
    #expect(faces.faces.count == 27)
    let latin = try #require(faces.faces.first { $0.name == "geist-latin-500" })
    #expect(latin.family == "sans" && latin.weight == 500)
    #expect(CTFontGetUnitsPerEm(faces.font(face: latin, size: 12)) == 8192)
    // A run goes to the last declared face whose range holds all of it, as a browser takes it.
    #expect(faces.runs(of: "Привет", family: "sans", weight: 400)?.map(\.face.name) == ["geist-cyrillic-400"])
  }
}

/// What the Swift tables copy of the web: they must stay what the web says.
@Suite struct PaletteTests {
  func source(_ path: String) throws -> String { try String(contentsOf: repository.appendingPathComponent(path), encoding: .utf8) }

  @Test func theThemesColoursAreTheExportsLightTheme() throws {
    let palette = try source("apps/web/src/export/palette.ts")
    let block = try #require(palette.range(of: "export const LIGHT = {").map { palette[$0.upperBound...] }?.prefix { $0 != "}" })
    let pairs = block.matches(of: /'?([\w-]+)'?: '(oklch\([^)]*\))'/).map { (String($0.1), String($0.2)) }
    #expect(pairs.count >= 20)
    #expect(Dictionary(uniqueKeysWithValues: pairs) == Palette.light)
    #expect(Palette.hex(oklch: "oklch(0.985 0 0)") == "#fafafa")
    #expect(Palette.hex(oklch: "oklch(0.577 0.245 27.325)") == "#e7000b")
  }

  @Test func lineAndFillColoursAreTheModels() throws {
    let model = try source("packages/model/src/diagram/model.ts")
    for (name, table) in [("LINE_COLOUR_HEX", Palette.lines), ("FILL_COLOUR_HEX", Palette.fills)] {
      let block = try #require(model.range(of: "export const \(name)").map { model[$0.upperBound...] }?.prefix { $0 != "}" })
      let pairs = block.matches(of: /(\w+): '(#[0-9a-f]{6})'/).map { (String($0.1), String($0.2)) }
      #expect(Dictionary(uniqueKeysWithValues: pairs) == table, "\(name)")
    }
  }

  @Test func theKindsSignsAreTheExportsLucideIcons() throws {
    let svg = try source("apps/web/src/export/itemElement.ts")
    let block = try #require(svg.range(of: "const KIND_SHAPES").map { svg[$0.upperBound...] }?.prefix { $0 != "}" })
    let pairs = block.matches(of: /(\w+):\s*'([^']*)'/).map { (String($0.1), String($0.2)) }
    #expect(pairs.count == 8)
    #expect(Dictionary(uniqueKeysWithValues: pairs) == Shapes.kinds)
  }
}

@Suite struct PathTests {
  @Test func anSVGPathIsReadWithItsCommandsAbsoluteAndRelative() throws {
    let path = try #require(SVGPath.parse("M 770 100 L 1162 100 Q 1170 100 1170 108 L 1170 330"))
    #expect(path.path.boundingBoxOfPath == CGRect(x: 770, y: 100, width: 400, height: 230))
    #expect(path.end == CGPoint(x: 1170, y: 330))
    #expect(path.angle.map { abs($0 - .pi / 2) < 1e-9 } == true, "down at its end")
    let relative = try #require(SVGPath.parse("M10 10h5v5H0V0zm1 1l2 2c1 0 2 0 3 3s1 1 2 2"))
    #expect(relative.path.boundingBoxOfPath.minX == 0 && relative.path.boundingBoxOfPath.maxY == 18)
    #expect(relative.end == CGPoint(x: 18, y: 18), "m1 1 from where z went back to, 10 10")
  }

  @Test func anArcGoesThroughItsEndsAndBulgesTheWayItsFlagsSay() throws {
    let arc = try #require(SVGPath.parse("M0 0a10 10 0 0 1 20 0"))
    let box = arc.path.boundingBoxOfPath
    #expect(abs(box.minX) < 1e-6 && abs(box.maxX - 20) < 1e-6)
    #expect(abs(box.minY + 10) < 0.01 && abs(box.maxY) < 1e-6, "sweep 1 from left to right bulges up: \(box)")
    #expect(arc.end == CGPoint(x: 20, y: 0))
  }
}

/// The styles of a frame are the web's (groupStyles.ts), in its order, with its clouds.
@Suite struct GroupStyleTests {
  @Test func theStylesOfAFrameAreTheWebs() throws {
    let source = try String(contentsOf: repository.appendingPathComponent("apps/web/src/components/canvas/groupStyles.ts"), encoding: .utf8)
    let rows = source.matches(of: /(?m)^\s+(\w+): \{ label: '([^']*)', cloud: '([^']*)', colour: '(#[0-9a-f]{6})', dashed: (true|false)(, tinted: true)?(?:, icon: '([^']*)')? \},/)
    let web = rows.map { row in
      GroupStyles.Look(id: String(row.1), label: String(row.2), cloud: String(row.3), colour: String(row.4), dashed: row.5 == "true", tinted: row.6 != nil, icon: row.7.map(String.init))
    }
    #expect(web.count >= 25)
    #expect(web == GroupStyles.all)
    let clouds = try #require(source.firstMatch(of: /GROUP_STYLE_CLOUDS = \[([^\]]*)\]/)).1.matches(of: /'([^']*)'/).map { String($0.1) }
    #expect(clouds == GroupStyles.clouds)
    // Every style named in the model, and no other.
    let model = try String(contentsOf: repository.appendingPathComponent("packages/model/src/diagram/model.ts"), encoding: .utf8)
    let block = try #require(model.firstMatch(of: /GROUP_STYLES = \[([^\]]*)\]/)).1
    #expect(Set(block.matches(of: /'(\w+)'/).map { String($0.1) }) == Set(GroupStyles.all.map(\.id)))
  }
}
