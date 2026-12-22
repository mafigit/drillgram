import CoreGraphics
import CoreText
import Foundation

/// The page's fonts, which the app draws with: the static instances of Geist and Geist Mono the
/// core measures with, with their outlines (apps/web/src/assets/fonts, made by
/// packages/core/bin/fonts, #118). Read from their woff2 files as `fonts.css` declares them, one
/// face a subset and a weight; Core Text reads woff2. A face is taken for a run of the core as the
/// core takes it (packages/core/src/text/itemise.rs): the last declared face that draws all of it.
public final class Faces: @unchecked Sendable {
  public struct Face: @unchecked Sendable {
    /// Its file's name without `.woff2`: `geist-latin-600`.
    public let name: String
    /// "sans" (Geist) or "mono" (Geist Mono), as the display list and `text_roles` say.
    public let family: String
    public let weight: Int
    /// Its family as `fonts.css` names it, `Geist Static`, its `unicode-range` as written, its file.
    let css: String
    let range: String
    let file: URL
    let ranges: [ClosedRange<UInt32>]
    let descriptor: CTFontDescriptor
    /// At some size, to ask for glyphs.
    let probe: CTFont

    func holds(_ c: Unicode.Scalar) -> Bool { ranges.contains { $0.contains(c.value) } }
  }

  /// In the order of `fonts.css`.
  public let faces: [Face]

  /// The fonts bundled with the app (the folder `fonts`), or nil where there are none.
  public static let bundled: Faces? = Bundle.main.url(forResource: "fonts", withExtension: nil).flatMap { try? Faces(directory: $0) }

  public enum Failure: Error { case unread(String) }

