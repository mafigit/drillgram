import CoreGraphics
import Foundation

/// An SVG path's `d` as a Core Graphics path: every command, absolute and relative, arcs too. With
/// where it ends and the direction it ends in, for an arrowhead (`orient="auto"`).
public struct SVGPath {
  public let path: CGPath
  public let end: CGPoint
  /// The angle of the path at its end, radians from the x axis (y down); nil where it has no length.
  public let angle: CGFloat?

  public static func parse(_ d: String) -> SVGPath? {
    var reader = Reader(Array(d.utf8))
    let path = CGMutablePath()
    var current = CGPoint.zero, start = CGPoint.zero
    var control: CGPoint?, quadratic: CGPoint?
    var angle: CGFloat?
    var command: UInt8 = 0
    func heading(from a: CGPoint, to b: CGPoint) { if a != b { angle = atan2(b.y - a.y, b.x - a.x) } }
    while true {
      reader.space()
      guard !reader.done else { break }
      if let letter = reader.letter() { command = letter } else if command == 0 { return nil }
      let relative = command >= 0x61
      let base = relative ? current : .zero
      func point() -> CGPoint? {
        guard let x = reader.number(), let y = reader.number() else { return nil }
        return CGPoint(x: base.x + x, y: base.y + y)
      }
      var nextControl: CGPoint?, nextQuadratic: CGPoint?
      switch command | 0x20 {
      case 0x6D: // m
        guard let p = point() else { return nil }
        path.move(to: p)
        current = p; start = p
        // Pairs after the first are lines.
        command = relative ? 0x6C : 0x4C
      case 0x6C: // l
        guard let p = point() else { return nil }
        path.addLine(to: p); heading(from: current, to: p); current = p
      case 0x68: // h
        guard let x = reader.number() else { return nil }
        let p = CGPoint(x: (relative ? current.x : 0) + x, y: current.y)
        path.addLine(to: p); heading(from: current, to: p); current = p
      case 0x76: // v
        guard let y = reader.number() else { return nil }
        let p = CGPoint(x: current.x, y: (relative ? current.y : 0) + y)
        path.addLine(to: p); heading(from: current, to: p); current = p
      case 0x63, 0x73: // c, s
        let first: CGPoint
        if command | 0x20 == 0x63 {
          guard let c1 = point() else { return nil }
          first = c1
        } else {
          first = control.map { CGPoint(x: 2 * current.x - $0.x, y: 2 * current.y - $0.y) } ?? current
        }
        guard let c2 = point(), let p = point() else { return nil }
        path.addCurve(to: p, control1: first, control2: c2)
        heading(from: c2 != p ? c2 : first, to: p); current = p
        nextControl = c2
      case 0x71, 0x74: // q, t
        let c: CGPoint
        if command | 0x20 == 0x71 {
          guard let given = point() else { return nil }
          c = given
        } else {
          c = quadratic.map { CGPoint(x: 2 * current.x - $0.x, y: 2 * current.y - $0.y) } ?? current
        }
        guard let p = point() else { return nil }
        path.addQuadCurve(to: p, control: c)
        heading(from: c != p ? c : current, to: p); current = p
        nextQuadratic = c
      case 0x61: // a
        guard let rx = reader.number(), let ry = reader.number(), let turn = reader.number(),
              let large = reader.flag(), let sweep = reader.flag(), let p = point() else { return nil }
        if let tangent = arc(path, from: current, to: p, rx: abs(rx), ry: abs(ry), degrees: turn, large: large, sweep: sweep) { angle = tangent }
        current = p
      case 0x7A: // z
        heading(from: current, to: start)
        path.closeSubpath()
        current = start
      default: return nil
      }
      control = nextControl
      quadratic = nextQuadratic
    }
    return SVGPath(path: path, end: current, angle: angle)
  }

