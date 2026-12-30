import Foundation

/// The panel of the hints (J87, `session_editor`'s `hints`, the web's hintMenu): what breaks a rule
/// of the notation the workspace's shapes come from, in the core's words; the rule sets it uses,
/// each with its switch; what a press on a hint does, its form and "Ignore here". A switch and
/// "Ignore here" carry the event `session_event` takes; locked, the core offers neither.
extension Session {
  public struct Hints: Decodable, Sendable, Equatable {
    /// What changes something, in the core's words, and its event where one is offered.
    public struct Offer: Decodable, Sendable, Equatable {
      public let says, about: String
      public let event: RawObject?
    }
    public struct RuleSet: Decodable, Sendable, Equatable, Identifiable {
      public let id, name: String
      public let on: Bool
      public let says, about: String
      /// None while the session is locked.
      public let event: RawObject?
    }
    public struct Hint: Decodable, Sendable, Equatable, Identifiable {
      public struct Element: Decodable, Sendable, Equatable { public let kind, id: String }
      public let rule, ruleSet, severity, message: String
      public let element: Element
      /// The view it was found on, where it is about a place.
      public let view: String?
      /// What a press does.
      public let go: String
      public let edit, ignore: Offer?
      public var box: String? { element.kind == "object" ? element.id : nil }
      public var line: String? { element.kind == "connection" ? element.id : nil }
      /// One rule can say two things of one element: the words too.
      public var id: String { "\(rule) \(element.id) \(view ?? "") \(message)" }
      public var warning: Bool { severity == "warning" }
    }
    public let title, says, count: String
    public let ruleSets: [RuleSet]
    public let hints: [Hint]
    /// What is said without any hint.
    public let none: String?
  }

  /// None where the core cannot check this workspace yet (`{unported}`, past OCL's limits).
  public func hints() throws -> Hints? {
    do { return try JSONDecoder().decode(Hints.self, from: try editor("hints")) } catch CoreError.unported { return nil }
  }
}
