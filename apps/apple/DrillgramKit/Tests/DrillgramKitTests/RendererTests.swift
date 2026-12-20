import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

@Suite struct RendererTests {
  let scene = Scene(workspace: try! Core.loadExample(), view: "landscape")

  /// The colour at a point of the diagram, drawn into a bitmap of the scene's bounds at 1×.
  func pixel(at point: CGPoint, selected: String? = nil) -> (UInt8, UInt8, UInt8) {
    let width = Int(scene.bounds.width), height = Int(scene.bounds.height)
    let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.translateBy(x: 0, y: CGFloat(height)); ctx.scaleBy(x: 1, y: -1); ctx.translateBy(x: -scene.bounds.minX, y: -scene.bounds.minY)
    Renderer().draw(scene, in: ctx, visible: scene.bounds, scale: 1, selected: selected)
    let bytes = ctx.data!.assumingMemoryBound(to: UInt8.self)
    let x = Int(point.x - scene.bounds.minX), y = Int(point.y - scene.bounds.minY)
    let at = (y * width + x) * 4
    return (bytes[at], bytes[at + 1], bytes[at + 2])
  }

  @Test func aCardIsDrawnWhereItStandsAndNothingBesideIt() throws {
    let card = try #require(scene.cards.first { $0.id == "Customer" })
    let inside = pixel(at: CGPoint(x: card.frame.minX + 8, y: card.frame.midY))
    let paper = pixel(at: CGPoint(x: scene.bounds.minX + 2, y: scene.bounds.minY + 2))
    #expect(inside != paper)
    #expect(inside == Renderer.cardFill)
  }

  /// The box a line's label is drawn in: at the line's middle, paper inside, for the selected
  /// line's overlay to leave clear. A line with no label has none.
  @Test func aLabelIsDrawnInItsBoxAtTheMiddleOfItsLine() throws {
    let line = try #require(scene.lines.first { $0.id == "c1" })
    let box = try #require(Renderer.labelBox(of: line))
    let a = line.points[0], b = line.points.last!
    #expect(abs(box.midX - (a.x + b.x) / 2) < 0.5 && abs(box.midY - (a.y + b.y) / 2) < 0.5)
    #expect(box.width > 60 && box.height == 22)
    let (red, green, blue) = pixel(at: CGPoint(x: box.minX + 2, y: box.minY + 2))
    #expect(min(red, green, blue) > 245, "paper, under the line that runs through the box")
    let bare = Scene.Line(id: "x", from: "a", to: "b", label: nil, points: [a, b])
    #expect(Renderer.labelBox(of: bare) == nil)
  }

  @Test func aSelectedCardIsDrawnOtherwise() throws {
    let card = try #require(scene.cards.first { $0.id == "Customer" })
    let point = CGPoint(x: card.frame.minX + 1.5, y: card.frame.midY)
    let (red, _, blue) = pixel(at: point, selected: "Customer")
    #expect(Int(blue) > Int(red) + 60, "the outline is in the accent colour")
    #expect(pixel(at: point) != pixel(at: point, selected: "Customer"))
  }
}
