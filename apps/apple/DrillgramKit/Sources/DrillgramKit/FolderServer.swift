import Foundation

/// The app's folder of workspaces (J132 on the iPad), kept by the core's folder server (`keep_ask`,
/// src/keeping/folder.rs, the web's `folderServer`, J71): each workspace a file `<id>.drillgram.json`
/// written as the web writes it, so that another program keeping the folder in step (git) keeps the
/// same files. The core answers requests as a server would and asks for one step at a time; this
/// actor does the steps: the folder's files, and beside the folder its notes (how far each file was
/// counted, Home's marks), which are who looked at a workspace, not the workspace. A work runs whole
/// on the actor's own thread, as the core keeps its works by thread, and one at a time: the
/// folder's lock.
public actor FolderServer {
  /// A workspace as the folder lists it (`GET /workspaces`), and as it is given back to `home_ask`.
  public struct Listed: Sendable, Equatable, Identifiable {
    public let id: String
    public let name: String
    public let createdAt: String
    public let openedAt: String?
    public let starred: Bool
    /// As the core wrote it, for the lists of Home.
    let json: Data

    init(_ object: [String: Any]) throws {
      guard let id = object["id"] as? String, let name = object["name"] as? String else { throw CoreError.refused("A workspace listed without its id or name.") }
      self.id = id
      self.name = name
      createdAt = object["createdAt"] as? String ?? ""
      openedAt = object["openedAt"] as? String
      starred = object["starred"] as? Bool ?? false
      json = try JSONSerialization.data(withJSONObject: object)
    }
  }

  /// An answer that is no success, in the core's words where it gives them.
  public struct Refused: Error, Equatable {
    public let status: Int
    public let words: String
  }

  /// A file of the folder that is not among its workspaces, and why (core.md, "Said, not guessed").
  public struct Unread: Sendable, Equatable {
    public let file: String
    public let why: String
  }

  public nonisolated let folder: URL
  public nonisolated let notes: URL
  /// The files the list left out when it was read last, as the web's folder.ts keeps them.
  public private(set) var unread: [Unread] = []
  private static let thread = CoreThread(name: "drillgram.workspaces")
  public nonisolated var unownedExecutor: UnownedSerialExecutor { Self.thread.asUnownedSerialExecutor() }

  public init(folder: URL, notes: URL) {
    self.folder = folder
    self.notes = notes
  }

  /// Where the app keeps its workspaces: in its own Application Support, not shown in Files.
  public static let inThisApp = FolderServer(
    folder: URL.applicationSupportDirectory.appendingPathComponent("Workspaces", isDirectory: true),
    notes: URL.applicationSupportDirectory.appendingPathComponent("Workspace notes", isDirectory: true))

  /// Once what is still being written of the workspace `id` is done; nil: of every workspace, those
  /// whose file is being made too.
  public func settled(for id: String?) async {
    for kept in Kept.writers.kept where await kept.isIn(self) {
      if id == nil { await kept.settled() } else if await kept.id == id { await kept.settled() }
    }
  }

  /// The file of a workspace of the folder.
  public nonisolated func file(of id: String) -> URL { folder.appendingPathComponent("\(id).drillgram.json") }

  // MARK: Requests

  /// The files not shown, in the web's words (useWorkspaces.ts, `nameUnread`); none: "".
  public nonisolated static func unreadSaid(_ unread: [Unread]) -> String {
    guard let first = unread.first else { return "" }
    if unread.count == 1 { return "\"\(first.file)\" in the folder is not shown. \(first.why)" }
    return "\(unread.count) files of the folder are not shown:\n" + unread.map { "• \($0.file): \($0.why)" }.joined(separator: "\n")
  }

  public func workspaces() throws -> [Listed] {
    guard let all = try ok(request("GET", "/workspaces")) as? [[String: Any]] else { throw CoreError.refused("The folder's list is no list.") }
    return try all.map(Listed.init)
  }

  /// The workspace's log emptied, its name kept (J43: the folder's `DELETE …/log`).
  public func clear(_ id: String) throws {
    _ = try ok(request("DELETE", "/workspaces/\(id)/log"))
  }

  public func create(named name: String) throws -> Listed {
    guard let made = try ok(request("POST", "/workspaces", body: ["name": name])) as? [String: Any] else { throw CoreError.refused("A workspace made without its row.") }
    return try Listed(made)
  }

  /// The person opened it now; when, as kept.
  @discardableResult public func opened(_ id: String) throws -> String {
    guard let said = try ok(request("POST", "/workspaces/\(id)/opened")) as? [String: Any], let at = said["openedAt"] as? String else { throw CoreError.refused("Opened, without when.") }
    return at
  }

  /// A favourite, or no longer one (J132).
  public func star(_ id: String, _ starred: Bool) throws {
    _ = try ok(request("PUT", "/workspaces/\(id)/starred", body: ["starred": starred]))
  }

  /// A copy beside it of the workspace whose file is `file` (J165): named apart as the core names a
  /// copy, its log with ids of its own; made whole or not at all.
  public func duplicate(of file: Data) throws -> Listed {
    let read = try Core.readWorkspaceFile(file)
    let name = try HomeLists.copyName(read.name, taken: workspaces().map(\.name))
    let entries: [Any] = try Keeper.entries(of: read).map { entry in
      guard var object = try JSONSerialization.jsonObject(with: entry) as? [String: Any] else { throw CoreError.refused("An entry of the log is no object.") }
      object["id"] = UUID().uuidString.lowercased()
      return object
    }
    let made = try create(named: name)
    if !entries.isEmpty {
      do { _ = try ok(request("POST", "/workspaces/\(made.id)/log", body: ["after": 0, "entries": entries])) } catch {
        try? remove(made.id)
        throw error
      }
    }
    return made
  }

  /// The workspace's file gone from the folder, and its notes.
  public func remove(_ id: String) throws {
    _ = try ok(request("DELETE", "/workspaces/\(id)"))
  }

  /// What the app kept in its one place before Home, moved into the folder as a file of its own: in
  /// one step on the same volume, so whole or not at all; the slot is gone only once it is there.
  /// Its id; none where there is no slot.
  public func takeIn(_ slot: URL) throws -> String? {
    guard FileManager.default.fileExists(atPath: slot.path) else { return nil }
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let id = UUID().uuidString.lowercased()
    try FileManager.default.moveItem(at: slot, to: file(of: id))
    return id
  }

  /// A request as to a server: its status and its data.
  public func request(_ method: String, _ path: String, body: Any? = nil) throws -> (status: Int, data: Any?) {
    var asked: [String: Any] = ["in": "folder", "method": method, "path": path, "id": UUID().uuidString.lowercased()]
    if let body { asked["body"] = body }
    let last = try through(Core.ask("keep_ask", JSONSerialization.data(withJSONObject: asked)), act)
    guard let status = last["status"] as? Int else { throw CoreError(last) }
    if method == "GET", path == "/workspaces" {
      unread = (last["unread"] as? [[String: Any]] ?? []).map { Unread(file: $0["file"] as? String ?? "", why: $0["why"] as? String ?? "") }
    }
    return (status, last["data"])
  }

  private func ok(_ answer: (status: Int, data: Any?)) throws -> Any? {
    guard (200..<300).contains(answer.status) else {
      throw Refused(status: answer.status, words: (answer.data as? [String: Any])?["error"] as? String ?? "The folder said \(answer.status).")
    }
    return answer.data
  }

  // MARK: The steps

  /// The steps of a work done one after the other until the last says what came of it; a step that
  /// fails lets the work go and is thrown on.
  static func through(_ first: Data, _ act: ([String: Any]) throws -> Any) throws -> [String: Any] {
    var step = try Core.said(first)
    while let work = step["work"] {
      let given: Any
      do { given = try act(step) } catch {
        _ = Core.ask("work_free", try JSONSerialization.data(withJSONObject: ["work": work]))
        throw error
      }
      let asked = try JSONSerialization.data(withJSONObject: ["work": work, "given": given], options: .fragmentsAllowed)
      step = try Core.said(Core.ask("work_give", asked))
    }
    switch step["do"] as? String {
    case "odd": throw CoreError.refused("The web app throws here: \(step["why"] ?? "").")
    case "unported": throw CoreError.unported("\(step["why"] ?? "")")
    case "fail": throw CoreError.refused("A file of the folder did not read.")
    default: if step["error"] != nil { throw CoreError(step) }
    }
    return step
  }

  private func through(_ first: Data, _ act: ([String: Any]) throws -> Any) throws -> [String: Any] {
    try Self.through(first, act)
  }

  private func act(_ step: [String: Any]) throws -> Any {
    let file = (step["file"] as? String).map { folder.appendingPathComponent($0) }
    switch step["do"] as? String {
    case "begin":
      return ["now": (Date().timeIntervalSince1970 * 1000).rounded()]
    case "files":
      // Only a folder that is not there is empty: one that does not read is said.
      do { return try FileManager.default.contentsOfDirectory(atPath: folder.path) } catch where Self.notThere(error) { return [String]() }
    case "readFile":
      guard let file else { return "missing" }
      do { return ["text": String(decoding: try Data(contentsOf: file), as: UTF8.self)] } catch where Self.notThere(error) { return "missing" }
    case "writeFile":
      guard let file, let text = step["text"] as? String else { throw CoreError.refused("A file to write without its text.") }
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try Self.write(Data(text.utf8), to: file)
      return NSNull()
    case "removeFile":
      if let file { try FileManager.default.removeItem(at: file) }
      return NSNull()
    case "counted":
      return try note("counted")[step["id"] as? String ?? ""] ?? NSNull()
    case "count":
      var counted = try note("counted")
      counted[step["id"] as? String ?? ""] = step["counted"] is NSNull ? nil : step["counted"]
      try keep(counted, as: "counted")
      return NSNull()
    case "marks":
      return FileManager.default.fileExists(atPath: notePlace("marks").path) ? try note("marks") : NSNull()
    case "keepMarks":
      try keep(step["marks"] as? [String: Any] ?? [:], as: "marks")
      return NSNull()
    case "rank":
      return HomeLists.ranks(step["texts"] as? [String] ?? [], like: step["like"] as? String)
    default:
      throw CoreError.refused("The core asks the folder for what this app does not know: \(step["do"] ?? "").")
    }
  }

  private func notePlace(_ name: String) -> URL { notes.appendingPathComponent("\(name).json") }

  /// A note: none where it is not there; one that is there and does not read is thrown, so that
  /// nothing is written over it; one that reads and is no JSON starts anew.
  private func note(_ name: String) throws -> [String: Any] {
    let read: Data
    do { read = try Data(contentsOf: notePlace(name)) } catch where Self.notThere(error) { return [:] }
    return (try? JSONSerialization.jsonObject(with: read)) as? [String: Any] ?? [:]
  }

  /// Whether what failed is that the file or folder is not there.
  static func notThere(_ error: Error) -> Bool {
    let error = error as NSError
    if error.domain == NSCocoaErrorDomain, [NSFileNoSuchFileError, NSFileReadNoSuchFileError].contains(error.code) { return true }
    if let posix = error.userInfo[NSUnderlyingErrorKey] as? NSError, posix.domain == NSPOSIXErrorDomain, posix.code == Int(ENOENT) { return true }
    return error.domain == NSPOSIXErrorDomain && error.code == Int(ENOENT)
  }

  private func keep(_ note: [String: Any], as name: String) throws {
    try FileManager.default.createDirectory(at: notes, withIntermediateDirectories: true)
    try Self.write(JSONSerialization.data(withJSONObject: note), to: notePlace(name))
  }

  /// Written beside it, then put in its place in one step: a crash leaves the old file or the new.
  static func write(_ data: Data, to place: URL) throws {
    try data.write(to: place, options: .atomic)
  }
}

