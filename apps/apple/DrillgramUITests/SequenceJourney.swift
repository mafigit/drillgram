import XCTest

/// The messages of a sequence diagram (J107): beside the canvas its panel lists them in the web's
/// words ("1. placeOrder()", "Buyer → Shop · Synchronous call"); "Add message…" asks From, To, its
/// kind and its text; a message is edited, moved and deleted, each one change that undo takes back.
/// What the panel offers is the core's (`session_editor`'s `interaction`).
@MainActor final class SequenceJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func text(_ words: String) -> XCUIElement { app.staticTexts.matching(NSPredicate(format: "label == %@", words)).firstMatch }

  func testMessagesAreAddedChangedMovedAndDeleted() {
    newSequence("Checkout")
    XCTAssertTrue(text("No lifelines yet. Add a box to this diagram: each box is a lifeline.").waitForExistence(timeout: Journey.patience))
    addBox("Buyer")
    addBox("Shop")
    // Nothing selected where the box's sheet lies over the panel (the phone): a tap beside the box.
    // The iPad's inspector is a column beside them, its bar called "Box" too.
    if UIDevice.current.userInterfaceIdiom == .phone {
      card("Shop").coordinate(withNormalizedOffset: CGVector(dx: 2.5, dy: 0.5)).tap()
      XCTAssertTrue(app.staticTexts["selection"].waitForLabel("Nothing selected"))
    }
    addMessage("placeOrder()")
    XCTAssertTrue(text("1. placeOrder()").waitForExistence(timeout: Journey.patience), "listed")
    XCTAssertTrue(text("Buyer → Shop · Synchronous call").exists, "its ends and kind, in the web's words")
    XCTAssertTrue(saidLast(app, #"Added message 1 "placeOrder()" to the sequence diagram "Checkout""#), lastSaid(app))
    addMessage("confirmed", kind: "Reply", from: "Shop", to: "Buyer")
    XCTAssertTrue(text("2. confirmed").waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(text("Shop → Buyer · Reply").exists)
    keep("messages")
    app.buttons["Move message 2 up"].tap()
    XCTAssertTrue(text("1. confirmed").waitForExistence(timeout: Journey.patience), "earlier")
    app.buttons["Delete message 1"].tap()
    XCTAssertTrue(text("1. placeOrder()").waitForExistence(timeout: Journey.patience), "deleted")
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    XCTAssertTrue(text("1. confirmed").waitForExistence(timeout: Journey.patience), "one undo brings it back")
    app.buttons["Edit message 1"].tap()
    XCTAssertTrue(app.navigationBars["Edit message 1"].waitForExistence(timeout: Journey.patience), "its form")
    let field = app.textFields["Message text"]
    XCTAssertEqual(field.value as? String, "confirmed", "its text, to change")
    field.tap()
    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "confirmed".count) + "refused")
    app.buttons["Save message"].tap()
    XCTAssertTrue(text("1. refused").waitForExistence(timeout: Journey.patience), "changed")
  }

  /// "Add message…" under the messages: its form, From, To and the kind picked where given.
  func addMessage(_ words: String, kind: String? = nil, from: String? = nil, to: String? = nil) {
    app.buttons["Add message…"].tap()
    XCTAssertTrue(app.navigationBars["Add message"].waitForExistence(timeout: Journey.patience), "its form")
    for (picker, choice) in [("Kind", kind), ("From", from), ("To", to)] {
      guard let choice else { continue }
      pick(choice, in: picker)
    }
    let field = app.textFields["Message text"]
    field.tap()
    field.typeText(words)
    app.buttons["Add message"].tap()
  }

  /// A choice of a picker in a form: its menu opened, the choice by its words.
  func pick(_ choice: String, in picker: String) {
    let button = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", picker)).firstMatch
    XCTAssertTrue(button.waitForExistence(timeout: Journey.patience), picker)
    button.tap()
    let item = app.buttons.matching(NSPredicate(format: "label == %@", choice)).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "\(choice) in \(picker)")
    item.tap()
  }

  /// "New sequence diagram…" under View, Notation, UML: added and opened.
  func newSequence(_ title: String) {
    openViewMenu()
    let notation = app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Notation'")).firstMatch
    XCTAssertTrue(notation.waitForExistence(timeout: Journey.patience))
    notation.tap()
    let uml = app.collectionViews.buttons.matching(NSPredicate(format: "label == 'UML'")).firstMatch
    XCTAssertTrue(uml.waitForExistence(timeout: Journey.patience))
    uml.tap()
    let item = app.collectionViews.buttons.matching(NSPredicate(format: "label == %@", "New sequence diagram\u{2026}")).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience))
    item.tap()
    let field = app.textFields["Title"]
    XCTAssertTrue(field.waitForKeys())
    field.typeText(title)
    app.buttons["Add sequence diagram"].tap()
    XCTAssertTrue(saidLast(app, #"Added the sequence diagram "\#(title)""#), lastSaid(app))
  }

  /// "+" and Box; on the phone the system puts "+" in its own overflow menu where the trail's title
  /// leaves the bar no room for it.
  func addBox(_ name: String) {
    let add = app.buttons["Add"]
    if add.exists, add.isHittable {
      add.tap()
    } else {
      app.buttons["TopOverflowBarButtonItem"].tap()
      let item = app.collectionViews.buttons.matching(NSPredicate(format: "identifier == 'Add' OR label == 'Add'")).firstMatch
      XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "+ in the overflow menu")
      item.tap()
    }
    let box = app.buttons.matching(NSPredicate(format: "identifier == 'add: Box' OR label == 'Box'")).firstMatch
    XCTAssertTrue(box.waitForExistence(timeout: Journey.patience), "Box among what + adds")
    box.tap()
    let field = app.textFields["Name"]
    XCTAssertTrue(field.waitForKeys())
    field.typeText(name + "\n")
    XCTAssertTrue(card(name).waitForExistence(timeout: Journey.patience), name)
  }

  /// The menu View, in the bar or under More where the bar is narrow.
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

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
