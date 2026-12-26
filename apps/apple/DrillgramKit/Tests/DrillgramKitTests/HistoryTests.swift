import Foundation
import Testing
@testable import DrillgramKit

/// The history (J31, J149): every change in the history's words with its time, as the core reads
/// it (`read_history`), and a place in it gone to (`move_history`'s `go_to`).
@Suite struct HistoryTests {
  @Test func theHistoryListsEveryChangeAndGoesToOne() async throws {
    let session = try await Session.open(Session.new(named: "Shop"))
    _ = try await session.lock(false)
    _ = try await session.change("add_box", Arguments(["name": "Online Shop"]))
    _ = try await session.change("add_box", Arguments(["name": "Billing"]))
    let changes = try await session.history()
    #expect(changes.map(\.position) == [1, 2])
    #expect(changes[0].text.contains("Online Shop") && changes[1].text.contains("Billing"), "in the history's words: \(changes.map(\.text))")
    #expect(changes.allSatisfy { $0.at != nil }, "each with its time")
    let back = try await session.go(to: 1)
    #expect(back.place.cursor == 1 && back.place.length == 2, "back, the later change kept")
    #expect(!back.workspace.model.objects.contains { $0.name == "Billing" })
    let start = try await session.go(to: 0)
    #expect(start.place.cursor == 0 && start.workspace.model.objects.isEmpty, "the start of the history")
    let now = try await session.go(to: 2)
    #expect(now.place.cursor == 2 && now.workspace.model.objects.count == 2, "back to now")
  }

  /// More changes than the core reads at once (100) are all listed.
  @Test func aLongHistoryIsListedWhole() async throws {
    let session = try await Session.open(Session.new(named: "Shop"))
    _ = try await session.lock(false)
    for i in 1...101 { _ = try await session.change("add_box", Arguments(["name": "Box \(i)"])) }
    let changes = try await session.history()
    #expect(changes.map(\.position) == Array(1...101))
  }
}
