import XCTest

/// "Model views" under View (J98, J88, J144), each read-only and the core's: the tree of the model
/// with its filter, the dependency matrix with what a cell lists, and SysML's requirements where
/// the workspace uses SysML. A box pressed in one opens where the core says, its card selected.
@MainActor final class ModelViewsJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    if name.contains("Requirements") { app.launchEnvironment["DRILLGRAM_IMPORT_FILES"] = try Self.file("car.sysml", Self.car) }
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func line(_ name: String) -> XCUIElement { app.buttons["line: \(name)"] }

  func open(_ entry: String) {
    app.buttons["View"].tap()
    let item = app.buttons[entry]
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), entry)
    item.tap()
  }

  func testTheTreeIsFilteredAndABoxOpensOnItsDiagram() {
    app.buttons["View"].tap()
    XCTAssertTrue(app.buttons["Model tree"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(app.buttons["Dependency matrix"].exists && app.buttons["Model graph"].exists)
    XCTAssertFalse(app.buttons["Requirements"].exists, "no SysML in the example")
    app.buttons["Model tree"].tap()
    XCTAssertTrue(app.navigationBars["Model tree"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(line("Shop API").waitForExistence(timeout: Journey.patience), "nested in Web Shop")
    XCTAssertTrue(line("Customer").exists)
    let filter = app.textFields["Filter"]
    filter.tap()
    filter.typeText("shop api")
    XCTAssertTrue(line("Customer").waitForNonExistence(timeout: Journey.patience), "filtered out")
    XCTAssertTrue(line("Web Shop").exists, "the box it is in kept")
    line("Shop API").tap()
    XCTAssertTrue(app.navigationBars["Model tree"].waitForNonExistence(timeout: Journey.patience), "the tree closed")
    XCTAssertTrue(card("Shop API").waitForSelected(), "its card selected where the core says")
  }

  func testACellOfTheMatrixListsItsConnections() {
    open("Dependency matrix")
    XCTAssertTrue(app.navigationBars["Dependency matrix: Overview"].waitForExistence(timeout: Journey.patience))
    let cell = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "from Customer to Web Shop")).firstMatch
    XCTAssertTrue(cell.waitForExistence(timeout: Journey.patience), "a cell from Customer to Web Shop")
    cell.tap()
    XCTAssertTrue(app.staticTexts["Connections from Customer to Web Shop"].waitForExistence(timeout: Journey.patience), "what it lists")
  }

  /// The names of the columns stay on top and those of the rows on the left while the matrix is
  /// scrolled, as on the web.
  func testTheNamesOfTheMatrixStayInSightWhileItIsScrolled() {
    open("Dependency matrix")
    let row = app.staticTexts["row: Customer"], column = app.staticTexts["column: Customer"]
    XCTAssertTrue(row.waitForExistence(timeout: Journey.patience) && column.exists)
    let (left, top) = (row.frame.minX, column.frame.minY)
    let middle = app.navigationBars["Dependency matrix: Overview"].frame.maxY + 260
    let at = { [app] (x: CGFloat) in app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: middle)) }
    let x = row.frame.maxX + 300
    at(x).press(forDuration: 0.05, thenDragTo: at(x).withOffset(CGVector(dx: 0, dy: -200)))
    XCTAssertEqual(column.frame.minY, top, accuracy: 1, "the columns' names on top")
    at(x).press(forDuration: 0.05, thenDragTo: at(x).withOffset(CGVector(dx: -250, dy: 0)))
    XCTAssertTrue(row.exists)
    XCTAssertEqual(row.frame.minX, left, accuracy: 1, "the rows' names on the left")
    XCTAssertLessThan(column.frame.minX, left + 100, "the columns scrolled")
  }

  func testTheRequirementsOfASysmlModelAndOneOpenedOnItsDiagram() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    app.buttons["More"].tap()
    let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", ["Import", "More"])).firstMatch
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience), "Import or More in the menu")
    if found.label == "More" { found.tap() }
    app.collectionViews.buttons["Import"].tap()
    app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "SysML v2")).firstMatch.tap()
    app.buttons["Open files"].tap()
    XCTAssertTrue(app.buttons["Import model"].waitForEnabled(), "the file in the form")
    app.buttons["Import model"].tap()
    XCTAssertTrue(card("massLimit").waitForExistence(timeout: Journey.patience), "it came in")
    open("Requirements")
    XCTAssertTrue(app.navigationBars["Requirements"].waitForExistence(timeout: Journey.patience))
    let mass = app.buttons["requirement: massLimit"]
    XCTAssertTrue(mass.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(mass.label.contains("R1") && mass.label.contains("vehicle"), "its id and what satisfies it: \(mass.label)")
    XCTAssertTrue(app.buttons["requirement: fuelLimit"].exists, "the one nested in it")
    app.buttons["requirement: fuelLimit"].tap()
    XCTAssertTrue(app.navigationBars["Requirements"].waitForNonExistence(timeout: Journey.patience), "the grid closed")
    XCTAssertTrue(card("fuelLimit").waitForSelected(), "its card selected")
  }

  static func file(_ name: String, _ text: String) throws -> String {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent(name)
    try Data(text.utf8).write(to: file)
    return file.path
  }

  static let car = """
  part def Vehicle;

  part vehicle : Vehicle;

  requirement <'R1'> massLimit {
      doc /* The vehicle shall weigh at most 2000 kg. */
      requirement <'R1.1'> fuelLimit {
          doc /* The fuel shall weigh at most 60 kg. */
      }
  }

  satisfy massLimit by vehicle;
  """
}
