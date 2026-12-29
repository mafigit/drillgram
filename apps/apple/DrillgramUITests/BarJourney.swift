import XCTest

/// The bar (#105, stage 4.2): every control in it is there to press, upright and on its side, and
/// none hides another.
@MainActor final class BarJourney: XCTestCase {
  let app = XCUIApplication.journey()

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
    // At rest first: in the middle of a turn a control is there and not yet to be pressed (the
    // iPad Pro of iOS 26 turns slower than the mini).
    settled()
    let frames = controls.map { name -> CGRect in
      let control = app.buttons[name]
      XCTAssertTrue(control.exists, "\(name) is in the bar")
      XCTAssertTrue(control.isHittable, "\(name) can be pressed")
      return control.frame
    }
    for (i, a) in frames.enumerated() { for b in frames[(i + 1)...] { XCTAssertFalse(a.intersects(b), "\(a) and \(b) overlap") } }
    // Where the bar is narrow, the crumbs are a menu that says where one is, not only a chevron.
    let trail = app.buttons["Trail"]
    if trail.exists {
      XCTAssertTrue(trail.isHittable)
      XCTAssertEqual(trail.label, "Way back out, Overview")
      XCTAssertGreaterThan(trail.frame.width, 70, "the menu shows its label: \(trail.frame)")
    } else {
      XCTAssertTrue(app.buttons["crumb: Overview"].isHittable)
    }
    keep(shot)
  }

  /// Until two pictures of the screen in a row are the same: a rotation has ended.
  func settled() {
    var last = app.screenshot().pngRepresentation
    let still = expectation(for: NSPredicate { _, _ in
      MainActor.assumeIsolated {
        let now = self.app.screenshot().pngRepresentation
        defer { last = now }
        return now == last
      }
    }, evaluatedWith: nil)
    XCTAssertEqual(XCTWaiter().wait(for: [still], timeout: Journey.patience), .completed, "the screen came to rest")
  }

  /// Upright first, then turned once onto its side.
  func testEveryControlIsThereUprightAndOnItsSide() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    expectEveryControl("upright")
    XCUIDevice.shared.orientation = .landscapeLeft
    let across = NSPredicate { _, _ in MainActor.assumeIsolated { self.app.windows.firstMatch.frame.width > self.app.windows.firstMatch.frame.height } }
    XCTAssertEqual(Waiter().wait(for: [Expected(predicate: across, object: nil)], timeout: Journey.patience), .completed, "the app lies on its side")
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    expectEveryControl("on its side")
    // A view that was fitted, untouched since, is fitted again on its side: whole on the screen.
    let screen = app.windows.firstMatch.frame
    for name in ["Customer", "Warehouse Worker", "Sign-in Provider", "SMS Gateway"] {
      XCTAssertTrue(screen.contains(card(name).frame), "\(name) at \(card(name).frame) is on the screen \(screen)")
    }
  }

  func keep(_ name: String) {
    // The screen's own picture: the app's, taken on its side, came back drawn half across.
    let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
