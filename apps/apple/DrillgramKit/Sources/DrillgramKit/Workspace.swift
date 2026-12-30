import CoreGraphics
import Foundation

/// A workspace as the core writes it. `json` is the whole of it, kept as written, and the only
/// thing given back to the core; the fields are what the apps read of it so far.
public struct Workspace: Equatable, Sendable {
  public let json: Data
  public let model: Model
  public let views: [View]
  /// Its groups of tags (J12).
  public let tags: [TagGroup]

  public init(json: Data) throws {
    let read = try JSONDecoder().decode(Read.self, from: json)
    self.json = Data(json)
    self.model = read.model
    self.views = read.views
    self.tags = read.tags ?? []
  }

  /// What a new workspace is (`emptyWorkspace` in packages/model).
  public static func empty() throws -> Workspace {
    try Workspace(json: Data(#"{"model":{"objects":[],"connections":[]},"views":[{"id":"landscape","positions":{},"connections":[]}]}"#.utf8))
  }

  public static func == (a: Workspace, b: Workspace) -> Bool { a.json == b.json }

  private struct Read: Decodable { let model: Model; let views: [View]; let tags: [TagGroup]? }

  /// A group of tags and its tags (`TagGroup` in packages/model).
  public struct TagGroup: Codable, Sendable, Equatable {
    public let id: String
    public let name: String
    public let tags: [Tag]
  }

  public struct Tag: Codable, Sendable, Equatable {
    public let id: String
    public let name: String
  }

  public struct Model: Decodable, Sendable {
    public let objects: [Box]
    public let connections: [Connection]
  }

  public struct Box: Decodable, Sendable {
    public let id: String
    public let kind: String
    public let name: String
    public let technology: String?
    public let description: String?
    public let external: Bool?
    public let shape: String?
    /// Its colour (`fill`), one of the core's names.
    public let fill: String?
    /// The ids of its tags.
    public let tags: [String]?
    /// The workspaces it was gathered from (J99): its name, description and technology are theirs.
    public let sources: [Source]?
    /// A table's columns (J56).
    public let columns: [DatabaseColumn]?

    /// "From Shop and Billing", as the web's `linkedFrom` says it; nil for a box of its own.
    public var linkedFrom: String? {
      var names: [String] = []
      for source in sources ?? [] where !names.contains(source.workspaceName) { names.append(source.workspaceName) }
      guard let last = names.last else { return nil }
      return names.count == 1 ? last : "\(names.dropLast().joined(separator: ", ")) and \(last)"
    }
  }

  public struct Source: Decodable, Sendable {
    public let workspaceName: String
  }

  /// How many boxes have a tag (the web's `taggedWith`).
  public func boxes(taggedWith tag: String) -> Int { model.objects.filter { $0.tags?.contains(tag) == true }.count }

  public struct Connection: Decodable, Sendable {
    public let id: String
    public let from: String
    public let to: String
    public let label: String?
    public let technology: String?
    /// One of the line colours (`LINE_COLOURS`), none for the theme's ink.
    public let colour: String?
    /// `dashed` or `dotted`, none for solid.
    public let line: String?
  }

  public struct View: Decodable, Sendable {
    public let id: String
    public let name: String?
    /// The box it looks into, for a view inside one.
    public let scope: String?
    public let positions: [String: CGPoint]
    public let sizes: [String: CGSize]
    public let connections: [String]
    /// Its frames (J52): each a name and the cards it holds.
    public let groups: [Group]
    /// The sticky notes stuck on cards, by note (J69).
    public let attached: [String: String]
    /// The boxes it leaves off (J94), which it no longer brings.
    public let leftOff: [String]

    public struct Group: Decodable, Sendable, Equatable {
      public let id: String
      public let name: String
      /// What it is: "Deployment Node: Azure App Service".
      public let type: String?
      public let members: [String]
      /// The frame it stands in (J79), its cloud's style (J77), its colour and how strongly that
      /// fills it, in hundredths (J86).
      public var parent: String? = nil
      public var style: String? = nil
      public var colour: String? = nil
      public var opacity: Double? = nil
    }

    /// A frame and those that stand in it, at any depth, in the view's order (`framesWithin`).
    public func frames(within id: String) -> [String] {
      var found: Set<String> = [id]
      var more = true
      while more {
        more = false
        for group in groups where group.parent.map(found.contains) == true && !found.contains(group.id) {
          found.insert(group.id)
          more = true
        }
      }
      return groups.map(\.id).filter(found.contains)
    }

    /// The cards in a frame: its own and those of the frames in it (`cardsWithin`).
    public func cards(inFrame id: String) -> [String] {
      let frames = Set(frames(within: id))
      return groups.filter { frames.contains($0.id) }.flatMap(\.members)
    }

    /// The frames a frame can be put in: every other one but those in it.
    public func frames(outside id: String) -> [Group] {
      let within = Set(frames(within: id))
      return groups.filter { !within.contains($0.id) }
    }

    /// A SysML view's own (J147): its filters and viewpoints, as written after `filter` and in its body.
    public struct Sysml: Decodable, Sendable, Equatable {
      public let filters: [String]?
      public let viewpoints: [String]?
      /// Its doc comment and its aliases, as written after `alias` ("Loud for Car::horn").
      public let doc: String?
      public let aliases: [String]?
    }
    /// None on a view that is no SysML view.
    public let sysml: Sysml?
    /// A flow's style (J97): "sequence", or none for collaboration, as the workspace keeps it.
    public let flowStyle: String?

    enum Keys: String, CodingKey { case id, name, scope, positions, sizes, connections, groups, attached, leftOff, sysml, flow }
    struct FlowKept: Decodable { let style: String? }
    struct XY: Decodable { let x: CGFloat; let y: CGFloat }
    struct WH: Decodable { let width: CGFloat; let height: CGFloat }

    public init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: Keys.self)
      id = try c.decode(String.self, forKey: .id)
      name = try c.decodeIfPresent(String.self, forKey: .name)
      scope = try? c.decodeIfPresent(String.self, forKey: .scope)
      positions = try c.decodeIfPresent([String: XY].self, forKey: .positions)?.mapValues { CGPoint(x: $0.x, y: $0.y) } ?? [:]
      sizes = try c.decodeIfPresent([String: WH].self, forKey: .sizes)?.mapValues { CGSize(width: $0.width, height: $0.height) } ?? [:]
      connections = (try? c.decodeIfPresent([String].self, forKey: .connections)) ?? []
      groups = (try? c.decodeIfPresent([Group].self, forKey: .groups)) ?? []
      attached = (try? c.decodeIfPresent([String: String].self, forKey: .attached)) ?? [:]
      leftOff = (try? c.decodeIfPresent([String].self, forKey: .leftOff)) ?? []
      sysml = try? c.decodeIfPresent(Sysml.self, forKey: .sysml)
      flowStyle = (try? c.decodeIfPresent(FlowKept.self, forKey: .flow))??.style
    }
  }
}
