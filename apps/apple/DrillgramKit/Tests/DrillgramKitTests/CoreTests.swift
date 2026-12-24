import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

@Suite struct CoreTests {
  @Test func anEmptyWorkspaceHasOneViewAndNothingOnIt() throws {
    let workspace = try Workspace.empty()
    #expect(workspace.model.objects.isEmpty)
    #expect(workspace.views.map(\.id) == ["landscape"])
  }

  @Test func theCoreLoadsTheExampleAsTheWebDoes() throws {
    let workspace = try Core.loadExample()
    #expect(workspace.model.objects.count == 37)
    #expect(workspace.model.connections.count == 38)
    #expect(workspace.views.first?.id == "landscape")
    #expect(workspace.model.objects.contains { $0.name == "Customer" && $0.kind == "person" })
  }

  @Test func anEventOfAKindNobodyKnowsChangesNothing() throws {
    let workspace = try Core.loadExample()
    #expect(try Core.apply(.init(type: "noSuchEvent"), to: workspace) == workspace)
  }

  @Test func anEventTheReferenceRefusesIsOddAndSaysWhy() throws {
    #expect(throws: CoreError.odd("moves are no list")) { try Core.apply(.init(type: "objectsMoved", fields: ["view": "landscape"]), to: Workspace.empty()) }
  }

  @Test func aMoveMovesTheCardOnThatViewOnly() throws {
    let workspace = try Core.loadExample()
    let moved = try Core.apply(.init(type: "objectsMoved", fields: ["view": "landscape", "moves": [["object": "Customer", "to": ["x": 600, "y": 80]]]]), to: workspace)
    #expect(moved.views.first { $0.id == "landscape" }?.positions["Customer"] == CGPoint(x: 600, y: 80))
    #expect(moved.views.first { $0.id == "inside-WebShop" }?.positions["Customer"] == workspace.views.first { $0.id == "inside-WebShop" }?.positions["Customer"])
  }

  @Test func aFunctionTheCoreDoesNotHaveIsAnError() {
    #expect(String(decoding: Core.ask("format_disk", Data("{}".utf8)), as: UTF8.self) == #"{"error":"no function format_disk"}"#)
  }

  @Test func aDrillIntoABoxOpensTheViewInsideIt() throws {
    let workspace = try Core.loadExample()
    guard case let .view(opened, id) = try Core.drillDown(into: "WebShop", from: "landscape", in: workspace) else {
      Issue.record("Web Shop has a view inside it"); return
    }
    #expect(id == "inside-WebShop")
    #expect(opened.views.contains { $0.id == "inside-WebShop" && $0.scope == "WebShop" })
  }

  @Test func aDrillIntoABoxWithNothingInsideMakesItsView() throws {
    guard case let .view(opened, id) = try Core.drillDown(into: "Customer", from: "landscape", in: Core.loadExample()) else {
      Issue.record("a view is made inside Customer"); return
    }
    #expect(opened.views.first { $0.id == id }?.scope == "Customer")
  }

  @Test func aDrillFromAViewThatIsNotThereOpensNothing() throws {
    #expect(try Core.drillDown(into: "WebShop", from: "gone", in: Core.loadExample()) == .none)
  }

  @Test func theBreadcrumbLeadsFromTheOverviewDown() throws {
    let crumbs = try Core.breadcrumb(of: "inside-ShopAPI", in: Core.loadExample())
    #expect(crumbs.map(\.viewId) == ["landscape", "inside-WebShop", "inside-ShopAPI"])
    #expect(crumbs.map(\.label) == ["Overview", "Web Shop", "Shop API"])
  }

  static let file = Data(#"{"format":"drillgram-workspace","version":1,"name":" Shop ","entries":[{"id":"e1","type":"change","at":"2026-12-21T10:00:00.000Z","event":{"type":"exampleLoaded","edition":2}}]}"#.utf8)

  @Test func aWorkspacesFileOpensWithItsNameAndItsLogPlayed() throws {
    let file = try Core.readWorkspaceFile(Self.file)
    #expect(file.name == "Shop")
    #expect(try Core.open(file) == Core.loadExample())
  }

  @Test func aFileThatIsNoWorkspaceIsRefusedInTheReferencesWords() {
    #expect(throws: CoreError.refused("This file is not a workspace of Drillgram: it cannot be read.")) { try Core.readWorkspaceFile(Data("not a workspace".utf8)) }
    #expect(throws: CoreError.refused("This file is not a workspace of Drillgram.")) { try Core.readWorkspaceFile(Data("[]".utf8)) }
  }

  @Test func aFileOfANewerVersionIsRefusedInTheReferencesWords() {
    #expect(throws: CoreError.refused("This workspace was saved by a newer version of Drillgram. Reload the app to get the newest one, then try again.")) {
      try Core.readWorkspaceFile(Data(#"{"format":"drillgram-workspace","version":2,"entries":[]}"#.utf8))
    }
  }

  @Test func aFileWithANumberBeyondADoubleIsNotPortedYet() {
    #expect {
      try Core.readWorkspaceFile(Data(#"{"format":"drillgram-workspace","version":1,"entries":[],"n":1e400}"#.utf8))
    } throws: { error in
      if case .unported = error as? CoreError { true } else { false }
    }
  }

  @Test func aMemberIsTakenAsWrittenOnlyAtTheTopLevel() {
    let text = Data(#"{"a":{"workspace":1},"s":"\"workspace\":2","workspace":{"z":1, "a":[2]} }"#.utf8)
    #expect(RawJSON.member("workspace", of: text).map { String(decoding: $0, as: UTF8.self) } == #"{"z":1, "a":[2]}"#)
    #expect(RawJSON.member("none", of: text) == nil)
  }
}
