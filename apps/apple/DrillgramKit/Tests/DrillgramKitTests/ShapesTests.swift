import Foundation
import Testing
@testable import DrillgramKit

/// "+" and "Change kind…" (J41, J46, J53, J75, J89, J122): what they offer is the core's
/// (`session_editor`'s `shapes`, `shapesFound`, `kinds`), each shape with what `add_box` or
/// `change_box_kind` takes for it, passed on whole: nothing of it is read in Swift.
@Suite(.serialized) struct ShapesTests {
  let given: @Sendable () -> Data? = { library.catalogue() }

  @Test func onAC4ViewTheTabsAreBasicAndC4AndAShapeAddsWhatTheCoreSays() async throws {
    let session = try await Session.open(Core.loadExample())
    let menu = try await session.shapeMenu(recent: [], here: [], appIcons: given)
    #expect(menu.words.title == "Shapes" && menu.words.more == "More libraries")
    #expect(menu.first == "C4" && menu.tabs.contains("Basic") && menu.tabs.contains("C4"))
    #expect(!menu.tabs.contains("Code"), "code is a library of its own")
    let c4 = try #require(menu.libraries.first { $0.name == "C4" })
    #expect(c4.shapes.map(\.label).starts(with: ["Person", "Software System", "Container", "Component", "Infrastructure Node", "Deployment Node"]))
    let system = try #require(c4.shapes.first { $0.label == "Software System" })
    #expect(system.says == "Add Software System")
    let added = try await session.change("add_box", system.add.arguments(adding: ["name": system.label]))
    let id = try #require((try JSONSerialization.jsonObject(with: added.answer) as? [String: Any])?["id"] as? String)
    #expect(added.shown.workspace.model.objects.first { $0.id == id }?.kind == "softwareSystem")
  }

  @Test func aLanguageIsFoundAndAddsItsMostUsualThing() async throws {
    let session = try await Session.open(Core.loadExample())
    let found = try await session.shapesFound("go", appIcons: given)
    let go = try #require(found.first { $0.label == "Go" && $0.library == "Code" })
    #expect(go.says == "Add Go" && go.technology == "Go struct")
    let added = try await session.change("add_box", go.add.arguments(adding: ["name": go.label]))
    let id = try #require((try JSONSerialization.jsonObject(with: added.answer) as? [String: Any])?["id"] as? String)
    let box = try #require(added.shown.workspace.model.objects.first { $0.id == id })
    #expect(box.kind == "code" && box.technology == "Go struct")
  }

  @Test func theKindsAreTheCoresWithWhatTheBoxIsNowAndAPickChangesIt() async throws {
    let session = try await Session.open(Core.loadExample())
    let menu = try #require(try await session.kindMenu(box: "Customer", appIcons: given))
    #expect(menu.title == "Change the kind of \"Customer\"")
    let c4 = try #require(menu.groups.first { $0.name == "C4" })
    #expect(c4.shapes.first { $0.label == "Person" }?.now == true)
    let system = try #require(c4.shapes.first { $0.label == "Software System" })
    #expect(system.says == "Software System (C4)" && !system.now)
    let changed = try await session.change("change_box_kind", system.to.arguments(adding: ["box_id": "Customer"]))
    #expect(changed.shown.workspace.model.objects.first { $0.id == "Customer" }?.kind == "softwareSystem")
  }
}
