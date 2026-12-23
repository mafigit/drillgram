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

  /// The pieces are read by `JSONSerialization` for speed: every item of every view of the example,
  /// at both levels and with a group, a sticky note and icons, the same as `JSONDecoder` reads it.
  @Test func thePiecesAreReadAsTheDecoderReadsThem() async throws {
    let session = try await Session.open(IconTests.workspace)
    let example = try await Session.open(Core.loadExample())
    _ = try await example.change("group_boxes", Arguments(["box_ids": ["Customer", "SupportAgent"], "name": "Front"]))
    _ = try await example.change("add_box", Arguments(["name": "Sticky note", "kind": "box", "shape": "stickyNote", "description": "Ask legal\twith  two spaces"]))
    struct Decoded: Decodable { struct Piece: Decodable { let id: String; let items: [Picture.Item] }; let pieces: [Piece] }
    var compared = 0
    func count(_ items: [Picture.Item]) -> Int { items.reduce(items.count) { $0 + count($1.items ?? []) } }
    for (one, views) in [(session, [nil]), (example, [nil, "WebShop", "ShopAPI"])] as [(Session, [String?])] {
      for view in views {
        if let view { _ = try await one.open(inside: view) }
        _ = try await one.keepPicture(icons: library)
        for zoom in [nil, LiveCanvas.farOut] as [Double?] {
          let answer = try await one.piecesAnswer(zoom: zoom)
          let decoded = try JSONDecoder().decode(Decoded.self, from: answer)
          let read = try #require(Session.RawPieces(json: answer))
          #expect(read.pieces.map(\.id) == decoded.pieces.map(\.id))
          for (a, b) in zip(read.pieces, decoded.pieces) { #expect(a.items == b.items, "\(a.id)"); compared += count(a.items) }
        }
      }
    }
    #expect(compared > 1000)
    // And an item with every key the core writes, one of each kind of paint, and a null.
    let every = ##"{"type":"group","x":1,"y":2,"width":3,"height":4,"r":5,"cx":6,"cy":7,"x1":8,"y1":9,"x2":10,"y2":11,"d":"M0 0h1","at":{"x":12,"y":13},"end":{"head":"open","paint":{"line":"red"}},"text":"T","font":{"family":"mono","size":14,"weight":500},"anchor":"middle","middle":true,"italic":true,"underline":false,"letterSpacing":0.5,"keepSpaces":true,"strokeUnder":true,"name":"N","scale":1.5,"icon":"postgresql","fill":{"fill":"blue"},"fillOpacity":0.035,"stroke":"none","strokeOpacity":0.5,"strokeWidth":2,"dash":"4 2","cap":"round","join":"bevel","opacity":0.75,"tile":{"pad":2,"r":6},"data":{"key-sign":"x"},"part":"title","title":"t","clip":null,"items":[{"type":"rect","fill":{"token":"card"},"stroke":{"colour":"#123456"}}]}"##
    let item = try JSONDecoder().decode(Picture.Item.self, from: Data(every.utf8))
    let dictionary = try #require(try JSONSerialization.jsonObject(with: Data(every.utf8)) as? NSDictionary)
    #expect(Picture.Item(json: dictionary) == item)
    #expect(item.strokeUnder == true && item.tile != nil && item.items?.first?.stroke == .colour("#123456"))
  }

  /// Cards held (`held`): their pieces as far as the hand went, their lines laid anew to where
  /// they are and painted, what was there before named; the kept picture staying as it was.
  @Test func aCardHeldIsPaintedWhereTheHandHasItWithItsLines() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.keepPicture(icons: library)
    let all = try await session.pieces(faces: faces, icons: library).pieces
    let customer = try #require(all.first { $0.thing == "Customer" && $0.of == "card" })
    let at = try #require(customer.rect).origin
    let hand = Session.Held.Card(card: "Customer", at: Session.Point(x: at.x + 300, y: at.y + 120))
    let held = try await session.heldPicture(cards: [hand], zoom: 1, faces: faces, icons: library)
    let moved = try #require(held.moved.first { $0.id == customer.id })
    #expect(moved.by == CGSize(width: 300, height: 120))
    let line = try #require(all.first { $0.thing == "c1" && $0.of == "line" })
    #expect(held.put.contains { $0.id == line.id }, "Customer's line to the Support Desk laid anew")
    #expect(held.pieces.contains { $0.id == line.id && !$0.nodes.isEmpty }, "and painted")
    let after = try await session.keepPicture(icons: library)
    #expect(after.put.isEmpty && after.gone.isEmpty, "the kept picture as it was")
  }
}
