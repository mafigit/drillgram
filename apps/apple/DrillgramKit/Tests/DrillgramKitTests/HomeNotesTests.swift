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
  }

  final class Deleted: @unchecked Sendable {
    private let lock = NSLock()
    private var ids: [String] = []
    func add(_ id: String) { lock.withLock { ids.append(id) } }
    var all: [String] { lock.withLock { ids } }
  }

  func notes(_ clock: Clock, open: Set<String> = [], fails: Bool = false) -> (HomeNotes, Deleted) {
    let deleted = Deleted()
    let notes = HomeNotes(sleep: clock.sleep, isOpen: { open.contains($0) }, delete: { id in
      if fails { throw CocoaError(.fileWriteNoPermission) }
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

  @Test func inactiveTheTimeIsNotCounted() async {
    let clock = Clock(), (notes, deleted) = notes(clock)
    notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "x")
    await settle(clock, sleeping: 1)
    notes.active(false)
    clock.pass()
    await notes.idle()
    #expect(deleted.all.isEmpty && notes.shown.count == 1, "its time stood still")
    notes.active(true)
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
    let clock = Clock(), (notes, _) = notes(clock, fails: true)
    for _ in 0..<2 {
      notes.deleteSoon("a", says: "Deleted \"A\".", undo: "Undo", failed: "\"A\" could not be deleted.")
      await settle(clock, sleeping: 1)
      clock.pass()
      await notes.idle()
    }
    #expect(!notes.hidden.contains("a"))
    #expect(notes.failures.count == 2, "said each time")
  }
}
