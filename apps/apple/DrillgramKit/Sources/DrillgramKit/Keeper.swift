import Foundation

/// A workspace's file that keeps the changes made to it (#105, stage 4.4): the entries of the log
/// they make are added to the file as it was read, in the file's own format as the core writes it
/// (`keep_rule`'s `append`: every member and entry read stays), through a coordinated, atomic
/// write. A file changed by somebody else since it was read or last written, one that may not be
/// written, or one of a later version is not written: the entries stay with the app, to keep in a
/// copy.
public actor Keeper {
  public enum Failure: Error, Equatable {
    /// The file is not as this app read or wrote it last: somebody else changed it.
    case changedBehind
    /// The file may not be written (read only, gone, no room): the system's words.
    case unwritable(String)
    /// The core does not write it, in its words: a file of a later version.
    case refused(String)
  }

  /// What the app says when `file` takes no change: why, and the way to keep the changes.
  public static func said(_ error: Error, file: String) -> String {
    let why = switch error {
    case Failure.changedBehind: "\(file) was changed elsewhere since it was opened, so your changes are not written into it."
    case Failure.refused(let words): "\(words) Your changes are not written into \(file)."
    case Failure.unwritable(let words): "\(file) cannot be written, so your changes are not in it: \(words)"
    default: "\(file) cannot be written, so your changes are not in it: \(error)."
    }
    return "\(why) Save a copy to keep them."
  }

  public nonisolated let url: URL
  /// The file's bytes as read or last written: what it must still be before the next write.
  private var known: Data
  /// For tests: called between the steps of a write, to stop it there as a crash would.
  private var step: (@Sendable (String) throws -> Void)?
  func stopping(_ step: (@Sendable (String) throws -> Void)?) { self.step = step }

  public init(url: URL, read: Data) {
    self.url = url
    self.known = read
  }

  /// The file's text with `entries` (log entries, each as JSON) added, as the core writes it.
  public static func appended(to text: Data, _ entries: [Data], at: Date = Date()) throws -> Data {
    let stamp = ISO8601DateFormatter.withFractionalSeconds.string(from: at)
    let answer = Core.ask("keep_rule", Core.object([("op", Core.text("append")), ("text", Core.text(String(decoding: text, as: UTF8.self))), ("entries", RawJSON.array(entries)), ("at", Core.text(stamp))]))
    if let text = RawJSON.member("text", of: answer) { return Data(try JSONDecoder().decode(String.self, from: text).utf8) }
    let said = try Core.said(answer)
    if let words = said["refused"] as? String { throw Failure.refused(words) }
    throw CoreError(said)
  }

  /// The file's text with the workspace's name changed, as the core writes it.
  public static func renamed(_ text: Data, to name: String, at: Date = Date()) throws -> Data {
    let stamp = ISO8601DateFormatter.withFractionalSeconds.string(from: at)
    let answer = Core.ask("keep_rule", Core.object([("op", Core.text("rename")), ("text", Core.text(String(decoding: text, as: UTF8.self))), ("name", Core.text(name)), ("at", Core.text(stamp))]))
    if let text = RawJSON.member("text", of: answer) { return Data(try JSONDecoder().decode(String.self, from: text).utf8) }
    let said = try Core.said(answer)
    if let words = said["refused"] as? String { throw Failure.refused(words) }
    throw CoreError(said)
  }

  /// Where the app keeps a workspace that is in no file (a new one, the example changed), so that
  /// it outlives the app being ended: in its own Application Support, not shown in Files.
  public static var inThisApp: URL {
    URL.applicationSupportDirectory.appendingPathComponent("In this app.drillgram.json")
  }

  /// A workspace in no file kept by the app at `place` from now on: its file made there whole, at
  /// once (written beside it, then put in its place), and its keeper.
  public static func start(at place: URL, named name: String, entries: [Data], at: Date = Date()) throws -> Keeper {
    let text = try file(named: name, entries: entries, at: at)
    do {
      try FileManager.default.createDirectory(at: place.deletingLastPathComponent(), withIntermediateDirectories: true)
      try text.write(to: place, options: .atomic)
    } catch {
      throw Failure.unwritable(error.localizedDescription)
    }
    return Keeper(url: place, read: text)
  }

  /// What the app kept at `place` taken away: saved to Files, or not to be kept.
  public static func forget(_ place: URL) throws {
    guard FileManager.default.fileExists(atPath: place.path) else { return }
    try FileManager.default.removeItem(at: place)
  }

  /// What the app kept at `place` that does not open, moved as it is into "Did not open" beside it,
  /// under a name of its own (when, then which of that second): nothing written in its place later
  /// touches it, and the app opens without it.
  public static func putAside(_ place: URL, at: Date = Date()) throws -> URL {
    try putAside(place, into: asideFolder(of: place), at: at)
  }

  /// Where the app puts what it kept that does not open: beside its folder of workspaces, not in it,
  /// so that nothing keeping the folder in step takes it for a workspace.
  public static var asides: URL { asideFolder(of: inThisApp) }

  /// What the app kept at `place` that does not open, moved as it is into `folder`.
  public static func putAside(_ place: URL, into folder: URL, at: Date = Date()) throws -> URL {
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let stamp = asideStamp.string(from: at)
    var aside = folder.appendingPathComponent("\(stamp) \(place.lastPathComponent)")
    var count = 1
    while FileManager.default.fileExists(atPath: aside.path) {
      count += 1
      aside = folder.appendingPathComponent("\(stamp).\(count) \(place.lastPathComponent)")
    }
    try FileManager.default.moveItem(at: place, to: aside)
    return aside
  }

  /// What was put aside of `place`, the newest first.
  public static func putAside(near place: URL) -> [URL] {
    putAside(in: asideFolder(of: place)).filter { $0.lastPathComponent.hasSuffix(place.lastPathComponent) }
  }

  /// Everything put aside in `folder`, the newest first.
  public static func putAside(in folder: URL) -> [URL] {
    let found = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
    // "2026-12-26 10-37-05 …", "2026-12-26 10-37-05.2 …": by the time, then by the count.
    func order(_ url: URL) -> (String, Int) {
      let name = url.lastPathComponent
      let stamp = String(name.prefix(19))
      let rest = name.dropFirst(19)
      guard rest.first == "." else { return (stamp, 1) }
      return (stamp, Int(rest.dropFirst().prefix { $0.isNumber }) ?? 1)
    }
    return found.sorted { order($0) > order($1) }
  }

  private static func asideFolder(of place: URL) -> URL {
    place.deletingLastPathComponent().appendingPathComponent("Did not open", isDirectory: true)
  }

  private static var asideStamp: DateFormatter {
    let format = DateFormatter()
    format.locale = Locale(identifier: "en_US_POSIX")
    format.dateFormat = "yyyy-MM-dd HH-mm-ss"
    return format
  }

  /// A new file of a workspace: its name and its entries, as the web's "Export workspace" writes it.
  public static func file(named name: String, entries: [Data], at: Date = Date()) throws -> Data {
    let stamp = ISO8601DateFormatter.withFractionalSeconds.string(from: at)
    let answer = Core.ask("keep_rule", Core.object([("op", Core.text("file")), ("name", Core.text(name)), ("entries", RawJSON.array(entries)), ("at", Core.text(stamp))]))
    guard let text = try? JSONDecoder().decode(String.self, from: answer) else { throw CoreError(try Core.said(answer)) }
    return Data(text.utf8)
  }

  /// What a file of a workspace of this name is called (`workspaceFileName`): `shop.drillgram.json`.
  public static func fileName(of name: String) -> String {
    let answer = Core.ask("keep_rule", Core.object([("op", Core.text("fileName")), ("name", Core.text(name))]))
    return (try? JSONDecoder().decode(String.self, from: answer)) ?? "workspace.drillgram.json"
  }

  /// The entries of a workspace's file as read (`Core.WorkspaceFile.entries`), each as written.
  public static func entries(of file: Core.WorkspaceFile) -> [Data] { RawJSON.elements(of: file.entries) }

  /// Adds the entries to the file, if it is still as it was known; else nothing is written.
  public func keep(_ entries: [Data], at: Date = Date()) throws {
    try rewrite { try Self.appended(to: $0, entries, at: at) }
  }

  /// The workspace's name in the file changed (`keep_rule`'s `rename`): trimmed, all else as read.
  /// The file keeps its own name.
  public func rename(to name: String, at: Date = Date()) throws {
    try rewrite { try Self.renamed($0, to: name, at: at) }
  }

  /// The file written anew with the workspace's name and no entry, as the core writes a file (J43);
  /// if it is still as it was known, else nothing is written.
  public func clear(named name: String, at: Date = Date()) throws {
    try rewrite { _ in try Self.file(named: name, entries: [], at: at) }
  }

  /// The file as `change` writes it anew, if it is still as it was known; else nothing is written.
  private func rewrite(_ change: (Data) throws -> Data) throws {
    var failure: Error?
    var coordinated: NSError?
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forReplacing, error: &coordinated) { place in
      do {
        let now = try Data(contentsOf: place)
        guard now == known else { throw Failure.changedBehind }
        guard FileManager.default.isWritableFile(atPath: place.path) else { throw Failure.unwritable("The file is read only.") }
        let text = try change(now)
        try write(text, to: place)
        known = text
      } catch {
        failure = error
      }
    }
    if let coordinated { throw Failure.unwritable(coordinated.localizedDescription) }
    if let failure { throw failure }
  }

  /// Written beside it, then put in its place in one step: a crash leaves the old file or the new.
  private func write(_ text: Data, to place: URL) throws {
    let temporary = place.deletingLastPathComponent().appendingPathComponent(".\(place.lastPathComponent).\(UUID().uuidString).tmp")
    do {
      try step?("before writing")
      try text.write(to: temporary)
      try step?("written beside")
      _ = try FileManager.default.replaceItemAt(place, withItemAt: temporary)
    } catch let failure as Failure {
      try? FileManager.default.removeItem(at: temporary)
      throw failure
    } catch {
      try? FileManager.default.removeItem(at: temporary)
      throw Failure.unwritable(error.localizedDescription)
    }
  }
}
