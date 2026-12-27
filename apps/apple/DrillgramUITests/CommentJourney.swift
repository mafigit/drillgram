import XCTest

/// Comments on the diagram (J17): "Comment" in the bar, then a tap where it goes, on a card or on
/// the canvas; the name is asked with the first comment only. A comment is a pin with the first
/// letter of its author's name; one on a card goes where the card goes. Opened, a pin shows its
/// comments and takes a reply; resolved it leaves the canvas for "Comments" under More, where it is
/// reopened; deleted it is gone. No comment is a change of the diagram, and a locked workspace
/// still takes them. What they are and where their pins stand is the core's (`session_editor`).
@MainActor final class CommentJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func pin(_ label: String) -> XCUIElement { app.buttons.matching(NSPredicate(format: "identifier == 'comment pin' AND label == %@", label)).firstMatch }
  var field: XCUIElement { app.textViews["Comment"].exists ? app.textViews["Comment"] : app.textFields["Comment"] }

  /// "Comment", then a tap where it goes, and the comment written; the name where it is asked.
  func comment(tapping place: () -> Void, _ text: String, name: String? = nil) {
    // In the bar, or under More where the bar is compact (the phone).
    let inBar = app.buttons["Comment"]
    if inBar.exists, inBar.isHittable { inBar.tap() } else { more("Comment") }
    XCTAssertTrue(app.staticTexts["Tap where the comment goes"].waitForExistence(timeout: Journey.patience), "placing")
    place()
    XCTAssertTrue(app.navigationBars["New comment"].waitForExistence(timeout: Journey.patience), "its form")
    if let name {
      let asked = app.textFields["Your name"]
      XCTAssertTrue(asked.exists, "the name asked with the first comment")
      asked.tap()
      asked.typeText(name)
    } else {
      XCTAssertFalse(app.textFields["Your name"].exists, "asked once only")
    }
    field.tap()
    field.typeText(text)
    app.buttons["Post"].tap()
  }

  func testACommentOnACardIsAPinThatGoesWhereTheCardGoes() {
    comment(tapping: { card("Web Shop").tap() }, "Who owns this?", name: "Ada")
    let ada = pin("Comment by Ada: Who owns this?")
    XCTAssertTrue(ada.waitForExistence(timeout: Journey.patience), "a pin, taken while locked")
    keep("pin")
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    XCTAssertFalse(app.buttons.matching(identifier: "Undo").firstMatch.isEnabled, "no change of the diagram")
    // Selected first: a finger on a card not selected pans the canvas. Clear of its pin, which
    // stands over the card's middle, where the comment was placed.
    let shop = card("Web Shop").coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.8))
    shop.tap()
    XCTAssertTrue(app.staticTexts["selection"].waitForLabel("Selected: Web Shop"))
    let was = ada.frame
    shop.press(forDuration: 0.3, thenDragTo: shop.withOffset(CGVector(dx: 120, dy: 0)), withVelocity: .slow, thenHoldForDuration: 0.2)
    let moved = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { ada.frame.minX > was.minX + 40 } }, object: nil)
    XCTAssertEqual(XCTWaiter().wait(for: [moved], timeout: Journey.patience), .completed, "where the card goes: \(was) to \(ada.frame)")
  }

  /// A comment not taken (`-DrillgramRefuseComments started`, a debug build alone reads it: the
  /// core refuses none the form can send) keeps its text and says why at the field; the form stays.
  func testACommentNotTakenKeepsItsText() {
    app.terminate()
    app.launchArguments += ["-DrillgramRefuseComments", "started"]
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    comment(tapping: { card("Web Shop").tap() }, "Who owns this?", name: "Ada")
    XCTAssertTrue(app.staticTexts["comment problem"].waitForExistence(timeout: Journey.patience), "said at the field")
    XCTAssertTrue(app.navigationBars["New comment"].exists, "the form stays")
    XCTAssertEqual(field.value as? String, "Who owns this?", "its text kept")
    keep("comment not taken")
  }

  /// A reply not taken keeps its text in the field and says why under it.
  func testAReplyNotTakenKeepsItsText() {
    app.terminate()
    app.launchArguments += ["-DrillgramRefuseComments", "replied"]
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    comment(tapping: { card("Web Shop").tap() }, "Who owns this?", name: "Ada")
    let ada = pin("Comment by Ada: Who owns this?")
    XCTAssertTrue(ada.waitForExistence(timeout: Journey.patience))
    ada.tap()
    let reply = app.textFields["Reply"]
    XCTAssertTrue(reply.waitForExistence(timeout: Journey.patience))
    reply.tap()
    reply.typeText("The shop team.\n")
    XCTAssertTrue(app.staticTexts["reply problem"].waitForExistence(timeout: Journey.patience), "said under the field")
    XCTAssertEqual(reply.value as? String, "The shop team.", "its text kept")
    XCTAssertFalse(app.staticTexts["The shop team."].exists, "not in the thread")
  }

  /// A pin says where it is, for VoiceOver: on its card, or on the canvas; and how many comments it
  /// holds once there is a reply.
  func testAPinSaysWhereItIs() {
    comment(tapping: { card("Web Shop").tap() }, "Who owns this?", name: "Ada")
    let onCard = pin("Comment by Ada: Who owns this?")
    XCTAssertTrue(onCard.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(onCard.value as? String, "On Web Shop")
    comment(tapping: { app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.75)).tap() }, "Is payment missing?")
    let onCanvas = pin("Comment by Ada: Is payment missing?")
    XCTAssertTrue(onCanvas.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(onCanvas.value as? String, "On the canvas")
    onCard.tap()
    let reply = app.textFields["Reply"]
    XCTAssertTrue(reply.waitForExistence(timeout: Journey.patience))
    reply.tap()
    reply.typeText("The shop team.\n")
    XCTAssertTrue(app.staticTexts["The shop team."].waitForExistence(timeout: Journey.patience))
    app.buttons["Done"].tap()
    let counted = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == '2 comments, on Web Shop'"), object: onCard)
    XCTAssertEqual(XCTWaiter().wait(for: [counted], timeout: Journey.patience), .completed, "said: \(String(describing: onCard.value))")
  }

  func testAThreadIsRepliedResolvedReopenedAndDeleted() {
    let empty = app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.75))
    comment(tapping: { empty.tap() }, "Is payment missing?", name: "Ada")
    let first = pin("Comment by Ada: Is payment missing?")
    XCTAssertTrue(first.waitForExistence(timeout: Journey.patience))
    comment(tapping: { card("Customer").tap() }, "Who owns this?")
    XCTAssertTrue(pin("Comment by Ada: Who owns this?").waitForExistence(timeout: Journey.patience))
    first.tap()
    XCTAssertTrue(app.staticTexts["Is payment missing?"].waitForExistence(timeout: Journey.patience), "its comments")
    XCTAssertTrue(app.staticTexts["Ada"].exists, "with its author")
    let reply = app.textFields["Reply"]
    reply.tap()
    reply.typeText("Not yet.\n")
    XCTAssertTrue(app.staticTexts["Not yet."].waitForExistence(timeout: Journey.patience), "a reply")
    keep("thread")
    app.buttons["Resolve"].tap()
    XCTAssertTrue(first.waitForNonExistence(timeout: Journey.patience), "resolved, off the canvas")
    more("Comments")
    XCTAssertTrue(app.staticTexts["Resolved"].waitForExistence(timeout: Journey.patience))
    app.buttons["Reopen \"Is payment missing?\""].tap()
    app.buttons["Done"].tap()
    XCTAssertTrue(first.waitForExistence(timeout: Journey.patience), "reopened, on the canvas again")
    first.tap()
    // The thread's own: the bar has a "Delete" of the selection.
    XCTAssertTrue(app.buttons["Delete comment"].waitForExistence(timeout: Journey.patience))
    app.buttons["Delete comment"].tap()
    XCTAssertTrue(first.waitForNonExistence(timeout: Journey.patience), "deleted")
    XCTAssertTrue(pin("Comment by Ada: Who owns this?").exists, "the other stays")
  }

  /// An item of "More". Where the bar is narrow the system's own overflow menu is "More", and the
  /// app's is an item in it.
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

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
