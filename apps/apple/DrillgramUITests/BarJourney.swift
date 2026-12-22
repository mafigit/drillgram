import XCTest

/// The bar (#105, stage 4.2): every control in it is there to press, upright and on its side, and
/// none hides another.
@MainActor final class BarJourney: XCTestCase {
  let app = XCUIApplication()

  override func setUp() async throws {
    continueAfterFailure = false
    XCUIDevice.shared.orientation = .portrait
    app.launch()
  }

  override func tearDown() async throws {
    XCUIDevice.shared.orientation = .portrait
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  let controls = ["Search", "View", "Share", "More", "Open", "Fit", "Tags", "Key"]

  func expectEveryControl(_ shot: String) {
    let frames = controls.map { name -> CGRect in
      let control = app.buttons[name]
      XCTAssertTrue(control.exists, "\(name) is in the bar")
      XCTAssertTrue(control.isHittable, "\(name) can be pressed")
      return control.frame
    }
    for (i, a) in frames.enumerated() { for b in frames[(i + 1)...] { XCTAssertFalse(a.intersects(b), "\(a) and \(b) overlap") } }
    XCTAssertTrue(app.buttons["crumb: Overview"].isHittable)
    keep(shot)
  }

  func testEveryControlIsThereUpright() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    expectEveryControl("upright")
  }

  func testEveryControlIsThereOnItsSide() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    XCUIDevice.shared.orientation = .landscapeLeft
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 5))
    expectEveryControl("on its side")
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
