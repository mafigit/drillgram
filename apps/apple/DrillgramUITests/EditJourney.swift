import XCTest

/// Editing (#105, stage 4.4): a workspace opens for reading, locked as the web's lock (J66) has it,
/// with "Edit" in the bar. While editing, the inspector beside the canvas changes what is selected,
/// every change through a tool of the core's session (J37); Delete says first where a box is used
/// elsewhere (J88); Undo and Redo, and ⌘Z and ⇧⌘Z, go a step of the history at a time and say what
/// they did in the history's words (J4, J125). What the core refuses is said in its words.
@MainActor final class EditJourney: XCTestCase {
  let app = XCUIApplication()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func line(_ said: String) -> XCUIElement { app.descendants(matching: .any)["line: \(said)"] }
  var nameField: XCUIElement { app.textFields["Name"] }
  var status: XCUIElement { app.staticTexts["change"] }

  /// Delete in the bar, or in the inspector where its sheet lies over the bar (the phone).
  func pressDelete() {
    let bar = app.buttons["Delete"]
    if bar.exists, bar.isHittable { bar.tap() } else { shown(app.buttons["Delete selected"]).tap() }
  }

  /// An element of the inspector brought into sight: on the phone its sheet is pulled up and its
  /// rows scrolled, a few times at most.
  @discardableResult func shown(_ element: XCUIElement) -> XCUIElement {
    for _ in 0..<4 where !(element.exists && element.isHittable) {
      let form = app.collectionViews.firstMatch
      guard form.exists else { break }
      if element.exists, element.frame.midY < form.frame.midY { form.swipeDown() } else { form.swipeUp() }
    }
    return element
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

  /// The inspector of a box: on the phone its sheet swiped away leaves nothing selected, and a
  /// tap on the card brings it back.
  func inspect(_ name: String) {
    if !app.navigationBars["Box"].exists { card(name).tap() }
    XCTAssertTrue(app.navigationBars["Box"].waitForExistence(timeout: 5))
  }

  func edit() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing: what adds is pressable")
  }

