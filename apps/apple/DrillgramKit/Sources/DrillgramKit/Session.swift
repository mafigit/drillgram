import CoreGraphics
import Foundation
import Observation

/// A thread of its own that runs what it is given one after the other: the core keeps a session's
/// handle, as a history's, on the thread that opened it (core.md, #119), so every ask of a session
/// is made here and never on the main thread.
public final class CoreThread: SerialExecutor, @unchecked Sendable {
  private let condition = NSCondition()
  private var waiting: [() -> Void] = []
  private var thread: Thread!

  public init(name: String) {
    thread = Thread { [unowned self] in self.loop() }
    thread.name = name
    // The core recurses (a parser, a layout): the main thread's stack, not a worker's 512 KB.
    thread.stackSize = 16 << 20
    thread.qualityOfService = .userInitiated
    thread.start()
  }

  public var isCurrent: Bool { Thread.current === thread }

  private func loop() {
    while true {
      condition.lock()
      while waiting.isEmpty { condition.wait() }
      let next = waiting.removeFirst()
      condition.unlock()
      next()
    }
  }

  func add(_ work: @escaping () -> Void) {
    condition.lock()
    waiting.append(work)
    condition.signal()
    condition.unlock()
  }

  public func enqueue(_ job: consuming ExecutorJob) {
    let job = UnownedJob(job), executor = asUnownedSerialExecutor()
    add { job.runSynchronously(on: executor) }
  }

  /// `work` on this thread, its answer awaited.
  public func run<T: Sendable>(_ work: @escaping @Sendable () throws -> T) async throws -> T {
    try await withCheckedThrowingContinuation { done in add { done.resume(with: Result { try work() }) } }
  }
}

