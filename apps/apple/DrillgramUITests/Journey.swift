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

  /// A key pressed with its modifier held until `done` says it did its work. On GitHub's Macs the
  /// test tool now and then lost the modifier, however it was given: the keys report then shows
  /// the key at the canvas bare (`writes`, as the report writes the key alone: "k", not "⌘k").
  /// Only then is it pressed again, three presses at most, each said in the log; a key that came
  /// with its modifier, or not at all, and did nothing is the app's fault, and stays so.
  func press(_ key: String, holding modifier: XCUIElement.KeyModifierFlags, writes: String, in app: XCUIApplication, until done: () -> Bool) -> Bool {
    let report = app.descendants(matching: .any)["keys report"]
    for press in 1...3 {
      let before = keysAtCanvas(report).count
      app.typeKey(key, holding: modifier)
      if done() { return true }
      let came = Array(keysAtCanvas(report).dropFirst(before))
      guard press < 3, came.contains(where: { $0.hasPrefix(writes + " ") }) else { return false }
      XCTContext.runActivity(named: "Press \(press) reached the canvas without its modifier (\(came.joined(separator: ", "))): pressed again") { _ in }
    }
    return false
  }

  /// A button of the bar tapped until `done` says it did its work. On GitHub's Macs a tap on "Edit"
  /// 3 s after a drill-in began and ended on the bar's scroll pocket, no control named, while every
  /// other tap on a bar's button names its `_UIButtonBarButton`; here the bar stands still after a
  /// drill (2026-12-26, iOS 26.5). Only where the touches report shows that is it tapped again,
  /// three taps at most, each said in the log; a tap that reached the button and did nothing stays red.
  func tapBar(_ button: XCUIElement, in app: XCUIApplication, until done: () -> Bool) -> Bool {
    for tap in 1...3 {
      button.tap()
      if done() { return true }
      let touches = app.descendants(matching: .any)["touches report"].label
      let last = touches.range(of: "began", options: .backwards).map { String(touches[$0.lowerBound...]) } ?? ""
      let missed = !last.isEmpty && !last.contains("control")
      guard tap < 3, missed else { return false }
      XCTContext.runActivity(named: "Tap \(tap) on the bar reached no control (\(last)): tapped again") { _ in }
    }
    return false
  }

  /// Whether the app has said these words last (the "said report", which stays where the note over
  /// the canvas goes after a few seconds), within the patience. `prefix`: what they start with.
  func saidLast(_ app: XCUIApplication, _ words: String, prefix: Bool = false) -> Bool {
    let report = app.descendants(matching: .any)["said report"]
    let format = prefix ? "label BEGINSWITH %@" : "label == %@"
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: format, words), object: report)
    return XCTWaiter().wait(for: [done], timeout: Journey.patience) == .completed
  }

  /// Whether the app has said one of these last, within the patience.
  func saidLast(_ app: XCUIApplication, oneOf words: [String]) -> Bool {
    let report = app.descendants(matching: .any)["said report"]
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label IN %@", words), object: report)
    return XCTWaiter().wait(for: [done], timeout: Journey.patience) == .completed
  }

  /// What the app said last, for a failure's words.
  func lastSaid(_ app: XCUIApplication) -> String { app.descendants(matching: .any)["said report"].label }

  /// The keys the report says reached the canvas, in their order.
  func keysAtCanvas(_ report: XCUIElement) -> [String] {
    guard report.exists, let at = report.label.range(of: "keys at the canvas: ") else { return [] }
    let list = String(report.label[at.upperBound...])
    return list == "none" ? [] : list.components(separatedBy: ", ")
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
