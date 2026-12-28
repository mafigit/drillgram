import Foundation
import Testing
@testable import DrillgramKit

/// The app's folder of workspaces (J132 on the iPad): the core's folder server (`keep_ask`, src/keeping/
/// folder.rs) answers as a server would, the app doing its steps in a folder and its notes beside it.
/// The answers written out are the core's, as packages/core's keeping.spec.ts holds them to the web's.
@Suite struct FolderServerTests {
  /// A folder and a place for the notes, each new.
  func server() throws -> (FolderServer, folder: URL, notes: URL) {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let folder = root.appendingPathComponent("Workspaces"), notes = root.appendingPathComponent("Workspace notes")
    return (FolderServer(folder: folder, notes: notes), folder, notes)
  }

  @Test func aWorkspaceMadeIsAFileOfItsOwnAndListed() async throws {
    let (server, folder, notes) = try server()
    #expect(try await server.workspaces().isEmpty, "an empty folder lists none")
    let made = try await server.create(named: "Harbour map")
    #expect(made.name == "Harbour map" && made.openedAt == nil)
    let file = folder.appendingPathComponent("\(made.id).drillgram.json")
    #expect(FileManager.default.fileExists(atPath: file.path), "a file of its own: \(made.id)")
    #expect(try Core.readWorkspaceFile(Data(contentsOf: file)).name == "Harbour map", "a workspace's file as the web writes it")
    #expect(try await server.workspaces().map(\.name) == ["Harbour map"])
    #expect(!(try FileManager.default.contentsOfDirectory(atPath: notes.path)).isEmpty, "its notes beside the folder")
    #expect(try FileManager.default.contentsOfDirectory(atPath: folder.path) == ["\(made.id).drillgram.json"], "nothing else in the folder")
  }

  @Test func openedIsMarkedAndListed() async throws {
    let (server, _, _) = try server()
    let made = try await server.create(named: "Tram network")
    let opened = try await server.opened(made.id)
    #expect(try await server.workspaces().first?.openedAt == opened)
  }

  @Test func whatAnotherProgramPutsInTheFolderIsListed() async throws {
    let (server, folder, _) = try server()
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try Keeper.file(named: "Bookshop", entries: []).write(to: folder.appendingPathComponent("bookshop.drillgram.json"))
    try Data("not a workspace".utf8).write(to: folder.appendingPathComponent("notes.txt"))
    #expect(try await server.workspaces().map(\.name) == ["Bookshop"], "files that are no workspace left out")
  }

  @Test func theOneSlotOfBeforeComesInWholeOnceAndIsGone() async throws {
    let (server, _, _) = try server()
    let slot = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    let entry = Data(#"{"id":"e1","type":"change","at":"2026-12-28T10:00:00.000Z","event":{"type":"exampleLoaded","edition":2,"start":true}}"#.utf8)
    try Keeper.file(named: "Bookshop", entries: [entry]).write(to: slot)
    let moved = try #require(try await server.takeIn(slot))
    #expect(!FileManager.default.fileExists(atPath: slot.path), "the slot is gone once moved")
    let listed = try await server.workspaces()
    #expect(listed.map(\.id) == [moved] && listed.first?.name == "Bookshop")
    #expect(try await server.takeIn(slot) == nil, "once more: nothing to take")
    #expect(try await server.workspaces().count == 1)
  }

  @Test func theOpenedFirstThenTheNewestNeverOpened() async throws {
    let (server, _, _) = try server()
    let harbour = try await server.create(named: "Harbour map")
    let tram = try await server.create(named: "Tram network")
    _ = try await server.opened(harbour.id)
    _ = try await server.opened(tram.id)
    let recent = try HomeLists.recent(try await server.workspaces())
    #expect(recent.map(\.name) == ["Tram network", "Harbour map"], "the one opened last first")
    #expect(try HomeLists.openedSaid(recent[0].openedAt, now: Date()) == "Opened just now")
    #expect(try HomeLists.openedSaid(nil, now: Date()) == "Not opened yet")
  }

  /// Only a folder that is not there is an empty one; one that cannot be read is said, not taken
  /// for a Home with nothing in it.
  @Test func aFolderThatCannotBeReadIsSaidNotEmpty() async throws {
    let (server, folder, _) = try server()
    _ = try await server.create(named: "Harbour map")
    try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: folder.path)
    defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: folder.path) }
    await #expect(throws: (any Error).self) { try await server.workspaces() }
  }

  /// A note that is there and cannot be read is said, and nothing is written over it; one that reads
  /// and is no JSON starts anew.
  @Test func aNoteThatCannotBeReadIsNotWrittenOver() async throws {
    let (server, _, notes) = try server()
    let made = try await server.create(named: "Harbour map")
    let marks = notes.appendingPathComponent("marks.json")
    let before = try Data(contentsOf: marks)
    try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: marks.path)
    await #expect(throws: (any Error).self) { try await server.opened(made.id) }
    try FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: marks.path)
    #expect(try Data(contentsOf: marks) == before, "not written over")
    try Data("not JSON".utf8).write(to: marks)
    _ = try await server.opened(made.id)
    #expect(try await server.workspaces().first?.openedAt != nil, "started anew")
  }
}