/// A session of the core (`session_open`, core.md "The session in the core"): the workspace's
/// history, the view open in it and how the reader looks at it. The app reads through it; it
/// lives on `Session.thread` and is let go of (`session_free`) when no one holds it any more.
public actor Session {
  /// The thread every session is asked on.
  public static let thread = CoreThread(name: "drillgram.session")
  public nonisolated var unownedExecutor: UnownedSerialExecutor { Session.thread.asUnownedSerialExecutor() }

  /// What the app shows of a session: the view open, in the workspace as the session opens it
  /// (a view inside a box made with those around it), and the way back out of it.
  public struct Shown: Sendable, Equatable {
    public let workspace: Workspace
    public let view: String
    public let crumbs: [Core.Crumb]
    /// The view's name (`viewTitle`: "Overview", "Shop API: Checkout") and its diagram's title
    /// ("System Landscape View: Overview").
    public let name: String
    public let title: String
    /// Each view's title, the core's (`viewTitle`): "Overview", "Shop API: Checkout".
    public let titles: [String: String]
    /// Each view's kind, as `read_workspace` says it: "view", "flow", "interaction", "context".
    public let kinds: [String: String]
    /// How the reader looks at it, and the boxes that leaves out.
    public let lens: Lens
    public let hidden: Set<String>
    /// The steps of each flow, by its view, as the core reads them.
    public let flows: [String: [Step]]
    /// Whether it is locked to look at it without changing it (the web's lock, J66).
    public let locked: Bool
    /// Where its history stands.
    public let place: Place
  }

  /// Where a history stands (`session_state`): how many changes are applied, how many it holds,
  /// and the floor undo stops at.
  public struct Place: Sendable, Equatable, Decodable {
    public let cursor: Int
    public let length: Int
    public let undoFloor: Int
    public var canUndo: Bool { cursor > undoFloor }
    public var canRedo: Bool { cursor < length }
    public init(cursor: Int, length: Int, undoFloor: Int) { self.cursor = cursor; self.length = length; self.undoFloor = undoFloor }
  }

  /// A step of a flow (`read_workspace`'s `steps`, `stepsOf`): its number, its words, its
  /// technology, and the boxes at its ends in its direction, a reply's the other way round.
  public struct Step: Decodable, Sendable, Equatable, Identifiable {
    /// Its id, which the tools that change it are given (`step_id`).
    public let id: String
    public let number: Int
    public let text: String
    public let technology: String?
    public let from: String?
    public let to: String?
    /// Against its connection's direction: a reply.
    public let reverse: Bool

    /// The id of its line in the core's scene: `flow <from> <to>`, which it shares with any other
    /// step between the same boxes the same way round.
    public var line: String? { from.flatMap { from in to.map { "flow \(from) \($0)" } } }

    public init(id: String, number: Int, text: String, technology: String?, from: String?, to: String?, reverse: Bool = false) {
      self.id = id; self.number = number; self.text = text; self.technology = technology; self.from = from; self.to = to
      self.reverse = reverse
    }

    enum Keys: String, CodingKey { case id, number, text, technology, from, to, reverse }

    public init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: Keys.self)
      self.init(id: try c.decode(String.self, forKey: .id), number: try c.decode(Int.self, forKey: .number),
                text: try c.decode(String.self, forKey: .text), technology: try c.decodeIfPresent(String.self, forKey: .technology),
                from: try c.decodeIfPresent(String.self, forKey: .from), to: try c.decodeIfPresent(String.self, forKey: .to),
                reverse: try c.decodeIfPresent(Bool.self, forKey: .reverse) ?? false)
    }
  }

  private let handle: Int
  /// The picture the core keeps of the view open for the canvas (`LivePicture`), and that view.
  var picture: (handle: Int, view: String)?
  /// The icons its pieces name, as looked up so far (none where none is drawn by that name).
  /// The icons the core was told there are pictures of (`platform.icons`), for the live picture.
  var iconsGiven: [String]?
  /// What the canvas paints of it (`liveCanvas`), kept up change by change.
  var canvas: LiveCanvas?
  var pictureIcons: [String: Icon?] = [:]

  private init(handle: Int) { self.handle = handle }

  deinit {
    let free = Core.object([("handle", Data("\(handle)".utf8))])
    let picture = picture.map { Core.object([("handle", Data("\($0.handle)".utf8))]) }
    Session.thread.add {
      if let picture { _ = Core.ask("picture_free", picture) }
      _ = Core.ask("session_free", free)
    }
  }

  /// A session on a workspace, its history starting there.
  public static func open(_ workspace: Workspace) async throws -> Session {
    try await opening(Core.object([("base", workspace.json)]))
  }

  /// The example of the catalogue as a file of one entry, the change that loads it, so that its
  /// history begins as the web's (the floor of undo after it) and a copy of it is a file.
  public static func example(at: Date = Date()) -> Core.WorkspaceFile {
    let stamp = ISO8601DateFormatter.withFractionalSeconds.string(from: at)
    let entry = Core.object([("id", Core.text(UUID().uuidString.lowercased())), ("type", Core.text("change")), ("at", Core.text(stamp)),
                             ("event", Data(#"{"type":"exampleLoaded","edition":2,"start":true}"#.utf8))])
    return Core.WorkspaceFile(name: "Example", entries: Data("[".utf8) + entry + Data("]".utf8))
  }

  /// A workspace made from an example of the catalogue (J175 step 1): a file of one entry, the
  /// change that loads it, where it starts: undo does not take it back.
  public static func fromExample(_ id: String, named name: String, edition: Double?, at: Date = Date()) -> Core.WorkspaceFile {
    let stamp = ISO8601DateFormatter.withFractionalSeconds.string(from: at)
    var event: [String: Any] = ["type": "exampleLoaded", "example": id, "start": true]
    if let edition { event["edition"] = edition }
    let loaded = (try? JSONSerialization.data(withJSONObject: event)) ?? Data("{}".utf8)
    let entry = Core.object([("id", Core.text(UUID().uuidString.lowercased())), ("type", Core.text("change")), ("at", Core.text(stamp)), ("event", loaded)])
    return Core.WorkspaceFile(name: name, entries: Data("[".utf8) + entry + Data("]".utf8))
  }

  /// A workspace from nothing (J58): a file of no entries, named so; it opens at its empty Overview.
  public static func new(named name: String) -> Core.WorkspaceFile {
    Core.WorkspaceFile(name: name, entries: Data("[]".utf8))
  }

  /// A session on a workspace's file: the core plays its entries into the session's history, the
  /// changes older than the history keeps where it starts. It notes the entries of its changes for
  /// the file (`session_noted`), and they are a person's.
  public static func open(_ file: Core.WorkspaceFile) async throws -> Session {
    try await opening(Core.object([("entries", file.entries), ("notes", Data("true".utf8))]), person: true)
  }

  private static func opening(_ request: Data, person: Bool = false) async throws -> Session {
    let handle = try await thread.run { () -> Int in
      let said = try Core.said(Core.ask("session_open", request))
      guard let handle = said["handle"] as? Int else { throw CoreError(said) }
      if person {
        let set = try Core.said(Core.ask("session_set", Core.object([("handle", Data("\(handle)".utf8)), ("person", Data("true".utf8))])))
        guard set.isEmpty else { throw CoreError(set) }
      }
      return handle
    }
    return Session(handle: handle)
  }

  /// The entries of the log that what was done since the last ask made (`session_noted`), each
  /// with a new id, as a JSON array: what a workspace's file is to take.
  public func noted() throws -> [Data] {
    func asked(_ ids: [String]) throws -> (entries: Data, left: Int) {
      let answer = Core.ask("session_noted", Core.object([it, ("ids", try JSONSerialization.data(withJSONObject: ids))]))
      guard let entries = RawJSON.member("entries", of: answer), let left = try Core.said(answer)["left"] as? Int else { throw CoreError(try Core.said(answer)) }
      return (entries, left)
    }
    let count = try asked([]).left
    guard count > 0 else { return [] }
    return RawJSON.elements(of: try asked((0..<count).map { _ in UUID().uuidString.lowercased() }).entries)
  }

  /// How many sessions the core keeps.
  public static func kept() async -> Int {
    (try? await thread.run { (try Core.said(Core.ask("session_kept", Data("{}".utf8)))["kept"] as? Int) ?? -1 }) ?? -1
  }

  func onItsThread() -> Bool { Session.thread.isCurrent }

  var it: (String, Data) { ("handle", Data("\(handle)".utf8)) }

  /// The view open and the history's workspace (`session_state`), without its log.
  func state() throws -> (view: String, workspace: Data) {
    let answer = Core.ask("session_state", Core.object([it, ("from", Data("\(Int.max)".utf8))]))
    guard let view = RawJSON.member("view", of: answer), let workspace = RawJSON.member("workspace", of: answer) else {
      throw CoreError(try Core.said(answer))
    }
    return (try JSONDecoder().decode(String.self, from: view), workspace)
  }

  /// How many changes the history holds.
  func length() throws -> Int {
    let said = try Core.said(Core.ask("session_state", Core.object([it, ("from", Data("\(Int.max)".utf8))])))
    guard let length = said["length"] as? Int else { throw CoreError(said) }
    return length
  }

  /// What stands around the view open, as the session says it (`session_shown`): the workspace
  /// with the view opened in it, that view, its name and title, the way down to it, the lens and
  /// the boxes it leaves out; with the titles, kinds and steps of every view (`read_workspace`).
  public func shown() throws -> Shown {
    let answer = Core.ask("session_shown", Core.object([it]))
    struct Said: Decodable {
      let view: String; let title: String; let name: String; let breadcrumb: [Core.Crumb]
      let lens: Lens.Said; let notesHidden: Bool; let hidden: [String]; let locked: Bool
    }
    guard let workspace = RawJSON.member("workspace", of: answer), let said = try? JSONDecoder().decode(Said.self, from: answer) else {
      throw CoreError(try Core.said(answer))
    }
    let read = try views()
    return Shown(workspace: try Workspace(json: workspace), view: said.view, crumbs: said.breadcrumb, name: said.name, title: said.title,
                 titles: read.titles, kinds: read.kinds, lens: Lens(said.lens, notesHidden: said.notesHidden), hidden: Set(said.hidden), flows: read.flows,
                 locked: said.locked, place: try place())
  }

  /// Where the history stands.
  func place() throws -> Place {
    let answer = Core.ask("session_state", Core.object([it, ("from", Data("\(Int.max)".utf8))]))
    guard let place = try? JSONDecoder().decode(Place.self, from: answer) else { throw CoreError(try Core.said(answer)) }
    return place
  }

  /// Locked to look without changing, or open to change (`session_set`'s `locked`, the web's lock).
  public func lock(_ locked: Bool) throws -> Shown {
    let said = try Core.said(Core.ask("session_set", Core.object([it, ("locked", Data("\(locked)".utf8))])))
    guard said.isEmpty else { throw CoreError(said) }
    return try shown()
  }

  /// A change: a tool of the session (`session_tool`, the tools the web's agent uses), its answer
  /// as the core wrote it and what stands around the view then. A refusal is
  /// `CoreError.refused` in the core's words, and changes nothing.
  public func change(_ name: String, _ arguments: Arguments) throws -> (answer: Data, shown: Shown) {
    let answer = try tool(name, json: arguments.json)
    return (answer, try shown())
  }

  /// A step of the history and what it did, in its words: "Undid: Edited "Customer"".
  public struct Moved: Sendable {
    public let words: String
    public let shown: Shown
  }

  /// A step back (`move_history` undo), said in the history's words (J125).
  public func undo() throws -> Moved {
    let at = try place().cursor
    let said = at > 0 ? try said(at: at) : nil
    _ = try tool("move_history", ["action": "undo"])
    return Moved(words: "Undid: \(said ?? "")", shown: try shown())
  }

  /// A step forward again (`move_history` redo).
  public func redo() throws -> Moved {
    let place = try place()
    let said = place.cursor < place.length ? try said(at: place.cursor + 1) : nil
    _ = try tool("move_history", ["action": "redo"])
    return Moved(words: "Redid: \(said ?? "")", shown: try shown())
  }

  /// What an import brought (J162): the session after it, and what came and what was left out in
  /// the web's words where the core says it (an XMI model, a drawing).
  public struct Imported: Sendable {
    public let report: String?
    public let shown: Shown
  }

  /// Another tool's diagram, as text or its file, read by the core and brought onto the open view
  /// as one change (`import_diagram`); what is no such diagram is refused in the core's words.
  public func importDiagram(_ format: String, text: String) throws -> Imported {
    let (answer, shown) = try change("import_diagram", Arguments(["format": format, "text": text]))
    struct Said: Decodable { let report: String? }
    return Imported(report: (try? JSONDecoder().decode(Said.self, from: answer))?.report, shown: shown)
  }

  /// SysML v2 text brought onto the open view as one change (`import_sysml`, J141); the report is
  /// the lines its headers name in vain, in the core's words, one a line, where there are any.
  public func importSysml(text: String) throws -> Imported {
    try importSysml(Arguments(["text": text]))
  }

  /// A model's files (J150), each its name and text, read as one model in the order of their names;
  /// where one does not read, the core's words name it with its line and column.
  public func importSysml(files: [(name: String, text: String)]) throws -> Imported {
    try importSysml(Arguments(["files": files.map { ["name": $0.name, "text": $0.text] }]))
  }

  private func importSysml(_ arguments: Arguments) throws -> Imported {
    let (answer, shown) = try change("import_sysml", arguments)
    struct Said: Decodable { let left_out: [String]? }
    let lines = (try? JSONDecoder().decode(Said.self, from: answer))?.left_out ?? []
    return Imported(report: lines.isEmpty ? nil : lines.joined(separator: "\n"), shown: shown)
  }

  /// A change of the history (J31): its place, counted from 1, its words, its time as the log
  /// has it, and who made it where the log says.
  public struct Change: Decodable, Sendable, Equatable, Identifiable {
    public let position: Int
    public let text: String
    public let at: String?
    public let by: String?
    public var id: Int { position }
  }

  /// Every change of the history, oldest first, as the core reads it (`read_history`, 100 at a time).
  public func history() throws -> [Change] {
    struct Read: Decodable { let total: Int; let entries: [Change] }
    var all: [Change] = []
    while true {
      let read = try JSONDecoder().decode(Read.self, from: try tool("read_history", ["after": all.count, "limit": 100]))
      all += read.entries
      if read.entries.isEmpty || all.count >= read.total { return all }
    }
  }

  /// The history at a place, counted from 1 (0: its start), every change kept (`move_history`'s
  /// `go_to`): the past viewed, or back to now (J149).
  public func go(to position: Int) throws -> Shown {
    _ = try tool("move_history", ["action": "go_to", "position": position])
    return try shown()
  }

  /// "Restore this version" (J149): what comes after the change viewed goes from the history for
  /// good (`session_editor`'s `restore`); nothing at the last change, nor while locked. Whether
  /// anything went, and what stands around the view then.
  public func restore() throws -> (changed: Bool, shown: Shown) {
    let said = try Core.said(try editor("restore"))
    return (said["changed"] as? Bool ?? false, try shown())
  }

  /// What "Notation" offers on the open view (J89, J117), in the web's words (`session_editor`'s
  /// `notations`, the web's `notationMenu`): any shapes or as around it, and C4, then UML's and
  /// SysML's in groups, `used` where the workspace has the language. None on a flow or a sequence.
  public struct NotationMenu: Decodable, Sendable, Equatable {
    public struct Choice: Decodable, Sendable, Equatable, Hashable {
      /// None: no notation of the view's own.
      public let notation: String?
      public let label: String
      public let picked: Bool
    }
    public struct Group: Decodable, Sendable, Equatable {
      public let title: String
      public let used: Bool
      public let choices: [Choice]
      /// The item that adds a sequence of the group's language (J107, J146), in the web's words.
      public let sequence: Sequence?
    }
    public struct Sequence: Decodable, Sendable, Equatable, Hashable {
      public let notation: String
      public let label: String
    }
    /// The view's own notation, and the one it is drawn in (its own, or taken on from around it).
    public let own: String?
    public let drawnIn: String?
    public let choices: [Choice]
    public let groups: [Group]
  }

  public func notations() throws -> NotationMenu? {
    let answer = try editor("notations")
    if String(decoding: answer, as: UTF8.self) == "null" { return nil }
    return try JSONDecoder().decode(NotationMenu.self, from: answer)
  }

  /// What "Examples" offers on the open view (J90, `session_editor`'s `examples`, the web's
  /// `examplesMenu`), in the web's words: its entry under "Import", the sheet's title and words,
  /// whether an example fills the workspace (`here`: it is empty), and why none can come onto this
  /// view (`refused`), which no tool is asked about.
  public struct ExamplesMenu: Decodable, Sendable, Equatable {
    public struct Entry: Decodable, Sendable, Equatable {
      public let label: String
      public let hint: String
      public let group: String
    }
    public let entry: Entry
    public let title: String
    public let says: String
    public let here: Bool
    public let refused: String?
  }

  public func examples() throws -> ExamplesMenu {
    // Its `refused` is part of the menu, not a refusal of the question, as `editor` takes it.
    let answer = Core.ask("session_editor", Core.object([it, ("do", Core.text("examples"))]))
    let said = try Core.said(answer)
    if let why = said["unported"] as? String { throw CoreError.unported(why) }
    if said["error"] != nil { throw CoreError(said) }
    return try JSONDecoder().decode(ExamplesMenu.self, from: answer)
  }

  /// What "From other workspaces" offers on the open view (J99, `session_editor`'s `gather`, the
  /// web's `gatherMenu`): none but on the Overview; the other workspaces listed, those gathered
  /// before marked, the sources, and what to say where there is none.
  public struct GatherMenu: Decodable, Sendable, Equatable {
    public struct Listed: Decodable, Sendable, Equatable { public let id: String; public let name: String; public let gathered: Bool }
    public struct None: Decodable, Sendable, Equatable { public let says: String; public let make: String }
    public struct Source: Decodable, Sendable, Equatable { public let workspace: String; public let name: String; public let now: String }
    public struct Words: Decodable, Sendable, Equatable { public let workspaces, gathered, sources, update, gather, unlisted: String }
    public let entry: ExamplesMenu.Entry
    public let title: String
    public let says: String
    public let workspaces: [Listed]
    public let none: None?
    public let sources: [Source]
    public let words: Words
  }

  public func gatherMenu(current: String?, workspaces: [(id: String, name: String)]) throws -> GatherMenu? {
    let listed = try JSONSerialization.data(withJSONObject: workspaces.map { ["id": $0.id, "name": $0.name] })
    let answer = try editor("gather", [("guest", Data("false".utf8)), ("current", Core.text(current ?? "")), ("workspaces", listed)])
    if String(decoding: answer, as: UTF8.self) == "null" { return nil }
    return try JSONDecoder().decode(GatherMenu.self, from: answer)
  }

  /// What "Move into…" offers for a box (J121, `session_editor`'s `moveInto`), in the core's words:
  /// the top where it stands in a box, then every box it may go into. None for a sticky note or a port.
  public struct MoveMenu: Decodable, Sendable, Equatable {
    public struct Top: Decodable, Sendable, Equatable { public let name, says, about: String }
    public struct Place: Decodable, Sendable, Equatable, Identifiable {
      public let id, name, kind, says, about: String
      public let within: [String]
    }
    public struct Words: Decodable, Sendable, Equatable { public let search, list, none: String }
    public let title: String
    public let says: String
    public let top: Top?
    public let places: [Place]
    public let words: Words
  }

  public func moveMenu(box: String) throws -> MoveMenu? {
    let answer = try editor("moveInto", [("box", Core.text(box))])
    if String(decoding: answer, as: UTF8.self) == "null" { return nil }
    return try JSONDecoder().decode(MoveMenu.self, from: answer)
  }

  /// What the icon picker of a card offers (J36, J76, `session_editor`'s `icons`), in the core's words
  /// and order: the tabs of the sets, what the text finds, at most 72 of them, each with what
  /// `set_box_icons` takes once it is pressed. None for a sticky note.
  public struct IconMenu: Decodable, Sendable, Equatable {
    public struct Tab: Decodable, Sendable, Equatable { public let set: String?; public let name: String }
    public struct Icon: Decodable, Sendable, Equatable, Identifiable {
      public let name, title, set, short, said: String
      public let custom, attached: Bool
      /// The box's icons once it is pressed.
      public let to: [String]
      public var id: String { name }
    }
    public struct Chosen: Decodable, Sendable, Equatable { public let prefix, says: String; public let places: [String] }
    public struct Words: Decodable, Sendable, Equatable {
      public struct Remove: Decodable, Sendable, Equatable { public let workspace, browser, space: String }
      public let title, search, hint, sets, `import`, loading, none, licences: String
      public let remove: Remove
    }
    public let tabs: [Tab]
    public let set: String?
    public let chosen: Chosen?
    public let count: Int
    public let icons: [Icon]
    public let more: String?
    public let words: Words
  }

  /// The menu for `box`; the app's icons (`appIcons`) are given where the core wants them, once.
  public func iconMenu(box: String, text: String = "", set: String? = nil, appIcons: @Sendable () -> Data? = { Icons.bundled?.catalogue() }) throws -> IconMenu? {
    var asked = [("box", Core.text(box)), ("text", Core.text(text))]
    if let set { asked.append(("set", Core.text(set))) }
    let answer = try editor("icons", asked, appIcons: appIcons)
    if String(decoding: answer, as: UTF8.self) == "null" { return nil }
    return try JSONDecoder().decode(IconMenu.self, from: answer)
  }

  /// An editor's question that may want the app's icons: asked again with them where it does.
  func editor(_ request: String, _ asked: [(String, Data)], appIcons: @Sendable () -> Data?) throws -> Data {
    let answer = try editor(request, asked)
    guard RawJSON.member("wants", of: answer) != nil else { return answer }
    guard let icons = appIcons() else { throw CoreError.refused("The app's icons could not be read.") }
    return try editor(request, asked + [("appIcons", icons)])
  }

  /// A shape of "+" (`shapes`, `shapesFound`): its words, and what `add_box` takes for it beside a
  /// name, as the core wrote it.
  public struct Shape: Decodable, Sendable, Equatable, Identifiable {
    public let kind, label: String
    /// What "+" says of it; the quick menu's shapes (J34) say neither: `''` then.
    public let about, says: String
    /// Its library, where it was found by a search.
    public let library: String?
    public let technology, icon, shape: String?
    public let add: RawObject
    public var id: String { "\(library ?? "")\u{0}\(label)" }

    enum CodingKeys: String, CodingKey { case kind, label, about, says, library, technology, icon, shape, add }

    public init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      kind = try c.decode(String.self, forKey: .kind)
      label = try c.decode(String.self, forKey: .label)
      about = try c.decodeIfPresent(String.self, forKey: .about) ?? ""
      says = try c.decodeIfPresent(String.self, forKey: .says) ?? ""
      library = try c.decodeIfPresent(String.self, forKey: .library)
      technology = try c.decodeIfPresent(String.self, forKey: .technology)
      icon = try c.decodeIfPresent(String.self, forKey: .icon)
      shape = try c.decodeIfPresent(String.self, forKey: .shape)
      add = try c.decode(RawObject.self, forKey: .add)
    }
  }

  /// What "+" offers: every library with its shapes, the one first and those with a tab, and its words.
  public struct ShapeMenu: Decodable, Sendable, Equatable {
    public struct Library: Decodable, Sendable, Equatable, Identifiable {
      public let name, about: String
      public let shapes: [Shape]
      public var id: String { name }
    }
    public struct Words: Decodable, Sendable, Equatable { public let title, search, more, none: String }
    public let libraries: [Library]
    public let first: String
    public let tabs: [String]
    public let words: Words
  }

  /// `recent`: the libraries picked last, the newest first; `here`: those picked since the view opened.
  public func shapeMenu(recent: [String], here: [String], appIcons: @Sendable () -> Data? = { Icons.bundled?.catalogue() }) throws -> ShapeMenu {
    let list = { (names: [String]) in try JSONSerialization.data(withJSONObject: names) }
    let answer = try editor("shapes", [("recent", try list(recent)), ("here", try list(here))], appIcons: appIcons)
    return try JSONDecoder().decode(ShapeMenu.self, from: answer)
  }

  /// The shapes a search finds (`shapesFound`), those found by their name first.
  public func shapesFound(_ query: String, appIcons: @Sendable () -> Data? = { Icons.bundled?.catalogue() }) throws -> [Shape] {
    struct Found: Decodable { let shapes: [Shape] }
    return try JSONDecoder().decode(Found.self, from: try editor("shapesFound", [("query", Core.text(query))], appIcons: appIcons)).shapes
  }

  /// "Change kind…" (`kinds`): the kinds of the libraries the workspace uses, each with whether the
  /// box is that now and why it cannot become it, and what `change_box_kind` takes. None for a sticky
  /// note or a port.
  public struct KindMenu: Decodable, Sendable, Equatable {
    public struct Kind: Decodable, Sendable, Equatable, Identifiable {
      public let label, about, says: String
      public let now: Bool
      public let problem: String?
      public let to: RawObject
      public var id: String { says }
    }
    public struct Group: Decodable, Sendable, Equatable, Identifiable {
      public let name: String
      public let shapes: [Kind]
      public var id: String { name }
    }
    public struct Words: Decodable, Sendable, Equatable { public let search, list, now, none: String }
    public let title, says: String
    public let groups: [Group]
    public let words: Words
  }

  public func kindMenu(box: String, appIcons: @Sendable () -> Data? = { Icons.bundled?.catalogue() }) throws -> KindMenu? {
    let answer = try editor("kinds", [("box", Core.text(box))], appIcons: appIcons)
    if String(decoding: answer, as: UTF8.self) == "null" { return nil }
    return try JSONDecoder().decode(KindMenu.self, from: answer)
  }

  /// What "Import icons…" says and allows (J183, `session_editor`'s `importIcons`): what came of the
  /// files, each left out with why, the fields as they show (the prefix made of the set's name until
  /// it is typed), the licences to choose from, what is wrong, and once the set can come in what
  /// `import_icons` takes (`take`) and the picker's tab that shows it (`tab`).
  public struct IconImport: Decodable, Sendable, Equatable {
    public struct Form: Codable, Sendable, Equatable {
      public var name, prefix: String
      public var prefixTyped: Bool
      public var licence, author: String
    }
    public struct Skipped: Decodable, Sendable, Equatable { public let name, reason: String }
    public struct Words: Decodable, Sendable, Equatable {
      public let title, about, files, reading, skipped, name, prefix, licence, licences, author, authorHint, cleaned, cancel, `import`: String
    }
    public let form: Form
    public let ready: String?
    public let skipped: [Skipped]
    public let licences: [String]
    public let problem: String?
    public let take: RawObject?
    public let tab: String?
    public let words: Words
  }

  /// `files`: each by its own name and its text, as read; `form`: the fields as they stand, none at
  /// first; `chosen`: the files were chosen just now (what a set says of itself fills the fields).
  public func importIcons(files: [(name: String, text: String)], form: IconImport.Form?, chosen: Bool) throws -> IconImport {
    let given = try JSONSerialization.data(withJSONObject: files.map { ["name": $0.name, "text": $0.text] })
    var asked = [("files", given), ("chosen", Data((chosen ? "true" : "false").utf8))]
    if let form { asked.append(("form", try JSONEncoder().encode(form))) }
    return try JSONDecoder().decode(IconImport.self, from: try editor("importIcons", asked))
  }

  /// What is said after a gather (`gatherSaid`): a card for each way a workspace was not read, and
  /// the problem where none was.
  public struct GatherSaid: Decodable, Sendable, Equatable {
    public let cards: [String]
    public let problem: String?
  }

  public func gatherSaid(read: Int, unread: [String], later: [String], broken: [String]) throws -> GatherSaid {
    let list = { (names: [String]) in try JSONSerialization.data(withJSONObject: names) }
    // As the web asks it: a list of none is left out, as `later` and `broken` given say a card.
    var asked = [("read", Data("\(read)".utf8)), ("unread", try list(unread))]
    if !later.isEmpty { asked.append(("later", try list(later))) }
    if !broken.isEmpty { asked.append(("broken", try list(broken))) }
    let answer = try editor("gatherSaid", asked)
    return try JSONDecoder().decode(GatherSaid.self, from: answer)
  }

  /// A tool asked with what the client gives it (`client.rs`): its answer, or what it wants of the
  /// client, to be asked again with it.
  func call(_ name: String, _ arguments: Data, client: [(String, Data)]) throws -> (answer: Data?, wants: Data?) {
    let at = ISO8601DateFormatter.withFractionalSeconds.string(from: Date())
    let answer = try Core.measured("session_tool", [
      it, ("name", Core.text(name)), ("arguments", arguments), ("at", Core.text(at)),
    ] + client, measure: Core.measuredWith(Faces.bundled))
    if let answered = RawJSON.member("answer", of: answer) { return (answered, nil) }
    if let wants = RawJSON.member("wants", of: answer) { return (nil, wants) }
    let said = try Core.said(answer)
    if let words = said["refused"] as? String { throw CoreError.refused(words) }
    throw CoreError(said)
  }

  /// An example of the catalogue brought in as one change (`load_example`): it fills an empty
  /// workspace, else comes onto the open view beside what is there.
  public func loadExample(_ id: String) throws -> Shown {
    try change("load_example", Arguments(["example": id])).shown
  }

  /// The open view's notation picked (`set_view_notation`); nil: none of its own.
  public func setNotation(_ notation: String?) throws -> Shown {
    try change("set_view_notation", Arguments(["notation": notation ?? "none"])).shown
  }

  /// What "Add step" offers on the open flow (J13), in the web's words (`session_editor`'s `steps`,
  /// the web's `stepOffers`): the connections it goes along, and the rest it can go along, which the
  /// web finds only by a word. Each by its id and what it says ("Checkout to Basket: Reads [RESP]").
  public struct StepOffers: Decodable, Sendable, Equatable, Identifiable {
    public struct Offer: Decodable, Sendable, Equatable, Hashable, Identifiable {
      public let id: String
      public let says: String
    }
    public let along: [Offer]
    public let elsewhere: [Offer]
    /// What is offered, as one: a form of it is up while it is.
    public var id: [String] { along.map(\.id) + ["|"] + elsewhere.map(\.id) }
  }

  public func stepOffers() throws -> StepOffers {
    try JSONDecoder().decode(StepOffers.self, from: try editor("steps"))
  }

  /// A step added to the open flow along a connection (`add_flow_step`), last.
  public func addStep(along connection: String, text: String, technology: String?, reverse: Bool) throws -> Shown {
    var given: [String: Any] = ["relationship_id": connection, "text": text]
    if let technology, !technology.trimmingCharacters(in: .whitespaces).isEmpty { given["technology"] = technology }
    if reverse { given["reverse"] = true }
    return try change("add_flow_step", Arguments(given)).shown
  }

  /// The comments of the open view (J17), as the core gives them (`session_editor`'s `comments`, the
  /// web's `commentsHere`): its open threads, each with its pin's place (on its card, where that
  /// is now), and the resolved ones.
  public struct Comments: Decodable, Sendable, Equatable {
    public struct Comment: Decodable, Sendable, Equatable, Identifiable {
      public let id: String
      public let author: String
      public let text: String
      public let at: String
    }
    public struct Resolved: Decodable, Sendable, Equatable {
      public let by: String
      public let at: String
    }
    public struct Thread: Decodable, Sendable, Equatable, Identifiable {
      public let id: String
      public let view: String
      public let comments: [Comment]
      public let resolved: Resolved?
      /// Where its pin's tip is, in the diagram's measures; none on a resolved one.
      public let place: Point?
      /// The card it was placed on, by its box's id; none on the canvas.
      public struct Card: Decodable, Sendable, Equatable { public let object: String }
      public let card: Card?
    }
    public let pins: [Thread]
    public let resolved: [Thread]
  }

  public func comments() throws -> Comments {
    try JSONDecoder().decode(Comments.self, from: try editor("comments"))
  }

  /// What a person does to the comments (J17), the web's `CommentEvent`s with the author's name:
  /// no change of the diagram (undo and the history leave it alone), kept in the file all the
  /// same (`session_noted`). Whether anything changed.
  public enum CommentEvent: Sendable {
    /// A new thread at a place of the open view, on the box `card` where it lies on one.
    case started(at: CGPoint, card: String?, author: String, text: String)
    case replied(thread: String, author: String, text: String)
    case resolved(thread: String, author: String)
    case reopened(thread: String)
    case deleted(thread: String)

    /// Its kind, as the web's events name it: "started", "replied", …
    public var kind: String {
      switch self {
      case .started: "started"
      case .replied: "replied"
      case .resolved: "resolved"
      case .reopened: "reopened"
      case .deleted: "deleted"
      }
    }

    var json: [String: Any] {
      switch self {
      case .started(let at, let card, let author, let text):
        var event: [String: Any] = ["type": "started", "thread": UUID().uuidString, "comment": UUID().uuidString, "at": ["x": at.x, "y": at.y], "author": author, "text": text]
        if let card { event["card"] = card }
        return event
      case .replied(let thread, let author, let text):
        return ["type": "replied", "thread": thread, "comment": UUID().uuidString, "author": author, "text": text]
      case .resolved(let thread, let author): return ["type": "resolved", "thread": thread, "author": author]
      case .reopened(let thread): return ["type": "reopened", "thread": thread]
      case .deleted(let thread): return ["type": "deleted", "thread": thread]
      }
    }
  }

  public func comment(_ event: CommentEvent) throws -> Bool {
    let at = ISO8601DateFormatter.withFractionalSeconds.string(from: Date())
    let said = try Core.said(try editor("comment", [("event", try JSONSerialization.data(withJSONObject: event.json)), ("at", Core.text(at))]))
    return said["changed"] as? Bool ?? false
  }

  /// A SysML view's filters and viewpoints saved (J147, `create_view` with `view_id` and `sysml`):
  /// the boxes the filters leave out leave the view. One that does not read is refused, in the
  /// core's words, and nothing changes.
  /// `metaclass`: what it is ("ViewUsage", "ViewDefinition"); `home`: the box it is a view of, ""
  /// for the Overview; nil, as it is.
  public func saveSysmlView(_ view: String, filters: [String], viewpoints: [String], doc: String? = nil, aliases: [String]? = nil,
                            metaclass: String? = nil, home: String? = nil) throws -> Shown {
    var sysml: [String: Any] = ["filters": filters, "viewpoints": viewpoints]
    if let doc { sysml["doc"] = doc }
    if let aliases { sysml["aliases"] = aliases }
    if let metaclass { sysml["metaclass"] = metaclass }
    var given: [String: Any] = ["view_id": view, "sysml": sysml]
    if let home { given["inside_box_id"] = home }
    return try change("create_view", Arguments(given)).shown
  }

  /// What the SysML view's form offers (J147, `session_editor`'s `sysmlView`), in the web's words:
  /// what it is ("view", "view def", one with why it waits), and the boxes it can be a view of,
  /// the Overview without an id. None on a view of no SysML data.
  public struct SysmlViewChoices: Decodable, Sendable, Equatable {
    public struct Metaclass: Decodable, Sendable, Equatable, Hashable {
      public let metaclass: String
      public let label: String
      public let picked: Bool
      public let problem: String?
    }
    public struct Home: Decodable, Sendable, Equatable, Hashable {
      public let id: String?
      public let name: String
      public let picked: Bool
    }
    public let metaclasses: [Metaclass]
    public let homes: [Home]
  }

  public func sysmlViewChoices() throws -> SysmlViewChoices? {
    let answer = try editor("sysmlView")
    if String(decoding: answer, as: UTF8.self) == "null" { return nil }
    return try JSONDecoder().decode(SysmlViewChoices.self, from: answer)
  }

  /// What the panel of an interaction offers (J107, `session_editor`'s `interaction`), in the web's
  /// words: the message kinds, the operations of each lifeline a message can call, the fragments'
  /// operators with their help and what each asks, the other interactions a `ref` names, and
  /// whether a message is asked when it is sent ("At"). None on a view of no interaction.
  public struct InteractionPanel: Decodable, Sendable, Equatable {
    public struct Kind: Decodable, Sendable, Equatable, Hashable { public let kind: String; public let label: String }
    public struct Operator: Decodable, Sendable, Equatable, Hashable {
      public let `operator`: String
      public let help: String
      /// "operand": one guard with its messages; "operands": more can be added; "interaction": a ref's.
      public let asks: String
    }
    public struct Named: Decodable, Sendable, Equatable, Hashable { public let id: String; public let name: String }
    public let kinds: [Kind]
    /// By the lifeline a message goes to; none there, no "Operation".
    public let operations: [String: [String]]
    public let operators: [Operator]
    public let interactions: [Named]
    public let timed: Bool
  }

  public func interactionPanel() throws -> InteractionPanel? {
    let answer = try editor("interaction")
    if String(decoding: answer, as: UTF8.self) == "null" { return nil }
    return try JSONDecoder().decode(InteractionPanel.self, from: answer)
  }

  /// The interaction of the open view, as the core reads it (`read_diagram`): its lifelines by their
  /// boxes' ids and its messages in their order. None on a view of no interaction.
  public struct Interaction: Decodable, Sendable, Equatable {
    public struct Message: Decodable, Sendable, Equatable, Identifiable {
      public let id: String
      public let number: Int
      public let kind: String
      public let from: String
      public let to: String
      public let text: String
      public let operation: String?
      public let at: Double?
    }
    /// A combined fragment (J107): its operator, its operands each a guard and the messages in it;
    /// a `ref` names an interaction in its text, `no_interaction` the core's words where none is so.
    public struct Fragment: Decodable, Sendable, Equatable, Identifiable {
      public struct Operand: Decodable, Sendable, Equatable {
        public let guard_: String?
        public let messageIds: [String]
        enum CodingKeys: String, CodingKey { case guard_ = "guard", messageIds = "message_ids" }
      }
      public let id: String
      public let `operator`: String
      public let operands: [Operand]
      public let text: String?
      public let noInteraction: String?
      enum CodingKeys: String, CodingKey { case id, `operator`, operands, text, noInteraction = "no_interaction" }
    }
    public let id: String
    public let lifelines: [String]
    public let messages: [Message]
    public let fragments: [Fragment]
  }

  public func interaction() throws -> Interaction? {
    struct Read: Decodable { let interaction: Interaction? }
    return try JSONDecoder().decode(Read.self, from: try tool("read_diagram", [:])).interaction
  }

  /// What a native editor asks of the session beside its canvas, or does on it, that is no tool
  /// of the agent's (`session_editor`, the web's menus and panels): its answer as written. A
  /// refusal is `CoreError.refused` in the core's words.
  func editor(_ request: String, _ more: [(String, Data)] = []) throws -> Data {
    let answer = Core.ask("session_editor", Core.object([it, ("do", Core.text(request))] + more))
    if let said = try? Core.said(answer) {
      if let words = said["refused"] as? String { throw CoreError.refused(words) }
      if let why = said["unported"] as? String { throw CoreError.unported(why) }
      if said["error"] != nil { throw CoreError(said) }
    }
    return answer
  }

  /// The history's words for the change at `position`, counted from 1 (`read_history`).
  public func said(at position: Int) throws -> String? {
    struct Entry: Decodable { let position: Int; let text: String }
    struct Read: Decodable { let entries: [Entry] }
    let read = try JSONDecoder().decode(Read.self, from: try tool("read_history", ["after": position - 1, "limit": 1]))
    return read.entries.first { $0.position == position }?.text
  }

  /// What "Delete" on cards of the view open takes with it, as the web's editor asks it: its title,
  /// its words (`deletion_impact`: `deletionImpact`, `impactText`), and whether it asks first, as
  /// the web's does where it takes the cards off another view or steps off a flow (J88).
  public struct Deleting: Sendable, Equatable {
    public let title: String
    public let text: String?
    public let asks: Bool
  }

  public func deleting(_ cards: [String]) throws -> Deleting {
    let shown = Core.ask("session_shown", Core.object([it]))
    guard let workspace = RawJSON.member("workspace", of: shown), let view = RawJSON.member("view", of: shown) else {
      throw CoreError(try Core.said(shown))
    }
    let answer = Core.ask("deletion_impact", Core.object([
      ("workspace", workspace), ("view", view), ("objects", try JSONSerialization.data(withJSONObject: cards)),
    ]))
    struct Impact: Decodable { let views: Int; let steps: Int }
    struct Said: Decodable { let impact: Impact; let text: String? }
    guard let said = try? JSONDecoder().decode(Said.self, from: answer) else {
      let said = try Core.said(answer)
      if let why = said["unported"] as? String { throw CoreError.unported(why) }
      throw CoreError(said)
    }
    let names = try Workspace(json: workspace).model.objects
    let name = cards.count == 1 ? (names.first { $0.id == cards[0] }?.name ?? cards[0]) : nil
    return Deleting(title: name.map { "Delete \"\($0)\"?" } ?? "Delete \(cards.count) cards?", text: said.text,
                    asks: said.text != nil && (said.impact.views > 0 || said.impact.steps > 0))
  }

  /// An event of the editor's own, as the web's DiagramEditor.vue dispatches it (`session_event`),
  /// written in the reference's order of keys: whether it changed anything, and what stands
  /// around the view then. A refusal is `CoreError.refused` in the core's words.
  public func event(json event: Data) throws -> (changed: Bool, shown: Shown) {
    let at = ISO8601DateFormatter.withFractionalSeconds.string(from: Date())
    let said = try Core.said(Core.ask("session_event", Core.object([it, ("event", event), ("at", Core.text(at))])))
    if let words = said["refused"] as? String { throw CoreError.refused(words) }
    if let why = said["unported"] as? String { throw CoreError.unported(why) }
    guard let changed = said["changed"] as? Bool else { throw CoreError(said) }
    return (changed, try shown())
  }

  /// "Delete" on cards of a view, as the web's editor does it (`cardsRemoved`).
  public func removeCards(_ cards: [String], from view: String) throws -> (changed: Bool, shown: Shown) {
    try event(json: Core.object([
      ("type", Core.text("cardsRemoved")), ("view", Core.text(view)), ("objects", try JSONSerialization.data(withJSONObject: cards)),
    ]))
  }

  /// A box of the model the view open can take, and where it stands: "Overview" or "Inside Web Shop › API".
  public struct Offer: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let name: String
    public let kind: String
    public let `where`: String
  }

  /// What "Add existing object" offers on the view open (`session_look`'s `placeable`), the
  /// Overview's first, as the web's list.
  public func placeable() throws -> [Offer] {
    let answer = Core.ask("session_look", Core.object([it, ("do", Core.text("placeable"))]))
    if let offers = try? JSONDecoder().decode([Offer].self, from: answer) { return offers }
    let said = try Core.said(answer)
    if let why = said["unported"] as? String { throw CoreError.unported(why) }
    throw CoreError(said)
  }

  /// Where a box is used (`find_usages`): the views it stands on, how, and its lines.
  public struct Usages: Sendable, Equatable {
    public struct View: Decodable, Sendable, Equatable {
      public let viewId: String
      public let title: String
      /// `card`, `around` (from outside the box the view is of), `lifted`, `deployed`.
      public let `as`: String
      enum CodingKeys: String, CodingKey { case viewId = "view_id", title, `as` }
    }
    public let views: [View]
    public let relationships: Int
    /// The flows it has steps in, by their titles.
    public let flows: [String]
  }

  public func usages(of box: String) throws -> Usages {
    struct Flow: Decodable { let title: String? }
    struct Read: Decodable { let views: [Usages.View]; let relationships: [RawRelationship]; let flows: [Flow] }
    struct RawRelationship: Decodable { let id: String }
    let read = try JSONDecoder().decode(Read.self, from: try tool("find_usages", ["box_id": box]))
    return Usages(views: read.views, relationships: read.relationships.count, flows: read.flows.compactMap(\.title))
  }


  /// The title and the kind of each view, as `read_workspace` gives them.
  private func views() throws -> (titles: [String: String], kinds: [String: String], flows: [String: [Step]]) {
    struct View: Decodable { let id: String; let title: String; let kind: String; let steps: [Step]? }
    struct Read: Decodable { let views: [View] }
    let read = try JSONDecoder().decode(Read.self, from: try tool("read_workspace"))
    return (Dictionary(read.views.map { ($0.id, $0.title) }, uniquingKeysWith: { a, _ in a }),
            Dictionary(read.views.map { ($0.id, $0.kind) }, uniquingKeysWith: { a, _ in a }),
            Dictionary(read.views.compactMap { view in view.steps.map { (view.id, $0) } }, uniquingKeysWith: { a, _ in a }))
  }

  /// An entry of the key: its id (`kind:person`), its words, and what the workspace says it means.
  public struct KeyEntry: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    public let meaning: String?
  }

  /// What the key asks where an entry's meaning is written (J92, `session_editor`'s `key`): what C4
  /// means by a kind, by the entry's id, and what it asks of any other. The same on every view.
  public struct KeyWords: Decodable, Sendable, Equatable {
    public let about: [String: String]
    public let asks: String
    /// The field's placeholder for an entry, as the core says: `about[id] ?? asks`.
    public func placeholder(of entry: String) -> String { about[entry] ?? asks }
  }

  public func keyWords() throws -> KeyWords {
    try JSONDecoder().decode(KeyWords.self, from: try editor("key"))
  }

  /// The key of the view open as the reader sees it (`read_diagram`'s `key`, `keyNow`).
  public func key() throws -> [KeyEntry] {
    struct Read: Decodable { let key: [KeyEntry] }
    return try JSONDecoder().decode(Read.self, from: try tool("read_diagram")).key
  }

  /// A file of the view open: its name and its bytes.
  public struct File: Sendable {
    public let name: String
    public let data: Data
  }

  private var facesGiven = false

  /// The view open as an SVG, as the core exports it (`export_diagram`) through the lens, with
  /// the faces of the fonts it uses and the pictures of its icons, which the session is given
  /// first (`session_set`'s `platform`, as the web gives its page's).
  public func svg(faces: Faces?, icons: Icons?) throws -> File {
    var platform: [(String, Data)] = []
    if !facesGiven, let faces { platform.append(("faces", try faces.platform())) }
    let (_, workspace) = try state()
    if let icons { platform.append(("icons", try JSONSerialization.data(withJSONObject: icons.urls(for: try Workspace(json: workspace)), options: .sortedKeys))) }
    if !platform.isEmpty {
      let said = try Core.said(Core.ask("session_set", Core.object([it, ("platform", Core.object(platform))])))
      guard said.isEmpty else { throw CoreError(said) }
      facesGiven = facesGiven || faces != nil
      iconsGiven = nil
    }
    struct Read: Decodable { let file_name: String; let text: String }
    let read = try JSONDecoder().decode(Read.self, from: try tool("export_diagram", ["format": "svg"]))
    return File(name: read.file_name, data: Data(read.text.utf8))
  }

  /// Another lens (`session_set`): how the reader looks, the workspace as it was.
  public func set(_ lens: Lens) throws -> Shown {
    let said = try Core.said(Core.ask("session_set", Core.object([it, ("lens", lens.session), ("notesHidden", Data("\(lens.notesHidden)".utf8))])))
    guard said.isEmpty else { throw CoreError(said) }
    return try shown()
  }

  /// Another view, by its id (`open_view`); one that is not there is refused in the session's words.
  public func open(view: String) throws -> Shown {
    _ = try tool("open_view", ["view_id": view])
    return try shown()
  }

  /// The view inside a box, opened from its card (`open_view` with `inside_box_id`, `drillDown`).
  public func open(inside box: String) throws -> Shown {
    _ = try tool("open_view", ["inside_box_id": box])
    return try shown()
  }

  /// A tool of the session, its answer as the core wrote it. `{refused}` is `CoreError.refused`,
  /// `{unported}` `CoreError.unported`; what no font of the core draws is measured in its rounds.
  func tool(_ name: String, _ arguments: [String: Any] = [:]) throws -> Data {
    try tool(name, json: try JSONSerialization.data(withJSONObject: arguments))
  }

  func tool(_ name: String, json arguments: Data) throws -> Data {
    let at = ISO8601DateFormatter.withFractionalSeconds.string(from: Date())
    let answer = try Core.measured("session_tool", [
      it, ("name", Core.text(name)), ("arguments", arguments), ("at", Core.text(at)),
    ], measure: Core.measuredWith(Faces.bundled))
    if let answered = RawJSON.member("answer", of: answer) { return answered }
    let said = try Core.said(answer)
    if let words = said["refused"] as? String { throw CoreError.refused(words) }
    throw CoreError(said)
  }
}

