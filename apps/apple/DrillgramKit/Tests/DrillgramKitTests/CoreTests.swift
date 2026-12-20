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
}
