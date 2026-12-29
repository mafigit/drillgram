import Foundation
import Testing
@testable import DrillgramKit

/// Hints (J87): what breaks a rule of the notation the workspace's shapes come from is the core's
/// (`check_diagram`): the rule sets it uses, each hint with its box or line, its view and its words.
@Suite struct HintsTests {
  @Test func aContainerWithoutTechnologyIsHintedInTheCoresWords() async throws {
    let session = try await Session.open(try Core.loadExample())
    _ = try await session.open(inside: "WebShop")
    let added = try await session.change("add_box", Arguments(["name": "API", "kind": "container", "description": "Takes the orders"])).shown
    let api = try #require(added.workspace.model.objects.first { $0.name == "API" })
    let found = try #require(try await session.hints())
    #expect(found.ruleSets.contains { $0.id == "c4" && $0.on }, "\(found.ruleSets)")
    let hint = try #require(found.hints.first { $0.box == api.id && $0.rule == "c4.technology" }, "\(found.hints.map(\.message))")
    #expect(hint.message == "Container 'API' has no technology: C4 asks for one on every container")
    #expect(hint.ruleSet == "c4" && hint.severity == "info" && hint.line == nil)
    _ = try await session.change("edit_box", Arguments(["box_id": api.id, "technology": "Go"]))
    #expect(try await session.hints()?.hints.contains { $0.box == api.id && $0.rule == "c4.technology" } == false, "put right, gone")
  }

  @Test func plainBoxesGetNoHintsAndNoRuleSet() async throws {
    let session = try await Session.open(Session.new(named: "Plain"))
    _ = try await session.change("add_box", Arguments(["name": "Web", "kind": "box"]))
    let found = try #require(try await session.hints())
    #expect(found.ruleSets.isEmpty && found.hints.isEmpty, "\(found)")
  }
}
