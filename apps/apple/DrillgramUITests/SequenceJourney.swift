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
    XCTAssertTrue(field.waitForValue(["confirmed"]), "its text, to change: \(String(describing: field.value))")
    field.tap()
    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "confirmed".count) + "refused")
    app.buttons["Save message"].tap()
    XCTAssertTrue(text("1. refused").waitForExistence(timeout: Journey.patience), "changed")
  }

  /// A line drawn from a lifeline's handle onto another (J194) asks the message between them: the
  /// form of "Add message" opens with those two ends, as the web's does.
  func testALineDrawnBetweenLifelinesAsksTheMessage() {
    newSequence("Checkout")
    addBox("Buyer")
    addBox("Shop")
    card("Shop").tap()
    XCTAssertTrue(app.navigationBars["Box"].waitForExistence(timeout: Journey.patience) || UIDevice.current.userInterfaceIdiom == .phone)
    let handle = card("Shop").coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
    handle.press(forDuration: 0.2, thenDragTo: card("Buyer").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)))
    XCTAssertTrue(app.navigationBars["Add message"].waitForExistence(timeout: Journey.patience), "the message's form")
    XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'From' AND label CONTAINS 'Shop'")).firstMatch.exists, "from Shop")
    XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'To' AND label CONTAINS 'Buyer'")).firstMatch.exists, "to Buyer")
    let field = app.textFields["Message text"]
    field.tap()
    field.typeText("pay()")
    app.buttons["Add message"].tap()
    XCTAssertTrue(text("1. pay()").waitForExistence(timeout: Journey.patience), "listed")
    XCTAssertTrue(text("Shop → Buyer · Synchronous call").exists, "between the two")
  }

  /// A combined fragment (J107): "Add fragment…" asks its operator, for an alt operands each a
  /// guard and its messages ("Add operand" for one more); listed as "alt [paid] [else]", its guards
  /// edited, deleted, and undo brings it back.
  func testAFragmentIsAddedEditedAndDeleted() {
    newSequence("Checkout")
    addBox("Buyer")
    addBox("Shop")
    if UIDevice.current.userInterfaceIdiom == .phone {
      card("Shop").coordinate(withNormalizedOffset: CGVector(dx: 2.5, dy: 0.5)).tap()
      XCTAssertTrue(app.staticTexts["selection"].waitForLabel("Nothing selected"))
    }
    addMessage("placeOrder()")
    XCTAssertTrue(text("1. placeOrder()").waitForExistence(timeout: Journey.patience))
    addMessage("confirmed", kind: "Reply", from: "Shop", to: "Buyer")
    XCTAssertTrue(text("2. confirmed").waitForExistence(timeout: Journey.patience))
    app.buttons["Add fragment…"].tap()
    XCTAssertTrue(app.navigationBars["Add fragment"].waitForExistence(timeout: Journey.patience), "its form")
    XCTAssertTrue(text("alt: one of its operands happens, the one whose guard holds").exists, "the operator's help, the core's")
    type("paid", into: "Guard 1")
    app.switches["operand 1: 1. placeOrder()"].switches.firstMatch.tap()
    app.buttons["Add operand"].tap()
    type("else", into: "Guard 2")
    app.switches["operand 2: 2. confirmed"].switches.firstMatch.tap()
    app.buttons["Add fragment"].tap()
    XCTAssertTrue(text("alt [paid] [else]").waitForExistence(timeout: Journey.patience), "listed")
    XCTAssertTrue(saidLast(app, #"Added the alt fragment to the sequence diagram "Checkout""#), lastSaid(app))
    keep("fragment")
    app.buttons["Edit fragment alt"].tap()
    XCTAssertTrue(app.navigationBars["Edit fragment alt"].waitForExistence(timeout: Journey.patience))
    let guard1 = app.textFields["Guard 1"]
    guard1.tap()
    guard1.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "paid".count) + "card")
    app.buttons["Save fragment"].tap()
    XCTAssertTrue(text("alt [card] [else]").waitForExistence(timeout: Journey.patience), "its guards edited")
    app.buttons["Delete fragment alt"].tap()
    XCTAssertTrue(text("alt [card] [else]").waitForNonExistence(timeout: Journey.patience), "deleted")
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    XCTAssertTrue(text("alt [card] [else]").waitForExistence(timeout: Journey.patience), "one undo brings it back")
  }

  func type(_ words: String, into field: String) {
    let element = app.textFields[field]
    XCTAssertTrue(element.waitForExistence(timeout: Journey.patience), field)
    element.tap()
    element.typeText(words)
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
      // "OverflowBarButtonItem" on iOS 26, "TopOverflowBarButtonItem" on 27.
      app.buttons.matching(NSPredicate(format: "identifier IN %@", ["TopOverflowBarButtonItem", "OverflowBarButtonItem"])).firstMatch.tap()
      let item = app.collectionViews.buttons.matching(NSPredicate(format: "identifier == 'Add' OR label == 'Add'")).firstMatch
      XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "+ in the overflow menu")
      item.tap()
    }
    // UML's shapes first on a sequence diagram, Basic's Box below them.
    let box = Journey.shape("Box", in: app)
    XCTAssertTrue(box.waitForExistence(timeout: Journey.patience), "Box among what + adds")
    XCTAssertTrue(Journey.scrolledTo(box, in: app.collectionViews.firstMatch, swipes: 15), "in sight")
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
