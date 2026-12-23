import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// The painter on the live picture: what it paints is in the pieces, as the web's painter has it
/// (apps/web/src/components/canvas/__tests__/painter.spec.ts); nothing of its own.
@Suite(.serialized) struct LivePainterTests {
  /// The nodes of items of the core's, with the icon `known` drawn by the one of postgresql.
  func nodes(_ json: String) throws -> [Picture.Node] {
    let items = try JSONDecoder().decode([Picture.Item].self, from: Data(json.utf8))
    let known = try #require(library.icon(named: "postgresql"))
    var maker = Picture.Maker(faces: faces, pictures: ["known": known])
    try maker.layOut(items, measure: Core.measuredWith(faces))
    return items.compactMap { maker.node($0, Picture.Style()) }
  }

  /// A text's key, by the short way for a plain one, is the text as the core measured it.
  @Test func aTextIsMeasuredAsTheCoreSetsItWhicheverWayItIsRead() throws {
    var random = SystemRandomNumberGenerator()
    let alphabet: [Character] = ["a", "b", " ", " ", "\t", "\n", "é"]
    for _ in 0..<2000 {
      let text = String((0..<Int.random(in: 0...8, using: &random)).map { _ in alphabet.randomElement(using: &random)! })
      for keep in [false, true] {
        let item = try JSONDecoder().decode(Picture.Item.self, from: JSONSerialization.data(withJSONObject: ["type": "text", "text": text, "keepSpaces": keep]))
        #expect(Picture.Maker.key(item).text == Picture.Maker.normalised(text, keepSpaces: keep), "\(text.debugDescription) keep \(keep)")
      }
    }
  }

  /// A logo on white, smaller, where the theme is dark, as its tile says; as it is in the light.
  @Test func aLogoStandsOnItsTileInTheDark() throws {
    let logo = try nodes(#"[{"type":"image","icon":"known","title":"Known","part":"icon","tile":{"pad":2,"r":6},"x":10,"y":20,"width":40,"height":18}]"#)
    let dark = Recording(), light = Recording()
    Painter.paint(logo, on: dark, visible: CGRect(x: 0, y: 0, width: 100, height: 100), scale: 2, theme: .dark)
    Painter.paint(logo, on: light, visible: CGRect(x: 0, y: 0, width: 100, height: 100), scale: 2, theme: .light)
    let ground = try #require(dark.fills.first)
    #expect(ground.0.boundingBox == CGRect(x: 10, y: 20, width: 40, height: 18))
    #expect(ground.0 == CGPath(roundedRect: CGRect(x: 10, y: 20, width: 40, height: 18), cornerWidth: 6, cornerHeight: 6, transform: nil))
    #expect(hex(ground.1) == "#ffffff")
    #expect(dark.images.map(\.1) == [CGRect(x: 12, y: 22, width: 36, height: 14)])
    #expect(light.fills.isEmpty)
    #expect(light.images.map(\.1) == [CGRect(x: 10, y: 20, width: 40, height: 18)])
  }

  /// Far out the core draws the small print as bars (`names`); the painter makes none of its own.
  @Test func theLivePictureHasNoBarsOfThePainters() throws {
    let text = try nodes(#"[{"type":"text","x":0,"y":20,"text":"Small print","font":{"size":10}}]"#)
    let far = Recording()
    Painter.paint(text, on: far, visible: CGRect(x: 0, y: 0, width: 200, height: 100), scale: 0.1, theme: .light, bars: false)
    #expect(far.texts.map(\.text) == ["Small print"])
    #expect(!far.calls.contains { if case .bar = $0 { true } else { false } })
  }

  /// A card's border is two rectangles: its ground under all of it, and the line half a pixel in
  /// with corners of its own; a card's shadow and a note's are in the picture, to a thousandth.
  @Test func bordersAndShadowsAreThePictures() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.change("add_box", Arguments(["name": "Sticky note", "kind": "box", "shape": "stickyNote", "description": "Ask legal"]))
    _ = try await session.keepPicture()
    let pieces = try await session.pieces(faces: faces, icons: library).pieces
    let customer = try #require(pieces.first { $0.thing == "Customer" && $0.of == "card" })
    let room = try #require(customer.rect)
    let painted = Recording()
    Painter.paint(customer.nodes, on: painted, visible: customer.box, scale: 2, theme: .light, bars: false)
    let shadow = try #require(painted.fills.first)
    #expect(abs(shadow.1.alpha - 0.035) < 0.0005, "shadow-xs: \(shadow.1.alpha)")
    #expect(painted.fills.contains { $0.0.boundingBox == room && $0.1.alpha == 1 }, "the ground under all of the border")
    #expect(painted.strokes.contains { $0.0.boundingBox == room.insetBy(dx: 0.5, dy: 0.5) }, "the line half a pixel in")
    let note = try #require(pieces.first { $0.of == "note" || $0.name == "Sticky note" })
    let sheets = Recording()
    Painter.paint(note.nodes, on: sheets, visible: note.box, scale: 2, theme: .light, bars: false)
    let faint = sheets.fills.filter { $0.1.alpha < 0.1 }
    #expect(faint.count == 7, "seven sheets of the note's shadow")
    #expect(faint.allSatisfy { abs($0.1.alpha - 0.02) < 0.0005 })
  }

  /// The canvas has both levels the core draws, kept up alike; a tile takes the one of its zoom,
  /// as the core's `level_at` says (0.4 and closer: all of it).
  @Test func aTilePaintsTheLevelOfItsZoom() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.keepPicture()
    #expect(try await session.pieces(ids: [], zoom: LiveCanvas.near, faces: faces).level == "full")
    #expect(try await session.pieces(ids: [], zoom: LiveCanvas.near.nextDown, faces: faces).level == "names")
    _ = try await session.liveCanvas(zoom: 1, faces: faces, icons: library)
    var canvas = try await session.liveCanvas(zoom: 0.1, faces: faces, icons: library).canvas
    #expect(canvas.far?.map(\.id) == canvas.near?.map(\.id))
    _ = try await session.change("edit_box", Arguments(["box_id": "Customer", "name": "Shopper"]))
    canvas = try await session.liveCanvas(faces: faces, icons: library).canvas
    let fresh = try await session.pieces(zoom: 0.1, faces: faces, icons: library).pieces
    #expect(canvas.far?.map(\.id) == fresh.map(\.id))
    let area = canvas.bounds
    let texts = { (nodes: [Picture.Node]) -> Int in
      let r = Recording(); Painter.paint(nodes, on: r, visible: area, scale: 1, theme: .light, bars: false); return r.texts.count
    }
    #expect(texts(canvas.nodes(in: area, zoom: 0.1)) < texts(canvas.nodes(in: area, zoom: 1)), "far out, fewer texts: the small print is bars")
    #expect(texts(canvas.nodes(in: area, zoom: 0.1)) == texts(fresh.flatMap(\.nodes)))
  }
}
