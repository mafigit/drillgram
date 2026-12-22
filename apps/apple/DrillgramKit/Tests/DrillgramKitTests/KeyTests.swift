import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// The key of the view open, as the core gives it (`read_diagram`'s `key`), each entry with its
/// sign as the core's display list draws it.
@Suite struct KeyTests {
  @Test func theKeyOfTheOverviewIsTheCores() async throws {
    let session = try await Session.open(Core.loadExample())
    let key = try await session.key()
    #expect(key.map(\.label) == ["Person", "Software System", "External: not ours", "Relationship", "Relationship of their parts, one level down"])
    #expect(key.first?.id == "kind:person")
  }

  @Test func theKeyIsTheViewOpensAndThroughTheLens() async throws {
    let ws = try LensTests.tagged()
    let session = try await Session.open(ws)
    _ = try await session.open(inside: "WebShop")
    #expect(try await session.key().contains { $0.label == "Container" })
    _ = try await session.open(view: "landscape")
    _ = try await session.set(Lens(perspective: ws.tags.first?.id))
    let labels = try await session.key().map(\.label)
    #expect(labels.contains("Perspective: Team"))
    #expect(labels.contains("Shop") && labels.contains("Logistics"))
  }

  @Test func aMeaningGivenInTheWorkspaceIsSaid() async throws {
    let ws = try Core.apply(.init(type: "keyMeaningSet", fields: ["entry": "kind:person", "meaning": "Somebody who uses the shop"]), to: Core.loadExample())
    let key = try await Session.open(ws).key()
    #expect(key.first { $0.id == "kind:person" }?.meaning == "Somebody who uses the shop")
  }

  @Test func everyEntryHasItsSignAsTheDisplayListDrawsIt() async throws {
    let ws = try Core.loadExample()
    let picture = try Picture.of(workspace: ws, view: "landscape", faces: faces)
    for entry in try await Session.open(ws).key() {
      let sign = try #require(picture.sign(of: entry.id), "a sign for \(entry.id)")
      #expect(sign.width > 0 && sign.height > 0 && sign.width <= 40, "\(entry.id): \(sign.width) × \(sign.height)")
      let surface = Recording()
      Painter.paint(sign, on: surface, visible: CGRect(x: 0, y: 0, width: sign.width, height: sign.height), scale: 2)
      #expect(!surface.calls.isEmpty, "\(entry.id) draws something")
    }
    #expect(picture.sign(of: "none") == nil)
  }
}
