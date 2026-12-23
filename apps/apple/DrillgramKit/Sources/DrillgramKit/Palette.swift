import CoreGraphics
import Foundation

/// A colour of the display list (`Paint` in packages/core/src/display/mod.rs).
public enum Paint: Equatable, Sendable, Decodable {
  /// Of the theme, by its token.
  case token(String)
  /// A line's colour by its name.
  case line(String)
  /// A card's paper by its name.
  case fill(String)
  /// As a workspace gives it.
  case colour(String)
  case none

  public init(from decoder: Decoder) throws {
    if let word = try? decoder.singleValueContainer().decode(String.self), word == "none" { self = .none; return }
    let one = try decoder.singleValueContainer().decode([String: String].self)
    if let v = one["token"] { self = .token(v) } else if let v = one["line"] { self = .line(v) } else if let v = one["fill"] { self = .fill(v) } else if let v = one["colour"] { self = .colour(v) } else { self = .none }
  }
}

/// The colours of the export: its light theme (apps/web/src/export/palette.ts) and the model's
/// colours of lines and paper (packages/model/src/diagram/model.ts); PaletteTests keep them equal
/// to the web's. The canvas's themes are `Theme`'s.
public enum Palette {
  public static let light: [String: String] = [
    "canvas": "oklch(0.985 0 0)",
    "foreground": "oklch(0.145 0 0)",
    "card": "oklch(1 0 0)",
    "card-foreground": "oklch(0.145 0 0)",
    "popover": "oklch(1 0 0)",
    "primary": "oklch(0.205 0 0)",
    "muted": "oklch(0.97 0 0)",
    "muted-foreground": "oklch(0.53 0 0)",
    "border": "oklch(0.922 0 0)",
    "destructive": "oklch(0.577 0.245 27.325)",
    "kind-box": "oklch(0.556 0 0)",
    "kind-person": "oklch(0.62 0.17 240)",
    "kind-softwareSystem": "oklch(0.55 0.22 275)",
    "kind-container": "oklch(0.6 0.12 185)",
    "kind-component": "oklch(0.68 0.16 60)",
    "kind-code": "oklch(0.55 0.02 260)",
    "kind-infrastructureNode": "oklch(0.58 0.14 150)",
    "kind-deploymentNode": "oklch(0.55 0.09 45)",
    "note": "oklch(0.924 0.12 95.746)",
    "note-ink": "oklch(0.268 0.007 34.298)",
    "note-pin": "oklch(0.577 0.245 27.325)",
  ]

  public static let lines: [String: String] = [
    "red": "#dc2626", "orange": "#ea580c", "yellow": "#ca8a04", "green": "#16a34a",
    "teal": "#0d9488", "blue": "#2563eb", "purple": "#9333ea", "pink": "#db2777",
  ]

  public static let fills: [String: String] = [
    "yellow": "#fee685", "orange": "#fed7aa", "red": "#fecaca", "pink": "#fbcfe8", "purple": "#e9d5ff",
    "blue": "#bfdbfe", "teal": "#99f6e4", "green": "#bbf7d0", "grey": "#e5e7eb",
  ]

  static let srgb = CGColorSpace(name: CGColorSpace.sRGB)!

  /// A paint as a colour of the export's light theme (`Theme.light` of the canvas is the same).
  public static func colour(of paint: Paint) -> CGColor? {
    switch paint {
    case .none: nil
    case .token: Theme.light.colour(of: paint)
    case .line(let name): lines[name].map { colour(hex: $0) }
    case .fill(let name): fills[name].map { colour(hex: $0) }
    case .colour(let given): colour(css: given)
    }
  }

  public static func colour(hex: String) -> CGColor {
    var digits = hex.dropFirst().map { $0 }
    if digits.count == 3 || digits.count == 4 { digits = digits.flatMap { [$0, $0] } }
    let values = stride(from: 0, to: digits.count, by: 2).map { CGFloat(Int(String(digits[$0..<$0 + 2]), radix: 16) ?? 0) / 255 }
    return CGColor(colorSpace: srgb, components: [values[0], values[1], values[2], values.count > 3 ? values[3] : 1])!
  }

