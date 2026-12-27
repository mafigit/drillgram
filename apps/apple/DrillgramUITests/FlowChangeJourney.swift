import XCTest

/// Flows made and changed (J13): "New flow…" under View asks a title in the web's words and opens
/// the flow at once, with no steps; on a flow a step's text is changed in place ("Edit step 3"),
/// a step moves up and is deleted, and one undo brings it back. Each a tool of the core's session.
@MainActor final class FlowChangeJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var status: XCUIElement { app.staticTexts["change"] }

  /// The row of the list of steps that starts with these words ("3. Starts").
  func step(_ starting: String) -> XCUIElement {
    app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", starting)).firstMatch
  }

  func testANewFlowOpensAtOnceWithNoSteps() {
    view("New flow…")
    let field = app.textFields["Title"]
    XCTAssertTrue(field.waitForKeys(), "its title has the cursor")
    XCTAssertTrue(app.staticTexts["A view of its own: each step goes along a connection, numbered in order."].exists, "the web's words")
    XCTAssertFalse(app.buttons["Add flow"].isEnabled, "no flow without a title")
    // Return adds it: the form moves as the keyboard comes, and a press on its button may miss.
    field.typeText("Place an order\n")
    XCTAssertTrue(app.staticTexts["No steps yet."].waitForExistence(timeout: Journey.patience), "the flow open at once, with no steps")
    XCTAssertTrue(said(status, "Place an order"), "said: \(status.label)")
    keep("new flow")
  }

  func testAStepIsChangedMovedAndDeletedAndUndoBringsItBack() {
    view("Shop API: Checkout")
    XCTAssertTrue(step("3. Starts the payment").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit step 3"].tap()
    let text = app.textFields["Step text"]
    XCTAssertTrue(text.waitForKeys(), "its text has the cursor")
    XCTAssertTrue(text.waitForValue(["Starts the payment"]), "the step's text, to change: \(String(describing: text.value))")
    XCTAssertEqual(app.textFields["Step technology"].value as? String, "HTTPS/JSON")
    text.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "the payment".count) + "paying\n")
    XCTAssertTrue(step("3. Starts paying [HTTPS/JSON]").waitForExistence(timeout: Journey.patience), "changed in place")
    XCTAssertTrue(said(status, "Changed step 3 of the flow"), "said, in the history's words: \(status.label)")
    XCTAssertFalse(status.frame.intersects(app.otherElements["Flow"].frame), "said clear of the steps: \(status.frame), \(app.otherElements["Flow"].frame)")
    app.buttons["Move step 3 up"].tap()
    XCTAssertTrue(step("2. Starts paying").waitForExistence(timeout: Journey.patience), "earlier")
    XCTAssertTrue(said(status, "Moved step 3 of the flow"), "said: \(status.label)")
    XCTAssertFalse(app.buttons["Move step 1 up"].isEnabled, "the first goes no earlier")
    app.buttons["Delete step 3"].tap()
    XCTAssertTrue(said(status, "Deleted step 3"), "said: \(status.label)")
    XCTAssertTrue(step("5. ").waitForNonExistence(timeout: Journey.patience), "four steps left")
    app.navigationBars.buttons["Undo"].tap()
    XCTAssertTrue(said(status, "Undid: Deleted step 3"), "said: \(status.label)")
    XCTAssertTrue(step("5. ").waitForExistence(timeout: Journey.patience), "one undo brings it back")
    keep("changed")
  }

  /// "Add step…" under the steps (J13): the web's form, the connections it goes along offered and
  /// those elsewhere in the model only for a word typed; "Reply: the other way", its text and
  /// technology. Added last, said in the history's words, and one undo takes it back.
  func testAStepIsAddedAlongAConnection() {
    view("Shop API: Checkout")
    XCTAssertTrue(step("5. ").waitForExistence(timeout: Journey.patience))
    app.buttons["Add step…"].tap()
    XCTAssertTrue(app.navigationBars["Add step"].waitForExistence(timeout: Journey.patience), "its form")
    let along = { (says: String) in self.app.buttons.matching(NSPredicate(format: "label == %@", says)).firstMatch }
    XCTAssertTrue(along("Checkout to Basket: Reads the basket from").waitForExistence(timeout: Journey.patience), "what it goes along")
    XCTAssertFalse(along("Customer to Support Desk: Asks for help through").exists, "elsewhere only for a word")
    XCTAssertFalse(app.buttons["Add step"].isEnabled, "nothing chosen yet")
    let find = app.textFields["Find a connection"]
    find.tap()
    find.typeText("Support")
    XCTAssertTrue(app.staticTexts["Elsewhere in the model"].waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(along("Checkout to Basket: Reads the basket from").exists, "found by the word")
    along("Customer to Support Desk: Asks for help through").tap()
    let text = app.textFields["Step text"]
    text.tap()
    text.typeText("Asks for help")
    XCTAssertTrue(app.buttons["Add step"].isEnabled)
    keep("add step")
    app.buttons["Add step"].tap()
    XCTAssertTrue(step("6. Asks for help").waitForExistence(timeout: Journey.patience), "added last")
    XCTAssertTrue(said(status, #"Added step 6 "Asks for help""#), "said: \(status.exists ? status.label : "nothing")")
    app.navigationBars.buttons["Undo"].tap()
    XCTAssertTrue(step("6. ").waitForNonExistence(timeout: Journey.patience), "one undo takes it back")
  }

  /// A line drawn from card to card on the flow ("Connect to…", then a tap on the other card) picks
  /// the connection the next step goes along (J13): "Add step" opens with it chosen, a reply where
  /// it was drawn the other way, and the step's text has the cursor.
  func testALineDrawnOnTheFlowPicksTheStepsConnection() {
    view("Shop API: Checkout")
    XCTAssertTrue(step("5. ").waitForExistence(timeout: Journey.patience))
    card("Basket").tap()
    shown(app.buttons["Connect to…"]).tap()
    XCTAssertTrue(app.staticTexts["connecting"].waitForExistence(timeout: Journey.patience), "says what a tap does now")
    card("Checkout").tap()
    XCTAssertTrue(app.navigationBars["Add step"].waitForExistence(timeout: Journey.patience), "Add step, its connection picked")
    let picked = app.buttons.matching(NSPredicate(format: "label == %@", "Checkout to Basket: Reads the basket from")).firstMatch
    XCTAssertTrue(picked.exists && picked.isSelected, "the connection drawn along")
    XCTAssertTrue(app.switches["Reply: the other way"].waitForValue(["1"]), "drawn the other way: a reply: \(String(describing: app.switches["Reply: the other way"].value))")
    let text = app.textFields["Step text"]
    XCTAssertTrue(text.waitForKeys(), "its text next")
    text.typeText("Has the basket")
    app.buttons["Add step"].tap()
    XCTAssertTrue(step("6. Has the basket").waitForExistence(timeout: Journey.patience), "added")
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

  /// Whether the element's words come to have these in them, within the patience.
  func said(_ element: XCUIElement, _ words: String) -> Bool {
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", words), object: element)
    return XCTWaiter().wait(for: [done], timeout: Journey.patience) == .completed
  }

  /// An item of the menu View, in the bar or under More where the bar is narrow; by its name, as
  /// in the phone's View under More an item carries no identifier of SwiftUI's.
  func view(_ item: String) {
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
    let button = app.collectionViews.buttons.matching(NSPredicate(format: "label == %@", item)).firstMatch
    XCTAssertTrue(button.waitForExistence(timeout: Journey.patience), "\(item) under View")
    button.tap()
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
