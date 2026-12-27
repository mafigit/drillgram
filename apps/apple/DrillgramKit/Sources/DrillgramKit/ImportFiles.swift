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

  /// Several files' texts, in the order `import_sysml` reads them: by their names' UTF-16 code units.
  public static func texts(of urls: [URL]) async throws -> [Picked] {
    try await Task.detached {
      try urls.map { Picked(name: $0.lastPathComponent, text: try text(read($0))) }
        .sorted { $0.name.utf16.lexicographicallyPrecedes($1.name.utf16) }
    }.value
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