  /// Types into a field anew: the cursor put at its end, what it held deleted, then the text and
  /// Return. An empty field's value is its placeholder; a long one is said cut short ("…"), so
  /// more is deleted than it says.
  func retype(_ field: XCUIElement, _ text: String, return: Bool = true) {
    // The end of its last line.
    field.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.9)).tap()
    let held = (field.value as? String).flatMap { $0 == field.placeholderValue ? nil : $0 } ?? ""
    let more = held.hasSuffix("...") || held.hasSuffix("…") ? 120 : 0
    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: held.count + more) + text + (`return` ? "\n" : ""))
  }

  func testTheWorkspaceOpensForReadingAndEditUnlocksIt() {
    XCTAssertTrue(app.buttons["Edit"].exists, "the example opens for reading")
    // Disabled while reading, as the web's lock has it; on the phone not in the bar at all.
    XCTAssertFalse(app.buttons["Undo"].exists && app.buttons["Undo"].isEnabled, "nothing to undo while reading")
    XCTAssertFalse(app.buttons["Delete"].isEnabled)
    card("Customer").tap()
    XCTAssertFalse(nameField.exists, "no inspector while reading")
    edit()
    XCTAssertTrue(nameField.waitForExistence(timeout: 5), "the inspector of the selected box")
    XCTAssertEqual(nameField.value as? String, "Customer")
    XCTAssertTrue(app.buttons["Delete"].isEnabled)
    keep("editing Customer")
    // "Lock" in the bar; on the phone under "More".
    if !app.buttons["Lock"].exists { press("More") }
    press("Lock")
    XCTAssertTrue(app.buttons["Edit"].waitForExistence(timeout: 5))
    XCTAssertFalse(nameField.waitForExistence(timeout: 1), "locked again, the inspector goes")
    XCTAssertFalse(app.buttons["Delete"].isEnabled)
  }

  func testARenameIsOneChangeUndoneAndRedone() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: 5))
    retype(nameField, "Reader")
    XCTAssertTrue(card("Reader").waitForExistence(timeout: 5))
    XCTAssertFalse(card("Customer").exists)
    XCTAssertEqual(app.staticTexts["selection"].label, "Selected: Reader", "what is selected stays selected")
    press("Undo")
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 5))
    XCTAssertEqual(status.label, #"Undid: Edited "Customer""#, "said in the history's words (J125)")
    XCTAssertFalse(app.buttons["Undo"].isEnabled, "the example's first change undone, nothing before it")
    XCTAssertEqual(nameField.value as? String, "Customer", "the inspector follows the history")
    press("Redo")
    XCTAssertTrue(card("Reader").waitForExistence(timeout: 5))
    XCTAssertEqual(status.label, #"Redid: Edited "Customer""#)
    keep("renamed")
  }

  /// ⌘Z and ⇧⌘Z from a keyboard, as the web takes them (J4). On the simulator ⌘Z reaches the app
  /// only once a field has had the keyboard (⌘K always does; 2026-12-22, 14 tries): a change made
  /// by a button alone, then ⌘Z, is not driven here.
  func testUndoAndRedoFromTheKeyboard() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: 5))
    retype(nameField, "Reader")
    XCTAssertTrue(card("Reader").waitForExistence(timeout: 5))
    card("Reader").tap()
    app.typeKey("z", modifierFlags: .command)
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 5))
    app.typeKey("z", modifierFlags: [.command, .shift])
    XCTAssertTrue(card("Reader").waitForExistence(timeout: 5))
  }

  func testAnEmptyNameIsRefusedInTheCoresWords() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: 5))
    retype(nameField, "")
    XCTAssertTrue(app.staticTexts["Input validation error: Invalid arguments for tool edit_box: name: Too small: expected string to have >=1 characters"].waitForExistence(timeout: 5))
    XCTAssertTrue(card("Customer").exists, "nothing changed")
    XCTAssertEqual(nameField.value as? String, "Customer", "the field says the box's name again")
    XCTAssertFalse(app.buttons["Undo"].isEnabled, "a refusal is no change")
    keep("refused")
  }

  func testTechnologyAndDescriptionOfABox() {
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: 5))
    edit()
    card("Shop API").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: 5))
    let technology = app.textFields["Technology"], about = app.textFields["Description"]
    let had = (technology.value as? String, about.value as? String)
    retype(technology, "Go")
    XCTAssertTrue(waitFor(technology, value: "Go"))
    // Lines of their own: Return is a new line, and leaving the field sends it.
    retype(about, "Serves the shop's pages", return: false)
    nameField.tap()
    XCTAssertTrue(waitFor(about, value: "Serves the shop's pages"))
    keep("technology and description")
    press("Undo")
    XCTAssertTrue(waitFor(about, value: had.1 ?? ""), "the description undone")
    press("Undo")
    XCTAssertTrue(waitFor(technology, value: had.0 ?? ""), "then the technology")
  }

  /// A change the core makes nothing of is said: a name the core trims to what it was.
  func testAChangeThatChangesNothingSaysSo() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: 5))
    retype(nameField, "Customer ")
    XCTAssertTrue(status.waitForExistence(timeout: 5))
    XCTAssertEqual(status.label, "Nothing changed.")
    XCTAssertTrue(waitFor(nameField, value: "Customer"), "the field says the box again")
    XCTAssertFalse(app.buttons["Undo"].isEnabled)
  }

  /// The inspector shows the details the box's kind takes, as the core says (the web's form): a
  /// person has no technology in C4, a container has.
  func testTheInspectorShowsOnlyTheDetailsItsKindTakes() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: 5))
    XCTAssertTrue(app.textFields["Description"].exists)
    XCTAssertFalse(app.textFields["Technology"].exists, "a person takes no technology")
    app.buttons["Kind"].tap()
    app.buttons["Container"].tap()
    XCTAssertTrue(app.textFields["Technology"].waitForExistence(timeout: 5), "a container takes one")
    keep("a container's details")
    press("Undo")
    inspect("Customer")
    XCTAssertTrue(app.textFields["Technology"].waitForNonExistence(timeout: 5), "a person again")
  }

  func testTheKindColourAndTagsOfABox() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: 5))
    app.buttons["Kind"].tap()
    app.buttons["Software System"].tap()
    XCTAssertTrue(app.buttons["Kind"].waitForExistence(timeout: 5))
    XCTAssertTrue(waitFor(app.buttons["Kind"], label: "Kind, Software System"))
    shown(app.buttons["Red"]).tap()
    XCTAssertTrue(app.buttons["Red"].waitForSelected())
    XCTAssertFalse(app.buttons["No colour"].isSelected)
    shown(app.textFields["Tag group"]).tap()
    app.textFields["Tag group"].typeText("Team")
    app.textFields["Tag"].tap()
    app.textFields["Tag"].typeText("Shop\n")
    XCTAssertTrue(app.buttons["Untag Team: Shop"].waitForExistence(timeout: 5))
    keep("kind, colour, tag")
    app.buttons["Untag Team: Shop"].tap()
    XCTAssertTrue(app.buttons["Untag Team: Shop"].waitForNonExistence(timeout: 5))
    press("Undo")
    inspect("Customer")
    XCTAssertTrue(shown(app.buttons["Untag Team: Shop"]).waitForExistence(timeout: 5), "the untag undone")
    press("Undo")
    press("Undo")
    XCTAssertTrue(shown(app.buttons["No colour"]).waitForSelected(), "the colour undone")
    press("Undo")
    // At the top of the inspector, where the phone's sheet had scrolled away from it.
    if !app.buttons["Kind"].exists { app.collectionViews.firstMatch.swipeDown() }
    XCTAssertTrue(waitFor(app.buttons["Kind"], label: "Kind, Person"), "the kind undone")
  }

  func testATagWithoutAGroupIsRefusedInTheCoresWords() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: 5))
    shown(app.textFields["Tag"]).tap()
    app.textFields["Tag"].typeText("Shop\n")
    XCTAssertTrue(app.staticTexts["Input validation error: Invalid arguments for tool tag_box: group: Too small: expected string to have >=1 characters"].waitForExistence(timeout: 5))
  }

  /// A box on another view too is not deleted at once: what goes with it is said first, in the
  /// web's words (J88, `impactText`).
  func testDeletingABoxUsedElsewhereSaysSoFirst() {
    edit()
    card("Customer").tap()
    pressDelete()
    let asked = app.alerts[#"Delete "Customer"?"#]
    XCTAssertTrue(asked.waitForExistence(timeout: 5))
    XCTAssertTrue(asked.staticTexts["Deletes 3 connections, and takes it off 1 view. Undo brings it back."].exists, "what goes with it")
    keep("asked first")
    asked.buttons["Cancel"].tap()
    XCTAssertTrue(card("Customer").exists, "cancelled, nothing changed")
    pressDelete()
    app.alerts[#"Delete "Customer"?"#].buttons["Delete"].tap()
    XCTAssertTrue(card("Customer").waitForNonExistence(timeout: 5))
    XCTAssertTrue(status.label.hasPrefix(#"Deleted "Customer""#), status.label)
    XCTAssertEqual(app.staticTexts["selection"].label, "Nothing selected")
    press("Undo")
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 5))
  }

  /// A box with parts, diagrams and a flow names all that goes with it (J88).
  func testDeletingABoxWithPartsNamesAllThatGoes() {
    edit()
    card("Web Shop").tap()
    pressDelete()
    let asked = app.alerts[#"Delete "Web Shop"?"#]
    XCTAssertTrue(asked.waitForExistence(timeout: 5))
    // Over the 128 characters an identifier may have in a query: matched by its label.
    let said = #"Deletes Web Shop, its 6 containers and 4 components, 2 diagrams, the flow "Checkout" (5 steps) and 14 connections, and takes them off 1 view. Undo brings it back."#
    XCTAssertTrue(asked.staticTexts.matching(NSPredicate(format: "label == %@", said)).firstMatch.exists)
    asked.buttons["Cancel"].tap()
  }

  /// One whose lines alone go with it goes at once, as on the web: the history says what went.
  func testDeletingABoxWhoseLinesAloneGoGoesAtOnce() {
    edit()
    card("Support Desk").tap()
    pressDelete()
    XCTAssertTrue(card("Support Desk").waitForNonExistence(timeout: 5))
    XCTAssertFalse(app.alerts.firstMatch.exists)
  }

  func testDeletingABoxUsedNowhereElseGoesAtOnce() {
    edit()
    card("Ad Network").tap()
    pressDelete()
    XCTAssertTrue(card("Ad Network").waitForNonExistence(timeout: 5))
    XCTAssertFalse(app.alerts.firstMatch.exists)
    XCTAssertEqual(status.label, #"Deleted "Ad Network""#, "said in the history's words (J151)")
    press("Undo")
    XCTAssertTrue(card("Ad Network").waitForExistence(timeout: 5))
  }

  func testTheLabelAndTechnologyOfALine() {
    edit()
    let asks = line("Customer → Support Desk")
    XCTAssertTrue(asks.waitForExistence(timeout: 5))
    asks.tap()
    let label = app.textFields["Label"]
    XCTAssertTrue(label.waitForExistence(timeout: 5))
    XCTAssertEqual(label.value as? String, "Asks for help through")
    XCTAssertTrue(app.staticTexts["From Customer to Support Desk"].exists, "its direction")
    retype(label, "Calls")
    XCTAssertTrue(waitFor(label, value: "Calls"))
    retype(app.textFields["Technology"], "HTTPS")
    XCTAssertTrue(app.staticTexts["selection"].label.contains("Calls"), "the line is said with its new label")
    keep("line")
    press("Undo")
    press("Undo")
    XCTAssertTrue(waitFor(label, value: "Asks for help through"))
  }

  func testDeletingALine() {
    edit()
    let asks = line("Customer → Support Desk")
    XCTAssertTrue(asks.waitForExistence(timeout: 5))
    asks.tap()
    pressDelete()
    XCTAssertTrue(asks.waitForNonExistence(timeout: 5))
    XCTAssertTrue(card("Customer").exists && card("Support Desk").exists, "both cards stay")
    press("Undo")
    XCTAssertTrue(asks.waitForExistence(timeout: 5))
  }

  /// A press answers at once: two renames typed one after the other keep their order.
  func testTwoChangesKeepTheirOrder() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: 5))
    retype(nameField, "Reader")
    retype(nameField, "Buyer")
    XCTAssertTrue(card("Buyer").waitForExistence(timeout: 5))
    press("Undo")
    XCTAssertTrue(card("Reader").waitForExistence(timeout: 5), "the second undone first")
  }

  func waitFor(_ element: XCUIElement, label: String, timeout: TimeInterval = 5) -> Bool {
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label == %@", label), object: element)
    return XCTWaiter().wait(for: [done], timeout: timeout) == .completed
  }

  func waitFor(_ element: XCUIElement, value: String, timeout: TimeInterval = 5) -> Bool {
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", value), object: element)
    return XCTWaiter().wait(for: [done], timeout: timeout) == .completed
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}

extension XCUIElement {
  func waitForEnabled(timeout: TimeInterval = 5) -> Bool {
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isEnabled == true"), object: self)
    return XCTWaiter().wait(for: [done], timeout: timeout) == .completed
  }

  func waitForSelected(timeout: TimeInterval = 5) -> Bool {
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isSelected == true"), object: self)
    return XCTWaiter().wait(for: [done], timeout: timeout) == .completed
  }
}
