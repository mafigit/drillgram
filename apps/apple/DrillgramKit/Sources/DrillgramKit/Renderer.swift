import CoreGraphics
import CoreText
import Foundation

/// Draws a scene with Core Graphics: what lies in `visible`, from back to front. Text is made into
/// `CTLine`s once per card and kept; tiles are drawn on several threads at once, so the cache locks.
/// The system font stands in for Geist until the core measures text (#105, spike B).
public final class Renderer: @unchecked Sendable {
  public static let cardFill: (UInt8, UInt8, UInt8) = (255, 255, 255)
  static let paper = CGColor(red: 0.98, green: 0.98, blue: 0.98, alpha: 1)
  static let ink = CGColor(red: 0.12, green: 0.12, blue: 0.15, alpha: 1)
  static let muted = CGColor(red: 0.45, green: 0.45, blue: 0.5, alpha: 1)
  static let border = CGColor(red: 0.84, green: 0.84, blue: 0.87, alpha: 1)
  static let accent = CGColor(red: 0.15, green: 0.39, blue: 0.92, alpha: 1)

  private let lock = NSLock()
  private var texts: [String: (name: [CTLine], type: CTLine?)] = [:]
  private var labels: [String: CTLine] = [:]
  private let nameFont = CTFontCreateUIFontForLanguage(.emphasizedSystem, 15, nil)!
  private let typeFont = CTFontCreateUIFontForLanguage(.system, 10, nil)!
  private let labelFont = CTFontCreateUIFontForLanguage(.system, 12, nil)!

  public init() {}

  /// The box a line's label is drawn in, on paper at the line's middle; nil for no label.
  public static func labelBox(of line: Scene.Line) -> CGRect? {
    guard let label = line.label else { return nil }
    let font = CTFontCreateUIFontForLanguage(.system, 12, nil)!
    return labelBox(of: line, width: CTLineGetTypographicBounds(Renderer.line(label, font, ink), nil, nil, nil))
  }

  static func labelBox(of line: Scene.Line, width: Double) -> CGRect {
    let a = line.points[0], b = line.points.last!
    return CGRect(x: (a.x + b.x) / 2 - width / 2 - 6, y: (a.y + b.y) / 2 - 11, width: width + 12, height: 22)
  }

  /// Draws into a context whose transform maps diagram units to its pixels, `scale` pixels a unit.
  /// Text smaller than 8 px is left out; a bar stands in for a name.
  public func draw(_ scene: Scene, in ctx: CGContext, visible: CGRect, scale: CGFloat, selected: String? = nil) {
    let text = scale * 15 >= 8
    ctx.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
    let lines = scene.lines.filter { Scene.box(of: $0.points).insetBy(dx: -60, dy: -20).intersects(visible) }
    ctx.setStrokeColor(Renderer.ink); ctx.setFillColor(Renderer.ink); ctx.setLineWidth(max(1.5, 1 / scale))
    let path = CGMutablePath(), heads = CGMutablePath()
    for line in lines {
      path.addLines(between: line.points)
      let a = line.points[line.points.count - 2], b = line.points.last!, angle = atan2(b.y - a.y, b.x - a.x)
      heads.move(to: b)
      heads.addLine(to: CGPoint(x: b.x - 10 * cos(angle - 0.4), y: b.y - 10 * sin(angle - 0.4)))
      heads.addLine(to: CGPoint(x: b.x - 10 * cos(angle + 0.4), y: b.y - 10 * sin(angle + 0.4)))
      heads.closeSubpath()
    }
    ctx.addPath(path); ctx.strokePath(); ctx.addPath(heads); ctx.fillPath()
    if text {
      for line in lines where line.label != nil {
        let label = cached(label: line), box = Renderer.labelBox(of: line, width: CTLineGetTypographicBounds(label, nil, nil, nil))
        ctx.setFillColor(Renderer.paper); ctx.fill(box)
        ctx.textPosition = CGPoint(x: box.minX + 6, y: box.minY + 15); CTLineDraw(label, ctx)
      }
    }
    for card in scene.cards where card.frame.intersects(visible) {
      let isSelected = card.id == selected
      let outline = CGPath(roundedRect: card.frame.insetBy(dx: 1, dy: 1), cornerWidth: 14, cornerHeight: 14, transform: nil)
      let (r, g, b) = Renderer.cardFill
      ctx.setFillColor(CGColor(red: CGFloat(r) / 255, green: CGFloat(g) / 255, blue: CGFloat(b) / 255, alpha: 1))
      ctx.addPath(outline); ctx.fillPath()
      ctx.setStrokeColor(isSelected ? Renderer.accent : Renderer.border); ctx.setLineWidth(isSelected ? 3 : 1)
      ctx.addPath(outline); ctx.strokePath()
      if text {
        let (name, type) = cached(card: card)
        var y = card.frame.minY + 50 - CGFloat(name.count - 1) * 9
        for line in name {
          let width = CTLineGetTypographicBounds(line, nil, nil, nil)
          ctx.textPosition = CGPoint(x: card.frame.midX - width / 2, y: y); CTLineDraw(line, ctx); y += 18.75
        }
        if let type {
          let width = CTLineGetTypographicBounds(type, nil, nil, nil)
          ctx.textPosition = CGPoint(x: card.frame.midX - width / 2, y: card.frame.maxY - 14); CTLineDraw(type, ctx)
        }
      } else {
        ctx.setFillColor(Renderer.muted.copy(alpha: 0.35)!)
        ctx.fill(CGRect(x: card.frame.minX + 30, y: card.frame.midY - 8, width: card.frame.width - 60, height: 16))
      }
    }
  }

  private func cached(card: Scene.Card) -> (name: [CTLine], type: CTLine?) {
    lock.lock(); defer { lock.unlock() }
    if let made = texts[card.id] { return made }
    let name = Renderer.broken(card.name, nameFont, Renderer.ink, width: card.frame.width - 26, most: 2)
    let type = card.type.isEmpty ? nil : Renderer.line(card.type, typeFont, Renderer.muted)
    texts[card.id] = (name, type)
    return (name, type)
  }

  private func cached(label line: Scene.Line) -> CTLine {
    lock.lock(); defer { lock.unlock() }
    if let made = labels[line.id] { return made }
    let made = Renderer.line(line.label ?? "", labelFont, Renderer.ink)
    labels[line.id] = made
    return made
  }

  static func attributed(_ text: String, _ font: CTFont, _ colour: CGColor) -> NSAttributedString {
    NSAttributedString(string: text, attributes: [
      NSAttributedString.Key(kCTFontAttributeName as String): font,
      NSAttributedString.Key(kCTForegroundColorAttributeName as String): colour,
    ])
  }

  static func line(_ text: String, _ font: CTFont, _ colour: CGColor) -> CTLine {
    CTLineCreateWithAttributedString(attributed(text, font, colour))
  }

  /// A text broken into at most `most` lines of a width by Core Text.
  static func broken(_ text: String, _ font: CTFont, _ colour: CGColor, width: CGFloat, most: Int) -> [CTLine] {
    let string = attributed(text, font, colour), setter = CTTypesetterCreateWithAttributedString(string)
    var lines: [CTLine] = [], at = 0
    while at < string.length && lines.count < most {
      let count = CTTypesetterSuggestLineBreak(setter, at, Double(width))
      lines.append(CTTypesetterCreateLine(setter, CFRange(location: at, length: count)))
      at += count
    }
    return lines
  }
}
