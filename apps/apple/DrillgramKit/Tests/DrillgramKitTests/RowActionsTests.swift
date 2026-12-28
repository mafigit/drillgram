import Foundation
import Testing
@testable import DrillgramKit

/// What a row of Home does (J132 step 3, J165): a star, a copy beside it, a delete that can be taken
/// back until its note is gone; a file of Files is only taken off Recent, never deleted. The words
/// are the core's (`home_ask`'s `rowWords`, `copyName`, `favouritesNone`).
@Suite struct RowActionsTests {
  func server() -> FolderServer {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    return FolderServer(folder: root.appendingPathComponent("W"), notes: root.appendingPathComponent("N"))
  }

  let entry = Data(#"{"id":"e1","type":"change","at":"2026-12-28T10:00:00.000Z","event":{"type":"exampleLoaded","edition":2,"start":true}}"#.utf8)

  @Test func aStarredOneIsAFavourite() async throws {
    let server = server()
    let tram = try await server.create(named: "Tram network")
    _ = try await server.create(named: "Harbour map")
    try await server.star(tram.id, true)
    let listed = try await server.workspaces()
    #expect(try HomeLists.favourites(listed).map(\.name) == ["Tram network"])
    try await server.star(tram.id, false)
    #expect(try HomeLists.favourites(try await server.workspaces()).isEmpty)
    #expect(try HomeLists.favouritesNone() == "No favourites yet. Star a workspace to find it here.")
  }

  @Test func aCopyIsBesideItNamedApartWithItsOwnIds() async throws {
    let server = server()
    let shop = try await server.create(named: "Shop")
    let place = server.file(of: shop.id)
    try await Keeper(url: place, read: try Data(contentsOf: place)).keep([entry])
    let copy = try await server.duplicate(of: try Data(contentsOf: place))
    #expect(copy.name == "Shop (copy)")
    let again = try await server.duplicate(of: try Data(contentsOf: place))
    #expect(again.name == "Shop (copy 2)")
    let entries = Keeper.entries(of: try Core.readWorkspaceFile(Data(contentsOf: server.file(of: copy.id))))
    #expect(entries.count == 1)
    let id = (try JSONSerialization.jsonObject(with: entries[0]) as? [String: Any])?["id"] as? String
    #expect(id != nil && id != "e1", "an id of its own")
  }

  @Test func aFileTakenOffRecentComesBackWithUndo() async throws {
    let list = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent("r.json")
    let recent = RecentFiles(list: list)
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Keeper.file(named: "Bookshop", entries: []).write(to: file)
    try await recent.opened(file, named: "Bookshop")
    let id = try #require(try await recent.listed().first?.id)
    let removed = try #require(try await recent.remove(id))
    #expect(try await recent.listed().isEmpty)
    #expect(FileManager.default.fileExists(atPath: file.path), "the file is never touched")
    try await recent.restore(removed)
    #expect(try await recent.listed().map(\.id) == [id], "back, as it was")
  }

  @Test func aRowSaysWhatItDoesInTheCoresWords() throws {
    let words = try HomeLists.rowWords("Tram network")
    #expect(words.star == "Star Tram network" && words.duplicate == "Duplicate" && words.delete == "Delete")
    #expect(words.ask.title == "Delete the workspace?" && words.ask.confirm == "Delete workspace")
    #expect(words.deleted.says == "Deleted \"Tram network\"." && words.deleted.undo == "Undo")
    #expect(words.copied.says == "Copied as \"Tram network\"." && words.copied.open == "Open")
  }
}
