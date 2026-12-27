import Foundation

/// Files opened for an import (J150, J182), read off the main thread, each with its security scope
/// held until it is read: a large file, or one of iCloud not on the device yet, holds nothing up
/// (docs/agents/design.md).
public enum ImportFiles {
  /// A file picked, by its name and text. Its id is its own: two of one name may come from two folders.
  public struct Picked: Identifiable, Sendable, Equatable {
    public let id = UUID()
    public let name: String
    public let text: String
  }

  /// One file's text: for draw.io as the core reads its bytes (a `.drawio.png`'s diagram), else UTF-8.
  public static func text(of url: URL, drawio: Bool) async throws -> String {
    try await Task.detached {
      let bytes = try read(url)
      return drawio ? try Core.drawioFileText(bytes) : try text(bytes)
    }.value
  }

  /// SysML v2's files picked (J150), or a folder: which are read, and in what order, the core says
  /// (`ImportRule.sysmlFiles`), by their names, a folder's by their paths in it, its name first.
  public enum Sysml: Equatable, Sendable {
    /// The one picked alone, for the field.
    case field(String)
    case files([Picked])
    case refused(String)
  }

  public static func sysml(_ urls: [URL], folder: Bool) async throws -> Sysml {
    try await Task.detached {
      // A folder's files: within its scope, held until they are read.
      let root = folder ? urls.first : nil
      let scoped = root?.startAccessingSecurityScopedResource() ?? false
      defer { if scoped { root?.stopAccessingSecurityScopedResource() } }
      let found: [(name: String, url: URL)] = try root.map(files(in:)) ?? urls.map { ($0.lastPathComponent, $0) }
      switch try ImportRule.sysmlFiles(found.map(\.name), folder: folder) {
      case .field(let at): return .field(try text(read(found[at].url)))
      case .read(let places): return .files(try places.map { Picked(name: found[$0].name, text: try text(read(found[$0].url))) })
      case .refused(let words): return .refused(words)
      }
    }.value
  }

  /// Every file of a folder and of the folders in it, by its path in it with the folder's name first,
  /// as a browser names the files of a folder picked. A part that cannot be opened is thrown, not left
  /// out: a model read in part would come in as if whole.
  static func files(in folder: URL) throws -> [(name: String, url: URL)] {
    let base = folder.standardizedFileURL.path
    nonisolated(unsafe) var failed: Error?
    guard let all = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: [.isRegularFileKey], errorHandler: { _, error in
      failed = error
      return false
    }) else { throw CocoaError(.fileReadUnknown, userInfo: [NSFilePathErrorKey: folder.path]) }
    var found: [(name: String, url: URL)] = []
    while let url = all.nextObject() as? URL {
      guard try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else { continue }
      let inside = url.standardizedFileURL.path.dropFirst(base.count).drop { $0 == "/" }
      found.append(("\(folder.lastPathComponent)/\(inside)", url))
    }
    if let failed { throw failed }
    return found
  }

  private static func read(_ url: URL) throws -> Data {
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    return try Data(contentsOf: url)
  }

  private static func text(_ bytes: Data) throws -> String {
    guard let text = String(data: bytes, encoding: .utf8) else { throw CocoaError(.fileReadInapplicableStringEncoding) }
    return text
  }
}
