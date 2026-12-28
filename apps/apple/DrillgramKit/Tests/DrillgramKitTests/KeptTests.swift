import Foundation
import Testing
@testable import DrillgramKit

/// What is to be written of one workspace (`Kept`): its place, the entries still to write, its file
/// made or not, held by the writing itself and not by the screen. Another workspace taking its place
/// leaves it to finish; a failure is told to it alone, with every entry for a copy.
@Suite struct KeptTests {
  func server() -> FolderServer {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    return FolderServer(folder: root.appendingPathComponent("Workspaces"), notes: root.appendingPathComponent("Workspace notes"))
  }

  func entry(_ id: String) -> Data {
    Data(#"{"id":"\#(id)","type":"change","at":"2026-12-28T10:00:00.000Z","event":{"type":"exampleLoaded","edition":2,"start":true}}"#.utf8)
  }

  /// The ids of the entries in a workspace's file of the folder.
  func ids(_ server: FolderServer, _ id: String) throws -> [String] {
    let file = try Core.readWorkspaceFile(Data(contentsOf: server.file(of: id)))
    return try Keeper.entries(of: file).map { try #require((try JSONSerialization.jsonObject(with: $0) as? [String: Any])?["id"] as? String) }
  }

  @Test func aSwitchWhileItsFileIsMadeLosesNothing() async throws {
    let server = server()
    let kept = Kept(newIn: server, named: "Harbour map", entries: [entry("a")])
    await kept.take([entry("b")])
    await kept.take([entry("c")])
    // The screen went on to another workspace: only its own writing holds it now.
    await kept.settled()
    let id = try #require(await kept.id)
    #expect(try await server.workspaces().map(\.name) == ["Harbour map"])
    #expect(try ids(server, id) == ["a", "b", "c"], "every change, in order")
    #expect(await kept.failure == nil)
  }

  @Test func twoWorkspacesWrittenAtOnceEachKeepTheirOwn() async throws {
    let server = server()
    let harbour = Kept(newIn: server, named: "Harbour map", entries: [])
    let tram = Kept(newIn: server, named: "Tram network", entries: [])
    for n in 0..<5 {
      await harbour.take([entry("h\(n)")])
      await tram.take([entry("t\(n)")])
    }
    await harbour.settled()
    await tram.settled()
    #expect(try ids(server, try #require(await harbour.id)) == (0..<5).map { "h\($0)" })
    #expect(try ids(server, try #require(await tram.id)) == (0..<5).map { "t\($0)" })
  }

  @Test func aFailureIsToldToItsOwnWorkspaceOnceAndKeepsEveryEntryForACopy() async throws {
    // A folder that cannot be made: its place is a file.
    let blocked = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try Data().write(to: blocked)
    let broken = FolderServer(folder: blocked.appendingPathComponent("Workspaces"), notes: blocked.appendingPathComponent("Workspace notes"))
    let told = Told()
    let kept = Kept(newIn: broken, named: "Harbour map", entries: [entry("a")]) { kept, _ in await told.add(kept.name) }
    let other = Kept(newIn: server(), named: "Tram network", entries: []) { kept, _ in await told.add(kept.name) }
    await kept.take([entry("b")])
    await other.take([entry("t")])
    await kept.take([entry("c")])
    await kept.settled()
    await other.settled()
    #expect(await told.names == ["Harbour map"], "told once, to its own")
    #expect(await kept.failure != nil)
    #expect(await kept.everything.count == 3, "every entry, for a copy")
    #expect(await other.failure == nil)
  }

  @Test func aNewWorkspaceIsKeptAtOnce() async throws {
    let server = server()
    let kept = Kept(newIn: server, named: "Untitled", entries: [])
    try await kept.makeNow()
    #expect(try await server.workspaces().map(\.name) == ["Untitled"])
    #expect(try ids(server, try #require(await kept.id)).isEmpty)
  }

  @Test func leftForAFileSavedOnlyWhenTheFileHoldsEveryEntry() async throws {
    let server = server()
    let kept = Kept(newIn: server, named: "Harbour map", entries: [entry("a")])
    await kept.take([entry("b")])
    let short = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Keeper.file(named: "Harbour map", entries: [entry("a")]).write(to: short)
    await #expect(throws: (any Error).self, "a saved file without every entry: the folder keeps its copy") { try await kept.leave(for: short) }
    #expect(try await server.workspaces().count == 1)
    let whole = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Keeper.file(named: "Harbour map", entries: [entry("a"), entry("b")]).write(to: whole)
    try await kept.leave(for: whole)
    #expect(try await server.workspaces().isEmpty, "its copy in the folder gone once its writes are done")
  }
}

actor Told {
  var names: [String] = []
  func add(_ name: String) { names.append(name) }
}
