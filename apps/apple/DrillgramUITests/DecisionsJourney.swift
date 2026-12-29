import XCTest

/// Architecture decisions (J101): the panel under "More", in the core's words. A decision written
/// in the form, accepted, linked to a box, the box's card badged, the panel on that box's decisions
/// from the badge, every decision exported as one Markdown document. Locked, it is read, not changed.
@MainActor final class DecisionsJourney: XCTestCase {
  let app = XCUIApplication.journey()
  let shared = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)

  override func setUp() async throws {
    continueAfterFailure = false
    app.launchEnvironment["DRILLGRAM_SHARED_FILE"] = shared.path
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  func edit() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  /// "Decisions" under "More", nothing selected: the bar has room for "More" itself.
  func openPanel() {
    app.buttons["More"].tap()
    app.buttons["Decisions"].tap()
    XCTAssertTrue(app.navigationBars["Decisions"].waitForExistence(timeout: Journey.patience), "the core's title")
  }

  /// "New decision", its title typed, "Add": the decision opened.
  func write(_ title: String) {
    app.buttons["New decision"].tap()
    let field = app.textFields["decision title"]
    XCTAssertTrue(field.waitForExistence(timeout: Journey.patience), "the form")
    field.tap()
    XCTAssertTrue(field.waitForKeys())
    field.typeText(title)
    XCTAssertEqual(app.buttons["Save decision"].label, "Add", "the core's word for a new one")
    app.buttons["Save decision"].tap()
    XCTAssertTrue(app.navigationBars["ADR-001: \(title)"].waitForExistence(timeout: Journey.patience), "opened")
  }

  func testADecisionIsWrittenAcceptedLinkedBadgedAndExported() throws {
    edit()
    openPanel()
    XCTAssertTrue(app.staticTexts["No decisions yet. A decision records why the boxes are as they are."].waitForExistence(timeout: Journey.patience))
    write("Use PostgreSQL for orders")
    let status = app.staticTexts["decision status"]
    XCTAssertTrue(status.waitForLabel(beginning: "Proposed, "), status.label)
    app.buttons["Status"].tap()
    app.buttons["Accepted"].tap()
    XCTAssertTrue(status.waitForLabel(beginning: "Accepted, "), status.label)
    // "Link a box" lies at the sheet's lower edge: the decision scrolled up first.
    app.collectionViews.containing(.button, identifier: "Status").firstMatch.swipeUp()
    app.buttons["Link a box"].tap()
    let shop = app.collectionViews.buttons["Web Shop"]
    XCTAssertTrue(shop.waitForExistence(timeout: Journey.patience), "a box it is not about yet")
    shop.tap()
    XCTAssertTrue(app.buttons["Open where Web Shop stands"].waitForExistence(timeout: Journey.patience), "about Web Shop now")
    keep("a decision")
    app.buttons["Done"].tap()
    let badge = app.buttons["decisions: WebShop"]
    XCTAssertTrue(badge.waitForExistence(timeout: Journey.patience), "Web Shop's card badged")
    XCTAssertEqual(badge.label, "1 decision")
    keep("badge")
    badge.tap()
    XCTAssertTrue(app.staticTexts["About Web Shop"].waitForExistence(timeout: Journey.patience), "the panel on Web Shop's")
    XCTAssertTrue(app.buttons["decision: ADR-001"].exists)
    // "Export as Markdown" in the panel's bar, under its overflow where the bar has no room.
    let export = app.buttons.matching(NSPredicate(format: "identifier == %@ OR label == %@", "Export as Markdown", "Export as Markdown")).firstMatch
    // The bar's overflow is "OverflowBarButtonItem" on iOS 26, "TopOverflowBarButtonItem" on 27.
    if !(export.exists && export.isHittable) { app.navigationBars["Decisions"].buttons.matching(NSPredicate(format: "identifier IN %@", ["TopOverflowBarButtonItem", "OverflowBarButtonItem"])).firstMatch.tap() }
    XCTAssertTrue(export.waitForExistence(timeout: Journey.patience), "Export as Markdown")
    export.tap()
    XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: Journey.patience), "the share sheet comes up")
    let text = String(decoding: try Data(contentsOf: shared), as: UTF8.self)
    XCTAssertTrue(text.hasPrefix("# Architecture decisions"), String(text.prefix(80)))
    XCTAssertTrue(text.contains("## ADR-001: Use PostgreSQL for orders") && text.contains("- Status: Accepted"), text)
  }

  func testLockedTheDecisionsAreReadNotChanged() {
    edit()
    openPanel()
    write("Keep the shop one service")
    app.buttons["Done"].tap()
    app.buttons["Lock"].tap()
    XCTAssertTrue(app.buttons["Edit"].waitForExistence(timeout: Journey.patience), "locked")
    openPanel()
    XCTAssertTrue(app.buttons["decision: ADR-001"].waitForExistence(timeout: Journey.patience), "listed")
    XCTAssertFalse(app.buttons["New decision"].exists, "nothing new while locked")
    app.buttons["decision: ADR-001"].tap()
    XCTAssertTrue(app.staticTexts["decision status"].waitForExistence(timeout: Journey.patience), "opened")
    XCTAssertFalse(app.buttons["Status"].exists, "its status not changed")
    XCTAssertFalse(app.buttons["Edit decision"].exists, "nor its text")
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
