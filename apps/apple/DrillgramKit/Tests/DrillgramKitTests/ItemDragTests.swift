import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// Messages and state changes dragged by hand (J107, J115; `session_look`'s `dragItem` and
/// `dropItem`): a message onto another row, letting go one step of the history.
@Suite(.serialized) struct ItemDragTests {
  /// The sequence diagram "Checkout": "placeOrder()" from Customer to Web Shop, then "new" from Web
  /// Shop to Order Management; opened, its picture kept.
  func checkout() async throws -> Session {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.change("create_interaction", Arguments(["name": "Checkout", "lifeline_box_ids": ["Customer", "WebShop", "OrderManagement"]]))
    _ = try await session.change("add_message", Arguments(["from": "Customer", "to": "WebShop", "kind": "sync", "text": "placeOrder()"]))
    _ = try await session.change("add_message", Arguments(["from": "WebShop", "to": "OrderManagement", "kind": "create", "text": "new"]))
    _ = try await session.keepPicture(icons: library)
    return session
  }

  /// The messages from the top down: "Customer to Web Shop: placeOrder()".
  func messages(_ session: Session) async throws -> [Session.Piece] {
    _ = try await session.keepPicture(icons: library)
    return try await session.pieces(faces: faces, icons: library).pieces.filter { $0.of == "message" }.sorted { $0.box.midY < $1.box.midY }
  }

  @Test func aMessageDraggedOntoAnotherRowGoesThereInOneStep() async throws {
    let session = try await checkout()
    let before = try await messages(session)
    #expect(before.map(\.name) == ["Customer to Web Shop: placeOrder()", "Web Shop to Order Management: new"])
    let first = try #require(before.first?.thing), lower = try #require(before.last).box
    let item = Session.Item(type: "message", id: first)
    let from = CGPoint(x: before[0].box.midX, y: before[0].box.midY), to = CGPoint(x: from.x, y: lower.midY + 2)
    let held = try #require(try await session.dragItem(item, from: from, to: to))
    #expect(held.by.y > 0 && held.by.x == 0 && held.press == nil)
    #expect(held.lands == 1, "onto the second row")
    let dropped = try #require(try await session.dropItem(item, from: from, to: to))
    #expect(dropped.moved == true && dropped.refused == nil)
    #expect(try await messages(session).map(\.name) == ["Web Shop to Order Management: new", "Customer to Web Shop: placeOrder()"])
    _ = try await session.undo()
    #expect(try await messages(session).map(\.name) == before.map(\.name), "one step back")
  }

  @Test func aMessageMovedALittleIsAPressAndLockedNoneIsTaken() async throws {
    let session = try await checkout()
    let first = try #require(try await messages(session).first)
    let item = Session.Item(type: "message", id: try #require(first.thing))
    let at = CGPoint(x: first.box.midX, y: first.box.midY)
    let pressed = try #require(try await session.dropItem(item, from: at, to: CGPoint(x: at.x, y: at.y + 1)))
    #expect(pressed.press == true && pressed.moved == nil)
    _ = try await session.lock(true)
    #expect(try await session.dragItem(item, from: at, to: CGPoint(x: at.x, y: at.y + 60)) == nil, "the diagram locked")
  }
}
