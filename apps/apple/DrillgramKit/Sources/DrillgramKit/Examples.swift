import CoreGraphics
import Foundation

/// The catalogue of examples (J90), the core's (`example_rule`, src/catalogue.rs): its groups, and of
/// each example what it shows, its views, its words and the small picture of its Overview. The app
/// copies none of it; it draws the picture.
public enum Examples {
  public struct Group: Decodable, Sendable, Equatable {
    public let group: String
    public let examples: [Example]
  }

  public struct Example: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let name: String
    public let about: String
    public let brief: String
    /// Which build of it the catalogue makes, for the change that loads it.
    public let edition: Double?
    public let views: [String]
    public let icons: [String]
    public let says: Says
    public let preview: Preview?
    public let frame: Frame?
  }

  /// The words beside an example: its views, its picture's name, its button's.
  public struct Says: Decodable, Sendable, Equatable {
    public let views: String
    public let preview: String
    public let add: String
  }

  /// An Overview, small: a box for each card (x, y, width, height) and a line from middle to middle.
  public struct Preview: Decodable, Sendable, Equatable {
    public let width: Double
    public let height: Double
    public let boxes: [[Double]]
    public let lines: [[Double]]
  }

  /// The part of the plane the picture shows.
  public struct Frame: Decodable, Sendable, Equatable {
    public let x: Double
    public let y: Double
    public let width: Double
    public let height: Double
  }

  /// A tile of "Start something new": its words.
  public struct Tile: Decodable, Sendable, Equatable {
    public let label: String
    public let hint: String
    public init(label: String, hint: String) { self.label = label; self.hint = hint }
  }

  /// An example on a tile, by its id, and what it says under its name ("Example · AWS").
  public struct Shown: Decodable, Sendable, Equatable {
    public let id: String
    public let tag: String
    public init(id: String, tag: String) { self.id = id; self.tag = tag }
  }

  /// "Start something new" on Home (J160, J164), the core's (`start`): its title, the order of Home's
  /// sections, the Blank tile, the examples shown and "All examples" where they are folded.
  public struct Start: Decodable, Sendable, Equatable {
    public let title: String
    public let order: [String]
    public let blank: Tile
    public let examples: [Shown]
    public let more: Tile?
  }

  /// What "Start something new" shows, as of the workspaces listed; `unfolded`: all the examples.
  public static func start(workspaces: [FolderServer.Listed], unfolded: Bool = false) throws -> Start {
    let listed = try JSONSerialization.jsonObject(with: RawJSON.array(workspaces.map(\.json)))
    let answer = Core.ask("example_rule", try JSONSerialization.data(withJSONObject: ["do": "start", "workspaces": listed, "unfolded": unfolded]))
    let said = try Core.said(answer)
    if said["error"] != nil { throw CoreError(said) }
    return try JSONDecoder().decode(Start.self, from: answer)
  }

  /// The catalogue, built once and kept for as long as the app runs (it builds every example).
  public static func kept() async throws -> [Group] { try await KeptCatalogue.shared.groups() }

  /// A catalogue built once by `build` and kept.
  public actor KeptCatalogue {
    static let shared = KeptCatalogue { try Examples.catalogue() }
    private let build: @Sendable () throws -> [Group]
    private var built: [Group]?
    public init(build: @escaping @Sendable () throws -> [Group]) { self.build = build }
    public func groups() throws -> [Group] {
      if let built { return built }
      let groups = try build()
      built = groups
      return groups
    }
  }

  /// The catalogue in its groups and order. The core builds every example for it: ask it off the
  /// main thread.
  public static func catalogue() throws -> [Group] {
    let answer = Core.ask("example_rule", Data(#"{"do":"catalogue"}"#.utf8))
    let said = try Core.said(answer)
    if said["error"] != nil { throw CoreError(said) }
    struct Answer: Decodable { let groups: [Group] }
    return try JSONDecoder().decode(Answer.self, from: answer).groups
  }

  /// The picture of an example's Overview, `size` points at `scale`, as the web's DiagramPreview
  /// draws it: its frame fitted in the middle, the lines in ink at 35%, the cards in the card's
  /// colour, outlined in ink at 55%, corners of 14, strokes 1.25 points whatever the scale. None
  /// where it has no picture.
  public static func picture(of example: Example, size: CGSize, scale: CGFloat, theme: Theme) -> CGImage? {
    guard let preview = example.preview, let frame = example.frame else { return nil }
    return picture(preview, in: frame, size: size, scale: scale, theme: theme)
  }

  /// The small picture of any workspace's Overview (`preview`): none where it has nothing on it.
  public static func preview(of workspace: Workspace, named name: String) throws -> (preview: Preview, frame: Frame, says: String)? {
    let asked = Core.object([("do", Core.text("preview")), ("workspace", workspace.json), ("name", Core.text(name))])
    let answer = Core.ask("example_rule", asked)
    let said = try Core.said(answer)
    if said["error"] != nil { throw CoreError(said) }
    struct Answer: Decodable { let preview: Preview?; let frame: Frame?; let says: String? }
    let read = try JSONDecoder().decode(Answer.self, from: answer)
    guard let preview = read.preview, let frame = read.frame, let says = read.says else { return nil }
    return (preview, frame, says)
  }

  /// A picture as `picture(of:)` draws one, of a preview in its frame.
  public static func picture(_ preview: Preview, in frame: Frame, size: CGSize, scale: CGFloat, theme: Theme) -> CGImage? {
    guard size.width > 0, size.height > 0 else { return nil }
    let width = Int((size.width * scale).rounded(.up)), height = Int((size.height * scale).rounded(.up))
    guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    // Top down, in points.
    context.translateBy(x: 0, y: CGFloat(height))
    context.scaleBy(x: scale, y: -scale)
    let fit = min(size.width / frame.width, size.height / frame.height)
    context.translateBy(x: (size.width - frame.width * fit) / 2, y: (size.height - frame.height * fit) / 2)
    context.scaleBy(x: fit, y: fit)
    context.translateBy(x: -frame.x, y: -frame.y)
    let stroke = 1.25 / fit
    let ink = theme.ink
    context.setLineWidth(stroke)
    context.setStrokeColor(ink.copy(alpha: 0.35) ?? ink)
    for line in preview.lines where line.count == 4 {
      context.move(to: CGPoint(x: line[0], y: line[1]))
      context.addLine(to: CGPoint(x: line[2], y: line[3]))
    }
    context.strokePath()
    context.setFillColor(theme.colour(of: .token("card")) ?? theme.paper)
    context.setStrokeColor(ink.copy(alpha: 0.55) ?? ink)
    for box in preview.boxes where box.count == 4 {
      let rect = CGRect(x: box[0], y: box[1], width: box[2], height: box[3])
      let corner = min(14, rect.width / 2, rect.height / 2)
      context.addPath(CGPath(roundedRect: rect, cornerWidth: corner, cornerHeight: corner, transform: nil))
      context.drawPath(using: .fillStroke)
    }
    return context.makeImage()
  }
}
