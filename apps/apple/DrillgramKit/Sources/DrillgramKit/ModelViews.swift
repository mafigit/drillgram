import Foundation

/// "Model views" (J98, J88, J144), as the core says them (`session_editor`'s `modelViews`,
/// `modelTree`, `dependencyMatrix`, `requirements`, `boxShownAt`; docs/agents/core.md "Model views").
extension Session {
  /// The menu: its entries in their order, each with what a press `opens` ("dialog", "panel", "form").
  public struct ModelViews: Decodable, Sendable, Equatable {
    public let title, about: String
    public let on: Bool
    public let entries: [Entry]

    public struct Entry: Decodable, Sendable, Equatable, Identifiable {
      public let key, says, opens: String
      public let open, marked, apart: Bool?
      public var id: String { key }
    }
  }

  /// `tags`, `decisions`: whether those panels are open.
  public func modelViews(tags: Bool = false, decisions: Bool = false) throws -> ModelViews {
    try JSONDecoder().decode(ModelViews.self, from: try editor("modelViews", [("tags", Data(String(tags).utf8)), ("decisions", Data(String(decisions).utf8))]))
  }

  /// The boxes as they stand in each other (`treeShown`); `none` where no line is left.
  public struct ModelTree: Decodable, Sendable, Equatable {
    public let title, about: String
    public let filter: Filter
    public let lines: [Line]
    public let none: String?

    public struct Filter: Decodable, Sendable, Equatable {
      public let says, placeholder: String
    }

    public struct Line: Decodable, Sendable, Equatable, Identifiable {
      public let key, id, name, type, says, about: String
      public let deployed: Bool
      public let children: [Line]
      /// Its key: a box deployed in a node stands there beside where it stands as itself.
      public var lineID: String { key }
    }
  }

  public func modelTree(filter: String = "") throws -> ModelTree {
    try JSONDecoder().decode(ModelTree.self, from: try editor("modelTree", [("filter", Core.text(filter))]))
  }

  /// The dependency matrix of the box the open view is of, or of the Overview (`matrixShown`): the
  /// cells that are not empty, by the place of their `column`.
  public struct Matrix: Decodable, Sendable, Equatable {
    public let title, about, hides: String
    public let columns: [Box]
    public let rows: [Row]
    public let none: String?

    public struct Box: Decodable, Sendable, Equatable, Identifiable {
      public let id, name: String
    }

    public struct Row: Decodable, Sendable, Equatable, Identifiable {
      public let id, name: String
      /// Its own column, where it is one.
      public let own: Int?
      public let cells: [Cell]
    }

    /// What a press on it lists: `title` and the connections' `lines`.
    public struct Cell: Decodable, Sendable, Equatable {
      public let column, count: Int
      public let to, says, title: String
      public let lines: [String]
    }
  }

  public func dependencyMatrix(hideEmpty: Bool = false) throws -> Matrix {
    try JSONDecoder().decode(Matrix.self, from: try editor("dependencyMatrix", [("hideEmpty", Data(String(hideEmpty).utf8))]))
  }

  /// SysML's grid of requirements (`requirementsShown`), an owner before what is nested in it (`depth`).
  public struct Requirements: Decodable, Sendable, Equatable {
    public let title, about: String
    public let columns: [String]
    public let rows: [Row]
    public let none: String?

    public struct Row: Decodable, Sendable, Equatable, Identifiable {
      public let id, shortName, name, text, satisfiedBy, verifiedBy, about: String
      public let depth: Int
    }
  }

  public func requirements() throws -> Requirements {
    try JSONDecoder().decode(Requirements.self, from: try editor("requirements"))
  }

  /// Where a box pressed in the tree, the graph or the grid opens: the `view`, its `card` selected.
  public struct ShownAt: Decodable, Sendable, Equatable {
    public let view, card: String
  }

  /// `nil` for no such box.
  public func boxShownAt(_ box: String) throws -> ShownAt? {
    try JSONDecoder().decode(ShownAt?.self, from: try editor("boxShownAt", [("box", Core.text(box))]))
  }
}
