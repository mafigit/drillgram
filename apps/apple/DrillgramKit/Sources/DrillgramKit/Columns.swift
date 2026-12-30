import Foundation

/// A column of a database table (J56), as a row of its form holds it: `''` where nothing is said.
public struct DatabaseColumn: Codable, Sendable, Equatable, Hashable {
  public var name: String
  public var type: String
  /// "primary", "foreign", "unique" or `''`.
  public var key: String

  public init(name: String, type: String, key: String) { (self.name, self.type, self.key) = (name, type, key) }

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
