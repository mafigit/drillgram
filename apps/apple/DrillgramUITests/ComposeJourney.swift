import XCTest

/// A software system compared with a Docker Compose file (J100): "Compare with Docker Compose" in
/// the inspector of a box with containers; what differs is the core's (`compare_with_compose`); "Add"
/// adds the service as a container of the box, one change, and the lists follow the model.
@MainActor final class ComposeJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  func testAServiceNotInTheModelIsAdded() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    card("Web Shop").tap()
    let offered = app.buttons["Compare with Docker Compose"]
    XCTAssertTrue(offered.waitForExistence(timeout: Journey.patience), "a software system with containers offers it")
    offered.tap()
    let file = app.textViews["Docker Compose"]
    XCTAssertTrue(file.waitForExistence(timeout: Journey.patience), "its panel")
    file.tap()
    file.typeText("services:\n  mailer:\n    image: acme/mailer:2\n")
    // Pressable once the field holds the text: it comes after the keys.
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
