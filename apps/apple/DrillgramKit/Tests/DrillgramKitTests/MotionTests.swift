import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

@Suite struct MotionTests {
  let workspace = try! Core.loadExample()

  @Test func openingTheViewInsideABoxDrillsIntoItsCard() throws {
    let landscape = Scene(workspace: workspace, view: "landscape"), inside = Scene(workspace: workspace, view: "inside-WebShop")
    let card = try #require(landscape.cards.first { $0.id == "WebShop" })
    #expect(inside.scope == "WebShop")
    #expect(Motion.Drill(from: landscape, to: inside) == .into(card.frame))
  }

  @Test func goingBackOutDrillsOutOfTheCardItLookedInto() throws {
    let landscape = Scene(workspace: workspace, view: "landscape"), inside = Scene(workspace: workspace, view: "inside-WebShop")
    let card = try #require(landscape.cards.first { $0.id == "WebShop" })
    #expect(Motion.Drill(from: inside, to: landscape) == .outOf(card.frame))
  }

  @Test func aViewNotInsideTheOtherIsACrossfade() {
    let landscape = Scene(workspace: workspace, view: "landscape")
    #expect(Motion.Drill(from: landscape, to: landscape) == .across)
    #expect(Motion.Drill(from: landscape, to: Scene(workspace: workspace, view: "no-such-view")) == .across)
  }

  @Test func theZoomOntoACardPutsItsMiddleInTheMiddleAsLargeAsFits() {
    var generator = SystemRandomNumberGenerator()
    for _ in 0..<500 {
      let screen = CGRect(x: 0, y: 0, width: .random(in: 300...1400, using: &generator), height: .random(in: 300...1400, using: &generator))
      let card = CGRect(x: .random(in: -200...1200, using: &generator), y: .random(in: -200...1200, using: &generator), width: .random(in: 20...400, using: &generator), height: .random(in: 20...400, using: &generator))
      let zoomed = Motion.zoom(onto: card, in: screen)
      // A view's transform turns about its middle.
      let middle = CGPoint(x: screen.midX, y: screen.midY)
      let around = { (p: CGPoint) in CGPoint(x: p.x - middle.x, y: p.y - middle.y).applying(zoomed) }
      let at = around(CGPoint(x: card.midX, y: card.midY))
      #expect(abs(at.x) < 0.001 && abs(at.y) < 0.001)
      let fills = card.width * zoomed.a, tall = card.height * zoomed.d
      #expect(fills <= screen.width + 0.001 && tall <= screen.height + 0.001)
      #expect(abs(fills - screen.width) < 0.001 || abs(tall - screen.height) < 0.001)
    }
  }

  @Test func aZoomTurnsAboutOnePointAndGrowsByTheSameFactorEachStep() {
    var generator = SystemRandomNumberGenerator()
    for _ in 0..<200 {
      let screen = CGRect(x: 0, y: 0, width: 820, height: 1180)
      let card = CGRect(x: .random(in: 0...700, using: &generator), y: .random(in: 0...1000, using: &generator), width: 220, height: 120)
      let zoom = Motion.zoom(onto: card, in: screen)
      for (from, to) in [(CGAffineTransform.identity, zoom), (zoom.inverted(), .identity), (zoom, .identity), (.identity, zoom.inverted())] {
        let path = Motion.path(from: from, to: to, steps: 12)
        #expect(path.count == 13)
        #expect(close(path.first!, from) && close(path.last!, to))
        // One point stays where it is all the way: the zoom turns about it.
        let fixed = CGPoint(x: zoom.tx / (1 - zoom.a), y: zoom.ty / (1 - zoom.d))
        for step in path { #expect(hypot(fixed.applying(step).x - fixed.x, fixed.applying(step).y - fixed.y) < 0.01) }
        // In equal steps of its logarithm: no step is a jump.
        let ratios = zip(path, path.dropFirst()).map { $1.a / $0.a }
        for r in ratios { #expect(abs(r - ratios[0]) < 1e-9) }
      }
    }
  }

  @Test func reduceMotionFadesAndMovesNothing() {
    let reduced = Motion(reduced: true)
    #expect(!reduced.zooms)
    #expect(!reduced.flows)
    #expect(reduced.ringGrowth == 1)
    let full = Motion(reduced: false)
    #expect(full.zooms && full.flows && full.ringGrowth > 1)
  }

  @Test func feedbackIsQuickerThanAViewSwitchAndAnExitQuickerThanAnEntrance() {
    for motion in [Motion(reduced: false), Motion(reduced: true)] {
      #expect(motion.ringIn <= 0.2)
      #expect(motion.ringOut < motion.ringIn)
      #expect(motion.drill <= 0.5 && motion.ringIn < motion.drill)
      #expect(motion.drillOut <= motion.drill)
    }
    #expect(Motion(reduced: false).drillOut < Motion(reduced: false).drill)
  }

  @Test func theLinesOfACardAreTheOnesFromItAndToIt() throws {
    let landscape = Scene(workspace: workspace, view: "landscape")
    let shown = Set(try #require(workspace.views.first { $0.id == "landscape" }).connections)
    let expected = Set(workspace.model.connections.filter { shown.contains($0.id) && ($0.from == "Customer" || $0.to == "Customer") }.map(\.id))
    #expect(!expected.isEmpty)
    #expect(Set(landscape.lines(of: "Customer").map(\.id)) == expected)
    #expect(landscape.lines(of: "nobody").isEmpty)
  }

  /// A card let go elsewhere than it lands glides there; with Reduce Motion it is there at once.
  @Test func aCardLetGoGlidesToWhereItLandsButForReduceMotion() {
    #expect(Motion(reduced: false).glide > 0)
    #expect(Motion(reduced: true).glide == 0)
  }
}

/// Two transforms alike, their moves to a thousandth of their scale.
func close(_ a: CGAffineTransform, _ b: CGAffineTransform) -> Bool {
  [a.a - b.a, a.b - b.b, a.c - b.c, a.d - b.d, (a.tx - b.tx) / 1000, (a.ty - b.ty) / 1000].allSatisfy { abs($0) < 1e-6 }

}
