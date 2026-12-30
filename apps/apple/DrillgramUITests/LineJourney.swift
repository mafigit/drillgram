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
}
