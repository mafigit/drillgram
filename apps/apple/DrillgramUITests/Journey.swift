import XCTest

enum Journey {
  /// How long a journey waits for what it expects to come true. Such a wait ends as soon as that
  /// holds, so a green run is no slower; GitHub's Macs stall for seconds at a time (one element's
  /// snapshot took 8 s there), and a deadline of 5 s spoke of the machine, not the app.
  static let patience: TimeInterval = 30

  /// Whether this comes true in time: asked at once, then after 0.05 s, each pause half as long
  /// again up to half a second, so that a slow Mac is not kept busy with being asked. XCTest's own
  /// waits ask for the first time after a whole second, and then once a second, true at once or not:
  /// that was over a quarter of the journeys' time (2026-12-29).
  @MainActor static func until(within timeout: TimeInterval = patience, _ holds: () -> Bool) -> Bool {
    let end = Date(timeIntervalSinceNow: timeout)
    var pause = 0.05
    while !holds() {
      guard Date() < end else { return false }
      RunLoop.current.run(until: Date(timeIntervalSinceNow: pause))
      pause = min(pause * 1.5, 0.5)
    }
    return true
  }
}

/// What a journey waits for, as XCTNSPredicateExpectation takes it, for `Waiter`.
@MainActor struct Expected {
  let predicate: NSPredicate
  let object: Any?

  /// What is asked of an element that is not there is not so yet, as XCTest's own waits have it:
  /// reading its label would fail the journey at once. A label is read from a snapshot, which an
  /// element gone meanwhile only throws at; a value from the element, as a snapshot says none of a
  /// field that is empty.
  var met: Bool {
    guard let element = object as? XCUIElement else { return predicate.evaluate(with: object) }
    let asked = predicate.predicateFormat
    if asked.hasPrefix("exists ") { return predicate.evaluate(with: element) }
    guard element.exists else { return false }
    if ["value", "isHittable", "hasKeyboardFocus"].contains(where: asked.contains) { return predicate.evaluate(with: element) }
    guard let seen = try? element.snapshot() else { return false }
    return predicate.evaluate(with: seen)
  }
}

/// XCTWaiter for what is expected of the app, asked as `Journey.until` asks. Whether something
/// stands still stays with XCTest's own (XCTNSPredicateExpectation): that compares two looks, and
/// they must lie a second apart.
@MainActor struct Waiter {
  func wait(for expected: [Expected], timeout: TimeInterval) -> XCTWaiter.Result {
    Journey.until(within: timeout) { expected.allSatisfy(\.met) } ? .completed : .timedOut
  }
}

extension XCUIElement {
  /// XCTest's own by the same name, asked as `Journey.until` asks: a journey that calls it gets this.
  func waitForExistence(timeout: TimeInterval) -> Bool { Journey.until(within: timeout) { exists } }
  func waitForNonExistence(timeout: TimeInterval) -> Bool { Journey.until(within: timeout) { !exists } }

  /// XCTest's own by the same name, and then until the keyboard is back. XCUITest types as keys of
  /// a keyboard plugged in: the one on the screen goes with the first key and comes back about a
  /// second after the last, and a form slides down and up with it (70 points on the iPad,
  /// 2026-12-29), so a tap at once lands where its row was. A return ends most fields, and the
  /// keyboard with them: nothing is waited for then.
  /// Five keys at a time: on a busy Mac XCUITest loses what comes after the sixth to eighth key of
  /// one call, in the first typing after a launch ("Cart Ser" stays): 7 of 40 at once, 0 of 80 so.
  func typeText(_ text: String) {
    let keyboard = XCUIApplication().keyboards.firstMatch
    let shown = keyboard.exists
    var rest = Substring(text)
    while !rest.isEmpty {
      perform(NSSelectorFromString("typeText:"), with: String(rest.prefix(5)))
      rest = rest.dropFirst(5)
    }
    guard shown, !text.hasSuffix("\n") else { return }
    _ = Journey.until(within: 3) { keyboard.exists }
    var last: [CGRect] = []
    _ = Journey.until(within: 3) {
      let now = [self, keyboard].map { $0.exists ? $0.frame : .zero }
      defer { last = now }
      if now == last { return true }
      RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.2))
      return false
    }
  }
}

