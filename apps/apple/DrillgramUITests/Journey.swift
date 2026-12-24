import XCTest

extension XCUIApplication {
  /// The app as every journey launches it: without animations (`-DrillgramStill`, which a debug
  /// build alone reads), as none checks a movement on its way, only where it ends. `moving: true`
  /// for one that does.
  static func journey(moving: Bool = false) -> XCUIApplication {
    let app = XCUIApplication()
    if !moving { app.launchArguments += ["-DrillgramStill"] }
    return app
  }
}
