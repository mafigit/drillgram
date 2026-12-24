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
    XCTAssertTrue(card("Web Shop").waitForExistence(timeout: 10))
    XCTAssertTrue(app.navigationBars["Overview"].exists, "the bar's title is the session's: the Overview, as the web says")
    XCTAssertTrue(crumb("Overview").exists, "the breadcrumb starts at the Overview")
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: 5))
    XCTAssertFalse(card("Support Desk").exists)
    XCTAssertTrue(crumb("Web Shop").exists)
    XCTAssertEqual(app.staticTexts["selection"].label, "Nothing selected", "the view opened has nothing selected")
    keep("inside Web Shop")
  }

  func testOpenInTheBarOpensTheSelectedCard() {
    XCTAssertTrue(card("Web Shop").waitForExistence(timeout: 10))
    XCTAssertFalse(app.buttons["Open"].isEnabled, "nothing selected, nothing to open")
    card("Web Shop").tap()
    XCTAssertEqual(app.buttons["Open"].label, "Open Web Shop")
    app.buttons["Open"].tap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: 5))
  }

  /// Two levels down, each crumb leads back to its level, and the last one is where the view is.
  func testTheBreadcrumbLeadsBackOutLevelByLevel() {
    XCTAssertTrue(card("Web Shop").waitForExistence(timeout: 10))
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: 5))
    card("Shop API").doubleTap()
    XCTAssertTrue(card("Catalogue").waitForExistence(timeout: 5))
    XCTAssertEqual(["Overview", "Web Shop", "Shop API"].map { crumb($0).exists }, [true, true, true])
    XCTAssertTrue(crumb("Shop API").isSelected, "the last crumb is the view shown")
    keep("inside Shop API")
    crumb("Web Shop").tap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: 5))
    XCTAssertFalse(crumb("Shop API").exists, "back out, the crumb below is gone")
    crumb("Overview").tap()
    XCTAssertTrue(card("Support Desk").waitForExistence(timeout: 5))
    XCTAssertFalse(crumb("Web Shop").exists)
    keep("back on the Overview")
  }

  /// A box with nothing inside opens onto a view the core makes: what it uses around it, as on
  /// the web. The way back is there.
  func testABoxWithNothingInsideOpensOntoAViewMadeForIt() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    card("Customer").doubleTap()
    XCTAssertTrue(crumb("Customer").waitForExistence(timeout: 5))
    XCTAssertTrue(card("Support Desk").exists)
    XCTAssertFalse(card("Warehouse").exists)
    keep("inside Customer")
    crumb("Overview").tap()
    XCTAssertTrue(card("Warehouse").waitForExistence(timeout: 5))
  }

  /// A view picked in the bar opens through the session (#119), with the way back out of it: the
  /// Checkout view inside Shop API, the crumbs down to Shop API, the box it is in, the Overview
  /// again from the first.
  func testAViewPickedInTheBarOpensWithItsWayBackOut() {
    XCTAssertTrue(card("Web Shop").waitForExistence(timeout: 10))
    app.buttons["View"].tap()
    app.buttons["view: Shop API: Checkout"].tap()
    XCTAssertTrue(app.navigationBars["Shop API: Checkout"].waitForExistence(timeout: 5), "the core's title of the view")
    XCTAssertEqual(["Overview", "Web Shop", "Shop API"].map { crumb($0).exists }, [true, true, true])
    XCTAssertTrue(crumb("Shop API").isSelected, "the crumb of the box the view is in")
    XCTAssertFalse(card("Support Desk").exists)
    crumb("Overview").tap()
    XCTAssertTrue(card("Support Desk").waitForExistence(timeout: 5))
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
