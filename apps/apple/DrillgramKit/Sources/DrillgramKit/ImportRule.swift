import Foundation

/// What an import asks beside the readers (`import_rule`, the core's src/import/menu.rs): the menu's
/// formats with their words, which SysML v2 files of a folder or a pick are read and in what order,
/// what a text is read as whichever format was chosen, why SysML v2 did not come in, and a text too
/// long to show in the field (J197), in the web's words. The app copies none of it.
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

  /// What the field says where `import_sysml` refused with `said`; without `text`, of files. `name`:
  /// of a text named in place of the field; `file`: the text is a named file's, which is to be mended.
  public static func sysmlRefused(_ said: String, text: String?, name: String? = nil, file: Bool = false) -> String {
    var asked: [String: Any] = ["do": "sysmlRefused", "said": said, "file": file]
    if let text { asked["text"] = text }
    if let name { asked["name"] = name }
    return says(asked) ?? said
  }

  /// A text read for the field (J197): into it, or named in its place with its size.
  public enum Shown: Equatable, Sendable {
    case field
    case named(Named)
  }

  /// A text named in place of the field: `says` above a list called `list` of one row, its name and size.
  public struct Named: Decodable, Equatable, Sendable {
    public let says: String
    public let list: String
    public let name: String
    public let size: String
    public init(says: String, list: String, name: String, size: String) {
      self.says = says
      self.list = list
      self.name = name
      self.size = size
    }
  }

  /// A file by its name and its bytes on disk; without one, a paste.
  public static func shown(_ text: String, file: (name: String, bytes: Int)?) throws -> Shown {
    struct Answer: Decodable { let named: Named? }
    var asked: [String: Any] = ["do": "shown", "text": text]
    if let file { asked["name"] = file.name; asked["bytes"] = file.bytes }
    return try JSONDecoder().decode(Answer.self, from: ask(asked)).named.map { .named($0) } ?? .field
  }

  /// The most UTF-16 units `shown` puts into the field: a paste over the whole field is held
  /// against it before it is laid out.
  public static func fieldAtMost() throws -> Int {
    struct Answer: Decodable { let units: Int }
    return try JSONDecoder().decode(Answer.self, from: ask(["do": "fieldAtMost"])).units
  }

  /// What a refusal of a text named in place of the field says: its line by that name.
  public static func named(_ said: String, name: String) -> String {
    says(["do": "named", "said": said, "name": name]) ?? said
  }

  private static func says(_ asked: [String: Any]) -> String? {
    struct Answer: Decodable { let says: String }
    return (try? JSONDecoder().decode(Answer.self, from: ask(asked)))?.says
  }
}
