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
