import Foundation
import Testing
@testable import DrillgramKit

/// "Model views" (J98, J88, J144): the menu, the tree of the model, the dependency matrix and the grid
/// of SysML's requirements are the core's (`session_editor`'s `modelViews`, `modelTree`,
/// `dependencyMatrix`, `requirements`), and so is where a box pressed in one of them opens (`boxShownAt`).
@Suite struct ModelViewsTests {
  @Test func theMenuOffersRequirementsOnlyWhereTheWorkspaceUsesSysml() async throws {
    let session = try await Session.open(try Core.loadExample())
    let menu = try await session.modelViews()
    #expect(menu.entries.map(\.key) == ["matrix", "graph", "tree", "tags", "decisions"], "\(menu.entries)")
    #expect(menu.entries.first?.says == "Dependency matrix" && menu.entries.first?.opens == "dialog")
    _ = try await session.importSysml(text: Self.car)
    #expect(try await session.modelViews().entries.contains { $0.key == "requirements" && $0.says == "Requirements" })
  }

  @Test func theTreeNestsTheBoxesAndItsFilterKeepsWhatHoldsTheWord() async throws {
    let session = try await Session.open(try Core.loadExample())
    let tree = try await session.modelTree()
    #expect(tree.title == "Model tree" && tree.none == nil && tree.filter.placeholder.contains("Filter"))
    let shop = try #require(tree.lines.first { $0.name == "Web Shop" })
    #expect(shop.says.hasPrefix("Web Shop [") && shop.children.contains { $0.name == "Shop API" }, "\(shop.says)")
    let api = try #require(shop.children.first { $0.name == "Shop API" })
    let filtered = try await session.modelTree(filter: api.type.lowercased())
    #expect(filtered.lines.contains { $0.name == "Web Shop" && $0.children.contains { $0.name == "Shop API" } }, "the box it is in kept")
    #expect(try await session.modelTree(filter: "no box says this").none == "Nothing says that.")
  }

  @Test func theMatrixCountsTheConnectionsFromEachRowToEachColumn() async throws {
    let session = try await Session.open(try Core.loadExample())
    let matrix = try await session.dependencyMatrix()
    #expect(matrix.title == "Dependency matrix: Overview" && !matrix.columns.isEmpty, "\(matrix.title)")
    let cell = try #require(matrix.rows.flatMap(\.cells).first)
    #expect(cell.count > 0 && cell.says.contains("from ") && !cell.lines.isEmpty, "\(cell)")
    #expect(matrix.columns.indices.contains(cell.column))
    let hidden = try await session.dependencyMatrix(hideEmpty: true)
    #expect(hidden.rows.allSatisfy { !$0.cells.isEmpty } && hidden.rows.count <= matrix.rows.count)
  }

  @Test func theRequirementsAreSysmlsGridAnOwnerBeforeWhatIsNestedInIt() async throws {
    let session = try await Session.open(try Core.loadExample())
    #expect(try await session.requirements().none == "No requirements yet.")
    _ = try await session.importSysml(text: Self.car)
    let grid = try await session.requirements()
    #expect(grid.columns == ["Id", "Name", "Text", "Satisfied by", "Verified by"])
    let names = grid.rows.map(\.name)
    let mass = try #require(grid.rows.first { $0.name == "massLimit" })
    #expect(mass.shortName == "R1" && mass.depth == 0 && mass.satisfiedBy == "vehicle", "\(mass)")
    let fuel = try #require(grid.rows.first { $0.name == "fuelLimit" })
    #expect(fuel.depth == 1 && names.firstIndex(of: "massLimit")! < names.firstIndex(of: "fuelLimit")!)
    let at = try #require(try await session.boxShownAt(fuel.id))
    #expect(try await session.open(view: at.view).view == at.view, "the inside of massLimit, though never opened")
  }

  @Test func aBoxPressedOpensWhereTheCoreSays() async throws {
    let example = try Core.loadExample()
    let session = try await Session.open(example)
    let api = try #require(example.model.objects.first { $0.name == "Shop API" })
    let shown = try #require(try await session.boxShownAt(api.id))
    #expect(shown.card == api.id && example.views.contains { $0.id == shown.view }, "\(shown)")
    #expect(try await session.boxShownAt("no such box") == nil)
  }

  static let car = """
  part def Vehicle;

  part vehicle : Vehicle;

  requirement <'R1'> massLimit {
      doc /* The vehicle shall weigh at most 2000 kg. */
      requirement <'R1.1'> fuelLimit {
          doc /* The fuel shall weigh at most 60 kg. */
      }
  }

  satisfy massLimit by vehicle;
  """
}
