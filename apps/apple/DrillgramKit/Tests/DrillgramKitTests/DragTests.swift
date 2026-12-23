import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// Cards dragged by hand (#105, E2): what a drag shows and what letting go makes are the core's
/// (`session_look`'s `drag` and `drop`); the app draws what it says. The web's J23, J26, J27, J52.
@Suite(.serialized) struct DragTests {
  /// A session on an empty workspace with these software systems, each exactly at its place.
  func session(_ cards: [(String, CGPoint)]) async throws -> (Session, [String: String]) {
    let session = try await Session.open(try Workspace.empty())
    for (name, _) in cards { _ = try await session.change("add_box", Arguments(["name": name, "kind": "softwareSystem"])) }
    let objects = try await session.shown().workspace.model.objects
    let ids = Dictionary(uniqueKeysWithValues: objects.map { ($0.name, $0.id) })
    _ = try await session.change("move_boxes", Arguments(["moves": cards.map { ["box_id": ids[$0.0]!, "x": Double($0.1.x), "y": Double($0.1.y)] }]))
    return (session, ids)
  }

  func positions(_ session: Session) async throws -> [String: CGPoint] {
    let shown = try await session.shown()
    return shown.workspace.views.first { $0.id == shown.view }?.positions ?? [:]
  }

  /// J26: held a little beside the column of A, C is shown on the grid in it, and a guide runs
  /// through both; 70 px off, on the grid still, no guide shows, and let go there it stays there:
  /// lining up is offered, never forced.
  @Test func aCardHeldInTheColumnOfAnotherShowsAGuideThroughBoth() async throws {
    let (session, ids) = try await session([("A", CGPoint(x: 0, y: 0)), ("B", CGPoint(x: 0, y: 400)), ("C", CGPoint(x: 600, y: 0))])
    let c = ids["C"]!
    let held = try #require(try await session.drag(c, selected: [c], from: CGPoint(x: 610, y: 10), to: CGPoint(x: 13, y: 210)))
    #expect(held.cards == [Session.Held.Card(card: c, at: Session.Point(x: 0, y: 200))])
    #expect(held.guides.contains(Session.Guide(upright: true, at: 110, from: 0, to: 520)), "through the middles of A, C and B")
    let off = try #require(try await session.drag(c, selected: [c], from: CGPoint(x: 610, y: 10), to: CGPoint(x: 83, y: 210)))
    #expect(off.cards.map(\.at) == [Session.Point(x: 80, y: 200)])
    #expect(off.guides.allSatisfy { !$0.upright }, "in line with no card's column")
    let dropped = try #require(try await session.drop(c, selected: [c], from: CGPoint(x: 610, y: 10), to: CGPoint(x: 83, y: 210)))
    #expect(dropped.moved && dropped.refused == nil)
    #expect(try await positions(session)[c] == CGPoint(x: 80, y: 200), "where it was held, not pulled into line")
  }

  /// J27: back between two cards as far from each as they are from it, both gaps are marked; a
  /// step of the grid off, none.
  @Test func equalGapsAreMarkedWhileTheyAreEqual() async throws {
    let (session, ids) = try await session([("A", CGPoint(x: 0, y: 0)), ("B", CGPoint(x: 400, y: 0)), ("C", CGPoint(x: 800, y: 0))])
    let b = ids["B"]!
    let held = try #require(try await session.drag(b, selected: [b], from: CGPoint(x: 410, y: 10), to: CGPoint(x: 410, y: 10)))
    #expect(held.gaps == [Session.Guide(upright: false, at: 60, from: 220, to: 400), Session.Guide(upright: false, at: 60, from: 620, to: 800)])
    let off = try #require(try await session.drag(b, selected: [b], from: CGPoint(x: 410, y: 10), to: CGPoint(x: 430, y: 10)))
    #expect(off.gaps.isEmpty)
  }

