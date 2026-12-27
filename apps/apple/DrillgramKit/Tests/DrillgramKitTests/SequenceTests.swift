import Foundation
import Testing
@testable import DrillgramKit

/// The messages of a sequence diagram (J107): what the panel offers is the core's (`session_editor`'s
/// `interaction`), what the diagram holds the core's reading (`read_diagram`), and each change a
/// tool (`add_message`, `edit_message`, `move_message`, `delete_message`) that undo takes back.
@Suite struct SequenceTests {
  @Test func messagesAreAddedChangedMovedAndDeleted() async throws {
    let session = try await Session.open(Session.example())
    _ = try await session.lock(false)
    #expect(try await session.interactionPanel() == nil, "no interaction on the Overview")
    _ = try await session.change("create_interaction", Arguments(["name": "Checkout", "lifeline_box_ids": ["Customer", "WebShop"]]))
    let panel = try #require(try await session.interactionPanel())
    #expect(panel.kinds.map(\.label) == ["Synchronous call", "Asynchronous message", "Reply", "Create", "Destroy"])
    #expect(panel.operations["WebShop"] == [] && !panel.timed)
    let empty = try #require(try await session.interaction())
    #expect(empty.lifelines == ["Customer", "WebShop"] && empty.messages.isEmpty)
    _ = try await session.change("add_message", Arguments(["from": "Customer", "to": "WebShop", "kind": "sync", "text": "placeOrder()"]))
    _ = try await session.change("add_message", Arguments(["from": "WebShop", "to": "Customer", "kind": "reply", "text": "confirmed"]))
    #expect(try await session.history().last?.text == #"Added message 2 "confirmed" to the sequence diagram "Checkout""#)
    var messages = try #require(try await session.interaction()).messages
    #expect(messages.map(\.text) == ["placeOrder()", "confirmed"] && messages.map(\.number) == [1, 2])
    _ = try await session.change("edit_message", Arguments(["message_id": messages[0].id, "text": "place(order)", "kind": "async"]))
    messages = try #require(try await session.interaction()).messages
    #expect(messages[0].text == "place(order)" && messages[0].kind == "async")
    _ = try await session.change("move_message", Arguments(["message_id": messages[1].id, "position": 1]))
    #expect(try #require(try await session.interaction()).messages.map(\.text) == ["confirmed", "place(order)"])
    _ = try await session.change("delete_message", Arguments(["message_id": messages[1].id]))
    #expect(try #require(try await session.interaction()).messages.map(\.text) == ["place(order)"])
    _ = try await session.undo()
    #expect(try #require(try await session.interaction()).messages.count == 2, "one undo brings it back")
  }

  /// A combined fragment (J107): an alt of two operands, each a guard and its message, added,
  /// its guards edited and deleted, and a ref that names no interaction, said so in the core's words.
  @Test func fragmentsAreAddedEditedAndDeleted() async throws {
    let session = try await Session.open(Session.example())
    _ = try await session.lock(false)
    _ = try await session.change("create_interaction", Arguments(["name": "Checkout", "lifeline_box_ids": ["Customer", "WebShop"]]))
    _ = try await session.change("add_message", Arguments(["from": "Customer", "to": "WebShop", "kind": "sync", "text": "placeOrder()"]))
    _ = try await session.change("add_message", Arguments(["from": "WebShop", "to": "Customer", "kind": "reply", "text": "confirmed"]))
    let ids = try #require(try await session.interaction()).messages.map(\.id)
    _ = try await session.change("add_fragment", Arguments(["operator": "alt", "operands": [["guard": "paid", "message_ids": [ids[0]]], ["guard": "else", "message_ids": [ids[1]]]]]))
    #expect(try await session.history().last?.text == #"Added the alt fragment to the sequence diagram "Checkout""#)
    let alt = try #require(try await session.interaction()?.fragments.first)
    #expect(alt.operator == "alt" && alt.operands.map(\.guard_) == ["paid", "else"] && alt.operands.map(\.messageIds) == [[ids[0]], [ids[1]]])
    _ = try await session.change("edit_fragment", Arguments(["fragment_id": alt.id, "guards": ["card", "else"]]))
    #expect(try await session.interaction()?.fragments.first?.operands.map(\.guard_) == ["card", "else"])
    _ = try await session.change("add_fragment", Arguments(["operator": "ref", "text": "Sign in"]))
    let ref = try #require(try await session.interaction()?.fragments.last)
    #expect(ref.operator == "ref" && ref.text == "Sign in" && ref.noInteraction == #"no interaction is called "Sign in""#)
    _ = try await session.change("delete_fragment", Arguments(["fragment_id": alt.id]))
    #expect(try await session.interaction()?.fragments.map(\.operator) == ["ref"])
  }
}
