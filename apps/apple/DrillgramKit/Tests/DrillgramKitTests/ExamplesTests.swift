import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// The catalogue of examples (J90) through the core (`example_rule`), its picture drawn by the app,
/// and an example brought in (`session_editor`'s `examples`, `load_example`). The answers written
/// out are packages/core's, as bringMenus.spec.ts holds them to the web's.
@Suite struct ExamplesTests {
  @Test func theCatalogueIsTheCoresInItsGroupsAndOrder() throws {
    let groups = try Examples.catalogue()
    #expect(groups.map(\.group) == ["C4", "AWS", "Google Cloud"])
    #expect(groups.flatMap(\.examples).map(\.name) == ["Bookshop", "Three-tier web app", "Serverless API", "Data lake", "Web app on Cloud Run", "Microservices on GKE", "Analytics pipeline"])
    for example in groups.flatMap(\.examples) {
      #expect(example.views.first == "Structure", "\(example.id)")
      #expect(example.says.views.hasPrefix("Views: Structure"), "\(example.id)")
      #expect(example.says.add == "Add \(example.name)" && example.says.preview == "\(example.name): its Overview")
      #expect((example.preview?.boxes.count ?? 0) > 3, "\(example.id) has a picture")
    }
  }

  @Test func aPictureIsItsCardsInTheMiddleOfItsFrame() throws {
    let bookshop = try #require(try Examples.catalogue().first?.examples.first)
    let image = try #require(Examples.picture(of: bookshop, size: CGSize(width: 200, height: 100), scale: 2, theme: .light))
    #expect(image.width == 400 && image.height == 200)
    let pixels = try #require(image.dataProvider?.data as Data?)
    let alpha = { (x: Int, y: Int) in pixels[y * image.bytesPerRow + x * 4 + 3] }
    #expect(alpha(0, 0) == 0 && alpha(399, 199) == 0, "room around it")
    var drawn = 0
    for y in stride(from: 0, to: 200, by: 2) { for x in stride(from: 0, to: 400, by: 2) where alpha(x, y) > 0 { drawn += 1 } }
    #expect(drawn > 500, "its cards and lines: \(drawn)")
  }

  @Test func noPictureWhereTheOverviewIsEmpty() throws {
    let json = #"{"id":"x","name":"X","about":"","brief":"","views":["Structure"],"icons":[],"says":{"views":"Views: Structure","preview":"X: its Overview","add":"Add X"}}"#
    let example = try JSONDecoder().decode(Examples.Example.self, from: Data(json.utf8))
    #expect(Examples.picture(of: example, size: CGSize(width: 200, height: 100), scale: 2, theme: .light) == nil)
  }

  @Test func theMenuSaysWhereAnExampleGoes() async throws {
    let full = try await Session.open(Session.example()).examples()
    #expect(full.entry == Session.ExamplesMenu.Entry(label: "Examples", hint: "C4, AWS, Google Cloud", group: "Examples and workspaces"))
    #expect(full.title == "Examples" && !full.here && full.refused == nil)
    #expect(full.says == "Whole sets of diagrams to build on. The one you add comes onto this diagram, beside what is there; Undo takes it back.")
    let flow = try await Session.open(Session.example())
    _ = try await flow.open(view: "view-1")
    #expect(try await flow.examples().refused == "An example goes onto a diagram of boxes: a flow shows its steps. Open another view and add it there.", "said, not thrown")
    let empty = try await Session.open(Session.new(named: "Shop")).examples()
    #expect(empty.here)
    #expect(empty.says == "Whole sets of diagrams to build on. The one you add fills this workspace; Undo takes it back.")
  }

  @Test func anExampleFillsAnEmptyWorkspaceInOneChangeAndGoesBesideWhatIsThere() async throws {
    let empty = try await Session.open(Session.new(named: "Shop"))
    _ = try await empty.lock(false)
    let filled = try await empty.loadExample("bookshop")
    #expect(filled.workspace.model.objects.contains { $0.name == "Customer" })
    #expect(try await empty.undo().shown.workspace.model.objects.isEmpty, "one undo empties it")

    let full = try await Session.open(Session.example())
    let before = try await full.lock(false).workspace.model.objects.count
    let added = try await full.loadExample("aws-three-tier")
    #expect(added.workspace.model.objects.count > before)
    #expect(added.workspace.model.objects.contains { $0.name == "Application Load Balancer" })
    #expect(try await full.undo().shown.workspace.model.objects.count == before)
  }
}
