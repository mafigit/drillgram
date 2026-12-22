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

  /// Drawn from the core's display list, a line runs where the core routed it, and its label's box
  /// is the one the core draws on paper: what a tap finds and the selected line's overlay leaves clear.
  @Test func aLineRunsWhereTheCoreDrawsItItsLabelInTheCoresBox() throws {
    let scene = Scene(workspace: workspace, view: "landscape", faces: faces)
    #expect(scene.picture != nil, "\(scene.failure ?? "")")
    let line = try #require(scene.lines.first { $0.id == "c1" })
    #expect(line.points == [CGPoint(x: 770, y: 100), CGPoint(x: 1170, y: 100), CGPoint(x: 1170, y: 330)])
    let box = try #require(line.labelBox)
    #expect(abs(box.midX - 1085) < 0.01 && abs(box.midY - 100) < 0.01 && box.height == 22)
    #expect(abs(box.width - 132.6298828125) < 0.01, "the label's width by the core and 6 px each side")
    #expect(scene.hit(CGPoint(x: 900, y: 103)) == .line("c1"))
    // The picture is the export's: the diagram moved in by its margin and its title.
    #expect(scene.bounds == CGRect(x: 8, y: -52, width: 2664, height: 1592))
  }

  /// A routed line bends and may pass under a card: the middle of its box may be off it, its own
  /// middle under a card. Its element's frame is centred on the point of the route nearest its
  /// middle that no card covers, so that a tap on the element finds the line, and holds it all.
  @Test func aLineIsFoundWhereNoCardCoversItNearestItsMiddle() throws {
    let scene = Scene(workspace: workspace, view: "landscape", faces: faces)
    let line = try #require(scene.lines.first { $0.id == "c1" })
    #expect(line.middle == CGPoint(x: 1085, y: 100), "400 along, then 230 down: 315 is on the first leg")
    #expect(scene.cards.contains { $0.frame.contains(line.middle) }, "the example's card over the middle")
    let spot = scene.spot(of: line)
    #expect(Scene.near(spot, line.points, 0.01) && !scene.cards.contains { $0.frame.contains(spot) })
    #expect(scene.hit(spot) == .line("c1"))
    let frame = scene.frame(of: line, slop: 8)
    #expect(frame.midX == spot.x && frame.midY == spot.y)
    #expect(line.points.allSatisfy { frame.insetBy(dx: 7.99, dy: 7.99).contains($0) }, "the whole line, a tap's slop around it")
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

  /// Cards and lines are the core's scene's, matched by the ids it gives: a line of the view by
  /// its connection's id, a lifted one as `lifted <from> <to>`, a line to the frame with none.
  @Test func cardsAndLinesAreTheScenesByTheirIds() throws {
    let scene = Scene(workspace: try Core.loadExample(), view: "inside-WebShop", faces: faces, icons: nil)
    #expect(scene.failure == nil)
    #expect(scene.route(id: "lifted ShopAPI ProductDatabase") != nil)
    for line in scene.lines { #expect(scene.route(id: line.id)?.points == line.points, "\(line.id) runs along its route") }
    #expect(scene.cards.contains { $0.id == "ShopAPI" })
  }
}

/// How far a point is from the border of a rectangle (0 on it).
func distance(_ p: CGPoint, _ r: CGRect) -> CGFloat {
  let dx = max(r.minX - p.x, 0, p.x - r.maxX), dy = max(r.minY - p.y, 0, p.y - r.maxY)
  if dx > 0 || dy > 0 { return hypot(dx, dy) }
  return min(p.x - r.minX, r.maxX - p.x, p.y - r.minY, r.maxY - p.y)
}
