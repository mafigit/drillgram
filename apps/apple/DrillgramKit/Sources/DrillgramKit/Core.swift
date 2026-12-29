import CoreGraphics
import DrillgramCore
import Foundation

/// The core in Rust (`packages/core`), linked in: what decides anything about a workspace.
public enum Core {
  /// The answer of the core's function `name` to a request, both UTF-8 JSON (apps/apple/core).
  public static func ask(_ name: String, _ request: Data) -> Data {
    request.withUnsafeBytes { bytes in
      var length = 0
      let answer = dg_ask(name, bytes.bindMemory(to: UInt8.self).baseAddress, bytes.count, &length)!
      defer { dg_free(answer, length) }
      return Data(bytes: answer, count: length)
    }
  }

  /// The answer of the core's function `name` to bytes of any kind (apps/apple/core, `dg_ask_bytes`).
  public static func ask(_ name: String, bytes request: Data) -> Data {
    request.withUnsafeBytes { bytes in
      var length = 0
      let answer = dg_ask_bytes(name, bytes.bindMemory(to: UInt8.self).baseAddress, bytes.count, &length)!
      defer { dg_free(answer, length) }
      return Data(bytes: answer, count: length)
    }
  }

  /// A file opened for draw.io (J182): the diagram a `.drawio.png` carries, else the file's text;
  /// a PNG that holds none is refused in the core's words.
  public static func drawioFileText(_ file: Data) throws -> String {
    let said = try said(ask("drawio_file", bytes: file))
    if let read = said["read"] as? String { return read }
    throw CoreError(said)
  }

