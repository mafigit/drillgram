import XCTest

/// Moving and resizing cards (#105, the web's J26, J68, J174), on the iPad and the iPhone: a
/// selected card is dragged and lands where the core lands it, on the grid; a finger on a card not
/// selected pans; the handles of the selected card resize it; Shift and an arrow key move it a step
/// (on the iPad). Each is one change of the history, undone in one step and said in its words.
@MainActor final class MoveJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    // What holds the keys, said on failure (a debug build alone).
    app.launchArguments += ["-DrillgramKeysReport"]
    app.launch()
    XCTAssertTrue(card("Ad Network").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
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
      _ = XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: button)], timeout: 5)
    }
    button.tap()
  }

  /// Drags from a point of an element by an offset in points, held a moment first, as a finger.
  func drag(_ element: XCUIElement, from: CGVector, by: CGVector) {
    let start = element.coordinate(withNormalizedOffset: from)
    start.press(forDuration: 0.2, thenDragTo: start.withOffset(by), withVelocity: .slow, thenHoldForDuration: 0.2)
  }

  func frame(_ element: XCUIElement) -> CGRect { element.frame }

  /// On the phone the inspector comes as a sheet over the lower part of the canvas, where it may lie
  /// over what is pulled next: it is pulled down by a finger held on its bar, once it stands still.
  func putSheetAway() {
    let sheet = app.navigationBars["Box"]
    guard sheet.waitForExistence(timeout: 2) else { return }
    var was = sheet.frame
    let still = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      MainActor.assumeIsolated { let now = sheet.frame; defer { was = now }; return now == was }
    }, object: nil)
    XCTAssertEqual(XCTWaiter().wait(for: [still], timeout: Journey.patience), .completed, "the sheet stands still")
    let bar = sheet.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    bar.press(forDuration: 0.1, thenDragTo: bar.withOffset(CGVector(dx: 0, dy: app.windows.firstMatch.frame.maxY - sheet.frame.midY)))
    let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: sheet)
    XCTAssertEqual(XCTWaiter().wait(for: [gone], timeout: Journey.patience), .completed, "the sheet put away")
  }

  /// A card's frame in units of Customer's card, from its top left: a view fitted and untouched is
  /// fitted again after a change, so places on the screen are not compared.
  func relative(_ element: XCUIElement) -> CGRect {
    let unit = card("Customer").frame
    let at = element.frame
    return CGRect(x: (at.minX - unit.minX) / unit.width, y: (at.minY - unit.minY) / unit.height, width: at.width / unit.width, height: at.height / unit.height)
  }

  /// Until a card is no longer where it was, in Customer's units.
  func moved(_ element: XCUIElement, from was: CGRect) -> Bool {
    let changed = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      let now = self.relative(element)
      return abs(now.minX - was.minX) + abs(now.minY - was.minY) + abs(now.width - was.width) + abs(now.height - was.height) > 0.01
    }, object: nil)
    return XCTWaiter().wait(for: [changed], timeout: Journey.patience) == .completed
  }

  func testADraggedCardLandsAndIsUndoneInOneStep() {
    edit()
    let ad = card("Ad Network")
    ad.tap()
    let was = relative(ad)
    drag(ad, from: CGVector(dx: 0.5, dy: 0.5), by: CGVector(dx: 0, dy: 160))
    XCTAssertTrue(saidLast(app, #"Moved "Ad Network""#), "said in the history's words: \(lastSaid(app))")
    XCTAssertTrue(moved(ad, from: was), "the card stands where it landed")
    XCTAssertGreaterThan(relative(ad).minY, was.minY)
    XCTAssertEqual(app.staticTexts["selection"].label, "Selected: Ad Network", "a drag is no tap: the card stays selected")
    let landed = relative(ad)
    press("Undo")
    XCTAssertTrue(moved(ad, from: landed))
    XCTAssertEqual(relative(ad).minY, was.minY, accuracy: 0.01, "one step back is where it stood")
  }

  /// A finger on a card that is not selected pans the canvas: nothing changes in the workspace.
  func testAFingerOnACardNotSelectedPans() {
    edit()
    let ad = card("Ad Network"), customer = card("Customer")
    let gap = frame(customer).minY - frame(ad).minY
    drag(ad, from: CGVector(dx: 0.5, dy: 0.5), by: CGVector(dx: 0, dy: 120))
    XCTAssertEqual(frame(customer).minY - frame(ad).minY, gap, accuracy: 1, "both moved with the canvas")
    XCTAssertFalse(app.buttons["Undo"].isEnabled, "no change was made")
  }

  /// The handles of the selected card resize it, its sides landing on the grid. On the phone the
  /// inspector's sheet lies over the card's lower corner where the view is fitted: it is put away
  /// first, as a person does to reach it.
  func testTheHandlesOfTheSelectedCardResizeIt() {
    edit()
    let ad = card("Ad Network")
    ad.tap()
    if UIDevice.current.userInterfaceIdiom == .phone { putSheetAway() }
    let was = relative(ad)
    // The view is fitted far out (a card is some 40 points wide): a short pull is a long one on it.
    // Longer than the 10 points a pan waits for before it begins: one of 10 began or not as the
    // moves came grouped.
    drag(ad, from: CGVector(dx: 1, dy: 1), by: CGVector(dx: 20, dy: 8))
    XCTAssertTrue(saidLast(app, #"Resized "Ad Network""#), lastSaid(app))
    XCTAssertTrue(moved(ad, from: was))
    XCTAssertGreaterThan(relative(ad).width, was.width)
    XCTAssertEqual(relative(ad).minX, was.minX, accuracy: 0.01, "the left side stays")
    XCTAssertEqual(app.staticTexts["selection"].label, "Selected: Ad Network", "a pull is no tap beside the card: it stays selected")
    let pulled = relative(ad)
    press("Undo")
    XCTAssertTrue(moved(ad, from: pulled))
    XCTAssertEqual(relative(ad).width, was.width, accuracy: 0.01)
  }

  /// Shift and an arrow key move the selected card a step of the grid, as on the web (J174). Written
  /// for the iPad: on the iPhone every card tapped brings the inspector as a sheet, which holds the
  /// keys while it is up, and the canvas (a UIKit view in SwiftUI) never gets them back after it;
  /// Shift and an arrow key in the sheet would take them from its text fields, and an iPhone with a
  /// keyboard is rare (2026-12-23).
  func testShiftAndAnArrowKeyMoveTheSelectedCard() throws {
    try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "on the iPhone the inspector's sheet holds the keys")
    edit()
    let ad = card("Ad Network")
    ad.tap()
    let was = relative(ad)
    let went = press(XCUIKeyboardKey.rightArrow.rawValue, holding: .shift, writes: "UIKeyInputRightArrow", in: app) { moved(ad, from: was) }
    if !went { attachKeys(app, "⇧→, the card stayed") }
    XCTAssertTrue(went, "⇧→ moved the card")
    XCTAssertGreaterThan(relative(ad).minX, was.minX)
    // The move is one change in the history's words: the undo says them. The status said them as
    // it moved too, for a few seconds that XCUITest's key held down outlasts before it returns.
    let after = relative(ad)
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    let words = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", #"Moved "Ad Network""#), object: status)
    XCTAssertEqual(XCTWaiter().wait(for: [words], timeout: Journey.patience), .completed, "the undo says the move")
    XCTAssertTrue(moved(ad, from: after), "one undo takes it back")
    XCTAssertEqual(relative(ad).minX, was.minX, accuracy: 0.01)
  }

  /// A plain arrow with a card selected is handed on, and the canvas keeps the keys: ⇧→ after it
  /// still moves the card. iPadOS 27.2 took them from it at the press's end, and nothing asked for
  /// them again: the first responder was none for good (2026-12-27).
  func testThePlainArrowLeavesTheCanvasItsKeys() throws {
    try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "on the iPhone the inspector's sheet holds the keys")
    edit()
    let ad = card("Ad Network")
    ad.tap()
    XCTAssertTrue(canvasHoldsKeys(app), "selected: the canvas holds the keys")
    app.typeKey(XCUIKeyboardKey.rightArrow.rawValue, modifierFlags: [])
    let was = relative(ad)
    let went = press(XCUIKeyboardKey.rightArrow.rawValue, holding: .shift, writes: "UIKeyInputRightArrow", in: app) { moved(ad, from: was) }
    if !went { attachKeys(app, "⇧→ after a plain →, the card stayed") }
    XCTAssertTrue(went, "⇧→ after a plain → moved the card")
  }

  /// What held the keys lets them go, and the canvas takes them again: after the card's name is
  /// typed and left with Return ⇧→ still moves it, and the canvas holds them once the search, a
  /// popover and a sheet close. Nothing holding them, the canvas's own keys went nowhere.
  func testTheCanvasTakesTheKeysAgainWhenWhatHeldThemLetsGo() throws {
    try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "on the iPhone the inspector's sheet holds the keys")
    XCTAssertTrue(canvasHoldsKeys(app), "opened")
    edit()
    let ad = card("Ad Network")
    ad.tap()
    let name = app.textFields["Name"]
    XCTAssertTrue(name.waitForExistence(timeout: Journey.patience))
    name.tap()
    XCTAssertTrue(name.waitForKeys())
    app.typeText("\n")
    let back = canvasHoldsKeys(app)
    if !back { attachKeys(app, "the name left") }
    XCTAssertTrue(back, "the name left with Return: the canvas holds the keys")
    let was = relative(ad)
    let went = press(XCUIKeyboardKey.rightArrow.rawValue, holding: .shift, writes: "UIKeyInputRightArrow", in: app) { moved(ad, from: was) }
    if !went { attachKeys(app, "⇧→ after the name was left, the card stayed") }
    XCTAssertTrue(went, "⇧→ after the name was left")
    app.buttons["Lock"].tap()
    app.buttons["Search"].tap()
    XCTAssertTrue(app.textFields["Search"].waitForKeys())
    app.typeText("Payments")
    app.buttons["found: Payments"].tap()
    XCTAssertTrue(canvasHoldsKeys(app), "the search closed")
    app.buttons["Tags"].tap()
    XCTAssertTrue(app.buttons["Done"].waitForExistence(timeout: Journey.patience))
    app.buttons["Done"].tap()
    XCTAssertTrue(canvasHoldsKeys(app), "the popover closed")
    app.buttons["More"].tap()
    app.buttons["Notices"].tap()
    XCTAssertTrue(app.buttons["Done"].waitForExistence(timeout: Journey.patience))
    app.buttons["Done"].tap()
    XCTAssertTrue(canvasHoldsKeys(app), "the sheet closed")
  }
}
