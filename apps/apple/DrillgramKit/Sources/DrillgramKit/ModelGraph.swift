import CoreGraphics
import Foundation

/// The whole model as a graph (J98, `session_editor`'s `modelGraph`, the web's graphDrawn): each box
/// a node with its type as its card says it and its size, each connection, part and deployment an
/// edge with what it says, the key, and what `graph_layout` is asked. The same on every view.
public struct ModelGraph: Decodable, Sendable {
  public struct Node: Decodable, Sendable, Equatable, Identifiable {
    public let id, name, kind, type: String
    public let technology, description, parent: String?
    public let external: Bool?
    public let width, height: Double
  }
  public struct Edge: Decodable, Sendable, Equatable {
    /// "connection", "partOf", "deployedIn".
    public let type, from, to, says: String
    public let id: String?
  }
  public struct Key: Decodable, Sendable, Equatable {
    public struct Kind: Decodable, Sendable, Equatable { public let kind: String; public let label: String? }
    public struct Look: Decodable, Sendable, Equatable {
      public let type, label: String
      public let width: Double
      /// As SVG's stroke-dasharray says it: "2 3".
      public let dashes: String?
      /// The dashes as lengths, for a line drawn with them.
      public var pattern: [CGFloat] { (dashes ?? "").split(separator: " ").compactMap { Double($0).map { CGFloat($0) } } }
    }
    public let kinds: [Kind]
    public let edges: [Look]
  }
  public let nodes: [Node]
  public let edges: [Edge]
  public let key: Key
  /// What `graph_layout` is asked, passed on whole.
  public let layout: RawObject

  /// Where `graph_layout` puts them: the middle of each node, in the order of `nodes`; the ends of
  /// each edge on the outlines of its boxes, in the order of `edges`, none for one to no node.
  public struct Placed: Sendable, Equatable {
    public struct Line: Decodable, Sendable, Equatable { public let x1, y1, x2, y2: Double }
    public let places: [CGPoint]
    public let lines: [Line?]
  }
}

extension Session {
  public func modelGraph() throws -> ModelGraph {
    let answer = try Core.measured("session_editor", [it, ("do", Core.text("modelGraph"))], measure: Core.measuredWith(Faces.bundled))
    if let said = try? Core.said(answer), said["nodes"] == nil { throw CoreError(said) }
    return try JSONDecoder().decode(ModelGraph.self, from: answer)
  }
}

extension Session {
  /// What the graph's file is written as (J98, `graphFile`): an SVG drawing, PNG (that drawing for
  /// the client to paint), or JSON for a graph database.
  public enum GraphFormat: String, Sendable { case svg, png, json }

  /// The graph's file, named after the workspace: `places` the middle of each box as `graph_layout`
  /// gave it, by its id; a box without one is left out with its lines. JSON asks no places.
  public func graphFile(_ format: GraphFormat, places: [String: CGPoint] = [:]) throws -> (name: String, text: String) {
    var asked: [(String, Data)] = [it, ("do", Core.text("graphFile")), ("format", Core.text(format.rawValue))]
    if !places.isEmpty {
      let given = places.mapValues { ["x": Double($0.x), "y": Double($0.y)] }
      asked.append(("places", try JSONSerialization.data(withJSONObject: given)))
    }
    let answer = try Core.measured("session_editor", asked, measure: Core.measuredWith(Faces.bundled))
    struct File: Decodable { let name, text: String }
    guard let file = try? JSONDecoder().decode(File.self, from: answer) else { throw CoreError(try Core.said(answer)) }
    return (file.name, file.text)
  }
}

extension Core {
  /// `graph_layout`: no session; its time grows with the square of the nodes, so it is asked off the
  /// thread the canvas is on.
  public static func graphLayout(_ layout: RawObject) throws -> ModelGraph.Placed {
    struct Point: Decodable { let x, y: Double }
    struct Read: Decodable { let places: [Point]; let lines: [ModelGraph.Placed.Line?] }
    let answer = ask("graph_layout", layout.json)
    guard let read = try? JSONDecoder().decode(Read.self, from: answer) else { throw CoreError(try said(answer)) }
    return ModelGraph.Placed(places: read.places.map { CGPoint(x: $0.x, y: $0.y) }, lines: read.lines)
  }
}
