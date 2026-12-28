import Foundation

/// The workspaces' files opened from Files, for Home's Recent (3b): each by a bookmark, which
/// follows the file where it is moved, with its workspace's name and when it was opened, in a list
/// of the app's own beside its folder of workspaces (written whole, beside and then in its place).
/// A file is never touched here: taken off Recent, only its bookmark goes.
///
/// A file outside the app (iCloud Drive, On My iPad) is asked nothing before access to it starts,
/// and is opened by the URL its bookmark resolved to, which carries the permission (`FileAccess`).
/// That part was never seen on a device: the tests hold the order of the calls behind the seam.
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

  fileprivate struct Kept: Codable, Sendable {
    var id: String
    var name: String
    var bookmark: Data
    var createdAt: String
    var openedAt: String
  }

  public nonisolated let list: URL
  private let access: FileAccess

  public init(list: URL, access: FileAccess = SystemFileAccess()) {
    self.list = list
    self.access = access
  }

  public static let inThisApp = RecentFiles(list: URL.applicationSupportDirectory.appendingPathComponent("Recent files.json"))

  /// The file opened now: on Recent, the one already there for it updated.
  public func opened(_ url: URL, named name: String) throws {
    let scoped = access.start(url)
    defer { if scoped { access.stop(url) } }
    let bookmark = try access.bookmark(url)
    let now = ISO8601DateFormatter.withFractionalSeconds.string(from: Date())
    var all = try read()
    if let at = place(of: url, in: all) {
      all[at].bookmark = bookmark
      all[at].name = name
      all[at].openedAt = now
    } else {
      all.append(Kept(id: UUID().uuidString.lowercased(), name: name, bookmark: bookmark, createdAt: now, openedAt: now))
    }
    try write(all)
  }

  /// Every file on Recent, where its bookmark finds it now: resolved without asking anybody and
  /// without mounting, so that a slow provider holds nothing up; then, with access started, whether
  /// it is there and readable. Gone only where it is not there; a bookmark that does not resolve for
  /// another reason (a provider offline, the permission lost) does not open from here.
  public func listed() throws -> [Entry] {
    try read().map { kept in
      Entry(id: kept.id, name: kept.name, createdAt: kept.createdAt, openedAt: kept.openedAt, state: state(of: kept.bookmark))
    }
  }

  /// The workspace in the file renamed in the app: its new name on Recent at once.
  public func renamed(_ url: URL, to name: String) throws {
    var all = try read()
    guard let at = place(of: url, in: all) else { return }
    all[at].name = name
    try write(all)
  }

  private func state(of bookmark: Data) -> State {
    let url: URL
    do { url = try access.resolve(bookmark) } catch { return FolderServer.notThere(error) ? .gone : .closed }
    let scoped = access.start(url)
    defer { if scoped { access.stop(url) } }
    guard access.exists(url) else { return .gone }
    return access.readable(url) ? .here(url) : .closed
  }

  /// The place on Recent of the file at `url`, by its path.
  private func place(of url: URL, in all: [Kept]) -> Int? {
    let path = url.standardizedFileURL.path
    return all.firstIndex { (try? access.resolve($0.bookmark))?.standardizedFileURL.path == path }
  }

  /// What was taken off Recent, to bring back as it was (Undo).
  public struct Removed: Sendable {
    fileprivate let kept: Kept
  }

  /// Taken off Recent: its bookmark goes, the file stays as it is.
  @discardableResult public func remove(_ id: String) throws -> Removed? {
    let all = try read()
    guard let gone = all.first(where: { $0.id == id }) else { return nil }
    try write(all.filter { $0.id != id })
    return Removed(kept: gone)
  }

  /// Back on Recent, as it was.
  public func restore(_ removed: Removed) throws {
    let all = try read()
    guard !all.contains(where: { $0.id == removed.kept.id }) else { return }
    try write(all + [removed.kept])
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

/// The system's part of a file's access behind one seam: the bookmark, its resolving, access started
/// and stopped, whether the file is there and readable.
public protocol FileAccess: Sendable {
  func bookmark(_ url: URL) throws -> Data
  func resolve(_ bookmark: Data) throws -> URL
  func start(_ url: URL) -> Bool
  func stop(_ url: URL)
  func exists(_ url: URL) -> Bool
  func readable(_ url: URL) -> Bool
}

public struct SystemFileAccess: FileAccess {
  public init() {}
  public func bookmark(_ url: URL) throws -> Data { try url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) }
  public func resolve(_ bookmark: Data) throws -> URL {
    var stale = false
    return try URL(resolvingBookmarkData: bookmark, options: [.withoutUI, .withoutMounting], relativeTo: nil, bookmarkDataIsStale: &stale)
  }
  public func start(_ url: URL) -> Bool { url.startAccessingSecurityScopedResource() }
  public func stop(_ url: URL) { url.stopAccessingSecurityScopedResource() }
  public func exists(_ url: URL) -> Bool { FileManager.default.fileExists(atPath: url.path) }
  public func readable(_ url: URL) -> Bool { FileManager.default.isReadableFile(atPath: url.path) }
}

