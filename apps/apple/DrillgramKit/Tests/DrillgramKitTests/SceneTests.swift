import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

@Suite(.serialized) struct SceneTests {
  let workspace = try! Core.loadExample()

  /// What a press at a point of the view takes, as the core answers it (`Session.hit`) on its
  /// live picture of the view, in the scene's terms; a finger at the zoom, else a pointer.
  func taken(_ point: CGPoint, in view: String = "landscape", zoom: Double = 1, finger: Bool = false) async throws -> Scene.Hit? {
    let session = try await Session.open(workspace)
    if view != "landscape" { _ = try await session.open(view: view) }
    let live = try await session.liveCanvas(faces: faces, icons: library).canvas
    let scene = Scene(workspace: workspace, view: view, faces: faces, icons: library, live: live)
    return scene.taken(try await session.hit(at: point, zoom: zoom, finger: finger))
  }

  /// The canvas's room (`bounds`, the scroll view's content at 1×) holds every card, opened far out
  /// in a small room, close in a large one, with the rooms said and with both levels after a zoom.
  @Test func theCanvasRoomHoldsEveryCardAtEitherLevel() async throws {
    let session = try await Session.open(workspace)
    let opened = try await session.liveCanvas(fitting: CGSize(width: 448, height: 998), faces: faces, icons: library).canvas
    let rooms = try await session.liveCanvas(faces: faces, icons: library).canvas
    let zoomed = try await session.liveCanvas(zoom: 1, faces: faces, icons: library).canvas
    for (said, live) in [("opened", opened), ("rooms", rooms), ("zoomed", zoomed)] {
      let scene = Scene(workspace: workspace, view: "landscape", faces: faces, icons: library, live: live)
      for card in scene.cards { #expect(scene.bounds.contains(card.frame), "\(said): \(card.id) at \(card.frame) outside \(scene.bounds)") }
    }
  }

  @Test func aViewShowsACardForEveryBoxPlacedOnIt() throws {
    let view = try #require(workspace.views.first { $0.id == "landscape" })
    let scene = Scene(workspace: workspace, view: "landscape")
    #expect(Set(scene.cards.map(\.id)) == Set(view.positions.keys))
    let customer = try #require(scene.cards.first { $0.id == "Customer" })
    #expect(customer.name == "Customer")
    #expect(customer.frame == CGRect(x: 550, y: 40, width: 220, height: 120))
    #expect(customer.type == "Person")
  }

  /// A card's text as the canvas reads it, for VoiceOver: its Markdown's lines without their marks
  /// (the core's `plain_lines`), none where it has no description.
  @Test func aCardsTextIsItsDescriptionReadWithoutItsMarks() throws {
    let marked = try Workspace(json: Data(#"""
    {"model":{"objects":[
      {"id":"Shop","kind":"softwareSystem","name":"Shop","description":"## Prices\n\n**Fast** and [cheap](https://example.org)\n\n- one\n- [ ] two"},
      {"id":"Bank","kind":"softwareSystem","name":"Bank"}],"connections":[]},
     "views":[{"id":"landscape","positions":{"Shop":{"x":40,"y":40},"Bank":{"x":400,"y":40}},"connections":[]}]}
    """#.utf8))
    let scene = Scene(workspace: marked, view: "landscape", faces: nil)
    #expect(scene.cards.first { $0.id == "Shop" }?.text == "Prices\nFast and cheap\none\n☐ two")
    #expect(scene.cards.first { $0.id == "Bank" }?.text == nil)
  }

  @Test func aViewShowsItsLinesBetweenTheCardsTheyJoin() throws {
    let scene = Scene(workspace: workspace, view: "landscape")
    let line = try #require(scene.lines.first { $0.id == "c1" })
    #expect(line.label == "Asks for help through")
    let from = try #require(scene.cards.first { $0.id == "Customer" })
    let to = try #require(scene.cards.first { $0.id == "SupportDesk" })
    // From the border of one card to the border of the other, on the line between their middles.
    #expect(abs(distance(line.points.first!, from.frame)) < 0.5)
    #expect(abs(distance(line.points.last!, to.frame)) < 0.5)
  }

  @Test func aLineIsNamedByTheCardsItJoinsAndSaysItsLabel() throws {
    let scene = Scene(workspace: workspace, view: "landscape")
    let line = try #require(scene.lines.first { $0.id == "c1" })
    #expect(scene.name(of: line) == "Customer → Support Desk")
    #expect(scene.said(of: line) == "Asks for help through, Customer → Support Desk")
  }

  /// Drawn from the core's display list, a line runs where the core routed it, and its label's box
  /// is the one the core draws on paper: what a tap finds and the selected line's overlay leaves clear.
  @Test func aLineRunsWhereTheCoreDrawsItItsLabelInTheCoresBox() async throws {
    let scene = Scene(workspace: workspace, view: "landscape", faces: faces)
    #expect(scene.picture != nil, "\(scene.failure ?? "")")
    let line = try #require(scene.lines.first { $0.id == "c1" })
    #expect(line.points == [CGPoint(x: 770, y: 100), CGPoint(x: 1170, y: 100), CGPoint(x: 1170, y: 330)])
    let box = try #require(line.labelBox)
    #expect(abs(box.midX - 1085) < 0.01 && abs(box.midY - 100) < 0.01 && box.height == 22)
    #expect(abs(box.width - 132.6298828125) < 0.01, "the label's width by the core and 6 px each side")
    #expect(try await taken(CGPoint(x: 900, y: 103)) == .line("c1"))
    // The picture is the export's: the diagram moved in by its margin and its title.
    #expect(scene.bounds == CGRect(x: 8, y: -52, width: 2664, height: 1592))
  }

  /// A routed line bends and may pass under a card: the middle of its box may be off it, its own
  /// middle under a card. Its element's frame is centred on the point of the route nearest its
  /// middle that no card covers, so that a tap on the element finds the line, and holds it all.
  @Test func aLineIsFoundWhereNoCardCoversItNearestItsMiddle() async throws {
    let scene = Scene(workspace: workspace, view: "landscape", faces: faces)
    let line = try #require(scene.lines.first { $0.id == "c1" })
    #expect(line.middle == CGPoint(x: 1085, y: 100), "400 along, then 230 down: 315 is on the first leg")
    #expect(scene.cards.contains { $0.frame.contains(line.middle) }, "the example's card over the middle")
    let spot = scene.spot(of: line)
    #expect(Scene.near(spot, line.points, 0.01) && !scene.cards.contains { $0.frame.contains(spot) })
    #expect(try await taken(spot) == .line("c1"), "a press on the line's element takes the line")
    let frame = scene.frame(of: line, slop: 8)
    #expect(frame.midX == spot.x && frame.midY == spot.y)
    #expect(line.points.allSatisfy { frame.insetBy(dx: 7.99, dy: 7.99).contains($0) }, "the whole line, a tap's slop around it")
  }

  @Test func aViewOfNothingIsAnEmptyScene() {
    let scene = Scene(workspace: workspace, view: "no-such-view")
    #expect(scene.cards.isEmpty && scene.lines.isEmpty)
  }

  /// A press takes the card under it, else the nearest line in reach: 10 px of the diagram for a
  /// pointer, 12 of the screen for a finger, which far out reaches further; else nothing.
  @Test func aPressTakesTheCardUnderItThenTheNearestLineInReach() async throws {
    let scene = Scene(workspace: workspace, view: "landscape", faces: faces)
    let customer = try #require(scene.cards.first { $0.id == "Customer" })
    #expect(try await taken(CGPoint(x: customer.frame.midX, y: customer.frame.midY)) == .card("Customer"))
    // c1 runs from (770, 100) to (1170, 100): 9 px off it a pointer takes it, 11 px not; a
    // finger at a third of the size takes it 30 px off.
    #expect(try await taken(CGPoint(x: 820, y: 109)) == .line("c1"))
    #expect(try await taken(CGPoint(x: 820, y: 111)) == nil)
    #expect(try await taken(CGPoint(x: 820, y: 130), zoom: 1.0 / 3, finger: true) == .line("c1"))
    #expect(try await taken(CGPoint(x: -10_000, y: -10_000)) == nil)
  }

  /// The core's answer in the scene's terms: a card or a note by its box, a line by its connection
  /// or, lifted from below, by its two cards; what the scene has none of is nothing, as a frame is.
  @Test func aPressIsTakenInTheScenesTerms() throws {
    let overview = Scene(workspace: workspace, view: "landscape", faces: faces)
    let line = { (thing: String) in Session.Hit(hit: .init(id: "line:\(thing)", of: "line", thing: thing, part: nil, href: nil, twice: "form"), frame: nil) }
    #expect(overview.taken(line("c1")) == .line("c1"))
    #expect(overview.taken(line("lifted WebShop CustomerAccounts")) == .line("lifted WebShop CustomerAccounts"))
    #expect(overview.taken(line("lifted NoSuch Card")) == nil)
    let pin = Session.Hit(hit: .init(id: "card:Customer", of: "card", thing: "Customer", part: "pin", href: nil, twice: nil), frame: nil)
    #expect(overview.taken(pin) == .card("Customer"))
    let name = Session.Hit(hit: .init(id: "group:g1", of: "group", thing: "g1", part: "title", href: nil, twice: "form"), frame: "g1")
    #expect(overview.taken(name) == nil)
  }

  /// A line lifted from inside two cards (J18: "2 connections", or the one it stands for) is a line
  /// of the scene too, along the core's route, with its words: a press selects it, VoiceOver reads
  /// it, as on the web, where it is read and not changed.
  @Test func aLineLiftedFromInsideTwoCardsIsALineOfTheScene() throws {
    let overview = Scene(workspace: workspace, view: "landscape", faces: faces)
    let lifted = try #require(overview.lines.first { $0.id == "lifted WebShop CustomerAccounts" })
    #expect(lifted.from == "WebShop" && lifted.to == "CustomerAccounts")
    #expect(lifted.points.count > 1 && overview.route(id: lifted.id)?.points == lifted.points)
    #expect(lifted.label == overview.route(id: lifted.id)?.label)
    #expect(overview.said(of: lifted).hasSuffix("Web Shop → Customer Accounts"), "\(overview.said(of: lifted))")
  }

  /// Where a line is pressed for it (its element's spot, VoiceOver's and a journey's): on the line,
  /// on no card, and at no bend of it, where another line can run straight through the same point
  /// and be taken instead (far out the core took c23 at the lifted line's corner, 2026-12-24).
  @Test func aLineIsPressedAtNoBendOfIt() throws {
    let overview = Scene(workspace: workspace, view: "landscape", faces: faces)
    for line in overview.lines {
      let spot = overview.spot(of: line)
      #expect(Scene.near(spot, line.points, 0.5), "\(line.id): \(spot) on its line")
      #expect(!overview.cards.contains { $0.frame.contains(spot) }, "\(line.id): \(spot) on no card")
      for bend in line.points.dropFirst().dropLast() {
        #expect(hypot(spot.x - bend.x, spot.y - bend.y) >= 12, "\(line.id): \(spot) at its bend \(bend)")
      }
    }
    let lifted = try #require(overview.lines.first { $0.id == "lifted WebShop CustomerAccounts" })
    #expect(overview.spot(of: lifted) != CGPoint(x: 320, y: 390), "not at its corner")
  }

  /// Cards and lines are the core's scene's, matched by the ids it gives: a line of the view by
  /// its connection's id, a lifted one as `lifted <from> <to>`, a line to the frame with none.
  @Test func cardsAndLinesAreTheScenesByTheirIds() throws {
    let scene = Scene(workspace: try Core.loadExample(), view: "inside-WebShop", faces: faces, icons: nil)
    #expect(scene.failure == nil)
    #expect(scene.route(id: "lifted ShopAPI ProductDatabase") != nil)
    for line in scene.lines { #expect(scene.route(id: line.id)?.points == line.points, "\(line.id) runs along its route") }
    #expect(scene.cards.contains { $0.id == "ShopAPI" })
  }
}

/// How far a point is from the border of a rectangle (0 on it).
func distance(_ p: CGPoint, _ r: CGRect) -> CGFloat {
  let dx = max(r.minX - p.x, 0, p.x - r.maxX), dy = max(r.minY - p.y, 0, p.y - r.maxY)
  if dx > 0 || dy > 0 { return hypot(dx, dy) }
  return min(p.x - r.minX, r.maxX - p.x, p.y - r.minY, r.maxY - p.y)
}
