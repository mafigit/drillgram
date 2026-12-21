import XCTest

/// The canvas in the theme of the system (light or dark), as the web's canvas follows it: a card on
/// the theme's card colour in its ink, switched live when the system's appearance changes.
@MainActor final class ThemeJourney: XCTestCase {
  let app = XCUIApplication()

  override func setUp() async throws {
    continueAfterFailure = false
    XCUIDevice.shared.appearance = .light
    app.launch()
  }

  override func tearDown() async throws {
    XCUIDevice.shared.appearance = .light
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  /// The card's paper at its left edge, half way down, and the lightest and darkest of its pixels.
  func look(of name: String) -> (paper: Pixels.RGB, lightest: Pixels.RGB, darkest: Pixels.RGB) {
    let shot = Pixels(app.screenshot().image)
    let frame = card(name).frame
    let inside = frame.insetBy(dx: 6, dy: 6)
    return (shot[CGPoint(x: frame.minX + 10, y: frame.midY)], shot.extreme(in: inside, lightest: true), shot.extreme(in: inside, lightest: false))
  }

  func testInTheDarkAppearanceACardIsDrawnInTheDarkTokensAtOnce() {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    let light = look(of: "Customer")
    XCTAssertTrue(light.paper.near(0xff, 0xff, 0xff), "the light card: \(light.paper)")
    XCTAssertTrue(light.darkest.near(0x0a, 0x0a, 0x0a, by: 14), "the light ink: \(light.darkest)")
    keep("light")
    XCUIDevice.shared.appearance = .dark
    // The dark theme's card (oklch(0.205 0 0)) and its ink (oklch(0.985 0 0)), redrawn without a new scene.
    let dark = expectation(for: NSPredicate { _, _ in MainActor.assumeIsolated { self.look(of: "Customer").paper.near(0x17, 0x17, 0x17) } }, evaluatedWith: nil)
    let waited = XCTWaiter().wait(for: [dark], timeout: 5)
    let seen = look(of: "Customer")
    if waited != .completed { keep("not dark") }
    // The bar is UIKit's (black in dark), not the canvas's: light, the app was never told the system is dark.
    let bar = Pixels(app.screenshot().image)[CGPoint(x: 5, y: 5)]
    XCTAssertTrue(bar.near(0, 0, 0, by: 24), "the system did not turn dark: the bar is \(bar), the card's paper \(seen.paper), XCUIDevice says \(XCUIDevice.shared.appearance == .dark ? "dark" : "not dark")")
    XCTAssertEqual(waited, .completed, "the bar turned dark (\(bar)), the card's paper did not: \(seen.paper)")
    XCTAssertTrue(seen.lightest.near(0xfa, 0xfa, 0xfa, by: 14), "the dark ink: \(seen.lightest)")
    XCTAssertTrue(card("Customer").exists)
    keep("dark")
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}

/// A screenshot's pixels, read by points of the screen.
struct Pixels {
  struct RGB: CustomStringConvertible {
    let r: Int, g: Int, b: Int
    func near(_ r: Int, _ g: Int, _ b: Int, by d: Int = 4) -> Bool { abs(self.r - r) <= d && abs(self.g - g) <= d && abs(self.b - b) <= d }
    var description: String { String(format: "#%02x%02x%02x", r, g, b) }
  }

  let bytes: [UInt8]
  let width: Int, height: Int
  let scale: CGFloat

  init(_ image: UIImage) {
    let cg = image.cgImage!
    width = cg.width; height = cg.height; scale = image.scale
    var bytes = [UInt8](repeating: 0, count: width * height * 4)
    let ctx = CGContext(data: &bytes, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.draw(cg, in: CGRect(x: 0, y: 0, width: width, height: height))
    self.bytes = bytes
  }

  subscript(_ p: CGPoint) -> RGB {
    let x = min(width - 1, max(0, Int(p.x * scale))), y = min(height - 1, max(0, Int(p.y * scale)))
    let i = (y * width + x) * 4
    return RGB(r: Int(bytes[i]), g: Int(bytes[i + 1]), b: Int(bytes[i + 2]))
  }

  /// Every pixel of a box of the screen, as colours.
  func all(in box: CGRect) -> [RGB] {
    var found: [RGB] = []
    var y = box.minY
    while y < box.maxY {
      var x = box.minX
      while x < box.maxX { found.append(self[CGPoint(x: x, y: y)]); x += 1 / scale }
      y += 1 / scale
    }
    return found
  }

  func extreme(in box: CGRect, lightest: Bool) -> RGB {
    let sum = { (c: RGB) in c.r + c.g + c.b }
    let all = all(in: box)
    return (lightest ? all.max { sum($0) < sum($1) } : all.min { sum($0) < sum($1) })!
  }
}
