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

extension XCUIApplication {
  /// The app as every journey launches it: without animations (`-DrillgramStill`, which a debug
  /// build alone reads), as none checks a movement on its way, only where it ends. `moving: true`
  /// for one that does. `dark`: the app dark by its own style (`-DrillgramAppearance dark`, read
  /// by a debug build alone), the simulator's appearance left as it is: each switch of that writes
  /// some 250 MB of the simulator's posters that stay.
  static func journey(moving: Bool = false, dark: Bool = false) -> XCUIApplication {
    let app = XCUIApplication()
    if !moving { app.launchArguments += ["-DrillgramStill"] }
    if dark { app.launchArguments += ["-DrillgramAppearance", "dark"] }
    return app
  }
}
