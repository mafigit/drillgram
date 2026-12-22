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
