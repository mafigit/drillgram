import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// Comments by a person (J17), through the core (`session_editor`'s `comment` and `comments`): a
/// pin on a card goes where the card goes, one on the canvas stays; a reply, a resolve, a reopen
/// and a delete; none is a change of the diagram, also while the workspace is locked, and each is
/// kept for the file (`session_noted`).
@Suite struct CommentTests {
  @Test func aCommentOnACardGoesWhereTheCardGoes() async throws {
    let session = try await Session.open(Session.example())
    let shown = try await session.lock(true)
    let view = try #require(shown.workspace.views.first { $0.id == shown.view })
    let shop = try #require(view.positions["WebShop"])
    let on = CGPoint(x: shop.x + 30, y: shop.y + 20)
    #expect(try await session.comment(.started(at: on, card: "WebShop", author: "Ada", text: "Who owns this?")), "taken while locked")
    #expect(try await session.comment(.started(at: CGPoint(x: -400, y: -300), card: nil, author: "Ada", text: "Is payment missing?")))
    #expect(try await session.place().length == 1, "no change of the diagram: the example's own entry only")
    #expect(try await !session.noted().isEmpty, "kept for the file")
    let here = try await session.comments()
    let pin = try #require(here.pins.first { $0.comments.first?.text == "Who owns this?" })
    #expect(pin.comments.first?.author == "Ada")
    #expect(pin.place == Session.Point(x: on.x, y: on.y))
    #expect(pin.card?.object == "WebShop", "on its card")
    #expect(here.pins.first { $0.comments.first?.text == "Is payment missing?" }?.card == nil, "on the canvas")
    _ = try await session.lock(false)
    _ = try await session.change("move_boxes", Arguments(["moves": [["box_id": "WebShop", "x": Double(shop.x + 100), "y": Double(shop.y)]]]))
    let moved = try #require(try await session.comments().pins.first { $0.id == pin.id })
    #expect(moved.place == Session.Point(x: on.x + 100, y: on.y), "where the card goes")
    let free = try #require(try await session.comments().pins.first { $0.comments.first?.text == "Is payment missing?" })
    #expect(free.place == Session.Point(x: -400, y: -300), "one on the canvas stays")
  }

  @Test func aThreadIsRepliedResolvedReopenedAndDeleted() async throws {
    let session = try await Session.open(Session.example())
    _ = try await session.comment(.started(at: CGPoint(x: 10, y: 10), card: nil, author: "Ada", text: "Who owns this?"))
    let thread = try #require(try await session.comments().pins.first).id
    #expect(try await session.comment(.replied(thread: thread, author: "Ben", text: "The shop team.")))
    #expect(try await session.comments().pins.first?.comments.map(\.text) == ["Who owns this?", "The shop team."])
    #expect(try await session.comment(.resolved(thread: thread, author: "Ada")))
    let resolved = try await session.comments()
    #expect(resolved.pins.isEmpty && resolved.resolved.first?.resolved?.by == "Ada", "off the canvas, in the resolved")
    #expect(try await session.comment(.reopened(thread: thread)))
    #expect(try await session.comments().pins.count == 1)
    #expect(try await session.comment(.deleted(thread: thread)))
    let gone = try await session.comments()
    #expect(gone.pins.isEmpty && gone.resolved.isEmpty)
    #expect(try await session.place().length == 1, "none of them a change: the example's own entry only")
  }
}
