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

  /// Cleared (J43): once its writes are done its file in the folder has no entry and its name, by
  /// the folder's own Clear; what comes after is written after nothing.
  @Test func clearedInTheFolderItsFileKeepsItsNameAndNothingElse() async throws {
    let server = server()
    let kept = Kept(newIn: server, named: "Harbour map", entries: [entry("a")])
    await kept.take([entry("b")])
    try await kept.clear()
    let id = try #require(await kept.id)
    #expect(try ids(server, id) == [], "no entry")
    #expect(try await server.workspaces().map(\.name) == ["Harbour map"], "its name, the same workspace")
    #expect(await kept.everything.isEmpty)
    await kept.take([entry("c")])
    await kept.settled()
    #expect(try ids(server, id) == ["c"], "written after nothing")
    #expect(await kept.failure == nil)
  }

  /// A person's file is written anew with its name and no entry, as the core writes a file.
  @Test func clearedInAFileOfItsOwnTheFileKeepsItsNameAndNothingElse() async throws {
    let place = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    let first = try Keeper.file(named: "Bookshop", entries: [entry("a")])
    try first.write(to: place)
    let kept = Kept(keeper: Keeper(url: place, read: first), named: "Bookshop", entries: [entry("a")])
    await kept.take([entry("b")])
    try await kept.clear()
    let read = try Core.readWorkspaceFile(Data(contentsOf: place))
    #expect(read.name == "Bookshop" && Keeper.entries(of: read).isEmpty)
    await kept.take([entry("c")])
    await kept.settled()
    #expect(Keeper.entries(of: try Core.readWorkspaceFile(Data(contentsOf: place))).count == 1, "written after nothing")
    #expect(await kept.failure == nil)
  }

  /// A clear that fails (the file read only for now) takes nothing away: the next change is written
  /// after everything of before, and a copy still holds it all.
  @Test func aClearThatFailsKeepsEveryEntryForTheNextChangeAndACopy() async throws {
    let place = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    let first = try Keeper.file(named: "Bookshop", entries: [entry("a")])
    try first.write(to: place)
    let kept = Kept(keeper: Keeper(url: place, read: first), named: "Bookshop", entries: [entry("a")])
    await kept.take([entry("b")])
    await kept.settled()
    try FileManager.default.setAttributes([.posixPermissions: 0o444], ofItemAtPath: place.path)
    await #expect(throws: (any Error).self) { try await kept.clear() }
    try FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: place.path)
    await kept.take([entry("c")])
    await kept.settled()
    #expect(await kept.failure == nil)
    let ids = { (entries: [Data]) in entries.compactMap { (try? JSONSerialization.jsonObject(with: $0) as? [String: Any])?["id"] as? String } }
    #expect(ids(Keeper.entries(of: try Core.readWorkspaceFile(Data(contentsOf: place)))) == ["a", "b", "c"], "the file")
    #expect(ids(await kept.everything) == ["a", "b", "c"], "the copy")
  }

  /// One in no file yet: nothing is made for it.
  @Test func clearedBeforeItsFileIsMadeNothingIsMade() async throws {
    let server = server()
    let kept = Kept(newIn: server, named: "Harbour map", entries: [])
    try await kept.clear()
    let listed = try await server.workspaces()
    #expect(await kept.id == nil)
    #expect(listed.isEmpty)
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
    let kept = Kept(newIn: broken, named: "Harbour map", entries: [entry("a")]) { kept, _ in await told.add(await kept.name) }
    let other = Kept(newIn: server(), named: "Tram network", entries: []) { kept, _ in await told.add(await kept.name) }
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

extension KeptTests {
  @Test func aRenameWhileItsFileIsMadeMakesOneFileOfTheNewName() async throws {
    let server = server()
    let kept = Kept(newIn: server, named: "Untitled", entries: [])
    await kept.take([entry("a")])
    try await kept.rename(to: "Harbour map")
    await kept.settled()
    #expect(try await server.workspaces().map(\.name) == ["Harbour map"], "one file, its new name")
  }

  @Test func aRenameBeforeAnyFileKeepsTheNameForMakingIt() async throws {
    let server = server()
    let kept = Kept(newIn: server, named: "Example", entries: [entry("a")])
    try await kept.rename(to: "Harbour map")
    #expect(try await server.workspaces().isEmpty, "kept nowhere yet")
    await kept.take([entry("b")])
    await kept.settled()
    #expect(try await server.workspaces().map(\.name) == ["Harbour map"])
  }

  /// Opened again at once, while the writes of the one left still go on: both changes kept.
  @Test func comingStraightBackLosesNothing() async throws {
    let server = server()
    let id = try await server.create(named: "Harbour map").id
    let place = server.file(of: id)
    let left = Kept(keeper: Keeper(url: place, read: try Data(contentsOf: place)), named: "Harbour map", entries: [], id: id, folder: server)
    await left.take([entry("b")])
    // Opened again: first what is still being written of it.
    await server.settled(for: id)
    let again = Kept(keeper: Keeper(url: place, read: try Data(contentsOf: place)), named: "Harbour map", entries: [entry("b")], id: id, folder: server)
    await again.take([entry("c")])
    await again.settled()
    #expect(await again.failure == nil, "not taken for changed elsewhere")
    #expect(try ids(server, id) == ["b", "c"])
  }

  /// Home's list right after leaving one whose file is being made has it.
  @Test func homeListsTheOneLeftWhileItsFileIsMade() async throws {
    let server = server()
    let kept = Kept(newIn: server, named: "Harbour map", entries: [])
    await kept.take([entry("a")])
    await server.settled(for: nil)
    #expect(try await server.workspaces().map(\.name) == ["Harbour map"])
  }

  /// After a failure, a file saved of it says nothing of a copy in the folder where there is none.
  @Test func leftAfterAFailureWithNoCopyInTheFolder() async throws {
    let blocked = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try Data().write(to: blocked)
    let kept = Kept(newIn: FolderServer(folder: blocked.appendingPathComponent("W"), notes: blocked.appendingPathComponent("N")), named: "Harbour map", entries: [])
    await kept.take([entry("a")])
    await kept.settled()
    #expect(await kept.failure != nil)
    let saved = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Keeper.file(named: "Harbour map", entries: [entry("a")]).write(to: saved)
    try await kept.leave(for: saved)
  }
}

extension KeptTests {
  /// A file of the person's opened again while its last write goes on: by its URL, both changes kept.
  @Test func aFileOpenedAgainWaitsForItsWritesByItsURL() async throws {
    let place = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Keeper.file(named: "Bookshop", entries: []).write(to: place)
    let left = Kept(keeper: Keeper(url: place, read: try Data(contentsOf: place)), named: "Bookshop", entries: [])
    await left.take([entry("b")])
    await Kept.settled(at: place)
    let again = Kept(keeper: Keeper(url: place, read: try Data(contentsOf: place)), named: "Bookshop", entries: [entry("b")])
    await again.take([entry("c")])
    await again.settled()
    #expect(await again.failure == nil)
    let file = try Core.readWorkspaceFile(Data(contentsOf: place))
    #expect(Keeper.entries(of: file).count == 2)
  }
}

actor Told {
  var names: [String] = []
  func add(_ name: String) { names.append(name) }
}
