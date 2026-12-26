import Foundation
import Testing
@testable import DrillgramKit

/// Imports (J162, J182): another tool's diagram, as text or its file, read by the core
/// (`import_diagram`) and brought onto the open view as one change, with what came and what was
/// left out in the web's words where the core says it.
@Suite struct ImportTests {
  static let drawio = """
    <mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>\
    <mxCell id="a" value="Web App" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="120" height="60" as="geometry"/></mxCell>\
    <mxCell id="b" value="Orders DB" style="shape=cylinder3;" vertex="1" parent="1"><mxGeometry x="240" y="40" width="80" height="80" as="geometry"/></mxCell>\
    <mxCell id="e" value="Reads from" edge="1" source="a" target="b" parent="1"><mxGeometry relative="1" as="geometry"/></mxCell>\
    </root></mxGraphModel></diagram><diagram name="Other"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>\
    <mxCell id="c" value="Elsewhere" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>\
    </root></mxGraphModel></diagram></mxfile>
    """

  func opened() async throws -> Session {
    let session = try await Session.open(Session.new(named: "Shop"))
    _ = try await session.lock(false)
    return session
  }

  @Test func aDiagramAsTextComesInAsOneChange() async throws {
    let session = try await opened()
    let text = "C4Context\n  Person(customer, \"Customer\")\n  System(shop, \"Online Shop\")\n  Rel(customer, shop, \"Places orders in\")"
    let imported = try await session.importDiagram("mermaid", text: text)
    #expect(Set(imported.shown.workspace.model.objects.map(\.name)) == ["Customer", "Online Shop"])
    #expect(imported.shown.place.length == 1, "one change")
    let back = try await session.undo()
    #expect(back.shown.workspace.model.objects.isEmpty, "one undo takes it back")
  }

  @Test func aDrawingSaysWhatCameAndWhatWasLeftOut() async throws {
    let session = try await opened()
    let imported = try await session.importDiagram("drawio", text: Self.drawio)
    let names = Set(imported.shown.workspace.model.objects.map(\.name))
    #expect(names.isSuperset(of: ["Web App", "Orders DB"]) && !names.contains("Elsewhere"), "its first page: \(names)")
    let report = try #require(imported.report)
    #expect(report.contains(#"Left out: 1 other page ("Other")"#), "said: \(report)")
  }

  @Test func whatIsNoDiagramIsRefusedAndNothingChanges() async throws {
    let session = try await opened()
    await #expect(throws: CoreError.self) { try await session.importDiagram("drawio", text: "<mxfile><nothing/></mxfile>") }
    #expect(try await session.shown().place.length == 0)
  }
}

/// SysML v2 text (J141), read by the core (`import_sysml`): each package a box on the open view,
/// one change; the lines whose names find nothing are said; what does not read is refused with
/// its line and column.
@Suite struct SysmlImportTests {
  func opened() async throws -> Session {
    let session = try await Session.open(Session.new(named: "Shop"))
    _ = try await session.lock(false)
    return session
  }

  @Test func packagesComeInAsOneChange() async throws {
    let session = try await opened()
    let text = "package Vehicles {\n    part def Vehicle;\n    part def Engine;\n}\npackage Power {\n    part def Battery;\n}\n"
    let imported = try await session.importSysml(text: text)
    let names = Set(imported.shown.workspace.model.objects.map(\.name))
    #expect(names.isSuperset(of: ["Vehicles", "Power", "Vehicle", "Engine", "Battery"]), "\(names)")
    #expect(imported.report == nil, "nothing left out")
    #expect(imported.shown.place.length == 1, "one change")
    let back = try await session.undo()
    #expect(back.shown.workspace.model.objects.isEmpty, "one undo takes it back")
  }

  @Test func aNameThatFindsNothingIsSaid() async throws {
    let session = try await opened()
    let text = "package A {\n    part def Engine;\n}\npackage B {\n    part def Car :> Engine;\n}\n"
    let imported = try await session.importSysml(text: text)
    let report = try #require(imported.report)
    #expect(report.contains("Engine"), "said: \(report)")
  }

  @Test func whatDoesNotReadIsRefusedWithItsLine() async throws {
    let session = try await opened()
    do {
      _ = try await session.importSysml(text: "package Vehicles {\n    part def Vehicle;\n    part engine : ;\n}\n")
      Issue.record("refused")
    } catch CoreError.refused(let words) {
      #expect(words.hasPrefix("Line 3, column 19:"), "said: \(words)")
    }
    #expect(try await session.shown().place.length == 0)
  }
}
