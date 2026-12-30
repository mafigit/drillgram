import Foundation
import Testing
@testable import DrillgramKit

/// Hints (J87): the panel is the core's (`session_editor`'s `hints`): its words, the rule sets the
/// workspace uses each with its switch, each hint with its box or line, its view, what a press does,
/// and the events "Ignore here" and a switch give `session_event`.
@Suite struct HintsTests {
  /// The example inside WebShop with a container "API" without technology, and its hint.
  func api() async throws -> (Session, String, Session.Hints.Hint) {
    let session = try await Session.open(try Core.loadExample())
    _ = try await session.lock(false)
    _ = try await session.open(inside: "WebShop")
    let added = try await session.change("add_box", Arguments(["name": "API", "kind": "container", "description": "Takes the orders"])).shown
    let api = try #require(added.workspace.model.objects.first { $0.name == "API" }).id
    let found = try #require(try await session.hints())
    let hint = try #require(found.hints.first { $0.box == api && $0.rule == "c4.technology" }, "\(found.hints.map(\.message))")
    return (session, api, hint)
  }

  @Test func aContainerWithoutTechnologyIsHintedInTheCoresWords() async throws {
    let (session, api, hint) = try await api()
    let found = try #require(try await session.hints())
    let c4 = try #require(found.ruleSets.first { $0.id == "c4" }, "\(found.ruleSets)")
    #expect(c4.on && c4.says == "C4 rules" && c4.about == "Switch the C4 rules off for this workspace" && c4.event != nil)
    #expect(found.title == "Hints" && found.count.hasPrefix("\(found.hints.count) hint") && found.says == found.count && found.none == nil)
    #expect(hint.message == "Container 'API' has no technology: C4 asks for one on every container")
    #expect(hint.ruleSet == "c4" && !hint.warning && hint.line == nil)
    #expect(hint.go == "Open its view and select it")
    #expect(hint.edit?.says == "Open its form" && hint.ignore?.says == "Ignore here" && hint.ignore?.event != nil)
    _ = try await session.change("edit_box", Arguments(["box_id": api, "technology": "Go"]))
    #expect(try await session.hints()?.hints.contains { $0.box == api && $0.rule == "c4.technology" } == false, "put right, gone")
  }

  /// "Ignore here": one change, said in the history's words; the hint goes, and an undo brings it back.
  @Test func anIgnoredHintGoesUntilAnUndo() async throws {
    let (session, api, hint) = try await api()
    let count = try #require(try await session.hints()).hints.count
    let made = try await session.event(json: try #require(hint.ignore?.event).json)
    #expect(made.changed)
    #expect(try await session.said(at: made.shown.place.cursor) != nil)
    let after = try #require(try await session.hints())
    #expect(!after.hints.contains { $0.box == api && $0.rule == "c4.technology" } && after.hints.count == count - 1)
    _ = try await session.undo()
    #expect(try await session.hints()?.hints.contains { $0.box == api && $0.rule == "c4.technology" } == true)
  }

  /// A rule set switched off: no hints, the button says so and the panel why; on again, they are back.
  @Test func aRuleSetSwitchedOffHidesItsHints() async throws {
    let (session, _, _) = try await api()
    let c4 = try #require(try await session.hints()?.ruleSets.first { $0.id == "c4" })
    #expect(try await session.event(json: try #require(c4.event).json).changed)
    let off = try #require(try await session.hints())
    #expect(off.hints.isEmpty && off.says == "Hints off" && off.none == "The rules are off: switch them on to see the hints.")
    let now = try #require(off.ruleSets.first { $0.id == "c4" })
    #expect(!now.on && now.about == "Switch the C4 rules on for this workspace")
    #expect(try await session.event(json: try #require(now.event).json).changed)
    #expect(try await session.hints()?.hints.isEmpty == false)
  }

  /// Locked, the core offers nothing that changes: no switch, no form, no "Ignore here".
  @Test func lockedNothingIsOffered() async throws {
    let (session, _, _) = try await api()
    _ = try await session.lock(true)
    let found = try #require(try await session.hints())
    #expect(!found.hints.isEmpty && found.hints.allSatisfy { $0.edit == nil && $0.ignore == nil })
    #expect(found.ruleSets.allSatisfy { $0.event == nil })
  }

  @Test func plainBoxesGetNoHintsAndNoRuleSet() async throws {
    let session = try await Session.open(Session.new(named: "Plain"))
    _ = try await session.change("add_box", Arguments(["name": "Web", "kind": "box"]))
    let found = try #require(try await session.hints())
    #expect(found.ruleSets.isEmpty && found.hints.isEmpty, "\(found)")
  }
}
