import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// Where a tap is reckoned on the scene (`Taps.place`): its own place, but the second tap of a pair
/// is where the first was when the canvas moved under the finger meanwhile (the first tap's
/// inspector came up and a view fitted was fitted again), on the same view.
@Suite struct TapsTests {
  let a = Taps.Tap(point: CGPoint(x: 100, y: 100), screen: CGPoint(x: 300, y: 400), zoom: 0.2, down: 10, view: 1, origin: CGPoint(x: 50, y: 60))

  /// Far out, two small cards side by side tapped quickly with "Select several": each its own.
  @Test func aQuickTapBesideTheFirstWhereNothingMovedIsItsOwn() {
    var b = a
    b.point = CGPoint(x: 250, y: 100)
    b.screen = CGPoint(x: 330, y: 400)
    b.down = 10.2
    #expect(Taps.place(of: b, after: a) == Taps.Place(point: b.point, zoom: b.zoom))
  }

  @Test func theSecondTapWhereTheCanvasMovedIsWhereTheFirstWas() {
    var b = a
    b.point = CGPoint(x: 400, y: 300)
    b.zoom = 0.17
    b.origin = CGPoint(x: 40, y: 20)
    b.down = 10.3
    #expect(Taps.place(of: b, after: a) == Taps.Place(point: a.point, zoom: a.zoom))
  }

  @Test func onAnotherViewLateOrFarItIsItsOwn() {
    var other = a
    other.point = CGPoint(x: 9, y: 9)
    other.zoom = 1
    other.down = 10.2
    other.view = 2
    #expect(Taps.place(of: other, after: a).point == other.point, "another view: the old scene's point is none of this one")
    var late = other
    late.view = 1
    late.down = 10.6
    #expect(Taps.place(of: late, after: a).point == late.point, "too late for a pair")
    var far = other
    far.view = 1
    far.screen = CGPoint(x: 400, y: 400)
    #expect(Taps.place(of: far, after: a).point == far.point, "too far for a pair")
    #expect(Taps.place(of: a, after: nil).point == a.point, "no tap before")
  }
}
