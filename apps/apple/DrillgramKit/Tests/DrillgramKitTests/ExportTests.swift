import CoreGraphics
import Foundation
import ImageIO
import PDFKit
import Testing
@testable import DrillgramKit

/// Sharing the view open (#105, stage 4.2): SVG as the core exports it (`export_diagram`), PNG and
/// PDF painted by the app's `Painter` from the same display list, in the export's light theme.
@Suite struct ExportTests {
  @Test func theSVGIsTheCoresWithTheFacesItUses() async throws {
    let session = try await Session.open(Core.loadExample())
    let svg = try await session.svg(faces: faces, icons: nil)
    #expect(svg.name == "overview.svg", "the core's name of it, its title's slug")
    let text = String(decoding: svg.data, as: UTF8.self)
    #expect(text.hasPrefix("<svg"))
    #expect(text.contains(">Customer<"))
    #expect(text.contains("@font-face{font-family:'Geist Static'"), "the faces it uses go with it")
    #expect(text.contains("src:url(data:font/woff2;base64,"))
  }

  @Test func theSVGIsOfTheViewOpenThroughTheLens() async throws {
    let ws = try LensTests.tagged()
    let session = try await Session.open(ws)
    #expect(String(decoding: try await session.svg(faces: faces, icons: nil).data, as: UTF8.self).contains(">Ask legal<"))
    _ = try await session.set(Lens(notesHidden: true))
    #expect(!String(decoding: try await session.svg(faces: faces, icons: nil).data, as: UTF8.self).contains(">Ask legal<"))
    _ = try await session.open(inside: "WebShop")
    #expect(try await session.svg(faces: faces, icons: nil).name == "web-shop.svg")
  }

  /// Twice the diagram's size where that is no more than 16 million pixels: the Overview of the
  /// example (2664 × 1592) is a little smaller, the view inside Web Shop twice.
  @Test func thePNGIsTwiceTheSizeOfTheDiagramOnTheExportsCanvas() throws {
    let inside = try Picture.of(workspace: Core.loadExample(), view: "inside-WebShop", faces: faces)
    let small = try #require(CGImageSourceCreateWithData(try Export.png(inside) as CFData, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) })
    #expect(small.width == Int((inside.width * 2).rounded()) && small.height == Int((inside.height * 2).rounded()))
    let picture = try Picture.of(workspace: Core.loadExample(), view: "landscape", faces: faces)
    let png = try Export.png(picture)
    let image = try #require(CGImageSourceCreateWithData(png as CFData, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) })
    let scale = Export.pngScale(width: picture.width, height: picture.height)
    #expect(scale < 2 && image.width * image.height <= 16_000_000)
    #expect(image.width == Int((picture.width * scale).rounded()) && image.height == Int((picture.height * scale).rounded()))
    let corner = try #require(Self.pixel(image, x: 1, y: 1))
    #expect(corner == Self.rgb(Theme.light.paper), "the light canvas, as the web's export: \(corner)")
    #expect(Self.darkest(image) < 60, "ink is drawn")
  }

  @Test func aLargePictureIsMadeSmallerAsTheWebMakesIt() {
    #expect(Export.pngScale(width: 1000, height: 800) == 2)
    #expect(Export.pngScale(width: 4000, height: 4000) == 1)
    #expect(Export.pngScale(width: 20000, height: 100) == 0.8)
  }

  @Test func thePDFIsOnePageOfTheDiagramsSizeWithItsText() throws {
    let picture = try Picture.of(workspace: Core.loadExample(), view: "landscape", faces: faces)
    let document = try #require(PDFDocument(data: try Export.pdf(picture)))
    #expect(document.pageCount == 1)
    let box = try #require(document.page(at: 0)?.bounds(for: .mediaBox))
    #expect(abs(box.width - picture.width) < 0.5 && abs(box.height - picture.height) < 0.5)
    let text = document.string ?? ""
    #expect(text.contains("Customer") && text.contains("Support Desk"), "text stays text: \(text.prefix(120))")
  }

  @Test func theFilesAreNamedAsTheSVGIs() {
    #expect(Export.name("web-shop.svg", as: "png") == "web-shop.png")
    #expect(Export.name("diagram.svg", as: "pdf") == "diagram.pdf")
  }

  static func rgb(_ colour: CGColor) -> [UInt8] {
    let srgb = colour.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil)!
    return srgb.components!.prefix(3).map { UInt8(($0 * 255).rounded()) }
  }

  static func bitmap(_ image: CGImage) -> [UInt8] {
    var bytes = [UInt8](repeating: 0, count: image.width * image.height * 4)
    let ctx = CGContext(data: &bytes, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    return bytes
  }

  static func pixel(_ image: CGImage, x: Int, y: Int) -> [UInt8]? {
    let bytes = bitmap(image), at = (y * image.width + x) * 4
    return Array(bytes[at..<at + 3])
  }

  static func darkest(_ image: CGImage) -> Int {
    let bytes = bitmap(image)
    var darkest = 255
    for at in stride(from: 0, to: bytes.count, by: 4) {
      let red = Int(bytes[at]), green = Int(bytes[at + 1]), blue = Int(bytes[at + 2])
      darkest = min(darkest, (red + green + blue) / 3)
    }
    return darkest
  }
}
