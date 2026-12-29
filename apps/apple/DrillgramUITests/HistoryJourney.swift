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
  func testAChangePickedInTheHistoryIsViewedNotChanged() {
    addBox("Online Shop")
    addBox("Billing")
    more("History")
    XCTAssertTrue(app.staticTexts["5 of 5"].waitForExistence(timeout: Journey.patience), "every change")
    XCTAssertTrue(change(at: 1).label.hasPrefix("Loaded the example"), "in the history's words: \(change(at: 1).label)")
    // The first box named: "Online Shop", before "Billing" was added.
    let third = change(at: 3)
    XCTAssertTrue(third.label.hasPrefix(#"Edited "Box""#), third.label)
    third.tap()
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

  /// "Restore this version" on the bar of the past asks first, with how many later changes go;
  /// cancelled nothing goes, restored they go for good: the past is now, Redo has nothing left, and
  /// the history ends at the change restored.
  func testAVersionRestoredDropsTheLaterChanges() {
    addBox("Online Shop")
    addBox("Billing")
    more("History")
    XCTAssertTrue(app.staticTexts["5 of 5"].waitForExistence(timeout: Journey.patience))
    change(at: 3).tap()
    XCTAssertTrue(past.waitForExistence(timeout: Journey.patience))
    app.buttons["Done"].tap()
    app.buttons["Restore this version"].tap()
    let asked = app.alerts["Restore this version?"]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience), "asked first")
    XCTAssertTrue(asked.staticTexts["The diagram goes back to change 3, and the 2 later changes go from the history for good."].exists)
    asked.buttons["Cancel"].tap()
    XCTAssertEqual(past.label, "Viewing change 3 of 5", "cancelled, nothing goes")
    app.buttons["Restore this version"].tap()
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience))
    keep("restore asked")
    asked.buttons["Restore"].tap()
    XCTAssertTrue(past.waitForNonExistence(timeout: Journey.patience), "the past is now")
    XCTAssertTrue(card("Online Shop").exists)
    XCTAssertFalse(card("Billing").exists, "the later changes gone")
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    XCTAssertFalse(bar("Redo").isEnabled, "Redo has nothing left")
    more("History")
    XCTAssertTrue(app.staticTexts["3 of 3"].waitForExistence(timeout: Journey.patience), "the history ends there")
  }

  /// With more changes than the sheet shows at once, the history opens with its current change in
  /// sight, as the web's keeps it.
  func testTheHistoryOpensAtItsCurrentChange() {
    for name in ["One", "Two", "Three", "Four", "Five"] { addBox(name) }
    more("History")
    XCTAssertTrue(app.staticTexts["11 of 11"].waitForExistence(timeout: Journey.patience), "every change")
    let current = row(11)
    XCTAssertTrue(current.waitForExistence(timeout: Journey.patience), "the current change made")
    XCTAssertTrue(current.isHittable, "and in sight")
    keep("current change")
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

  /// A change of the history by its place.
  func row(_ position: Int) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "identifier == 'change in the history' AND value == %@", "\(position)")).firstMatch
  }

  /// A change earlier than the one in sight, brought into it: the list makes only the rows near
  /// what it shows.
  func change(at position: Int) -> XCUIElement {
    let found = row(position), list = app.collectionViews["change log"]
    for _ in 0..<6 where !(found.exists && found.isHittable) { list.swipeDown() }
    return found
  }

  /// Undo or Redo of the bar, by its identifier: the phone's sheet has an "Undo" of its own.
  func bar(_ id: String) -> XCUIElement { app.buttons.matching(identifier: id).firstMatch }

  /// A box added by "Add" and named; its name typed over the kind's.
  func addBox(_ name: String) {
    app.buttons["Add"].tap()
    Journey.shape("Box", in: app).tap()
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
