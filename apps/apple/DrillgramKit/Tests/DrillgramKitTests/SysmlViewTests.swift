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
}