/// The lists of Home (`home_ask`, src/keeping/home.rs, the web's lib/homeLists.ts): what comes first,
/// and when a workspace was opened in words. How the reader's language orders names and which zone
/// they are in are asked of the system.
public enum HomeLists {
  /// "Recent": the one opened last first, those never opened after, the newest first.
  public static func recent(_ workspaces: [FolderServer.Listed]) throws -> [FolderServer.Listed] {
    let listed = try JSONSerialization.jsonObject(with: RawJSON.array(workspaces.map(\.json)))
    let said = try asked(["op": "sorted", "by": "opened", "workspaces": listed])
    guard let places = said["places"] as? [Int] else { throw CoreError(said) }
    return places.map { workspaces[$0] }
  }

  /// When a workspace was opened last, in words, as of `now`.
  public static func openedSaid(_ openedAt: String?, now: Date) throws -> String {
    let said = try asked(["op": "openedSaid", "openedAt": openedAt ?? NSNull(), "now": (now.timeIntervalSince1970 * 1000).rounded()])
    guard let words = said["said"] as? String else { throw CoreError(said) }
    return words
  }

  private static func asked(_ request: [String: Any]) throws -> [String: Any] {
    try FolderServer.through(Core.ask("home_ask", JSONSerialization.data(withJSONObject: request))) { step in
      switch step["do"] as? String {
      case "rank": return ranks(step["texts"] as? [String] ?? [], like: step["like"] as? String)
      case "zone":
        let at = Date(timeIntervalSince1970: (step["at"] as? Double ?? 0) / 1000)
        return TimeZone.current.secondsFromGMT(for: at) / 60
      default: throw CoreError.refused("Home's lists ask for what this app does not know: \(step["do"] ?? "").")
      }
    }
  }

  /// Where each text comes in the reader's language, those alike at the same place: `names` without
  /// case and accents, numbers as numbers; else as plain text is ordered.
  static func ranks(_ texts: [String], like: String?) -> [Int] {
    let compare: (String, String) -> ComparisonResult = like == "names"
      ? { $0.compare($1, options: [.caseInsensitive, .diacriticInsensitive, .numeric], locale: .current) }
      : { $0.localizedCompare($1) }
    let sorted = Array(Set(texts)).sorted { compare($0, $1) == .orderedAscending }
    var places: [String: Int] = [:]
    var place = 0
    for (at, text) in sorted.enumerated() {
      if at > 0, compare(sorted[at - 1], text) != .orderedSame { place = at }
      places[text] = place
    }
    return texts.map { places[$0] ?? 0 }
  }
}