  /// The workspace after an event, as the reducer gives it.
  public static func apply(_ event: Event, to workspace: Workspace) throws -> Workspace {
    var request = Data(#"{"workspace":"#.utf8)
    request.append(workspace.json)
    request.append(Data(#","event":"#.utf8))
    request.append(try event.json())
    request.append(Data("}".utf8))
    let answer = ask("apply", request)
    // `{"workspace":…}` as the core writes it: the workspace is taken as written, keys in order.
    let prefix = Data(#"{"workspace":"#.utf8)
    if answer.starts(with: prefix) { return try Workspace(json: answer.dropFirst(prefix.count).dropLast()) }
    let said = try JSONSerialization.jsonObject(with: answer) as? [String: Any] ?? [:]
    if said["same"] as? Bool == true { return workspace }
    throw CoreError(said)
  }

  /// The example of the catalogue a new workspace starts from (the bookshop, edition 2).
  public static func loadExample(edition: Int = 2) throws -> Workspace {
    try apply(Event(type: "exampleLoaded", fields: ["edition": edition]), to: .empty())
  }

  /// What opening a box's card from a view opens.
  public enum Opened: Equatable {
    /// The view, in the workspace as it is with that view made.
    case view(Workspace, String)
    case none
  }

  /// What opens when the card of `box` is opened from `view` (`drillDown`).
  public static func drillDown(into box: String, from view: String, in workspace: Workspace) throws -> Opened {
    let answer = ask("drill_down", object([("workspace", workspace.json), ("view", text(view)), ("box", text(box))]))
    if let opened = RawJSON.member("workspace", of: answer), let id = RawJSON.member("viewId", of: answer) {
      return .view(try Workspace(json: opened), try JSONDecoder().decode(String.self, from: id))
    }
    let said = try said(answer)
    if said["none"] as? Bool == true { return .none }
    throw CoreError(said)
  }

  /// One step of the way back out: the view it leads to and what it says.
  public struct Crumb: Decodable, Equatable, Sendable {
    public let viewId: String
    public let label: String
  }

  /// A card's Markdown as plain lines, without its marks (`plain_lines`, the web's `plainLines`).
  public static func plainLines(_ markdown: String) -> [String] {
    (try? JSONDecoder().decode([String].self, from: ask("plain_lines", object([("text", text(markdown))])))) ?? [markdown]
  }

  /// The trail from the Overview down to `view` (`breadcrumb`).
  public static func breadcrumb(of view: String, in workspace: Workspace) throws -> [Crumb] {
    let answer = ask("breadcrumb", object([("workspace", workspace.json), ("view", text(view))]))
    if let crumbs = try? JSONDecoder().decode([Crumb].self, from: answer) { return crumbs }
    throw CoreError(try said(answer))
  }

  /// A workspace's file read: its name and the entries of its log, as the core wrote them.
  public struct WorkspaceFile: Equatable, Sendable {
    public let name: String
    public let entries: Data
  }

  /// A `.drillgram.json` file read (`readWorkspaceFile`); a file that is none is
  /// `CoreError.refused` in the reference's words. Read as text as a browser's `File.text()` does.
  public static func readWorkspaceFile(_ file: Data) throws -> WorkspaceFile {
    var bytes = file
    if bytes.starts(with: [0xEF, 0xBB, 0xBF]) { bytes = bytes.dropFirst(3) }
    let answer = ask("read_workspace_file", Data(String(decoding: bytes, as: UTF8.self).utf8))
    if let name = RawJSON.member("name", of: answer), let entries = RawJSON.member("entries", of: answer) {
      return WorkspaceFile(name: try JSONDecoder().decode(String.self, from: name), entries: entries)
    }
    throw CoreError(try said(answer))
  }

  /// The workspace a file's log comes to: its entries replayed from the empty workspace.
  public static func open(_ file: WorkspaceFile) throws -> Workspace {
    let opened = try said(ask("history_open", Data("{}".utf8)))
    guard let handle = opened["handle"] as? Int else { throw CoreError(opened) }
    defer { _ = ask("history_free", object([("handle", Data("\(handle)".utf8))])) }
    let done = try said(ask("history_do", object([("handle", Data("\(handle)".utf8)), ("op", text("replay")), ("entries", file.entries)])))
    guard done.isEmpty else { throw CoreError(done) }
    // From past the end of the log: the view without it.
    let view = ask("history_view", object([("handle", Data("\(handle)".utf8)), ("from", Data("\(Int.max)".utf8))]))
    guard let workspace = RawJSON.member("workspace", of: view) else { throw CoreError(try said(view)) }
    return try Workspace(json: workspace)
  }

  /// A font the app writes text in, by the name of its role (`text_roles`): family "sans" or
  /// "mono", weight, size in pixels.
  public struct Role: Decodable, Sendable {
    public let name: String
    public let family: String
    public let weight: Int
    public let size: CGFloat
    enum Keys: String, CodingKey { case role, family, weight, size }
    public init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: Keys.self)
      name = try c.decode(String.self, forKey: .role)
      family = try c.decode(String.self, forKey: .family)
      weight = try c.decode(Int.self, forKey: .weight)
      size = try c.decode(CGFloat.self, forKey: .size)
    }
  }

  /// The roles of text and their fonts, as the core says.
  public static let roles: [Role] = (try? JSONDecoder().decode([Role].self, from: ask("text_roles", Data("{}".utf8)))) ?? []

  /// The answer of a function that measures text with the core's fonts, asked in the rounds of
  /// `text_layout` (core.md): where it answers `{needs: [[role, run], …]}`, the runs no font of the
  /// core draws, `measure` measures them all and the core is asked again with every width so far.
  /// As the web's `measuredRounds`: asked again as long as the core names a width it was not given
  /// yet, however many rounds a long text in many scripts takes; a round that names none is an error
  /// in plain words. It always ends: each round gives one width more. The core keeps the widths it was
  /// given on the thread that asks; `forget` drops them first, so that every run it lacks is asked again.
  /// `asking`: the core, but in the tests.
  static func measured(_ name: String, _ members: [(String, Data)], forget: Bool = false, measure: ([(String, String)]) -> [Double],
                       asking: ((Data) -> Data)? = nil) throws -> Data {
    var widths: [(String, String, Double)] = []
    var given = Set<String>()
    for round in 0... {
      var asked = members
      if forget && round == 0 { asked.append(("forget", Data("true".utf8))) }
      if !widths.isEmpty { asked.append(("widths", try JSONSerialization.data(withJSONObject: widths.map { [$0.0, $0.1, $0.2] }))) }
      let request = object(asked)
      let answer = asking.map { $0(request) } ?? ask(name, request)
      guard let needs = RawJSON.member("needs", of: answer) else { return answer }
      let runs = try JSONDecoder().decode([[String]].self, from: needs).map { ($0[0], $0[1]) }
      let new = runs.filter { !given.contains("\($0.0)\u{0}\($0.1)") }
      guard !new.isEmpty else {
        throw CoreError.error("the core asked again for widths it was given (\(runs.map(\.1).joined(separator: ", "))), so the text was not laid out")
      }
      for run in new { given.insert("\(run.0)\u{0}\(run.1)") }
      widths += zip(new, measure(new)).map { ($0.0.0, $0.0.1, $0.1) }
    }
    preconditionFailure("unreachable: the rounds end by an answer or an error")
  }

  /// What measures the runs no font of the core draws (`{needs}`): Core Text in the role's font of
  /// the faces the app carries; nothing wide where it has none.
  static func measuredWith(_ faces: Faces?) -> ([(String, String)]) -> [Double] {
    { needs in
      needs.map { role, run in
        guard let faces, let font = roles.first(where: { $0.name == role }) ?? roles.first else { return 0 }
        return Faces.width(of: run, in: faces.clientFont(family: font.family, weight: font.weight, size: font.size))
      }
    }
  }

  /// Which details a box of a kind takes beside its name and description (`kindDetails`, the web's
  /// form): the inspector shows only those.
  public struct KindDetails: Decodable, Equatable, Sendable {
    /// How it is made: "Spring Boot".
    public let technology: Bool
    /// Code says its technology as a language and what it is there ("Go struct").
    public let language: Bool
    /// How many instances it runs: a deployment node.
    public let instances: Bool
    /// It can be marked as not ours.
    public let external: Bool
    /// It can take an outline that says what it is.
    public let shape: Bool

    public init(technology: Bool, language: Bool, instances: Bool, external: Bool, shape: Bool) {
      (self.technology, self.language, self.instances, self.external, self.shape) = (technology, language, instances, external, shape)
    }

    /// It takes a technology, said as words or as a language.
    public var technologyField: Bool { technology || language }
  }

  /// The details a box of `kind` takes (`kind_details`); what is no kind is refused in the core's words.
  public static func kindDetails(_ kind: String) throws -> KindDetails {
    let answer = ask("kind_details", object([("kind", text(kind))]))
    if let details = try? JSONDecoder().decode(KindDetails.self, from: answer) { return details }
    let said = try said(answer)
    if let words = said["refused"] as? String { throw CoreError.refused(words) }
    throw CoreError(said)
  }

  /// `{"key":value,…}` of values that are JSON already.
  static func object(_ members: [(String, Data)]) -> Data {
    var out = Data("{".utf8)
    for (i, (key, value)) in members.enumerated() {
      if i > 0 { out.append(Data(",".utf8)) }
      out.append(text(key))
      out.append(Data(":".utf8))
      out.append(value)
    }
    out.append(Data("}".utf8))
    return out
  }

  static func text(_ string: String) -> Data { try! JSONEncoder().encode(string) }

  static func said(_ answer: Data) throws -> [String: Any] {
    guard let said = try JSONSerialization.jsonObject(with: answer) as? [String: Any] else {
      throw CoreError.error(String(decoding: answer, as: UTF8.self))
    }
    return said
  }
}

/// A JSON text taken apart only as far as its top level, so that a part of it stays as written.
enum RawJSON {
  /// The elements of the array `text` is, each as written.
  static func elements(of text: Data) -> [Data] {
    let bytes = [UInt8](text)
    var out: [Data] = [], depth = 0, from: Int?, i = 0, quoted = false
    while i < bytes.count {
      let b = bytes[i]
      if quoted {
        if b == 0x5C { i += 2; continue }
        if b == 0x22 { quoted = false }
      } else if b == 0x22 {
        quoted = true
        if depth == 1, from == nil { from = i }
      } else if b == 0x5B || b == 0x7B {
        depth += 1
        if depth == 2, from == nil { from = i }
      } else if b == 0x5D || b == 0x7D {
        if depth == 1, let start = from { out.append(Data(bytes[start..<i]).trimmed); from = nil }
        depth -= 1
      } else if b == 0x2C, depth == 1 {
        if let start = from { out.append(Data(bytes[start..<i]).trimmed) }
        from = nil
      } else if depth == 1, from == nil, ![0x20, 0x09, 0x0A, 0x0D].contains(b) {
        from = i
      }
      i += 1
    }
    return out
  }

  /// An array of elements as written.
  static func array(_ elements: [Data]) -> Data {
    var out = Data("[".utf8)
    for (i, element) in elements.enumerated() {
      if i > 0 { out.append(Data(",".utf8)) }
      out.append(element)
    }
    out.append(Data("]".utf8))
    return out
  }
  /// The bytes of the value of `key` in the object `text` is, or nil.
  static func member(_ key: String, of text: Data) -> Data? {
    let bytes = [UInt8](text), wanted = [UInt8](try! JSONEncoder().encode(key))
    var i = 0
    func space() { while i < bytes.count, [0x20, 0x09, 0x0A, 0x0D].contains(bytes[i]) { i += 1 } }
    func string() {
      i += 1
      while i < bytes.count {
        if bytes[i] == 0x5C { i += 2; continue }
        i += 1
        if bytes[i - 1] == 0x22 { return }
      }
    }
    func value() {
      guard i < bytes.count else { return }
      switch bytes[i] {
      case 0x22: string()
      case 0x7B, 0x5B:
        var depth = 0
        while i < bytes.count {
          switch bytes[i] {
          case 0x22: string(); continue
          case 0x7B, 0x5B: depth += 1
          case 0x7D, 0x5D:
            depth -= 1
            if depth == 0 { i += 1; return }
          default: break
          }
          i += 1
        }
      default: while i < bytes.count, ![0x2C, 0x7D, 0x5D, 0x20, 0x09, 0x0A, 0x0D].contains(bytes[i]) { i += 1 }
      }
    }
    space()
    guard i < bytes.count, bytes[i] == 0x7B else { return nil }
    i += 1
    while true {
      space()
      guard i < bytes.count, bytes[i] == 0x22 else { return nil }
      let name = i
      string()
      let found = bytes[name..<i].elementsEqual(wanted)
      space()
      guard i < bytes.count, bytes[i] == 0x3A else { return nil }
      i += 1
      space()
      let from = i
      value()
      if found { return Data(bytes[from..<i]) }
      space()
      guard i < bytes.count, bytes[i] == 0x2C else { return nil }
      i += 1
    }
  }
}

/// What the core said instead of a workspace.
public enum CoreError: Error, Equatable {
  /// A kind of event, or a case of one, the core does not take yet.
  case unported(String)
  /// An event the reference refuses.
  case odd(String)
  /// A file the reference refuses, in its words: to show the person.
  case refused(String)
  /// A request the core could not read.
  case error(String)

  init(_ said: [String: Any]) {
    if let why = said["unported"] { self = .unported("\(why)") }
    else if let why = said["odd"] { self = .odd("\(why)") }
    else if let why = said["refused"] { self = .refused("\(why)") }
    else { self = .error("\(said["error"] ?? said)") }
  }
}

/// A change to a workspace: its `type` and the rest of its fields (`WorkspaceEvent` in packages/model).
public struct Event {
  public var type: String
  public var fields: [String: Any]
  public init(type: String, fields: [String: Any] = [:]) { self.type = type; self.fields = fields }
  func json() throws -> Data { try JSONSerialization.data(withJSONObject: fields.merging(["type": type]) { $1 }) }
}

extension Data {
  /// Without the white space JSON allows around a value.
  var trimmed: Data {
    let space: Set<UInt8> = [0x20, 0x09, 0x0A, 0x0D]
    guard let first = firstIndex(where: { !space.contains($0) }), let last = lastIndex(where: { !space.contains($0) }) else { return Data() }
    return Data(self[first...last])
  }
}
