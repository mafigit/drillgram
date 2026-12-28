import Foundation
import Testing
@testable import DrillgramKit

/// Home's notes after a copy or a delete (J165), with a clock given from outside: a delete waits for
/// its own note to go, its seconds counted while the app is active; Undo takes it back; one open in
/// any window is not deleted; a failure is said and brings it back.
@MainActor @Suite struct HomeNotesTests {
  /// A clock whose sleeps end when the test says.
  final class Clock: @unchecked Sendable {
    private let lock = NSLock()
    private var sleeping: [CheckedContinuation<Void, Error>] = []
    var sleep: HomeNotes.Sleep {
      { [self] _ in try await withCheckedThrowingContinuation { going in lock.withLock { sleeping.append(going) } } }
    }
    var waiting: Int { lock.withLock { sleeping.count } }
    /// The time of every note asleep now passes.
    func pass() { lock.withLock { let all = sleeping; sleeping = []; return all }.forEach { $0.resume() } }
    /// Only the oldest sleep ends.
    func passOldest() { lock.withLock { sleeping.isEmpty ? nil : sleeping.removeFirst() }?.resume() }
  }

  final class Deleted: @unchecked Sendable {
    private let lock = NSLock()
    private var ids: [String] = []
    func add(_ id: String) { lock.withLock { ids.append(id) } }
    var all: [String] { lock.withLock { ids } }
  }

  func notes(_ clock: Clock, open: Set<String> = [], fails: Error? = nil) -> (HomeNotes, Deleted) {
    let deleted = Deleted()
    let notes = HomeNotes(sleep: clock.sleep, isOpen: { open.contains($0) }, delete: { id in
      if let fails { throw fails }
      deleted.add(id)
    })
    return (notes, deleted)
  }

  func settle(_ clock: Clock, sleeping count: Int) async {
    while clock.waiting < count { await Task.yield() }
  }

