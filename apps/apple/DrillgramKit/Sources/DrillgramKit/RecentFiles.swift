import Foundation

/// The workspaces' files opened from Files, for Home's Recent (3b): each by a bookmark, which
/// follows the file where it is moved, with its workspace's name and when it was opened, in a list
/// of the app's own beside its folder of workspaces (written whole, beside and then in its place).
/// A file is never touched here: taken off Recent, only its bookmark goes.
public actor RecentFiles {
  /// Where its bookmark finds a file: there, gone, or there and no longer readable by the app.
  public enum State: Equatable, Sendable {
    case here(URL)
    case gone
    case closed
  }

  public struct Entry: Sendable, Equatable {
    public let id: String
    public let name: String
    public let createdAt: String
    public let openedAt: String?
    public let state: State
    /// As Home's lists take a workspace (`home_ask`), its id told apart from the folder's.
    public var listed: FolderServer.Listed {
      // A row as the folder writes one: nothing in it can fail to be one.
      try! FolderServer.Listed(["id": "file:\(id)", "name": name, "role": "owner", "createdAt": createdAt, "openedAt": openedAt ?? NSNull(), "starred": false])
    }
  }

  private struct Kept: Codable {
    var id: String
    var name: String
    var bookmark: Data
    var createdAt: String
    var openedAt: String
  }

  public nonisolated let list: URL

  public init(list: URL) { self.list = list }

  public static let inThisApp = RecentFiles(list: URL.applicationSupportDirectory.appendingPathComponent("Recent files.json"))

  /// The file opened now: on Recent, the one already there for it updated.
  public func opened(_ url: URL, named name: String) throws {
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    let bookmark = try url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
    let now = ISO8601DateFormatter.withFractionalSeconds.string(from: Date())
    var all = try read()
    let path = url.standardizedFileURL.path
    if let at = all.firstIndex(where: { Self.resolved($0.bookmark)?.standardizedFileURL.path == path }) {
      all[at].bookmark = bookmark
      all[at].name = name
      all[at].openedAt = now
    } else {
      all.append(Kept(id: UUID().uuidString.lowercased(), name: name, bookmark: bookmark, createdAt: now, openedAt: now))
    }
    try write(all)
  }

  /// Every file on Recent, where its bookmark finds it now.
  public func listed() throws -> [Entry] {
    try read().map { kept in
      let state: State
      if let url = Self.resolved(kept.bookmark), FileManager.default.fileExists(atPath: url.path) {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        state = FileManager.default.isReadableFile(atPath: url.path) ? .here(url.standardizedFileURL) : .closed
      } else {
        state = .gone
      }
      return Entry(id: kept.id, name: kept.name, createdAt: kept.createdAt, openedAt: kept.openedAt, state: state)
    }
  }

  /// Taken off Recent: its bookmark goes, the file stays as it is.
  public func remove(_ id: String) throws {
    try write(read().filter { $0.id != id })
  }

  private static func resolved(_ bookmark: Data) -> URL? {
    var stale = false
    return try? URL(resolvingBookmarkData: bookmark, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
  }

  /// The list: none where it is not there; one that is there and does not read is thrown, so that
  /// nothing is written over it.
  private func read() throws -> [Kept] {
    let data: Data
    do { data = try Data(contentsOf: list) } catch where FolderServer.notThere(error) { return [] }
    return (try? JSONDecoder().decode([Kept].self, from: data)) ?? []
  }

  private func write(_ all: [Kept]) throws {
    try FileManager.default.createDirectory(at: list.deletingLastPathComponent(), withIntermediateDirectories: true)
    try JSONEncoder().encode(all).write(to: list, options: .atomic)
  }
}

extension HomeLists {
  /// What the row of a file on Recent says that does not open, in the core's words (`fileSaid`).
  public static func fileSaid(_ state: RecentFiles.State) throws -> String {
    try fileWords(state).said
  }

  /// What such a row offers: "Remove from Recent".
  public static func removeFromRecent() throws -> String {
    try fileWords(.gone).remove
  }

  private static func fileWords(_ state: RecentFiles.State) throws -> (said: String, remove: String) {
    let asked = state == .closed ? "closed" : "gone"
    let said = try Core.said(Core.ask("home_ask", Data(#"{"op":"fileSaid","state":"\#(asked)"}"#.utf8)))
    guard let words = said["said"] as? String, let remove = said["remove"] as? String else { throw CoreError(said) }
    return (words, remove)
  }
}
