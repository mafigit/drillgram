import CoreGraphics
import CoreText
import Foundation

/// What a painter draws on: a Core Graphics context, or a test's record of the calls.
public protocol Surface: AnyObject {
  func save()
  func restore()
  func concat(_ t: CGAffineTransform)
  /// What is drawn until `endLayer` is put down at once, at an opacity.
  func beginLayer(opacity: CGFloat)
  func endLayer()
  func fill(_ path: CGPath, _ colour: CGColor)
  func stroke(_ path: CGPath, _ colour: CGColor, _ style: Stroke)
  /// A text in a colour, its outline first in `halo` where it has one.
  func text(_ text: DrawnText, _ colour: CGColor, halo: CGColor?)
  /// A bar where a text is too small to read.
  func bar(_ rect: CGRect, _ colour: CGColor)
  /// An icon's picture, fitted into a box.
  func image(_ icon: Icon, in rect: CGRect)
}

/// Paints a picture, from back to front, what lies in `visible` (the picture's units) only, in the
/// colours of a theme. Text under 8 px on the screen (`scale` pixels a unit) is a bar.
public enum Painter {
  static let chip = CGColor(colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!, components: [1, 1, 1, 1])!

  public static func paint(_ picture: Picture, on surface: Surface, visible: CGRect, scale: CGFloat, theme: Theme = .light) {
    paint(picture.nodes, on: surface, visible: visible, scale: scale, theme: theme)
  }

  /// `bars`: text too small to read is a bar of the painter's; the live picture has the core's own
  /// (its level `names`), and none of the painter's.
  static func paint(_ nodes: [Picture.Node], on surface: Surface, visible: CGRect, scale: CGFloat, theme: Theme, bars: Bool = true) {
    for node in nodes where node.box.intersects(visible) {
      switch node {
      case .shape(let path, let fill, let stroke, let opacity, _):
        if opacity < 1 { surface.beginLayer(opacity: opacity) }
        if let fill, let colour = theme.colour(of: fill) { surface.fill(path, colour) }
        if let (ink, style) = stroke, let colour = theme.colour(of: ink) { surface.stroke(path, colour, style) }
        if opacity < 1 { surface.endLayer() }
      case .text(let text, let ink, let halo, let opacity, let box):
        let size = text.runs.first?.size ?? 0
        if bars, size * scale < 8 {
          let bar = theme.colour(of: .token("muted-foreground"))!.copy(alpha: 0.35)!
          surface.bar(CGRect(x: box.minX, y: box.midY - size * 0.35, width: text.width, height: size * 0.7), bar)
          continue
        }
        guard let colour = theme.colour(of: ink) else { continue }
        if opacity < 1 { surface.beginLayer(opacity: opacity) }
        surface.text(text, colour, halo: halo.flatMap { theme.colour(of: $0) })
        if opacity < 1 { surface.endLayer() }
      case .image(let icon, let box, let tile):
        // On a dark ground an icon drawn for a light page gets a white ground of its own: the live
        // picture says it (`tile`), the display list does not, so there as the canvas gives it
        // (`.dark .card-icon`, `.card-icon-large`, `.card-group-icon`).
        if theme.dark {
          let (pad, corner): (CGFloat, CGFloat) = tile.map { ($0.pad, $0.r) } ?? (box.width >= 40 ? (4, 10) : box.width <= 24 ? (1, 6) : (2, 6))
          surface.fill(CGPath(roundedRect: box, cornerWidth: corner, cornerHeight: corner, transform: nil), Painter.chip)
          surface.image(icon, in: box.insetBy(dx: pad, dy: pad))
        } else {
          surface.image(icon, in: box)
        }
      case .group(let transform, let opacity, let inner, _):
        guard !inner.isEmpty else { continue }
        if opacity < 1 { surface.beginLayer(opacity: opacity) } else { surface.save() }
        surface.concat(transform)
        let grows = sqrt(abs(transform.a * transform.d - transform.b * transform.c))
        paint(inner, on: surface, visible: visible.applying(transform.inverted()), scale: scale * grows, theme: theme, bars: bars)
        if opacity < 1 { surface.endLayer() } else { surface.restore() }
      }
    }
  }
}

/// A Core Graphics context, its units the picture's, y down.
public final class ContextSurface: Surface {
  let ctx: CGContext
  public init(_ ctx: CGContext) { self.ctx = ctx }

  public func save() { ctx.saveGState() }
  public func restore() { ctx.restoreGState() }
  public func concat(_ t: CGAffineTransform) { ctx.concatenate(t) }
  public func beginLayer(opacity: CGFloat) { ctx.saveGState(); ctx.setAlpha(opacity); ctx.beginTransparencyLayer(auxiliaryInfo: nil) }
  public func endLayer() { ctx.endTransparencyLayer(); ctx.restoreGState() }

  public func fill(_ path: CGPath, _ colour: CGColor) {
    ctx.setFillColor(colour)
    ctx.addPath(path)
    ctx.fillPath()
  }

  public func stroke(_ path: CGPath, _ colour: CGColor, _ style: Stroke) {
    ctx.setStrokeColor(colour)
    ctx.setLineWidth(style.width)
    ctx.setLineCap(style.cap)
    ctx.setLineJoin(style.join)
    ctx.setLineDash(phase: 0, lengths: style.dash)
    ctx.addPath(path)
    ctx.strokePath()
  }

  public func text(_ text: DrawnText, _ colour: CGColor, halo: CGColor?) {
    ctx.saveGState()
    ctx.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
    ctx.setFillColor(colour)
    for run in text.runs {
      if let halo, text.haloWidth > 0 {
        // The outline in the stroke's colour, as wide as the stroke, under the text.
        ctx.setTextDrawingMode(.stroke)
        ctx.setStrokeColor(halo)
        ctx.setLineWidth(text.haloWidth)
        ctx.setLineJoin(.round)
        ctx.textPosition = run.origin
        CTLineDraw(run.line, ctx)
        ctx.setTextDrawingMode(.fill)
      }
      ctx.textPosition = run.origin
      CTLineDraw(run.line, ctx)
    }
    if let underline = text.underline { ctx.fill(underline) }
    ctx.restoreGState()
  }

  public func image(_ icon: Icon, in rect: CGRect) { icon.draw(in: ctx, rect: rect) }

  public func bar(_ rect: CGRect, _ colour: CGColor) {
    ctx.setFillColor(colour)
    ctx.fill(rect)
  }
}
