import Foundation
import Testing
@testable import DrillgramKit

/// The panel of decisions (J101): what it lists, opens, writes and saves, the badges and the
/// document are the core's (`session_editor`'s decisions); the form saves through `session_event`.
@Suite struct DecisionsTests {
  @Test func aDecisionWrittenInTheFormIsListedOpenedBadgedAndExported() async throws {
    let session = try await Session.open(try Core.loadExample())
    let form = try #require(try await session.decisionForm(day: "2026-12-29", boxes: ["WebShop"]))
    #expect(form.save == "Add" && form.about == "About: Web Shop", "\(form)")
    #expect(form.fields.map(\.field) == ["title", "date", "context", "decision", "consequences"])
    #expect(try await session.saveDecision(day: "2026-12-29", written: ["title": " "], boxes: ["WebShop"]) == nil, "no title, nothing saved")
    var written = form.text
    written["title"] = "Use PostgreSQL for orders"
    written["context"] = "Orders need *transactions*."
    let saved = try #require(try await session.saveDecision(day: "2026-12-29", written: written, boxes: form.boxes))
    let list = try await session.decisions()
    let one = try #require(list.decisions.first { $0.number == saved.opens })
    #expect(one.title == "Use PostgreSQL for orders" && one.adr.hasPrefix("ADR-"), "\(one)")
    #expect(list.add != nil && list.export.ready)
    #expect(try await session.decisions(about: "WebShop").about?.says == "About Web Shop")
    let opened = try #require(try await session.decision(saved.opens))
    #expect(opened.sections.first?.text == "Orders need *transactions*.")
    #expect(opened.boxes.map(\.name) == ["Web Shop"] && opened.boxes.first?.view != nil)
    #expect(opened.statuses?.first { $0.status == "superseded" }?.can == false, "nothing to supersede it with")
    #expect(try await session.decisionBadges() == [Session.DecisionBadge(box: "WebShop", count: 1, says: "1 decision", about: "Decisions about Web Shop: why it is so")])
    let file = try await session.decisionsFile()
    #expect(file.name == "decisions.md" && file.text.contains("Use PostgreSQL for orders"))
  }

  @Test func whileLockedTheListReadsAndOffersNoChange() async throws {
    let session = try await Session.open(try Core.loadExample())
    let form = try #require(try await session.decisionForm(day: "2026-12-29"))
    var written = form.text
    written["title"] = "Keep the shop one service"
    let saved = try #require(try await session.saveDecision(day: "2026-12-29", written: written))
    _ = try await session.lock(true)
    #expect(try await session.decisions().add == nil)
    let opened = try #require(try await session.decision(saved.opens))
    #expect(opened.statuses == nil && opened.edit == nil && opened.remove == nil && opened.link == nil)
    #expect(try await session.decisionForm(day: "2026-12-29") == nil)
  }
}
