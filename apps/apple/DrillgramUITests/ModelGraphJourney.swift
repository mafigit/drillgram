import XCTest

/// "Model graph" (J98): the whole model as a graph under View, read-only, laid out by the core. A
/// press on a node keeps it and its neighbours clear; "Open on its diagram" opens the box where it
/// stands, selected.
@MainActor final class ModelGraphJourney: XCTestCase {
  let app = XCUIApplication.journey()

  let shared = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)

  override func setUp() async throws {
    continueAfterFailure = false
    app.launchEnvironment["DRILLGRAM_SHARED_FILE"] = shared.path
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

  /// The graph exported as `format` (J98), through the share sheet: the file's bytes.
  func exported(_ format: String) throws -> Data {
    app.buttons["View"].tap()
    app.buttons["Model graph"].tap()
    XCTAssertTrue(node("Web Shop").waitForExistence(timeout: Journey.patience), "laid out")
    app.buttons["Export"].tap()
    let item = app.buttons[format]
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), format)
    item.tap()
    XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: Journey.patience), "the share sheet")
    return try Data(contentsOf: shared)
  }

  /// SVG as the core draws it, with the places shown.
  func testTheGraphIsExportedAsSVG() throws {
    XCTAssertTrue(String(decoding: try exported("SVG"), as: UTF8.self).hasPrefix("<svg"), "an SVG")
  }

  /// PNG, the app's own picture of the graph.
  func testTheGraphIsExportedAsPNG() throws {
    XCTAssertEqual(Array(try exported("PNG").prefix(4)), [0x89, 0x50, 0x4E, 0x47], "a PNG")
  }

  /// JSON for a graph database.
  func testTheGraphIsExportedAsJSON() throws {
    XCTAssertNotNil((try? JSONSerialization.jsonObject(with: try exported("JSON"))) as? [String: Any], "JSON")
  }

  /// The PNG shows all of the graph alike, on white, whatever the sheet shows: the same picture with a
  /// node in focus, zoomed in and with the app dark.
  func testThePNGIsTheSameInFocusZoomedAndInTheDark() throws {
    let plain = try exported("PNG")
    app.terminate()
    app.launchArguments += ["-DrillgramAppearance", "dark"]
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["View"].tap()
    app.buttons["Model graph"].tap()
    let shop = node("Web Shop")
    XCTAssertTrue(shop.waitForExistence(timeout: Journey.patience))
    shop.tap()
    XCTAssertTrue(shop.waitForSelected(), "in focus")
    app.descendants(matching: .any)["model graph"].pinch(withScale: 2, velocity: 2)
    app.buttons["Export"].tap()
    app.buttons["PNG"].tap()
    XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: Journey.patience), "the share sheet")
    XCTAssertEqual(try Data(contentsOf: shared), plain, "the same picture")
  }
}
