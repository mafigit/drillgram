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

  /// Where a file is, by its path: the URL given back is the resolved one, compared by its path only.
  func path(_ state: RecentFiles.State?) -> String? {
    guard case .here(let url)? = state else { return nil }
    return path(of: url)
  }
  func path(of url: URL) -> String { url.resolvingSymlinksInPath().standardizedFileURL.path }

  @Test func aFileOpenedTwiceIsListedOnceOpenedLast() async throws {
    let recent = recent(), file = try file()
    try await recent.opened(file, named: "Bookshop")
    let first = try #require(try await recent.listed().first)
    try await recent.opened(file, named: "Bookshop")
    let listed = try await recent.listed()
    #expect(listed.count == 1 && listed[0].id == first.id)
    #expect((listed[0].openedAt ?? "") >= (first.openedAt ?? ""))
    #expect(path(listed[0].state) == path(of: file))
  }

  @Test func aFileMovedIsFollowed() async throws {
    let recent = recent(), file = try file()
    try await recent.opened(file, named: "Bookshop")
    let moved = file.deletingLastPathComponent().appendingPathComponent("moved.drillgram.json")
    try FileManager.default.moveItem(at: file, to: moved)
    let listed = try await recent.listed()
    #expect(path(listed.first?.state) == path(of: moved), "by its bookmark")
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

  /// A file outside the app is asked nothing before access to it starts, and the URL given back is
  /// the one the bookmark resolved to, which carries the permission (never seen on a device here:
  /// the system's part behind this seam is the device's).
  @Test func nothingIsAskedOfAFileBeforeAccessStartsAndTheResolvedURLIsGivenBack() async throws {
    let resolved = URL(fileURLWithPath: "/private/var/mobile/Library/Mobile Documents/x/../shop.drillgram.json")
    let access = Watched(resolves: .success(resolved))
    let recent = RecentFiles(list: FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent("r.json"), access: access)
    try await recent.opened(resolved, named: "Bookshop")
    access.calls.removeAll()
    let listed = try await recent.listed()
    #expect(listed.first?.state == .here(resolved), "the resolved URL itself, not one made from it")
    let asked = access.calls
    #expect(asked.first == "resolve" && asked.dropFirst().first == "start", "access starts first: \(asked)")
    #expect(asked.last == "stop" && asked.contains("exists") && asked.contains("readable"), "\(asked)")
  }

  /// Gone only where the file is not there; a bookmark that does not resolve for another reason (a
  /// provider offline, the permission lost) is a file that does not open from here.
  @Test func goneOnlyForNoSuchFileElseClosed() async throws {
    let list = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent("r.json")
    let file = URL(fileURLWithPath: "/elsewhere/shop.drillgram.json")
    let offline = Watched(resolves: .failure(NSError(domain: NSCocoaErrorDomain, code: NSFileReadUnknownError)))
    try await RecentFiles(list: list, access: offline).opened(file, named: "Bookshop")
    #expect(try await RecentFiles(list: list, access: offline).listed().first?.state == .closed)
    let missing = Watched(resolves: .failure(NSError(domain: NSCocoaErrorDomain, code: NSFileReadNoSuchFileError)))
    #expect(try await RecentFiles(list: list, access: missing).listed().first?.state == .gone)
  }

  /// A workspace in a file renamed in the app has its new name on Recent.
  @Test func aRenameIsOnRecentAtOnce() async throws {
    let recent = recent(), file = try file()
    try await recent.opened(file, named: "Bookshop")
    try await recent.renamed(file, to: "Harbour map")
    #expect(try await recent.listed().first?.name == "Harbour map")
  }
}

/// The system's part of a file's access, watched: each call in its order, and a resolve that gives
/// what it is told to.
final class Watched: FileAccess, @unchecked Sendable {
  private let lock = NSLock()
  private var said: [String] = []
  let resolves: Result<URL, Error>
  init(resolves: Result<URL, Error>) { self.resolves = resolves }
  var calls: [String] {
    get { lock.withLock { said } }
    set { lock.withLock { said = newValue } }
  }
  private func note(_ call: String) { lock.withLock { said.append(call) } }
  func bookmark(_ url: URL) throws -> Data { note("bookmark"); return Data(url.path.utf8) }
  func resolve(_ bookmark: Data) throws -> URL { note("resolve"); return try resolves.get() }
  func start(_ url: URL) -> Bool { note("start"); return true }
  func stop(_ url: URL) { note("stop") }
  func exists(_ url: URL) -> Bool { note("exists"); return true }
  func readable(_ url: URL) -> Bool { note("readable"); return true }
}
