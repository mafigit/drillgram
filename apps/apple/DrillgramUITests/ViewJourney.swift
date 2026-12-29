import XCTest

/// Views (J51, J94): "New view…" under View adds one, with or without the cards of the view open,
/// and opens it at once; an added view is renamed and deleted, the first view neither, and undo
/// brings a deleted one back. A card left off a view is shown again from View ("Show … again").
/// Each a tool of the core's session.
@MainActor final class ViewJourney: XCTestCase {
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

  /// The menu View, in the bar or under More where the bar is narrow.
  func view(_ item: String) {
    openViewMenu()
    // By its name: in the phone's View under More an item carries no identifier of SwiftUI's.
    let button = app.collectionViews.buttons.matching(NSPredicate(format: "label == %@", item)).firstMatch
    XCTAssertTrue(button.waitForExistence(timeout: Journey.patience), "\(item) under View")
    button.tap()
  }

  /// A view under View whose title has these words.
  func viewItem(containing words: String) -> XCUIElement {
    app.collectionViews.buttons.matching(NSPredicate(format: "label CONTAINS %@ AND NOT label BEGINSWITH 'Show '", words)).firstMatch
  }

  func newView(_ title: String, withCards: Bool) {
    view("New view…")
    let field = app.textFields["Title"]
    XCTAssertTrue(field.waitForKeys(), "its title has the cursor")
    XCTAssertFalse(app.buttons["Add view"].isEnabled, "no view without a title")
    let cards = app.switches["Start with the cards of this view"]
    XCTAssertEqual(cards.value as? String, "1", "on, as the web has it")
    if !withCards { cards.switches.firstMatch.tap() }
    // Return adds it: the form moves as the keyboard comes, and a press on its button may miss.
    XCTAssertTrue(field.waitForKeys())
    field.typeText(title + "\n")
  }

  func testAViewAddedWithTheCardsOpensAtOnceAndIsRenamedAndDeleted() {
    newView("Deployment", withCards: true)
    XCTAssertTrue(app.navigationBars.staticTexts.containing(NSPredicate(format: "label CONTAINS 'Deployment'")).firstMatch.waitForExistence(timeout: Journey.patience)
                  || app.buttons["Trail"].label.contains("Deployment"), "the new view open at once")
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience), "with the cards of the view it was made from")
    keep("added")
    view("Rename this view…")
    let alert = app.alerts["Rename the view"]
    XCTAssertTrue(alert.waitForExistence(timeout: Journey.patience))
    let field = alert.textFields.firstMatch
    XCTAssertTrue(field.waitForKeys())
    field.typeText("Runtime")
    alert.buttons["Rename"].tap()
    XCTAssertTrue(said(status, "Runtime"), "renamed: \(status.label)")
    view("Delete this view")
    XCTAssertTrue(said(status, "Undo brings it back"), "said, with the way back: \(status.label)")
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience), "back on the first view")
    app.navigationBars.buttons["Undo"].tap()
    XCTAssertTrue(said(status, "Runtime"), "undone: \(status.label)")
    openViewMenu()
    XCTAssertTrue(viewItem(containing: "Runtime").waitForExistence(timeout: Journey.patience), "undo brings it back, renamed")
    dismissMenu()
  }

  func testTheFirstViewIsNeitherRenamedNorDeleted() {
    openViewMenu()
    XCTAssertTrue(app.collectionViews.buttons["New view…"].waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(app.collectionViews.buttons["Rename this view…"].isEnabled)
    XCTAssertFalse(app.collectionViews.buttons["Delete this view"].isEnabled)
    dismissMenu()
  }

  func testAViewAddedWithoutTheCardsIsEmpty() {
    newView("Team map", withCards: false)
    XCTAssertTrue(card("Customer").waitForNonExistence(timeout: Journey.patience), "nothing comes onto it by itself")
    keep("empty view")
  }

  /// J94: inside "Web Shop", "Customer" stands around the frame; left off, View shows it again.
  func testACardLeftOffIsShownAgain() {
    view("Web Shop")
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience), "around the frame")
    card("Customer").tap()
    XCTAssertTrue(card("Customer").waitForSelected())
    pressDelete()
    let asked = app.alerts[#"Leave "Customer" off this view?"#]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience), "asked to leave it off, not to delete it")
    asked.buttons["Leave off"].tap()
    XCTAssertTrue(card("Customer").waitForNonExistence(timeout: Journey.patience))
    view("Show Customer again")
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience), "shown again")
  }

  /// Whether the element's words come to have these in them, within the patience.
  func said(_ element: XCUIElement, _ words: String) -> Bool {
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", words), object: element)
    return XCTWaiter().wait(for: [done], timeout: Journey.patience) == .completed
  }

  func openViewMenu() {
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
  }

  func dismissMenu() {
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.04)).tap()
  }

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

  /// J95: "Open System Context view" in the inspector of a box on the Overview opens its System
  /// Context view, made the first time and filled by the core with the box and what it is connected
  /// to; nothing else.
  func testASystemContextViewOfABoxOnTheOverview() {
    card("Web Shop").tap()
    let open = app.buttons["Open System Context view"]
    XCTAssertTrue(open.waitForExistence(timeout: Journey.patience), "in the inspector of a box on the Overview")
    open.tap()
    XCTAssertTrue(card("Support Desk").waitForNonExistence(timeout: Journey.patience), "another view: what Web Shop is not connected to is not on it")
    XCTAssertTrue(card("Web Shop").exists && card("Customer").exists, "the box and what it is connected to")
    keep("system context")
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
