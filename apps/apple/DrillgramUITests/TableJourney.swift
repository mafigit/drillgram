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
  var columns: XCUIElementQuery { app.textFields.matching(identifier: "Column") }

  /// "Table" from "More libraries", found by the core's search, named "orders".
  func addTable() {
    app.buttons["Edit"].tap()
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
    name.typeText("orders\n")
    XCTAssertTrue(card("orders").waitForExistence(timeout: Journey.patience))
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
}
