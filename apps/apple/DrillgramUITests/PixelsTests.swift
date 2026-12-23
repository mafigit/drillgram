import XCTest

/// The screenshot reader of the journeys, on a picture of its own: no app is launched. A card
/// without a frame (CGRect.null, its corners infinite) once trapped ThemeJourney's runner (#116).
final class PixelsTests: XCTestCase {
  /// 4 × 4 pixels, white, the pixel at (1, 2) red.
  let shot: Pixels = {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.preferredRange = .standard
    let image = UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4), format: format).image { ctx in
      UIColor.white.setFill(); ctx.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
      UIColor.red.setFill(); ctx.fill(CGRect(x: 1, y: 2, width: 1, height: 1))
    }
    return Pixels(image)
  }()

  func testAPointOfThePictureHasItsColour() {
    let red: Pixels.RGB? = shot[CGPoint(x: 1.5, y: 2.5)]
    XCTAssertEqual(red?.description, "#ff0000")
  }

  func testAPointThatIsNotFiniteOrOutsideThePictureHasNoColour() {
    for p in [CGPoint(x: CGFloat.nan, y: 1), CGPoint(x: 1, y: CGFloat.infinity), CGPoint(x: -CGFloat.infinity, y: 1), CGPoint(x: 1e300, y: 1),
              CGPoint(x: -1, y: 1), CGPoint(x: 4, y: 1), CGPoint(x: 1, y: 4)] {
      let colour: Pixels.RGB? = shot[p]
      XCTAssertNil(colour, "\(p)")
    }
  }

  func testABoxWithoutAFrameHasNoExtremes() {
    for box in [CGRect.null, CGRect.zero, CGRect(x: 1, y: 1, width: 0, height: 2), CGRect.zero.insetBy(dx: 6, dy: 6),
                CGRect(x: -CGFloat.infinity, y: 0, width: 10, height: 10), CGRect(x: CGFloat.nan, y: 0, width: 2, height: 2)] {
      let lightest: Pixels.RGB? = shot.extreme(in: box, lightest: true)
      XCTAssertNil(lightest, "\(box)")
    }
    let darkest: Pixels.RGB? = shot.extreme(in: CGRect(x: 0, y: 0, width: 4, height: 4), lightest: false)
    XCTAssertEqual(darkest?.description, "#ff0000")
  }

  /// WCAG's contrast of a picture of text: white on black is 21 : 1, the text the colour furthest
  /// from the most frequent one.
  func testTheContrastOfAPictureIsWCAGs() throws {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.preferredRange = .standard
    let image = UIGraphicsImageRenderer(size: CGSize(width: 10, height: 10), format: format).image { ctx in
      UIColor.black.setFill(); ctx.fill(CGRect(x: 0, y: 0, width: 10, height: 10))
      UIColor.white.setFill(); ctx.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
      UIColor.gray.setFill(); ctx.fill(CGRect(x: 6, y: 6, width: 1, height: 1))
    }
    let measured = try XCTUnwrap(Pixels(image).contrast())
    XCTAssertEqual(measured.ratio, 21, accuracy: 0.01)
    XCTAssertEqual(measured.background.description, "#000000")
    XCTAssertEqual(measured.text.description, "#ffffff", "one grey pixel is too few to be the text")
  }
}
