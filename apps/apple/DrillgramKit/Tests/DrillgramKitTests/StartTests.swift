import Foundation
import Testing
@testable import DrillgramKit

/// "Start something new" on Home (J160, J164, J175 step 1), the core's (`example_rule`'s `start`,
/// `home_ask`'s `untitled`): what it shows, folded once a workspace was opened, a blank workspace's
/// name, and a workspace made from an example, which starts there.
@Suite struct StartTests {
  func listed(opened: Bool) throws -> FolderServer.Listed {
    try FolderServer.Listed(["id": "a", "name": "Harbour map", "role": "owner", "createdAt": "2026-12-28T10:00:00.000Z", "openedAt": opened ? "2026-12-28T10:00:00.000Z" : NSNull()])
  }

  @Test func onAFirstVisitTheTilesComeFirstAndAllExamplesAreShown() throws {
    let start = try Examples.start(workspaces: [listed(opened: false)])
    #expect(start.title == "Start something new" && start.order == ["start", "recent"])
    #expect(start.blank == Examples.Tile(label: "Blank workspace", hint: "Empty, to draw from scratch"))
    #expect(start.examples.count == 7 && start.more == nil)
    #expect(start.examples.first == Examples.Shown(id: "bookshop", tag: "Example · C4"))
  }

  @Test func onceOneWasOpenedRecentComesFirstAndTheTilesFold() throws {
    let folded = try Examples.start(workspaces: [listed(opened: true)])
    #expect(folded.order == ["recent", "start"])
    #expect(folded.examples.map(\.id) == ["bookshop", "aws-three-tier", "aws-serverless"])
    #expect(folded.more == Examples.Tile(label: "All examples", hint: "7 examples"))
    let unfolded = try Examples.start(workspaces: [listed(opened: true)], unfolded: true)
    #expect(unfolded.examples.count == 7 && unfolded.more == nil)
  }

  @Test func aBlankWorkspaceIsUntitled() throws {
    #expect(try HomeLists.untitled(taken: []) == "Untitled")
    #expect(try HomeLists.untitled(taken: ["Untitled", "Untitled 2"]) == "Untitled 3")
  }

  @Test func aWorkspaceMadeFromAnExampleStartsThere() async throws {
    let edition = try Examples.catalogue().flatMap(\.examples).first { $0.id == "aws-three-tier" }?.edition
    let session = try await Session.open(Session.fromExample("aws-three-tier", named: "Three-tier web app", edition: edition))
    let shown = try await session.lock(false)
    #expect(shown.workspace.model.objects.contains { $0.name == "Application Load Balancer" })
    #expect(!shown.place.canUndo, "Undo is off: it starts there")
  }

  /// The catalogue is built once and kept for as long as the app runs: Home does not wait for it
  /// again. Its first build is timed, for the note.
  @Test func theCatalogueIsKeptOnceBuilt() async throws {
    let clock = ContinuousClock()
    let first = clock.now
    let built = try await Examples.kept()
    let took = clock.now - first
    let again = clock.now
    let kept = try await Examples.kept()
    #expect(kept == built)
    #expect(clock.now - again < took, "kept, not built again")
    print("the catalogue took \(took) to build")
  }
}
