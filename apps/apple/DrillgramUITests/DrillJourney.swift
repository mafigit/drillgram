import XCTest

/// Into a box and back out (#115): a double tap on a card opens the view inside its box, as
/// "Open" in the bar does for the selected card, and the breadcrumb in the bar leads back out.
@MainActor final class DrillJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func crumb(_ label: String) -> XCUIElement { app.buttons["crumb: \(label)"] }

  func testADoubleTapOnACardOpensTheViewInsideIt() {
    XCTAssertTrue(card("Web Shop").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(app.navigationBars["Overview"].exists, "the bar's title is the session's: the Overview, as the web says")
    XCTAssertTrue(crumb("Overview").exists, "the breadcrumb starts at the Overview")
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(card("Support Desk").exists)
    XCTAssertTrue(crumb("Web Shop").exists)
    XCTAssertEqual(app.staticTexts["selection"].label, "Nothing selected", "the view opened has nothing selected")
    keep("inside Web Shop")
  }

  /// While editing too, a double tap on a card opens it: with nothing selected before, and with
  /// another card selected, its inspector open beside the canvas.
  func testADoubleTapOpensACardWhileEditingWithNothingSelected() {
    XCTAssertTrue(card("Web Shop").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: Journey.patience), "opened")
    XCTAssertTrue(crumb("Web Shop").exists)
  }

  func testADoubleTapOpensACardWhileEditingWithAnotherSelected() {
    XCTAssertTrue(card("Web Shop").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    card("Customer").tap()
    XCTAssertTrue(app.textFields["Name"].waitForExistence(timeout: Journey.patience), "the inspector of Customer")
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: Journey.patience), "opened")
    XCTAssertTrue(crumb("Web Shop").exists)
  }

  func testOpenInTheBarOpensTheSelectedCard() {
    XCTAssertTrue(card("Web Shop").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(app.buttons["Open"].isEnabled, "nothing selected, nothing to open")
    card("Web Shop").tap()
    XCTAssertEqual(app.buttons["Open"].label, "Open Web Shop")
    app.buttons["Open"].tap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: Journey.patience))
  }

  /// Two levels down, each crumb leads back to its level, and the last one is where the view is.
  func testTheBreadcrumbLeadsBackOutLevelByLevel() {
    XCTAssertTrue(card("Web Shop").waitForExistence(timeout: Journey.patience))
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: Journey.patience))
    card("Shop API").doubleTap()
    XCTAssertTrue(card("Catalogue").waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(["Overview", "Web Shop", "Shop API"].map { crumb($0).exists }, [true, true, true])
    XCTAssertTrue(crumb("Shop API").isSelected, "the last crumb is the view shown")
    keep("inside Shop API")
    crumb("Web Shop").tap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(crumb("Shop API").exists, "back out, the crumb below is gone")
    crumb("Overview").tap()
    XCTAssertTrue(card("Support Desk").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(crumb("Web Shop").exists)
    keep("back on the Overview")
  }

  /// A box with nothing inside opens onto a view the core makes: what it uses around it, as on
  /// the web. The way back is there.
  func testABoxWithNothingInsideOpensOntoAViewMadeForIt() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    card("Customer").doubleTap()
    XCTAssertTrue(crumb("Customer").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(card("Support Desk").exists)
    XCTAssertFalse(card("Warehouse").exists)
    keep("inside Customer")
    crumb("Overview").tap()
    XCTAssertTrue(card("Warehouse").waitForExistence(timeout: Journey.patience))
  }

  /// A view picked in the bar opens through the session (#119), with the way back out of it: the
  /// Checkout view inside Shop API, the crumbs down to Shop API, the box it is in, the Overview
  /// again from the first.
  func testAViewPickedInTheBarOpensWithItsWayBackOut() {
    XCTAssertTrue(card("Web Shop").waitForExistence(timeout: Journey.patience))
    app.buttons["View"].tap()
    app.buttons["view: Shop API: Checkout"].tap()
    XCTAssertTrue(app.navigationBars["Shop API: Checkout"].waitForExistence(timeout: Journey.patience), "the core's title of the view")
    XCTAssertEqual(["Overview", "Web Shop", "Shop API"].map { crumb($0).exists }, [true, true, true])
    XCTAssertTrue(crumb("Shop API").isSelected, "the crumb of the box the view is in")
    XCTAssertFalse(card("Support Desk").exists)
    crumb("Overview").tap()
    XCTAssertTrue(card("Support Desk").waitForExistence(timeout: Journey.patience))
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
