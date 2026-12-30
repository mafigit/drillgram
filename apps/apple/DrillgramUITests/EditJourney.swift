import XCTest

/// Editing (#105, stage 4.4): a workspace opens for reading, locked as the web's lock (J66) has it,
/// with "Edit" in the bar. While editing, the inspector beside the canvas changes what is selected,
/// every change through a tool of the core's session (J37); Delete says first where a box is used
/// elsewhere (J88); Undo and Redo, and ⌘Z and ⇧⌘Z, go a step of the history at a time and say what
/// they did in the history's words (J4, J125). What the core refuses is said in its words.
@MainActor final class EditJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func line(_ said: String) -> XCUIElement { app.descendants(matching: .any)["line: \(said)"] }
  var nameField: XCUIElement { app.textFields["Name"] }
  var status: XCUIElement { app.staticTexts["change"] }
  /// The bar's Undo, by its identifier: on the phone the sheet's "Undo in the sheet" is labelled "Undo" too.
  var undo: XCUIElement { app.buttons.matching(identifier: "Undo").firstMatch }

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

  /// The inspector of a box: on the phone its sheet swiped away leaves nothing selected, and a
  /// tap on the card brings it back.
  func inspect(_ name: String) {
    if !app.navigationBars["Box"].exists { card(name).tap() }
    XCTAssertTrue(app.navigationBars["Box"].waitForExistence(timeout: Journey.patience))
  }

  func edit() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing: what adds is pressable")
  }

  /// The app ended with the inspector open, as iPadOS ends one in the background, and launched
  /// again: the canvas over the whole width, no column of the inspector beside it (it came back
  /// empty, without a selection, and a tap on a card selected nothing), and a tap selects. Without
  /// the mend (`InspectorColumn`) the column came back in 11 of 20 runs on iOS 26.5.
  func testTheInspectorLeftOpenIsGoneAtTheNextLaunch() {
    edit()
    inspect("Customer")
    keep("inspector open before the end")
    // Home and back in front twice, then ended: each trip to the background lets the system keep
    // the scene.
    for _ in 0..<2 {
      XCUIDevice.shared.press(.home)
      XCTAssertTrue(app.wait(for: .runningBackground, timeout: Journey.patience) || app.wait(for: .runningBackgroundSuspended, timeout: 1))
      app.activate()
      XCTAssertTrue(app.wait(for: .runningForeground, timeout: Journey.patience))
    }
    app.terminate()
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    keep("launched again")
    let window = app.windows.firstMatch.frame
    XCTAssertFalse(app.navigationBars["Box"].exists, "no inspector")
    XCTAssertGreaterThan(app.buttons["More"].frame.maxX, window.maxX - 60, "the bar's end at the window's, no column beside the canvas")
    edit()
    card("Customer").tap()
    XCTAssertTrue(card("Customer").waitForSelected(), "a tap selects")
  }

  /// Types into a field anew: the cursor put at its end, what it held deleted, then the text and
  /// Return. An empty field's value is its placeholder; a long one is said cut short ("…"), so
  /// more is deleted than it says.
  func retype(_ field: XCUIElement, _ text: String, return: Bool = true) {
    // The end of its last line.
    field.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.9)).tap()
    let held = (field.value as? String).flatMap { $0 == field.placeholderValue ? nil : $0 } ?? ""
    let more = held.hasSuffix("...") || held.hasSuffix("…") ? 120 : 0
    if field.elementType == .textField { XCTAssertTrue(field.waitForKeys(), "\(field.identifier) takes the keys") }
    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: held.count + more) + text + (`return` ? "\n" : ""))
  }

  /// A name typed without Return, then another card tapped: what was typed is the first card's,
  /// saved for it as the field is left, and the second keeps its own name.
  func testANameLeftByATapOnAnotherCardIsSavedForItsOwnCard() {
    edit()
    inspect("Ad Network")
    XCTAssertTrue(nameField.waitForValue(["Ad Network"]))
    nameField.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap()
    XCTAssertTrue(nameField.waitForKeys(), "the name takes the keys")
    nameField.typeText(" Hub")
    card("Inventory").tap()
    XCTAssertTrue(nameField.waitForValue(["Inventory"]), "the other card's name: \(String(describing: nameField.value))")
    XCTAssertTrue(card("Ad Network Hub").waitForExistence(timeout: Journey.patience), "saved for the card it was typed for")
    XCTAssertTrue(card("Inventory").exists, "the other keeps its own name")
  }

  /// " Hub" typed into Ad Network's name without Return.
  func typeIntoAdNetworksName() {
    edit()
    inspect("Ad Network")
    XCTAssertTrue(nameField.waitForValue(["Ad Network"]))
    nameField.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap()
    XCTAssertTrue(nameField.waitForKeys(), "the name takes the keys")
    nameField.typeText(" Hub")
  }

  /// Typed, then that very card deleted: nothing is sent for it, no error card; an undo brings back
  /// the card as it was.
  func testANameTypedThenItsCardDeletedSendsNothing() {
    typeIntoAdNetworksName()
    pressDelete()
    XCTAssertTrue(card("Ad Network").waitForNonExistence(timeout: Journey.patience), "deleted")
    XCTAssertFalse(card("Ad Network Hub").exists)
    XCTAssertFalse(app.buttons["Close"].exists, "no error card")
    press("Undo")
    XCTAssertTrue(card("Ad Network").waitForExistence(timeout: Journey.patience), "back as it was")
    XCTAssertFalse(card("Ad Network Hub").exists, "nothing was sent for it")
  }

  /// Typed, then the workspace locked: what was typed is saved.
  func testANameTypedThenLockedIsSaved() {
    typeIntoAdNetworksName()
    app.buttons["Lock"].tap()
    XCTAssertTrue(card("Ad Network Hub").waitForExistence(timeout: Journey.patience), "saved")
  }

  /// Typed, then another view opened: what was typed is saved.
  func testANameTypedThenAnotherViewOpenedIsSaved() {
    typeIntoAdNetworksName()
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: Journey.patience), "inside Web Shop")
    app.buttons["crumb: Overview"].tap()
    XCTAssertTrue(card("Ad Network Hub").waitForExistence(timeout: Journey.patience), "saved")
  }

  /// Typed and taken back, then another card: nothing is sent, nothing to undo.
  func testANameTypedAndTakenBackChangesNothing() {
    typeIntoAdNetworksName()
    nameField.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 4))
    XCTAssertTrue(nameField.waitForValue(["Ad Network"]))
    card("Inventory").tap()
    XCTAssertTrue(nameField.waitForValue(["Inventory"]))
    XCTAssertFalse(undo.isEnabled, "nothing changed, nothing to undo")
  }

  /// Typed, then another workspace asked for: what was typed is sent to its own workspace first, a
  /// change not saved yet, so the question "Save the changes…?" comes; no error card.
  func testANameTypedThenAnotherWorkspaceIsSavedToItsOwnFirst() {
    typeIntoAdNetworksName()
    app.buttons["More"].tap()
    let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", ["New workspace", "More"])).firstMatch
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience))
    if found.label == "More" { found.tap() }
    app.collectionViews.buttons["New workspace"].tap()
    let question = app.alerts.matching(NSPredicate(format: "label BEGINSWITH 'Save the changes'")).firstMatch
    XCTAssertTrue(question.waitForExistence(timeout: Journey.patience), "a change not saved yet")
    question.buttons["Cancel"].tap()
    XCTAssertTrue(card("Ad Network Hub").waitForExistence(timeout: Journey.patience), "sent to its own workspace")
    XCTAssertFalse(app.buttons["Close"].exists, "no error card")
  }

  /// The last letters and Return in one go: saved.
  func testANameTypedWithReturnInOneGoIsSaved() {
    edit()
    inspect("Ad Network")
    XCTAssertTrue(nameField.waitForValue(["Ad Network"]))
    nameField.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap()
    XCTAssertTrue(nameField.waitForKeys(), "the name takes the keys")
    nameField.typeText(" Hub\n")
    XCTAssertTrue(card("Ad Network Hub").waitForExistence(timeout: Journey.patience), "saved")
  }

  func testTheWorkspaceOpensForReadingAndEditUnlocksIt() {
    XCTAssertTrue(app.buttons["Edit"].exists, "the example opens for reading")
    // Disabled while reading, as the web's lock has it; on the phone not in the bar at all.
    XCTAssertFalse(app.buttons["Undo"].exists && app.buttons["Undo"].isEnabled, "nothing to undo while reading")
    XCTAssertFalse(app.buttons["Delete"].isEnabled)
    card("Customer").tap()
    XCTAssertFalse(nameField.exists, "no inspector while reading")
    edit()
    XCTAssertTrue(nameField.waitForExistence(timeout: Journey.patience), "the inspector of the selected box")
    XCTAssertTrue(nameField.waitForValue(["Customer"]), "Customer: \(String(describing: nameField.value))")
    XCTAssertTrue(app.buttons["Delete"].isEnabled)
    keep("editing Customer")
    // "Lock" in the bar; on the phone under "More".
    if !app.buttons["Lock"].exists { press("More") }
    press("Lock")
    XCTAssertTrue(app.buttons["Edit"].waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(nameField.waitForExistence(timeout: 1), "locked again, the inspector goes")
    XCTAssertFalse(app.buttons["Delete"].isEnabled)
  }

  func testARenameIsOneChangeUndoneAndRedone() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: Journey.patience))
    retype(nameField, "Reader")
    XCTAssertTrue(card("Reader").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(card("Customer").exists)
    XCTAssertEqual(app.staticTexts["selection"].label, "Selected: Reader", "what is selected stays selected")
    press("Undo")
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(saidLast(app, #"Undid: Edited "Customer""#), "said in the history's words (J125): \(lastSaid(app))")
    XCTAssertFalse(undo.isEnabled, "the example's first change undone, nothing before it")
    XCTAssertTrue(nameField.waitForValue(["Customer"]), "the inspector follows the history: \(String(describing: nameField.value))")
    press("Redo")
    XCTAssertTrue(card("Reader").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(saidLast(app, #"Redid: Edited "Customer""#), lastSaid(app))
    keep("renamed")
  }

  /// ⌘Z and ⇧⌘Z from a keyboard, as the web takes them (J4). On the simulator ⌘Z reaches the app
  /// only once a field has had the keyboard (⌘K always does; 2026-12-22, 14 tries): a change made
  /// by a button alone, then ⌘Z, is not driven here.
  func testUndoAndRedoFromTheKeyboard() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: Journey.patience))
    retype(nameField, "Reader")
    XCTAssertTrue(card("Reader").waitForExistence(timeout: Journey.patience))
    card("Reader").tap()
    app.typeKey("z", holding: .command)
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.typeKey("z", holding: [.command, .shift])
    XCTAssertTrue(card("Reader").waitForExistence(timeout: Journey.patience))
  }

  func testAnEmptyNameIsRefusedInTheCoresWords() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: Journey.patience))
    retype(nameField, "")
    XCTAssertTrue(app.staticTexts["Input validation error: Invalid arguments for tool edit_box: name: Too small: expected string to have >=1 characters"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(card("Customer").exists, "nothing changed")
    XCTAssertTrue(nameField.waitForValue(["Customer"]), "the field says the box's name again: \(String(describing: nameField.value))")
    XCTAssertFalse(undo.isEnabled, "a refusal is no change")
    keep("refused")
  }

  func testTechnologyAndDescriptionOfABox() {
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: Journey.patience))
    edit()
    card("Shop API").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: Journey.patience))
    // The description is a field of lines, a text view (#122).
    // On the phone the inspector's sheet shows its first rows: the rest are scrolled into sight.
    let technology = shown(app.textFields["Technology"]), about = shown(app.textViews["Description"])
    let had = (technology.value as? String, about.value as? String)
    retype(technology, "Go")
    XCTAssertTrue(waitFor(technology, value: "Go"))
    // Lines of their own: Return is a new line, and leaving the field sends it. Signs no font of
    // the core has (→, ≤, Greek) are measured first and kept, not refused (J7).
    retype(about, "Serves the shop's pages → ≤ 2 s, λ", return: false)
    nameField.tap()
    XCTAssertTrue(waitFor(about, value: "Serves the shop's pages → ≤ 2 s, λ"))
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
    XCTAssertTrue(nameField.waitForExistence(timeout: Journey.patience))
    retype(nameField, "Customer ")
    XCTAssertTrue(saidLast(app, "Nothing changed."), lastSaid(app))
    XCTAssertTrue(waitFor(nameField, value: "Customer"), "the field says the box again")
    XCTAssertFalse(undo.isEnabled)
  }

  /// The inspector shows the details the box's kind takes, as the core says (the web's form): a
  /// person has no technology in C4, a container has.
  func testTheInspectorShowsOnlyTheDetailsItsKindTakes() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(app.textViews["Description"].exists)
    XCTAssertFalse(app.textFields["Technology"].exists, "a person takes no technology")
    shown(app.buttons["Kind"]).tap()
    // Basic's kinds first: C4's found by what they say, as the sheet finds them.
    findKind("Container")
    app.buttons["Container (C4)"].tap()
    XCTAssertTrue(app.textFields["Technology"].waitForExistence(timeout: Journey.patience), "a container takes one")
    keep("a container's details")
    press("Undo")
    inspect("Customer")
    XCTAssertTrue(app.textFields["Technology"].waitForNonExistence(timeout: Journey.patience), "a person again")
  }

  /// "Change kind…" (J122): a kind found by typing what it says in the sheet's search.
  func findKind(_ words: String) {
    let find = app.searchFields["Find a kind"]
    XCTAssertTrue(find.waitForExistence(timeout: Journey.patience), "the core's sheet")
    find.tap()
    find.typeText(words)
    XCTAssertTrue(app.buttons["\(words) (C4)"].waitForExistence(timeout: Journey.patience), words)
  }

  func testTheKindColourAndTagsOfABox() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: Journey.patience))
    shown(app.buttons["Kind"]).tap()
    // Basic's kinds first: C4's found by what they say, as the sheet finds them.
    findKind("Software System")
    app.buttons["Software System (C4)"].tap()
    XCTAssertTrue(app.buttons["Kind"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(waitFor(app.buttons["Kind"], label: "Kind, Software System"))
    shown(app.buttons["Red"]).tap()
    XCTAssertTrue(app.buttons["Red"].waitForSelected())
    XCTAssertFalse(app.buttons["No colour"].isSelected)
    shown(app.textFields["Tag group"]).tap()
    XCTAssertTrue(app.textFields["Tag group"].waitForKeys())
    app.textFields["Tag group"].typeText("Team")
    app.textFields["Tag"].tap()
    XCTAssertTrue(app.textFields["Tag"].waitForKeys())
    app.textFields["Tag"].typeText("Shop\n")
    XCTAssertTrue(app.buttons["Untag Team: Shop"].waitForExistence(timeout: Journey.patience))
    keep("kind, colour, tag")
    app.buttons["Untag Team: Shop"].tap()
    XCTAssertTrue(app.buttons["Untag Team: Shop"].waitForNonExistence(timeout: Journey.patience))
    press("Undo")
    inspect("Customer")
    XCTAssertTrue(shown(app.buttons["Untag Team: Shop"]).waitForExistence(timeout: Journey.patience), "the untag undone")
    press("Undo")
    press("Undo")
    XCTAssertTrue(shown(app.buttons["No colour"]).waitForSelected(), "the colour undone")
    press("Undo")
    // At the top of the inspector, where the phone's sheet had scrolled away from it.
    if !app.buttons["Kind"].exists { app.collectionViews.firstMatch.swipeDown() }
    XCTAssertTrue(waitFor(app.buttons["Kind"], label: "Kind, Person"), "the kind undone")
  }

  /// A box on another view too is not deleted at once: what goes with it is said first, in the
  /// web's words (J88, `impactText`).
  func testDeletingABoxUsedElsewhereSaysSoFirst() {
    edit()
    card("Customer").tap()
    pressDelete()
    let asked = app.alerts[#"Delete "Customer"?"#]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(asked.staticTexts["Deletes 3 connections, and takes it off 1 view. Undo brings it back."].exists, "what goes with it")
    keep("asked first")
    asked.buttons["Cancel"].tap()
    XCTAssertTrue(card("Customer").exists, "cancelled, nothing changed")
    pressDelete()
    app.alerts[#"Delete "Customer"?"#].buttons["Delete"].tap()
    XCTAssertTrue(card("Customer").waitForNonExistence(timeout: Journey.patience))
    XCTAssertTrue(saidLast(app, #"Deleted "Customer""#, prefix: true), lastSaid(app))
    XCTAssertEqual(app.staticTexts["selection"].label, "Nothing selected")
    press("Undo")
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func testDeletingABoxUsedNowhereElseGoesAtOnce() {
    edit()
    card("Ad Network").tap()
    pressDelete()
    XCTAssertTrue(card("Ad Network").waitForNonExistence(timeout: Journey.patience))
    XCTAssertFalse(app.alerts.firstMatch.exists)
    XCTAssertTrue(saidLast(app, #"Deleted "Ad Network""#), "said in the history's words (J151): \(lastSaid(app))")
    press("Undo")
    XCTAssertTrue(card("Ad Network").waitForExistence(timeout: Journey.patience))
  }

  func testTheLabelAndTechnologyOfALine() {
    edit()
    let asks = line("Customer → Support Desk")
    XCTAssertTrue(asks.waitForExistence(timeout: Journey.patience))
    asks.tap()
    let label = app.textFields["Label"]
    XCTAssertTrue(label.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(label.waitForValue(["Asks for help through"]), "Asks for help through: \(String(describing: label.value))")
    XCTAssertTrue(shown(app.staticTexts["From Customer to Support Desk"]).exists, "its direction")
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
    XCTAssertTrue(asks.waitForExistence(timeout: Journey.patience))
    asks.tap()
    pressDelete()
    XCTAssertTrue(asks.waitForNonExistence(timeout: Journey.patience))
    XCTAssertTrue(card("Customer").exists && card("Support Desk").exists, "both cards stay")
    press("Undo")
    XCTAssertTrue(asks.waitForExistence(timeout: Journey.patience))
  }

  /// A press answers at once: two renames typed one after the other keep their order.
  func testTwoChangesKeepTheirOrder() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: Journey.patience))
    retype(nameField, "Reader")
    retype(nameField, "Buyer")
    XCTAssertTrue(card("Buyer").waitForExistence(timeout: Journey.patience))
    press("Undo")
    XCTAssertTrue(card("Reader").waitForExistence(timeout: Journey.patience), "the second undone first")
  }

  func waitFor(_ element: XCUIElement, label: String, timeout: TimeInterval = Journey.patience) -> Bool {
    let done = Expected(predicate: NSPredicate(format: "label == %@", label), object: element)
    return Waiter().wait(for: [done], timeout: timeout) == .completed
  }

  func waitFor(_ element: XCUIElement, value: String, timeout: TimeInterval = Journey.patience) -> Bool {
    let done = Expected(predicate: NSPredicate(format: "value == %@", value), object: element)
    return Waiter().wait(for: [done], timeout: timeout) == .completed
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}

extension XCUIElement {
  func waitForEnabled(timeout: TimeInterval = Journey.patience) -> Bool {
    let done = Expected(predicate: NSPredicate(format: "isEnabled == true"), object: self)
    return Waiter().wait(for: [done], timeout: timeout) == .completed
  }

  func waitForSelected(timeout: TimeInterval = Journey.patience) -> Bool {
    let done = Expected(predicate: NSPredicate(format: "isSelected == true"), object: self)
    return Waiter().wait(for: [done], timeout: timeout) == .completed
  }
}
