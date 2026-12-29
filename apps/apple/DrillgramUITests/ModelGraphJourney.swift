import XCTest

/// "Model graph" (J98): the whole model as a graph under View, read-only, laid out by the core. A
/// press on a node keeps it and its neighbours clear; "Open on its diagram" opens the box where it
/// stands, selected.
@MainActor final class ModelGraphJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func node(_ name: String) -> XCUIElement { app.descendants(matching: .any)["node: \(name)"] }

  func testABoxOfTheGraphOpensOnItsDiagram() {
    app.buttons["View"].tap()
    app.buttons["Model graph"].tap()
    XCTAssertTrue(app.navigationBars["Model graph"].waitForExistence(timeout: Journey.patience))
    let api = node("Shop API")
    XCTAssertTrue(api.waitForExistence(timeout: Journey.patience), "laid out: every box a node")
    XCTAssertTrue(node("Customer").exists && node("Web Shop").exists)
    api.tap()
    XCTAssertTrue(api.waitForSelected(), "pressed: in focus")
    app.buttons["Open on its diagram"].tap()
    XCTAssertTrue(app.navigationBars["Model graph"].waitForNonExistence(timeout: Journey.patience), "the graph closed")
    XCTAssertTrue(card("Shop API").waitForSelected(), "its card selected where it stands, inside Web Shop")
  }
}
