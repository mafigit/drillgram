import Foundation
import Testing
@testable import DrillgramKit

/// "From other workspaces" (J99): the core's menu (`session_editor`'s `gather`) and words after
/// (`gatherSaid`), the tool `gather_workspaces` asked in rounds (it wants the workspaces, then what
/// those chosen say), and their landscapes read from their files (`landscape_of`).
@Suite struct GatherTests {
  func server() -> FolderServer {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    return FolderServer(folder: root.appendingPathComponent("W"), notes: root.appendingPathComponent("N"))
  }

  /// A workspace in the folder with these boxes on its Overview.
  func team(_ server: FolderServer, _ name: String, _ boxes: [(kind: String, name: String)]) async throws -> String {
    let id = try await server.create(named: name).id
    let entries = boxes.enumerated().map { at, box in
      Data(#"{"id":"\#(UUID().uuidString.lowercased())","type":"change","at":"2026-12-28T10:00:00.000Z","event":{"type":"objectAdded","view":"landscape","kind":"\#(box.kind)","name":"\#(box.name)","at":{"x":\#(at * 300),"y":0}}}"#.utf8)
    }
    let place = server.file(of: id)
    try await Keeper(url: place, read: try Data(contentsOf: place)).keep(entries)
    return id
  }

  func landscape() async throws -> Session {
    let session = try await Session.open(Session.new(named: "Bike Share landscape"))
    _ = try await session.lock(false)
    return session
  }

  @Test func theMenuListsTheOthersNotTheOpenOne() async throws {
    let session = try await landscape()
    let menu = try #require(try await session.gatherMenu(current: "me", workspaces: [(id: "me", name: "Bike Share landscape"), (id: "p", name: "Payments team")]))
    #expect(menu.entry.label == "From other workspaces")
    #expect(menu.workspaces.map(\.name) == ["Payments team"] && menu.none == nil)
    let alone = try #require(try await session.gatherMenu(current: "me", workspaces: [(id: "me", name: "Bike Share landscape")]))
    #expect(alone.none?.make == "New workspace", "none to gather from: says so")
  }

  @Test func gatheredFromTheFolderIsOneChangeUndoneAtOnce() async throws {
    let server = server()
    let payments = try await team(server, "Payments team", [("person", "Customer"), ("softwareSystem", "Ride Platform")])
    let session = try await landscape()
    let others = [Gathering.Other(id: payments, name: "Payments team", file: server.file(of: payments), folder: server)]
    let done = try await Gathering.gather(into: session, chosen: [payments], from: others)
    let names = try #require(done.shown).workspace.model.objects.map(\.name)
    #expect(names.contains("Customer") && names.contains("Ride Platform"))
    #expect(done.said == nil, "all read: nothing to say")
    #expect(try await session.undo().shown.workspace.model.objects.isEmpty, "one change")
  }

  @Test func oneGoneIsSaidByNameAndTheRestComesIn() async throws {
    let server = server()
    let core = try await team(server, "Core team", [("softwareSystem", "Fleet Registry")])
    let session = try await landscape()
    let gone = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    let others = [
      Gathering.Other(id: core, name: "Core team", file: server.file(of: core), folder: server),
      Gathering.Other(id: "file:gone", name: "Payments team", file: gone, folder: nil),
    ]
    let done = try await Gathering.gather(into: session, chosen: [core, "file:gone"], from: others)
    #expect(try #require(done.shown).workspace.model.objects.map(\.name).contains("Fleet Registry"))
    #expect(done.said?.cards == ["Payments team could not be read: it is gone, or no longer shared with you. What came from it stays as it was."])
  }

  /// As the web sorts them (`readLandscapes`): a log of a change the core does not take is one of
  /// a later version, said apart from those gone.
  @Test func aChangeOfALaterVersionIsSaidApart() async throws {
    let server = server()
    let core = try await team(server, "Core team", [("softwareSystem", "Fleet Registry")])
    let later = try await team(server, "Payments team", [])
    let change = Data(#"{"id":"\#(UUID().uuidString.lowercased())","type":"change","at":"2026-12-28T10:00:00.000Z","event":{"type":"exampleLoaded","edition":"2"}}"#.utf8)
    let place = server.file(of: later)
    try await Keeper(url: place, read: try Data(contentsOf: place)).keep([change])
    let session = try await landscape()
    let others = [
      Gathering.Other(id: core, name: "Core team", file: server.file(of: core), folder: server),
      Gathering.Other(id: later, name: "Payments team", file: place, folder: server),
    ]
    let done = try await Gathering.gather(into: session, chosen: [core, later], from: others)
    #expect(try #require(done.shown).workspace.model.objects.map(\.name) == ["Fleet Registry"])
    #expect(done.said?.cards == ["Payments team holds a change that this version of Drillgram cannot read. What came from it stays as it was."])
  }

  /// Offered: the folder's workspaces and the files on Recent that are found; one gone is not.
  @Test func theOthersAreTheFolderAndTheFilesFoundOnRecent() async throws {
    let server = server()
    let payments = try await team(server, "Payments team", [("person", "Customer")])
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let (core, gone) = (folder.appendingPathComponent("core.drillgram.json"), folder.appendingPathComponent("gone.drillgram.json"))
    let entry = Data(#"{"id":"c1","type":"change","at":"2026-12-28T10:00:00.000Z","event":{"type":"objectAdded","view":"landscape","kind":"softwareSystem","name":"Fleet Registry","at":{"x":0,"y":0}}}"#.utf8)
    try Keeper.file(named: "Core team", entries: [entry]).write(to: core)
    try Keeper.file(named: "Old team", entries: []).write(to: gone)
    let recent = RecentFiles(list: folder.appendingPathComponent("Recent files.json"))
    try await recent.opened(core, named: "Core team")
    try await recent.opened(gone, named: "Old team")
    try FileManager.default.removeItem(at: gone)
    let others = try await Gathering.others(folder: server, recent: recent)
    #expect(others.map(\.name) == ["Payments team", "Core team"])
    #expect(others.first?.id == payments && others.last?.id.hasPrefix("file:") == true)
    let session = try await landscape()
    let done = try await Gathering.gather(into: session, chosen: others.map(\.id), from: others)
    #expect(Set(try #require(done.shown).workspace.model.objects.map(\.name)) == ["Customer", "Fleet Registry"])
  }

  @Test func noneReadIsAProblemAndNothingChanges() async throws {
    let session = try await landscape()
    let gone = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    let done = try await Gathering.gather(into: session, chosen: ["file:gone"], from: [Gathering.Other(id: "file:gone", name: "Payments team", file: gone, folder: nil)])
    #expect(done.shown == nil)
    #expect(done.said?.problem == "No workspace could be read. Try again in a moment.")
    #expect(try await session.place().length == 0, "nothing changed")
  }
}
