import Foundation
import Testing
@testable import DrillgramKit

/// The keys of a hardware keyboard on the canvas (J35): what each does is the core's `key`, as the
/// web's keys.ts: by the session's selection, its lock, and whether the past is viewed.
@Suite struct KeyDeedTests {
  func session(selecting cards: [String]) async throws -> Session {
    let session = try await Session.open(try Core.loadExample())
    _ = try await session.lock(false)
    try await session.select(cards)
    return session
  }

  @Test func duplicateAndGroupNeedASelection() async throws {
    let none = try await session(selecting: [])
    #expect(try await none.keyDeed(Session.KeyPress(key: "d", modified: true)) == nil, "nothing selected")
    let one = try await session(selecting: ["AdNetwork"])
    #expect(try await one.keyDeed(Session.KeyPress(key: "d", modified: true)) == "duplicate")
    #expect(try await one.keyDeed(Session.KeyPress(key: "g", modified: true)) == "group")
  }

  @Test func aShapeIsAddedByNOrSlash() async throws {
    let session = try await session(selecting: [])
    #expect(try await session.keyDeed(Session.KeyPress(key: "n")) == "addShape")
    #expect(try await session.keyDeed(Session.KeyPress(key: "/")) == "addShape")
    #expect(try await session.keyDeed(Session.KeyPress(key: "x")) == nil, "a key that does nothing")
  }

  @Test func whileLockedOrInThePastNothingChanges() async throws {
    let session = try await session(selecting: ["AdNetwork"])
    #expect(try await session.keyDeed(Session.KeyPress(key: "d", modified: true), past: true) == nil, "the past viewed")
    #expect(try await session.keyDeed(Session.KeyPress(key: "n"), past: true) == nil)
    _ = try await session.lock(true)
    #expect(try await session.keyDeed(Session.KeyPress(key: "d", modified: true)) == nil, "locked")
    #expect(try await session.keyDeed(Session.KeyPress(key: "n")) == nil)
  }

  /// Alt and ↑ goes up a level where there is one; "C" places a comment where comments are offered.
  @Test func upALevelAndAComment() async throws {
    let session = try await session(selecting: [])
    #expect(try await session.keyDeed(Session.KeyPress(key: "ArrowUp", alt: true)) == nil, "the Overview has no level above")
    _ = try await session.open(inside: "WebShop")
    #expect(try await session.keyDeed(Session.KeyPress(key: "ArrowUp", alt: true)) == "goUp")
    #expect(try await session.keyDeed(Session.KeyPress(key: "c"), comments: true) == "comment")
    #expect(try await session.keyDeed(Session.KeyPress(key: "c")) == nil, "no comments offered")
  }

  /// A key by the web's name (`KeyboardEvent.key`): without Command, Control or Option what is typed,
  /// so "/" typed with Shift (a German keyboard's ⇧7) is "/"; with one of them the key without its
  /// modifiers, so ⌘D is "d".
  @Test func aKeyIsWhatIsTypedUnlessCommandControlOrOptionIsHeld() {
    #expect(Session.KeyPress.typed("/", without: "7", modified: false, alt: false) == "/")
    #expect(Session.KeyPress.typed("A", without: "a", modified: false, alt: false) == "A", "Shift alone: what is typed")
    #expect(Session.KeyPress.typed("∂", without: "d", modified: true, alt: false) == "d")
    #expect(Session.KeyPress.typed("ø", without: "o", modified: false, alt: true) == "o")
  }
}