extension HomeLists {
  /// What the row of a file on Recent says that does not open, in the core's words (`fileSaid`).
  public static func fileSaid(_ state: RecentFiles.State) throws -> String {
    try fileWords(state).said
  }

  /// A blank workspace's name: "Untitled", or "Untitled 2" and on where one of that name is `taken`.
  public static func untitled(taken names: [String]) throws -> String {
    let said = try Core.said(Core.ask("home_ask", JSONSerialization.data(withJSONObject: ["op": "untitled", "names": names])))
    guard let name = said["name"] as? String else { throw CoreError(said) }
    return name
  }

  /// What a row of Home says of what it does, and what is said after (`rowWords`).
  public struct RowWords: Decodable, Sendable, Equatable {
    public struct Ask: Decodable, Sendable, Equatable { public let title, says, confirm, cancel: String }
    public struct Copied: Decodable, Sendable, Equatable { public let says, open: String }
    public struct Deleted: Decodable, Sendable, Equatable { public let says, undo: String }
    public let star, more, duplicate, delete: String
    public let ask: Ask
    public let copied: Copied
    public let deleted: Deleted
    public let copyFailed, deleteFailed: String
  }

  public static func rowWords(_ name: String) throws -> RowWords {
    let answer = Core.ask("home_ask", try JSONSerialization.data(withJSONObject: ["op": "rowWords", "name": name]))
    let said = try Core.said(answer)
    if said["error"] != nil { throw CoreError(said) }
    return try JSONDecoder().decode(RowWords.self, from: answer)
  }

  /// A copy's name, apart from those `taken`.
  public static func copyName(_ name: String, taken names: [String]) throws -> String {
    let said = try Core.said(Core.ask("home_ask", JSONSerialization.data(withJSONObject: ["op": "copyName", "name": name, "names": names])))
    guard let made = said["name"] as? String else { throw CoreError(said) }
    return made
  }

  /// What Favourites says with none in it.
  public static func favouritesNone() throws -> String {
    let said = try Core.said(Core.ask("home_ask", Data(#"{"op":"favouritesNone"}"#.utf8)))
    guard let words = said["said"] as? String else { throw CoreError(said) }
    return words
  }

  /// "Favourites": the starred ones, as the core orders them.
  public static func favourites(_ workspaces: [FolderServer.Listed]) throws -> [FolderServer.Listed] {
    let listed = try JSONSerialization.jsonObject(with: RawJSON.array(workspaces.map(\.json)))
    let said = try FolderServer.through(Core.ask("home_ask", JSONSerialization.data(withJSONObject: ["op": "favourites", "workspaces": listed]))) { step in
      guard step["do"] as? String == "rank" else { throw CoreError.refused("Favourites ask for what this app does not know.") }
      return ranks(step["texts"] as? [String] ?? [], like: step["like"] as? String)
    }
    guard let places = said["places"] as? [Int] else { throw CoreError(said) }
    return places.map { workspaces[$0] }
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