extension ISO8601DateFormatter {
  /// `new Date().toISOString()`: milliseconds and Z.
  static var withFractionalSeconds: ISO8601DateFormatter {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter
  }
}

/// A JSON object of the core's answer passed on whole to a tool (what `add_box`, `change_box_kind`
/// or `import_icons` takes for a shape or a set): nothing of it is read in Swift.
public struct RawObject: Decodable, Sendable, Equatable {
  public let json: Data

  public init(from decoder: Decoder) throws {
    json = try JSONEncoder().encode(Value(from: decoder))
  }

  /// The tool's arguments: this object with `more` beside it.
  public func arguments(adding more: [String: Any]) -> Arguments { Arguments(dictionary(adding: more)) }

  /// The same as a dictionary, for what takes one.
  public func dictionary(adding more: [String: Any]) -> [String: Any] {
    var object = (try? JSONSerialization.jsonObject(with: json) as? [String: Any]) ?? [:]
    for (key, value) in more { object[key] = value }
    return object
  }

  /// Any JSON value, read and written again as it was.
  private indirect enum Value: Codable {
    case null, bool(Bool), number(Double), text(String), list([Value]), object([String: Value])
    init(from decoder: Decoder) throws {
      let single = try decoder.singleValueContainer()
      if single.decodeNil() { self = .null }
      else if let bool = try? single.decode(Bool.self) { self = .bool(bool) }
      else if let number = try? single.decode(Double.self) { self = .number(number) }
      else if let text = try? single.decode(String.self) { self = .text(text) }
      else if let list = try? single.decode([Value].self) { self = .list(list) }
      else { self = .object(try single.decode([String: Value].self)) }
    }
    func encode(to encoder: Encoder) throws {
      var single = encoder.singleValueContainer()
      switch self {
      case .null: try single.encodeNil()
      case .bool(let bool): try single.encode(bool)
      case .number(let number): try single.encode(number)
      case .text(let text): try single.encode(text)
      case .list(let list): try single.encode(list)
      case .object(let object): try single.encode(object)
      }
    }
  }
}

