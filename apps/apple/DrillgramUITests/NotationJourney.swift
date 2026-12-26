import XCTest

/// A view's notation (J89, J117): "Notation" under View says the view's own ("Notation: C4
/// diagram") or the one taken on from around it, and offers any shapes or as around it and C4, then
/// UML's and SysML's diagrams, each group folded while the workspace uses none of it and open once
/// it does; a pick is one change said in the history's words, which undo takes back. Locked, it is
/// not changed. What it offers is the core's (`session_editor`'s `notations`).
@MainActor final class NotationJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var status: XCUIElement { app.staticTexts["change"] }
  /// "Notation" in View, by its words: in the phone's View under More an item carries no identifier.
  var notation: XCUIElement { app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Notation'")).firstMatch }
  func item(_ label: String) -> XCUIElement { app.collectionViews.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch }

  func edit() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  func testANotationIsPickedAndUMLIsOpenOnceUsed() {
    edit()
    openViewMenu()
    XCTAssertTrue(notation.waitForExistence(timeout: Journey.patience), "Notation under View")
    XCTAssertEqual(notation.label, "Notation: C4 diagram", "the view's own")
    notation.tap()
    XCTAssertTrue(item("Any shapes").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(item("C4 diagram").exists)
    XCTAssertTrue(item("SysML").exists, "SysML folded")
    XCTAssertFalse(item("UML class diagram").exists, "UML folded while the workspace uses none")
    keep("notation")
    item("UML").tap()
    XCTAssertTrue(item("UML class diagram").waitForExistence(timeout: Journey.patience))
    item("UML class diagram").tap()
    XCTAssertTrue(said(status, #"Drew "Overview" as a UML class diagram"#), "said: \(status.exists ? status.label : "nothing")")
    openViewMenu()
    XCTAssertTrue(notation.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(notation.label, "Notation: UML class diagram")
    notation.tap()
    XCTAssertTrue(item("UML class diagram").waitForExistence(timeout: Journey.patience), "open once used")
    XCTAssertFalse(item("UML").exists, "no longer folded")
    dismissMenu()
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    XCTAssertTrue(said(status, "Undid"), "said: \(status.exists ? status.label : "nothing")")
    openViewMenu()
    XCTAssertTrue(notation.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(notation.label, "Notation: C4 diagram", "one undo takes it back")
  }

  /// Drilled into while locked, then edited: a double tap while editing selects the card too, and
  /// its inspector takes the bar's room.
  func testInsideABoxTheNotationAroundItIsTakenOn() {
    card("Web Shop").doubleTap()
    // The crumbs, or on the phone the trail that holds them.
    let inside = NSPredicate(format: "identifier == 'crumb: Web Shop' OR (identifier == 'Trail' AND label CONTAINS 'Web Shop')")
    XCTAssertTrue(app.buttons.matching(inside).firstMatch.waitForExistence(timeout: Journey.patience), "inside Web Shop")
    edit()
    openViewMenu()
    XCTAssertTrue(notation.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(notation.label, "Notation: C4 diagram, taken on from around it")
    notation.tap()
    XCTAssertTrue(item("As around it: C4 diagram").waitForExistence(timeout: Journey.patience))
  }

  /// "New sequence diagram…", last under UML (J107, J117): the web's form, its title asked; added,
  /// the sequence diagram opens at once as a view of its own, said in the history's words.
  func testANewSequenceDiagramOpensAtOnce() {
    edit()
    openViewMenu()
    XCTAssertTrue(notation.waitForExistence(timeout: Journey.patience))
    notation.tap()
    XCTAssertTrue(item("UML").waitForExistence(timeout: Journey.patience))
    item("UML").tap()
    XCTAssertTrue(item("New sequence diagram\u{2026}").waitForExistence(timeout: Journey.patience), "last under UML")
    item("New sequence diagram\u{2026}").tap()
    XCTAssertTrue(app.navigationBars["New sequence diagram"].waitForExistence(timeout: Journey.patience), "its form")
    let title = app.textFields["Title"]
    XCTAssertTrue(title.waitForKeys(), "its title has the cursor")
    XCTAssertFalse(app.buttons["Add sequence diagram"].isEnabled, "none without a title")
    title.typeText("Checkout")
    app.buttons["Add sequence diagram"].tap()
    XCTAssertTrue(said(status, #"Added the sequence diagram "Checkout""#), "said: \(status.exists ? status.label : "nothing")")
    // Its title in the bar, or on the phone in the trail.
    XCTAssertTrue(app.navigationBars.staticTexts.containing(NSPredicate(format: "label CONTAINS 'Checkout'")).firstMatch.waitForExistence(timeout: Journey.patience)
                  || app.buttons["Trail"].label.contains("Checkout"), "opened at once")
    keep("sequence")
  }

  func testLockedTheNotationIsNotChanged() {
    openViewMenu()
    XCTAssertTrue(notation.waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(notation.isEnabled, "locked")
  }

  /// Whether the element's words come to have these in them, within the patience.
  func said(_ element: XCUIElement, _ words: String) -> Bool {
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", words), object: element)
    return XCTWaiter().wait(for: [done], timeout: Journey.patience) == .completed
  }

  /// The menu View, in the bar or under More where the bar is narrow.
  func openViewMenu() {
    let inBar = app.buttons["View"]
    if inBar.exists, inBar.isHittable {
      inBar.tap()
    } else {
      app.buttons["More"].tap()
      let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", ["View", "More"])).firstMatch
      XCTAssertTrue(found.waitForExistence(timeout: Journey.patience))
      if found.label == "More" { found.tap() }
      app.collectionViews.buttons["View"].tap()
    }
  }

  /// The menus closed by a tap on the canvas below them: on the phone a tap at the top lands on a
  /// submenu's header, which goes back a level only.
  func dismissMenu() {
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.8)).tap()
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
