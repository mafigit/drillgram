import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// The icons the app carries, as apps/apple/bin/icons put them for it (bin/check runs it first).
let library = Icons(directory: repository.appendingPathComponent("apps/apple/build/icons"))

/// A picture drawn by itself into a bitmap of `size` points, y down, on nothing.
func pixels(of icon: Icon, size: Int, in rect: CGRect? = nil) -> (Int, Int) -> (r: Int, g: Int, b: Int, a: Int) {
  let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: size * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
  ctx.translateBy(x: 0, y: CGFloat(size)); ctx.scaleBy(x: 1, y: -1)
  icon.draw(in: ctx, rect: rect ?? CGRect(x: 0, y: 0, width: size, height: size))
  let data = ctx.data!.assumingMemoryBound(to: UInt8.self)
  let copy = Array(UnsafeBufferPointer(start: data, count: size * size * 4))
  return { x, y in let i = (y * size + x) * 4; return (Int(copy[i]), Int(copy[i + 1]), Int(copy[i + 2]), Int(copy[i + 3])) }
}

@Suite struct IconTests {
  /// A card with an AWS icon, a Brands icon and a picture of a set of the workspace's own (#104),
  /// and a card with an icon this reader does not draw (Bitcoin's uses a filter).
  static let workspace = try! Workspace(json: Data(#"""
  {"model":{"objects":[
    {"id":"Shop","kind":"softwareSystem","name":"Shop","icons":["aws-amazon-api-gateway","postgresql","acme:crate"]},
    {"id":"Coin","kind":"softwareSystem","name":"Coin","icons":["bitcoin"]}],
   "connections":[]},
   "iconSets":[{"prefix":"acme","name":"Acme symbols","licence":"Own work","author":"Acme","icons":{"crate":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><rect width=\"10\" height=\"10\" fill=\"#123456\"/><circle cx=\"5\" cy=\"5\" r=\"3\" fill=\"#abcdef\"/></svg>"}}],
   "views":[{"id":"landscape","positions":{"Shop":{"x":40,"y":40},"Coin":{"x":400,"y":40}},"connections":[]}]}
  """#.utf8))

  let scene = Scene(workspace: IconTests.workspace, view: "landscape", faces: faces, icons: library)

  func painted(_ theme: Theme = .light) throws -> Recording {
    let picture = try #require(scene.picture, "drawn: \(scene.failure ?? "")")
    let surface = Recording()
    Painter.paint(picture, on: surface, visible: CGRect(x: 0, y: 0, width: picture.width, height: picture.height), scale: 1, theme: theme)
    return surface
  }

  func frame(_ id: String) throws -> CGRect {
    let card = try #require(scene.cards.first { $0.id == id })
    return card.frame.offsetBy(dx: -scene.bounds.minX, dy: -scene.bounds.minY)
  }

  @Test func theAppCarriesTheWebsIconsUnchangedWithTheirNotice() throws {
    let folder = repository.appendingPathComponent("apps/apple/build/icons")
    #expect(library.names.count == 6068, "every icon of the web's library, the allow-list's and Cloudflare's")
    let aws = try #require(library.data(named: "aws-amazon-api-gateway"))
    let web = repository.appendingPathComponent("node_modules/.pnpm/@thesvg+static@4.0.14/node_modules/@thesvg/static/dist/svg/aws-amazon-api-gateway/default.svg")
    #expect(aws == (try Data(contentsOf: web)), "byte for byte the file theSVG publishes")
    #expect(library.data(named: "cf-r2") == (try Data(contentsOf: repository.appendingPathComponent("apps/web/tech-icons-cloudflare/r2.svg"))))
    let notice = try String(contentsOf: folder.appendingPathComponent("NOTICE.txt"), encoding: .utf8)
    #expect(notice.contains("AWS Architecture Icons: (c) Amazon Web Services, Inc., CC BY-ND 2.0"))
    #expect(notice.contains("Creative Commons Attribution 4.0"))
    #expect(notice.contains("\n- postgresql.svg") == false, "PostgreSQL's is CC0: named by no line")
    #expect(notice.contains("\n- azure-arc-postgresql.svg (MIT)"), "an MIT icon named with its licence")
    #expect(Icons.notice(in: folder) == notice)
  }

  /// What the core is given of the app's icons (`appIcons`): each one's name, title, set and
  /// licence, as the web's library has them, one for each icon the app carries.
  @Test func theAppCarriesWhatTheCoreIsGivenOfItsIcons() throws {
    struct Given: Decodable { let name, title, set, licence: String }
    let given = try JSONDecoder().decode([Given].self, from: try #require(library.catalogue()))
    #expect(given.count == 6068 && Set(given.map(\.name)) == library.names, "every icon, once")
    let r2 = try #require(given.first { $0.name == "cf-r2" })
    #expect(r2.set == "cloudflare" && r2.licence == "CC-BY-4.0", "\(r2)")
    #expect(given.allSatisfy { !$0.title.isEmpty && !$0.set.isEmpty && !$0.licence.isEmpty })
  }

  @Test func aCardsIconsAreDrawnInTheirBoxesFromTheDisplayList() throws {
    let drawn = try painted()
    let card = try frame("Shop")
    let aws = try #require(library.icon(named: "aws-amazon-api-gateway"))
    let postgres = try #require(library.icon(named: "postgresql"))
    let images = drawn.images.filter { card.contains(CGPoint(x: $0.1.midX, y: $0.1.midY)) }
    #expect(images.count == 3, "\(drawn.images.map(\.1))")
    #expect(images.contains { $0.0 === aws } && images.contains { $0.0 === postgres })
    #expect(images.allSatisfy { $0.1.width == 26 && $0.1.height == 26 }, "as the display list boxes an icon on a card")
    // Left to right, each a little over the one before.
    #expect(images.map(\.1.minX) == images.map(\.1.minX).sorted())
    let custom = try #require(images.first { $0.0 !== aws && $0.0 !== postgres })
    #expect(custom.0.colours == ["#123456", "#abcdef"])
  }

  /// AWS's icons pass on unchanged (CC BY-ND): drawn in the colours of the file, not the theme's.
  @Test func anAWSIconIsDrawnInItsOwnColoursInEveryTheme() throws {
    let aws = try #require(library.icon(named: "aws-amazon-api-gateway"))
    #expect(aws.colours == ["#8c4fff", "#ffffff"], "the file's fills: #8C4FFF and white")
    let at = pixels(of: aws, size: 64)
    #expect(at(2, 2) == (0x8c, 0x4f, 0xff, 255), "its ground, exactly")
    for theme in [Theme.light, .dark] {
      let drawn = try painted(theme)
      let box = try #require(drawn.images.first { $0.0 === aws }?.1)
      #expect(box.width == (theme.dark ? 22 : 26), "inside its white chip in the dark")
    }
  }

  @Test func anIconTheReaderDoesNotDrawIsNotOfferedAndNotDrawn() throws {
    #expect(library.names.contains("bitcoin"))
    #expect(throws: Icon.Refusal.self) { try Icon.read(library.data(named: "bitcoin")!) }
    #expect(library.icon(named: "bitcoin") == nil)
    #expect(!library.offered(for: IconTests.workspace).keys.contains("bitcoin"))
    #expect(library.offered(for: IconTests.workspace).keys.sorted() == ["acme:crate", "aws-amazon-api-gateway", "postgresql"])
    let drawn = try painted()
    let coin = try frame("Coin")
    #expect(!drawn.images.contains { coin.contains(CGPoint(x: $0.1.midX, y: $0.1.midY)) })
  }

  /// In a dark theme an icon has a white ground of its own, as the canvas gives it
  /// (`.dark .card-icon`: 2 px round it, corners of 6); in a light one none.
  @Test func inTheDarkAnIconIsOnAWhiteChip() throws {
    let aws = try #require(library.icon(named: "aws-amazon-api-gateway"))
    let light = try painted(.light), dark = try painted(.dark)
    let inLight = try #require(light.images.first { $0.0 === aws }?.1)
    let inDark = try #require(dark.images.first { $0.0 === aws }?.1)
    #expect(inDark == inLight.insetBy(dx: 2, dy: 2))
    #expect(dark.fills.contains { path, colour in hex(colour) == "#ffffff" && path.boundingBoxOfPath == inLight })
    #expect(!light.fills.contains { path, colour in hex(colour) == "#ffffff" && path.boundingBoxOfPath == inLight })
  }
}

/// What the reader draws of SVG, and what it refuses.
@Suite struct IconReaderTests {
  func svg(_ body: String, _ root: String = #"viewBox="0 0 10 10""#) -> String { #"<svg xmlns="http://www.w3.org/2000/svg" \#(root)>\#(body)</svg>"# }

  @Test func shapesTransformsAndTheirColoursAreDrawnAsSVGSays() throws {
    let icon = try Icon.read(svg(##"<g transform="translate(5 0)"><rect width="5" height="10" fill="red"/></g><circle cx="2.5" cy="5" r="2" style="fill:#00ff00"/>"##))
    let at = pixels(of: icon, size: 10)
    #expect(at(7, 5) == (255, 0, 0, 255))
    #expect(at(2, 5) == (0, 255, 0, 255))
    #expect(at(2, 0).a == 0)
  }

  @Test func aStyleSheetsClassesAndCurrentColourAreRead() throws {
    let icon = try Icon.read(svg(##"<style>.a{fill:#0000ff}#b{fill:currentColor}</style><rect class="a" width="5" height="10"/><rect id="b" x="5" width="5" height="10" color="#ff00ff"/>"##))
    let at = pixels(of: icon, size: 10)
    #expect(at(2, 5) == (0, 0, 255, 255))
    #expect(at(7, 5) == (255, 0, 255, 255))
  }

  @Test func aGradientAndAClipPathAreDrawn() throws {
    let icon = try Icon.read(svg(##"<defs><linearGradient id="g"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient><clipPath id="c"><rect width="10" height="5"/></clipPath></defs><rect width="10" height="10" fill="url(#g)" clip-path="url(#c)"/>"##))
    let at = pixels(of: icon, size: 100)
    #expect(at(2, 20).r < 20 && at(97, 20).r > 235, "black to white from left to right")
    #expect(at(50, 75).a == 0, "the lower half clipped away")
    #expect(icon.colours == ["#000000", "#ffffff"])
  }

  @Test func theBoxKeepsTheIconsAspectInItsMiddle() throws {
    let icon = try Icon.read(svg(##"<rect width="20" height="10" fill="#000"/>"##, ##"viewBox="0 0 20 10""##))
    let at = pixels(of: icon, size: 20)
    #expect(at(10, 2).a == 0 && at(10, 10).a == 255 && at(10, 17).a == 0)
  }

  @Test(arguments: [
    (##"<filter id="f"/><rect width="1" height="1" filter="url(#f)"/>"##, "filter"),
    (##"<mask id="m"/><rect width="1" height="1" mask="url(#m)"/>"##, "mask"),
    (##"<rect id="r" width="1" height="1"/><use href="#r"/>"##, "<use>"),
    (##"<text>Hi</text>"##, "<text>"),
    (##"<style>g rect{fill:red}</style><rect width="1" height="1"/>"##, "CSS selector g rect"),
    (##"<rect width="1" height="1" style="mix-blend-mode:multiply"/>"##, "mix-blend-mode"),
  ])
  func whatItDoesNotDrawIsRefused(body: String, reason: String) throws {
    let refusal = try #require(throws: Icon.Refusal.self) { try Icon.read(svg(body)) }
    #expect(refusal.reason == reason)
  }

  /// A definition no one refers to draws nothing, and an attribute a browser does not know changes nothing.
  @Test func whatDrawsNothingIsLeftAlone() throws {
    _ = try Icon.read(svg(##"<defs><filter id="f"><feGaussianBlur stdDeviation="2"/></filter></defs><rect width="1" height="1" data-name="x" sketch="y"/>"##))
  }
}
