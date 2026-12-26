import Foundation
import Testing
@testable import DrillgramKit

/// "Notation" of the open view (J89, J117), as the core offers it (`session_editor`'s `notations`)
/// and sets it (`set_view_notation`): any shapes or as around it, and C4, then UML's and SysML's in
/// groups, `used` once the workspace has the language; none on a flow.
@Suite struct NotationTests {
  @Test func aNotationIsPickedAndTheGroupIsUsedThen() async throws {
    let session = try await Session.open(Session.new(named: "Shop"))
    _ = try await session.lock(false)
    let menu = try #require(try await session.notations())
    #expect(menu.choices.map(\.label) == ["Any shapes", "C4 diagram"])
    #expect(menu.choices.map(\.picked) == [true, false], "none of its own")
    #expect(menu.groups.map(\.title) == ["UML", "SysML"])
    #expect(menu.groups.allSatisfy { !$0.used }, "folded while unused")
    #expect(menu.groups[0].choices.first?.label == "UML class diagram")
    let shown = try await session.setNotation("umlClass")
    #expect(shown.place.length == 1, "one change")
    #expect(try await session.history().last?.text == #"Drew "Overview" as a UML class diagram"#)
    let now = try #require(try await session.notations())
    #expect(now.own == "umlClass" && now.drawnIn == "umlClass")
    #expect(now.groups[0].used, "the workspace uses UML now")
    #expect(now.groups[0].choices.first { $0.notation == "umlClass" }?.picked == true)
    _ = try await session.setNotation(nil)
    #expect(try #require(try await session.notations()).choices.first?.picked == true, "none again")
  }

  @Test func insideABoxTheNotationAroundItIsTakenOn() async throws {
    let session = try await Session.open(Session.example())
    let shown = try await session.shown()
    let shop = try #require(shown.workspace.model.objects.first { $0.name == "Web Shop" })
    _ = try await session.open(inside: shop.id)
    let menu = try #require(try await session.notations())
    #expect(menu.own == nil && menu.drawnIn == "c4")
    #expect(menu.choices.first?.label == "As around it: C4 diagram")
    #expect(menu.choices.first?.picked == true)
  }

  @Test func aFlowHasNoNotation() async throws {
    let session = try await Session.open(Session.example())
    _ = try await session.lock(false)
    _ = try await session.change("create_flow", Arguments(["name": "Place an order"]))
    #expect(try await session.notations() == nil)
  }

  /// "New sequence diagram…" and "New SysML sequence view…" (J107, J146), last in their groups: a
  /// sequence added (`create_interaction`) opens at once as a view of its own, the view's notation
  /// as it was, said in the history's words; it offers no notation itself.
  @Test func aSequenceIsAddedFromItsGroupAndOpensAtOnce() async throws {
    let session = try await Session.open(Session.example())
    _ = try await session.lock(false)
    let menu = try #require(try await session.notations())
    #expect(menu.groups.map { $0.sequence?.label } == ["New sequence diagram\u{2026}", "New SysML sequence view\u{2026}"])
    let made = try await session.change("create_interaction", Arguments(["name": "Checkout"])).shown
    #expect(made.kinds[made.view] == "interaction" && made.titles[made.view] == "Overview: Checkout", "opened at once")
    #expect(try await session.history().last?.text == #"Added the sequence diagram "Checkout""#)
    #expect(try await session.notations() == nil, "a sequence offers no notation")
    _ = try await session.open(view: "landscape")
    #expect(try #require(try await session.notations()).own == "c4", "the view's notation as it was")
  }
}
