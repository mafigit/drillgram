import XCTest

/// Sharing the view open (#105, stage 4.2) as PNG, PDF or SVG through the system's share sheet:
/// the button says it works at once, and the sheet comes up with the file.
@MainActor final class ShareJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  func share(_ format: String) {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Share"].tap()
    XCTAssertTrue(app.buttons[format].waitForExistence(timeout: Journey.patience))
    app.buttons[format].tap()
    let sheet = app.otherElements["ActivityListView"]
    XCTAssertTrue(sheet.waitForExistence(timeout: Journey.patience), "the share sheet comes up")
    let unsaid = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'could not be made'")).firstMatch
    XCTAssertFalse(unsaid.exists, unsaid.exists ? unsaid.label : "")
    keep(format)
  }

  func testThePNGIsShared() { share("PNG") }
  func testThePDFIsShared() { share("PDF") }
  func testTheSVGIsShared() { share("SVG") }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
