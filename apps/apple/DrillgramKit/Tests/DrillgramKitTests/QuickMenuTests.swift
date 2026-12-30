import Foundation
import Testing
@testable import DrillgramKit

/// The quick menu (J34): what it offers is the core's (`quickMenu`).
@Suite struct QuickMenuTests {
  let given: @Sendable () -> Data? = { library.catalogue() }
  func session(locked: Bool = false) async throws -> Session {
    let session = try await Session.open(try Core.loadExample())
    _ = try await session.lock(locked)
    return session
  }

  /// On the empty canvas with nothing picked: the plain box, then "Add existing object".
  @Test func theEmptyCanvasOffersTheBoxAndWhatExists() async throws {
    let items = try await session().quickMenu(appIcons: given)
    #expect(items.map(\.key) == ["0", "existing"])
    #expect(items[0].says == "Add box" && items[0].shape?.add != nil)
    #expect(items[1].says == "Add existing object")
  }

  /// The shapes picked last, the latest first; one of a language as that ("Rust trait").
  @Test func theShapesPickedLastAreOffered() async throws {
    let session = try await session()
    let shapes = try await session.shapeMenu(recent: [], here: [], appIcons: given)
    let c4 = try #require(shapes.libraries.first { $0.shapes.contains { $0.label == "Person" } })
    let items = try await session.quickMenu(recent: [.init(library: c4.name, label: "Person"), .init(library: c4.name, label: "Container")], appIcons: given)
    #expect(items.map(\.says).prefix(2) == ["Add person", "Add container"], "\(items.map(\.says))")
    #expect(items.first?.shape?.library == c4.name)
  }

  /// On a card: Edit, Icons, Connect to… and Delete (destructive); locked, nothing on the canvas and
  /// on a card that opens nothing but Open.
  @Test func aCardsRingAndLocked() async throws {
    let open = try await session()
    let customer = try await open.quickMenu(card: "Customer")
    #expect(customer.map(\.key) == ["edit", "icons", "connect", "delete"], "\(customer.map(\.key))")
    #expect(customer.last?.destructive == true)
    let webShop = try await open.quickMenu(card: "WebShop")
    #expect(webShop.first?.key == "open")
    let locked = try await session(locked: true)
    #expect(try await locked.quickMenu().isEmpty)
    #expect(try await locked.quickMenu(card: "WebShop").map(\.key) == ["open"])
  }

  @Test func aPickComesFirstAndTheOthersAfterIt() {
    let a = Session.Picked(library: "C4", label: "Person"), b = Session.Picked(library: "C4", label: "Container")
    #expect(Session.picked(b, after: [a, b]) == [b, a])
  }
}
