import XCTest

/// Adding (#105, stage 4.4): "+" in the bar offers the web's palette of kinds; the box goes where
/// the core's tool puts a box given no place, selected, its name ready to type. "Connect to…" from
/// a selected box draws a line to the card tapped next or found by the search. Inside a box, what
/// is added is added there. Each a change of the history, undone in one step.
@MainActor final class AddJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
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
    // By its identifier: on the phone the sheet's "Undo in the sheet" is labelled "Undo" too.
    let byId = app.buttons.matching(identifier: id)
    let button = byId.count > 0 ? byId.firstMatch : app.buttons[id]
    if !button.isHittable, let sheet = [app.navigationBars["Box"], app.navigationBars["Line"]].first(where: \.exists) {
      sheet.swipeDown()
      // Once the sheet has come to rest below it.
      _ = Waiter().wait(for: [Expected(predicate: NSPredicate(format: "isHittable == true"), object: button)], timeout: 5)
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
    Journey.shape(kind, in: app).tap()
    XCTAssertTrue(card(kind).waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(card(kind).waitForSelected(), "the new card is selected")
  }

  func testAddIsDisabledWhileLocked() {
    XCTAssertFalse(app.buttons["Add"].exists && app.buttons["Add"].isEnabled, "nothing is added to a locked workspace (J66)")
    keep("locked bar")
  }

  /// The core's libraries and tabs, as the web's "+" (J46): on a C4 view Basic and C4. Code is a
  /// library of its own, a shape a language: under "More libraries", where a Go struct is added.
  func testTheWebsPaletteOfKinds() {
    edit()
    press("Add")
    // The core's first library (C4) first, Basic after it: a row out of the menu's sight is no element
    // until it is scrolled into sight.
    XCTAssertTrue(Journey.shape("Person", in: app).waitForExistence(timeout: Journey.patience), "the menu")
    // Nothing selected, no inspector: the menu is the only list. What scrolls out of its sight is no
    // element, so it is not found by what it holds.
    let menu = app.collectionViews.firstMatch
    for kind in ["Person", "Software System", "Container", "Component", "Infrastructure Node", "Deployment Node", "Box"] {
      XCTAssertTrue(Journey.scrolledTo(Journey.shape(kind, in: app), in: menu, swipes: 15), kind)
    }
    keep("palette")
    let more = app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'More libraries'")).firstMatch
    XCTAssertTrue(Journey.scrolledTo(more, in: menu, swipes: 15), "at the end")
    more.tap()
    XCTAssertTrue(app.navigationBars["Shapes"].waitForExistence(timeout: Journey.patience), "the core's title")
    app.buttons["library: Code"].tap()
    let go = app.buttons["Add Go"]
    XCTAssertTrue(go.waitForExistence(timeout: Journey.patience), "a language")
    XCTAssertTrue(app.buttons["Add Python"].exists, "another")
    go.tap()
    XCTAssertTrue(card("Go").waitForExistence(timeout: Journey.patience), "a piece of code added")
    XCTAssertTrue(app.textFields["Technology"].waitForValue(["Go struct"]), "its language's most usual thing")
  }

  /// J124: a shape of "+" lands in sight, near the card selected, as the core places it (beside it,
  /// else the nearest free place): the view does not zoom to it. A view fitted and untouched is fitted
  /// again to what the diagram now holds (the canvas's own rule), so the cards may shift; the zoom stays.
  func testANewShapeLandsInSightTheViewNotZoomed() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(card("Customer").waitForSelected())
    let before = card("Customer").frame
    press("Add")
    let shape = Journey.shape("Person", in: app)
    XCTAssertTrue(shape.waitForExistence(timeout: Journey.patience), "Person in +")
    shape.tap()
    let person = card("Person")
    XCTAssertTrue(person.waitForExistence(timeout: Journey.patience), "a person added")
    XCTAssertTrue(person.waitForSelected(), "selected")
    // Its name takes the keys; the typing ended, the keyboard that the canvas gives way to goes.
    let name = app.textFields["Name"]
    XCTAssertTrue(name.waitForKeys(), "the name takes the keys")
    name.typeText("\n")
    XCTAssertEqual(card("Customer").frame.width, before.width, accuracy: 1, "the view did not zoom")
    XCTAssertTrue(app.windows.firstMatch.frame.contains(person.frame), "in sight: \(person.frame)")
    XCTAssertLessThan(hypot(person.frame.midX - card("Customer").frame.midX, person.frame.midY - card("Customer").frame.midY), before.width * 4, "near Customer")
  }

  func testABoxAddedIsSelectedItsNameReadyToType() {
    edit()
    add("Software System")
    XCTAssertTrue(app.textFields["Name"].waitForValue(["Software System"]), "in the inspector: \(String(describing: app.textFields["Name"].value))")
    keep("added")
    // Its name selected: what is typed replaces it.
    XCTAssertTrue(app.textFields["Name"].waitForKeys(), "the name takes the keys")
    app.typeText("Billing\n")
    XCTAssertTrue(card("Billing").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(card("Software System").exists)
    press("Undo")
    XCTAssertTrue(card("Software System").waitForExistence(timeout: Journey.patience), "the name, then")
    press("Undo")
    XCTAssertTrue(card("Software System").waitForNonExistence(timeout: Journey.patience), "the box: a step each")
  }

  /// Inside a box, what is added is the box's: drill in and add there.
  func testABoxInsideABox() {
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: Journey.patience))
    edit()
    add("Container")
    XCTAssertTrue(app.textFields["Name"].waitForKeys(), "the name takes the keys")
    app.typeText("Cart Service\n")
    XCTAssertTrue(card("Cart Service").waitForExistence(timeout: Journey.patience))
    // On the phone the crumbs are a menu under the view's title.
    if !app.buttons["crumb: Overview"].exists { press("Trail") }
    app.buttons["crumb: Overview"].tap()
    XCTAssertTrue(card("Support Desk").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(card("Cart Service").exists, "it stands inside Web Shop")
  }

  func testConnectToACardTapped() {
    edit()
    card("Ad Network").tap()
    shown(app.buttons["Connect to…"]).tap()
    XCTAssertTrue(app.staticTexts["connecting"].waitForExistence(timeout: Journey.patience), "says what a tap does now")
    card("Inventory").tap()
    XCTAssertTrue(line("Ad Network → Inventory").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(app.textFields["Label"].waitForExistence(timeout: Journey.patience), "the new line is selected, its label next")
    keep("connected")
    press("Undo")
    XCTAssertTrue(line("Ad Network → Inventory").waitForNonExistence(timeout: Journey.patience))
  }

  /// After "Connect to…" the new line's label has the keyboard: what is typed is its label.
  func testTheLabelOfANewLineTakesTheKeys() {
    edit()
    card("Ad Network").tap()
    shown(app.buttons["Connect to…"]).tap()
    card("Inventory").tap()
    XCTAssertTrue(line("Ad Network → Inventory").waitForExistence(timeout: Journey.patience))
    let label = app.textFields["Label"]
    XCTAssertTrue(label.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(until(label, "hasKeyboardFocus == true"), "the label has the keyboard")
    app.typeText("Shows ads for\n")
    XCTAssertTrue(until(label, "value == 'Shows ads for'"), "what was typed is the line's label")
    press("Undo")
    // The label typed right after drawing a line belongs to that change (the core's history).
    XCTAssertTrue(line("Ad Network → Inventory").waitForNonExistence(timeout: Journey.patience), "one undo takes the line with its label")
  }

  func until(_ element: XCUIElement, _ predicate: String, timeout: TimeInterval = Journey.patience) -> Bool {
    Waiter().wait(for: [Expected(predicate: NSPredicate(format: predicate), object: element)], timeout: timeout) == .completed
  }

  /// On the phone the inspector's sheet lies over the bar: Undo and Redo are in the sheet too.
  func testUndoIsInTheSheetOnThePhone() throws {
    try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "the inspector is a column beside the canvas on the iPad")
    edit()
    card("Ad Network").tap()
    XCTAssertTrue(app.navigationBars["Box"].waitForExistence(timeout: Journey.patience))
    app.navigationBars["Box"].swipeUp()
    let undo = app.buttons["Undo in the sheet"]
    XCTAssertTrue(undo.waitForExistence(timeout: Journey.patience))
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
    XCTAssertTrue(app.textFields["Search"].waitForKeys(), "the finder takes the keys")
    app.typeText("Invent")
    app.buttons["found: Inventory"].tap()
    XCTAssertTrue(line("Ad Network → Inventory").waitForExistence(timeout: Journey.patience))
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

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}

extension Journey {
  /// A shape in "+": by the identifier the app sets ("add: Box") and its label, its name alone, as
  /// iOS 26 has them; on iOS 27 a menu's section passes no identifier on to the element tree, and
  /// the label is the name, then its words ("Box, Anything, …").
  @MainActor static func shape(_ name: String, in app: XCUIApplication) -> XCUIElement {
    app.collectionViews.buttons.matching(NSPredicate(format: "identifier == %@ OR label == %@ OR label BEGINSWITH %@", "add: \(name)", name, "\(name), ")).firstMatch
  }

  /// An element of a lazy list brought into sight: the list swiped up, at most so many times, until
  /// it can be pressed (a row out of sight is no element).
  @MainActor static func scrolledTo(_ element: XCUIElement, in list: XCUIElement, swipes: Int = 8) -> Bool {
    for _ in 0..<swipes where !(element.exists && element.isHittable) { list.swipeUp(velocity: .slow) }
    return element.exists && element.isHittable
  }
}
