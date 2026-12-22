import Foundation
import Testing
@testable import DrillgramKit

/// The reader's lens (J12, J69): a perspective of a tag group and sticky notes hidden, the session's
/// state and not a change of the workspace, drawn as the core draws it.
@Suite struct LensTests {
  /// The example with Customer and Web Shop tagged "Shop" of the group "Team", Warehouse
  /// "Logistics", and a sticky note on the Overview.
  static func tagged() throws -> Workspace {
    var ws = try Core.loadExample()
    for (box, tag) in [("Customer", "Shop"), ("WebShop", "Shop"), ("Warehouse", "Logistics")] {
      ws = try Core.apply(.init(type: "objectTagged", fields: ["object": box, "group": "Team", "tag": tag]), to: ws)
    }
    return try Core.apply(.init(type: "objectAdded", fields: ["view": "landscape", "kind": "box", "name": "Ask legal", "details": ["shape": "stickyNote"], "at": ["x": 40, "y": 40]]), to: ws)
  }

  @Test func theTagGroupsOfAWorkspaceAreRead() throws {
    let groups = try Self.tagged().tags
    #expect(groups.map(\.name) == ["Team"])
    #expect(groups.first?.tags.map(\.name) == ["Shop", "Logistics"])
  }

  @Test func aLensIsTheSessionsAndChangesNothingOfTheWorkspace() async throws {
    let ws = try Self.tagged()
    let session = try await Session.open(ws)
    let group = try #require(ws.tags.first?.id)
    let shown = try await session.set(Lens(perspective: group, notesHidden: true))
    #expect(shown.lens == Lens(perspective: group, notesHidden: true))
    #expect(shown.workspace == ws, "the workspace stays as it was")
    #expect(try await session.length() == 0, "nothing in the history")
    let inside = try await session.open(inside: "WebShop")
    #expect(inside.lens.notesHidden, "the lens stays when another view opens")
  }

  @Test func stickyNotesHiddenAreNeitherDrawnNorFound() throws {
    let ws = try Self.tagged()
    let seen = Scene(workspace: ws, view: "landscape", faces: faces, icons: nil)
    #expect(seen.cards.contains { $0.name == "Ask legal" })
    let hidden = Scene(workspace: ws, view: "landscape", faces: faces, icons: nil, lens: Lens(notesHidden: true))
    #expect(!hidden.cards.contains { $0.name == "Ask legal" }, "the core's scene leaves the note out")
    #expect(hidden.cards.count == seen.cards.count - 1)
    #expect(hidden.failure == nil)
  }

  @Test func underAPerspectiveACardSaysItsTagOfTheGroup() throws {
    let ws = try Self.tagged()
    let group = try #require(ws.tags.first?.id)
    let scene = Scene(workspace: ws, view: "landscape", faces: faces, icons: nil, lens: Lens(perspective: group))
    #expect(scene.cards.first { $0.id == "Customer" }?.badge == "Team: Shop")
    #expect(scene.cards.first { $0.id == "Warehouse" }?.badge == "Team: Logistics")
    #expect(scene.cards.first { $0.id == "Payments" }?.badge == nil)
    let plain = Scene(workspace: ws, view: "landscape", faces: faces, icons: nil)
    #expect(plain.cards.first { $0.id == "Customer" }?.badge == nil)
  }

  @Test func aPerspectiveOfAGroupThatIsNotThereIsNone() throws {
    #expect(try Lens(perspective: "gone").input(in: Self.tagged()) == Data(#"{"notesHidden":false}"#.utf8))
  }
}
