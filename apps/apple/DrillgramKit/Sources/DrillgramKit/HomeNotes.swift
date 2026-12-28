import Foundation
import Observation

/// Home's notes after a copy or a delete (J165), shared by Home and the screen under it. A delete
/// takes the row off at once and is carried out only when its own note goes, its seconds counted
/// while the app is active (each note its own time, one above the other); its "Undo" takes it back
/// meanwhile, also once Home is closed. Carried out, it stays off the lists; one that is open in a
/// window of the app by then, or that fails, comes back and is said, each time. The app ended before
/// a note went deletes nothing: the workspace is still there at the next start.
@MainActor @Observable public final class HomeNotes {
  public typealias Sleep = @Sendable (Duration) async throws -> Void

  public struct Note: Identifiable, Sendable {
    public let id = UUID()
    public let says: String
    public let action: String
    /// A delete's workspace, or none (a copy's note).
    let deleting: String?
    let failed: String
  }

  public struct Failure: Identifiable, Sendable {
    public let id = UUID()
    public let words: String
  }

  public private(set) var shown: [Note] = []
  /// Deleted, or to be: not listed.
  public private(set) var hidden: Set<String> = []
  /// Each failure said, until it is closed.
  public private(set) var failures: [Failure] = []
  /// What `nameUnread` said last, and its card.
  private var named: (words: String, card: UUID?) = ("", nil)

  private let seconds: Duration
  private let sleep: Sleep
  /// Waits for the last writes of a workspace, before it is asked whether it is open and removed.
  private let settle: @Sendable (String) async -> Void
  private let isOpen: @Sendable (String) async -> Bool
  private let delete: @Sendable (String) async throws -> Void
  private var runs: [UUID: @MainActor () -> Void] = [:]
  /// The number of each note's newest count: the end of an older one (begun before the app went
  /// inactive) counts for nothing.
  private var counts: [UUID: Int] = [:]
  /// What is still going, by its own id: dropped when done.
  private var tasks: [UUID: Task<Void, Never>] = [:]
  /// Each window, active or not: active is when any is, and while none has said.
  private var windows: [UUID: Bool] = [:]
  private var isActive: Bool { windows.isEmpty || windows.values.contains(true) }

  public init(seconds: Duration = .seconds(5), sleep: @escaping Sleep = { try await Task.sleep(for: $0) },
              settle: @escaping @Sendable (String) async -> Void = { _ in },
              isOpen: @escaping @Sendable (String) async -> Bool, delete: @escaping @Sendable (String) async throws -> Void) {
    self.seconds = seconds
    self.sleep = sleep
    self.settle = settle
    self.isOpen = isOpen
    self.delete = delete
  }

  /// `id` off the lists now, deleted when its note goes; `failed`: what is said where it is not.
  public func deleteSoon(_ id: String, says: String, undo: String, failed: String) {
    hidden.insert(id)
    add(Note(says: says, action: undo, deleting: id, failed: failed), run: { [weak self] in self?.hidden.remove(id) })
  }

  /// A note with an action and nothing to carry out (a copy's "Open").
  public func say(_ says: String, action: String, run: @escaping @MainActor () -> Void) {
    add(Note(says: says, action: action, deleting: nil, failed: ""), run: run)
  }

  /// Its action pressed: done, and its delete, if any, never carried out.
  public func act(_ id: UUID) {
    guard let at = shown.firstIndex(where: { $0.id == id }) else { return }
    shown.remove(at: at)
    runs.removeValue(forKey: id)?()
  }

  public func fail(_ words: String) { failures.append(Failure(words: words)) }
  /// The folder's files not shown, on one card, once (useWorkspaces.ts, `nameUnread`): said again
  /// only when the words change, the card before closed; "" closes it.
  public func nameUnread(_ words: String) {
    guard words != named.words else { return }
    if let id = named.card { close(id) }
    named = (words, nil)
    guard !words.isEmpty else { return }
    let card = Failure(words: words)
    failures.append(card)
    named.card = card.id
  }
  public func close(_ id: UUID) { failures.removeAll { $0.id == id } }

