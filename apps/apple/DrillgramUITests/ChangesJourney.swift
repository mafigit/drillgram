import XCTest

/// The everyday changes of the web's editor (#105, slice E1): Arrange the view or the cards
/// selected (J32, J33), with "Select several" for a finger (J47), Duplicate (J47), "Add existing
/// object" (J48), a line's colour and style (J55, J85). Each a change of the history, undone in
/// one step, said in its words. Arrange is under "More".
@MainActor final class ChangesJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func line(_ said: String) -> XCUIElement { app.descendants(matching: .any)["line: \(said)"] }
  var status: XCUIElement { app.staticTexts["change"] }
  var compact: Bool { !app.buttons["Search"].exists }

  func edit() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing: what adds is pressable")
  }

  /// A button of the bar: on the phone a sheet pulled up lies over it, and is pulled down first.
  /// By its identifier, as the sheet's "Undo" is called Undo too; by its name where none has it
  /// (the system's own "More" of a bar too narrow).
  func press(_ id: String) {
    let byId = app.buttons.matching(identifier: id)
    uncover(byId.count > 0 ? byId.firstMatch : app.buttons[id]).tap()
  }

  /// A card tapped: on the phone the inspector's sheet may lie over it, and is pulled down first.
  func tap(card name: String) { uncover(card(name)).tap() }

  /// The sheet pulled down until it lies below the element: while it moves, `isHittable` can
  /// already say yes where a tap still lands on the sheet.
  @discardableResult func uncover(_ element: XCUIElement) -> XCUIElement {
    let sheets = [app.navigationBars["Box"], app.navigationBars["Line"]]
    if !element.isHittable, let sheet = sheets.first(where: \.exists) {
      // A sheet still moving takes no swipe: it is swiped once it stands still.
      var was = sheet.frame
      let still = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
        MainActor.assumeIsolated { let now = sheet.frame; defer { was = now }; return now == was }
      }, object: nil)
      XCTAssertEqual(XCTWaiter().wait(for: [still], timeout: Journey.patience), .completed, "the sheet stands still")
      // Pulled down by a finger held on its bar to the window's foot: a flick (`swipeDown`) was
      // now and then not taken, the sheet staying where it stood (1 of 4, 2026-12-23).
      let bar = sheet.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      bar.press(forDuration: 0.1, thenDragTo: bar.withOffset(CGVector(dx: 0, dy: app.windows.firstMatch.frame.maxY - sheet.frame.midY)))
      let clear = Expected(predicate: NSPredicate { _, _ in
        MainActor.assumeIsolated { element.isHittable && (!sheet.exists || sheet.frame.minY > element.frame.maxY) }
      }, object: nil)
      XCTAssertEqual(Waiter().wait(for: [clear], timeout: Journey.patience), .completed, "the sheet pulled down below \(element.identifier)")
    }
    return element
  }

  /// A button of the bars where it is in sight, else the item of that name under "More". Where
  /// the bar has too little room (the inspector beside the canvas of a small iPad) the system
  /// folds "More" into its own overflow menu, also called "More": then ours is opened from there.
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
    // A swipe while the menu still closes is lost: the next step waits for it to be gone.
    let gone = Expected(predicate: NSPredicate(format: "exists == false"), object: app.collectionViews.buttons[id])
    XCTAssertEqual(Waiter().wait(for: [gone], timeout: Journey.patience), .completed, "the menu closed")
  }

  /// Arrange: under "More".
  func arrange() { pressOrMore("Arrange") }

  /// An element of the inspector brought into sight: on the phone its sheet's rows scrolled.
  @discardableResult func shown(_ element: XCUIElement) -> XCUIElement {
    for _ in 0..<4 where !(element.exists && element.isHittable) {
      let form = app.collectionViews.firstMatch
      guard form.exists else { break }
      if element.exists, element.frame.midY < form.frame.midY { form.swipeDown() } else { form.swipeUp() }
    }
    return element
  }

  /// Every card's frame in units of Customer's card, from its top left, by name: a view fitted and
  /// untouched is fitted again after a change, so places on the screen are not compared.
  func places() -> [String: CGRect] {
    // One snapshot: elements bound by index are each asked again, so a frame and a name could
    // come from two moments of a canvas that rebuilds them.
    var found: [(String, CGRect)] = []
    func walk(_ node: XCUIElementSnapshot) {
      if node.identifier.hasPrefix("card: ") { found.append((String(node.identifier.dropFirst(6)), node.frame)) }
      node.children.forEach(walk)
    }
    walk(try! app.snapshot())
    let unit = found.first { $0.0 == "Customer" }!.1
    var out: [String: CGRect] = [:]
    for (name, at) in found {
      out[out[name] == nil ? name : "\(name) \(out.count)"] = CGRect(x: (at.minX - unit.minX) / unit.width, y: (at.minY - unit.minY) / unit.height,
                                                                     width: at.width / unit.width, height: at.height / unit.height)
    }
    return out
  }

  /// Until the places are not `was` any more.
  func changed(from was: [String: CGRect]) -> Bool {
    let moved = Expected(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { !self.same(self.places(), was) } }, object: nil)
    return Waiter().wait(for: [moved], timeout: Journey.patience) == .completed
  }

  func same(_ a: [String: CGRect], _ b: [String: CGRect]) -> Bool {
    a.keys.sorted() == b.keys.sorted() && a.allSatisfy { name, at in
      let other = b[name]!
      return abs(at.minX - other.minX) < 0.01 && abs(at.minY - other.minY) < 0.01 && abs(at.width - other.width) < 0.01 && abs(at.height - other.height) < 0.01
    }
  }

  /// The places once two reads in a row agree: one read asks each card on its own, so a canvas
  /// still moving gives a mix of two moments.
  func settled() -> [String: CGRect] {
    var last = places()
    let still = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      MainActor.assumeIsolated {
        let now = self.places()
        defer { last = now }
        return self.same(now, last)
      }
    }, object: nil)
    XCTAssertEqual(XCTWaiter().wait(for: [still], timeout: Journey.patience), .completed, "the cards stand still")
    return last
  }

  /// No two cards lie over each other.
  func apart(_ places: [String: CGRect]) -> [String] {
    let all = places.sorted { $0.key < $1.key }
    var over: [String] = []
    for (i, a) in all.enumerated() {
      for b in all.dropFirst(i + 1) where a.value.insetBy(dx: 0.001, dy: 0.001).intersects(b.value) { over.append("\(a.key) and \(b.key)") }
    }
    return over
  }

  func testArrangeLaysTheViewOutInOneStepUndoneExactly() {
    edit()
    let was = settled()
    arrange()
    XCTAssertTrue(saidLast(app, "Arranged ", prefix: true), lastSaid(app))
    XCTAssertTrue(changed(from: was), "the cards moved")
    XCTAssertEqual(apart(settled()), [], "no two cards lie over each other")
    press("Undo")
    XCTAssertTrue(waitUntil { self.same(self.places(), was) }, "one step back, every card where it stood")
  }

  /// J131: "Arrange for short lines" under More: ticked, Arrange keeps the drawing with the shortest
  /// lines instead of levels and rows, so a diagram arranged a moment before is drawn anew; the tick
  /// is kept for the next launch.
  func testArrangeForShortLinesIsAnotherDrawingAndIsKept() {
    edit()
    arrange()
    XCTAssertTrue(saidLast(app, "Arranged ", prefix: true), lastSaid(app))
    let levels = settled()
    pressOrMore("Arrange for short lines")
    arrange()
    XCTAssertTrue(changed(from: levels), "another drawing: shorter lines, not levels and rows")
    app.terminate()
    // What was kept is not forgotten this time (`-DrillgramForgetKept`).
    app.launchArguments.removeAll { $0 == "-DrillgramForgetKept" }
    app.launch()
    // The example changed opens as it was left: for editing.
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "open for editing as it was left")
    app.buttons["More"].tap()
    let tick = app.collectionViews.buttons["Arrange for short lines"]
    XCTAssertTrue(tick.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(tick.isSelected, "still ticked: kept on this device")
  }

  func testArrangeTheSelectedCardsOnly() {
    edit()
    tap(card: "Ad Network")
    XCTAssertTrue(card("Ad Network").waitForSelected())
    // "Select several" (J47): a finger has no Shift; each tap adds a card or takes it out.
    pressOrMore("Select several")
    tap(card: "Tax Service")
    XCTAssertTrue(card("Tax Service").waitForSelected(), "Tax Service added")
    XCTAssertTrue(card("Ad Network").isSelected, "Ad Network still selected")
    tap(card: "Tax Service")
    XCTAssertTrue(waitUntil { !self.card("Tax Service").isSelected }, "Tax Service taken out")
    XCTAssertTrue(card("Ad Network").isSelected, "Ad Network still selected")
    tap(card: "Tax Service")
    XCTAssertTrue(card("Tax Service").waitForSelected(), "Tax Service added again")
    let was = settled()
    arrange()
    XCTAssertTrue(saidLast(app, oneOf: ["Arranged 2 objects", "Already arranged: every card is in place"]), lastSaid(app))
    let now = settled()
    for (name, at) in was where !["Ad Network", "Tax Service"].contains(name) {
      XCTAssertTrue(same([name: now[name]!], [name: at]), "\(name) stays where it was: \(at), now \(now[name]!)")
    }
    XCTAssertEqual(apart(now), [], "no two cards lie over each other")
  }

  /// Delete with several cards selected (J47): all of them go, as the core says, in one change
  /// that one undo takes back; its title says how many.
  func testDeleteTakesEveryCardSelected() {
    edit()
    tap(card: "Ad Network")
    XCTAssertTrue(card("Ad Network").waitForSelected())
    pressOrMore("Select several")
    tap(card: "SMS Gateway")
    XCTAssertTrue(card("SMS Gateway").waitForSelected(), "SMS Gateway added")
    let delete = app.buttons["Delete"]
    XCTAssertTrue(delete.waitForLabel("Delete 2 cards"), "the core's title: \(delete.label)")
    delete.tap()
    XCTAssertTrue(card("Ad Network").waitForNonExistence(timeout: Journey.patience), "Ad Network gone")
    XCTAssertFalse(card("SMS Gateway").exists, "SMS Gateway with it")
    press("Undo")
    XCTAssertTrue(card("Ad Network").waitForExistence(timeout: Journey.patience) && card("SMS Gateway").exists, "one undo brings both back")
  }

  func testDuplicateABox() {
    edit()
    card("Ad Network").tap()
    shown(app.buttons["Duplicate"]).tap()
    XCTAssertTrue(card("Ad Network copy").waitForExistence(timeout: Journey.patience), "a copy beside it")
    XCTAssertTrue(saidLast(app, #"Copied "Ad Network""#), lastSaid(app))
    press("Undo")
    XCTAssertTrue(card("Ad Network copy").waitForNonExistence(timeout: Journey.patience))
  }

  func testAddAnExistingObject() {
    edit()
    XCTAssertFalse(card("Shop API").exists)
    press("Add")
    app.buttons["Add existing object"].tap()
    let find = app.searchFields["Find an object"]
    XCTAssertTrue(find.waitForExistence(timeout: Journey.patience))
    find.tap()
    XCTAssertTrue(find.waitForKeys())
    find.typeText("Shop API")
    let row = app.buttons["existing: Shop API"]
    XCTAssertTrue(row.waitForExistence(timeout: Journey.patience))
    // Read once found: before, its place can lie below a sheet's fold at half height (iPadOS 26).
    XCTAssertTrue(app.staticTexts["Inside Web Shop"].exists, "where it stands")
    XCTAssertTrue(waitUntil { row.isHittable })
    row.tap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(saidLast(app, #"Added existing object "Shop API""#), lastSaid(app))
    press("Undo")
    XCTAssertTrue(card("Shop API").waitForNonExistence(timeout: Journey.patience))
  }

  func testTheColourAndStyleOfALine() {
    edit()
    let asks = line("Customer → Support Desk")
    XCTAssertTrue(asks.waitForExistence(timeout: Journey.patience))
    asks.tap()
    XCTAssertTrue(app.textFields["Label"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(shown(app.buttons["No colour"]).isSelected)
    shown(app.buttons["Blue"]).tap()
    XCTAssertTrue(app.buttons["Blue"].waitForSelected())
    XCTAssertTrue(shown(app.buttons["Solid"]).isSelected)
    shown(app.buttons["Dashed"]).tap()
    XCTAssertTrue(app.buttons["Dashed"].waitForSelected())
    press("Undo")
    XCTAssertTrue(shown(app.buttons["Solid"]).waitForSelected(), "the style undone")
    press("Undo")
    XCTAssertTrue(shown(app.buttons["No colour"]).waitForSelected(), "then the colour")
  }

  func waitUntil(_ condition: @escaping @MainActor () -> Bool) -> Bool {
    let met = Expected(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { condition() } }, object: nil)
    return Waiter().wait(for: [met], timeout: Journey.patience) == .completed
  }
}
