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
    var failure: Error?
    var coordinated: NSError?
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forReplacing, error: &coordinated) { place in
      do {
        let now = try Data(contentsOf: place)
        guard now == known else { throw Failure.changedBehind }
        guard FileManager.default.isWritableFile(atPath: place.path) else { throw Failure.unwritable("The file is read only.") }
        let text = try Self.appended(to: now, entries, at: at)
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