extension XCUIElement {
  /// Until this field's value is one of these, within the patience: XCUITest reads a value as it is
  /// at that moment, and a slow Mac shows the keys typed, or a form's text, some time later. An empty
  /// field's value is its prompt, given here by its words.
  func waitForValue(_ values: [String]) -> Bool {
    let element = self
    let shown = Expected(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { element.exists && values.contains(element.value as? String ?? "") } }, object: nil)
    return Waiter().wait(for: [shown], timeout: Journey.patience) == .completed
  }

  /// Until this field has the keys: typed into before that, XCUITest fails ("Neither element nor
  /// any descendant has keyboard focus"). A field of lines does not say so; it is left out.
  func waitForKeys() -> Bool {
    let focused = Expected(predicate: NSPredicate(format: "hasKeyboardFocus == true"), object: self)
    return Waiter().wait(for: [focused], timeout: Journey.patience) == .completed
  }
}

@MainActor extension XCTestCase {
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

  /// A key pressed once with its modifier held, as a person holds it, and whether `done` then says
  /// it did its work. Where not, the caller attaches the keys report (`attachKeys`): which keys
  /// reached the canvas, and with which modifiers.
  func press(_ key: String, holding modifier: XCUIElement.KeyModifierFlags, in app: XCUIApplication, until done: () -> Bool) -> Bool {
    app.typeKey(key, holding: modifier)
    return done()
  }

  /// Whether the app has said these words last (the "said report", which stays where the note over
  /// the canvas goes after a few seconds), within the patience. `prefix`: what they start with.
  func saidLast(_ app: XCUIApplication, _ words: String, prefix: Bool = false) -> Bool {
    let report = app.descendants(matching: .any)["said report"]
    let format = prefix ? "label BEGINSWITH %@" : "label == %@"
    let done = Expected(predicate: NSPredicate(format: format, words), object: report)
    return Waiter().wait(for: [done], timeout: Journey.patience) == .completed
  }

  /// Whether the app has said one of these last, within the patience.
  func saidLast(_ app: XCUIApplication, oneOf words: [String]) -> Bool {
    let report = app.descendants(matching: .any)["said report"]
    let done = Expected(predicate: NSPredicate(format: "label IN %@", words), object: report)
    return Waiter().wait(for: [done], timeout: Journey.patience) == .completed
  }

  /// What the app said last, for a failure's words.
  func lastSaid(_ app: XCUIApplication) -> String { app.descendants(matching: .any)["said report"].label }

  /// Until the keys report says the canvas holds the keys.
  func canvasHoldsKeys(_ app: XCUIApplication) -> Bool {
    let report = app.descendants(matching: .any)["keys report"]
    let held = Expected(predicate: NSPredicate(format: "label BEGINSWITH 'first responder: CanvasView'"), object: report)
    return Waiter().wait(for: [held], timeout: Journey.patience) == .completed
  }
}

extension XCUIElement {
  /// A key pressed while the modifier is held down as a key of its own, as a person holds Shift or
  /// Command: on GitHub's Macs (Xcode 26.6, iPadOS 26.5) a modifier given only with the key
  /// (`typeKey(_:modifierFlags:)`) reached the app without it, ⌘K as a plain "k".
  ///
  /// The first modified key of a launch is preceded by the modifier pressed and let go alone
  /// (`JourneyApp` marks each launch). On GitHub's Macs the first modified press of a launch came
  /// without its modifier, the later ones with it: in the Apple run of 6160be4c ⌘K in
  /// ReadThroughJourney and ⇧→ in MoveJourney (its first, long after the launch), each at the canvas
  /// bare; in the probe (probe/keys, 2026-12-27) the bare app in 4 of its 5 launches (read from the
  /// times, not from a mark on the press) and Drillgram in 1 of 2 (without the journeys' reports).
  /// The first launch of each of the probe's two jobs lost none, which nothing explains yet. This Mac
  /// never showed it, so only GitHub's run proves the mend.
  func typeKey(_ key: String, holding modifier: KeyModifierFlags) {
    // XCTest runs the block at once, on this thread: it is never sent anywhere.
    nonisolated(unsafe) let element = self
    if let app = self as? JourneyApp, !app.modifierPressed {
      app.modifierPressed = true
      XCUIElement.perform(withKeyModifiers: modifier) {}
    }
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
    let app = JourneyApp()
    app.launchArguments += ["-DrillgramForgetKept", "-DrillgramTouchesReport"]
    if !moving { app.launchArguments += ["-DrillgramStill"] }
    if dark { app.launchArguments += ["-DrillgramAppearance", "dark"] }
    return app
  }
}

/// The app as a journey launches it: each launch, a relaunch in the middle of a journey too, has
/// had no modifier pressed yet (`typeKey(_:holding:)`).
final class JourneyApp: XCUIApplication {
  var modifierPressed = false

  override func launch() {
    modifierPressed = false
    super.launch()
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
