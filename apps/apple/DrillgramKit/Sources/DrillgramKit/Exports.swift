import Foundation

/// What Share offers on the view open (J5, J135, `session_editor`'s `exports`, the web's File menu's
/// Export): each format's words and the name of its file, as the core says them.
extension Session {
  public struct Exports: Decodable, Sendable, Equatable {
    public struct Format: Decodable, Sendable, Equatable, Identifiable {
      public let format, label, hint, file, failed: String
      /// Said where another diagram was opened while its lines were laid.
      public let lost: String?
      public var id: String { format }
    }
    public let says: String
    /// A card is shown: there is something to export.
    public let ready: Bool
    public let formats: [Format]
    public let again: String
  }

  public func exports() throws -> Exports {
    try JSONDecoder().decode(Exports.self, from: try editor("exports"))
  }

  /// The workspace's name, which only the app knows (`session_set`): the Markdown is named after it.
  public func name(_ name: String) throws {
    let said = try Core.said(Core.ask("session_set", Core.object([it, ("name", Core.text(name))])))
    guard said.isEmpty else { throw CoreError(said) }
  }

  /// A format's file as text: `export_diagram`'s ("LLM" its `markdown`), the Viewer's file the
  /// editor's (`viewerFile`, made now), as the core says; none where the core does not write it yet.
  public func exported(_ format: Exports.Format) throws -> File? {
    struct Read: Decodable { let file_name: String; let text: String }
    struct Viewer: Decodable { let name: String; let text: String }
    do {
      if format.format == "viewer" {
        let at = ISO8601DateFormatter.withFractionalSeconds.string(from: Date())
        let read = try JSONDecoder().decode(Viewer.self, from: try editor("viewerFile", [("at", Core.text(at))]))
        return File(name: read.name, data: Data(read.text.utf8))
      }
      let read = try JSONDecoder().decode(Read.self, from: try tool("export_diagram", ["format": format.format == "llm" ? "markdown" : format.format]))
      return File(name: read.file_name, data: Data(read.text.utf8))
    } catch CoreError.unported {
      return nil
    }
  }
}
