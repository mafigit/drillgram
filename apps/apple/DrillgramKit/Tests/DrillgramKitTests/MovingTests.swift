import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// Moving and resizing cards (#105): what the hand did is the app's (`Moving`); where a card
/// lands, how large it may be and what a frame allows are the core's tools.
@Suite(.serialized) struct MovingTests {
  @Test func aDragMovesTheCardsSelectedWithTheOneUnderTheFingerOrNone() {
    #expect(Moving.moved(by: "a", selected: ["a", "b"]) == ["a", "b"])
    #expect(Moving.moved(by: "c", selected: ["a", "b"]) == [], "a card not selected pans")
  }

  /// Shift and an arrow key (J174): a step of the grid that way, the same whether a key command
  /// took the press or the canvas did where none had (seen on iPadOS 26.5). Any other key, none.
  @Test func anArrowKeyMovesAStepOfTheGridItsWay() {
    #expect(Moving.arrowStep("UIKeyInputRightArrow") == CGSize(width: Moving.step, height: 0))
    #expect(Moving.arrowStep("UIKeyInputLeftArrow") == CGSize(width: -Moving.step, height: 0))
    #expect(Moving.arrowStep("UIKeyInputUpArrow") == CGSize(width: 0, height: -Moving.step))
    #expect(Moving.arrowStep("UIKeyInputDownArrow") == CGSize(width: 0, height: Moving.step))
    #expect(Moving.arrowStep("k") == nil)
  }

  @Test func aCornerPulledMovesItsTwoSidesAndNeverTurnsTheCardInsideOut() {
    let card = CGRect(x: 100, y: 100, width: 220, height: 120)
    #expect(Moving.pulled(card, corner: .bottomRight, by: CGSize(width: 40, height: 20)) == CGRect(x: 100, y: 100, width: 260, height: 140))
    #expect(Moving.pulled(card, corner: .topLeft, by: CGSize(width: 20, height: -10)) == CGRect(x: 120, y: 90, width: 200, height: 130))
    #expect(Moving.pulled(card, corner: .topRight, by: CGSize(width: -500, height: 500)) == CGRect(x: 100, y: 200, width: 20, height: 20))
  }

  @Test func aHandleIsFoundRoundItsCorner() {
    let card = CGRect(x: 0, y: 0, width: 200, height: 100)
    #expect(Moving.corner(at: CGPoint(x: 195, y: 104), of: card, reach: 10) == .bottomRight)
    #expect(Moving.corner(at: CGPoint(x: 100, y: 50), of: card, reach: 10) == nil)
  }

  @Test func theLinesOfMovedCardsFollowThem() {
    let a = Scene.Card(id: "a", name: "A", type: "", kind: "box", frame: CGRect(x: 0, y: 0, width: 100, height: 100))
    let b = Scene.Card(id: "b", name: "B", type: "", kind: "box", frame: CGRect(x: 300, y: 0, width: 100, height: 100))
    let line = Scene.Line(id: "l", from: "a", to: "b", label: nil, points: [])
    let follow = Moving.following([line], cards: [a, b], moved: ["a"], by: CGSize(width: 10, height: 20))
    #expect(follow.count == 1)
    #expect(follow[0].0 == CGPoint(x: 60, y: 70) && follow[0].1 == CGPoint(x: 350, y: 50))
  }

  /// A pull that would reach into another card is refused in the editor's words, and changes nothing.
  @Test func aPullIntoAnotherCardIsRefusedInTheEditorsWords() async throws {
    let session = try await Session.open(Core.loadExample())
    let at = try await session.shown().workspace.views.first { $0.id == "landscape" }!.positions["AdNetwork"]!
    await #expect(throws: CoreError.refused(#""Ad Network" would reach into another card at that size, so it keeps its size."#)) {
      try await session.change("pull_box", Arguments(["box_id": "AdNetwork", "x": at.x - 3000, "y": at.y - 3000, "width": 3220, "height": 3120]))
    }
    #expect(try await session.shown().place.length == 0)
  }

  /// The view going along at the edge while a line is held (J194): pushed as far as the scroll view
  /// allows and no further, so that nothing jumps back when the line is let go and the view does not
  /// run on over nothing; a canvas smaller than the view, centred by its insets, stays put.
  @Test func theViewGoesAlongAtTheEdgeOnlyAsFarAsTheScrollViewAllows() {
    let size = CGSize(width: 2000, height: 1000), view = CGSize(width: 500, height: 400)
    #expect(Moving.pushed(CGPoint(x: 100, y: 100), by: CGVector(dx: 10, dy: -5), content: size, view: view, insets: (0, 0, 0, 0)) == CGPoint(x: 110, y: 95))
    #expect(Moving.pushed(CGPoint(x: 1495, y: 598), by: CGVector(dx: 10, dy: 10), content: size, view: view, insets: (0, 0, 0, 0)) == CGPoint(x: 1500, y: 600), "at the far end")
    #expect(Moving.pushed(CGPoint(x: 3, y: 2), by: CGVector(dx: -10, dy: -10), content: size, view: view, insets: (0, 0, 0, 0)) == .zero, "at the near end")
    let small: (top: CGFloat, left: CGFloat, bottom: CGFloat, right: CGFloat) = (50, 100, 50, 100)
    #expect(Moving.pushed(CGPoint(x: -100, y: -50), by: CGVector(dx: 10, dy: 10), content: CGSize(width: 300, height: 300), view: view, insets: small) == CGPoint(x: -100, y: -50), "centred, it stays")
  }
}
