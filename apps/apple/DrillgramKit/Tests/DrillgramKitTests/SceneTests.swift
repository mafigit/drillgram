import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

@Suite struct SceneTests {
  let workspace = try! Core.loadExample()

  @Test func aViewShowsACardForEveryBoxPlacedOnIt() throws {
    let view = try #require(workspace.views.first { $0.id == "landscape" })
    let scene = Scene(workspace: workspace, view: "landscape")
    #expect(Set(scene.cards.map(\.id)) == Set(view.positions.keys))
    let customer = try #require(scene.cards.first { $0.id == "Customer" })
    #expect(customer.name == "Customer")
    #expect(customer.frame == CGRect(x: 550, y: 40, width: 220, height: 120))
    #expect(customer.type == "Person")
  }

  @Test func aViewShowsItsLinesBetweenTheCardsTheyJoin() throws {
    let scene = Scene(workspace: workspace, view: "landscape")
    let line = try #require(scene.lines.first { $0.id == "c1" })
    #expect(line.label == "Asks for help through")
    let from = try #require(scene.cards.first { $0.id == "Customer" })
    let to = try #require(scene.cards.first { $0.id == "SupportDesk" })
    // From the border of one card to the border of the other, on the line between their middles.
    #expect(abs(distance(line.points.first!, from.frame)) < 0.5)
    #expect(abs(distance(line.points.last!, to.frame)) < 0.5)
  }

  @Test func aLineIsNamedByTheCardsItJoinsAndSaysItsLabel() throws {
    let scene = Scene(workspace: workspace, view: "landscape")
    let line = try #require(scene.lines.first { $0.id == "c1" })
    #expect(scene.name(of: line) == "Customer → Support Desk")
    #expect(scene.said(of: line) == "Asks for help through, Customer → Support Desk")
  }

  @Test func aViewOfNothingIsAnEmptyScene() {
    let scene = Scene(workspace: workspace, view: "no-such-view")
    #expect(scene.cards.isEmpty && scene.lines.isEmpty)
  }

  @Test func aTapFindsTheCardUnderItThenALineNearIt() throws {
    let scene = Scene(workspace: workspace, view: "landscape")
    let customer = try #require(scene.cards.first { $0.id == "Customer" })
    #expect(scene.hit(CGPoint(x: customer.frame.midX, y: customer.frame.midY)) == .card("Customer"))
    let line = try #require(scene.lines.first { $0.id == "c1" })
    let a = line.points[0], b = line.points[1]
    let middle = CGPoint(x: (a.x + b.x) / 2 + 3, y: (a.y + b.y) / 2)
    if scene.hit(middle) != .line("c1") {
      // Another card may lie over the middle of the line: then that card wins.
      #expect(scene.cards.contains { $0.frame.contains(middle) })
    }
    #expect(scene.hit(CGPoint(x: -10_000, y: -10_000)) == nil)
  }

  @Test func aTapByTheGridFindsWhatLookingAtEverythingFinds() {
    let scene = Scene(workspace: workspace, view: "landscape")
    var generator = SystemRandomNumberGenerator()
    for _ in 0..<2_000 {
      let point = CGPoint(x: .random(in: scene.bounds.minX...scene.bounds.maxX, using: &generator), y: .random(in: scene.bounds.minY...scene.bounds.maxY, using: &generator))
      #expect(scene.hit(point) == scene.hitByLookingAtEverything(point))
    }
  }
}

/// How far a point is from the border of a rectangle (0 on it).
func distance(_ p: CGPoint, _ r: CGRect) -> CGFloat {
  let dx = max(r.minX - p.x, 0, p.x - r.maxX), dy = max(r.minY - p.y, 0, p.y - r.maxY)
  if dx > 0 || dy > 0 { return hypot(dx, dy) }
  return min(p.x - r.minX, r.maxX - p.x, p.y - r.minY, r.maxY - p.y)
}
