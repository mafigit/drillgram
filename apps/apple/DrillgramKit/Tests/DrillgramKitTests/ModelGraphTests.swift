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
}
