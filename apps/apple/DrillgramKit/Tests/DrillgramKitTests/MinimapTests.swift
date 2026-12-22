import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// The minimap as the web has it (J45; DiagramEditor.vue's `minimapShown`, xyflow's MiniMap at
/// 180 × 120 with an offset scale of 20).
@Suite struct MinimapTests {
  let card = CGRect(x: 0, y: 0, width: 220, height: 120)

  @Test func itShowsOnlyWhileSomeCardIsOutOfSight() {
    let wide = CGSize(width: 1024, height: 768)
    #expect(Minimap.shown(cards: 3, kind: "view", window: wide, fits: false))
    #expect(!Minimap.shown(cards: 3, kind: "view", window: wide, fits: true), "never over a diagram that fits")
    #expect(!Minimap.shown(cards: 0, kind: "view", window: wide, fits: false), "not on an empty diagram")
  }

  @Test func notOnAFlowNorOnAnInteraction() {
    let wide = CGSize(width: 1024, height: 768)
    #expect(!Minimap.shown(cards: 3, kind: "flow", window: wide, fits: false), "a flow's steps take that corner")
    #expect(!Minimap.shown(cards: 3, kind: "interaction", window: wide, fits: false))
  }

  @Test func notOnAPhoneNorUnder500High() {
    #expect(!Minimap.shown(cards: 3, kind: "view", window: CGSize(width: 393, height: 852), fits: false), "max-sm: under 640 wide")
    #expect(!Minimap.shown(cards: 3, kind: "view", window: CGSize(width: 852, height: 393), fits: false), "a phone on its side")
    #expect(Minimap.shown(cards: 3, kind: "view", window: CGSize(width: 744, height: 1133), fits: false), "the smallest iPad")
  }

  @Test func aDiagramFitsWhenEveryCardAndItsFrameAreInSight() {
    let parts = [card, card.offsetBy(dx: 300, dy: 0)]
    #expect(Minimap.fits(parts, in: CGRect(x: -10, y: -10, width: 600, height: 200)))
    #expect(!Minimap.fits(parts, in: CGRect(x: 10, y: -10, width: 600, height: 200)), "the first card is cut")
    #expect(!Minimap.fits(parts + [CGRect(x: -40, y: -40, width: 700, height: 300)], in: CGRect(x: -10, y: -10, width: 600, height: 200)), "a frame out of sight")
  }

  /// xyflow: the cards and the part on screen together, scaled to fit, 20 of its units of room each side.
  @Test func itsPictureHoldsTheCardsAndThePartOnScreenAsXyflowDrawsIt() {
    let box = Minimap.viewBox(cards: CGRect(x: 0, y: 0, width: 900, height: 300), viewport: CGRect(x: 100, y: 50, width: 400, height: 300))
    // bounds 900 × 350, scale max(900/180, 350/120) = 5, view 900 × 600, offset 100.
    #expect(box == CGRect(x: -100, y: 0 - (600 - 350) / 2 - 100, width: 1100, height: 800))
    let t = Minimap.transform(box, into: Minimap.size)
    let corner = CGPoint(x: box.minX, y: box.midY).applying(t)
    #expect(abs(corner.x - (180 - 1100 * 120 / 800) / 2) < 0.001 && abs(corner.y - 60) < 0.001, "met and centred: \(corner)")
    let back = CGPoint(x: 90, y: 60).applying(t.inverted())
    #expect(abs(back.x - box.midX) < 0.001 && abs(back.y - box.midY) < 0.001)
  }

  @Test func aTapCentresThePartOnScreenWhereItWas() {
    let viewport = CGRect(x: 0, y: 0, width: 400, height: 300)
    #expect(Minimap.centred(viewport, on: CGPoint(x: 1000, y: 500)) == CGRect(x: 800, y: 350, width: 400, height: 300))
  }
}
