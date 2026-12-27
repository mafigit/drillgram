import Foundation
import Testing
@testable import DrillgramKit

/// A SysML view's filters (J147), saved through the core (`create_view` with `view_id` and
/// `sysml`): the boxes they leave out leave the view; one that does not read is refused in the
/// core's words, nothing changed; taken off, the boxes come back.
@Suite struct SysmlViewTests {
  static let car = "package Car {\n    metadata def Hazard {\n        attribute critical : ScalarValues::Boolean;\n    }\n    part seat {\n        @Hazard { critical = true; }\n    }\n    part horn {\n        @Hazard { critical = false; }\n    }\n    part radio;\n    view hazards {\n        expose Car::*[@Hazard];\n    }\n}\n"

  @Test func aViewsFiltersDecideItsBoxes() async throws {
    let session = try await Session.open(Session.new(named: "Car"))
    _ = try await session.lock(false)
    let imported = try await session.importSysml(text: Self.car)
    let car = try #require(imported.shown.workspace.model.objects.first { $0.name == "Car" })
    let inside = try await session.open(inside: car.id)
    let hazards = try #require(inside.workspace.views.first { $0.name == "hazards" })
    #expect(hazards.sysml != nil && hazards.sysml?.filters == nil, "a SysML view, no filter of its own")
    let cards = { (shown: Session.Shown) in shown.workspace.views.first { $0.id == hazards.id }?.positions.keys.sorted() ?? [] }
    #expect(cards(try await session.open(view: hazards.id)) == ["horn", "seat"])
    await #expect(throws: CoreError.refused("The filter '@@' does not read as a SysML expression, as written after filter: @Safety and (as Safety).isMandatory")) {
      try await session.saveSysmlView(hazards.id, filters: ["@@"], viewpoints: [])
    }
    let filtered = try await session.saveSysmlView(hazards.id, filters: ["(as Hazard).critical"], viewpoints: [])
    #expect(cards(filtered) == ["seat"], "the horn leaves")
    #expect(filtered.workspace.views.first { $0.id == hazards.id }?.sysml?.filters == ["(as Hazard).critical"])
    #expect(cards(try await session.saveSysmlView(hazards.id, filters: [], viewpoints: [])) == ["horn", "seat"], "taken off, it comes back")
  }

  /// Its doc and aliases (J147), saved through the core; an alias that does not read is refused in
  /// the core's words; the doc taken away again.
  @Test func aViewsDocAndAliasesAreSaved() async throws {
    let session = try await Session.open(Session.new(named: "Car"))
    _ = try await session.lock(false)
    let imported = try await session.importSysml(text: Self.car)
    let car = try #require(imported.shown.workspace.model.objects.first { $0.name == "Car" })
    let hazards = try #require(try await session.open(inside: car.id).workspace.views.first { $0.name == "hazards" })
    _ = try await session.open(view: hazards.id)
    await #expect(throws: CoreError.refused("The alias 'Loud for' does not read as SysML writes one after alias: Eng for Car::engine")) {
      try await session.saveSysmlView(hazards.id, filters: [], viewpoints: [], doc: "", aliases: ["Loud for"])
    }
    let saved = try await session.saveSysmlView(hazards.id, filters: [], viewpoints: [], doc: "What can hurt.", aliases: ["Loud for Car::horn"])
    let sysml = saved.workspace.views.first { $0.id == hazards.id }?.sysml
    #expect(sysml?.doc == "What can hurt." && sysml?.aliases == ["Loud for Car::horn"])
    let cleared = try await session.saveSysmlView(hazards.id, filters: [], viewpoints: [], doc: "", aliases: [])
    let now = cleared.workspace.views.first { $0.id == hazards.id }?.sysml
    #expect((now?.doc ?? "").isEmpty && (now?.aliases ?? []).isEmpty, "taken away: \(String(describing: now))")
  }

  /// What it is and what it is a view of (J147), the core's choices: "view def" waits and says
  /// why; moved to the Overview, said in the history's words, and the form then picks that.
  @Test func aViewIsMovedAndWhatItIsWaitsWhereItMust() async throws {
    let session = try await Session.open(Session.new(named: "Car"))
    _ = try await session.lock(false)
    #expect(try await session.sysmlViewChoices() == nil, "no SysML view open")
    let imported = try await session.importSysml(text: Self.car)
    let car = try #require(imported.shown.workspace.model.objects.first { $0.name == "Car" })
    let hazards = try #require(try await session.open(inside: car.id).workspace.views.first { $0.name == "hazards" })
    _ = try await session.open(view: hazards.id)
    let choices = try #require(try await session.sysmlViewChoices())
    #expect(choices.metaclasses.map(\.label) == ["view", "view def"] && choices.metaclasses.first?.picked == true)
    #expect(choices.metaclasses.last?.problem?.hasPrefix("A view def exposes nothing in SysML 2.0") == true)
    #expect(choices.homes.first == .init(id: nil, name: "The Overview", picked: false))
    #expect(choices.homes.first { $0.picked }?.id == "Car")
    let moved = try await session.saveSysmlView(hazards.id, filters: [], viewpoints: [], home: "")
    #expect(moved.titles[hazards.id] == "Overview: hazards")
    #expect(try await session.history().last?.text == #"Moved the view "hazards" to the Overview"#)
    #expect(try #require(try await session.sysmlViewChoices()).homes.first?.picked == true)
  }
}
