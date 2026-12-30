import Foundation
import Testing
@testable import DrillgramKit

/// A database table's columns (J56): what a row of its form offers, what the tools take of the
/// rows, and lines pasted into a name are the core's (`session_editor`'s `columns`, `columnsPasted`).
@Suite struct ColumnsTests {
  let row = { (name: String, type: String, key: String) in DatabaseColumn(name: name, type: type, key: key) }

  @Test func aRowOffersTheKeysByTheirSignsAndTheUsualTypes() async throws {
    let session = try await Session.open(try Core.loadExample())
    let menu = try await session.columnsMenu()
    #expect(menu.keys.first == .init(key: "", sign: "–"), "none first")
    #expect(menu.keys.map(\.key) == ["", "primary", "foreign", "unique"])
    #expect(menu.types.contains("uuid") && menu.types.contains("timestamptz"))
    #expect(menu.take == nil)
  }

  /// What `edit_box` takes of the rows: none without a name, nothing empty.
  @Test func theToolsTakeTheRowsWithANameOnly() async throws {
    let session = try await Session.open(try Core.loadExample())
    let menu = try await session.columnsMenu([row("id", "uuid", "primary"), row("", "", ""), row("total", "", "")])
    #expect(menu.take == [row("id", "uuid", "primary"), row("total", "", "")])
  }

  /// Lines of a CREATE TABLE pasted into the name of the empty row: a column each, in its place;
  /// the last one gets the cursor. One line the field takes itself.
  @Test func pastedLinesBecomeColumns() async throws {
    let session = try await Session.open(try Core.loadExample())
    let text = "CREATE TABLE orders (\n  id uuid PRIMARY KEY,\n  customer_id uuid REFERENCES customers,\n  total numeric\n);"
    let pasted = try #require(try await session.columnsPasted(text, at: 0, into: [row("", "", "")]))
    #expect(pasted.columns == [row("id", "uuid", "primary"), row("customer_id", "uuid", "foreign"), row("total", "numeric", "")])
    #expect(pasted.focus == 2)
    #expect(try await session.columnsPasted("id", at: 0, into: [row("", "", "")]) == nil)
  }

  /// A table's columns given to `edit_box` as the core takes them, read back from the box.
  @Test func aTablesColumnsAreSavedAndReadBack() async throws {
    let session = try await Session.open(try Session.new(named: "Shop"))
    _ = try await session.change("add_box", Arguments(["name": "orders", "kind": "box", "shape": "table"]))
    let table = try #require(try await session.shown().workspace.model.objects.first { $0.name == "orders" })
    let take = try #require(try await session.columnsMenu([row("id", "uuid", "primary")]).take)
    let encoded = try JSONSerialization.jsonObject(with: JSONEncoder().encode(take))
    _ = try await session.change("edit_box", Arguments(["box_id": table.id, "columns": encoded]))
    let saved = try #require(try await session.shown().workspace.model.objects.first { $0.id == table.id })
    #expect(saved.columns == [row("id", "uuid", "primary")])
  }

  /// What came into a name, its text against the row's name before, as the web's paste gives the
  /// core only what was pasted: a Return in the middle of "customer" is a line break alone, a list
  /// pasted behind "id" its lines alone.
  @Test func whatCameInIsTheTextBetweenWhatStayed() {
    #expect(DatabaseColumn.typedIn("cust\nomer", over: "customer") == "\n")
    #expect(DatabaseColumn.typedIn("id\nb int\nc text", over: "id") == "\nb int\nc text")
    #expect(DatabaseColumn.typedIn("a uuid\nb int", over: "") == "a uuid\nb int")
    #expect(DatabaseColumn.typedIn("idx", over: "id") == "x")
    #expect(DatabaseColumn.typedIn("total", over: "total") == "")
  }

  /// A column without a key or a type is saved too: what is not said is left out, as the core writes
  /// the rows it takes (the tools refuse an empty key).
  @Test func aColumnWithoutKeyOrTypeIsSaved() async throws {
    let session = try await Session.open(try Session.new(named: "Shop"))
    _ = try await session.change("add_box", Arguments(["name": "orders", "kind": "box", "shape": "table"]))
    let table = try #require(try await session.shown().workspace.model.objects.first { $0.name == "orders" })
    let take = try #require(try await session.columnsMenu([row("total", "", "")]).take)
    let encoded = try JSONSerialization.jsonObject(with: JSONEncoder().encode(take))
    _ = try await session.change("edit_box", Arguments(["box_id": table.id, "columns": encoded]))
    let saved = try #require(try await session.shown().workspace.model.objects.first { $0.id == table.id })
    #expect(saved.columns == [row("total", "", "")])
  }
}