  /// The faces `fonts.css` in a folder declares, read from the files beside it.
  public init(directory: URL) throws {
    let css = try String(contentsOf: directory.appendingPathComponent("fonts.css"), encoding: .utf8)
    var faces: [Face] = []
    for block in css.matches(of: /@font-face\s*\{([^}]*)\}/) {
      let body = String(block.1)
      guard let family = body.firstMatch(of: /font-family:\s*'([^']+)'/)?.1,
            let weight = body.firstMatch(of: /font-weight:\s*(\d+)/).flatMap({ Int($0.1) }),
            let file = body.firstMatch(of: /url\(\.\/([^)]+)\.woff2\)/)?.1,
            let range = body.firstMatch(of: /unicode-range:\s*([^;]+);/)?.1
      else { throw Failure.unread("a face of fonts.css: \(body)") }
      let data = try Data(contentsOf: directory.appendingPathComponent("\(file).woff2"))
      guard let descriptor = (CTFontManagerCreateFontDescriptorsFromData(data as CFData) as? [CTFontDescriptor])?.first else {
        throw Failure.unread("\(file).woff2")
      }
      let ranges = range.split(separator: ",").compactMap { part -> ClosedRange<UInt32>? in
        let ends = part.trimmingCharacters(in: .whitespaces).dropFirst(2).split(separator: "-").compactMap { UInt32($0, radix: 16) }
        guard let first = ends.first else { return nil }
        return first...(ends.last ?? first)
      }
      faces.append(Face(name: String(file), family: family.contains("Mono") ? "mono" : "sans", weight: weight, css: String(family), range: String(range).trimmingCharacters(in: .whitespaces), file: directory.appendingPathComponent("\(file).woff2"), ranges: ranges, descriptor: descriptor, probe: CTFontCreateWithFontDescriptor(descriptor, 12, nil)))
    }
    guard faces.count > 1 else { throw Failure.unread("fonts.css declares no faces") }
    self.faces = faces
  }

  /// The faces as a session takes them (`platform.faces`, the web's `PageFace` with its file's
  /// URL): an SVG the core exports carries those it uses, each file as a `data:` URL.
  public func platform() throws -> Data {
    try JSONSerialization.data(withJSONObject: faces.map { face in
      ["family": face.family, "name": face.css, "weight": face.weight, "range": face.range,
       "url": "data:font/woff2;base64,\(try Data(contentsOf: face.file).base64EncodedString())"] as [String: Any]
    })
  }

  /// A face at a size; italic, slanted a quarter as Skia slants a face that has no italic.
  public func font(face: Face, size: CGFloat, italic: Bool = false) -> CTFont {
    var slant = CGAffineTransform(a: 1, b: 0, c: 0.25, d: 1, tx: 0, ty: 0)
    return italic ? CTFontCreateWithFontDescriptor(face.descriptor, size, &slant) : CTFontCreateWithFontDescriptor(face.descriptor, size, nil)
  }

  /// The font a run none of the faces draws is measured and drawn in: the family's Latin face at the
  /// weight, which Core Text falls back from for what it has no glyph of (emoji, CJK, Arabic, …).
  public func clientFont(family: String, weight: Int, size: CGFloat, italic: Bool = false) -> CTFont {
    let ofFamily = faces.filter { $0.family == family }
    let face = ofFamily.first { $0.weight == weight && $0.name.hasSuffix("-latin-\(weight)") } ?? ofFamily.first { $0.weight == weight } ?? ofFamily.first ?? faces[0]
    return font(face: face, size: size, italic: italic)
  }

  /// The face of the family at the weight that draws all of a run the core's fonts draw: the last
  /// declared whose range holds each character and that has its glyph (or makes one up: wide
  /// blanks from the space, characters ignored by default), as `itemise.rs` takes a cluster.
  public func face(of run: String, family: String, weight: Int) -> Face? {
    faces.last { face in
      face.family == family && face.weight == weight && run.unicodeScalars.allSatisfy { c in
        face.holds(c) && (Faces.madeUp(c) || Faces.hasGlyph(c, face))
      }
    }
  }

  /// A text in runs of one face each by the clusters' faces, or nil where a cluster has none: the
  /// test's way to itemise (the painter asks the core).
  func runs(of text: String, family: String, weight: Int) -> [(text: String, face: Face)]? {
    var runs: [(text: String, face: Face)] = []
    for cluster in text {
      guard let face = face(of: String(cluster), family: family, weight: weight) else { return nil }
      if let last = runs.last, last.face.name == face.name { runs[runs.count - 1].text.append(cluster) } else { runs.append((String(cluster), face)) }
    }
    return runs
  }

  private static func madeUp(_ c: Unicode.Scalar) -> Bool {
    (0x2000...0x200A).contains(c.value) || [0x202F, 0x205F, 0x3000].contains(c.value) || c.properties.isDefaultIgnorableCodePoint
  }

  private static func hasGlyph(_ c: Unicode.Scalar, _ face: Face) -> Bool {
    var units = Array(String(c).utf16), glyphs = [CGGlyph](repeating: 0, count: units.count)
    return CTFontGetGlyphsForCharacters(face.probe, &units, &glyphs, units.count) && !glyphs.contains(0)
  }

  /// A run set in one font as one Core Text line: the font is set once a run (core.md).
  public static func line(_ run: String, in font: CTFont, colour: CGColor? = nil, spacing: CGFloat = 0) -> CTLine {
    var attributes: [NSAttributedString.Key: Any] = [NSAttributedString.Key(kCTFontAttributeName as String): font]
    if let colour { attributes[NSAttributedString.Key(kCTForegroundColorAttributeName as String)] = colour } else { attributes[NSAttributedString.Key(kCTForegroundColorFromContextAttributeName as String)] = true }
    if spacing != 0 { attributes[NSAttributedString.Key(kCTKernAttributeName as String)] = spacing }
    return CTLineCreateWithAttributedString(NSAttributedString(string: run, attributes: attributes))
  }

  /// How wide Core Text sets a run in a font.
  public static func width(of run: String, in font: CTFont) -> Double {
    CTLineGetTypographicBounds(line(run, in: font), nil, nil, nil)
  }
}
