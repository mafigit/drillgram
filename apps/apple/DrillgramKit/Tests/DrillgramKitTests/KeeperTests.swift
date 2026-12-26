import Foundation
import Testing
@testable import DrillgramKit

/// Changes are kept in the file that was opened (#105, stage 4.4): added to its log as the core
/// writes it, through a coordinated, atomic write; what cannot be written loses nothing.
@Suite(.serialized) struct KeeperTests {
  let folder: URL

  init() throws {
    folder = FileManager.default.temporaryDirectory.appendingPathComponent("keeper-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  }

  func file(_ text: String) throws -> URL {
    let url = folder.appendingPathComponent("shop.drillgram.json")
    try Data(text.utf8).write(to: url)
    return url
  }

  static let shop = #"{"format":"drillgram-workspace","version":1,"name":"Shop","exported":"2026-12-01T00:00:00.000Z","entries":["# + "\n" +
    #"{"id":"e1","type":"change","at":"2026-12-01T00:00:00.000Z","event":{"type":"objectAdded","view":"landscape","kind":"box","name":"Shop"}}"# + "\n]}\n"

  /// A session on the file, a change on it, and the entries it made.
  func changed(_ url: URL) async throws -> [Data] {
    let session = try await Session.open(Core.readWorkspaceFile(try Data(contentsOf: url)))
    _ = try await session.change("add_box", Arguments(["name": "Billing"]))
    _ = try await session.change("edit_box", Arguments(["box_id": "Shop", "name": "Web Shop"]))
    _ = try await session.undo()
    return try await session.noted()
  }

  @Test func theChangesOfASessionAreKeptInItsFile() async throws {
    let url = try file(Self.shop)
    let entries = try await changed(url)
    #expect(entries.count == 3, "two changes and a step back")
    let keeper = Keeper(url: url, read: try Data(contentsOf: url))
    try await keeper.keep(entries)
    let read = try Core.readWorkspaceFile(try Data(contentsOf: url))
    #expect(RawJSON.elements(of: read.entries).count == 4)
    let replayed = try Core.open(read)
    #expect(replayed.model.objects.map(\.name).sorted() == ["Billing", "Shop"], "the rename undone")
    let text = String(decoding: try Data(contentsOf: url), as: UTF8.self)
    #expect(text.hasPrefix(#"{"format":"drillgram-workspace","version":1,"name":"Shop","exported":""#))
    #expect(text.contains(#""type":"wentTo""#))
    #expect(!text.contains(#""by":"agent""#), "a person's changes")
    // Kept again: the file is as this app wrote it, and takes more.
    try await keeper.keep([Data(#"{"id":"w2","type":"wentTo","position":2}"#.utf8)])
    #expect(RawJSON.elements(of: try Core.readWorkspaceFile(try Data(contentsOf: url)).entries).count == 5)
  }

  @Test func aCrashInTheMiddleLeavesTheFileAsItWas() async throws {
    let url = try file(Self.shop)
    let keeper = Keeper(url: url, read: try Data(contentsOf: url))
    struct Crash: Error {}
    await keeper.stopping { if $0 == "written beside" { throw Crash() } }
    await #expect(throws: Keeper.Failure.self) { try await keeper.keep([Data(#"{"id":"w","type":"wentTo","position":0}"#.utf8)]) }
    #expect(String(decoding: try Data(contentsOf: url), as: UTF8.self) == Self.shop)
    #expect(try FileManager.default.contentsOfDirectory(atPath: folder.path) == ["shop.drillgram.json"], "nothing left beside it")
    // Once it goes on, the same entries are kept.
    await keeper.stopping(nil)
    try await keeper.keep([Data(#"{"id":"w","type":"wentTo","position":0}"#.utf8)])
    #expect(String(decoding: try Data(contentsOf: url), as: UTF8.self).contains(#""id":"w""#))
  }

  @Test func aReadOnlyFileIsNotWritten() async throws {
    let url = try file(Self.shop)
    try FileManager.default.setAttributes([.posixPermissions: 0o444], ofItemAtPath: url.path)
    defer { try? FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: url.path) }
    let keeper = Keeper(url: url, read: try Data(contentsOf: url))
    await #expect(throws: Keeper.Failure.unwritable("The file is read only.")) { try await keeper.keep([]) }
    #expect(String(decoding: try Data(contentsOf: url), as: UTF8.self) == Self.shop)
  }

  @Test func aFileChangedBehindTheAppIsNotWritten() async throws {
    let url = try file(Self.shop)
    let keeper = Keeper(url: url, read: try Data(contentsOf: url))
    let theirs = Self.shop.replacingOccurrences(of: #""name":"Shop","exported""#, with: #""name":"Their shop","exported""#)
    try Data(theirs.utf8).write(to: url)
    await #expect(throws: Keeper.Failure.changedBehind) { try await keeper.keep([Data(#"{"id":"w","type":"wentTo","position":0}"#.utf8)]) }
    #expect(String(decoding: try Data(contentsOf: url), as: UTF8.self) == theirs, "theirs stays")
  }

  /// What the app says of changes a file does not take, and the way to keep them.
  @Test func whatIsNotWrittenIsSaidWithTheWayToKeepIt() {
    #expect(Keeper.said(Keeper.Failure.changedBehind, file: "Shop.drillgram.json")
      == "Shop.drillgram.json was changed elsewhere since it was opened, so your changes are not written into it. Save a copy to keep them.")
    #expect(Keeper.said(Keeper.Failure.unwritable("The file is read only."), file: "Shop.drillgram.json")
      == "Shop.drillgram.json cannot be written, so your changes are not in it: The file is read only. Save a copy to keep them.")
    #expect(Keeper.said(Keeper.Failure.refused("This workspace was saved by a newer version of Drillgram."), file: "Shop.drillgram.json")
      == "This workspace was saved by a newer version of Drillgram. Your changes are not written into Shop.drillgram.json. Save a copy to keep them.")
  }

  @Test func aFileOfANewerVersionIsNotWritten() async throws {
    let newer = Self.shop.replacingOccurrences(of: #""version":1"#, with: #""version":2"#)
    let url = try file(newer)
    let keeper = Keeper(url: url, read: try Data(contentsOf: url))
    await #expect(throws: Keeper.Failure.refused("This workspace was saved by a newer version of Drillgram. Reload the app to get the newest one, then try again.")) {
      try await keeper.keep([Data(#"{"id":"w","type":"wentTo","position":0}"#.utf8)])
    }
    #expect(String(decoding: try Data(contentsOf: url), as: UTF8.self) == newer)
  }

  /// A file of more changes than a history keeps (1,000): the older ones are where it starts. It
  /// opens with every card and line; undo goes 1,000 changes back and no further; a change made is
  /// noted alone, and a copy with it opens the same again.
  @Test func aFileOfMoreChangesThanAHistoryKeepsOpensWhole() async throws {
    let file = try Core.readWorkspaceFile(LiveCanvasTests.cardsAndLines(1_040))
    let all = Keeper.entries(of: file)
    let whole = try Core.open(file)
    #expect(all.count > 2_000 && whole.model.objects.count == 1_040)
    let session = try await Session.open(file)
    let opened = try await session.shown()
    #expect(opened.workspace.model.objects.count == 1_040, "every card")
    #expect(opened.workspace.model.connections.count == whole.model.connections.count, "every line")
    #expect(opened.workspace == whole)
    #expect(opened.place == Session.Place(cursor: 1_000, length: 1_000, undoFloor: 0))
    #expect(try await session.noted().isEmpty, "the file's own changes are not noted again")
    _ = try await session.change("edit_box", Arguments(["box_id": "Box0", "name": "First"]))
    let made = try await session.noted()
    #expect(made.count == 1, "the change alone")
    let changed = try await session.shown().workspace
    let copy = try await Session.open(Core.readWorkspaceFile(try Keeper.file(named: "Cards", entries: all + made)))
    #expect(try await copy.shown().workspace == changed, "a copy opens the same")
    _ = try await session.tool("move_history", ["action": "go_to", "position": 0])
    let first = try await session.shown()
    #expect(first.place.cursor == 0 && !first.place.canUndo)
    #expect(first.workspace.model.objects.count == 1_040, "the oldest changes stay")
    #expect(first.workspace.model.connections.count == all.count + 1 - 1_000 - 1_040, "1,000 changes back")
    #expect(!first.workspace.model.objects.contains { $0.name == "First" })
  }

  /// The example is never written: a copy of it is a new file, its first entry the example loaded.
  @Test func aCopyOfTheExampleIsAFileOfItsEntries() async throws {
    let example = Session.example()
    let session = try await Session.open(example)
    _ = try await session.change("edit_box", Arguments(["box_id": "Customer", "name": "Reader"]))
    #expect(try await session.shown().place.undoFloor == 1, "the example loaded is not undone")
    let all = Keeper.entries(of: example) + (try await session.noted())
    let copy = try Keeper.file(named: "Example", entries: all)
    #expect(Keeper.fileName(of: "Zoë's Shop") == "zoe-s-shop.drillgram.json")
    let read = try Core.readWorkspaceFile(copy)
    #expect(read.name == "Example")
    #expect(try Core.open(read).model.objects.contains { $0.name == "Reader" })
  }

  /// A workspace's file renamed (J58): its name changed in the file, the name trimmed, `exported`
  /// the time of it, every other member and entry as read, through the same coordinated, atomic write; the file keeps its
  /// own name. No name, or a file changed behind the app, is not written.
  @Test func aFileIsRenamedWithAllElseAsRead() async throws {
    let url = try file(Self.shop)
    let keeper = Keeper(url: url, read: try Data(contentsOf: url))
    try await keeper.rename(to: "  Harbour map ", at: Date(timeIntervalSince1970: 1_798_761_600))
    let text = String(decoding: try Data(contentsOf: url), as: UTF8.self)
    #expect(try Core.readWorkspaceFile(Data(text.utf8)).name == "Harbour map")
    #expect(text.contains(#""exported":"2027-01-01T00:00:00.000Z""#), "written then, as an entry added says")
    #expect(text.contains(#""id":"e1""#))
    #expect(url.lastPathComponent == "shop.drillgram.json")
    await #expect(throws: Keeper.Failure.refused("A workspace has a name of 1 to 200 characters.")) { try await keeper.rename(to: "  ") }
    try await keeper.keep([Data(#"{"id":"w","type":"wentTo","position":0}"#.utf8)])
    #expect(try Core.readWorkspaceFile(try Data(contentsOf: url)).name == "Harbour map", "kept after it")
    try Data(Self.shop.utf8).write(to: url)
    await #expect(throws: Keeper.Failure.changedBehind) { try await keeper.rename(to: "Other") }
  }

  /// A workspace in no file kept by the app itself, so that it outlives the app being ended: its
  /// file made where it is asked, written whole at once, and kept up as an opened file's.
  @Test func aWorkspaceInNoFileIsKeptByTheApp() async throws {
    let place = folder.appendingPathComponent("Kept/In this app.drillgram.json")
    let session = try await Session.open(Session.new(named: "Bookshop"))
    _ = try await session.change("add_box", Arguments(["name": "Shop"]))
    let first = try await session.noted()
    let keeper = try Keeper.start(at: place, named: "Bookshop", entries: first)
    _ = try await session.change("add_box", Arguments(["name": "Billing"]))
    try await keeper.keep(try await session.noted())
    let read = try Core.readWorkspaceFile(try Data(contentsOf: place))
    #expect(read.name == "Bookshop")
    #expect(try Core.open(read) == (try await session.shown().workspace))
    try Keeper.forget(place)
    #expect(!FileManager.default.fileExists(atPath: place.path))
    try Keeper.forget(place)
  }

  /// What the app kept that does not open is put aside under a name of its own, as it was, before
  /// anything is written in its place; one put aside later stays beside it, and the newest is
  /// offered first. Saved elsewhere, it is forgotten.
  @Test func whatDoesNotOpenIsPutAsideAsItWas() throws {
    let place = folder.appendingPathComponent("Aside/In this app.drillgram.json")
    try FileManager.default.createDirectory(at: place.deletingLastPathComponent(), withIntermediateDirectories: true)
    let broken = Data(#"{"name": "Bookshop", "entries": ["#.utf8)
    try broken.write(to: place)
    let first = try Keeper.putAside(place, at: Date(timeIntervalSince1970: 1_000))
    #expect(!FileManager.default.fileExists(atPath: place.path), "its place free")
    #expect(try Data(contentsOf: first) == broken, "as it was")
    #expect(first.lastPathComponent.hasSuffix("In this app.drillgram.json") && first != place)
    let other = Data("not a workspace".utf8)
    try other.write(to: place)
    let second = try Keeper.putAside(place, at: Date(timeIntervalSince1970: 1_000))
    #expect(second != first, "a name of its own, the same second too")
    #expect(try Data(contentsOf: first) == broken, "the first stays")
    #expect(Keeper.putAside(near: place).map(\.lastPathComponent) == [second, first].map(\.lastPathComponent), "the newest first")
    _ = try Keeper.start(at: place, named: "Second", entries: [])
    #expect(try Data(contentsOf: second) == other, "kept apart from what is written in its place")
    try Keeper.forget(second)
    #expect(Keeper.putAside(near: place).map(\.lastPathComponent) == [first.lastPathComponent])
  }

  @Test func theElementsOfAnArrayAreTakenAsWritten() {
    let text = Data(#" [ {"b":1,"a":[2,{"c":"]"}]} , "x,y" ,3, [] ] "#.utf8)
    #expect(RawJSON.elements(of: text).map { String(decoding: $0, as: UTF8.self) } == [#"{"b":1,"a":[2,{"c":"]"}]}"#, #""x,y""#, "3", "[]"])
    #expect(RawJSON.elements(of: Data("[]".utf8)).isEmpty)
    #expect(RawJSON.array(RawJSON.elements(of: text)) == Data(#"[{"b":1,"a":[2,{"c":"]"}]},"x,y",3,[]]"#.utf8))
  }
}
