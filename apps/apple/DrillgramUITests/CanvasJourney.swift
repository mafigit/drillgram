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

  func testAPinchZoomsInAndADragMovesTheDiagram() {
    let customer = card("Customer")
    XCTAssertTrue(customer.waitForExistence(timeout: 10))
    keep("fitted")
    let fitted = customer.frame
    customer.pinch(withScale: 3, velocity: 3)
    // Twice: larger than the screen both ways, else a scroll view has nowhere to go up or down.
    customer.pinch(withScale: 3, velocity: 3)
    let zoomed = customer.frame
    keep("pinched")
    // XCUITest's pinch does not reach the scale it is given (3 gave 1.78 on the A16 simulator; two 3.2).
    XCTAssertGreaterThan(zoomed.width, fitted.width * 1.6, "two pinches out make makes the card larger")
    let middle = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    middle.press(forDuration: 0.1, thenDragTo: middle.withOffset(CGVector(dx: -200, dy: -100)))
    let moved = card("Customer").frame
    keep("dragged")
    XCTAssertEqual(moved.width, zoomed.width, accuracy: 1, "a drag does not zoom")
    XCTAssertLessThan(moved.minX, zoomed.minX - 100, "a drag to the left moves the diagram left")
    XCTAssertLessThan(moved.minY, zoomed.minY - 50, "a drag up moves the diagram up")
  }

  /// A screenshot kept with the result, to look at what the journey saw.
  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
