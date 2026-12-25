import Foundation
import Testing
@testable import DrillgramKit

/// The app reads through a session of the core (#119): one owner, a thread of its own, the view it
/// opens drawn as it opens it, let go of when it is no longer held.
@Suite(.serialized) struct SessionTests {
  @Test func aSessionOpensOnAWorkspaceAtTheOverview() async throws {
    let session = try await Session.open(Core.loadExample())
    let shown = try await session.shown()
    #expect(shown.view == "landscape")
    #expect(shown.workspace == (try Core.loadExample()))
    #expect(shown.crumbs.map(\.label) == ["Overview"])
  }

  /// What stands around the view is the session's (`session_shown`): its name, its title, the way
  /// down, what the lens leaves out.
  @Test func whatStandsAroundTheViewIsTheSessions() async throws {
    let session = try await Session.open(Core.loadExample())
    let overview = try await session.shown()
    #expect(overview.name == "Overview")
    #expect(overview.title == "System Landscape View: Overview")
    #expect(overview.hidden.isEmpty)
    let inside = try await session.open(view: "view-1")
    #expect(inside.name == "Shop API: Checkout")
    #expect(inside.crumbs.map(\.label) == ["Overview", "Web Shop", "Shop API"])
  }

  @Test func aDrillGoesThroughTheSessionIntoTheViewInsideTheBox() async throws {
    let session = try await Session.open(Core.loadExample())
    let shown = try await session.open(inside: "WebShop")
    #expect(shown.view == "inside-WebShop")
    #expect(shown.crumbs.map(\.label) == ["Overview", "Web Shop"])
    #expect(try await session.shown().view == "inside-WebShop", "the session keeps the view it opened")
  }

  /// A box with nothing inside: the session opens the view it makes, and the app draws that view
  /// in the workspace as the session opened it, though the history holds no such view.
  @Test func theViewMadeForABoxIsTheOneTheSessionOpens() async throws {
    let session = try await Session.open(Core.loadExample())
    let shown = try await session.open(inside: "Customer")
    #expect(shown.view == "inside-Customer")
    #expect(shown.workspace.views.contains { $0.id == "inside-Customer" && $0.scope == "Customer" })
    #expect(!(try Core.loadExample()).views.contains { $0.id == "inside-Customer" })
    let back = try await session.open(view: "landscape")
    #expect(back.view == "landscape")
    #expect(back.crumbs.map(\.label) == ["Overview"])
  }

  @Test func theBreadcrumbOfAViewTwoLevelsDownLeadsBackOut() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.open(inside: "WebShop")
    let shown = try await session.open(inside: "ShopAPI")
    #expect(shown.crumbs.map(\.viewId) == ["landscape", "inside-WebShop", "inside-ShopAPI"])
    let up = try await session.open(view: "inside-WebShop")
    #expect(up.view == "inside-WebShop")
  }

  @Test func aViewThatIsNotThereIsRefusedInTheSessionsWords() async throws {
    let session = try await Session.open(Core.loadExample())
    await #expect(throws: CoreError.refused("That view or box is not in this workspace.")) { try await session.open(view: "gone") }
    await #expect(throws: CoreError.refused("Unknown box: Nobody.")) { try await session.open(inside: "Nobody") }
    #expect(try await session.shown().view == "landscape", "what was open stays")
  }

  @Test func aFilesLogIsPlayedIntoTheSessionsHistory() async throws {
    let file = try Core.readWorkspaceFile(CoreTests.file)
    let session = try await Session.open(file)
    #expect(try await session.shown().workspace == (try Core.open(file)))
    #expect(try await session.length() == 1, "the file's change is in the session's history")
  }

  /// A workspace from nothing (J58): a file of no entries, its name the one given. It opens empty
  /// at its Overview, nothing to undo; its first change is noted alone, and a file of it opens the
  /// same.
  @Test func aNewWorkspaceIsEmptyAtItsOverview() async throws {
    let file = Session.new(named: "Bookshop")
    #expect(file.name == "Bookshop")
    let session = try await Session.open(file)
    let opened = try await session.lock(false)
    #expect(opened.workspace.model.objects.isEmpty && opened.view == "landscape" && opened.titles["landscape"] == "Overview")
    #expect(!opened.locked && !opened.place.canUndo)
    #expect(try await session.noted().isEmpty)
    _ = try await session.change("add_box", Arguments(["name": "Shop"]))
    let made = try await session.noted()
    #expect(made.count == 1)
    let saved = try Core.readWorkspaceFile(try Keeper.file(named: file.name, entries: Keeper.entries(of: file) + made))
    #expect(saved.name == "Bookshop")
    #expect(try Core.open(saved) == (try await session.shown().workspace))
  }

  /// Views (J51): one added opens at once, with the cards of the view it was made from; renamed,
  /// then deleted, the session is on the first view again. A card left off a view (J94) is in the
  /// view's `leftOff` until it is shown again.
  @Test func aViewAddedOpensAtOnceAndACardLeftOffIsShownAgain() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.lock(false)
    let added = try await session.change("create_view", Arguments(["name": "Deployment", "copy": true])).shown
    #expect(added.view != "landscape" && added.titles[added.view]?.contains("Deployment") == true)
    #expect(added.workspace.views.first { $0.id == added.view }?.positions["Customer"] != nil, "with the cards")
    let renamed = try await session.change("rename_view", Arguments(["view_id": added.view, "name": "Runtime"])).shown
    #expect(renamed.workspace.views.first { $0.id == added.view }?.name == "Runtime")
    let deleted = try await session.change("delete_view", Arguments(["view_id": added.view])).shown
    #expect(deleted.view == "landscape" && !deleted.workspace.views.contains { $0.id == added.view })
    let inside = try await session.open(inside: "WebShop")
    let left = try await session.change("leave_off_view", Arguments(["box_ids": ["Customer"]])).shown
    #expect(left.workspace.views.first { $0.id == inside.view }?.leftOff == ["Customer"])
    let again = try await session.change("show_on_view_again", Arguments(["box_id": "Customer"])).shown
    #expect(again.workspace.views.first { $0.id == inside.view }?.leftOff.isEmpty == true)
  }

  @Test func everyAskOfASessionIsOnItsOwnThread() async throws {
    let session = try await Session.open(Core.loadExample())
    #expect(await session.onItsThread())
    #expect(!Session.thread.isCurrent)
  }

  /// "freed when the workspace closes": a session no longer held lets its handle go.
  @Test func aSessionNoLongerHeldIsLetGoOf() async throws {
    let before = await Session.kept()
    var session: Session? = try await Session.open(Core.loadExample())
    #expect(await Session.kept() == before + 1)
    _ = try await session?.shown()
    session = nil
    #expect(await Session.kept() == before)
  }
}
