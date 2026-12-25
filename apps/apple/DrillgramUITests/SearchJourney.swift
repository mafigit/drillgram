import XCTest

/// The search (#105, stage 4.2): a box found by a part of its name across the workspace; a tap on
/// it opens the view that shows it, with its card selected and in sight.
@MainActor final class SearchJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func crumb(_ label: String) -> XCUIElement { app.buttons["crumb: \(label)"] }

  func search(_ text: String) {
    app.buttons["Search"].tap()
    let field = app.textFields["Search"]
    // Typed into whatever has the cursor: it fails unless the field takes it by itself.
    XCTAssertTrue(field.waitForKeys(), "the search takes the keys")
    app.typeText(text)
  }

  func testAFoundBoxOpensTheViewThatShowsItWithItsCardSelectedAndInSight() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    search("catal")
    let found = app.buttons["found: Catalogue"]
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(found.label, "Catalogue, Shop API", "where it is, in the core's title of its view")
    keep("found")
    found.tap()
    XCTAssertTrue(card("Catalogue").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(crumb("Shop API").isSelected)
    XCTAssertTrue(card("Catalogue").wait(for: \.isSelected, toEqual: true, timeout: Journey.patience))
    XCTAssertEqual(app.staticTexts["selection"].label, "Selected: Catalogue")
    XCTAssertTrue(app.windows.firstMatch.frame.contains(card("Catalogue").frame), "in sight")
    keep("gone to")
  }

  func testABoxOnTheViewOpenIsSelectedThere() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    search("CUSTOMER")
    let found = app.buttons["found: Customer"]
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(found.label, "Customer, Person", "on the view open: what it is")
    found.tap()
    XCTAssertTrue(card("Customer").wait(for: \.isSelected, toEqual: true, timeout: Journey.patience))
    XCTAssertTrue(crumb("Overview").isSelected)
  }

  func testNothingFoundSaysSo() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    search("no such box")
    XCTAssertTrue(app.staticTexts["No object found."].waitForExistence(timeout: Journey.patience))
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
