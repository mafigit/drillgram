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
  func text(_ text: DrawnText)
  /// A bar where a text is too small to read.
  func bar(_ rect: CGRect, _ colour: CGColor)
}

/// Paints a picture, from back to front, what lies in `visible` (the picture's units) only. Text
/// under 8 px on the screen (`scale` pixels a unit) is a bar.
public enum Painter {
  public static func paint(_ picture: Picture, on surface: Surface, visible: CGRect, scale: CGFloat) {
    paint(picture.nodes, on: surface, visible: visible, scale: scale)
  }

  static let bar = Palette.colour(of: .token("muted-foreground"))!.copy(alpha: 0.35)!

  static func paint(_ nodes: [Picture.Node], on surface: Surface, visible: CGRect, scale: CGFloat) {
    for node in nodes where node.box.intersects(visible) {
      switch node {
      case .shape(let path, let fill, let stroke, let opacity, _):
        if opacity < 1 { surface.beginLayer(opacity: opacity) }
        if let fill { surface.fill(path, fill) }
        if let (colour, style) = stroke { surface.stroke(path, colour, style) }
        if opacity < 1 { surface.endLayer() }
      case .text(let text, let opacity, let box):
        let size = text.runs.first?.size ?? 0
        if size * scale < 8 {
          surface.bar(CGRect(x: box.minX, y: box.midY - size * 0.35, width: text.width, height: size * 0.7), bar)
          continue
        }
        if opacity < 1 { surface.beginLayer(opacity: opacity) }
        surface.text(text)
        if opacity < 1 { surface.endLayer() }
      case .group(let transform, let opacity, let inner, _):
        guard !inner.isEmpty else { continue }
        if opacity < 1 { surface.beginLayer(opacity: opacity) } else { surface.save() }
        surface.concat(transform)
        let grows = sqrt(abs(transform.a * transform.d - transform.b * transform.c))
        paint(inner, on: surface, visible: visible.applying(transform.inverted()), scale: scale * grows)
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

  public func text(_ text: DrawnText) {
    ctx.saveGState()
    ctx.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
    for run in text.runs {
      if let halo = run.halo {
        ctx.setLineJoin(.round)
        ctx.textPosition = run.origin
        CTLineDraw(halo, ctx)
      }
      ctx.textPosition = run.origin
      CTLineDraw(run.line, ctx)
    }
    if let underline = text.underline {
      ctx.setFillColor(text.colour)
      ctx.fill(underline)
    }
    ctx.restoreGState()
  }

  public func bar(_ rect: CGRect, _ colour: CGColor) {
    ctx.setFillColor(colour)
    ctx.fill(rect)
  }
}
