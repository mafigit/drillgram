import XCTest

/// Focus on one object (J22): a tap on a card keeps it, its lines and the cards at their other ends
/// clear and steps the rest back, still readable; a tap on the empty canvas brings it all back.
@MainActor final class FocusJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  /// The darkest pixel of a card: its words, faded or not.
  func ink(_ name: String) throws -> Double {
    let shot = Pixels(app.screenshot().image)
    let darkest = try XCTUnwrap(shot.extreme(in: card(name).frame.insetBy(dx: 6, dy: 6), lightest: false), "\(name) has no pixels")
    return Pixels.luminance(darkest)
  }

  /// Waits until `holds` says yes of the card's ink, for the veil comes once the core answered.
  func waitForInk(_ name: String, _ holds: @escaping (Double) -> Bool) -> Bool {
    let met = NSPredicate { _, _ in MainActor.assumeIsolated { (try? self.ink(name)).map(holds) ?? false } }
    return XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: met, object: nil)], timeout: Journey.patience) == .completed
  }

  func testASelectedCardKeepsWhatItIsConnectedToClearAndStepsTheRestBack() throws {
    XCTAssertTrue(card("Support Agent").waitForExistence(timeout: Journey.patience))
    let (desk, network) = (try ink("Support Desk"), try ink("Ad Network"))
    card("Support Agent").tap()
    XCTAssertTrue(card("Support Agent").waitForSelected())
    XCTAssertTrue(waitForInk("Ad Network") { $0 > network + 0.1 }, "Ad Network stepped back: \(network) to \((try? self.ink("Ad Network")) ?? -1)")
    keep("Support Agent in focus")
    XCTAssertEqual(try ink("Support Desk"), desk, accuracy: 0.02, "Support Desk, at the other end of its line, clear")
    // The empty canvas in the diagram, above "Recommendations": nothing selected, all clear again.
    card("Recommendations").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: -1.5)).tap()
    XCTAssertTrue(waitForInk("Ad Network") { abs($0 - network) < 0.02 }, "Ad Network clear again: \((try? self.ink("Ad Network")) ?? -1)")
    XCTAssertFalse(card("Support Agent").isSelected)
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