  /// An elliptical arc (SVG's appendix B.2.4: from its ends to its centre); the angle it ends in.
  private static func arc(_ path: CGMutablePath, from a: CGPoint, to b: CGPoint, rx: CGFloat, ry: CGFloat, degrees: CGFloat, large: Bool, sweep: Bool) -> CGFloat? {
    guard a != b else { return nil }
    guard rx > 0, ry > 0 else {
      path.addLine(to: b)
      return atan2(b.y - a.y, b.x - a.x)
    }
    let phi = degrees * .pi / 180, cosPhi = cos(phi), sinPhi = sin(phi)
    let dx = (a.x - b.x) / 2, dy = (a.y - b.y) / 2
    let x1 = cosPhi * dx + sinPhi * dy, y1 = -sinPhi * dx + cosPhi * dy
    var rx = rx, ry = ry
    let grow = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry)
    if grow > 1 { rx *= sqrt(grow); ry *= sqrt(grow) }
    let numerator = max(0, rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1)
    var factor = sqrt(numerator / (rx * rx * y1 * y1 + ry * ry * x1 * x1))
    if large == sweep { factor = -factor }
    let cx1 = factor * rx * y1 / ry, cy1 = -factor * ry * x1 / rx
    let cx = cosPhi * cx1 - sinPhi * cy1 + (a.x + b.x) / 2, cy = sinPhi * cx1 + cosPhi * cy1 + (a.y + b.y) / 2
    let theta = atan2((y1 - cy1) / ry, (x1 - cx1) / rx)
    var delta = atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - theta
    if sweep && delta < 0 { delta += 2 * .pi }
    if !sweep && delta > 0 { delta -= 2 * .pi }
    let unit = CGAffineTransform(translationX: cx, y: cy).rotated(by: phi).scaledBy(x: rx, y: ry)
    // On the unit circle the angle grows with `sweep`; Core Graphics calls that counterclockwise.
    path.addArc(center: .zero, radius: 1, startAngle: theta, endAngle: theta + delta, clockwise: delta < 0, transform: unit)
    let end = theta + delta, direction: CGFloat = delta < 0 ? -1 : 1
    let tangent = CGPoint(x: -sin(end) * rx * direction, y: cos(end) * ry * direction)
    return atan2(sinPhi * tangent.x + cosPhi * tangent.y, cosPhi * tangent.x - sinPhi * tangent.y)
  }

  /// Numbers and letters of a path's text, as SVG's grammar reads them.
  private struct Reader {
    let bytes: [UInt8]
    var at = 0
    init(_ bytes: [UInt8]) { self.bytes = bytes }

    var done: Bool { at >= bytes.count }

    mutating func space() { while at < bytes.count, [0x20, 0x09, 0x0A, 0x0D, 0x2C].contains(bytes[at]) { at += 1 } }

    mutating func letter() -> UInt8? {
      space()
      guard at < bytes.count else { return nil }
      let c = bytes[at] | 0x20
      guard c >= 0x61, c <= 0x7A, c != 0x65 else { return nil }
      at += 1
      return bytes[at - 1]
    }

    mutating func flag() -> Bool? {
      space()
      guard at < bytes.count, bytes[at] == 0x30 || bytes[at] == 0x31 else { return nil }
      at += 1
      return bytes[at - 1] == 0x31
    }

    mutating func number() -> CGFloat? {
      space()
      let from = at
      if at < bytes.count, bytes[at] == 0x2B || bytes[at] == 0x2D { at += 1 }
      var dot = false, digits = false
      while at < bytes.count {
        let c = bytes[at]
        if c >= 0x30 && c <= 0x39 { digits = true } else if c == 0x2E && !dot { dot = true } else { break }
        at += 1
      }
      if digits, at < bytes.count, bytes[at] | 0x20 == 0x65 {
        var after = at + 1
        if after < bytes.count, bytes[after] == 0x2B || bytes[after] == 0x2D { after += 1 }
        if after < bytes.count, bytes[after] >= 0x30, bytes[after] <= 0x39 {
          at = after
          while at < bytes.count, bytes[at] >= 0x30, bytes[at] <= 0x39 { at += 1 }
        }
      }
      guard digits, let value = Double(String(decoding: bytes[from..<at], as: UTF8.self)) else { at = from; return nil }
      return CGFloat(value)
    }
  }
}
