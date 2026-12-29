import Foundation

/// The panel of architecture decisions (J101, `session_editor`'s six questions of decisions, the web's
/// `session/decisionMenu.ts`): what it lists, offers and says, in the core's words; what a change
/// does is the core's tools, but for the form, which is an event of the editor's own.
extension Session {
  /// A button's words.
  public struct Said: Decodable, Sendable, Equatable { public let says: String }

  /// `decisions`: the list, of one status or one box's.
  public struct Decisions: Decodable, Sendable, Equatable {
    public struct Filter: Decodable, Sendable, Equatable, Identifiable {
      public let status: String?
      public let says: String
      public let picked: Bool
      public var id: String { status ?? "" }
    }
    public struct About: Decodable, Sendable, Equatable {
      public let box, says, all, allSays: String
    }
    public struct Listed: Decodable, Sendable, Equatable, Identifiable {
      public let number: Int
      public let adr, title, status, says: String
      public var id: Int { number }
    }
    public struct Export: Decodable, Sendable, Equatable {
      public let says, about: String
      public let ready: Bool
    }
    public struct Words: Decodable, Sendable, Equatable { public let filter, list: String }
    public let title: String
    public let filters: [Filter]
    public let about: About?
    public let decisions: [Listed]
    public let none: String?
    /// None while locked.
    public let add: Said?
    public let export: Export
    public let words: Words
  }

  public func decisions(about box: String? = nil, status: String? = nil) throws -> Decisions {
    var more: [(String, Data)] = []
    if let box { more.append(("about", Core.text(box))) }
    if let status { more.append(("status", Core.text(status))) }
    return try JSONDecoder().decode(Decisions.self, from: try editor("decisions", more))
  }

  /// `decision`: one, opened, with what can be done to it; the changes none while locked.
  public struct Decision: Decodable, Sendable, Equatable {
    public struct Status: Decodable, Sendable, Equatable, Identifiable {
      public let status, says: String
      public let picked, can: Bool
      public var id: String { status }
    }
    public struct Choice: Decodable, Sendable, Equatable, Identifiable {
      public let number: Int
      public let says: String
      public let picked: Bool
      public var id: Int { number }
    }
    public struct By: Decodable, Sendable, Equatable { public let label, asks: String; public let choices: [Choice] }
    /// Another decision, which opens it.
    public struct Other: Decodable, Sendable, Equatable, Identifiable {
      public let number: Int
      public let says: String
      public var id: Int { number }
    }
    public struct Section: Decodable, Sendable, Equatable, Identifiable {
      public let heading: String
      /// Markdown; else `none`, what is said.
      public let text: String?
      public let none: String?
      public var id: String { heading }
    }
    public struct Unlink: Decodable, Sendable, Equatable { public let says, about: String }
    public struct Box: Decodable, Sendable, Equatable, Identifiable {
      public let id, name, says: String
      public let unlink: Unlink?
      /// The view it opens; else `nowhere`, why none.
      public let view: String?
      public let nowhere: String?
    }
    public struct Line: Decodable, Sendable, Equatable, Identifiable {
      public let id, says: String
      public let unlink: Unlink?
    }
    public struct Linking: Decodable, Sendable, Equatable {
      public struct Box: Decodable, Sendable, Equatable, Identifiable { public let id, name: String }
      public struct Line: Decodable, Sendable, Equatable, Identifiable { public let id, says: String }
      public let label, asks: String
      public let boxes: [Box]
      public let connections: [Line]
    }
    public struct Words: Decodable, Sendable, Equatable { public let back, about, boxes, connections: String }
    public let number: Int
    public let adr, title, says, status, statusSays: String
    public let date: String?
    public let statuses: [Status]?
    public let by: By?
    public let supersededBy: Other?
    public let supersedes: [Other]
    public let sections: [Section]
    public let boxes: [Box]
    public let connections: [Line]
    public let none: String?
    public let link: Linking?
    public let edit: Said?
    public let remove: Said?
    public let words: Words
  }

  /// None where it is gone.
  public func decision(_ number: Int) throws -> Decision? {
    let answer = try editor("decision", [("number", Data("\(number)".utf8))])
    if String(decoding: answer, as: UTF8.self) == "null" { return nil }
    return try JSONDecoder().decode(Decision.self, from: answer)
  }

  /// `decisionForm`: what stands in the form, of the decision `number`, else of a new one.
  public struct DecisionForm: Decodable, Sendable, Equatable {
    public struct Field: Decodable, Sendable, Equatable, Identifiable {
      public let field, label: String
      public let placeholder: String?
      public var id: String { field }
    }
    public let text: [String: String]
    public let boxes: [String]?
    public let about: String?
    public let fields: [Field]
    public let save, cancel: String
  }

  /// `day` today, as the device's calendar has it: 2026-12-29.
  public func decisionForm(day: String, number: Int? = nil, boxes: [String]? = nil, about box: String? = nil) throws -> DecisionForm? {
    var more: [(String, Data)] = [("day", Core.text(day))]
    if let number { more.append(("number", Data("\(number)".utf8))) }
    if let boxes { more.append(("boxes", try JSONSerialization.data(withJSONObject: boxes))) }
    if let box { more.append(("about", Core.text(box))) }
    let answer = try editor("decisionForm", more)
    if String(decoding: answer, as: UTF8.self) == "null" { return nil }
    return try JSONDecoder().decode(DecisionForm.self, from: answer)
  }

  /// What the form wrote, saved (`decisionSaved`, then its `event` to `session_event`): the decision it
  /// opens; none while the title is blank.
  public func saveDecision(day: String, written: [String: String], number: Int? = nil, boxes: [String]? = nil) throws -> (opens: Int, shown: Shown)? {
    var more: [(String, Data)] = [("day", Core.text(day)), ("written", try JSONSerialization.data(withJSONObject: written))]
    if let number { more.append(("number", Data("\(number)".utf8))) }
    if let boxes { more.append(("boxes", try JSONSerialization.data(withJSONObject: boxes))) }
    let answer = try editor("decisionSaved", more)
    if String(decoding: answer, as: UTF8.self) == "null" { return nil }
    guard let event = RawJSON.member("event", of: answer), let opens = (try Core.said(answer))["opens"] as? Int else { throw CoreError(try Core.said(answer)) }
    return (opens, try self.event(json: event).shown)
  }

  /// `decisionBadges`: the badge of each card with decisions.
  public struct DecisionBadge: Decodable, Sendable, Equatable {
    public let box: String
    public let count: Int
    public let says, about: String
  }

  public func decisionBadges() throws -> [DecisionBadge] {
    struct Read: Decodable { let badges: [DecisionBadge] }
    return try JSONDecoder().decode(Read.self, from: try editor("decisionBadges")).badges
  }

  /// `decisionsFile`: "Export as Markdown".
  public struct DecisionsFile: Decodable, Sendable, Equatable { public let name, text: String }

  public func decisionsFile() throws -> DecisionsFile {
    try JSONDecoder().decode(DecisionsFile.self, from: try editor("decisionsFile"))
  }
}
