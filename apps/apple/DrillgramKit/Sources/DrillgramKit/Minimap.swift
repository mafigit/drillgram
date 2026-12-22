import CoreGraphics

/// The minimap's rules and picture, as the web has them: when it shows (DiagramEditor.vue's
/// `minimapShown`, J45; `max-sm:hidden` and `max-height: 499px`) and what it draws (xyflow's
/// MiniMap: `width` 180, `height` 120, `offset-scale` 20). Display only; nothing of the model.
public enum Minimap {
  public static let size = CGSize(width: 180, height: 120)
  static let offsetScale: CGFloat = 20

  /// Shown while some card or frame is out of sight, on a diagram with cards that is no flow and
  /// no interaction (their lists take that corner), in a window at least 640 wide and 500 high.
  public static func shown(cards: Int, kind: String?, window: CGSize, fits: Bool) -> Bool {
    cards > 0 && kind != "flow" && kind != "interaction" && window.width >= 640 && window.height >= 500 && !fits
  }

  /// Whether every part (a card, a frame) lies in the part on screen, to a point.
  public static func fits(_ parts: [CGRect], in visible: CGRect) -> Bool {
    let room = visible.insetBy(dx: -1, dy: -1)
    return parts.allSatisfy { room.contains($0) }
  }

  /// What the picture shows, in the diagram's units: the cards and the part on screen together,
  /// as large as the minimap's shape takes, and room of 20 of its units round it (xyflow's `viewBox`).
  public static func viewBox(cards: CGRect, viewport: CGRect) -> CGRect {
    let bounds = cards.isNull ? viewport : cards.union(viewport)
    let scale = max(bounds.width / size.width, bounds.height / size.height)
    let width = scale * size.width, height = scale * size.height, offset = offsetScale * scale
    return CGRect(x: bounds.minX - (width - bounds.width) / 2 - offset, y: bounds.minY - (height - bounds.height) / 2 - offset,
                  width: width + 2 * offset, height: height + 2 * offset)
  }

  /// The diagram's units to the minimap's points: the picture met and centred, as SVG's
  /// `xMidYMid meet`.
  public static func transform(_ box: CGRect, into size: CGSize) -> CGAffineTransform {
    let s = min(size.width / box.width, size.height / box.height)
    return CGAffineTransform(translationX: (size.width - box.width * s) / 2, y: (size.height - box.height * s) / 2)
      .scaledBy(x: s, y: s).translatedBy(x: -box.minX, y: -box.minY)
  }

  /// The part on screen moved so that its middle is at a point.
  public static func centred(_ viewport: CGRect, on point: CGPoint) -> CGRect {
    viewport.offsetBy(dx: point.x - viewport.midX, dy: point.y - viewport.midY)
  }
}
