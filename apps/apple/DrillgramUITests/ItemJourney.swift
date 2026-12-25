import XCTest

/// J107's fifth step on the iPad: a message of a sequence diagram dragged onto another row, one
/// change said in the history's words and undone in one step. Where it lands and what it shows
/// while held are the core's (`dragItem`, `dropItem`; ItemDragTests).
@MainActor final class ItemJourney: XCTestCase {
  let app = XCUIApplication.journey()

  /// The example with the sequence diagram "Checkout": "placeOrder()" from Customer to Web Shop,
  /// then "new" from Web Shop to Order Management.
  override func setUp() async throws {
    continueAfterFailure = false
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    let events = [
      #"{"type":"exampleLoaded","edition":2}"#,
      #"{"type":"interactionAdded","view":"landscape","name":"Checkout","lifelines":["Customer","WebShop","OrderManagement"]}"#,
      #"{"type":"messageAdded","view":"view-3","kind":"sync","from":"Customer","to":"WebShop","text":"placeOrder()"}"#,
      #"{"type":"messageAdded","view":"view-3","kind":"create","from":"WebShop","to":"OrderManagement","text":"new"}"#,
    ]
    let entries = events.enumerated().map { #"{"id":"e\#($0.offset + 1)","type":"change","at":"2026-12-24T10:0\#($0.offset):00.000Z","event":\#($0.element)}"# }
    try Data(#"{"format":"drillgram-workspace","version":1,"name":"Checkout","entries":[\#(entries.joined(separator: ","))]}"#.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = file.path
    app.launch()
    XCTAssertTrue(app.staticTexts["workspace"].wait(for: \.label, toEqual: "Checkout", timeout: Journey.patience))
  }

  func message(_ name: String) -> XCUIElement { app.descendants(matching: .any)["message: \(name)"] }
  var status: XCUIElement { app.staticTexts["change"] }

  func testAMessageDraggedOntoAnotherRowGoesThereInOneStep() {
    if !message("Customer to Web Shop: placeOrder()").waitForExistence(timeout: 3) {
      app.buttons["View"].tap()
      app.buttons["view: Overview: Checkout"].tap()
    }
    let first = message("Customer to Web Shop: placeOrder()"), second = message("Web Shop to Order Management: new")
    XCTAssertTrue(first.waitForExistence(timeout: Journey.patience), "the message has its element, read by its words")
    XCTAssertTrue(second.exists)
    XCTAssertLessThan(first.frame.midY, second.frame.midY, "placeOrder() first")
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    let start = first.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    start.press(forDuration: 0.3, thenDragTo: start.withOffset(CGVector(dx: 0, dy: second.frame.midY - first.frame.midY + 2)), withVelocity: .slow, thenHoldForDuration: 0.3)
    XCTAssertTrue(status.waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(status.label, #"Moved message 1 of the sequence diagram "Checkout" to 2"#)
    let moved = NSPredicate { _, _ in MainActor.assumeIsolated { first.frame.midY > second.frame.midY } }
    XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: moved, object: nil)], timeout: Journey.patience), .completed, "new first now")
    app.buttons["Undo"].tap()
    let back = NSPredicate { _, _ in MainActor.assumeIsolated { first.frame.midY < second.frame.midY } }
    XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: back, object: nil)], timeout: Journey.patience), .completed, "one step back")
  }
}
