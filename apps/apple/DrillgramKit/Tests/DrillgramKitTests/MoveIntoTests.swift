import Foundation
import Testing
@testable import DrillgramKit

/// "Move into…" (J121): what it offers is the core's (`session_editor`'s `moveInto`), in its words:
/// the top where the box stands in one, then every box it may go into, each with the boxes it stands
/// in; the move is the tool `move_box_into`, one change that undo takes back.
@Suite struct MoveIntoTests {
  @Test func theMenuIsTheCoresAndAMoveIsOneChange() async throws {
    let session = try await Session.open(Core.loadExample())
    let menu = try #require(try await session.moveMenu(box: "AdNetwork"))
    #expect(menu.title == "Move \"Ad Network\" into")
    #expect(menu.says == "Pick the box it goes into. It keeps its parts and connections; undo takes the move back.")
    #expect(menu.top == nil, "it stands on the Overview")
    #expect(menu.words.search == "Find a box" && menu.words.none == "No box found.")
    let shop = try #require(menu.places.first { $0.id == "WebShop" })
    #expect(shop.says == "Web Shop" && shop.about == "Software System")
    #expect(!menu.places.contains { $0.id == "AdNetwork" }, "not into itself")
    let moved = try await session.change("move_box_into", Arguments(["box_id": "AdNetwork", "into_box_id": "WebShop"]))
    #expect(try await session.said(at: moved.shown.place.cursor) == "Moved \"Ad Network\" into \"Web Shop\"")
    let inside = try #require(try await session.moveMenu(box: "AdNetwork"))
    #expect(inside.top?.says == "The top: on the Overview", "now it stands in a box")
    #expect(!inside.places.contains { $0.id == "WebShop" }, "not the box it stands in")
    _ = try await session.undo()
    #expect(try await session.moveMenu(box: "AdNetwork")?.top == nil, "undone")
  }
}
