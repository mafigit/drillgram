import XCTest

/// Adding (#105, stage 4.4): "+" in the bar offers the web's palette of kinds; the box goes where
/// the core's tool puts a box given no place, selected, its name ready to type. "Connect to…" from
/// a selected box draws a line to the card tapped next or found by the search. Inside a box, what
/// is added is added there. Each a change of the history, undone in one step.
@MainActor final class AddJourney: XCTestCase {
  let app = XCUIApplication()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func line(_ said: String) -> XCUIElement { app.descendants(matching: .any)["line: \(said)"] }
  var status: XCUIElement { app.staticTexts["change"] }

  func edit() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing: what adds is pressable")
  }

  /// A button of the bar: on the phone a sheet pulled up lies over it, and is pulled down first.
  func press(_ id: String) {
    let button = app.buttons[id]
    if !button.isHittable, let sheet = [app.navigationBars["Box"], app.navigationBars["Line"]].first(where: \.exists) {
      sheet.swipeDown()
      // Once the sheet has come to rest below it.
      _ = XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: button)], timeout: 5)
    }
    button.tap()
  }

  /// An element of the inspector brought into sight: on the phone its sheet's rows scrolled.
  @discardableResult func shown(_ element: XCUIElement) -> XCUIElement {
    for _ in 0..<4 where !(element.exists && element.isHittable) {
      let form = app.collectionViews.firstMatch
      guard form.exists else { break }
      if element.exists, element.frame.midY < form.frame.midY { form.swipeDown() } else { form.swipeUp() }
    }
    return element
  }

  /// "+" and a kind: the box added, named as its kind, its name ready to type over.
  func add(_ kind: String) {
    press("Add")
    app.buttons["add: \(kind)"].tap()
    XCTAssertTrue(card(kind).waitForExistence(timeout: 5))
    XCTAssertTrue(card(kind).waitForSelected(), "the new card is selected")
  }

  func testAddIsDisabledWhileLocked() {
    XCTAssertFalse(app.buttons["Add"].exists && app.buttons["Add"].isEnabled, "nothing is added to a locked workspace (J66)")
    keep("locked bar")
  }

  func testTheWebsPaletteOfKinds() {
    edit()
    press("Add")
    for kind in ["Box", "Person", "Software System", "Container", "Component", "Code", "Infrastructure Node", "Deployment Node"] {
      XCTAssertTrue(app.buttons["add: \(kind)"].exists, kind)
    }
    keep("palette")
  }

  func testABoxAddedIsSelectedItsNameReadyToType() {
    edit()
    add("Software System")
    XCTAssertEqual(app.textFields["Name"].value as? String, "Software System", "in the inspector")
    keep("added")
    // Its name selected: what is typed replaces it.
    app.typeText("Billing\n")
    XCTAssertTrue(card("Billing").waitForExistence(timeout: 5))
    XCTAssertFalse(card("Software System").exists)
    press("Undo")
    XCTAssertTrue(card("Software System").waitForExistence(timeout: 5), "the name, then")
    press("Undo")
    XCTAssertTrue(card("Software System").waitForNonExistence(timeout: 5), "the box: a step each")
  }

  func testAnEmptyNameForANewBoxIsRefusedInTheCoresWords() {
    edit()
    add("Person")
    app.typeText(XCUIKeyboardKey.delete.rawValue + "\n")
    XCTAssertTrue(app.staticTexts["Input validation error: Invalid arguments for tool edit_box: name: Too small: expected string to have >=1 characters"].waitForExistence(timeout: 5))
    XCTAssertTrue(card("Person").exists, "the box keeps its name")
  }

  /// Inside a box, what is added is the box's: drill in and add there.
  func testABoxInsideABox() {
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: 5))
    edit()
    add("Container")
    app.typeText("Cart Service\n")
    XCTAssertTrue(card("Cart Service").waitForExistence(timeout: 5))
    // On the phone the crumbs are a menu under the view's title.
    if !app.buttons["crumb: Overview"].exists { press("Trail") }
    app.buttons["crumb: Overview"].tap()
    XCTAssertTrue(card("Support Desk").waitForExistence(timeout: 5))
    XCTAssertFalse(card("Cart Service").exists, "it stands inside Web Shop")
  }

  func testConnectToACardTapped() {
    edit()
    card("Ad Network").tap()
    shown(app.buttons["Connect to…"]).tap()
    XCTAssertTrue(app.staticTexts["connecting"].waitForExistence(timeout: 5), "says what a tap does now")
    card("Inventory").tap()
    XCTAssertTrue(line("Ad Network → Inventory").waitForExistence(timeout: 5))
    XCTAssertTrue(app.textFields["Label"].waitForExistence(timeout: 5), "the new line is selected, its label next")
    keep("connected")
    press("Undo")
    XCTAssertTrue(line("Ad Network → Inventory").waitForNonExistence(timeout: 5))
  }

  /// After "Connect to…" the new line's label has the keyboard: what is typed is its label.
  func testTheLabelOfANewLineTakesTheKeys() {
    edit()
    card("Ad Network").tap()
    shown(app.buttons["Connect to…"]).tap()
    card("Inventory").tap()
    XCTAssertTrue(line("Ad Network → Inventory").waitForExistence(timeout: 5))
    let label = app.textFields["Label"]
    XCTAssertTrue(label.waitForExistence(timeout: 5))
    XCTAssertTrue(until(label, "hasKeyboardFocus == true"), "the label has the keyboard")
    app.typeText("Shows ads for\n")
    XCTAssertTrue(until(label, "value == 'Shows ads for'"), "what was typed is the line's label")
    press("Undo")
    XCTAssertTrue(until(label, "value != 'Shows ads for'"), "the label undone")
  }

  func until(_ element: XCUIElement, _ predicate: String, timeout: TimeInterval = 5) -> Bool {
    XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: predicate), object: element)], timeout: timeout) == .completed
  }

  /// On the phone the inspector's sheet lies over the bar: Undo and Redo are in the sheet too.
  func testUndoIsInTheSheetOnThePhone() throws {
    try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "the inspector is a column beside the canvas on the iPad")
    edit()
    card("Ad Network").tap()
    XCTAssertTrue(app.navigationBars["Box"].waitForExistence(timeout: 5))
    app.navigationBars["Box"].swipeUp()
    let undo = app.buttons["Undo in the sheet"]
    XCTAssertTrue(undo.waitForExistence(timeout: 5))
    XCTAssertFalse(undo.isEnabled, "nothing to undo yet")
    shown(app.buttons["Red"]).tap()
    XCTAssertTrue(app.buttons["Red"].waitForSelected())
    XCTAssertTrue(undo.waitForEnabled())
    undo.tap()
    XCTAssertTrue(app.buttons["No colour"].waitForSelected(), "undone from the sheet")
  }

  func testConnectToACardFound() {
    edit()
    card("Ad Network").tap()
    shown(app.buttons["Connect to…"]).tap()
    app.buttons["Find a card"].tap()
    app.typeText("Invent")
    app.buttons["found: Inventory"].tap()
    XCTAssertTrue(line("Ad Network → Inventory").waitForExistence(timeout: 5))
    // Once the finder has gone, its label has the keys, as after a tap.
    XCTAssertTrue(until(app.textFields["Label"], "hasKeyboardFocus == true"), "the label has the keyboard")
  }

  func testConnectingCanBeCancelled() {
    edit()
    card("Ad Network").tap()
    shown(app.buttons["Connect to…"]).tap()
    app.buttons["Cancel connecting"].tap()
    XCTAssertFalse(app.staticTexts["connecting"].exists)
    card("Inventory").tap()
    XCTAssertEqual(app.staticTexts["selection"].label, "Selected: Inventory", "a tap selects again")
  }

  /// Inside a box two cards from outside it are not connected there: refused in the core's words.
  func testTwoCardsFromOutsideTheBoxAreRefusedInTheCoresWords() {
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: 5))
    edit()
    card("Customer").tap()
    shown(app.buttons["Connect to…"]).tap()
    card("Customer Accounts").tap()
    XCTAssertTrue(app.staticTexts["These boxes cannot be connected on this view. Check the diagram and their IDs."].waitForExistence(timeout: 5))
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
