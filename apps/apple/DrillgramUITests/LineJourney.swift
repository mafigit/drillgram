import XCTest

/// Drawing a line (J194): a line taken from the handle on the right side of the selected card
/// onto another card joins them in one change, which an undo takes back and a redo brings again;
/// let go on the empty canvas it makes nothing and says nothing. Where it goes and what takes it
/// are the core's (`connect`, `connected`).
@MainActor final class LineJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func line(_ said: String) -> XCUIElement { app.descendants(matching: .any)["line: \(said)"] }
  var undo: XCUIElement { app.buttons.matching(identifier: "Undo").firstMatch }
  var redo: XCUIElement { app.buttons.matching(identifier: "Redo").firstMatch }

  /// Editing, "Customer" selected: its handle in the middle of its right side, where it stands
  /// once the inspector has taken its room. The view stays fitted: zoomed in, the minimap lies over
  /// the top row's right end on an iPad mini.
  func handle() -> XCUICoordinate {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    card("Customer").tap()
    XCTAssertTrue(card("Customer").waitForSelected())
    return card("Customer").coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
  }

  func testALineFromTheHandleJoinsTwoCardsInOneChange() {
    let from = handle()
    XCTAssertFalse(line("Customer → Support Agent").exists)
    from.press(forDuration: 0.2, thenDragTo: card("Support Agent").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)))
    XCTAssertTrue(line("Customer → Support Agent").waitForExistence(timeout: Journey.patience), "joined")
    undo.tap()
    XCTAssertTrue(line("Customer → Support Agent").waitForNonExistence(timeout: Journey.patience), "one undo takes it")
    redo.tap()
    XCTAssertTrue(line("Customer → Support Agent").waitForExistence(timeout: Journey.patience), "a redo brings it")
  }

  func testALineLetGoOnTheEmptyCanvasMakesNothing() {
    let from = handle()
    let lines = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'line: '"))
    let before = lines.count, was = card("Customer").frame
    XCTAssertFalse(undo.isEnabled, "nothing done yet")
    // Above the top row nothing stands.
    from.press(forDuration: 0.2, thenDragTo: card("Customer").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: -2.5)))
    XCTAssertEqual(lines.count, before, "no line")
    XCTAssertFalse(undo.isEnabled, "nothing changed")
    XCTAssertEqual(card("Customer").frame, was, "Customer not moved")
  }

  /// Held at the canvas's edge, the view goes along to a card out of sight, which the line then
  /// joins; it goes no further than the canvas's end, and nothing springs back when it is let go.
  func testTheViewGoesAlongAtTheEdgeToACardOutOfSight() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    card("Web Shop").pinch(withScale: 1.5, velocity: 1)
    card("Web Shop").tap()
    XCTAssertTrue(card("Web Shop").waitForSelected())
    let inspector = app.navigationBars["Box"]
    XCTAssertTrue(inspector.waitForExistence(timeout: Journey.patience))
    // The canvas ends where the inspector's column begins, "Warehouse" far off to the right on the
    // row of "Web Shop". At the canvas's end its margin of 40 px is on the screen at the zoom, so the
    // hand holds just inside that, where the row's last card comes, and within the 40 points that
    // carry the view along.
    let edge = inspector.frame.minX, zoom = card("Web Shop").frame.width / 220
    let short = 40 * zoom + 8
    XCTAssertLessThan(short, 36, "zoomed in so far that the margin fills the edge: \(zoom)")
    XCTAssertGreaterThan(card("Warehouse").frame.minX, edge, "out of sight")
    let row = card("Web Shop").frame.midY
    let atEdge = app.windows.firstMatch.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: edge - short, dy: row))
    card("Web Shop").coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
      .press(forDuration: 0.2, thenDragTo: atEdge, withVelocity: .default, thenHoldForDuration: 15)
    XCTAssertTrue(line("Web Shop → Warehouse").waitForExistence(timeout: Journey.patience), "reached and joined")
    // Let go where the view stood: had it gone past the canvas's end, it would spring back and take
    // "Warehouse" out from under the hand.
    XCTAssertLessThan(card("Warehouse").frame.minX, edge - short, "in sight, under the hand, nothing sprang back")
  }
}
