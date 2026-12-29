import XCTest

/// Hints (J87): the count in the bar, the core's hints in a panel. A container added without
/// technology or description is hinted in the core's words; a press opens its card, its pencil its
/// form, where the technology typed takes that hint away.
@MainActor final class HintsJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var hints: XCUIElement { app.buttons["Hints"] }
  let technology = "Container 'API' has no technology: C4 asks for one on every container"

  func testAHintOpensItsCardAndItsFormPutsItRight() {
    XCTAssertTrue(hints.waitForExistence(timeout: Journey.patience), "the example uses C4's shapes")
    XCTAssertEqual(hints.label, "0 hints")
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: Journey.patience), "inside Web Shop")
    app.buttons["Add"].tap()
    let container = Journey.shape("Container", in: app)
    XCTAssertTrue(Journey.scrolledTo(container, in: app.collectionViews.firstMatch, swipes: 15), "Container in +")
    container.tap()
    XCTAssertTrue(card("Container").waitForExistence(timeout: Journey.patience))
    // Its name takes the keys, its words to type over: named, the typing ends and the keyboard,
    // which may lie over the bottom bar, goes.
    let name = app.textFields["Name"]
    XCTAssertTrue(name.waitForKeys(), "the name takes the keys")
    name.typeText("API\n")
    XCTAssertTrue(card("API").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(hints.waitForLabel("2 hints"), hints.label)
    hints.tap()
    let hint = app.buttons[technology]
    XCTAssertTrue(hint.waitForExistence(timeout: Journey.patience), "in the core's words")
    keep("hints")
    hint.tap()
    XCTAssertTrue(app.staticTexts["selection"].waitForLabel("Selected: API"), "its card")
    hints.tap()
    let pencil = app.buttons.matching(NSPredicate(format: "label == 'Open its form'")).firstMatch
    XCTAssertTrue(pencil.waitForExistence(timeout: Journey.patience))
    pencil.tap()
    let field = app.textFields["Technology"]
    XCTAssertTrue(field.waitForExistence(timeout: Journey.patience), "its form")
    field.tap()
    XCTAssertTrue(field.waitForKeys())
    field.typeText("Go\n")
    XCTAssertTrue(hints.waitForLabel("1 hint"), "put right: \(hints.label)")
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
