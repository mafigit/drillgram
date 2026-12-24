import Foundation
import Testing
@testable import DrillgramKit

/// Editing goes through the session's tools (#105, stage 4.4): the app has no rule of its own about
/// what a change does; what the core refuses is said in its words.
@Suite(.serialized) struct EditTests {
  @Test func aSessionIsLockedAndUnlockedAsTheWebsLockIs() async throws {
    let session = try await Session.open(Core.loadExample())
    #expect(try await session.shown().locked == false, "a session the core opens is not locked")
    #expect(try await session.lock(true).locked)
    #expect(try await session.shown().locked)
    #expect(try await session.lock(false).locked == false)
  }

  @Test func aChangeIsAToolOfTheSessionAndAStepOfItsHistory() async throws {
    let session = try await Session.open(Core.loadExample())
    #expect(try await session.shown().place == Session.Place(cursor: 0, length: 0, undoFloor: 0))
    let shown = try await session.change("edit_box", Arguments(["box_id": "Customer", "name": "Reader"])).shown
    #expect(shown.workspace.model.objects.first { $0.id == "Customer" }?.name == "Reader")
    #expect(shown.place == Session.Place(cursor: 1, length: 1, undoFloor: 0))
    #expect(shown.place.canUndo && !shown.place.canRedo)
  }

  @Test func undoAndRedoSayWhatTheyDidInTheHistorysWords() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.change("edit_box", Arguments(["box_id": "Customer", "name": "Reader"]))
    let undone = try await session.undo()
    #expect(undone.words == #"Undid: Edited "Customer""#)
    #expect(undone.shown.workspace.model.objects.first { $0.id == "Customer" }?.name == "Customer")
    #expect(!undone.shown.place.canUndo && undone.shown.place.canRedo)
    let redone = try await session.redo()
    #expect(redone.words == #"Redid: Edited "Customer""#)
    #expect(redone.shown.workspace.model.objects.first { $0.id == "Customer" }?.name == "Reader")
    #expect(try await session.said(at: 1) == #"Edited "Customer""#)
  }

  @Test func anUndoWithNothingBeforeItIsRefusedInTheCoresWords() async throws {
    let session = try await Session.open(Core.loadExample())
    await #expect(throws: CoreError.refused("No history entry at that position.")) { try await session.undo() }
  }

  @Test func aRefusalIsInTheCoresWordsAndChangesNothing() async throws {
    let session = try await Session.open(Core.loadExample())
    await #expect(throws: CoreError.refused("Input validation error: Invalid arguments for tool edit_box: name: Too small: expected string to have >=1 characters")) {
      try await session.change("edit_box", Arguments(["box_id": "Customer", "name": ""]))
    }
    #expect(try await session.shown().place.length == 0)
  }

  /// A tag needs its group: the inspector sends what its two fields hold, and the core refuses.
  @Test func aTagWithoutAGroupIsRefusedInTheCoresWords() async throws {
    let session = try await Session.open(Core.loadExample())
    await #expect(throws: CoreError.refused("Input validation error: Invalid arguments for tool tag_box: group: Too small: expected string to have >=1 characters")) {
      try await session.change("tag_box", Arguments(["box_id": "Customer", "group": "", "tag": "Shop"]))
    }
    #expect(try await session.shown().place.length == 0)
  }

  /// A box just added as "+" adds it, named as its kind: an empty name is refused, and it keeps it.
  @Test func anEmptyNameForANewBoxIsRefusedInTheCoresWords() async throws {
    let session = try await Session.open(Core.loadExample())
    let added = try await session.change("add_box", Arguments(["name": "Person", "kind": "person"]))
    let id = try #require((try JSONSerialization.jsonObject(with: added.answer) as? [String: Any])?["id"] as? String)
    await #expect(throws: CoreError.refused("Input validation error: Invalid arguments for tool edit_box: name: Too small: expected string to have >=1 characters")) {
      try await session.change("edit_box", Arguments(["box_id": id, "name": ""]))
    }
    let shown = try await session.shown()
    #expect(shown.workspace.model.objects.first { $0.id == id }?.name == "Person")
    #expect(shown.place.length == 1, "the box added; the refusal is no step")
  }

  /// On the view inside Web Shop, Customer and Customer Accounts stand outside it: no line between.
  @Test func twoCardsFromOutsideTheBoxAreRefusedInTheCoresWords() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.open(inside: "WebShop")
    await #expect(throws: CoreError.refused("These boxes cannot be connected on this view. Check the diagram and their IDs.")) {
      try await session.change("add_relationship", Arguments(["from": "Customer", "to": "CustomerAccounts"]))
    }
    #expect(try await session.shown().place.length == 0)
    _ = try await session.open(view: "landscape")
    _ = try await session.change("add_relationship", Arguments(["from": "Customer", "to": "CustomerAccounts"]))
    #expect(try await session.shown().place.length == 1, "on the Overview, where both are cards, the same line is drawn")
  }

  /// `null` is a value: a colour taken off.
  @Test func argumentsCarryNull() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.change("set_box_color", Arguments(["box_id": "Customer", "color": "red"]))
    let off = try await session.change("set_box_color", Arguments(["box_id": "Customer", "color": NSNull()])).shown
    #expect(off.workspace.model.objects.first { $0.id == "Customer" }?.fill == nil)
    #expect(off.place.length == 2)
  }

  /// Where a box is used, as the core finds it (`find_usages`): the views by their titles, how it
  /// stands on each, and its lines.
  @Test func whereABoxIsUsedIsTheCores() async throws {
    let session = try await Session.open(Core.loadExample())
    let used = try await session.usages(of: "Customer")
    #expect(used.views.map(\.title) == ["Overview", "Web Shop"])
    #expect(used.views.map(\.as) == ["card", "around"])
    #expect(used.relationships == 3)
  }

  /// Which details a kind takes is the core's (`kind_details`, the web's form): the inspector
  /// shows only those.
  @Test func theDetailsAKindTakesAreTheCores() throws {
    #expect(try Core.kindDetails("person") == Core.KindDetails(technology: false, language: false, instances: false, external: true, shape: false))
    #expect(try Core.kindDetails("container") == Core.KindDetails(technology: true, language: false, instances: false, external: false, shape: true))
    #expect(try Core.kindDetails("code") == Core.KindDetails(technology: false, language: true, instances: false, external: false, shape: false))
    #expect(try Core.kindDetails("deploymentNode").instances)
    #expect(throws: CoreError.refused("dragon is no kind of box")) { try Core.kindDetails("dragon") }
  }

  /// What a delete takes with it, in the web's words, and whether it asks first (J88): a box on
  /// another view, or with steps of a flow, is asked about; one whose lines alone go is not.
  @Test func whatADeleteTakesWithItIsTheCores() async throws {
    let session = try await Session.open(Core.loadExample())
    let customer = try await session.deleting(["Customer"])
    #expect(customer.text == "Deletes 3 connections, and takes it off 1 view.")
    #expect(customer.asks)
    #expect(customer.title == #"Delete "Customer"?"#)
    let shop = try await session.deleting(["WebShop"])
    #expect(shop.asks)
    #expect(shop.title == #"Delete "Web Shop"?"#)
    #expect(shop.text == #"Deletes Web Shop, its 6 containers and 4 components, 2 diagrams, the flow "Checkout" (5 steps) and 14 connections, and takes them off 1 view."#)
    let desk = try await session.deleting(["SupportDesk"])
    #expect(desk.text == "Deletes 4 connections.")
    #expect(!desk.asks)
    #expect(try await session.deleting(["Customer", "SupportDesk"]).title == "Delete 2 cards?")
  }

  /// The editor's own change, as the web's dispatches it (`session_event`): cards taken off the
  /// view open, a step of the history said in its words.
  @Test func theEditorsDeleteIsCardsTakenOffTheViewOpen() async throws {
    let session = try await Session.open(Core.loadExample())
    let done = try await session.removeCards(["AdNetwork"], from: "landscape")
    #expect(done.changed)
    #expect(!done.shown.workspace.model.objects.contains { $0.id == "AdNetwork" })
    #expect(done.shown.place == Session.Place(cursor: 1, length: 1, undoFloor: 0))
    #expect(try await session.said(at: 1) == #"Deleted "Ad Network""#)
    let again = try await session.removeCards(["AdNetwork"], from: "landscape")
    #expect(!again.changed, "nothing left to take off")
    #expect(again.shown.place.length == 1)
  }

  /// Changes asked one after the other are made in that order, however long each takes.
  @Test @MainActor func changesKeepTheirOrder() async throws {
    let queue = Changes()
    var done: [Int] = []
    for i in 0..<20 {
      queue.run {
        try? await Task.sleep(for: .milliseconds(i % 3 == 0 ? 5 : 0))
        await MainActor.run { done.append(i) }
      }
    }
    await queue.settled()
    #expect(done == Array(0..<20))
  }
}

