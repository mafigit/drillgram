import Foundation

/// A column of a database table (J56), as a row of its form holds it: `''` where nothing is said.
public struct DatabaseColumn: Codable, Sendable, Equatable, Hashable {
  public var name: String
  public var type: String
  /// "primary", "foreign", "unique" or `''`.
  public var key: String

  public init(name: String, type: String, key: String) { (self.name, self.type, self.key) = (name, type, key) }

  /// What came into a name: its text now against what it was, between what stayed before and after,
  /// as the web gives the core only what was pasted (a Return amid a name is a line break alone).
  public static func typedIn(_ now: String, over was: String) -> String {
    let now = Array(now), was = Array(was)
    var head = 0
    while head < now.count, head < was.count, now[head] == was[head] { head += 1 }
    var tail = 0
    while tail < now.count - head, tail < was.count - head, now[now.count - 1 - tail] == was[was.count - 1 - tail] { tail += 1 }
    return String(now[head..<(now.count - tail)])
  }

  enum CodingKeys: String, CodingKey { case name, type, key }

  /// What is not said is left out, as the core writes the rows it takes: the tools refuse an empty
  /// key.
  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encode(name, forKey: .name)
    if !type.isEmpty { try c.encode(type, forKey: .type) }
    if !key.isEmpty { try c.encode(key, forKey: .key) }
  }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    name = try c.decodeIfPresent(String.self, forKey: .name) ?? ""
    type = try c.decodeIfPresent(String.self, forKey: .type) ?? ""
    key = try c.decodeIfPresent(String.self, forKey: .key) ?? ""
  }
}

/// A table's columns form (J56, `session_editor`'s `columns` and `columnsPasted`, the web's
/// columnMenu): what a row offers, what the tools take of the rows, and lines pasted into a name.
extension Session {
  public struct ColumnsMenu: Decodable, Sendable, Equatable {
    public struct Key: Decodable, Sendable, Equatable, Hashable {
      public let key: String
      /// What the row shows of it ("–" for none).
      public let sign: String
      public init(key: String, sign: String) { (self.key, self.sign) = (key, sign) }
    }
    public let keys: [Key]
    /// Offered; any other can be typed.
    public let types: [String]
    /// What `add_box` and `edit_box` take of the rows given: none without a name, nothing empty.
    public let take: [DatabaseColumn]?
  }

  /// `rows`: the form's rows, for `take`.
  public func columnsMenu(_ rows: [DatabaseColumn]? = nil) throws -> ColumnsMenu {
    let asked = try rows.map { [("columns", try JSONEncoder().encode($0))] } ?? []
    return try JSONDecoder().decode(ColumnsMenu.self, from: try editor("columns", asked))
  }

  /// Text pasted into the name of the row `at`: the rows then and the row to put the cursor in; none
  /// where the field takes the text itself (one line, or none that is a column).
  public func columnsPasted(_ text: String, at: Int, into rows: [DatabaseColumn]) throws -> (columns: [DatabaseColumn], focus: Int)? {
    struct Said: Decodable { let columns: [DatabaseColumn]; let focus: Int }
    let answer = try editor("columnsPasted", [("text", Core.text(text)), ("at", Data("\(at)".utf8)), ("columns", try JSONEncoder().encode(rows))])
    return try JSONDecoder().decode(Said?.self, from: answer).map { ($0.columns, $0.focus) }
  }
}
