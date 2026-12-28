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

  private let seconds: Duration
  private let sleep: Sleep
  private let isOpen: @Sendable (String) async -> Bool
  private let delete: @Sendable (String) async throws -> Void
  private var runs: [UUID: @MainActor () -> Void] = [:]
  private var asleep: Set<UUID> = []
  private var tasks: [Task<Void, Never>] = []
  private var isActive = true

  public init(seconds: Duration = .seconds(5), sleep: @escaping Sleep = { try await Task.sleep(for: $0) },
              isOpen: @escaping @Sendable (String) async -> Bool, delete: @escaping @Sendable (String) async throws -> Void) {
    self.seconds = seconds
    self.sleep = sleep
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
  public func close(_ id: UUID) { failures.removeAll { $0.id == id } }

  /// The app active or not: inactive, no note's time is counted.
  public func active(_ now: Bool) {
    isActive = now
    if now { for note in shown where !asleep.contains(note.id) { count(note) } }
  }

  /// Once what was started is done: for tests.
  func idle() async {
    while !tasks.isEmpty {
      let all = tasks
      tasks = []
      for task in all { await task.value }
    }
  }

  private func add(_ note: Note, run: @escaping @MainActor () -> Void) {
    shown.append(note)
    runs[note.id] = run
    count(note)
  }

  private func count(_ note: Note) {
    guard isActive else { return }
    asleep.insert(note.id)
    let sleep = sleep, seconds = seconds
    tasks.append(Task { [weak self] in
      try? await sleep(seconds)
      self?.woke(note)
    })
  }

  private func woke(_ note: Note) {
    asleep.remove(note.id)
    // Undone meanwhile, or the app not active: its time is not over.
    guard shown.contains(where: { $0.id == note.id }), isActive else { return }
    shown.removeAll { $0.id == note.id }
    runs.removeValue(forKey: note.id)
    guard let id = note.deleting else { return }
    let isOpen = isOpen, delete = delete
    tasks.append(Task { [weak self] in
      if await isOpen(id) {
        self?.back(id, "\(note.failed) It is open in a window of this app.")
        return
      }
      do { try await delete(id) } catch {
        self?.back(id, "\(note.failed) \(error.localizedDescription)")
      }
    })
  }

  private func back(_ id: String, _ words: String) {
    hidden.remove(id)
    fail(words)
  }
}

extension HomeNotes {
  /// The app's notes, one for all its windows: what the folder of workspaces deletes, not where it is
  /// open in a window.
  public static let home = HomeNotes(seconds: .seconds(5), sleep: sleepFor, isOpen: openInAWindow, delete: deleteFromFolder)

  nonisolated private static func sleepFor(_ time: Duration) async throws { try await Task.sleep(for: time) }
  nonisolated private static func openInAWindow(_ id: String) async -> Bool { OpenWorkspaces.shared.isOpen(id) }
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
