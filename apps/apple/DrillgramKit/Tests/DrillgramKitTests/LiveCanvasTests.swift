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
    #expect(!small.roomsSaid && !large.roomsSaid, "a view opened is painted before its rooms are asked")
    #expect(small.bounds == large.bounds, "the same room at either level")
    // Asked again, each says the room its pieces take at any zoom: still the same at either level,
    // and far out every piece in it.
    let smallRooms = try await phone.liveCanvas(faces: faces, icons: library).canvas
    let largeRooms = try await wall.liveCanvas(faces: faces, icons: library).canvas
    #expect(smallRooms.roomsSaid && largeRooms.roomsSaid)
    #expect(smallRooms.bounds == largeRooms.bounds, "the same room at either level")
    #expect(smallRooms.whole == small.whole && largeRooms.whole == large.whole && small.whole == large.whole, "a fit the same")
    let room = smallRooms.bounds.insetBy(dx: LiveCanvas.margin, dy: LiveCanvas.margin)
    for piece in smallRooms.far ?? [] { #expect(room.contains(piece.box), "far out \(piece.id) at \(piece.box) lies in the room \(room)") }
    let both = try await phone.liveCanvas(zoom: 1, faces: faces, icons: library).canvas
    #expect(both.has(.near) && both.has(.far))
    #expect(both.bounds == smallRooms.bounds)
    for piece in both.near ?? [] { #expect(room.contains(piece.box), "near \(piece.id) lies in the room") }
    _ = try await phone.change("edit_box", Arguments(["box_id": "Customer", "name": "Shopper"]))
    let kept = try await phone.liveCanvas(faces: faces, icons: library).canvas
    let anew = try await fresh(phone)
    #expect(kept.near?.map(\.id) == anew.near?.map(\.id))
    #expect(kept.far?.map(\.id) == anew.far?.map(\.id))
    #expect(kept.near?.contains { $0.name == "Shopper" } == true && kept.far?.contains { $0.name == "Shopper" } == true)
  }

  /// The room each piece takes at any zoom, kept up change by change, is the room a picture kept
  /// anew says of it: where only a piece's room is another (a frame's name where a card comes over
  /// it), the core puts it too.
  @Test func keptUpTheRoomsAreThoseSaidAnew() async throws {
    let session = try await Session.open(Core.loadExample())
    let other = try await Session.open(Core.loadExample())
    _ = try await session.liveCanvas(faces: faces, icons: library)
    var kept = try await session.liveCanvas(faces: faces, icons: library).canvas
    #expect(kept.roomsSaid)
    let changes: [(String, [String: Any])] = [
      ("edit_box", ["box_id": "Customer", "name": "Shopper with a much longer name than before"]),
      ("move_boxes", ["moves": [["box_id": "AdNetwork", "x": 40, "y": 40]]]),
      ("group_boxes", ["box_ids": ["Customer", "SupportAgent"], "name": "Front"]),
      ("add_box", ["name": "Gift Cards", "kind": "softwareSystem"]),
      ("delete_boxes", ["box_ids": ["TaxService"]]),
    ]
    for (tool, arguments) in changes {
      _ = try await session.change(tool, Arguments(arguments))
      _ = try await other.change(tool, Arguments(arguments))
      kept = try await session.liveCanvas(faces: faces, icons: library).canvas
      await other.freePicture()
      _ = try await other.liveCanvas(faces: faces, icons: library)
      let anew = try await other.liveCanvas(faces: faces, icons: library).canvas
      #expect(kept.rooms == anew.rooms, "after \(tool): each piece's room")
      #expect(kept.boxes == anew.boxes && kept.whole == anew.whole, "after \(tool): each piece's box")
      #expect(kept.bounds == anew.bounds, "after \(tool)")
      #expect(kept.roomsSaid && anew.roomsSaid)
    }
  }

  /// When the rooms far out come and the canvas grows, nothing on the screen moves: the scroll
  /// offset goes with the room's corner, at any zoom.
  @Test func nothingMovesWhenTheRoomGrows() async throws {
    let session = try await Session.open(Core.loadExample())
    let first = try await session.liveCanvas(fitting: CGSize(width: 390, height: 600), faces: faces, icons: library).canvas
    let second = try await session.liveCanvas(faces: faces, icons: library).canvas
    #expect(second.bounds.contains(first.bounds))
    #expect(second.bounds != first.bounds, "far out a name stands past its frame")
    // A fit shows the cards and lines, the same before the rooms and after; the room is more.
    #expect(second.whole == first.whole)
    #expect(first.whole == first.bounds && second.bounds.contains(second.whole))
    func onScreen(_ point: CGPoint, in room: CGRect, zoom: CGFloat, offset: CGPoint) -> CGPoint {
      CGPoint(x: (point.x - room.minX) * zoom - offset.x, y: (point.y - room.minY) * zoom - offset.y)
    }
    for zoom in [0.07, 0.25, 0.4, 1, 3] as [CGFloat] {
      for offset in [CGPoint(x: -20, y: -60), .zero, CGPoint(x: 333, y: 41.5)] {
        // The room the core says, and one grown up and left besides, where the corner moves.
        for grown in [second.bounds, first.bounds.insetBy(dx: -100, dy: -50)] {
          let held = LiveCanvas.offset(offset, zoom: zoom, from: first.bounds, to: grown)
          for piece in first.pieces {
            let at = CGPoint(x: piece.box.midX, y: piece.box.midY)
            let before = onScreen(at, in: first.bounds, zoom: zoom, offset: offset)
            let after = onScreen(at, in: grown, zoom: zoom, offset: held)
            #expect(abs(before.x - after.x) < 0.001 && abs(before.y - after.y) < 0.001, "\(piece.id) at \(zoom)×: \(before) then \(after)")
          }
        }
      }
    }
  }

  /// A workspace's file of 5,000 cards in rows of 70 and some 6,500 lines with labels.
  static let large = cardsAndLines(5000)

  /// A workspace's file of so many cards in rows of 70, each a change of its own, then lines with
  /// labels: each card to the next in its row, and every third one to the card below it.
  static func cardsAndLines(_ cards: Int) -> Data {
    var entries: [String] = []
    func entry(_ n: Int, _ event: String) -> String { #"{"id":"e\#(n)","type":"change","at":"2026-12-25T10:00:00.000Z","event":\#(event)}"# }
    for i in 0..<cards {
      entries.append(entry(i, #"{"type":"objectAdded","view":"landscape","kind":"softwareSystem","name":"Box \#(i)","at":{"x":\#((i % 70) * 300),"y":\#((i / 70) * 260)}}"#))
    }
    var n = cards
    for i in 0..<cards {
      if i % 70 != 69, i + 1 < cards { n += 1; entries.append(entry(n, #"{"type":"connected","view":"landscape","from":"Box\#(i)","to":"Box\#(i + 1)","label":"calls"}"#)) }
      if i % 3 == 0, i + 70 < cards { n += 1; entries.append(entry(n, #"{"type":"connected","view":"landscape","from":"Box\#(i)","to":"Box\#(i + 70)","label":"reads"}"#)) }
    }
    return Data(#"{"format":"drillgram-workspace","version":1,"name":"Cards","entries":[\#(entries.joined(separator: ","))]}"#.utf8)
  }

  /// Far out the canvas is drawn as at a tenth (`farOut`), where the core lets every line's label
  /// wait: it places none, so none is left for later (`more`, the web's `rest`). The far level of
  /// 5,000 cards comes whole with the canvas, on the session's thread, and no turn of the main
  /// thread takes a piece of it after. Nearer, from 5/17 to 0.4, the core does place them some at a
  /// time; there the canvas would have to ask for the rest.
  @Test func farOutNothingIsLeftForLater() async throws {
    let session = try await Session.open(try Core.readWorkspaceFile(Self.large))
    let opened = try await session.liveCanvas(fitting: CGSize(width: 390, height: 600), faces: faces, icons: library).canvas
    #expect(opened.has(.far) && !opened.has(.near))
    let far = try await session.pieces(zoom: LiveCanvas.farOut, faces: faces, icons: library)
    #expect(!far.more, "no label left for later")
    let near = try await session.pieces(faces: faces, icons: library)
    #expect(Set(far.pieces.map(\.id)) == Set(near.pieces.map(\.id)), "nothing missing far out")
    #expect(opened.far?.map(\.id) == far.pieces.map(\.id))
    #expect(far.pieces.count(where: { $0.of == "card" }) == 5_000, "every card of the file")
    #expect(far.pieces.count(where: { $0.of == "line" }) > 6_000)
    #expect(try await session.pieces(zoom: 0.35, faces: faces, icons: library).more, "nearer, labels some at a time")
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
