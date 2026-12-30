import XCTest

/// The minimap (#105, stage 4.2; the web's J45): while some card is out of sight it stands in the
/// top right corner with the whole diagram small and the part on screen marked; a tap or a drag in
/// it moves the view; "Fit" shows the whole diagram, and it goes. Not on a flow.
@MainActor final class MinimapJourney: XCTestCase {
  /// Its journey in the dark starts the app dark by its own style: the simulator's appearance stays.
  lazy var app = XCUIApplication.journey(dark: name.contains("testTheMinimapInTheDark"))

  override func setUp() async throws {
    continueAfterFailure = false
    XCUIDevice.shared.appearance = .light
    app.launch()
  }

  override func tearDown() async throws {
    XCUIDevice.shared.appearance = .light
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var minimap: XCUIElement { app.otherElements["Minimap"] }

  func zoomIn() {
    card("Customer").pinch(withScale: 3, velocity: 3)
    card("Customer").pinch(withScale: 3, velocity: 3)
  }

  func testItShowsWhileACardIsOutOfSightAndATapOrADragInItMovesTheView() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(minimap.exists, "the diagram fits: no minimap over it")
    zoomIn()
    XCTAssertTrue(minimap.waitForExistence(timeout: Journey.patience), "a card is out of sight")
    let screen = app.windows.firstMatch.frame
    XCTAssertGreaterThan(minimap.frame.maxX, screen.maxX - 40, "in the top right corner: \(minimap.frame)")
    XCTAssertLessThan(minimap.frame.minY, screen.midY / 2)
    keep("minimap")
    let before = card("Customer").frame
    minimap.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.85)).tap()
    let tapped = NSPredicate { _, _ in MainActor.assumeIsolated { abs(self.card("Customer").frame.minX - before.minX) > 50 } }
    XCTAssertEqual(Waiter().wait(for: [Expected(predicate: tapped, object: nil)], timeout: Journey.patience), .completed, "a tap moves the view there")
    let afterTap = card("Customer").frame
    let from = minimap.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    from.press(forDuration: 0.1, thenDragTo: minimap.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.3)))
    XCTAssertGreaterThan(abs(card("Customer").frame.minX - afterTap.minX), 50, "a drag moves the view with it")
    XCTAssertEqual(card("Customer").frame.width, afterTap.width, accuracy: 1, "neither moves the zoom")
    app.buttons["Fit"].tap()
    XCTAssertTrue(minimap.waitForNonExistence(timeout: Journey.patience), "fitted, the minimap goes")
  }

  func testAFlowHasNoMinimap() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["View"].tap()
    app.buttons["view: Shop API: Checkout"].tap()
    XCTAssertTrue(card("Basket").waitForExistence(timeout: Journey.patience))
    // The flow's cards are in the tree some 0.6 s before its canvas is laid out, without a frame
    // yet: a pinch then is aimed at infinity (iOS 27.2, the check of 41041bd0). On screen first.
    let shown = Expected(predicate: NSPredicate(format: "isHittable == true"), object: card("Basket"))
    XCTAssertEqual(Waiter().wait(for: [shown], timeout: Journey.patience), .completed, "the flow's canvas shown")
    card("Basket").pinch(withScale: 3, velocity: 3)
    card("Basket").pinch(withScale: 3, velocity: 3)
    XCTAssertFalse(minimap.exists, "a flow's steps take that corner")
  }

  func testTheMinimapInTheDark() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    zoomIn()
    XCTAssertTrue(minimap.waitForExistence(timeout: Journey.patience))
    keep("minimap, dark")
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
