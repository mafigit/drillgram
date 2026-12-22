import XCTest

/// Moving and resizing cards (#105, the web's J26, J68, J174): a selected card is dragged and lands
/// where the core lands it, on the grid; a finger on a card not selected pans; the handles of the
/// selected card resize it; Shift and an arrow key move it a step. Each is one change of the
/// history, undone in one step and said in its words.
@MainActor final class MoveJourney: XCTestCase {
  let app = XCUIApplication()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Ad Network").waitForExistence(timeout: 10))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var status: XCUIElement { app.staticTexts["change"] }

  func edit() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing: what adds is pressable")
  }

  /// A button of the bar: on the phone a sheet pulled up lies over it, and is pulled down first.
  func press(_ id: String) {
    let button = app.buttons[id]
    if !button.isHittable, let sheet = [app.navigationBars["Box"], app.navigationBars["Line"]].first(where: \.exists) {
      sheet.swipeDown()
      _ = XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: button)], timeout: 5)
    }
    button.tap()
  }

  /// Drags from a point of an element by an offset in points, held a moment first, as a finger.
  func drag(_ element: XCUIElement, from: CGVector, by: CGVector) {
    let start = element.coordinate(withNormalizedOffset: from)
    start.press(forDuration: 0.2, thenDragTo: start.withOffset(by), withVelocity: .slow, thenHoldForDuration: 0.2)
  }

  func frame(_ element: XCUIElement) -> CGRect { element.frame }

  /// A card's frame in units of Customer's card, from its top left: a view fitted and untouched is
  /// fitted again after a change, so places on the screen are not compared.
  func relative(_ element: XCUIElement) -> CGRect {
    let unit = card("Customer").frame
    let at = element.frame
    return CGRect(x: (at.minX - unit.minX) / unit.width, y: (at.minY - unit.minY) / unit.height, width: at.width / unit.width, height: at.height / unit.height)
  }

  /// Until a card is no longer where it was, in Customer's units.
  func moved(_ element: XCUIElement, from was: CGRect) -> Bool {
    let changed = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      let now = self.relative(element)
      return abs(now.minX - was.minX) + abs(now.minY - was.minY) + abs(now.width - was.width) + abs(now.height - was.height) > 0.01
    }, object: nil)
    return XCTWaiter().wait(for: [changed], timeout: 5) == .completed
  }

  func testADraggedCardLandsAndIsUndoneInOneStep() {
    edit()
    let ad = card("Ad Network")
    ad.tap()
    let was = relative(ad)
    drag(ad, from: CGVector(dx: 0.5, dy: 0.5), by: CGVector(dx: 0, dy: 160))
    XCTAssertTrue(status.waitForExistence(timeout: 5))
    XCTAssertEqual(status.label, #"Moved "Ad Network""#, "said in the history's words")
    XCTAssertTrue(moved(ad, from: was), "the card stands where it landed")
    XCTAssertGreaterThan(relative(ad).minY, was.minY)
    let landed = relative(ad)
    press("Undo")
    XCTAssertTrue(moved(ad, from: landed))
    XCTAssertEqual(relative(ad).minY, was.minY, accuracy: 0.01, "one step back is where it stood")
  }

  /// A finger on a card that is not selected pans the canvas: nothing changes in the workspace.
  func testAFingerOnACardNotSelectedPans() {
    edit()
    let ad = card("Ad Network"), customer = card("Customer")
    let gap = frame(customer).minY - frame(ad).minY
    drag(ad, from: CGVector(dx: 0.5, dy: 0.5), by: CGVector(dx: 0, dy: 120))
    XCTAssertEqual(frame(customer).minY - frame(ad).minY, gap, accuracy: 1, "both moved with the canvas")
    XCTAssertFalse(app.buttons["Undo"].isEnabled, "no change was made")
  }

  /// The handles of the selected card resize it, its sides landing on the grid.
  func testTheHandlesOfTheSelectedCardResizeIt() {
    edit()
    let ad = card("Ad Network")
    ad.tap()
    let was = relative(ad)
    // The view is fitted far out (a card is some 40 points wide): a short pull is a long one on it.
    drag(ad, from: CGVector(dx: 1, dy: 1), by: CGVector(dx: 10, dy: 4))
    XCTAssertTrue(status.waitForExistence(timeout: 5))
    XCTAssertEqual(status.label, #"Resized "Ad Network""#)
    XCTAssertTrue(moved(ad, from: was))
    XCTAssertGreaterThan(relative(ad).width, was.width)
    XCTAssertEqual(relative(ad).minX, was.minX, accuracy: 0.01, "the left side stays")
    let pulled = relative(ad)
    press("Undo")
    XCTAssertTrue(moved(ad, from: pulled))
    XCTAssertEqual(relative(ad).width, was.width, accuracy: 0.01)
  }

  /// Shift and an arrow key move the selected card a step of the grid, as on the web (J174).
  func testShiftAndAnArrowKeyMoveTheSelectedCard() {
    edit()
    let ad = card("Ad Network")
    ad.tap()
    let was = relative(ad)
    app.typeKey(.rightArrow, modifierFlags: .shift)
    XCTAssertTrue(moved(ad, from: was))
    XCTAssertGreaterThan(relative(ad).minX, was.minX)
    XCTAssertEqual(status.label, #"Moved "Ad Network""#)
  }
}
