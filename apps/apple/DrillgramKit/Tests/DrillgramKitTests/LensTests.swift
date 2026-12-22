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

  /// Focus and hide (J12): which boxes they leave out is the session's (`session_shown`'s
  /// `hidden`); the scene drawn with them leaves those cards out and every line to one of them.
  @Test func aFocusLeavesOutWhatTheSessionSaysAndTheSceneFollows() async throws {
    let ws = try Self.tagged()
    let team = try #require(ws.tags.first)
    let shop = try #require(team.tags.first { $0.name == "Shop" }?.id), logistics = try #require(team.tags.first { $0.name == "Logistics" }?.id)
    let session = try await Session.open(ws)
    let focused = try await session.set(Lens(focus: [shop]))
    #expect(focused.lens.focus == [shop])
    #expect(focused.lens.active)
    #expect(!focused.hidden.contains("Customer") && !focused.hidden.contains("WebShop"))
    #expect(focused.hidden.contains("Payments") && focused.hidden.contains("Warehouse"))
    let scene = Scene(workspace: focused.workspace, view: focused.view, faces: faces, icons: nil, lens: focused.lens, hidden: focused.hidden)
    #expect(Set(scene.cards.map(\.id)) == ["Customer", "WebShop"])
    #expect(scene.lines.allSatisfy { ["Customer", "WebShop"].contains($0.from) && ["Customer", "WebShop"].contains($0.to) })
    let hiding = try await session.set(Lens(hidden: [logistics]))
    #expect(hiding.hidden == ["Warehouse"])
    let shown = Scene(workspace: hiding.workspace, view: hiding.view, faces: faces, icons: nil, lens: hiding.lens, hidden: hiding.hidden)
    #expect(!shown.cards.contains { $0.id == "Warehouse" } && shown.cards.contains { $0.id == "WarehouseWorker" })
    #expect(!shown.lines.contains { $0.to == "Warehouse" || $0.from == "Warehouse" })
    let all = try await session.set(Lens())
    #expect(all.hidden.isEmpty && !all.lens.active)
  }

  @Test func theCountOfATagIsTheBoxesThatHaveIt() throws {
    let ws = try Self.tagged()
    let team = try #require(ws.tags.first)
    #expect(team.tags.map { ws.boxes(taggedWith: $0.id) } == [2, 1])
    #expect(Lens.counted(1) == "1 box" && Lens.counted(2) == "2 boxes")
  }
}
