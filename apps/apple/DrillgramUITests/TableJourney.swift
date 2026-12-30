import XCTest

/// A database table with its columns (J56): a box with the shape "Table" has its columns in the
/// inspector, a row each, key, name and type; Return in a row saves and starts the next. What a row
/// offers and what is saved of the rows are the core's (`columns`).
@MainActor final class TableJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  /// The rows' names, by their identifier: a name of more than a line is a text view to XCUITest.
  var columns: XCUIElementQuery { app.descendants(matching: .any).matching(identifier: "Column") }

  /// "Table" from "More libraries", found by the core's search, named "orders" or as given.
  func addTable(named given: String = "orders", editing: Bool = false) {
    if !editing { app.buttons["Edit"].tap() }
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    app.buttons["Add"].tap()
    let menu = app.collectionViews.firstMatch
    let more = app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'More libraries'")).firstMatch
    XCTAssertTrue(Journey.scrolledTo(more, in: menu, swipes: 15), "at the end")
    more.tap()
    let search = app.searchFields.firstMatch
    XCTAssertTrue(search.waitForExistence(timeout: Journey.patience))
    search.tap()
    search.typeText("table")
    let table = app.buttons["Add Table"]
    XCTAssertTrue(table.waitForExistence(timeout: Journey.patience), "found")
    table.tap()
    XCTAssertTrue(card("Table").waitForExistence(timeout: Journey.patience))
    let name = app.textFields["Name"]
    XCTAssertTrue(name.waitForKeys(), "the name takes the keys")
    name.typeText("\(given)\n")
    XCTAssertTrue(card(given).waitForExistence(timeout: Journey.patience))
  }

  func testATableIsGivenItsColumns() {
    addTable()
    // A row to start with.
    XCTAssertTrue(columns.firstMatch.waitForExistence(timeout: Journey.patience), "the table's columns")
    XCTAssertEqual(columns.count, 1)
    columns.firstMatch.tap()
    columns.firstMatch.typeText("id")
    let type = app.textFields.matching(NSPredicate(format: "label BEGINSWITH 'Type of'")).firstMatch
    type.tap()
    type.typeText("uuid\n")
    XCTAssertTrue(Journey.until { self.columns.count == 2 }, "Return starts the next row")
    let key = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Key of id'")).firstMatch
    XCTAssertTrue(key.waitForExistence(timeout: Journey.patience))
    key.tap()
    let primary = app.buttons.matching(NSPredicate(format: "label == 'PK'")).firstMatch
    XCTAssertTrue(primary.waitForExistence(timeout: Journey.patience), "the core's signs")
    primary.tap()
    // Saved: another card selected and this one again, the row is the table's.
    card("Customer").tap()
    XCTAssertTrue(app.textFields["Name"].waitForValue(["Customer"]))
    card("orders").tap()
    XCTAssertTrue(columns.firstMatch.waitForValue(["id"]), "kept: \(String(describing: columns.firstMatch.value))")
    XCTAssertTrue(type.waitForValue(["uuid"]))
    XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Key of id'")).firstMatch.value as? String, "PK", "its key")
  }

  /// The name of row `at`, and its type.
  func name(_ at: Int) -> XCUIElement { columns.element(boundBy: at) }
  func type(_ at: Int) -> XCUIElement { app.textFields.matching(NSPredicate(format: "label BEGINSWITH 'Type of'")).element(boundBy: at) }

  /// A name typed without Return and left by a tap on another card is the table's.
  func testANameLeftByATapOnAnotherCardIsKept() {
    addTable()
    XCTAssertTrue(name(0).waitForExistence(timeout: Journey.patience))
    name(0).tap()
    name(0).typeText("id")
    card("Customer").tap()
    XCTAssertTrue(app.textFields["Name"].waitForValue(["Customer"]))
    card("orders").tap()
    XCTAssertTrue(name(0).waitForValue(["id"]), "kept: \(String(describing: name(0).value))")
  }

  /// Return with the cursor inside a name starts the next row and keeps the name whole: the line
  /// break alone goes to the core, which reads no column in it.
  func testReturnInsideANameKeepsItWhole() {
    addTable()
    XCTAssertTrue(name(0).waitForExistence(timeout: Journey.patience))
    name(0).tap()
    name(0).typeText("customer")
    for _ in 0..<4 { name(0).typeKey(XCUIKeyboardKey.leftArrow.rawValue, modifierFlags: []) }
    name(0).typeText("\n")
    XCTAssertTrue(Journey.until { self.columns.count == 2 }, "the next row")
    XCTAssertTrue(name(0).waitForValue(["customer"]), "whole: \(String(describing: name(0).value))")
  }

  /// The row with the keys removed, the last one: the app goes on, and one removal is one change,
  /// said in the history's words, not "Nothing changed." after it.
  func testRemovingTheLastRowWhileItHasTheKeys() {
    addTable()
    XCTAssertTrue(name(0).waitForExistence(timeout: Journey.patience))
    name(0).tap()
    name(0).typeText("id")
    type(0).tap()
    type(0).typeText("uuid\n")
    XCTAssertTrue(Journey.until { self.columns.count == 2 })
    name(1).typeText("total")
    type(1).tap()
    type(1).typeText("numeric\n")
    XCTAssertTrue(Journey.until { self.columns.count == 3 }, "both saved, a row after them")
    name(1).tap()
    let report = app.descendants(matching: .any)["said report"]
    app.buttons["Remove the column total"].tap()
    XCTAssertTrue(Journey.until { self.columns.count == 2 }, "removed, the app goes on")
    var was = report.label
    let still = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      MainActor.assumeIsolated { let now = report.label; defer { was = now }; return now == was }
    }, object: nil)
    XCTAssertEqual(XCTWaiter().wait(for: [still], timeout: Journey.patience), .completed)
    XCTAssertFalse(report.label.contains("Nothing changed."), "one removal, one change: \(report.label)")
  }

  /// From a table of three columns, the keys in its last, to a table of one: the app goes on and
  /// shows the second's one column.
  func testFromATableOfThreeColumnsToOneOfOne() {
    addTable()
    XCTAssertTrue(name(0).waitForExistence(timeout: Journey.patience))
    name(0).tap()
    name(0).typeText("sku\n")
    XCTAssertTrue(Journey.until { self.columns.count == 2 })
    addTable(named: "items", editing: true)
    XCTAssertTrue(name(0).waitForExistence(timeout: Journey.patience))
    name(0).tap()
    name(0).typeText("id\n")
    XCTAssertTrue(Journey.until { self.columns.count == 2 })
    name(1).typeText("total\n")
    XCTAssertTrue(Journey.until { self.columns.count == 3 })
    name(2).typeText("note")
    card("orders").tap()
    XCTAssertTrue(app.textFields["Name"].waitForValue(["orders"]), "the app goes on")
    XCTAssertTrue(Journey.until { self.columns.count == 1 }, "its one column: \(self.columns.count)")
    XCTAssertTrue(name(0).waitForValue(["sku"]))
  }

  var said: XCUIElement { app.descendants(matching: .any)["said report"] }
  var undo: XCUIElement { app.buttons.matching(identifier: "Undo").firstMatch }

  /// A column typed and taken back, then another card: nothing is sent.
  func testAColumnTypedAndTakenBackChangesNothing() {
    addTable()
    XCTAssertTrue(name(0).waitForExistence(timeout: Journey.patience))
    let before = said.label
    name(0).tap()
    name(0).typeText("x" + XCUIKeyboardKey.delete.rawValue)
    card("Customer").tap()
    XCTAssertTrue(app.textFields["Name"].waitForValue(["Customer"]))
    card("orders").tap()
    XCTAssertTrue(app.textFields["Name"].waitForValue(["orders"]))
    XCTAssertEqual(said.label, before, "nothing changed")
  }

  /// A column typed without Return, then Lock: the column is there.
  func testAColumnTypedThenLockedIsKept() {
    addTable()
    XCTAssertTrue(name(0).waitForExistence(timeout: Journey.patience))
    name(0).tap()
    name(0).typeText("id")
    app.buttons["Lock"].tap()
    XCTAssertTrue(app.buttons["Edit"].waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    card("orders").tap()
    XCTAssertTrue(name(0).waitForValue(["id"]), "saved before the lock: \(String(describing: name(0).value))")
  }

  /// A column saved, the next one typed, Undo while it has the keys, then the field left: the undo
  /// stands, and what was typed goes with it.
  func testAnUndoWhileAColumnIsTypedStands() {
    addTable()
    XCTAssertTrue(name(0).waitForExistence(timeout: Journey.patience))
    name(0).tap()
    name(0).typeText("id\n")
    XCTAssertTrue(Journey.until { self.columns.count == 2 }, "saved, the next row")
    name(1).typeText("total")
    undo.tap()
    card("Customer").tap()
    XCTAssertTrue(app.textFields["Name"].waitForValue(["Customer"]))
    card("orders").tap()
    XCTAssertTrue(app.textFields["Name"].waitForValue(["orders"]))
    XCTAssertTrue(Journey.until { self.columns.count == 1 }, "one row: \(self.columns.count)")
    XCTAssertFalse(name(0).value as? String == "id", "the undo stands")
  }
}
