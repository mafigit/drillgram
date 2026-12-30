import XCTest

/// Hints (J87): the count in the bar, the core's hints in a panel. A container added without
/// technology or description is hinted in the core's words; a press opens its card, its pencil its
/// form, where the technology typed takes that hint away. "Ignore here" and the rule sets'
/// switches give the core's events.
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

  /// Inside Web Shop, a container "API" added without technology or description: two hints.
  func addAPI() {
    XCTAssertTrue(hints.waitForExistence(timeout: Journey.patience), "the example uses C4's shapes")
    XCTAssertEqual(hints.label, "No hints")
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
  }

  func testAHintOpensItsCardAndItsFormPutsItRight() {
    addAPI()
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

  /// "Ignore here" takes a hint away, one change an undo takes back; the C4 rules switched off take
  /// every hint away, the bar and the panel say so, and on again they are back.
  func testIgnoreHereAndTheRuleSetsSwitch() {
    addAPI()
    hints.tap()
    let hint = app.buttons[technology]
    XCTAssertTrue(hint.waitForExistence(timeout: Journey.patience))
    let ignore = app.cells.containing(NSPredicate(format: "label == %@", technology)).buttons["Ignore here"]
    XCTAssertTrue(ignore.waitForExistence(timeout: Journey.patience), "beside its hint")
    ignore.tap()
    XCTAssertTrue(hint.waitForNonExistence(timeout: Journey.patience), "gone from the panel")
    XCTAssertTrue(app.staticTexts["1 hint"].waitForExistence(timeout: Journey.patience), "the panel's count")
    // The bar is out of reach while the panel is open.
    closePanel()
    XCTAssertTrue(hints.waitForLabel("1 hint"), "ignored: \(hints.label)")
    undo.tap()
    XCTAssertTrue(hints.waitForLabel("2 hints"), "back after an undo: \(hints.label)")
    hints.tap()
    let c4 = app.switches["C4 rules"]
    XCTAssertTrue(c4.waitForExistence(timeout: Journey.patience), "the rule set's switch")
    XCTAssertEqual(c4.value as? String, "1")
    c4.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    XCTAssertTrue(app.staticTexts["The rules are off: switch them on to see the hints."].waitForExistence(timeout: Journey.patience), "switched off")
    keep("rules off")
    closePanel()
    XCTAssertTrue(hints.waitForLabel("Hints off"), "switched off: \(hints.label)")
    hints.tap()
    XCTAssertTrue(c4.waitForExistence(timeout: Journey.patience))
    c4.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    XCTAssertTrue(app.staticTexts["2 hints"].waitForExistence(timeout: Journey.patience), "on again")
    closePanel()
    XCTAssertTrue(hints.waitForLabel("2 hints"), "on again: \(hints.label)")
  }

  /// A tap beside the panel closes it.
  func closePanel() {
    let beside = app.otherElements["PopoverDismissRegion"]
    XCTAssertTrue(beside.waitForExistence(timeout: Journey.patience))
    beside.tap()
    XCTAssertTrue(beside.waitForNonExistence(timeout: Journey.patience))
  }

  /// The bar's Undo, by its identifier.
  var undo: XCUIElement { app.buttons.matching(identifier: "Undo").firstMatch }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
