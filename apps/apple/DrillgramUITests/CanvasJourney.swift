import XCTest

/// The first journey of the iPad app: it opens on the example, its cards are there to find and to
/// tap, and another view of it shows its own cards.
@MainActor final class CanvasJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  func testTheExampleOpensWithItsCards() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(card("Support Desk").exists)
    XCTAssertFalse(card("Customer").isSelected)
  }

  /// Each view is drawn from the core's display list in the fonts the app carries: no card says a
  /// view is not drawn yet or that the fonts are gone (#116).
  func testEachViewIsDrawnByTheCoreInTheAppsOwnFonts() {
    let unsaid = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'This view is not drawn' OR label BEGINSWITH 'The app has lost its fonts'")).firstMatch
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(unsaid.exists, unsaid.exists ? unsaid.label : "")
    app.buttons["View"].tap()
    app.buttons["Web Shop"].tap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(unsaid.exists, unsaid.exists ? unsaid.label : "")
    keep("drawn by the core")
  }

  func testATapOnACardSelectsIt() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    card("Customer").tap()
    XCTAssertTrue(card("Customer").wait(for: \.isSelected, toEqual: true, timeout: Journey.patience))
    XCTAssertTrue(app.staticTexts["selection"].label.contains("Customer"))
  }

  func testAnotherViewShowsItsOwnCards() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["View"].tap()
    app.buttons["Web Shop"].tap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(card("Support Desk").exists)
  }

  /// Another view is fitted as the first is: whole on the screen, and back out the first again.
  func testAnotherViewFitsOnTheScreenWhole() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["View"].tap()
    app.buttons["Web Shop"].tap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: Journey.patience))
    let screen = app.windows.firstMatch.frame
    for name in ["Customer", "Single-Page App", "Mobile App", "Shop API", "Product Database", "Payments"] {
      let frame = card(name).frame
      XCTAssertTrue(screen.contains(frame), "\(name) at \(frame) is on the screen \(screen)")
    }
    keep("fitted inside")
    app.buttons["View"].tap()
    app.buttons["view: Overview"].tap()
    XCTAssertTrue(card("Support Desk").waitForExistence(timeout: Journey.patience))
    for name in ["Customer", "Recommendations", "Warehouse Worker", "SMS Gateway", "Shipping Carrier"] {
      let frame = card(name).frame
      XCTAssertTrue(screen.contains(frame), "\(name) at \(frame) is on the screen \(screen)")
    }
    keep("fitted landscape")
  }

  /// The drill into a box and back out moves the canvas; a tap in the meantime is not lost.
  func testACardTakesATapAtOnceAfterADrillInAndOut() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["View"].tap()
    app.buttons["Web Shop"].tap()
    let spa = card("Single-Page App")
    XCTAssertTrue(spa.waitForExistence(timeout: Journey.patience))
    spa.tap()
    XCTAssertTrue(spa.wait(for: \.isSelected, toEqual: true, timeout: 1))
    keep("inside")
    app.buttons["View"].tap()
    app.buttons["view: Overview"].tap()
    XCTAssertTrue(card("Support Desk").waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(app.staticTexts["selection"].label, "Nothing selected", "a view switch leaves nothing selected")
    card("Support Desk").tap()
    XCTAssertTrue(card("Support Desk").wait(for: \.isSelected, toEqual: true, timeout: 1))
    keep("back out")
  }

  /// The paper beside the diagram, outside its bounds, is the canvas too: a tap there takes the
  /// selection away as a tap on the paper inside it does, and a pinch there still zooms.
  func testATapOnThePaperBesideTheDiagramTakesTheSelectionAway() {
    let customer = card("Customer")
    XCTAssertTrue(customer.waitForExistence(timeout: Journey.patience))
    customer.tap()
    XCTAssertTrue(customer.wait(for: \.isSelected, toEqual: true, timeout: Journey.patience))
    let fitted = customer.frame
    // Above the diagram, fitted to the screen's width: paper the diagram does not reach.
    let beside = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25))
    XCTAssertLessThan(beside.screenPoint.y, fitted.minY - 60, "the paper above the diagram")
    beside.tap()
    XCTAssertTrue(customer.wait(for: \.isSelected, toEqual: false, timeout: Journey.patience), "nothing selected")
    XCTAssertFalse(app.staticTexts["selection"].label.contains("Customer"), app.staticTexts["selection"].label)
    app.scrollViews.firstMatch.pinch(withScale: 3, velocity: 3)
    XCTAssertGreaterThan(card("Customer").frame.width, fitted.width * 1.3, "a pinch on the canvas zooms")
  }

  /// Zoomed in by one pinch, every card is reached by panning: a pinch that crosses to the near
  /// level of detail lays the canvas anew while it goes on, and the scroll view's room is then still
  /// the whole canvas at that zoom (it stayed at the fitted zoom's, and the last cards of a row were
  /// out of reach).
  func testZoomedInByAPinchEveryCardIsReached() {
    let shop = card("Web Shop"), warehouse = card("Warehouse")
    XCTAssertTrue(shop.waitForExistence(timeout: Journey.patience))
    shop.pinch(withScale: 3, velocity: 3)
    let window = app.windows.firstMatch.frame
    XCTAssertFalse(warehouse.frame.maxX <= window.maxX, "the row's end out of sight once zoomed in")
    for _ in 0..<8 where warehouse.frame.maxX > window.maxX { app.scrollViews.firstMatch.swipeLeft() }
    XCTAssertLessThanOrEqual(warehouse.frame.maxX, window.maxX, "panned to the row's end: \(warehouse.frame) in \(window)")
  }

  func testAPinchZoomsInAndADragMovesTheDiagram() {
    let customer = card("Customer")
    XCTAssertTrue(customer.waitForExistence(timeout: Journey.patience))
    keep("fitted")
    let fitted = customer.frame
    customer.pinch(withScale: 3, velocity: 3)
    // Three times: larger than the screen both ways by more than the drag, else a scroll view has
    // nowhere to go up or down; the live picture's room has no title and no key round the diagram.
    customer.pinch(withScale: 3, velocity: 3)
    customer.pinch(withScale: 3, velocity: 3)
    let zoomed = customer.frame
    keep("pinched")
    // XCUITest's pinch does not reach the scale it is given (3 gave 1.78 on the A16 simulator; two 3.2).
    XCTAssertGreaterThan(zoomed.width, fitted.width * 1.6, "the pinches make the card larger")
    let middle = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    middle.press(forDuration: 0.1, thenDragTo: middle.withOffset(CGVector(dx: -200, dy: -100)))
    let moved = card("Customer").frame
    keep("dragged")
    XCTAssertEqual(moved.width, zoomed.width, accuracy: 1, "a drag does not zoom")
    XCTAssertLessThan(moved.minX, zoomed.minX - 100, "a drag to the left moves the diagram left")
    XCTAssertLessThan(moved.minY, zoomed.minY - 50, "a drag up moves the diagram up")
  }

  func line(_ name: String) -> XCUIElement { app.descendants(matching: .any)["line: \(name)"] }

  /// J18: a line drawn for the connections inside two cards ("2 connections") is there to find and
  /// read by the cards it joins, and a tap on it selects it, as on the web; it is changed inside.
  func testALineLiftedFromInsideTwoCardsIsSelectedByATap() {
    let lifted = line("Web Shop → Customer Accounts")
    XCTAssertTrue(lifted.waitForExistence(timeout: Journey.patience), "an element for the line lifted from inside")
    XCTAssertTrue(lifted.label.hasSuffix("Web Shop → Customer Accounts"), lifted.label)
    lifted.tap()
    XCTAssertTrue(lifted.wait(for: \.isSelected, toEqual: true, timeout: Journey.patience))
    XCTAssertEqual(app.staticTexts["selection"].label, "Selected: \(lifted.label)")
    keep("lifted line selected")
  }

  /// A line is there to find, by the cards it joins, and a tap on it selects it alone.
  func testATapOnALineSelectsIt() {
    let help = line("Customer → Support Desk")
    XCTAssertTrue(help.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(help.label, "Asks for help through, Customer → Support Desk")
    card("Customer").tap()
    help.tap()
    XCTAssertTrue(help.wait(for: \.isSelected, toEqual: true, timeout: Journey.patience))
    XCTAssertFalse(card("Customer").isSelected, "selecting a line leaves no card selected")
    XCTAssertEqual(app.staticTexts["selection"].label, "Selected: Asks for help through, Customer → Support Desk")
    keep("line selected")
    card("Support Desk").tap()
    XCTAssertTrue(card("Support Desk").wait(for: \.isSelected, toEqual: true, timeout: Journey.patience))
    XCTAssertFalse(help.isSelected, "selecting a card leaves the line")
  }

  /// "Fit" brings the whole view back into sight after a pinch took cards off the screen.
  func testFitBringsTheWholeViewBackIntoSight() {
    let customer = card("Customer")
    XCTAssertTrue(customer.waitForExistence(timeout: Journey.patience))
    customer.pinch(withScale: 3, velocity: 3)
    customer.pinch(withScale: 3, velocity: 3)
    let screen = app.windows.firstMatch.frame
    let names = ["Customer", "Recommendations", "Warehouse Worker", "SMS Gateway", "Shipping Carrier", "Support Desk"]
    XCTAssertTrue(names.contains { !screen.contains(card($0).frame) }, "the pinches took a card off the screen")
    keep("pinched")
    app.buttons["Fit"].tap()
    for name in names {
      let frame = card(name).frame
      XCTAssertTrue(screen.contains(frame), "\(name) at \(frame) is on the screen \(screen)")
    }
    keep("fitted again")
  }

  /// A screenshot kept with the result, to look at what the journey saw.
  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
