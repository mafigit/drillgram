import XCTest

/// Cards dragged by hand (#105, slice E2), as the web's J23, J29 and J26's second test: where a
/// card held on another lands, a card held on the one it is connected to lands in line with it,
/// several selected cards go together. Each drag is one change, said in its words and undone
/// exactly. What a drag shows while it lasts (guides, gaps, frames, the landing) is the core's
/// answer drawn (DragTests): a journey cannot look while a finger holds.
@MainActor final class DragJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var status: XCUIElement { app.staticTexts["change"] }

  func edit() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing: what adds is pressable")
  }

  /// A button of the bars by its identifier, else its name; on the phone the sheet is pulled
  /// down first where it lies over it.
  func press(_ id: String) {
    let byId = app.buttons.matching(identifier: id)
    uncover(byId.count > 0 ? byId.firstMatch : app.buttons[id]).tap()
  }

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
      let clear = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
        MainActor.assumeIsolated { element.isHittable && (!sheet.exists || sheet.frame.minY > element.frame.maxY) }
      }, object: nil)
      XCTAssertEqual(XCTWaiter().wait(for: [clear], timeout: Journey.patience), .completed, "the sheet pulled down below \(element.identifier): sheet \(sheet.exists ? sheet.frame : .zero), card \(element.frame), hittable \(element.isHittable)")
    }
    return element
  }

  /// A button in sight, else the item of that name under "More" (the system's own "More" too,
  /// where the bar has no room).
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
    let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: app.collectionViews.buttons[id])
    XCTAssertEqual(XCTWaiter().wait(for: [gone], timeout: Journey.patience), .completed, "the menu closed")
  }

  /// A finger held on a card a moment, then moved by `by` points and let go.
  func drag(_ name: String, by: CGVector) {
    let start = uncover(card(name)).coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    start.press(forDuration: 0.3, thenDragTo: start.withOffset(by), withVelocity: .slow, thenHoldForDuration: 0.3)
  }

  /// The offset from the middle of one card to a point of another, in points of the screen.
  func offset(from name: String, to other: String, at: CGPoint = CGPoint(x: 0.5, y: 0.5)) -> CGVector {
    let a = card(name).frame, b = card(other).frame
    return CGVector(dx: b.minX + b.width * at.x - a.midX, dy: b.minY + b.height * at.y - a.midY)
  }

  /// Every card's frame from one snapshot, in units of Customer's card from its top left: a view
  /// fitted and untouched is fitted again after a change, so places on the screen are not compared.
  func places() -> [String: CGRect] {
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

  func same(_ a: [String: CGRect], _ b: [String: CGRect]) -> Bool {
    a.keys.sorted() == b.keys.sorted() && a.allSatisfy { name, at in
      let other = b[name]!
      return abs(at.minX - other.minX) < 0.01 && abs(at.minY - other.minY) < 0.01 && abs(at.width - other.width) < 0.01 && abs(at.height - other.height) < 0.01
    }
  }

  /// The places once two reads in a row agree.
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

  func waitUntil(_ condition: @escaping @MainActor () -> Bool) -> Bool {
    let met = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { condition() } }, object: nil)
    return XCTWaiter().wait(for: [met], timeout: Journey.patience) == .completed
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

  /// One undo brings every card back exactly, and there is nothing left to undo: the drag was one step.
  func undoneExactly(to was: [String: CGRect]) {
    press("Undo")
    XCTAssertTrue(waitUntil { self.same(self.places(), was) }, "one step back, every card where it stood")
    XCTAssertFalse(app.buttons.matching(identifier: "Undo").firstMatch.isEnabled, "the drag was one step")
  }

  /// J23: a card held on another lands clear of it and of every card, said in the history's words.
  func testACardHeldOnAnotherLandsClearOfIt() {
    edit()
    uncover(card("Ad Network")).tap()
    XCTAssertTrue(card("Ad Network").waitForSelected())
    let was = settled()
    drag("Ad Network", by: offset(from: "Ad Network", to: "Tax Service"))
    XCTAssertTrue(status.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(status.label, #"Moved "Ad Network""#)
    let now = settled()
    XCTAssertFalse(same(now, was), "the card moved")
    XCTAssertEqual(apart(now), [], "no two cards lie over each other")
    for (name, at) in was where name != "Ad Network" { XCTAssertTrue(same([name: now[name]!], [name: at]), "\(name) stays where it was") }
    undoneExactly(to: was)
  }

  /// J29: a card held on the card it is connected to lands in line with it, in its column or its
  /// row, rather than at the nearest free place.
  func testACardHeldOnItsConnectionLandsInLineWithIt() {
    edit()
    uncover(card("Ad Network")).tap()
    XCTAssertTrue(card("Ad Network").waitForSelected())
    let was = settled()
    drag("Ad Network", by: offset(from: "Ad Network", to: "Analytics", at: CGPoint(x: 0.7, y: 0.7)))
    XCTAssertTrue(status.waitForExistence(timeout: Journey.patience))
    let now = settled()
    let ad = now["Ad Network"]!, analytics = now["Analytics"]!
    XCTAssertTrue(abs(ad.midX - analytics.midX) < 0.01 || abs(ad.midY - analytics.midY) < 0.01, "in line with Analytics: \(ad) and \(analytics)")
    XCTAssertEqual(apart(now), [], "no two cards lie over each other")
    undoneExactly(to: was)
  }

  /// Several cards selected go together as one, in one step: held each as far as the others, and
  /// let go each lands on the grid, so they differ by less than a step of it (a card that stood
  /// off the grid glides onto it, as on the web).
  func testSeveralSelectedCardsGoTogetherInOneStep() {
    edit()
    uncover(card("Ad Network")).tap()
    XCTAssertTrue(card("Ad Network").waitForSelected())
    pressOrMore("Select several")
    uncover(card("Tax Service")).tap()
    XCTAssertTrue(card("Tax Service").waitForSelected(), "Tax Service added")
    let was = settled()
    let height = card("Ad Network").frame.height
    drag("Ad Network", by: CGVector(dx: 0, dy: height * 4))
    XCTAssertTrue(status.waitForExistence(timeout: Journey.patience))
    let now = settled()
    let byAd = now["Ad Network"]!.minY - was["Ad Network"]!.minY, byTax = now["Tax Service"]!.minY - was["Tax Service"]!.minY
    // A step of the grid is 20 px, a card 120 high or more: a sixth of Customer's height at most.
    let step = 1.0 / 6 + 0.01
    XCTAssertGreaterThan(byAd, 2, "moved down")
    XCTAssertEqual(byAd, byTax, accuracy: step, "as far as each other, but for the grid")
    XCTAssertEqual(now["Ad Network"]!.minX - was["Ad Network"]!.minX, now["Tax Service"]!.minX - was["Tax Service"]!.minX, accuracy: step)
    XCTAssertEqual(apart(now), [], "no two cards lie over each other")
    undoneExactly(to: was)
  }
}
