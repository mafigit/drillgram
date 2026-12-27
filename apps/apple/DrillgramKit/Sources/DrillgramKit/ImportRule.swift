import Foundation

/// What an import asks beside the readers (`import_rule`, the core's src/import/menu.rs): the menu's
/// formats with their words, which SysML v2 files of a folder or a pick are read and in what order,
/// what a text is read as whichever format was chosen, and why SysML v2 did not come in, in the
/// web's words. The app copies none of it.
public enum ImportRule {
  /// A format of the menu (J162): `accept` the endings of its files, `example` for the empty field.
  public struct Format: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let name: String
    public let group: String
    public let hint: String
    public let accept: [String]
    public let example: String
  }

  /// The files of a folder or a pick (J150): those read as one model by their places, in the order
  /// they are read; the one picked alone, which goes into the field; or why there is none.
  public enum Files: Equatable, Sendable {
    case read([Int])
    case field(Int)
    case refused(String)
  }

  /// What a text is read as (J182), what the report calls that, and the words a refusal for what it
  /// is says at the field, where no tool is asked.
  public struct Reading: Decodable, Equatable, Sendable {
    public let readAs: String
    public let name: String
    public let refused: String?
    enum CodingKeys: String, CodingKey { case readAs = "as", name, refused }
    public init(as readAs: String, name: String, refused: String?) {
      self.readAs = readAs
      self.name = name
      self.refused = refused
    }
  }

  /// The core's answer; a text it cannot tell, or a request it could not read, thrown.
  static func ask(_ asked: [String: Any]) throws -> Data {
    let answer = Core.ask("import_rule", try JSONSerialization.data(withJSONObject: asked))
    let said = try Core.said(answer)
    if said["unported"] != nil || said["error"] != nil { throw CoreError(said) }
    return answer
  }

  public static func formats() throws -> [Format] {
    struct Answer: Decodable { let formats: [Format] }
    return try JSONDecoder().decode(Answer.self, from: ask(["do": "formats"])).formats
  }

  public static func sysmlFiles(_ names: [String], folder: Bool) throws -> Files {
    struct Answer: Decodable { let read: [Int]?; let field: Int?; let refused: String? }
    let answer = try JSONDecoder().decode(Answer.self, from: ask(["do": "sysmlFiles", "names": names, "folder": folder]))
    if let read = answer.read { return .read(read) }
    if let field = answer.field { return .field(field) }
    return .refused(answer.refused ?? "")
  }

  public static func readAs(_ format: String, text: String) throws -> Reading {
    try JSONDecoder().decode(Reading.self, from: ask(["do": "readAs", "format": format, "text": text]))
  }

  /// What the field says where `import_sysml` refused with `said`; without `text`, of files.
  public static func sysmlRefused(_ said: String, text: String?) -> String {
    struct Answer: Decodable { let says: String }
    var asked: [String: Any] = ["do": "sysmlRefused", "said": said]
    if let text { asked["text"] = text }
    return (try? JSONDecoder().decode(Answer.self, from: ask(asked)))?.says ?? said
  }
}