  /// One drag is one change, said in the history's words, and one undo puts the card back exactly.
  @Test func aDropIsOneChangeUndoneExactly() async throws {
    let (session, ids) = try await session([("A", CGPoint(x: 0, y: 0)), ("B", CGPoint(x: 0, y: 400)), ("C", CGPoint(x: 600, y: 0))])
    let c = ids["C"]!
    let before = try await positions(session), length = try await session.shown().place.length
    let dropped = try #require(try await session.drop(c, selected: [c], from: CGPoint(x: 610, y: 10), to: CGPoint(x: 13, y: 210)))
    #expect(dropped.moved && dropped.shown.place.length == length + 1)
    #expect(try await session.said(at: length + 1) == #"Moved "C""#)
    #expect(try await positions(session)[c] == CGPoint(x: 0, y: 200))
    _ = try await session.undo()
    #expect(try await positions(session) == before)
  }

  /// Shift and an arrow key, VoiceOver's "Move right": the cards a step of the grid, one change.
  @Test func aStepWithoutAHandIsOneChange() async throws {
    let (session, ids) = try await session([("A", CGPoint(x: 0, y: 0)), ("C", CGPoint(x: 600, y: 0))])
    let c = ids["C"]!
    let dropped = try #require(try await session.drop(c, selected: [c], by: CGSize(width: 20, height: 0)))
    #expect(dropped.moved)
    #expect(try await positions(session)[c] == CGPoint(x: 620, y: 0))
  }

  /// J52: cards of a frame dragged together show their frame where they are held; where it would
  /// run over a card not in it, letting go is refused in the core's words and nothing changes.
  @Test func aFrameThatWouldRunOverACardIsRefusedInTheCoresWords() async throws {
    let (session, ids) = try await session([("A", CGPoint(x: 0, y: 0)), ("B", CGPoint(x: 300, y: 0)), ("C", CGPoint(x: 0, y: 400))])
    let (a, b) = (ids["A"]!, ids["B"]!)
    _ = try await session.change("group_boxes", Arguments(["box_ids": [a, b], "name": "Shop"]))
    let held = try #require(try await session.drag(a, selected: [a, b], from: CGPoint(x: 10, y: 10), to: CGPoint(x: 10, y: 410)))
    #expect(held.cards.map(\.card) == [a, b] && held.lands == nil, "several land as one: no place of one")
    #expect(held.frames.groups.count == 1)
    let length = try await session.shown().place.length, before = try await positions(session)
    let dropped = try #require(try await session.drop(a, selected: [a, b], from: CGPoint(x: 10, y: 10), to: CGPoint(x: 10, y: 410)))
    #expect(!dropped.moved)
    #expect(dropped.refused == "A frame would run over a card that is not in it there, so the cards stay where they were.")
    #expect(dropped.shown.place.length == length)
    #expect(try await positions(session) == before)
  }

