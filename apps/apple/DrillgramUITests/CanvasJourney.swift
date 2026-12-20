import XCTest

/// The first journey of the iPad app: it opens on the example, its cards are there to find and to
/// tap, and another view of it shows its own cards.
@MainActor final class CanvasJourney: XCTestCase {
  let app = XCUIApplication()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  func testTheExampleOpensWithItsCards() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    XCTAssertTrue(card("Support Desk").exists)
    XCTAssertFalse(card("Customer").isSelected)
  }

  func testATapOnACardSelectsIt() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    card("Customer").tap()
    XCTAssertTrue(card("Customer").wait(for: \.isSelected, toEqual: true, timeout: 5))
    XCTAssertTrue(app.staticTexts["selection"].label.contains("Customer"))
  }

  func testAnotherViewShowsItsOwnCards() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    app.buttons["View"].tap()
    app.buttons["Web Shop"].tap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: 5))
    XCTAssertFalse(card("Support Desk").exists)
  }
}
