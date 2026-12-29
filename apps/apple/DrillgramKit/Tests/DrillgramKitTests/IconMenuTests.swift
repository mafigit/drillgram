import Foundation
import Testing
@testable import DrillgramKit

/// The icon picker of a card (J36, J76): what it offers, finds and in which order is the core's
/// (`session_editor`'s `icons`), each icon with what `set_box_icons` takes for it; the app's icons are
/// given to the core once (`appIcons`, the app's `catalogue.json`).
@Suite(.serialized) struct IconMenuTests {
  let given: @Sendable () -> Data? = { library.catalogue() }

  @Test func aSearchFindsAnIconAndAPressSetsReplacesAndTakesItOff() async throws {
    let session = try await Session.open(Core.loadExample())
    let menu = try #require(try await session.iconMenu(box: "Payments", text: "postgres", appIcons: given))
    #expect(menu.words.title == "Icons" && menu.words.search == "Find an icon")
    #expect(menu.tabs.first?.name == "All" && menu.tabs.contains { $0.set == "aws" && $0.name == "AWS" })
    let postgres = try #require(menu.icons.first)
    #expect(postgres.title == "PostgreSQL" && !postgres.attached && postgres.to == [postgres.name])
    let set = try await session.change("set_box_icons", Arguments(["box_id": "Payments", "icons": postgres.to]))
    #expect(try await session.said(at: set.shown.place.cursor) == "Changed the icons of \"Payments\"")
    let after = try #require(try await session.iconMenu(box: "Payments", text: "postgres", appIcons: given))
    #expect(after.icons.first?.attached == true && after.icons.first?.to == [], "pressed again it goes")
    let gateway = try #require(try await session.iconMenu(box: "Payments", text: "api gateway", appIcons: given)?.icons.first { $0.title == "Amazon API Gateway" })
    #expect(gateway.to == [gateway.name], "a card carries one: it takes the place of the one there")
    _ = try await session.change("set_box_icons", Arguments(["box_id": "Payments", "icons": gateway.to]))
    _ = try await session.undo()
    #expect(try await session.iconMenu(box: "Payments", text: "postgres", appIcons: given)?.icons.first?.attached == true, "undo brings it back")
  }

  @Test func aSetChosenNarrowsItsIconsAndShortensTheirNames() async throws {
    let session = try await Session.open(Core.loadExample())
    let menu = try #require(try await session.iconMenu(box: "Payments", text: "r2", set: "cloudflare", appIcons: given))
    #expect(menu.set == "cloudflare")
    let r2 = try #require(menu.icons.first { $0.name == "cf-r2" })
    #expect(r2.short == "R2", "with its set chosen, the set's name left out")
  }
}
