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

  @Test func aSelectedCardIsDrawnOtherwise() throws {
    let card = try #require(scene.cards.first { $0.id == "Customer" })
    let point = CGPoint(x: card.frame.minX + 1.5, y: card.frame.midY)
    let (red, _, blue) = pixel(at: point, selected: "Customer")
    #expect(Int(blue) > Int(red) + 60, "the outline is in the accent colour")
    #expect(pixel(at: point) != pixel(at: point, selected: "Customer"))
  }
}
