import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// The view open as a PNG or a PDF: its display list painted by `Painter`, as the web's export
/// draws it (export/svg.ts, export/download.ts), in the export's light theme (`Theme.light`, the
/// web's palette.ts), on its canvas.
public enum Export {
  /// The most pixels and the longest side a PNG has, as the web's `pngScale` (Safari stops at
  /// 16.7 million pixels).
  static let mostPixels: CGFloat = 16_000_000, mostSide: CGFloat = 16_000

  /// How much larger than the diagram the PNG is: twice, for screens with dense pixels, if it fits.
  public static func pngScale(width: CGFloat, height: CGFloat) -> CGFloat {
    min(2, (mostPixels / (width * height)).squareRoot(), mostSide / width, mostSide / height)
  }

  /// The PNG of a picture, at `pngScale` times its size.
  public static func png(_ picture: Picture) throws -> Data {
    let scale = pngScale(width: picture.width, height: picture.height)
    let width = Int((picture.width * scale).rounded()), height = Int((picture.height * scale).rounded())
    guard let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
      throw Failure.unmade("a picture of \(width) × \(height) pixels")
    }
    paint(picture, on: ctx, height: CGFloat(height), scale: CGFloat(width) / picture.width)
    guard let image = ctx.makeImage() else { throw Failure.unmade("the PNG") }
    let data = NSMutableData()
    guard let file = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else { throw Failure.unmade("the PNG") }
    CGImageDestinationAddImage(file, image, nil)
    guard CGImageDestinationFinalize(file) else { throw Failure.unmade("the PNG") }
    return data as Data
  }

  /// The PDF of a picture: one page of its size, its text as text, its paths as paths.
  public static func pdf(_ picture: Picture) throws -> Data {
    let data = NSMutableData()
    var page = CGRect(x: 0, y: 0, width: picture.width, height: picture.height)
    guard let consumer = CGDataConsumer(data: data as CFMutableData), let ctx = CGContext(consumer: consumer, mediaBox: &page, [kCGPDFContextTitle: picture.title] as CFDictionary) else {
      throw Failure.unmade("the PDF")
    }
    ctx.beginPDFPage(nil)
    paint(picture, on: ctx, height: picture.height, scale: 1)
    ctx.endPDFPage()
    ctx.closePDF()
    return data as Data
  }

  /// A file of the same name as the SVG the core names, with another extension.
  public static func name(_ svg: String, as ext: String) -> String {
    (svg.hasSuffix(".svg") ? String(svg.dropLast(4)) : svg) + ".\(ext)"
  }

  /// Painted from its top left, y down as the display list has it.
  static func paint(_ picture: Picture, on ctx: CGContext, height: CGFloat, scale: CGFloat) {
    ctx.translateBy(x: 0, y: height)
    ctx.scaleBy(x: scale, y: -scale)
    Painter.paint(picture, on: ContextSurface(ctx), visible: CGRect(x: 0, y: 0, width: picture.width, height: picture.height), scale: scale, theme: .light)
  }

  public enum Failure: Error { case unmade(String) }
}
