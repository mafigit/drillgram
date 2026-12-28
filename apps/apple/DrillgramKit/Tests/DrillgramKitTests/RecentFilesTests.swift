import Foundation
import Testing
@testable import DrillgramKit

/// Files of workspaces opened from Files, on Home's Recent (3b): each by a bookmark that follows it,
/// kept in a list of the app's own beside its folder of workspaces; one that is gone or no longer
/// opens says so in the core's words (`home_ask`'s `fileSaid`), and the file is never touched.
@Suite struct RecentFilesTests {
  func recent() -> RecentFiles {
    RecentFiles(list: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent("Recent files.json"))
  }

  func file(_ name: String = "shop.drillgram.json") throws -> URL {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent(name)
    try Keeper.file(named: "Bookshop", entries: []).write(to: file)
    return file
  }

  @Test func aFileOpenedTwiceIsListedOnceOpenedLast() async throws {
    let recent = recent(), file = try file()
    try await recent.opened(file, named: "Bookshop")
    let first = try #require(try await recent.listed().first)
    try await recent.opened(file, named: "Bookshop")
    let listed = try await recent.listed()
    #expect(listed.count == 1 && listed[0].id == first.id)
    #expect((listed[0].openedAt ?? "") >= (first.openedAt ?? ""))
    #expect(listed[0].state == .here(file.standardizedFileURL))
  }

  @Test func aFileMovedIsFollowed() async throws {
    let recent = recent(), file = try file()
    try await recent.opened(file, named: "Bookshop")
    let moved = file.deletingLastPathComponent().appendingPathComponent("moved.drillgram.json")
    try FileManager.default.moveItem(at: file, to: moved)
    let listed = try await recent.listed()
    #expect(listed.first?.state == .here(moved.standardizedFileURL), "by its bookmark")
  }

  @Test func aFileGoneSaysSoAndIsTakenOffWithoutTouchingAnything() async throws {
    let recent = recent(), file = try file()
    try await recent.opened(file, named: "Bookshop")
    try FileManager.default.removeItem(at: file)
    let gone = try #require(try await recent.listed().first)
    #expect(gone.state == .gone)
    #expect(try HomeLists.fileSaid(.gone) == "Not found: deleted, or moved where Drillgram cannot follow it.")
    #expect(try HomeLists.fileSaid(.closed) == "Drillgram may no longer open it: open it again with \u{201C}Open a file\u{201D}.")
    try await recent.remove(gone.id)
    #expect(try await recent.listed().isEmpty)
  }

  /// Listed with the folder's workspaces, the one opened last first, by the core.
  @Test func filesAndTheFolderInOneRecent() async throws {
    let recent = recent(), file = try file()
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let server = FolderServer(folder: root.appendingPathComponent("W"), notes: root.appendingPathComponent("N"))
    let harbour = try await server.create(named: "Harbour map")
    try await server.opened(harbour.id)
    try await recent.opened(file, named: "Bookshop")
    let both = try HomeLists.recent(try await server.workspaces() + recent.listed().map(\.listed))
    #expect(both.map(\.name) == ["Bookshop", "Harbour map"])
  }
}