/// The arguments of a tool, as JSON: `NSNull()` is `null`.
public struct Arguments: Sendable {
  public let json: Data
  public init(_ object: [String: Any]) {
    json = (try? JSONSerialization.data(withJSONObject: object, options: .sortedKeys)) ?? Data("{}".utf8)
  }
}

/// Work done one after the other in the order it was asked for, however long each takes: two
/// changes pressed at once keep their order (docs/agents/design.md). `waiting` says how many are
/// asked and not done, for what shows that they are being worked on.
@Observable @MainActor public final class Changes {
  @ObservationIgnored private var last: Task<Void, Never>?
  public private(set) var waiting = 0
  public init() {}

  public func run(_ work: @escaping @MainActor () async -> Void) {
    let before = last
    waiting += 1
    last = Task {
      await before?.value
      await work()
      waiting -= 1
    }
  }

  /// Once everything asked so far is done.
  public func settled() async { await last?.value }
}

#if canImport(UIKit)
/// The system's undo (⌘Z, ⇧⌘Z, the Edit menu, a three-finger swipe) as a session's history: it can
/// undo where the history can, and undoing asks the session (`move_history`), as the bar's Undo
/// does. It keeps no actions of its own.
@MainActor public final class SessionUndo: UndoManager {
  private let can: (Bool) -> Bool
  private let move: (Bool) -> Void
  /// `can(back)`: whether a step back (true) or forward can be taken now; `move(back)` takes it.
  public init(can: @escaping (Bool) -> Bool, move: @escaping (Bool) -> Void) {
    self.can = can
    self.move = move
    super.init()
  }
  public override var canUndo: Bool { can(true) }
  public override var canRedo: Bool { can(false) }
  public override func undo() { move(true) }
  public override func redo() { move(false) }
}
#endif
