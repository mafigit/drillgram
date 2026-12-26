import XCTest

/// The reader's lens (#105, stage 4.2; the web's J12 and J69): a perspective of a tag group shows
/// each card's tag of it, sticky notes can be hidden; it is how the reader looks, not a change of
/// the workspace, and it stays from view to view.
@MainActor final class LensJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  /// The example with Customer and Web Shop tagged "Shop" of the group "Team", Warehouse
  /// "Logistics", and a sticky note on the Overview.
  func launchTagged() throws {
    let events = [
      #"{"type":"exampleLoaded","edition":2}"#,
      #"{"type":"objectTagged","object":"Customer","group":"Team","tag":"Shop"}"#,
      #"{"type":"objectTagged","object":"WebShop","group":"Team","tag":"Shop"}"#,
      #"{"type":"objectTagged","object":"Warehouse","group":"Team","tag":"Logistics"}"#,
      #"{"type":"objectAdded","view":"landscape","kind":"box","name":"Ask legal","details":{"shape":"stickyNote"},"at":{"x":40,"y":40}}"#,
    ]
    let entries = events.enumerated().map { #"{"id":"e\#($0.offset)","type":"change","at":"2026-12-22T10:00:0\#($0.offset).000Z","event":\#($0.element)}"# }
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(#"{"format":"drillgram-workspace","version":1,"name":"Tagged","entries":[\#(entries.joined(separator: ","))]}"#.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = file.path
    app.launch()
    XCTAssertTrue(app.staticTexts["workspace"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(app.staticTexts["Tagged"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(card("Ask legal").waitForExistence(timeout: Journey.patience))
  }

  func testStickyNotesHiddenAreGoneFromTheCanvasAndStayGoneFromViewToView() throws {
    try launchTagged()
    app.buttons["Tags"].tap()
    let notes = app.switches["Hide sticky notes"]
    XCTAssertTrue(notes.waitForExistence(timeout: Journey.patience))
    flip(notes)
    XCTAssertTrue(card("Ask legal").waitForNonExistence(timeout: Journey.patience), "the note is hidden")
    XCTAssertTrue(card("Customer").exists)
    keep("notes hidden")
    app.buttons["Done"].tap()
    card("Web Shop").doubleTap()
    XCTAssertTrue(app.buttons["crumb: Web Shop"].waitForExistence(timeout: Journey.patience))
    app.buttons["crumb: Overview"].tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(card("Ask legal").exists, "still hidden back on the Overview")
  }

  func testAPerspectiveShowsEachCardsTagOfItsGroup() throws {
    try launchTagged()
    XCTAssertFalse(card("Customer").label.contains("Team"))
    app.buttons["Tags"].tap()
    XCTAssertTrue(app.staticTexts["Team"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(app.staticTexts["Shop"].exists)
    XCTAssertTrue(app.staticTexts["Logistics"].exists)
    flip(app.switches["Perspective Team"])
    let tagged = NSPredicate(format: "label CONTAINS 'Team: Shop'")
    XCTAssertEqual(XCTWaiter().wait(for: [expectation(for: tagged, evaluatedWith: card("Customer"))], timeout: Journey.patience), .completed, card("Customer").label)
    XCTAssertTrue(card("Warehouse").label.contains("Team: Logistics"), card("Warehouse").label)
    XCTAssertFalse(card("Payments").label.contains("Team"))
    keep("perspective")
  }

  /// Focus on a tag shows only its boxes, hiding one leaves them out, with their lines; the bar
  /// says a lens is on, and "Show all" brings everything back (J12).
  func testFocusAndHideLeaveBoxesOutUntilShowAll() throws {
    try launchTagged()
    XCTAssertEqual(app.buttons["Tags"].label, "Tags and perspectives", "no lens on")
    app.buttons["Tags"].tap()
    XCTAssertTrue(app.staticTexts["2 boxes"].waitForExistence(timeout: Journey.patience), "Shop: Customer and Web Shop")
    app.buttons["Focus Shop"].tap()
    XCTAssertTrue(card("Payments").waitForNonExistence(timeout: Journey.patience), "only the boxes tagged Shop")
    XCTAssertTrue(card("Customer").exists && card("Web Shop").exists)
    XCTAssertTrue(app.buttons["Focus Shop"].isSelected)
    keep("focus")
    app.buttons["Focus Shop"].tap()
    XCTAssertTrue(card("Payments").waitForExistence(timeout: Journey.patience), "the focus left")
    app.buttons["Hide Logistics"].tap()
    XCTAssertTrue(card("Warehouse").waitForNonExistence(timeout: Journey.patience))
    XCTAssertFalse(app.descendants(matching: .any)["line: Warehouse Worker → Warehouse"].exists, "a line to a box not shown goes with it")
    app.buttons["Done"].tap()
    XCTAssertEqual(app.buttons["Tags"].label, "Tags and perspectives, on", "the bar says a lens is on")
    keep("hidden, the bar")
    app.buttons["Tags"].tap()
    app.buttons["Show all"].tap()
    XCTAssertTrue(card("Warehouse").waitForExistence(timeout: Journey.patience))
    app.buttons["Done"].tap()
    XCTAssertEqual(app.buttons["Tags"].label, "Tags and perspectives")
  }

  /// Every card left out: the view says so, and "Show all" there brings them back.
  func testAViewWhoseEveryCardIsHiddenSaysSo() throws {
    try launchTagged()
    app.buttons["Tags"].tap()
    app.buttons["Focus Shop"].tap()
    app.buttons["Hide Shop"].tap()
    app.buttons["Done"].tap()
    let said = app.staticTexts["The tags leave out every card of this view."]
    XCTAssertTrue(said.waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(card("Customer").exists)
    keep("every card hidden")
    app.buttons["Show all"].tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(said.exists)
  }

  /// As the web's search: a box the lens hides is still found, and its view opens, with nothing
  /// selected on it.
  func testABoxTheLensHidesIsFoundAndNothingIsSelected() throws {
    try launchTagged()
    app.buttons["Tags"].tap()
    app.buttons["Hide Logistics"].tap()
    app.buttons["Done"].tap()
    XCTAssertTrue(card("Warehouse").waitForNonExistence(timeout: Journey.patience))
    app.buttons["Search"].tap()
    XCTAssertTrue(app.textFields["Search"].waitForKeys(), "the search takes the keys")
    app.typeText("warehouse")
    XCTAssertTrue(app.buttons["found: Warehouse"].waitForExistence(timeout: Journey.patience))
    app.buttons["found: Warehouse"].tap()
    XCTAssertEqual(app.staticTexts["selection"].label, "Nothing selected")
    XCTAssertFalse(card("Warehouse").exists)
  }

  func testAWorkspaceWithoutTagsSaysSo() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Tags"].tap()
    XCTAssertTrue(app.staticTexts["No tags yet."].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(app.switches["Hide sticky notes"].exists)
  }

  /// A toggle turned by its switch: a tap on the middle of its row lands on its words.
  /// The switch's value is read until it is another: on a slow machine it changes after the tap.
  /// On GitHub's Macs a tap now and then reached the switch and its own recognisers let it go: the
  /// touches report shows the tap on the UISwitch and none of its long presses, which a tap that
  /// turns it always shows (2026-12-26, 40 of 40 on iOS 26.5 here). Only then is it tapped again,
  /// three taps at most, each said in the log; one its long press took and nothing turned stays red.
  func flip(_ toggle: XCUIElement) {
    for tap in 1...3 {
      let before = toggle.value as? String
      toggle.switches.firstMatch.tap()
      let turned = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { toggle.value as? String != before } }, object: nil)
      if XCTWaiter().wait(for: [turned], timeout: Journey.patience) == .completed { return }
      let touches = app.descendants(matching: .any)["touches report"].label
      // The last touch that began on a switch, and what took it.
      let last = touches.range(of: "began", options: .backwards).map { String(touches[$0.lowerBound...]) } ?? ""
      let letGo = last.contains("control UISwitch") && !last.contains("UILongPressGestureRecognizer")
      guard tap < 3, letGo else {
        XCTFail("\(toggle.label) turned; touches: \(last)")
        return
      }
      XCTContext.runActivity(named: "Tap \(tap) reached the switch and its recognisers let it go (\(last)): tapped again") { _ in }
    }
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
