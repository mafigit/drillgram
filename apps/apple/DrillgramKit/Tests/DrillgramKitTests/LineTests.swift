import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// A line drawn by hand from a card's handle (J194, #105): what it shows while held and what
/// letting it go makes are the core's (`session_look`'s `connect` and `connected`).
@Suite(.serialized) struct LineTests {
  /// A session on an empty workspace with A at (0,0) and B at (600,0), software systems.
  func session() async throws -> (Session, a: String, b: String) {
    let session = try await Session.open(try Workspace.empty())
    for name in ["A", "B"] { _ = try await session.change("add_box", Arguments(["name": name, "kind": "softwareSystem"])) }
    let objects = try await session.shown().workspace.model.objects
    let ids = Dictionary(uniqueKeysWithValues: objects.map { ($0.name, $0.id) })
    _ = try await session.change("move_boxes", Arguments(["moves": [["box_id": ids["A"]!, "x": 0.0, "y": 0.0], ["box_id": ids["B"]!, "x": 600.0, "y": 0.0]]]))
    return (session, ids["A"]!, ids["B"]!)
  }

  func lines(_ session: Session) async throws -> [String] {
    let shown = try await session.shown()
    return shown.workspace.views.first { $0.id == shown.view }?.connections ?? []
  }

  /// Held over B the line goes from A's handle to B's middle, B takes it as a line; let go it is
  /// one change, said in the history's words, and one undo takes it away.
  @Test func aLineLetGoOnACardJoinsThemInOneChange() async throws {
    let (session, a, b) = try await session()
    let held = try #require(try await session.lineHeld(a, to: CGPoint(x: 620, y: 20), left: false))
    #expect(held.over == b && held.makes == "line" && held.refused == nil)
    #expect(held.from.y == held.to.y && held.from.x > 0 && held.to.x > 600, "from A's right side to B's middle: \(held)")
    #expect(held.left, "out of A")
    let length = try await session.shown().place.length
    let dropped = try await session.lineDropped(a, to: CGPoint(x: 620, y: 20), left: true)
    let line = try #require(dropped.line)
    #expect(try await lines(session) == [line])
    #expect(try await session.shown().place.length == length + 1)
    #expect(try await session.said(at: length + 1) != nil)
    _ = try await session.undo()
    #expect(try await lines(session).isEmpty)
  }

  /// On the empty canvas the line goes to the hand and nothing takes it; let go, nothing changes.
  @Test func aLineLetGoOnTheEmptyCanvasMakesNothing() async throws {
    let (session, a, _) = try await session()
    let held = try #require(try await session.lineHeld(a, to: CGPoint(x: 400, y: 700), left: false))
    #expect(held.over == nil && held.makes == nil)
    #expect(held.to == Session.Point(x: 400, y: 700))
    let length = try await session.shown().place.length
    let dropped = try await session.lineDropped(a, to: CGPoint(x: 400, y: 700), left: true)
    #expect(dropped.line == nil && dropped.refused == nil)
    #expect(try await session.shown().place.length == length)
  }

  /// Pressed on the handle and let go there, the line never left A: nothing takes it.
  @Test func aPressOnTheHandleMakesNothing() async throws {
    let (session, a, _) = try await session()
    let start = try #require(try await session.lineHeld(a, to: .zero, left: false)).from
    let held = try #require(try await session.lineHeld(a, to: start.cg, left: false))
    #expect(held.over == nil && !held.left)
    let dropped = try await session.lineDropped(a, to: start.cg, left: false)
    #expect(dropped.line == nil)
    #expect(try await lines(session).isEmpty)
  }

  /// Locked, no line starts at a card.
  @Test func noLineStartsWhileLocked() async throws {
    let (session, a, _) = try await session()
    _ = try await session.lock(true)
    #expect(try await session.lineHeld(a, to: CGPoint(x: 620, y: 20), left: false) == nil)
  }
}
