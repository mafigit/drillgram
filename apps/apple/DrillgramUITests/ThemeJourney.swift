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

  typealias Look = (paper: Pixels.RGB, lightest: Pixels.RGB, darkest: Pixels.RGB)

  /// The card's paper at its left edge, half way down, and the lightest and darkest of its pixels;
  /// nil while the card is not there or has no frame of the screen (it had none once, mid-redraw).
  func look(of name: String) -> Look? {
    let card = card(name)
    guard card.exists else { return nil }
    let shot = Pixels(app.screenshot().image)
    let frame = card.frame
    let inside = frame.insetBy(dx: 6, dy: 6)
    guard let paper = shot[CGPoint(x: frame.minX + 10, y: frame.midY)],
          let lightest = shot.extreme(in: inside, lightest: true), let darkest = shot.extreme(in: inside, lightest: false) else { return nil }
    return (paper, lightest, darkest)
  }

  func said(_ look: Look?, _ part: (Look) -> Pixels.RGB) -> String { look.map { "\(part($0))" } ?? "no card with a frame" }

  func testInTheDarkAppearanceACardIsDrawnInTheDarkTokensAtOnce() throws {
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    let light = try XCTUnwrap(look(of: "Customer"), "the light card has no frame")
    XCTAssertTrue(light.paper.near(0xff, 0xff, 0xff), "the light card: \(light.paper)")
    XCTAssertTrue(light.darkest.near(0x0a, 0x0a, 0x0a, by: 14), "the light ink: \(light.darkest)")
    keep("light")
    XCUIDevice.shared.appearance = .dark
    // The dark theme's card (oklch(0.205 0 0)) and its ink (oklch(0.985 0 0)), redrawn without a new scene.
    let dark = expectation(for: NSPredicate { _, _ in MainActor.assumeIsolated { self.look(of: "Customer")?.paper.near(0x17, 0x17, 0x17) ?? false } }, evaluatedWith: nil)
    let waited = XCTWaiter().wait(for: [dark], timeout: 5)
    let seen = look(of: "Customer")
    if waited != .completed { keep("not dark") }
    // The bar is UIKit's (black in dark), not the canvas's: light, the app was never told the system is dark.
    let bar = try XCTUnwrap(Pixels(app.screenshot().image)[CGPoint(x: 5, y: 5)])
    XCTAssertTrue(bar.near(0, 0, 0, by: 24), "the system did not turn dark: the bar is \(bar), the card's paper \(said(seen) { $0.paper }), XCUIDevice says \(XCUIDevice.shared.appearance == .dark ? "dark" : "not dark")")
    XCTAssertEqual(waited, .completed, "the bar turned dark (\(bar)), the card's paper did not: \(said(seen) { $0.paper })")
    let darkCard = try XCTUnwrap(seen, "the dark card has no frame")
    XCTAssertTrue(darkCard.lightest.near(0xfa, 0xfa, 0xfa, by: 14), "the dark ink: \(darkCard.lightest)")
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

  /// nil for a point that is not finite or lies outside the picture.
  subscript(_ p: CGPoint) -> RGB? {
    let px = p.x * scale, py = p.y * scale
    guard px >= 0, px < CGFloat(width), py >= 0, py < CGFloat(height) else { return nil }
    let i = (Int(py) * width + Int(px)) * 4
    return RGB(r: Int(bytes[i]), g: Int(bytes[i + 1]), b: Int(bytes[i + 2]))
  }

  /// Every pixel of a box of the screen, as colours; none for a box that is null, not finite or off the picture.
  func all(in box: CGRect) -> [RGB] {
    // CGRect's intersection takes a NaN corner for a number.
    guard [box.minX, box.minY, box.maxX, box.maxY].allSatisfy(\.isFinite) else { return [] }
    let box = box.intersection(CGRect(x: 0, y: 0, width: CGFloat(width) / scale, height: CGFloat(height) / scale))
    var found: [RGB] = []
    var y = box.minY
    while y < box.maxY {
      var x = box.minX
      while x < box.maxX { if let c = self[CGPoint(x: x, y: y)] { found.append(c) }; x += 1 / scale }
      y += 1 / scale
    }
    return found
  }

  /// nil for a box with no pixel of the picture in it: empty, null or not finite.
  func extreme(in box: CGRect, lightest: Bool) -> RGB? {
    let sum = { (c: RGB) in c.r + c.g + c.b }
    let all = all(in: box)
    return lightest ? all.max { sum($0) < sum($1) } : all.min { sum($0) < sum($1) }
  }
}