  @Test func undoneIsNeverDeleted() async {
    let clock = Clock(), (notes, deleted) = notes(clock)
    notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "\"A\" could not be deleted.")
    #expect(notes.hidden.contains("a"))
    await settle(clock, sleeping: 1)
    notes.act(notes.shown[0].id)
    clock.pass()
    await notes.idle()
    #expect(deleted.all.isEmpty && !notes.hidden.contains("a"), "back, never deleted")
  }

  @Test func notUndoneIsDeletedOnceAndStaysOut() async {
    let clock = Clock(), (notes, deleted) = notes(clock)
    notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "x")
    await settle(clock, sleeping: 1)
    clock.pass()
    await notes.idle()
    #expect(deleted.all == ["a"])
    #expect(notes.hidden.contains("a"), "not listed after: no ghost")
    #expect(notes.shown.isEmpty)
  }

  @Test func eachDeleteHasItsOwnTime() async {
    let clock = Clock(), (notes, deleted) = notes(clock)
    notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "x")
    notes.deleteSoon("b", says: "Deleted \"B\".", undo: "Undo", failed: "x")
    await settle(clock, sleeping: 2)
    #expect(deleted.all.isEmpty, "the second cut the first one's Undo short")
    #expect(notes.shown.count == 2, "both to be undone")
    clock.pass()
    await notes.idle()
    #expect(deleted.all.sorted() == ["a", "b"])
  }

  /// Inactive and active again before the first sleep is over: that sleep's end deletes nothing,
  /// the full time starts anew, and only its end deletes.
  @Test func comingBackStartsTheFullTimeAnew() async {
    let clock = Clock(), (notes, deleted) = notes(clock)
    let window = UUID()
    notes.active(true, window: window)
    notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "x")
    await settle(clock, sleeping: 1)
    notes.active(false, window: window)
    notes.active(true, window: window)
    await settle(clock, sleeping: 2)
    clock.passOldest()
    await notes.idle(sleeping: 1)
    #expect(deleted.all.isEmpty && notes.shown.count == 1, "the old sleep's end deletes nothing")
    clock.pass()
    await notes.idle()
    #expect(deleted.all == ["a"])
  }

  /// Active is when any window is: one going to the background stops nothing for another.
  @Test func activeWhileAnyWindowIs() async {
    let clock = Clock(), (notes, deleted) = notes(clock)
    let one = UUID(), two = UUID()
    notes.active(true, window: one)
    notes.active(true, window: two)
    notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "x")
    await settle(clock, sleeping: 1)
    notes.active(false, window: two)
    clock.pass()
    await notes.idle()
    #expect(deleted.all == ["a"], "window one stayed active")
  }

  /// A failure says the core's words, not the system's "could not be completed".
  @Test func aFailureSaysTheCoresWords() async {
    let clock = Clock(), (notes, _) = notes(clock, fails: FolderServer.Refused(status: 404, words: "There is no such workspace."))
    notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "\"A\" could not be deleted.")
    await settle(clock, sleeping: 1)
    clock.pass()
    await notes.idle()
    #expect(notes.failures.first?.words == "\"A\" could not be deleted. There is no such workspace.")
  }

  /// Opened while its last writes were waited for: asked again right before the removal, not deleted.
  @Test func openedWhileItsWritesAreWaitedForIsNotDeleted() async {
    let clock = Clock(), deleted = Deleted(), opened = Deleted()
    let notes = HomeNotes(sleep: clock.sleep, settle: { id in opened.add(id) }, isOpen: { opened.all.contains($0) }, delete: { deleted.add($0) })
    notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "\"A\" could not be deleted.")
    await settle(clock, sleeping: 1)
    clock.pass()
    await notes.idle()
    #expect(deleted.all.isEmpty && !notes.hidden.contains("a"), "back, not deleted")
  }

  @Test func inactiveTheTimeIsNotCounted() async {
    let clock = Clock(), (notes, deleted) = notes(clock)
    let window = UUID()
    notes.active(true, window: window)
    notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "x")
    await settle(clock, sleeping: 1)
    notes.active(false, window: window)
    clock.pass()
    await notes.idle()
    #expect(deleted.all.isEmpty && notes.shown.count == 1, "its time stood still")
    notes.active(true, window: window)
    await settle(clock, sleeping: 1)
    clock.pass()
    await notes.idle()
    #expect(deleted.all == ["a"])
  }

  @Test func oneOpenInAWindowIsNotDeletedAndThatIsSaid() async {
    let clock = Clock(), (notes, deleted) = notes(clock, open: ["a"])
    notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "\"A\" could not be deleted.")
    await settle(clock, sleeping: 1)
    clock.pass()
    await notes.idle()
    #expect(deleted.all.isEmpty && !notes.hidden.contains("a"), "back")
    #expect(notes.failures.map(\.words).first?.hasPrefix("\"A\" could not be deleted.") == true)
  }

  @Test func aFailedDeleteIsBackAndSaidEachTime() async {
    let clock = Clock(), (notes, _) = notes(clock, fails: CocoaError(.fileWriteNoPermission))
    for _ in 0..<2 {
      notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "\"A\" could not be deleted.")
      await settle(clock, sleeping: 1)
      clock.pass()
      await notes.idle()
    }
    #expect(!notes.hidden.contains("a"))
    #expect(notes.failures.count == 2, "said each time")
  }

  /// The folder's files that are not shown are named on one card, once (useWorkspaces.ts,
  /// `nameUnread`): the same words again add none; other words close it and say those; none
  /// closes it.
  @Test func theFilesNotShownAreNamedOnceUntilTheyChange() {
    let (notes, _) = notes(Clock())
    notes.nameUnread("\"a.drillgram.json\" in the folder is not shown. Why.")
    notes.nameUnread("\"a.drillgram.json\" in the folder is not shown. Why.")
    #expect(notes.failures.map(\.words) == ["\"a.drillgram.json\" in the folder is not shown. Why."], "once")
    notes.fail("Another failure.")
    notes.nameUnread("2 files of the folder are not shown:\n• a: Why.\n• b: Why.")
    #expect(notes.failures.map(\.words) == ["Another failure.", "2 files of the folder are not shown:\n• a: Why.\n• b: Why."], "the old card closed, the other kept")
    notes.nameUnread("")
    #expect(notes.failures.map(\.words) == ["Another failure."], "readable again: the card goes")
    let closed = notes.failures.first!.id
    notes.close(closed)
    notes.nameUnread("\"a.drillgram.json\" in the folder is not shown. Why.")
    let shown = notes.failures.first!.id
    notes.close(shown)
    notes.nameUnread("\"a.drillgram.json\" in the folder is not shown. Why.")
    #expect(notes.failures.isEmpty, "closed by the user, not said again while the words stay")
  }
}
