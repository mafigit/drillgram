import XCTest

/// Sharing the view open (#105, stage 4.2) as PNG, PDF or SVG through the system's share sheet:
/// the button says it works at once, and the sheet comes up with the file, of the kind asked for:
/// its first bytes say it. The app copies what it shares to the path the journey gives
/// (`DRILLGRAM_SHARED_FILE`), as the sheet itself is not read here.
@MainActor final class ShareJourney: XCTestCase {
  let app = XCUIApplication.journey()

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  let shared = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)

  override func setUp() async throws {
    continueAfterFailure = false
    app.launchEnvironment["DRILLGRAM_SHARED_FILE"] = shared.path
    app.launch()
  }

  /// Shared as `format`, the sheet up; the file's bytes.
  func share(_ format: String) throws -> Data {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    // In the bar, or under "More" where the bar is compact (the phone).
    let inBar = app.buttons["Share"]
    if inBar.exists, inBar.isHittable { inBar.tap() } else { more("Share") }
    // By its identifier, or under More, where an item carries none, by its words.
    let item = app.buttons.matching(NSPredicate(format: "identifier == %@ OR label BEGINSWITH %@", format, format)).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "\(format) to share")
    item.tap()
    let sheet = app.otherElements["ActivityListView"]
    XCTAssertTrue(sheet.waitForExistence(timeout: Journey.patience), "the share sheet comes up")
    let unsaid = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'could not be made'")).firstMatch
    XCTAssertFalse(unsaid.exists, unsaid.exists ? unsaid.label : "")
    keep(format)
    return try Data(contentsOf: shared)
  }

  /// An item of "More". Where the bar is narrow the system's own overflow menu is "More", and the
  /// app's is an item in it.
  func more(_ item: String) {
    app.buttons["More"].tap()
    let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", [item, "More"])).firstMatch
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience), "\(item) or More in the menu")
    if found.label == "More" { found.tap() }
    app.collectionViews.buttons[item].tap()
  }

  func testThePNGIsShared() throws {
    let start = try share("PNG").prefix(8)
    XCTAssertEqual(start, Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), "a PNG: \(start.map { String(format: "%02x", $0) }.joined())")
  }

  func testThePDFIsShared() throws {
    XCTAssertEqual(String(decoding: try share("PDF").prefix(5), as: UTF8.self), "%PDF-", "a PDF")
  }

  func testTheSVGIsShared() throws {
    let text = String(decoding: try share("SVG").prefix(400), as: UTF8.self)
    XCTAssertTrue(text.contains("<svg"), "an SVG: \(text.prefix(80))")
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
