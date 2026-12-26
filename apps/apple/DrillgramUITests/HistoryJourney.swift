import XCTest

/// The history (J31, J149): "History" under More lists every change in the history's words with
/// its time. A change picked there shows the workspace as it was then, viewed and not changed: a
/// bar over the canvas says "Viewing change … of …", what changes is disabled, Undo and Redo step
/// on as ever, and "Back to now" brings every change back. After an undo the history says that a
/// change now drops the later ones; an undo is no look back.
@MainActor final class HistoryJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var past: XCUIElement { app.staticTexts["past"] }
  /// A change in the list of the history, by words of it.
  func change(_ words: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "identifier == 'change in the history' AND label CONTAINS %@", words)).firstMatch
  }

  func testAChangePickedInTheHistoryIsViewedNotChanged() {
    addBox("Online Shop")
    addBox("Billing")
    more("History")
    let changes = app.buttons.matching(identifier: "change in the history")
    XCTAssertTrue(changes.element(boundBy: 4).waitForExistence(timeout: Journey.patience), "every change")
    XCTAssertTrue(change("Loaded the example").exists, "in the history's words")
    XCTAssertEqual(changes.count, 5)
    // The first box named: "Online Shop", before "Billing" was added.
    XCTAssertTrue(changes.element(boundBy: 2).label.hasPrefix(#"Edited "Box""#), changes.element(boundBy: 2).label)
    changes.element(boundBy: 2).tap()
    XCTAssertTrue(past.waitForExistence(timeout: Journey.patience), "viewing the past")
    XCTAssertEqual(past.label, "Viewing change 3 of 5")
    app.buttons["Done"].tap()
    XCTAssertTrue(card("Online Shop").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(card("Billing").exists, "as it was then")
    XCTAssertFalse(app.buttons["Add"].isEnabled, "nothing changes while the past is viewed")
    XCTAssertTrue(bar("Redo").isEnabled, "Redo steps on as ever")
    keep("viewing the past")
    app.buttons["Back to now"].tap()
    XCTAssertTrue(card("Billing").waitForExistence(timeout: Journey.patience), "every change back")
    XCTAssertFalse(past.exists)
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing again")
  }

  func testAfterAnUndoAChangeNowDropsTheLaterOne() {
    addBox("Online Shop")
    bar("Undo").tap()
    XCTAssertTrue(card("Online Shop").waitForNonExistence(timeout: Journey.patience))
    more("History")
    XCTAssertTrue(app.staticTexts["A change now drops the later change."].waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(past.exists, "an undo is no look back")
    app.buttons["Done"].tap()
    XCTAssertTrue(app.buttons["Add"].isEnabled, "still editing")
  }

  /// Undo or Redo of the bar, by its identifier: the phone's sheet has an "Undo" of its own.
  func bar(_ id: String) -> XCUIElement { app.buttons.matching(identifier: id).firstMatch }

  /// A box added by "Add" and named; its name typed over the kind's.
  func addBox(_ name: String) {
    app.buttons["Add"].tap()
    app.buttons["add: Box"].tap()
    let field = app.textFields["Name"]
    XCTAssertTrue(field.waitForKeys())
    field.typeText(name + "\n")
    XCTAssertTrue(card(name).waitForExistence(timeout: Journey.patience), name)
  }

  /// An item of "More". Where the bar is narrow the system's own overflow menu is "More", and the
  /// app's is an item in it.
  func more(_ item: String) {
    app.buttons["More"].tap()
    let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", [item, "More"])).firstMatch
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience), "\(item) or More in the menu")
    if found.label == "More" {
      found.tap()
      XCTAssertTrue(app.collectionViews.buttons[item].waitForExistence(timeout: Journey.patience), "\(item) under More")
    }
    app.collectionViews.buttons[item].tap()
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
