import Foundation

/// Hints (J87, `check_diagram`): what breaks a rule of the notation the workspace's shapes come from,
/// in the core's words; the rule sets it uses, each on or off. Ignored hints and rule sets switched
/// off the core leaves out itself.
extension Session {
  public struct Hints: Decodable, Sendable, Equatable {
    public struct RuleSet: Decodable, Sendable, Equatable, Identifiable {
      public let id, name: String
      public let on: Bool
    }
    public struct Hint: Decodable, Sendable, Equatable, Identifiable {
      public let rule, ruleSet, severity, message: String
      /// What it is about: a box, else a line; and the view it was found on, where one is said.
      public let box, line, view: String?
      /// One rule can say two things of one element: the words too.
      public var id: String { "\(rule) \(box ?? line ?? "") \(view ?? "") \(message)" }
      public var warning: Bool { severity == "warning" }
      enum CodingKeys: String, CodingKey {
        case rule, severity, message
        case ruleSet = "rule_set", box = "box_id", line = "relationship_id", view = "view_id"
      }
    }
    public let ruleSets: [RuleSet]
    public let hints: [Hint]
    enum CodingKeys: String, CodingKey { case ruleSets = "rule_sets", hints }
  }

  /// None where the core cannot check this workspace yet (`{unported}`, past OCL's limits).
  public func hints() throws -> Hints? {
    do { return try JSONDecoder().decode(Hints.self, from: try tool("check_diagram", [:])) } catch CoreError.unported { return nil }
  }
}
