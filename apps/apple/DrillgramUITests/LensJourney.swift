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

  /// J12 step 7: in the panel a tag renamed and a group deleted, each a change of the workspace said
  /// in the history's words and taken back by undo; locked, the panel offers neither (J66).
  func testATagRenamedAndAGroupDeletedInThePanelAreChangesUndone() throws {
    try launchTagged()
    app.buttons["Tags"].tap()
    XCTAssertTrue(app.staticTexts["Shop"].waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(app.buttons["Rename the tag Shop"].exists, "locked: looked at, not changed")
    XCTAssertFalse(app.buttons["Delete the tag group Team"].exists)
    app.buttons["Done"].tap()
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    app.buttons["Tags"].tap()
    let rename = app.buttons["Rename the tag Shop"]
    XCTAssertTrue(rename.waitForExistence(timeout: Journey.patience))
    rename.tap()
    let asked = app.alerts["Rename the tag Shop"]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience))
    let field = asked.textFields.firstMatch
    XCTAssertTrue(field.waitForKeys(), "the name takes the keys")
    // Letters added to the name, no delete key: that key from XCUITest turns the keyboard to a
    // hardware one's bar, and the next touch, meant for "Rename", only turns it back
    // (ImportJourney's `paste`).
    field.typeText(" front")
    asked.buttons["Rename"].tap()
    XCTAssertTrue(app.staticTexts["Shop front"].waitForExistence(timeout: Journey.patience), "renamed in the panel")
    XCTAssertFalse(app.staticTexts["Shop"].exists)
    XCTAssertEqual(app.staticTexts["change"].label, "Renamed the tag Shop to \"Shop front\"")
    keep("renamed")
    app.buttons["Delete the tag group Team"].tap()
    XCTAssertTrue(app.staticTexts["No tags yet."].waitForExistence(timeout: Journey.patience), "the group and its tags gone")
    XCTAssertEqual(app.staticTexts["change"].label, "Deleted the tag group Team")
    app.buttons["Done"].tap()
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    app.buttons["Tags"].tap()
    XCTAssertTrue(app.staticTexts["Shop front"].waitForExistence(timeout: Journey.patience), "undo brings the group back")
    XCTAssertTrue(app.staticTexts["Logistics"].exists)
  }

  /// J12 step 7, the other two: a group renamed and a tag deleted in the panel, each a change said in
  /// the history's words and taken back by undo.
  func testAGroupRenamedAndATagDeletedInThePanelAreChangesUndone() throws {
    try launchTagged()
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    app.buttons["Tags"].tap()
    let rename = app.buttons["Rename the tag group Team"]
    XCTAssertTrue(rename.waitForExistence(timeout: Journey.patience))
    rename.tap()
    let asked = app.alerts["Rename the tag group Team"]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience))
    let field = asked.textFields.firstMatch
    XCTAssertTrue(field.waitForKeys(), "the name takes the keys")
    // Letters added, no delete key (as the tag's rename above).
    field.typeText(" A")
    asked.buttons["Rename"].tap()
    XCTAssertTrue(app.staticTexts["change"].waitForLabel("Renamed the tag group Team to \"Team A\""))
    XCTAssertTrue(app.staticTexts["Team A"].waitForExistence(timeout: Journey.patience), "renamed in the panel")
    app.buttons["Delete the tag Logistics"].tap()
    XCTAssertTrue(app.staticTexts["change"].waitForLabel("Deleted the tag Logistics"))
    XCTAssertTrue(app.staticTexts["Logistics"].waitForNonExistence(timeout: Journey.patience), "the tag gone, from every box")
    XCTAssertTrue(app.staticTexts["Shop"].exists, "the other tag stays")
    keep("group renamed, tag deleted")
    app.buttons["Done"].tap()
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    app.buttons["Tags"].tap()
    XCTAssertTrue(app.staticTexts["Logistics"].waitForExistence(timeout: Journey.patience), "undo brings the tag back")
  }

  /// "Rename" and "Delete" of a tag and of a group are each a finger's size, 44 points both ways,
  /// and lie apart: a delete asks nothing.
  func testRenameAndDeleteInThePanelAreAFingersSizeAndApart() throws {
    try launchTagged()
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    app.buttons["Tags"].tap()
    let pairs = [("Rename the tag Shop", "Delete the tag Shop"), ("Rename the tag group Team", "Delete the tag group Team")]
    for (renaming, deleting) in pairs {
      let (rename, delete) = (app.buttons[renaming], app.buttons[deleting])
      XCTAssertTrue(rename.waitForExistence(timeout: Journey.patience))
      for button in [rename, delete] {
        XCTAssertGreaterThanOrEqual(button.frame.width, 44, "\(button.label): \(button.frame)")
        XCTAssertGreaterThanOrEqual(button.frame.height, 44, "\(button.label): \(button.frame)")
      }
      XCTAssertFalse(rename.frame.intersects(delete.frame), "\(rename.frame) \(delete.frame)")
    }
    keep("a finger's size")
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

  /// A toggle turned by its switch, pressed once for 0.3 s: a tap on the middle of its row lands on
  /// its words. On a slow iPad (iPadOS 26.5) the stock SwiftUI switch loses XCUITest's short tap even
  /// in an app of nothing else: of 20 taps 3 to 11 turned it, of 20 presses of 0.15 s 12 to 16, of
  /// 0.3 s all 20, in a Form and in a popover, with and without TouchWatch (2026-12-27). The
  /// switch's value is read until it is another: on a slow machine it changes after the press.
  /// Where it does not turn, the failure says the last touch from the touches report.
  func flip(_ toggle: XCUIElement) {
    let before = toggle.value as? String
    toggle.switches.firstMatch.press(forDuration: 0.3)
    let turned = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { toggle.value as? String != before } }, object: nil)
    if XCTWaiter().wait(for: [turned], timeout: Journey.patience) == .completed { return }
    let touches = app.descendants(matching: .any)["touches report"].label
    let last = touches.range(of: "began", options: .backwards).map { String(touches[$0.lowerBound...]) } ?? ""
    XCTFail("\(toggle.label) turned; touches: \(last)")
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
