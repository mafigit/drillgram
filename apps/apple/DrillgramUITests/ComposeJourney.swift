import XCTest

/// A software system compared with a Docker Compose file (J100): "Compare with Docker Compose" in
/// the inspector of a box with containers; what differs is the core's (`compare_with_compose`); "Add"
/// adds the service as a container of the box, one change, and the lists follow the model.
@MainActor final class ComposeJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
  }

  func launch() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  /// Editing, Web Shop's panel of the comparison open.
  func openThePanel() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    card("Web Shop").tap()
    let offered = app.buttons["Compare with Docker Compose"]
    XCTAssertTrue(offered.waitForExistence(timeout: Journey.patience), "a software system with containers offers it")
    offered.tap()
    XCTAssertTrue(app.textViews["Docker Compose"].waitForExistence(timeout: Journey.patience), "its panel")
  }

  /// A Compose file opened from Files into the field (given by its path, as the picker would).
  func testAComposeFileIsOpenedIntoTheField() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).yaml")
    try Data("services:\n  mailer:\n    image: acme/mailer:2\n".utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_IMPORT_FILE"] = file.path
    launch()
    openThePanel()
    app.buttons["Open a file"].tap()
    let compare = app.buttons["Compare"]
    XCTAssertTrue(compare.waitForEnabled(), "the file in the field")
    compare.tap()
    XCTAssertTrue(app.buttons["Add mailer"].waitForExistence(timeout: Journey.patience), "compared")
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  func testAServiceNotInTheModelIsAdded() {
    launch()
    openThePanel()
    let file = app.textViews["Docker Compose"]
    file.tap()
    file.typeText("services:\n  mailer:\n    image: acme/mailer:2\n")
    // Pressed once the field holds all of the file: its text comes after the keys, and Compare is
    // pressable from the first letter on.
    let whole = Expected(predicate: NSPredicate(format: "value CONTAINS 'acme/mailer:2'"), object: file)
    XCTAssertEqual(Waiter().wait(for: [whole], timeout: Journey.patience), .completed, "the file typed")
    let compare = app.buttons["Compare"]
    XCTAssertTrue(compare.waitForEnabled(), "Compare, the file typed")
    compare.tap()
    let add = app.buttons["Add mailer"]
    XCTAssertTrue(add.waitForExistence(timeout: Journey.patience), "not in the model")
    add.tap()
    XCTAssertTrue(add.waitForNonExistence(timeout: Journey.patience), "the lists follow the model")
    app.buttons["Close"].tap()
    XCTAssertTrue(card("mailer").waitForExistence(timeout: Journey.patience), "a container of Web Shop, shown inside it")
  }
}
