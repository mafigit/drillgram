import CoreGraphics
import Foundation

/// How the canvas moves (docs/agents/design.md: a result moves into place, it does not jump).
/// The one moment of its own is the drill: opening the view inside a box zooms into that box's
/// card while the view inside fades in; going back out shrinks it into the card again. A
/// selection answers at once: its ring settles onto the card, the card's lines flow (as the web's
/// do). With Reduce Motion nothing grows or travels: a view switch is a crossfade, the dots stand.
public struct Motion: Sendable {
  /// What a view switch does, by where the new view stands to the old one.
  public enum Drill: Equatable, Sendable {
    /// Into the card (its frame in the old view) of the box the new view looks into.
    case into(CGRect)
    /// Out of the card (its frame in the new view) of the box the old view looked into.
    case outOf(CGRect)
    /// Neither is inside the other.
    case across

    public init(from old: Scene, to new: Scene) {
      if let scope = new.scope, let card = old.cards.first(where: { $0.id == scope }) {
        self = .into(card.frame)
      } else if let scope = old.scope, let card = new.cards.first(where: { $0.id == scope }) {
        self = .outOf(card.frame)
      } else {
        self = .across
      }
    }
  }

  /// A drill zooms; else it fades.
  public let zooms: Bool
  /// The lines of a selected card flow.
  public let flows: Bool
  /// How much larger the ring of a new selection starts, to settle onto the card.
  public let ringGrowth: CGFloat
  /// Seconds. Back out is a little quicker than in.
  public let drill: TimeInterval, drillOut: TimeInterval, ringIn: TimeInterval, ringOut: TimeInterval
  /// The parts of a drill at which the old view starts to fade and is gone. Into a card it stays
  /// around the card, the new view showing through it, until the card nearly fills the screen;
  /// out of one it fades while it shrinks into its place.
  public let fadeInto: (from: Double, to: Double) = (0.55, 0.75), fadeOutOf: (from: Double, to: Double) = (0, 0.7)
  /// One round of a line's dots.
  public let flow: TimeInterval = 0.7
  /// With more lines than this flowing the dots stand (`MANY` in the web's canvas/runningDots.ts).
  public static let manyFlowing = 24
  /// Seconds a card let go takes from where the hand let it go to where it lands (`Dropped.glides`);
  /// none with Reduce Motion, where it is there at once.
  public let glide: TimeInterval

  public init(reduced: Bool) {
    zooms = !reduced
    flows = !reduced
    ringGrowth = reduced ? 1 : 1.06
    drill = reduced ? 0.2 : 0.42
    drillOut = reduced ? 0.2 : 0.34
    ringIn = reduced ? 0.12 : 0.18
    ringOut = 0.1
    glide = reduced ? 0 : 0.3
  }

  /// The transform, about the middle of `screen`, that makes `card` (in the same space) as large
  /// as fits, in the middle. Its inverse shrinks the whole screen into the card.
  public static func zoom(onto card: CGRect, in screen: CGRect) -> CGAffineTransform {
    guard card.width > 0, card.height > 0 else { return .identity }
    let s = min(screen.width / card.width, screen.height / card.height)
    return CGAffineTransform(a: s, b: 0, c: 0, d: s, tx: -s * (card.midX - screen.midX), ty: -s * (card.midY - screen.midY))
  }

  /// The steps of a zoom from one of those transforms to another: about the one point both keep
  /// still, by the same factor each step (a scale moved in a straight line leaps at the start).
  public static func path(from: CGAffineTransform, to: CGAffineTransform, steps: Int) -> [CGAffineTransform] {
    let moving = abs(from.a - 1) > abs(to.a - 1) ? from : to
    let fixed = abs(moving.a - 1) < 1e-9 ? CGPoint.zero : CGPoint(x: moving.tx / (1 - moving.a), y: moving.ty / (1 - moving.d))
    let a = log(from.a), b = log(to.a)
    return (0...steps).map { i in
      if i == 0 { return from }
      if i == steps { return to }
      let k = exp(a + (b - a) * CGFloat(i) / CGFloat(steps))
      return CGAffineTransform(a: k, b: 0, c: 0, d: k, tx: fixed.x * (1 - k), ty: fixed.y * (1 - k))
    }
  }
}
