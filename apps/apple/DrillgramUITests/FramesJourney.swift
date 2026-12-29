import XCTest

/// Frames, groups and sticky notes (#105, slice E3), as the web's J52 and J69: the cards selected
/// put in a frame with a name through the web's form, and taken out of it again; a sticky note
/// added from "+", its text written at once, stuck on a card by letting it go there, going along
/// with the card, and taken off. Each one step of the history, said in its words.
@MainActor final class FramesJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func frame(_ name: String) -> XCUIElement { app.descendants(matching: .any)["frame: \(name)"] }
  var status: XCUIElement { app.staticTexts["change"] }

  func edit() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing: what adds is pressable")
  }

  /// A button by its identifier, else its name; on the phone the sheet is pulled down first where
  /// it lies over it.
  func press(_ id: String) {
    let byId = app.buttons.matching(identifier: id)
    uncover(byId.count > 0 ? byId.firstMatch : app.buttons[id]).tap()
  }

  /// The sheet pulled down by a finger held on its bar, once it stands still, until it lies below
  /// the element (DragJourney's).
  @discardableResult func uncover(_ element: XCUIElement) -> XCUIElement {
    let sheets = [app.navigationBars["Box"], app.navigationBars["Line"]]
    if !element.isHittable, let sheet = sheets.first(where: \.exists) {
      var was = sheet.frame
      let still = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
        MainActor.assumeIsolated { let now = sheet.frame; defer { was = now }; return now == was }
      }, object: nil)
      XCTAssertEqual(XCTWaiter().wait(for: [still], timeout: Journey.patience), .completed, "the sheet stands still")
      let bar = sheet.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      bar.press(forDuration: 0.1, thenDragTo: bar.withOffset(CGVector(dx: 0, dy: app.windows.firstMatch.frame.maxY - sheet.frame.midY)))
      let clear = Expected(predicate: NSPredicate { _, _ in
        MainActor.assumeIsolated { element.isHittable && (!sheet.exists || sheet.frame.minY > element.frame.maxY) }
      }, object: nil)
      XCTAssertEqual(Waiter().wait(for: [clear], timeout: Journey.patience), .completed, "the sheet pulled down below \(element.identifier)")
    }
    return element
  }

  /// On the phone, the sheet put away right after typing in it: its form scrolled to the field, the
  /// first pull takes the form back to its top, the second the sheet away.
  func putSheetAwayAfterTyping() {
    let sheet = app.navigationBars["Box"]
    for _ in 0..<2 where sheet.exists {
      let bar = sheet.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      bar.press(forDuration: 0.1, thenDragTo: bar.withOffset(CGVector(dx: 0, dy: app.windows.firstMatch.frame.maxY - sheet.frame.midY)))
      _ = Waiter().wait(for: [Expected(predicate: NSPredicate(format: "exists == false"), object: sheet)], timeout: 3)
    }
    XCTAssertFalse(sheet.exists, "the sheet put away")
  }

  /// A button in sight, else the item of that name under "More" (the system's own "More" too).
  func pressOrMore(_ id: String) {
    let inBar = app.buttons[id]
    if inBar.exists, inBar.isHittable {
      inBar.tap()
      return
    }
    press("More")
    let item = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", [id, "More"])).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "\(id) or More in the menu")
    if item.label == "More" {
      item.tap()
      XCTAssertTrue(app.collectionViews.buttons[id].waitForExistence(timeout: Journey.patience), "\(id) under More")
    }
    app.collectionViews.buttons[id].tap()
    let gone = Expected(predicate: NSPredicate(format: "exists == false"), object: app.collectionViews.buttons[id])
    XCTAssertEqual(Waiter().wait(for: [gone], timeout: Journey.patience), .completed, "the menu closed")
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

  /// A finger held on a card a moment, then moved by `by` points and let go.
  func drag(_ element: XCUIElement, by: CGVector, at: CGVector = CGVector(dx: 0.5, dy: 0.5)) {
    let start = uncover(element).coordinate(withNormalizedOffset: at)
    start.press(forDuration: 0.3, thenDragTo: start.withOffset(by), withVelocity: .slow, thenHoldForDuration: 0.3)
  }

  func waitUntil(_ condition: @escaping @MainActor () -> Bool) -> Bool {
    let met = Expected(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { condition() } }, object: nil)
    return Waiter().wait(for: [met], timeout: Journey.patience) == .completed
  }

  /// A point at a card's left edge, half way down: clear of a note stuck over its middle and of the
  /// handles at its corners.
  func corner(_ element: XCUIElement) -> XCUICoordinate {
    uncover(element).coordinate(withNormalizedOffset: CGVector(dx: 0.06, dy: 0.5))
  }

  /// Where one card's top left is from another's, in units of the other's size: a view fitted and
  /// untouched is fitted again after a change, so points of the screen are not compared.
  func offset(of a: XCUIElement, from b: XCUIElement) -> CGVector {
    let (one, other) = (a.frame, b.frame)
    return CGVector(dx: (one.minX - other.minX) / other.width, dy: (one.minY - other.minY) / other.height)
  }

  /// Until the app has said these words last: the said report, which stays where the note over the
  /// canvas goes after five seconds (on GitHub's slow Mac the first look came after them).
  func said(_ words: String) {
    XCTAssertTrue(saidLast(app, words), "said \(words), not \(lastSaid(app)); on the screen: \(app.staticTexts.allElementsBoundByIndex.prefix(40).map(\.label))")
  }

  /// J52: the cards selected go into a frame with the name given in the web's form ("Group the
  /// selection": Title), drawn around them; "Ungroup" in the same form takes a card of it out again,
  /// the frame staying around the other; each one step.
  func testTheCardsSelectedGoIntoAFrameAndOutAgain() {
    edit()
    uncover(card("Customer")).tap()
    XCTAssertTrue(card("Customer").waitForSelected())
    pressOrMore("Select several")
    uncover(card("Support Agent")).tap()
    XCTAssertTrue(card("Support Agent").waitForSelected(), "Support Agent added")
    shown(app.buttons["Group"]).tap()
    let title = app.textFields["Title"]
    XCTAssertTrue(title.waitForExistence(timeout: Journey.patience), "the form asks the frame's title")
    // The form gives it the keys by itself: no tap.
    XCTAssertTrue(title.waitForKeys(), "the title takes the keys")
    title.typeText("Front")
    app.buttons["Group these"].tap()
    said(#"Grouped 2 objects as "Front""#)
    XCTAssertTrue(frame("Front").waitForExistence(timeout: Journey.patience), "the frame is on the canvas")
    let around = frame("Front").frame
    XCTAssertTrue(around.contains(card("Customer").frame) && around.contains(card("Support Agent").frame), "around both cards")
    // A card of it selected, the same form takes it out again: the frame stays around the other.
    pressOrMore("Select several")
    uncover(card("Customer")).tap()
    XCTAssertTrue(card("Customer").waitForSelected())
    shown(app.buttons["Group"]).tap()
    XCTAssertTrue(app.navigationBars["Group the selection"].waitForExistence(timeout: Journey.patience))
    // Below the frame's style, colour and opacity: the form scrolled to it, the keyboard put away.
    if app.keyboards.firstMatch.exists { app.navigationBars["Group the selection"].swipeUp() }
    for _ in 0..<3 where !app.buttons["Ungroup"].exists { app.collectionViews.firstMatch.swipeUp() }
    XCTAssertTrue(app.buttons["Ungroup"].waitForExistence(timeout: Journey.patience), "the form offers Ungroup")
    app.buttons["Ungroup"].tap()
    said(#"Took "Customer" out of its group"#)
    XCTAssertTrue(waitUntil { !self.frame("Front").frame.contains(self.card("Customer").frame) }, "Customer out of the frame")
    XCTAssertTrue(frame("Front").frame.contains(card("Support Agent").frame), "the frame around Support Agent still")
    press("Undo")
    XCTAssertTrue(waitUntil { self.frame("Front").frame.contains(self.card("Customer").frame) }, "one step back, Customer in it again")
  }

  /// J124: a new card lands in sight, beside the card selected, as the core places it: the view
  /// stays where it is.
  func testANewStickyNoteLandsBesideTheCardSelectedTheViewStill() {
    edit()
    card("Customer").tap()
    XCTAssertTrue(card("Customer").waitForSelected())
    let before = card("Customer").frame
    press("Add")
    app.buttons["Sticky note"].tap()
    let note = card("Sticky note")
    XCTAssertTrue(note.waitForExistence(timeout: Journey.patience), "a note")
    XCTAssertTrue(app.descendants(matching: .any)["pad: Text styles"].waitForExistence(timeout: Journey.patience), "its text takes the keys")
    app.buttons["Done typing"].tap()
    XCTAssertEqual(card("Customer").frame.minX, before.minX, accuracy: 1, "the view did not move")
    XCTAssertEqual(card("Customer").frame.minY, before.minY, accuracy: 1, "the view did not move")
    XCTAssertGreaterThan(note.frame.minX, before.maxX, "to the right of Customer: \(note.frame), \(before)")
    XCTAssertTrue(app.windows.firstMatch.frame.contains(note.frame), "in sight: \(note.frame)")
  }

  /// J69: a sticky note from "+", its text typed at once; let go over a card it sticks on it and goes
  /// along with it; "Take off" in its inspector takes it off, and the card then goes alone.
  func testAStickyNoteIsStuckOnACardGoesAlongAndComesOff() {
    edit()
    press("Add")
    app.buttons["Sticky note"].tap()
    // A note is its text alone: one field, "Text", taking the keys with its words to type over.
    let text = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == 'Text' AND elementType IN %@", [XCUIElement.ElementType.textView.rawValue, XCUIElement.ElementType.textField.rawValue])).firstMatch
    XCTAssertTrue(waitUntil { text.exists && (text.value as? String) == "Sticky note" }, "a note, its text ready to type over")
    // A field of lines of its own does not say `hasFocus`: its bar over the keyboard says it takes the keys.
    XCTAssertTrue(app.descendants(matching: .any)["pad: Text styles"].waitForExistence(timeout: Journey.patience), "the field takes the keys")
    text.typeText("Ask legal")
    app.buttons["Done typing"].tap()
    XCTAssertTrue(card("Ask legal").waitForExistence(timeout: Journey.patience), "the note says its text")
    // Added, the note is brought into sight, near: fitted, Customer is in sight too.
    if UIDevice.current.userInterfaceIdiom == .phone { putSheetAwayAfterTyping() }
    // The note alone selected, "Group" says why it takes none, in the core's words (the web's title).
    shown(app.buttons["Group"]).tap()
    XCTAssertTrue(app.staticTexts["A sticky note stands in no frame."].waitForExistence(timeout: Journey.patience), "why there is nothing to group")
    XCTAssertFalse(app.textFields["Title"].exists, "no title to give")
    app.buttons["Cancel"].tap()
    press("Fit")
    // Let go over Customer: stuck on it, right there.
    let note = card("Ask legal"), customer = card("Customer")
    let to = customer.frame
    drag(note, by: CGVector(dx: to.midX - note.frame.midX, dy: to.midY - note.frame.midY))
    said(#"Stuck "Ask legal" on "Customer""#)
    // Customer moved: the note goes along, the same way. The note lies over its middle: a finger
    // at its left edge is Customer's.
    corner(customer).tap()
    XCTAssertTrue(customer.waitForSelected())
    let gap = offset(of: note, from: customer)
    drag(customer, by: CGVector(dx: 0, dy: customer.frame.height * 3), at: CGVector(dx: 0.06, dy: 0.5))
    said(#"Moved "Customer""#)
    let along = offset(of: note, from: customer)
    XCTAssertEqual(along.dx, gap.dx, accuracy: 0.01, "the note went along")
    XCTAssertEqual(along.dy, gap.dy, accuracy: 0.01, "the note went along")
    // Taken off in its inspector: the card then goes alone.
    uncover(note).tap()
    XCTAssertTrue(note.waitForSelected())
    shown(app.buttons["Take off"]).tap()
    said(#"Took "Ask legal" off "Customer""#)
    let off = offset(of: note, from: customer)
    corner(customer).tap()
    XCTAssertTrue(customer.waitForSelected())
    drag(customer, by: CGVector(dx: 0, dy: -customer.frame.height * 3), at: CGVector(dx: 0.06, dy: 0.5))
    said(#"Moved "Customer""#)
    XCTAssertGreaterThan(abs(offset(of: note, from: customer).dy - off.dy), 1, "Customer went without the note")
    // Without a drag, as VoiceOver reaches it: "Stick on…" in the note's inspector.
    uncover(note).tap()
    XCTAssertTrue(note.waitForSelected())
    shown(app.buttons["Stick on"]).tap()
    let onCustomer = app.buttons.matching(NSPredicate(format: "label == 'Customer' AND NOT (identifier BEGINSWITH 'card: ')")).firstMatch
    XCTAssertTrue(onCustomer.waitForExistence(timeout: Journey.patience), "the cards to stick it on")
    onCustomer.tap()
    said(#"Stuck "Ask legal" on "Customer""#)
    // The pin at the note's top, pressed: the note comes off, as the web's pin (the core's `hit`).
    uncover(note).coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).withOffset(CGVector(dx: 0, dy: 0.5)).tap()
    said(#"Took "Ask legal" off "Customer""#)
  }

  /// J77, J86, J79: a frame drawn in a cloud's style, a colour and how strongly that fills it,
  /// chosen in the web's form; a press on its name selects the cards in it, a second opens its form
  /// with what was chosen, and "Delete" there takes the frame away, its cards staying.
  func testAFramesStyleColourAndOpacityAndItsName() throws {
    edit()
    uncover(card("Customer")).tap()
    XCTAssertTrue(card("Customer").waitForSelected())
    pressOrMore("Select several")
    uncover(card("Support Agent")).tap()
    XCTAssertTrue(card("Support Agent").waitForSelected(), "Support Agent added")
    pressOrMore("Select several")
    shown(app.buttons["Group"]).tap()
    let title = app.textFields["Title"]
    XCTAssertTrue(title.waitForExistence(timeout: Journey.patience), "the form asks the frame's title")
    // The form gives it the keys by itself: no tap.
    XCTAssertTrue(title.waitForKeys(), "the title takes the keys")
    title.typeText("Front")
    app.buttons["Style"].tap()
    app.buttons["VPC"].tap()
    XCTAssertTrue(app.buttons["Style"].label.contains("VPC"), "the style chosen: \(app.buttons["Style"].label)")
    app.buttons["Frame colour: blue"].tap()
    XCTAssertTrue(app.buttons["Frame colour: blue"].isSelected)
    // A sheet of half height (iPadOS 26) has the row below its fold, not made yet: scrolled to it.
    XCTAssertEqual(shown(app.staticTexts["Opacity value"]).label, "Usual", "no opacity of its own until the slider is moved")
    // Dragged about a third of the way: where XCUITest lets go varies by a step, so the frame is
    // held to what the slider then says, in its form, its store and its paint.
    shown(app.sliders["Opacity"]).adjust(toNormalizedSliderPosition: 0.3)
    // The value follows the slider a moment later: read on a slow Mac at once, it still said "Usual".
    let value = app.staticTexts["Opacity value"]
    let moved = Expected(predicate: NSPredicate(format: "label ENDSWITH %@", "%"), object: value)
    XCTAssertEqual(Waiter().wait(for: [moved], timeout: Journey.patience), .completed, "a percentage once the slider moved: \(value.label)")
    let opacity = value.label
    let percent = try XCTUnwrap(Int(opacity.dropLast()), "a percentage: \(opacity)")
    XCTAssertTrue(opacity.hasSuffix("%") && (5...95).contains(percent), opacity)
    app.buttons["Group these"].tap()
    said(#"Grouped 2 objects as "Front""#)
    let front = frame("Front")
    XCTAssertTrue(front.waitForExistence(timeout: Journey.patience))
    // Painted: its blue (#2563eb) over the canvas at that opacity, between its two cards above their
    // line, against the canvas just above the frame.
    let shot = Pixels(app.screenshot().image), box = front.frame
    let ground = try XCTUnwrap(shot[CGPoint(x: box.midX, y: box.minY - 6)])
    let fill = try XCTUnwrap(shot[CGPoint(x: box.midX, y: box.minY + box.height * 0.35)])
    let a = Double(percent) / 100
    func mixed(_ paper: Int, _ ink: Int) -> Int { Int((Double(paper) * (1 - a) + Double(ink) * a).rounded()) }
    XCTAssertTrue(fill.near(mixed(ground.r, 0x25), mixed(ground.g, 0x63), mixed(ground.b, 0xeb), by: 3), "painted at \(opacity): \(fill) over \(ground)")
    XCTAssertTrue(front.waitForExistence(timeout: Journey.patience), "the frame is on the canvas")
    // Its name, at its top left, pressed: the cards in it selected.
    uncover(card("Ad Network")).tap()
    XCTAssertTrue(card("Ad Network").waitForSelected())
    // Far out, as the view is fitted, the name stands on the frame's top edge, just above its box.
    let name = front.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 12, dy: -2))
    name.tap()
    XCTAssertTrue(card("Customer").waitForSelected() && card("Support Agent").waitForSelected(), "the cards in the frame selected")
    XCTAssertFalse(card("Ad Network").isSelected)
    // A second press there: its form, with what was chosen.
    name.doubleTap()
    XCTAssertTrue(app.navigationBars["Edit the group"].waitForExistence(timeout: Journey.patience), "the frame's own form")
    XCTAssertTrue(app.textFields["Title"].waitForValue(["Front"]), "Front: \(String(describing: app.textFields["Title"].value))")
    XCTAssertTrue(app.buttons["Style"].label.contains("VPC"))
    XCTAssertTrue(app.buttons["Frame colour: blue"].isSelected)
    XCTAssertEqual(shown(app.staticTexts["Opacity value"]).label, opacity, "kept as the slider said it")
    let delete = app.buttons["Delete the group"]
    if !delete.isHittable { app.navigationBars["Edit the group"].swipeUp() }
    for _ in 0..<3 where !delete.isHittable { app.collectionViews.firstMatch.swipeUp() }
    delete.tap()
    said(#"Deleted the group "Front""#)
    XCTAssertTrue(waitUntil { !front.exists }, "the frame is gone")
    XCTAssertTrue(card("Customer").exists && card("Support Agent").exists, "its cards stay")
  }
}
