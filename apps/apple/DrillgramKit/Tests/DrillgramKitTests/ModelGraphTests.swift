import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// The model as a graph (J98): what it draws is the core's (`session_editor`'s `modelGraph`), where
/// each node goes too (`graph_layout`, a seeded simulation): the same places every time, no box on
/// another, also for the example's boxes.
@Suite struct ModelGraphTests {
  @Test func theExampleIsLaidOutTheSameEveryTimeNoBoxOnAnother() async throws {
    let example = try Core.loadExample()
    let session = try await Session.open(example)
    let graph = try await session.modelGraph()
    #expect(graph.nodes.count == example.model.objects.count, "every box a node")
    let shop = try #require(graph.nodes.first { $0.name == "Web Shop" })
    #expect(shop.type == "Software system" && shop.width >= 96 && shop.height == 44, "\(shop)")
    #expect(graph.edges.contains { $0.type == "partOf" } && graph.edges.contains { $0.type == "connection" })
    #expect(graph.key.edges.contains { $0.type == "partOf" && $0.dashes != nil })
    let placed = try Core.graphLayout(graph.layout)
    #expect(placed.places.count == graph.nodes.count && placed.lines.count == graph.edges.count)
    #expect(try Core.graphLayout(graph.layout) == placed, "seeded: the same places")
    var boxes: [CGRect] = []
    for (node, at) in zip(graph.nodes, placed.places) {
      let (w, h) = (CGFloat(node.width), CGFloat(node.height))
      boxes.append(CGRect(x: at.x - w / 2, y: at.y - h / 2, width: w, height: h))
    }
    for (i, a) in boxes.enumerated() { for b in boxes[(i + 1)...] { #expect(!a.intersects(b), "\(a) on \(b)") } }
  }

  /// The graph's file (J98, `graphFile`): an SVG with each box where the layout put it, its title and
  /// key; JSON of the nodes and edges for a graph database; named after the workspace.
  @Test func theGraphIsSavedAsSVGAndJSON() async throws {
    let example = try Core.loadExample()
    let session = try await Session.open(example)
    try await session.name("Shop")
    let graph = try await session.modelGraph()
    let placed = try Core.graphLayout(graph.layout)
    let places = Dictionary(uniqueKeysWithValues: zip(graph.nodes.map(\.id), placed.places))
    let svg = try await session.graphFile(.svg, places: places)
    #expect(svg.name.hasSuffix(".svg") && svg.name.lowercased().contains("shop"), "\(svg.name)")
    #expect(svg.text.hasPrefix("<svg") && svg.text.contains("Web Shop"))
    let json = try await session.graphFile(.json)
    #expect(json.name.hasSuffix(".json"), "\(json.name)")
    let read = try #require(try JSONSerialization.jsonObject(with: Data(json.text.utf8)) as? [String: Any])
    #expect((read["nodes"] as? [Any])?.count == example.model.objects.count, "\(read.keys)")
    #expect(read["edges"] != nil)
  }
}
