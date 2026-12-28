import Foundation

/// What is to be written of one workspace: where (a file of its own, or the app's folder of
/// workspaces, its file there made on the first change, or at once), the entries of its changes not
/// yet written, and whether its file is made. It belongs to the writing, not to the screen: another
/// workspace taking its place leaves it to finish, in order; a failure is told to it alone, once,
/// with its name, and nothing more is written; every entry stays for a copy.
public actor Kept {
  public typealias Failed = @Sendable (_ kept: Kept, _ error: Error) async -> Void

  /// A file saved of it that does not hold every change: its copy in the folder stays.
  public struct NotWhole: Error, Equatable {}

  /// Its name: the one its file is made with, where none is made yet.
  public private(set) var name: String
  private let folder: FolderServer?
  private var keeper: Keeper?
  /// Its id in the folder, once its file is there.
  public private(set) var id: String?
  /// Every entry of its log as the app knows it: for a copy.
  public private(set) var everything: [Data]
  private var waiting: [Data]
  private var wantMade = false
  /// While its file is being emptied: nothing else is written into it.
  private var clearing = false
  public private(set) var failure: Error?
  private var writing: Task<Void, Never>?
  private let failed: Failed

  /// One in no file, to be kept in `folder`: its file made with the first change (or `makeNow`),
  /// `entries` the log it has so far, all written then.
  public init(newIn folder: FolderServer, named name: String, entries: [Data], failed: @escaping Failed = { _, _ in }) {
    self.folder = folder
    self.name = name
    everything = entries
    waiting = entries
    self.failed = failed
    Self.writers.add(self)
  }

  /// One whose file is there: a file of the person's, or one of the folder (`id`). `entries`: its
  /// log as read, in the file already.
  public init(keeper: Keeper, named name: String, entries: [Data], id: String? = nil, folder: FolderServer? = nil, failed: @escaping Failed = { _, _ in }) {
    self.folder = folder
    self.keeper = keeper
    self.name = name
    self.id = id
    everything = entries
    waiting = []
    self.failed = failed
    Self.writers.add(self)
  }

  /// The writings of every workspace, so that one opened again, by its folder's id or a file's URL,
  /// and Home's list wait for what is still being written: else its file is read before that write,
  /// and the next is taken for a change made elsewhere. Held weakly; registered as each is made.
  final class Writers: @unchecked Sendable {
    private let lock = NSLock()
    private var all: [Weak] = []
    struct Weak { weak var kept: Kept? }
    func add(_ kept: Kept) { lock.withLock { all = all.filter { $0.kept != nil } + [Weak(kept: kept)] } }
    var kept: [Kept] { lock.withLock { all.compactMap(\.kept) } }
  }
  static let writers = Writers()

  /// Once what is still being written into the file at `url` is done.
  public static func settled(at url: URL) async {
    let path = url.standardizedFileURL.path
    for kept in writers.kept where await kept.url?.standardizedFileURL.path == path { await kept.settled() }
  }

  /// Whether it is kept in `folder`.
  func isIn(_ folder: FolderServer) -> Bool { self.folder === folder }

  /// Its file, where there is one.
  public var url: URL? { keeper?.url }

  /// The entries of changes just made, written after those before them.
  public func take(_ entries: [Data]) {
    guard !entries.isEmpty else { return }
    everything += entries
    waiting += entries
    write()
  }

  /// Its file in the folder made now, without a change (a new workspace, J165).
  public func makeNow() async throws {
    wantMade = true
    write()
    await settled()
    if let failure { throw failure }
  }

  /// Once every write asked so far is done, or the first failure ended them.
  public func settled() async {
    while let running = writing { await running.value }
  }

  /// Whether its file is there yet (one in no file is made with its first change).
  public var made: Bool { keeper != nil }

  /// Its name changed in its file, once its writes are done (`keep_rule`'s `rename`).
  /// Where none is made yet, it is made with the new name: never a second file.
  public func rename(to name: String) async throws {
    await settled()
    if let failure { throw failure }
    if let keeper { try await keeper.rename(to: name) }
    self.name = name
  }

  /// Everything of it gone (J43), once its writes are done: its file in the folder emptied by the
  /// folder's own Clear, a person's file written anew with its name and no entry (`keep_rule`'s
  /// `file`), one not made yet left unmade. Its name stays; what comes after is written after nothing.
  /// The entries go only once the file is emptied: a clear that fails takes nothing away, and what
  /// comes in while it waits is written after it, into the emptied file.
  public func clear() async throws {
    await settled()
    if let failure { throw failure }
    let before = everything.count
    clearing = true
    defer {
      clearing = false
      write()
    }
    if let keeper {
      if let folder, let id {
        try await folder.clear(id)
        let place = folder.file(of: id)
        self.keeper = Keeper(url: place, read: try Data(contentsOf: place))
      } else {
        try await keeper.clear(named: name)
      }
    }
    everything.removeFirst(before)
  }

  /// Kept in the file `saved` from now on: once its writes are done, and only where that file holds
  /// every entry, its copy in the folder goes. A failure, or a file without them all, is thrown and
  /// the copy stays.
  public func leave(for saved: URL) async throws {
    await settled()
    // Nothing of it in the folder: nothing to leave there, nothing to say of a copy.
    guard let id, let folder else { return }
    if let failure { throw failure }
    let scoped = saved.startAccessingSecurityScopedResource()
    defer { if scoped { saved.stopAccessingSecurityScopedResource() } }
    let held = Keeper.entries(of: try Core.readWorkspaceFile(Data(contentsOf: saved)))
    func same(_ a: Data, _ b: Data) -> Bool {
      ((try? JSONSerialization.jsonObject(with: a)) as? NSDictionary) == ((try? JSONSerialization.jsonObject(with: b)) as? NSDictionary)
    }
    guard held.count >= everything.count, zip(held, everything).allSatisfy(same) else { throw NotWhole() }
    try await folder.remove(id)
    self.id = nil
  }

  private func write() {
    guard writing == nil, failure == nil, !clearing else { return }
    writing = Task { await run() }
  }

  /// One write at a time: its file made where it is not, then what waits added to it.
  private func run() async {
    while failure == nil, keeper == nil ? (wantMade || !waiting.isEmpty) : !waiting.isEmpty {
      do {
        if keeper == nil { try await make() }
        if let keeper, !waiting.isEmpty {
          let taking = waiting
          try await keeper.keep(taking)
          waiting.removeFirst(taking.count)
        }
      } catch {
        failure = error
        await failed(self, error)
      }
    }
    writing = nil
  }

  private func make() async throws {
    guard let folder else { throw CoreError.refused("\(name) has no place to be kept.") }
    let made = try await folder.create(named: name)
    id = made.id
    // When it was opened is Home's mark only: its failing keeps nothing from being written.
    try? await folder.opened(made.id)
    let place = folder.file(of: made.id)
    keeper = Keeper(url: place, read: try Data(contentsOf: place))
  }
}