  /// A colour as main.css or a workspace writes it: `#rgb` or `#rrggbb` with an alpha or not,
  /// `oklch(L C H)` and `rgb(R G B)`, each with `/ A%` or not; nil for another.
  static func colour(css: String) -> CGColor? {
    let text = css.trimmingCharacters(in: .whitespaces).lowercased()
    if text.hasPrefix("#") {
      guard [4, 5, 7, 9].contains(text.count), text.dropFirst().allSatisfy(\.isHexDigit) else { return nil }
      return colour(hex: text)
    }
    guard let m = text.wholeMatch(of: /(oklch|rgb)\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)%\s*)?\)/),
          let a = Double(m.2), let b = Double(m.3), let c = Double(m.4) else { return nil }
    let alpha = m.5.flatMap { Double($0) }.map { $0 / 100 } ?? 1
    let opaque = m.1 == "rgb" ? CGColor(colorSpace: srgb, components: [a / 255, b / 255, c / 255, 1])! : colour(hex: hex(oklch: "oklch(\(m.2) \(m.3) \(m.4))"))
    return opaque.copy(alpha: alpha)
  }

  /// `oklchToHex` of palette.ts: an `oklch(L C H)` colour as `#rrggbb`, clipped to sRGB.
  public static func hex(oklch css: String) -> String {
    let parts = css.dropFirst(6).dropLast().split(separator: " ").compactMap { Double($0) }
    let (lightness, chroma, hue) = (parts[0], parts[1], parts[2])
    let a = chroma * cos(hue * .pi / 180), b = chroma * sin(hue * .pi / 180)
    let l = pow(lightness + 0.3963377774 * a + 0.2158037573 * b, 3)
    let m = pow(lightness - 0.1055613458 * a - 0.0638541728 * b, 3)
    let s = pow(lightness - 0.0894841775 * a - 1.291485548 * b, 3)
    let linear = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
    return "#" + linear.map { value in
      let clipped = min(1, max(0, value))
      let gamma = clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * pow(clipped, 1 / 2.4) - 0.055
      return String(format: "%02x", Int((gamma * 255).rounded()))
    }.joined()
  }
}

/// The pictures of our library a display list names (`shape`): a kind's sign, Lucide's icons (ISC
/// licence) on a 24 px grid, as apps/web/src/export/itemElement.ts draws them (PaletteTests keep them equal).
public enum Shapes {
  public static let kinds: [String: String] = [
    "box": #"<rect width="18" height="18" x="3" y="3" rx="2"/>"#,
    "person": #"<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>"#,
    "softwareSystem": #"<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>"#,
    "container": #"<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/><path d="M6 4v4"/>"#,
    "component": #"<path d="M15.536 11.293a1 1 0 0 0 0 1.414l2.376 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/><path d="M2.297 11.293a1 1 0 0 0 0 1.414l2.377 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414L6.088 8.916a1 1 0 0 0-1.414 0z"/><path d="M8.916 17.912a1 1 0 0 0 0 1.415l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.415l-2.377-2.376a1 1 0 0 0-1.414 0z"/><path d="M8.916 4.674a1 1 0 0 0 0 1.414l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/>"#,
    "code": #"<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1"/><path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/>"#,
    "infrastructureNode": #"<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>"#,
    "deploymentNode": #"<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>"#,
  ]

  nonisolated(unsafe) private static let paths: [String: CGPath] = kinds.mapValues(outline)

  /// A picture by name (`kind:container`) as one path, or nil for one we do not have.
  public static func path(named name: String) -> CGPath? {
    let parts = name.split(separator: ":", maxSplits: 1)
    guard parts.count == 2, parts[0] == "kind" else { return nil }
    return paths[String(parts[1])]
  }

  /// The elements of a Lucide icon (`rect`, `circle`, `line`, `path`) as one path.
  static func outline(_ svg: String) -> CGPath {
    let path = CGMutablePath()
    for element in svg.matches(of: /<(\w+)([^>]*)\/>/) {
      var a: [String: String] = [:]
      for attribute in element.2.matches(of: /([\w-]+)="([^"]*)"/) { a[String(attribute.1)] = String(attribute.2) }
      let n = { (key: String) in CGFloat(Double(a[key] ?? "") ?? 0) }
      switch element.1 {
      case "rect":
        let rect = CGRect(x: n("x"), y: n("y"), width: n("width"), height: n("height"))
        let rx = a["rx"] != nil ? n("rx") : n("ry"), ry = a["ry"] != nil ? n("ry") : rx
        path.addRoundedRect(in: rect, cornerWidth: min(rx, rect.width / 2), cornerHeight: min(ry, rect.height / 2))
      case "circle": path.addEllipse(in: CGRect(x: n("cx") - n("r"), y: n("cy") - n("r"), width: 2 * n("r"), height: 2 * n("r")))
      case "line":
        path.move(to: CGPoint(x: n("x1"), y: n("y1")))
        path.addLine(to: CGPoint(x: n("x2"), y: n("y2")))
      case "path": if let d = a["d"], let read = SVGPath.parse(d) { path.addPath(read.path) }
      default: break
      }
    }
    return path
  }
}