  /// A window active or not. Once none is, every note's count ends; once one is again, each starts
  /// its full time anew. A window gone says false.
  public func active(_ now: Bool, window: UUID) {
    let was = isActive
    windows[window] = now
    guard isActive != was else { return }
    for note in shown {
      counts[note.id, default: 0] += 1
      if isActive { count(note) }
    }
  }

  /// Once what was started is done but `sleeping` counts still asleep: for tests.
  func idle(sleeping: Int = 0) async {
    while tasks.count > sleeping { await Task.yield() }
  }

  /// The words of what went wrong: a refusal's own, else the system's.
  public nonisolated static func said(_ error: Error) -> String {
    switch error {
    case let refused as FolderServer.Refused: refused.words
    case CoreError.refused(let words): words
    default: error.localizedDescription
    }
  }

  private func add(_ note: Note, run: @escaping @MainActor () -> Void) {
    shown.append(note)
    runs[note.id] = run
    count(note)
  }

  private func count(_ note: Note) {
    guard isActive else { return }
    counts[note.id, default: 0] += 1
    let number = counts[note.id] ?? 0
    let sleep = sleep, seconds = seconds
    run { [weak self] in
      try? await sleep(seconds)
      await self?.woke(note, count: number)
    }
  }

  /// A task kept until it is done.
  private func run(_ work: @escaping @Sendable () async -> Void) {
    let id = UUID()
    tasks[id] = Task { [weak self] in
      await work()
      await self?.done(id)
    }
  }

  private func done(_ id: UUID) { tasks[id] = nil }

  private func woke(_ note: Note, count number: Int) {
    // Undone meanwhile, the app not active, or an older count: its time is not over.
    guard shown.contains(where: { $0.id == note.id }), isActive, counts[note.id] == number else { return }
    counts[note.id] = nil
    shown.removeAll { $0.id == note.id }
    runs.removeValue(forKey: note.id)
    guard let id = note.deleting else { return }
    let settle = settle, isOpen = isOpen, delete = delete
    run { [weak self] in
      // Its last writes first; then asked whether it is open, right before it is removed.
      await settle(id)
      if await isOpen(id) {
        await self?.back(id, "\(note.failed) It is open in a window of this app.")
        return
      }
      do { try await delete(id) } catch {
        await self?.back(id, "\(note.failed) \(HomeNotes.said(error))")
      }
    }
  }

  private func back(_ id: String, _ words: String) {
    hidden.remove(id)
    fail(words)
  }
}

extension HomeNotes {
  /// The app's notes, one for all its windows: what the folder of workspaces deletes, not where it is
  /// open in a window.
  public static let home = HomeNotes(seconds: .seconds(5), sleep: sleepFor, settle: settleInFolder, isOpen: openInAWindow, delete: deleteFromFolder)

  nonisolated private static func sleepFor(_ time: Duration) async throws { try await Task.sleep(for: time) }
  nonisolated private static func openInAWindow(_ id: String) async -> Bool { OpenWorkspaces.shared.isOpen(id) }
  /// The last writes of one just left, which would make its file again after it.
  nonisolated private static func settleInFolder(_ id: String) async { await FolderServer.inThisApp.settled(for: id) }
  nonisolated private static func deleteFromFolder(_ id: String) async throws { try await FolderServer.inThisApp.remove(id) }
}

/// The workspaces open in the app's windows, by window: one open in any is not deleted.
public final class OpenWorkspaces: @unchecked Sendable {
  public static let shared = OpenWorkspaces()
  private let lock = NSLock()
  private var byWindow: [UUID: String] = [:]
  public init() {}
  /// What `window` has open now; none: nothing of the folder.
  public func hold(_ id: String?, in window: UUID) { lock.withLock { byWindow[window] = id } }
  public func isOpen(_ id: String) -> Bool { lock.withLock { byWindow.values.contains(id) } }
}
