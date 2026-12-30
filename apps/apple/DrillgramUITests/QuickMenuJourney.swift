import XCTest

/// The quick menu (J34): a long press on the canvas between the cards, or on a card, opens what the
/// core offers there (`quickMenu`): on the canvas the shapes picked last, the plain box where there
/// are none, "Add existing object"; on a card Edit, Icons, Connect to… and Delete.
@MainActor final class QuickMenuJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func item(_ says: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", says)).firstMatch }

  /// A long press on the paper between "Customer" and "Support Agent", on no card.
  func pressBetweenTheCards() {
    let left = card("Customer").frame, right = card("Support Agent").frame
    let between = CGVector(dx: (left.maxX + right.minX) / 2, dy: left.midY)
    app.windows.firstMatch.coordinate(withNormalizedOffset: .zero).withOffset(between).press(forDuration: 1.2)
  }

  func testTheCanvasOffersTheBoxWhichIsAddedThere() {
    pressBetweenTheCards()
    let box = item("Add box")
    XCTAssertTrue(box.waitForExistence(timeout: Journey.patience), "the plain box, nothing picked yet")
    XCTAssertTrue(item("Add existing object").exists)
    box.tap()
    XCTAssertTrue(card("Box").waitForExistence(timeout: Journey.patience), "added")
    let name = app.textFields["Name"]
    XCTAssertTrue(name.waitForKeys(), "its name takes the keys")
    name.typeText("Online Shop\n")
    XCTAssertTrue(card("Online Shop").waitForExistence(timeout: Journey.patience))
  }

  /// A shape picked under "+" is what the canvas's quick menu offers first.
  func testAShapePickedInPlusIsOfferedFirst() {
    app.buttons["Add"].tap()
    let person = Journey.shape("Person", in: app)
    XCTAssertTrue(person.waitForExistence(timeout: Journey.patience))
    person.tap()
    XCTAssertTrue(card("Person").waitForExistence(timeout: Journey.patience))
    app.textFields["Name"].typeText("\n")
    pressBetweenTheCards()
    XCTAssertTrue(item("Add person").waitForExistence(timeout: Journey.patience), "the shape picked last")
  }

  func testACardsQuickMenuDeletesIt() {
    card("Ad Network").press(forDuration: 1.2)
    let delete = item("Delete")
    XCTAssertTrue(delete.waitForExistence(timeout: Journey.patience), "its quick menu")
    XCTAssertTrue(item("Connect to…").exists && item("Edit").exists)
    delete.tap()
    XCTAssertTrue(card("Ad Network").waitForNonExistence(timeout: Journey.patience), "deleted")
  }
}
