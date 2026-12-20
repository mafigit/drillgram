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
}

/// What the core said instead of a workspace.
public enum CoreError: Error, Equatable {
  /// A kind of event, or a case of one, the core does not take yet.
  case unported(String)
  /// An event the reference refuses.
  case odd(String)
  /// A request the core could not read.
  case error(String)

  init(_ said: [String: Any]) {
    if let why = said["unported"] { self = .unported("\(why)") }
    else if let why = said["odd"] { self = .odd("\(why)") }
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