  /// What a drag shows is drawn of the core's answer alone: each held card at its place in its own
  /// size, the landing, the card a note would stick on, each guide and gap a segment, the frames.
  @Test func theDragPictureIsTheCoresAnswerDrawn() throws {
    let held = try JSONDecoder().decode(Session.Held.self, from: Data(#"""
      {"cards":[{"card":"c","at":{"x":0,"y":200}}],"lands":{"x":0,"y":220},"over":"a",
       "guides":[{"upright":true,"at":110,"from":0,"to":520}],"gaps":[{"upright":false,"at":60,"from":220,"to":400}],
       "frames":{"enclosing":{"x":-20,"y":-20,"width":300,"height":600},"groups":[{"group":"g1","box":{"x":-14,"y":360,"width":548,"height":174}}]}}
      """#.utf8))
    let cards = ["a": CGRect(x: 0, y: 0, width: 220, height: 120), "c": CGRect(x: 600, y: 0, width: 220, height: 120)]
    let picture = DragPicture(held, cards: cards)
    #expect(picture.outlines == [CGRect(x: 0, y: 200, width: 220, height: 120)])
    #expect(picture.landing == CGRect(x: 0, y: 220, width: 220, height: 120))
    #expect(picture.over == cards["a"])
    #expect(picture.guides.count == 1 && picture.guides[0].0 == CGPoint(x: 110, y: 0) && picture.guides[0].1 == CGPoint(x: 110, y: 520))
    #expect(picture.gaps.count == 1 && picture.gaps[0].0 == CGPoint(x: 220, y: 60) && picture.gaps[0].1 == CGPoint(x: 400, y: 60))
    #expect(picture.frames == [CGRect(x: -20, y: -20, width: 300, height: 600), CGRect(x: -14, y: 360, width: 548, height: 174)])
  }

  /// E2's follow-up: where the core answers none from the second step on (the card stays put, the
  /// call failed), the hand's own way takes over again: the outline never stands still.
  @Test func theHandsWayTakesOverWhereTheCoreAnswersNone() throws {
    let frames = ["c": CGRect(x: 600, y: 0, width: 220, height: 120)]
    var follow = DragFollow(cards: ["c"])
    follow.moved(by: CGSize(width: 5, height: 5))
    #expect(follow.picture(cards: frames).outlines == [CGRect(x: 605, y: 5, width: 220, height: 120)], "at once, the hand's way")
    let answers: [Session.Held?] = [
      Session.Held(cards: [.init(card: "c", at: Session.Point(x: 0, y: 200))], lands: nil, over: nil, guides: [], gaps: [], frames: .init(frame: nil, enclosing: nil, groups: [])),
      nil, nil,
    ]
    let hands = [CGSize(width: -597, height: 203), CGSize(width: -500, height: 300), CGSize(width: -400, height: 310)]
    var drawn: [[CGRect]] = []
    for (hand, answer) in zip(hands, answers) {
      follow.moved(by: hand)
      follow.answered(answer)
      drawn.append(follow.picture(cards: frames).outlines)
    }
    #expect(drawn[0] == [CGRect(x: 0, y: 200, width: 220, height: 120)], "the core's place")
    #expect(drawn[1] == [CGRect(x: 100, y: 300, width: 220, height: 120)], "none: the hand's way again")
    #expect(drawn[2] == [CGRect(x: 200, y: 310, width: 220, height: 120)], "and it goes on following the hand")
    #expect(follow.offset(of: "c", from: frames["c"]) == CGSize(width: -400, height: 310))
  }

  /// J69 without a drag (VoiceOver): moved a step at a time a note lands clear of the cards as any
  /// loose card, so it is stuck by "Stick on…" in its inspector (`attach_note`) and taken off by
  /// "Take off" (`detach_note`), each one change in the history's words.
  @Test func aNoteIsStuckOnACardAndTakenOffWithoutADrag() async throws {
    let session = try await Session.open(try Workspace.empty())
    _ = try await session.change("add_box", Arguments(["name": "Checkout", "kind": "box"]))
    // A note is its text alone, named by its first line.
    _ = try await session.change("add_box", Arguments(["name": "Note", "kind": "box", "shape": "stickyNote", "description": "Ask legal"]))
    let objects = try await session.shown().workspace.model.objects
    let ids = Dictionary(uniqueKeysWithValues: objects.map { ($0.name, $0.id) })
    let (checkout, note) = (try #require(ids["Checkout"]), try #require(ids["Ask legal"]))
    let stuck = try await session.change("attach_note", Arguments(["note_id": note, "box_id": checkout])).shown
    #expect(stuck.workspace.views.first { $0.id == stuck.view }?.attached[note] == checkout)
    #expect(try await session.said(at: stuck.place.cursor) == #"Stuck "Ask legal" on "Checkout""#)
    let off = try await session.change("detach_note", Arguments(["note_id": note])).shown
    #expect(off.workspace.views.first { $0.id == off.view }?.attached[note] == nil)
    #expect(try await session.said(at: off.place.cursor) == #"Took "Ask legal" off "Checkout""#)
  }
}
