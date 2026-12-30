import CoreGraphics

/// Moving and resizing cards (#105), what of it is no view's: which cards a drag moves, where a
/// card's outline is while it is pulled, and what a step of the grid is. Where cards are held and
/// land, the guides, gaps and frames meanwhile, how large a card may be and what a frame allows
/// are the core's (`session_look`'s `drag` and `drop`, `pull_box`; `Dragging`); this only says
/// what the hand did.
public enum Moving {
  /// Where the view goes with a line held at its edge (J194), pushed `by`: no further than the
  /// scroll view allows (its content, its size and its insets), so that nothing jumps back when
  /// the line is let go and it does not run on over nothing, as the web's canvas, which has no end,
  /// does.
  public static func pushed(_ offset: CGPoint, by: CGVector, content: CGSize, view: CGSize,
                            insets: (top: CGFloat, left: CGFloat, bottom: CGFloat, right: CGFloat)) -> CGPoint {
    let least = CGPoint(x: -insets.left, y: -insets.top)
    let most = CGPoint(x: max(least.x, content.width + insets.right - view.width), y: max(least.y, content.height + insets.bottom - view.height))
    return CGPoint(x: min(max(offset.x + by.dx, least.x), most.x), y: min(max(offset.y + by.dy, least.y), most.y))
  }

  /// A step of the grid, in canvas pixels (`SNAP_GRID`): what Shift and an arrow key move by, and
  /// VoiceOver's "Move left" and "Wider".
  public static let step: CGFloat = 20

  /// The step an arrow key moves the selected cards by, given its input (`UIKeyCommand`'s
  /// `inputRightArrow` and the others); none for any other key.
  public static func arrowStep(_ input: String) -> CGSize? {
    switch input {
    case "UIKeyInputLeftArrow": CGSize(width: -step, height: 0)
    case "UIKeyInputRightArrow": CGSize(width: step, height: 0)
    case "UIKeyInputUpArrow": CGSize(width: 0, height: -step)
    case "UIKeyInputDownArrow": CGSize(width: 0, height: step)
    default: nil
    }
  }

  /// A corner of a card a handle pulls.
  public enum Corner: CaseIterable, Sendable {
    case topLeft, topRight, bottomLeft, bottomRight

    /// Where it is on a frame.
    public func point(of frame: CGRect) -> CGPoint {
      switch self {
      case .topLeft: CGPoint(x: frame.minX, y: frame.minY)
      case .topRight: CGPoint(x: frame.maxX, y: frame.minY)
      case .bottomLeft: CGPoint(x: frame.minX, y: frame.maxY)
      case .bottomRight: CGPoint(x: frame.maxX, y: frame.maxY)
      }
    }
  }

  /// The cards a drag on `card` moves: those selected with it where it is one of them, else none
  /// (a card that is not selected is not dragged: a finger on it pans the canvas).
  public static func moved(by card: String, selected: [String]) -> [String] {
    selected.contains(card) ? selected : []
  }

  /// A card's frame with a corner pulled by `by`: the sides of that corner move, the others stay.
  /// Never turned inside out: a side stays at least a step from the other.
  public static func pulled(_ frame: CGRect, corner: Corner, by: CGSize) -> CGRect {
    var (left, top, right, bottom) = (frame.minX, frame.minY, frame.maxX, frame.maxY)
    switch corner {
    case .topLeft: left = min(left + by.width, right - step); top = min(top + by.height, bottom - step)
    case .topRight: right = max(right + by.width, left + step); top = min(top + by.height, bottom - step)
    case .bottomLeft: left = min(left + by.width, right - step); bottom = max(bottom + by.height, top + step)
    case .bottomRight: right = max(right + by.width, left + step); bottom = max(bottom + by.height, top + step)
    }
    return CGRect(x: left, y: top, width: right - left, height: bottom - top)
  }

  /// The corner of a frame whose handle a point is on, `reach` round it.
  public static func corner(at point: CGPoint, of frame: CGRect, reach: CGFloat) -> Corner? {
    Corner.allCases.first { corner in
      let at = corner.point(of: frame)
      return abs(at.x - point.x) <= reach && abs(at.y - point.y) <= reach
    }
  }

  /// The lines that follow the dragged cards: from each line's end on a moved card, by the drag,
  /// to its other end where it stands; a line between two moved cards moves whole.
  public static func following(_ lines: [Scene.Line], cards: [Scene.Card], moved: Set<String>, by: CGSize) -> [(CGPoint, CGPoint)] {
    let middles = Dictionary(cards.map { ($0.id, CGPoint(x: $0.frame.midX, y: $0.frame.midY)) }, uniquingKeysWith: { a, _ in a })
    return lines.compactMap { line in
      guard moved.contains(line.from) || moved.contains(line.to), let from = middles[line.from], let to = middles[line.to] else { return nil }
      let shift = { (id: String, p: CGPoint) in moved.contains(id) ? CGPoint(x: p.x + by.width, y: p.y + by.height) : p }
      return (shift(line.from, from), shift(line.to, to))
    }
  }
}
