import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// What the canvas paints (`LiveCanvas`): the kept picture's pieces from back to front, kept up by
/// what each change says. Kept up so, it is the picture as the core draws it anew, piece by piece
/// and in order, after each change of a series.
@Suite(.serialized) struct LiveCanvasTests {
  /// The canvas of all the pieces, asked for anew.
  func fresh(_ session: Session) async throws -> LiveCanvas {
    LiveCanvas(near: try await session.pieces(faces: faces, icons: library).pieces, far: try await session.pieces(zoom: LiveCanvas.farOut, faces: faces, icons: library).pieces)
  }

  /// A canvas kept up by the core's change and the pieces it put, and one of all the pieces anew.
  func both(_ session: Session, after canvas: LiveCanvas) async throws -> (kept: LiveCanvas, anew: LiveCanvas) {
    let change = try await session.keepPicture()
    let put = try await session.pieces(ids: change.put.map(\.id), faces: faces, icons: library)
    let far = try await session.pieces(ids: change.put.map(\.id), zoom: LiveCanvas.farOut, faces: faces, icons: library)
    let kept = canvas.applying(change, near: put.pieces, far: far.pieces)
    let anew = try await fresh(session)
    return (kept, anew)
  }

  @Test func keptUpByEachChangeItIsThePictureDrawnAnew() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.keepPicture()
    var canvas = try await fresh(session)
    let changes: [(String, [String: Any])] = [
      ("edit_box", ["box_id": "Customer", "name": "Shopper"]),
      ("move_boxes", ["moves": [["box_id": "AdNetwork", "x": 40, "y": 40]]]),
      ("add_box", ["name": "Gift Cards", "kind": "softwareSystem"]),
      ("add_relationship", ["from": "Customer", "to": "AdNetwork", "label": "Sees adverts from"]),
      ("group_boxes", ["box_ids": ["Customer", "SupportAgent"], "name": "Front"]),
      ("add_box", ["name": "Sticky note", "kind": "box", "shape": "stickyNote", "description": "Ask legal"]),
      ("delete_boxes", ["box_ids": ["TaxService"]]),
      ("set_box_color", ["box_id": "Payments", "color": "blue"]),
    ]
    for (tool, arguments) in changes {
      _ = try await session.change(tool, Arguments(arguments))
      let (kept, anew) = try await both(session, after: canvas)
      #expect(kept.pieces.map(\.id) == anew.pieces.map(\.id), "after \(tool): the same pieces in the same order")
      #expect(kept.pieces.map(\.box) == anew.pieces.map(\.box), "after \(tool): each where it is drawn")
      #expect(kept.bounds == anew.bounds)
      #expect(kept.far?.map(\.id) == anew.far?.map(\.id), "after \(tool): far out the same")
      canvas = kept
    }
    // Undone, the picture is as it was before the last change.
    _ = try await session.undo()
    let (kept, anew) = try await both(session, after: canvas)
    #expect(kept.pieces.map(\.id) == anew.pieces.map(\.id), "after an undo")
  }

  /// The session keeps its canvas up itself: changes made before the canvas is asked for again
  /// are all in it, and another view is drawn anew.
  @Test func theSessionKeepsItsCanvasUp() async throws {
    let session = try await Session.open(Core.loadExample())
    let first = try await session.liveCanvas(faces: faces, icons: library)
    #expect(first.view == "landscape")
    _ = try await session.change("edit_box", Arguments(["box_id": "Customer", "name": "Shopper"]))
    _ = try await session.change("delete_boxes", Arguments(["box_ids": ["TaxService"]]))
    let kept = try await session.liveCanvas(faces: faces, icons: library).canvas
    let anew = try await fresh(session)
    #expect(kept.pieces.map(\.id) == anew.pieces.map(\.id))
    #expect(kept.pieces.map(\.box) == anew.pieces.map(\.box))
    #expect(kept.pieces.contains { $0.name == "Shopper" })
    _ = try await session.open(inside: "WebShop")
    let there = try await session.liveCanvas(faces: faces, icons: library)
    #expect(there.view == "inside-WebShop")
    let inside = try await fresh(session)
    #expect(there.canvas.pieces.map(\.id) == inside.pieces.map(\.id), "another view: drawn anew")
  }

  /// The icons a card shows are in the canvas, as the session is told which there are pictures
  /// of, and stay after a change. One the app has no picture of is none.
  @Test func aCardsIconsAreInTheCanvas() async throws {
    func icons(_ canvas: LiveCanvas, of thing: String) -> Int {
      func count(_ nodes: [Picture.Node]) -> Int {
        nodes.reduce(0) { if case .image = $1 { $0 + 1 } else if case .group(_, _, let inner, _) = $1 { $0 + count(inner) } else { $0 } }
      }
      return canvas.pieces.filter { $0.thing == thing }.map { count($0.nodes) }.reduce(0, +)
    }
    let session = try await Session.open(IconTests.workspace)
    let canvas = try await session.liveCanvas(faces: faces, icons: library).canvas
    #expect(icons(canvas, of: "Shop") == 3, "aws-amazon-api-gateway, postgresql, acme:crate")
    #expect(icons(canvas, of: "Coin") == 0, "bitcoin: the app has no picture of it")
    _ = try await session.change("edit_box", Arguments(["box_id": "Shop", "name": "Shop and more"]))
    let later = try await session.liveCanvas(faces: faces, icons: library).canvas
    #expect(icons(later, of: "Shop") == 3)
  }

  /// A view opens with the level of detail it is seen at, fitted in the room it has, and no more:
  /// the Overview is far out in a phone's room and close in a large one. A zoom to the other level
  /// asks for it, and from then on a change keeps both up.
  @Test func aViewOpensWithTheLevelItIsSeenAtAndTakesTheOtherWhenAZoomAsks() async throws {
    let phone = try await Session.open(Core.loadExample())
    let small = try await phone.liveCanvas(fitting: CGSize(width: 390, height: 600), faces: faces, icons: library).canvas
    #expect(small.has(.far) && !small.has(.near))
    let wall = try await Session.open(Core.loadExample())
    let large = try await wall.liveCanvas(fitting: CGSize(width: 6000, height: 4000), faces: faces, icons: library).canvas
    #expect(large.has(.near) && !large.has(.far))
    #expect(small.bounds == large.bounds, "the same room at either level")
    let both = try await phone.liveCanvas(zoom: 1, faces: faces, icons: library).canvas
    #expect(both.has(.near) && both.has(.far))
    _ = try await phone.change("edit_box", Arguments(["box_id": "Customer", "name": "Shopper"]))
    let kept = try await phone.liveCanvas(faces: faces, icons: library).canvas
    let anew = try await fresh(phone)
    #expect(kept.near?.map(\.id) == anew.near?.map(\.id))
    #expect(kept.far?.map(\.id) == anew.far?.map(\.id))
    #expect(kept.near?.contains { $0.name == "Shopper" } == true && kept.far?.contains { $0.name == "Shopper" } == true)
  }

  /// The pieces that paint in a part of the view, from back to front: a tile paints only those.
  @Test func aTilePaintsThePiecesInIt() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.keepPicture()
    let canvas = try await fresh(session)
    let customer = try #require(canvas.pieces.first { $0.thing == "Customer" && $0.of == "card" })
    let tile = try #require(customer.rect).insetBy(dx: 10, dy: 10)
    let painted = canvas.pieces(in: tile).map(\.id)
    #expect(painted.contains(customer.id))
    #expect(painted.count < canvas.pieces.count / 4, "a few of them")
    let order = canvas.pieces.map(\.id)
    #expect(painted == order.filter(painted.contains), "back to front")
    #expect(canvas.bounds.contains(customer.box))
  }
}
