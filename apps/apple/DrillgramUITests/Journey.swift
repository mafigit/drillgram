import XCTest

enum Journey {
  /// How long a journey waits for what it expects to come true. Such a wait ends as soon as that
  /// holds, so a green run is no slower; GitHub's Macs stall for seconds at a time (one element's
  /// snapshot took 8 s there), and a deadline of 5 s spoke of the machine, not the app.
  static let patience: TimeInterval = 30
}

extension XCUIElement {
  /// Until this field has the keys: typed into before that, XCUITest fails ("Neither element nor
  /// any descendant has keyboard focus"). A field of lines does not say so; it is left out.
  func waitForKeys() -> Bool {
    let focused = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hasKeyboardFocus == true"), object: self)
    return XCTWaiter().wait(for: [focused], timeout: Journey.patience) == .completed
  }
}

extension XCTestCase {
  /// Why a key did not come through, for a journey that presses keys and launched the app with
  /// `-DrillgramKeysReport` (a debug build alone reads it): what holds the keys, whether the window
  /// is the key one, which keys reached the canvas and when after the launch, whether Search can be
  /// pressed, the tree of elements and the screen.
  func attachKeys(_ app: XCUIApplication, _ said: String) {
    let report = app.descendants(matching: .any)["keys report"]
    let search = app.buttons["Search"]
    let lines = [report.exists ? report.label : "no keys report", search.exists ? "Search in the bar, enabled: \(search.isEnabled)" : "no Search in the bar"]
    let text = XCTAttachment(string: lines.joined(separator: "\n") + "\n\n" + app.debugDescription)
    text.name = "keys: \(said)"
    text.lifetime = .keepAlways
    add(text)
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = "keys: \(said)"
    shot.lifetime = .keepAlways
    add(shot)
  }

  /// Until the keys report says the canvas holds the keys.
  func canvasHoldsKeys(_ app: XCUIApplication) -> Bool {
    let report = app.descendants(matching: .any)["keys report"]
    let held = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label BEGINSWITH 'first responder: CanvasView'"), object: report)
    return XCTWaiter().wait(for: [held], timeout: Journey.patience) == .completed
  }
}

extension XCUIElement {
  /// A key pressed while the modifier is held down as a key of its own, as a person holds Shift or
  /// Command: on GitHub's Macs (Xcode 26.6, iPadOS 26.5) a modifier given only with the key
  /// (`typeKey(_:modifierFlags:)`) reached the app without it, ⌘K as a plain "k".
  func typeKey(_ key: String, holding modifier: KeyModifierFlags) {
    // XCTest runs the block at once, on this thread: it is never sent anywhere.
    nonisolated(unsafe) let element = self
    XCUIElement.perform(withKeyModifiers: modifier) { @Sendable in
      MainActor.assumeIsolated { element.typeKey(key, modifierFlags: []) }
    }
  }
}

extension XCUIApplication {
  /// The app as every journey launches it: without animations (`-DrillgramStill`, which a debug
  /// build alone reads), as none checks a movement on its way, only where it ends. `moving: true`
  /// for one that does. `dark`: the app dark by its own style (`-DrillgramAppearance dark`, read
  /// by a debug build alone), the simulator's appearance left as it is: each switch of that writes
  /// some 250 MB of the simulator's posters that stay.
  /// Each starts with the example (`-DrillgramForgetKept`): what the app kept of a workspace in no
  /// file at the end of another is forgotten.
  static func journey(moving: Bool = false, dark: Bool = false) -> XCUIApplication {
    _ = TouchesOnFailure.watching
    let app = XCUIApplication()
    app.launchArguments += ["-DrillgramForgetKept", "-DrillgramTouchesReport"]
    if !moving { app.launchArguments += ["-DrillgramStill"] }
    if dark { app.launchArguments += ["-DrillgramAppearance", "dark"] }
    return app
  }
}

/// A failed journey takes the app's touches report with it (`-DrillgramTouchesReport`, which
/// every journey's launch gives): the taps that reached the window, their phases and who took them.
@MainActor final class TouchesOnFailure: NSObject, @preconcurrency XCTestObservation {
  static let watching: Void = XCTestObservationCenter.shared.addTestObserver(TouchesOnFailure())

  func testCase(_ testCase: XCTestCase, didRecord issue: XCTIssue) {
    let app = XCUIApplication()
    guard app.state == .runningForeground else { return }
    let report = app.descendants(matching: .any)["touches report"]
    guard report.exists else { return }
    let text = XCTAttachment(string: report.label)
    text.name = "touches"
    text.lifetime = .keepAlways
    testCase.add(text)
  }
}
