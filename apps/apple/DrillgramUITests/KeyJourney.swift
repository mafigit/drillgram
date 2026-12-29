import XCTest

/// The key of the view open (#105, stage 4.2), as the core gives it: each entry's words and its
/// sign, read again for another view, in the light and in the dark.
@MainActor final class KeyJourney: XCTestCase {
  /// Its journey in the dark starts the app dark by its own style: the simulator's appearance stays.
  lazy var app = XCUIApplication.journey(dark: name.contains("testTheKeyIsDrawnInTheDark"))

  override func setUp() async throws {
    continueAfterFailure = false
    XCUIDevice.shared.appearance = .light
    app.launch()
  }

  override func tearDown() async throws {
    XCUIDevice.shared.appearance = .light
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func entry(_ words: String) -> XCUIElement { app.descendants(matching: .any)["key: \(words)"] }

  func testTheKeyOfTheViewOpenIsTheCores() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Key"].tap()
    XCTAssertTrue(entry("Person").waitForExistence(timeout: Journey.patience))
    for words in ["Software System", "External: not ours", "Relationship", "Relationship of their parts, one level down"] {
      XCTAssertTrue(entry(words).exists, words)
    }
    XCTAssertFalse(entry("Container").exists)
    keep("key, light")
    app.buttons["Done"].tap()
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Single-Page App").waitForExistence(timeout: Journey.patience))
    app.buttons["Key"].tap()
    XCTAssertTrue(entry("Container").waitForExistence(timeout: Journey.patience), "the key of the view inside Web Shop")
  }

  /// J92: editing, an entry pressed asks what it means; the words stand under it, one change said
  /// in the history's words and undone. Locked, an entry is no button.
  func testAnEntrySaysWhatItMeansInTheWorkspacesWords() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Key"].tap()
    XCTAssertTrue(entry("Person").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(app.buttons.matching(NSPredicate(format: "label == 'What Person means'")).firstMatch.exists, "locked: no button")
    app.buttons["Done"].tap()
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    app.buttons["Key"].tap()
    let person = app.buttons.matching(NSPredicate(format: "label == 'What Person means'")).firstMatch
    XCTAssertTrue(person.waitForExistence(timeout: Journey.patience))
    person.tap()
    let asked = app.alerts["Meaning of Person"]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience))
    let field = asked.textFields.firstMatch
    XCTAssertTrue(field.waitForKeys(), "the field takes the keys")
    XCTAssertEqual(field.placeholderValue, "A user, actor or role", "what C4 means by it, the core's words")
    field.typeText("A reader of the shop")
    asked.buttons["Keep"].tap()
    XCTAssertTrue(app.staticTexts["A reader of the shop"].waitForExistence(timeout: Journey.patience), "under the entry")
    XCTAssertEqual(app.staticTexts["change"].label, "Said \"Person\" means \"A reader of the shop\"")
    keep("a meaning")
    app.buttons["Done"].tap()
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    app.buttons["Key"].tap()
    XCTAssertTrue(entry("Person").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(app.staticTexts["A reader of the shop"].exists, "undone")
  }

  /// An entry takes a press anywhere in its row of 44 points, not only on its words.
  func testAnEntryTakesAPressAcrossItsWholeRow() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    app.buttons["Key"].tap()
    let person = app.buttons.matching(NSPredicate(format: "label == 'What Person means'")).firstMatch
    XCTAssertTrue(person.waitForExistence(timeout: Journey.patience))
    XCTAssertGreaterThanOrEqual(person.frame.height, 44, "\(person.frame)")
    // Near its top edge and its right end: above the words, beside nothing.
    person.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.06)).tap()
    XCTAssertTrue(app.alerts["Meaning of Person"].waitForExistence(timeout: Journey.patience), "the row took the press")
  }

  func testTheKeyIsDrawnInTheDark() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Key"].tap()
    XCTAssertTrue(entry("Person").waitForExistence(timeout: Journey.patience))
    keep("key, dark")
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
