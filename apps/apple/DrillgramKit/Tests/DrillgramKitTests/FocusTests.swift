import Foundation
import Testing
@testable import DrillgramKit

/// Focus on one object (J22): what a selection fades and which lines flow is the core's
/// (`session_look`'s `focus`), of the cards the session holds selected.
@Suite struct FocusTests {
  @Test func aSelectedCardKeepsItsLinesAndTheirEndsClearAndFadesTheRest() async throws {
    let example = try Core.loadExample()
    let overview = Scene(workspace: example, view: "landscape", faces: faces, icons: nil)
    let session = try await Session.open(example)
    let focus = try await session.focus(selected: ["SupportAgent"])
    #expect(focus.flowing == ["c2"], "its line flows: \(focus.flowing)")
    #expect(!focus.cards.contains("SupportAgent") && !focus.cards.contains("SupportDesk"), "it and the card at the other end stay clear")
    #expect(Set(focus.cards) == Set(overview.cards.map(\.id)).subtracting(["SupportAgent", "SupportDesk"]), "the rest fades: \(focus.cards)")
    #expect(focus.edges.contains("c1") && !focus.edges.contains("c2"), "the other lines fade: \(focus.edges)")
    #expect(try await session.focus(selected: []) == .none, "nothing selected, nothing fades")
  }

  @Test func aCardConnectedToNothingFadesNothing() async throws {
    let session = try await Session.open(try Core.loadExample())
    let added = try await session.change("add_box", Arguments(["name": "Archive", "kind": "softwareSystem"]))
    let archive = try #require(added.shown.workspace.model.objects.first { $0.name == "Archive" })
    #expect(try await session.focus(selected: [archive.id]) == .none)
  }
}
