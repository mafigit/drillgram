import XCTest

/// A card's icon, drawn from the file the app carries (theSVG's AWS icon, unchanged), and the
/// notice its licence asks for, in the app.
@MainActor final class IconJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    XCUIDevice.shared.appearance = .light
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  /// J36: "Icons" in a box's inspector: the core's picker, a search finds the icon, a press puts it
  /// on the card, one change in the history's words; pressed again it goes.
  func testAnIconIsChosenFromThePickerAndTakenOffAgain() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    card("Customer").tap()
    let icons = app.buttons["Icons"]
    XCTAssertTrue(icons.waitForExistence(timeout: Journey.patience), "in the inspector")
    icons.tap()
    XCTAssertTrue(app.navigationBars["Icons"].waitForExistence(timeout: Journey.patience), "the core's title")
    let search = app.searchFields.firstMatch
    XCTAssertTrue(search.waitForExistence(timeout: Journey.patience))
    search.tap()
    search.typeText("api gateway")
    let gateway = app.buttons["Amazon API Gateway"]
    XCTAssertTrue(gateway.waitForExistence(timeout: Journey.patience), "found")
    keep("found")
    gateway.tap()
    XCTAssertTrue(app.staticTexts["change"].waitForLabel("Changed the icons of \"Customer\""))
    XCTAssertTrue(gateway.wait(for: \.isSelected, toEqual: true, timeout: Journey.patience), "on the card")
    app.buttons["Done"].tap()
    let purple = expectation(for: NSPredicate { _, _ in
      MainActor.assumeIsolated { Pixels(self.app.screenshot().image).all(in: self.card("Customer").frame).contains { $0.near(0x8c, 0x4f, 0xff, by: 6) } }
    }, evaluatedWith: nil)
    XCTAssertEqual(XCTWaiter().wait(for: [purple], timeout: Journey.patience), .completed, "the icon drawn on the card")
    icons.tap()
    let attached = app.buttons["Amazon API Gateway"]
    XCTAssertTrue(attached.waitForExistence(timeout: Journey.patience), "what the box has comes first")
    attached.tap()
    XCTAssertTrue(attached.wait(for: \.isSelected, toEqual: false, timeout: Journey.patience), "pressed again it goes")
  }

  func testACardsIconIsDrawnInItsOwnColours() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(#"{"format":"drillgram-workspace","version":1,"name":"Icons","entries":[{"id":"e1","type":"change","at":"2026-12-21T10:00:00.000Z","event":{"type":"exampleLoaded","edition":2}},{"id":"e2","type":"change","at":"2026-12-21T10:01:00.000Z","event":{"type":"objectIconsSet","object":"Customer","icons":["aws-amazon-api-gateway"]}}]}"#.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = file.path
    app.launch()
    XCTAssertTrue(app.staticTexts["workspace"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(app.staticTexts["workspace"].wait(for: \.label, toEqual: "Icons", timeout: Journey.patience))
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    // The AWS icon's purple ground (#8C4FFF) on the card, nowhere else in this view.
    let purple = expectation(for: NSPredicate { _, _ in
      MainActor.assumeIsolated { Pixels(self.app.screenshot().image).all(in: self.card("Customer").frame).contains { $0.near(0x8c, 0x4f, 0xff, by: 6) } }
    }, evaluatedWith: nil)
    XCTAssertEqual(XCTWaiter().wait(for: [purple], timeout: Journey.patience), .completed, "the icon on the card")
    keep("icon")
  }

  /// The notice of the icons (their licences, what AWS's and Cloudflare's ask) is in the app.
  func testTheIconsNoticeIsInTheApp() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["More"].tap()
    app.buttons["Notices"].tap()
    XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'AWS Architecture Icons'")).firstMatch.waitForExistence(timeout: Journey.patience))
    keep("notices")
    app.buttons["Done"].tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  /// The licence texts of the crates compiled into the core are in the app too, beside the icons'.
  /// That the whole text is there, down to Rust's standard library, NoticeTests holds.
  func testTheCoresCratesNoticeIsInTheApp() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["More"].tap()
    app.buttons["Notices"].tap()
    app.buttons["Crates of the core"].tap()
    let line = { (text: String) in self.app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", text)).firstMatch }
    XCTAssertTrue(line("The crates compiled into Drillgram").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(line("bitflags ").exists, "the first crate; the rest further down")
    keep("notices of the crates")
    app.buttons["Done"].tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
