import XCTest

/// Playing a flow (#105, stage 4.2; the web's J13): on a flow its steps stand in a list; "Play
/// flow" goes through them, saying "Step 1 of 5" and the step's words and ends, its line and its
/// two cards brought out and the rest stepped back; on and back with the buttons and the arrow
/// keys; Stop ends it, and so does another view. Escape is Stop's key too, but XCUITest's Escape
/// does not reach the app on the simulator (its arrow keys do; 2026-12-22): not tried here.
@MainActor final class FlowJourney: XCTestCase {
  /// Its journey in the dark starts the app dark by its own style: the simulator's appearance stays.
  lazy var app = XCUIApplication.journey(dark: name.contains("testAFlowPlayedInTheDark"))

  override func setUp() async throws {
    continueAfterFailure = false
    XCUIDevice.shared.appearance = .light
    app.launch()
  }

  override func tearDown() async throws {
    XCUIDevice.shared.appearance = .light
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var status: XCUIElement { app.staticTexts["Flow step"] }

  func openTheFlow() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    viewItem("Shop API: Checkout")
    XCTAssertTrue(card("Basket").waitForExistence(timeout: Journey.patience))
  }

  /// A view picked under View, by its words: in the bar, or under "More" where the bar is compact
  /// (the phone), where an item carries no identifier.
  func viewItem(_ label: String) {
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
    let item = app.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "\(label) under View")
    item.tap()
  }

  /// As the web fits a flow beside its list of steps: no card under the list.
  func testNoCardOfTheFlowIsUnderItsSteps() {
    openTheFlow()
    let panel = app.otherElements["Flow"]
    XCTAssertTrue(panel.waitForExistence(timeout: Journey.patience))
    let screen = app.windows.firstMatch.frame
    for name in ["Basket", "Checkout", "Basket Cache", "Payments", "Order Management"] {
      XCTAssertTrue(screen.contains(card(name).frame), "\(name) is on the screen")
      XCTAssertFalse(card(name).frame.intersects(panel.frame), "\(name) at \(card(name).frame) is under the steps at \(panel.frame)")
    }
  }

  func testAFlowIsPlayedStepByStep() {
    openTheFlow()
    XCTAssertTrue(app.staticTexts["1. Reads the basket"].waitForExistence(timeout: Journey.patience), "the steps stand in a list")
    XCTAssertFalse(status.exists)
    app.buttons["Play flow"].tap()
    XCTAssertTrue(status.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(status.label, "Step 1 of 5. Reads the basket. Checkout to Basket")
    XCTAssertTrue(card("Checkout").waitForValue(["In step 1"]), "In step 1: \(String(describing: card("Checkout").value))")
    XCTAssertTrue(card("Basket").waitForValue(["In step 1"]), "In step 1: \(String(describing: card("Basket").value))")
    XCTAssertNotEqual(card("Payments").value as? String, "In step 1")
    XCTAssertFalse(app.buttons["Previous step"].isEnabled)
    keep("step 1")
    app.buttons["Next step"].tap()
    XCTAssertEqual(status.label, "Step 2 of 5. Loads the basket [RESP]. Basket to Basket Cache")
    app.typeKey(.rightArrow, modifierFlags: [])
    XCTAssertEqual(status.label, "Step 3 of 5. Starts the payment [HTTPS/JSON]. Checkout to Payments")
    app.typeKey(.leftArrow, modifierFlags: [])
    XCTAssertEqual(status.label, "Step 2 of 5. Loads the basket [RESP]. Basket to Basket Cache")
    app.buttons["Previous step"].tap()
    XCTAssertEqual(status.label, "Step 1 of 5. Reads the basket. Checkout to Basket")
    app.buttons["Stop playing"].tap()
    XCTAssertTrue(status.waitForNonExistence(timeout: Journey.patience), "Stop ends the play")
    XCTAssertTrue(app.buttons["Play flow"].exists)
    let out = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { self.card("Checkout").value as? String != "In step 1" } }, object: nil)
    XCTAssertEqual(XCTWaiter().wait(for: [out], timeout: Journey.patience), .completed, "out of the step: \(String(describing: card("Checkout").value))")
  }

  func testTheLastStepGoesNoFurtherAndStopEndsThePlay() {
    openTheFlow()
    app.buttons["Play flow"].tap()
    for _ in 0..<4 { app.buttons["Next step"].tap() }
    XCTAssertEqual(status.label, "Step 5 of 5. Places the order [HTTPS/JSON]. Checkout to Order Management")
    XCTAssertFalse(app.buttons["Next step"].isEnabled)
    app.buttons["Stop playing"].tap()
    XCTAssertTrue(status.waitForNonExistence(timeout: Journey.patience))
  }

  func testAnotherViewStopsThePlay() {
    openTheFlow()
    app.buttons["Play flow"].tap()
    XCTAssertTrue(status.waitForExistence(timeout: Journey.patience))
    // The way back out: on the phone behind "Trail".
    if !app.buttons["crumb: Overview"].exists { app.buttons["Trail"].tap() }
    app.buttons["crumb: Overview"].tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(app.buttons["Play flow"].exists, "no flow, no steps")
    viewItem("Shop API: Checkout")
    XCTAssertTrue(app.buttons["Play flow"].waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(status.exists, "back on the flow, it is not playing")
  }

  /// In the dark the step stands out as in the light: its cards drawn in the dark theme (its card
  /// colour, its ink), the rest stepped back, fainter.
  func testAFlowPlayedInTheDark() throws {
    openTheFlow()
    app.buttons["Play flow"].tap()
    app.buttons["Next step"].tap()
    XCTAssertTrue(status.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(status.label, "Step 2 of 5. Loads the basket [RESP]. Basket to Basket Cache")
    XCTAssertTrue(card("Basket").waitForValue(["In step 2"]), "In step 2: \(String(describing: card("Basket").value))")
    XCTAssertTrue(card("Basket Cache").waitForValue(["In step 2"]), "In step 2: \(String(describing: card("Basket Cache").value))")
    XCTAssertNotEqual(card("Payments").value as? String, "In step 2")
    keep("step 2, dark")
    let shot = Pixels(app.screenshot().image)
    let ink = { (name: String) in try XCTUnwrap(shot.extreme(in: self.card(name).frame.insetBy(dx: 6, dy: 6), lightest: true), "\(name) has no pixels") }
    let paper = try XCTUnwrap(shot[CGPoint(x: card("Basket").frame.minX + 8, y: card("Basket").frame.maxY - 5)])
    let (inStep, back) = (try ink("Basket"), try ink("Payments"))
    XCTAssertLessThan(Pixels.luminance(paper), 0.03, "the step's card on the dark theme's card: \(paper)")
    XCTAssertTrue(inStep.near(0xfa, 0xfa, 0xfa, by: 14), "the step's card in the dark ink: \(inStep)")
    XCTAssertLessThan(Pixels.luminance(back), Pixels.luminance(inStep) * 0.8, "the rest stepped back: \(back) beside \(inStep)")
  }

  /// J97: "Flow style" beside the steps, while editing: "Sequence" draws the flow as a sequence
  /// diagram, one change in the history's words, the cards side by side at the top; "Collaboration"
  /// draws it back.
  func testAFlowDrawnAsASequence() {
    openTheFlow()
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    let sequence = app.buttons["Sequence"]
    XCTAssertTrue(sequence.waitForExistence(timeout: Journey.patience), "beside the steps")
    sequence.tap()
    XCTAssertTrue(app.staticTexts["change"].waitForLabel(beginning: "Drew the flow "), app.staticTexts["change"].label)
    let row = { [card] in Set(["Checkout", "Basket", "Payments"].map { card($0).frame.minY.rounded() }) }
    XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { row().count == 1 } }, object: nil)], timeout: Journey.patience), .completed, "side by side at the top")
    keep("as a sequence")
    app.buttons["Collaboration"].tap()
    XCTAssertTrue(app.staticTexts["change"].waitForLabel(beginning: "Drew the flow "), app.staticTexts["change"].label)
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
