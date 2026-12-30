import CoreGraphics
import Foundation

/// Where a tap on the canvas is reckoned on the scene. A tap is where it lands. The second tap of a
/// pair (and the double tap they make) is where the first was only when the canvas moved under the
/// finger meanwhile, on the same view: what the first tap selected brings up its inspector beside the
/// canvas while editing, and a view fitted is fitted again to the narrower canvas before the second
/// lands. Where nothing moved, two quick taps on two small cards side by side are each their own.
enum Taps {
  /// A tap as the canvas saw it: where on the scene, on the screen, at which zoom, when its finger
  /// went down, on which view shown (a count of the views shown), and where the canvas's content
  /// stood on the screen. Not when it was taken: on GitHub's Macs a second finger let go 0.7 s
  /// after it went down, the first tap's inspector come up and the canvas fitted again meanwhile.
  struct Tap: Equatable {
    var point: CGPoint
    var screen: CGPoint
    var zoom: Double
    var down: CFTimeInterval
    var view: Int
    var origin: CGPoint
  }

  struct Place: Equatable {
    let point: CGPoint
    let zoom: Double
  }

  /// How soon and how near a second tap is one of a pair with the first: the system's double tap is
  /// quicker, and its taps nearer each other than a finger's width.
  static let pair: CFTimeInterval = 0.5
  static let near: CGFloat = 44

  static func place(of now: Tap, after first: Tap?) -> Place {
    guard let first, now.view == first.view, now.down - first.down < pair,
          hypot(now.screen.x - first.screen.x, now.screen.y - first.screen.y) < near,
          now.zoom != first.zoom || now.origin != first.origin
    else { return Place(point: now.point, zoom: now.zoom) }
    return Place(point: first.point, zoom: first.zoom)
  }
}
