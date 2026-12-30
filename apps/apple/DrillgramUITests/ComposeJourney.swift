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

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  /// A Compose file opened from Files into the field (given by its path, as the picker would): a
  /// service not in the model is added. Not typed: on iOS 27.2 typing took the keyboard to the
  /// hardware one's bar, the sheet came down, and the touch on Compare brought the keyboard back,
  /// the sheet up under the finger, and Compare was never pressed.
  func testAServiceNotInTheModelIsAdded() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).yaml")
    try Data("services:\n  mailer:\n    image: acme/mailer:2\n".utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_IMPORT_FILE"] = file.path
    launch()
    openThePanel()
    app.buttons["Open a file"].tap()
    let compare = app.buttons["Compare"]
    XCTAssertTrue(compare.waitForEnabled(), "the file in the field")
    compare.tap()
    let add = app.buttons["Add mailer"]
    XCTAssertTrue(add.waitForExistence(timeout: Journey.patience), "not in the model")
    add.tap()
    XCTAssertTrue(add.waitForNonExistence(timeout: Journey.patience), "the lists follow the model")
    app.buttons["Close"].tap()
    XCTAssertTrue(card("mailer").waitForExistence(timeout: Journey.patience), "a container of Web Shop, shown inside it")
  }
}
