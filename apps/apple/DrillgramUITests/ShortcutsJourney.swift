import XCTest

/// The keys of a hardware keyboard on the canvas (J35): what each does is the core's `key`, as the
/// web's keys.ts. N opens "More libraries" of "+", ⌘D copies the card selected, ⌥↑ goes up a level.
/// On the iPad, where the canvas holds the keys beside the inspector. ⌘G is not held here: on iOS
/// 27.2 its "g" reached nothing of the app in 3 of 4 runs (neither the canvas's presses nor its key
/// command), on 26.5 it opened the form 4 of 4.
@MainActor final class ShortcutsJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "on the iPhone the inspector's sheet holds the keys")
    app.launchArguments += ["-DrillgramKeysReport"]
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  /// Editing, "Ad Network" selected: the canvas holds the keys.
  func selectAdNetwork() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    card("Ad Network").tap()
    XCTAssertTrue(app.navigationBars["Box"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(canvasHoldsKeys(app), "selected: the canvas holds the keys")
  }

  func testNOpensTheLibrariesOfPlus() {
    selectAdNetwork()
    app.typeKey("n", modifierFlags: [])
    let found = app.searchFields.firstMatch.waitForExistence(timeout: Journey.patience)
    if !found { attachKeys(app, "N, no libraries") }
    XCTAssertTrue(found, "\"More libraries\" with its search")
  }

  func testCommandDCopiesTheCardSelected() {
    selectAdNetwork()
    let cards = app.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH 'card: Ad Network'"))
    XCTAssertEqual(cards.count, 1)
    let copied = press("d", holding: .command, in: app) { Journey.until(within: Journey.patience) { cards.count == 2 } }
    if !copied { attachKeys(app, "⌘D, no copy") }
    XCTAssertTrue(copied, "a copy of Ad Network")
  }

  func testAltUpGoesUpALevel() {
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: Journey.patience), "inside Web Shop")
    XCTAssertTrue(canvasHoldsKeys(app), "the canvas holds the keys")
    // "Customer" stands inside Web Shop too, as the person beside it: what is inside alone goes.
    let up = press(XCUIKeyboardKey.upArrow.rawValue, holding: .option, in: app) { card("Shop API").waitForNonExistence(timeout: Journey.patience) }
    if !up { attachKeys(app, "⌥↑, still inside") }
    XCTAssertTrue(up, "the Overview again")
  }
}
