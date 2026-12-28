import XCTest

/// Examples (J90 as far as the iPad has it, J175 step 2): "Examples" under More's "Import" opens the
/// catalogue in its groups, each example with what it shows, its views and a picture of its
/// Overview; "Add" brings it in as one change. Beside what is there on a diagram of boxes; an empty
/// workspace it fills, and one undo empties it again. On a flow the core's words say why not, and
/// nothing changes. The sheet says its words at once; the pictures come as they are drawn.
@MainActor final class ExamplesJourney: XCTestCase {
  let app = XCUIApplication.journey()

  func launch() {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var status: XCUIElement { app.staticTexts["change"] }
  var undo: XCUIElement { app.buttons.matching(identifier: "Undo").firstMatch }

  func testTheCatalogueInItsGroupsAddsAnExampleBesideWhatIsThere() {
    launch()
    examples()
    XCTAssertTrue(app.staticTexts["Whole sets of diagrams to build on. The one you add comes onto this diagram, beside what is there; Undo takes it back."].exists, "its words at once")
    let three = app.buttons["Add Three-tier web app"]
    XCTAssertTrue(three.waitForExistence(timeout: Journey.patience), "the catalogue")
    for group in ["C4", "AWS"] { XCTAssertTrue(app.staticTexts[group].exists, "the group \(group)") }
    XCTAssertTrue(app.staticTexts["A web app on ECS behind a load balancer, in two Availability Zones with their subnets, RDS and ElastiCache."].exists, "what it shows")
    XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Views: Structure, ")).firstMatch.exists, "its views")
    XCTAssertTrue(app.images["Three-tier web app: its Overview"].waitForExistence(timeout: Journey.patience), "its picture")
    keep("catalogue")
    three.tap()
    XCTAssertTrue(card("Application Load Balancer").waitForExistence(timeout: Journey.patience), "it came in")
    XCTAssertTrue(card("Customer").exists, "beside what was there")
    undo.tap()
    XCTAssertTrue(card("Application Load Balancer").waitForNonExistence(timeout: Journey.patience), "one undo takes it back")
    XCTAssertTrue(card("Customer").exists)
    // The last group, below: the list makes its rows as they come into sight.
    examples()
    XCTAssertTrue(app.buttons["Add Bookshop"].waitForExistence(timeout: Journey.patience))
    app.collectionViews.firstMatch.swipeUp()
    XCTAssertTrue(app.staticTexts["Google Cloud"].waitForExistence(timeout: Journey.patience), "the group Google Cloud")
    XCTAssertTrue(app.buttons["Add Analytics pipeline"].waitForExistence(timeout: Journey.patience), "its last example")
  }

  /// J175 step 2: an example fills an empty workspace as one change; undo empties it, redo fills it.
  func testAnEmptyWorkspaceIsFilledAndEmptiedAgainInOneStep() {
    launch()
    more("New workspace")
    let asked = app.alerts["New workspace"]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(asked.textFields.firstMatch.waitForKeys(), "the field has the cursor")
    asked.textFields.firstMatch.typeText("Shop")
    asked.buttons["Create"].tap()
    XCTAssertTrue(card("Customer").waitForNonExistence(timeout: Journey.patience), "empty")
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
    examples()
    XCTAssertTrue(app.staticTexts["Whole sets of diagrams to build on. The one you add fills this workspace; Undo takes it back."].exists, "said for an empty workspace")
    let bookshop = app.buttons["Add Bookshop"]
    XCTAssertTrue(bookshop.waitForExistence(timeout: Journey.patience))
    bookshop.tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience), "the bookshop came in")
    undo.tap()
    XCTAssertTrue(card("Customer").waitForNonExistence(timeout: Journey.patience), "one undo empties it")
    app.buttons.matching(identifier: "Redo").firstMatch.tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience), "redo fills it again")
  }

  /// On a flow an example is refused in the core's words, on a card, and nothing changes.
  func testOnAFlowTheCoreSaysWhyNot() {
    launch()
    viewItem("Shop API: Checkout")
    XCTAssertTrue(card("Basket").waitForExistence(timeout: Journey.patience))
    examples()
    let bookshop = app.buttons["Add Bookshop"]
    XCTAssertTrue(bookshop.waitForExistence(timeout: Journey.patience))
    bookshop.tap()
    let refused = app.staticTexts["An example goes onto a diagram of boxes: a flow shows its steps. Open another view and add it there."]
    XCTAssertTrue(refused.waitForExistence(timeout: Journey.patience), "the core's words, on a card")
    XCTAssertTrue(refused.isHittable, "on the screen: \(refused.frame)")
    keep("refused")
    XCTAssertFalse(undo.isEnabled, "nothing changed")
  }

  /// "Examples" under More's "Import"; where the bar is narrow the system's own overflow menu is
  /// "More", and the app's is an item in it.
  func examples() {
    more("Import")
    let item = app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Examples")).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "Examples under Import")
    item.tap()
    XCTAssertTrue(app.navigationBars["Examples"].waitForExistence(timeout: Journey.patience), "the catalogue's sheet")
  }

  func more(_ item: String) {
    app.buttons["More"].tap()
    let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", [item, "More"])).firstMatch
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience), "\(item) or More in the menu")
    if found.label == "More" {
      found.tap()
      XCTAssertTrue(app.collectionViews.buttons[item].waitForExistence(timeout: Journey.patience), "\(item) under More")
    }
    app.collectionViews.buttons[item].tap()
  }

  /// A view picked under View, by its words: in the bar, or under "More" where the bar is compact.
  func viewItem(_ label: String) {
    let inBar = app.buttons["View"]
    if inBar.exists, inBar.isHittable {
      inBar.tap()
    } else {
      more("View")
    }
    let item = app.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "\(label) under View")
    item.tap()
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
