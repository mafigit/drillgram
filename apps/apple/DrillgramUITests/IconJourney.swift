import XCTest

/// A card's icon, drawn from the file the app carries (theSVG's AWS icon, unchanged), and the
/// notice its licence asks for, in the app.
@MainActor final class IconJourney: XCTestCase {
  let app = XCUIApplication()

  override func setUp() async throws {
    continueAfterFailure = false
    XCUIDevice.shared.appearance = .light
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  func testACardsIconIsDrawnInItsOwnColours() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(#"{"format":"drillgram-workspace","version":1,"name":"Icons","entries":[{"id":"e1","type":"change","at":"2026-12-21T10:00:00.000Z","event":{"type":"exampleLoaded","edition":2}},{"id":"e2","type":"change","at":"2026-12-21T10:01:00.000Z","event":{"type":"objectIconsSet","object":"Customer","icons":["aws-amazon-api-gateway"]}}]}"#.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = file.path
    app.launch()
    XCTAssertTrue(app.staticTexts["workspace"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.staticTexts["workspace"].wait(for: \.label, toEqual: "Icons", timeout: 10))
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    // The AWS icon's purple ground (#8C4FFF) on the card, nowhere else in this view.
    let purple = expectation(for: NSPredicate { _, _ in
      MainActor.assumeIsolated { Pixels(self.app.screenshot().image).all(in: self.card("Customer").frame).contains { $0.near(0x8c, 0x4f, 0xff, by: 6) } }
    }, evaluatedWith: nil)
    XCTAssertEqual(XCTWaiter().wait(for: [purple], timeout: 10), .completed, "the icon on the card")
    keep("icon")
  }

  /// The notice of the icons (their licences, what AWS's and Cloudflare's ask) is in the app.
  func testTheIconsNoticeIsInTheApp() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    app.buttons["More"].tap()
    app.buttons["Notices"].tap()
    XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'AWS Architecture Icons'")).firstMatch.waitForExistence(timeout: 5))
    keep("notices")
    app.buttons["Done"].tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 5))
  }

  /// The licence texts of the crates compiled into the core are in the app too, beside the icons',
  /// with the four crates Rust's standard library takes on Apple's systems.
  func testTheCoresCratesNoticeIsInTheApp() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    app.buttons["More"].tap()
    app.buttons["Notices"].tap()
    app.buttons["Crates of the core"].tap()
    let line = { (text: String) in self.app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", text)).firstMatch }
    XCTAssertTrue(line("The crates compiled into Drillgram").waitForExistence(timeout: 5))
    XCTAssertTrue(line("bitflags ").exists, "the first crate; the rest further down")
    keep("notices of the crates")
    // Down the sheet's own text, dragged from under its bar: some 2,000 lines.
    let bar = app.navigationBars["Notices"]
    let from = bar.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 12)), to = bar.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 2))
    for _ in 0..<80 where !line("addr2line-").exists { from.press(forDuration: 0.01, thenDragTo: to, withVelocity: .fast, thenHoldForDuration: 0) }
    XCTAssertTrue(line("addr2line-").exists, "Rust's standard library on Apple's systems")
    app.buttons["Done"].tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 5))
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