/// A box gathered from other workspaces (J99) names them as the web's `linkedFrom` does.
@Test func aGatheredBoxNamesWhereItCameFrom() throws {
  func box(_ sources: String) throws -> Workspace.Box {
    let json = #"{"model":{"objects":[{"id":"a","kind":"box","name":"A","sources":"# + sources + #"}],"connections":[]},"views":[]}"#
    return try Workspace(json: Data(json.utf8)).model.objects[0]
  }
  #expect(try box(#"[{"workspace":"w1","workspaceName":"Shop","id":"x"}]"#).linkedFrom == "Shop")
  #expect(try box(#"[{"workspace":"w1","workspaceName":"Shop","id":"x"},{"workspace":"w2","workspaceName":"Billing","id":"y"},{"workspace":"w3","workspaceName":"Shop","id":"z"},{"workspace":"w4","workspaceName":"Stock","id":"q"}]"#).linkedFrom == "Shop, Billing and Stock")
  #expect(try box("[]").linkedFrom == nil)
}

#if canImport(UIKit)
/// The system's undo steps through the session's history: it can where the history can.
@Test @MainActor func theSystemsUndoIsTheSessionsHistory() {
  var place = (back: true, on: false), moved: [Bool] = []
  let undo = SessionUndo(can: { $0 ? place.back : place.on }, move: { moved.append($0) })
  #expect(undo.canUndo && !undo.canRedo)
  undo.undo()
  place = (false, true)
  #expect(!undo.canUndo && undo.canRedo)
  undo.redo()
  #expect(moved == [true, false])
}
#endif
