import XCTest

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
