import XCTest

/// "Move into…" (J121 as far as the iPad has it): in the inspector of a box, a sheet of what the core
/// offers in its words (the top where the box stands in a box, then every box it may go into, each
/// with where it stands), found by typing; a pick moves the box as one change, said in the history's
/// words, which undo takes back.
@MainActor final class MoveIntoJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var status: XCUIElement { app.staticTexts["change"] }

  /// A place of the sheet picked once it can be pressed; the sheet goes with the pick. (Under the
  /// sheet the canvas's cards are not there to find.)
  func pick(_ place: String, for name: String) {
    let row = app.buttons[place]
    XCTAssertTrue(row.waitForExistence(timeout: Journey.patience), place)
    XCTAssertTrue(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: row)], timeout: Journey.patience) == .completed, "\(place) can be pressed")
    row.tap()
    XCTAssertTrue(app.navigationBars["Move \"\(name)\" into"].waitForNonExistence(timeout: Journey.patience), "the sheet went with the pick")
  }

  /// The sheet of "Move into…" for the selected card.
  func moveInto(_ name: String) {
    card(name).tap()
    let move = app.buttons["Move into…"]
    XCTAssertTrue(move.waitForExistence(timeout: Journey.patience), "in the inspector")
    move.tap()
    XCTAssertTrue(app.navigationBars["Move \"\(name)\" into"].waitForExistence(timeout: Journey.patience), "the core's title")
  }

  func testABoxOfTheOverviewMovesIntoAnotherAndUndoPutsItBack() {
    moveInto("Ad Network")
    XCTAssertTrue(app.staticTexts["Pick the box it goes into. It keeps its parts and connections; undo takes the move back."].exists, "the core's words")
    XCTAssertFalse(app.buttons["The top: on the Overview"].exists, "it stands on the Overview")
    XCTAssertTrue(app.buttons["Web Shop"].waitForExistence(timeout: Journey.patience))
    keep("places")
    pick("Web Shop", for: "Ad Network")
    XCTAssertTrue(card("Ad Network").waitForNonExistence(timeout: Journey.patience), "it left the Overview")
    XCTAssertEqual(status.label, "Moved \"Ad Network\" into \"Web Shop\"")
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    XCTAssertTrue(card("Ad Network").waitForExistence(timeout: Journey.patience), "undo puts it back")
  }

  func testABoxInsideAnotherMovesOutToTheTop() {
    moveInto("Ad Network")
    pick("Web Shop", for: "Ad Network")
    XCTAssertTrue(card("Ad Network").waitForNonExistence(timeout: Journey.patience))
    // Inside by the bar's "Open": J121 is not about the double tap.
    card("Web Shop").tap()
    app.buttons["Open"].tap()
    XCTAssertTrue(card("Ad Network").waitForExistence(timeout: Journey.patience), "inside Web Shop")
    moveInto("Ad Network")
    XCTAssertTrue(app.buttons["The top: on the Overview"].waitForExistence(timeout: Journey.patience), "the top first, where it stands in a box")
    pick("The top: on the Overview", for: "Ad Network")
    XCTAssertTrue(status.waitForLabel("Moved \"Ad Network\" out of \"Web Shop\" to the top"))
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
