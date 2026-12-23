import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// The picture the core keeps of a session's view for the live canvas (`LivePicture`): kept and
/// painted from its pieces, kept up by what a change says, freed with the view and the session.
@Suite(.serialized) struct LivePictureTests {
  @Test func theOpenViewIsKeptAndPaintedFromItsPieces() async throws {
    let session = try await Session.open(Core.loadExample())
    let kept = try await session.keepPicture()
    #expect(kept.anew && kept.gone.isEmpty && kept.put.count > 10, "all of it is new")
    let all = try await session.pieces(faces: faces)
    #expect(all.level == "full")
    #expect(Set(all.pieces.map(\.id)) == Set(kept.put.map(\.id)), "a piece for each that was put")
    let customer = try #require(all.pieces.first { $0.thing == "Customer" && $0.of == "card" })
    #expect(!customer.nodes.isEmpty && customer.name == "Customer")
  }

  @Test func aChangeSaysOnlyThePiecesItChanged() async throws {
    let session = try await Session.open(Core.loadExample())
    let first = try await session.keepPicture()
    _ = try await session.change("edit_box", Arguments(["box_id": "Customer", "name": "Shopper"]))
    let after = try await session.keepPicture()
    #expect(!after.anew && after.handle == first.handle, "the same picture, kept up")
    #expect(!after.put.isEmpty && after.put.count < first.put.count / 2, "only what changed: \(after.put.count) of \(first.put.count)")
    let changed = try await session.pieces(ids: after.put.map(\.id), faces: faces)
    #expect(changed.pieces.contains { $0.thing == "Customer" && $0.name == "Shopper" })
  }

  @Test func anotherViewIsKeptAnewAndTheOldOneFreed() async throws {
    let before = try await Session.picturesKept()
    let session = try await Session.open(Core.loadExample())
    _ = try await session.keepPicture()
    #expect(try await Session.picturesKept() == before + 1)
    _ = try await session.open(inside: "WebShop")
    let inside = try await session.keepPicture()
    #expect(inside.anew, "another view: all of it new")
    #expect(try await Session.picturesKept() == before + 1, "the Overview's picture freed")
  }

  @Test func aSessionLetGoOfFreesItsPicture() async throws {
    let before = try await Session.picturesKept()
    do {
      let session = try await Session.open(Core.loadExample())
      _ = try await session.keepPicture()
      #expect(try await Session.picturesKept() == before + 1)
    }
    #expect(try await Session.picturesKept() == before, "none left")
  }

  @Test func aPressTakesWhatLiesThere() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.keepPicture()
    let customer = try #require(try await session.pieces(faces: faces).pieces.first { $0.thing == "Customer" && $0.of == "card" })
    let card = try #require(customer.rect)
    let taken = try await session.hit(at: CGPoint(x: card.midX, y: card.midY), zoom: 1, finger: true)
    #expect(taken.hit?.thing == "Customer" && taken.hit?.of == "card")
    #expect(try await session.hit(at: CGPoint(x: -5000, y: -5000), zoom: 1, finger: true).hit == nil, "the empty canvas takes nothing")
  }
}
