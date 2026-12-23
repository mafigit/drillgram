import CoreGraphics
import Foundation

/// What the canvas paints (#105): the pieces of the picture the core keeps of the view open
/// (`LivePicture`), from back to front, kept up by what each change says (`PictureChange`): the
/// pieces that are gone go, those put are painted anew, each right over the piece the core names
/// (`after`), or where it stood. Made on the session's thread; the main thread only paints it.
public final class LiveCanvas: @unchecked Sendable {
  /// The core's two levels of detail: all of it (`full`), and far out its names only, the small
  /// print a bar (`names`).
  public enum Level: Sendable { case near, far }

  /// From back to front, all of each; none where this level is not decoded yet.
  public let near: [Session.Piece]?
  /// The same far out, as the core draws them there (its level `names`): the small print a bar.
  public let far: [Session.Piece]?
  /// All the room the pieces paint, with a margin round it, in the view's pixels.
  public let bounds: CGRect

  /// The room left round the pieces, as the display list leaves it round a diagram.
  static let margin: CGFloat = 40
  /// Pixels of the screen to one of the view's from which on all of it is drawn: the core's
  /// `level_at` (src/display/levels.rs), the smallest run read, 4 px, of the small print, 10.
  public static let near: Double = 0.4
  /// A zoom the core draws its level `names` at, to ask for `far`.
  static let farOut: Double = 0.1

  public static func level(at zoom: Double) -> Level { zoom >= near ? .near : .far }

  public init(near: [Session.Piece]?, far: [Session.Piece]?) {
    self.near = near
    self.far = far
    let all = (near ?? far ?? []).reduce(CGRect.null) { $0.union($1.box) }
    bounds = all.isNull ? .zero : all.insetBy(dx: -LiveCanvas.margin, dy: -LiveCanvas.margin)
  }

  public func has(_ level: Level) -> Bool { (level == .near ? near : far) != nil }

  /// The pieces of the level there is, all of it first.
  public var pieces: [Session.Piece] { near ?? far ?? [] }

  /// The canvas after a change: `near` and `far` the pieces the core gave for `change.put` at each
  /// level this canvas has.
  public func applying(_ change: Session.PictureChange, near put: [Session.Piece], far farPut: [Session.Piece]) -> LiveCanvas {
    LiveCanvas(near: near.map { LiveCanvas.applying(change, put, to: $0) }, far: far.map { LiveCanvas.applying(change, farPut, to: $0) })
  }

  static func applying(_ change: Session.PictureChange, _ put: [Session.Piece], to pieces: [Session.Piece]) -> [Session.Piece] {
    let given = Dictionary(put.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    // Anew, in the order the core put them.
    if change.anew { return change.put.compactMap { given[$0.id] } }
    let gone = Set(change.gone.map(\.id))
    var now = pieces.filter { !gone.contains($0.id) }
    for one in change.put {
      guard let piece = given[one.id] else { continue }
      let was = now.firstIndex { $0.id == one.id }
      if let was, one.after == nil {
        now[was] = piece
        continue
      }
      if let was { now.remove(at: was) }
      // Right over the piece under it; with none named, at the very back.
      let under = one.after.flatMap { after in now.firstIndex { $0.id == after } }
      now.insert(piece, at: under.map { $0 + 1 } ?? 0)
    }
    return now
  }

  /// The pieces that paint in `area` (the view's pixels), from back to front, at the level of
  /// `zoom`, or at the other while that one is not decoded yet.
  public func pieces(in area: CGRect, zoom: Double = 1) -> [Session.Piece] {
    let wanted = LiveCanvas.level(at: zoom) == .near ? near ?? far : far ?? near
    return (wanted ?? []).filter { $0.box.intersects(area) }
  }

  /// What the painter paints of the pieces in `area` at `zoom`.
  func nodes(in area: CGRect, zoom: Double = 1) -> [Picture.Node] {
    pieces(in: area, zoom: zoom).flatMap(\.nodes)
  }
}

extension Session {
  /// The canvas of the view open, kept up from the last one made by what the change since says;
  /// all of it anew where the view is another, or there is none before. Made here, on the session's
  /// thread, and kept here: two draws asked at once each start from the one before.
  ///
  /// Only the levels of detail asked for are decoded: a view opens with the one it is seen at,
  /// fitted in `fitting` (as `CanvasView.fit`: whole, at no more than 1×); `zoom` asks for the one
  /// of that zoom besides those kept. `workspace`: the session's as read already, for the icons its
  /// boxes show.
  public func liveCanvas(in workspace: Workspace? = nil, fitting room: CGSize? = nil, zoom: Double? = nil, faces: Faces? = Faces.bundled, icons: Icons? = Icons.bundled) throws -> (view: String, canvas: LiveCanvas) {
    let change = try keepPicture(icons: icons, in: workspace)
    let view = picture?.view ?? ""
    let before = change.anew ? nil : canvas
    var levels = Set<LiveCanvas.Level>()
    if before?.has(.near) == true { levels.insert(.near) }
    if before?.has(.far) == true { levels.insert(.far) }
    if let zoom { levels.insert(LiveCanvas.level(at: zoom)) }
    if before == nil, zoom == nil, let room, room.width > 0, room.height > 0 {
      let all = change.put.reduce(CGRect.null) { $0.union($1.box.cg) }.insetBy(dx: -LiveCanvas.margin, dy: -LiveCanvas.margin)
      if !all.isNull, all.width > 0, all.height > 0 { levels.insert(LiveCanvas.level(at: Double(min(room.width / all.width, room.height / all.height, 1)))) }
    }
    if levels.isEmpty { levels.insert(.near) }
    func decode(_ level: LiveCanvas.Level, ids: [String]?) throws -> [Session.Piece] {
      try pieces(ids: ids, zoom: level == .far ? LiveCanvas.farOut : nil, faces: faces, icons: icons).pieces
    }
    let ids = change.put.map(\.id)
    var near: [Session.Piece]?, far: [Session.Piece]?
    for level in levels {
      // A level this canvas had is kept up by the pieces put; one it lacked is decoded whole.
      let had = before?.has(level) == true
      let made: [Session.Piece]
      if had, let before {
        let put = ids.isEmpty ? [] : try decode(level, ids: ids)
        made = LiveCanvas.applying(change, put, to: (level == .near ? before.near : before.far) ?? [])
      } else {
        made = try decode(level, ids: nil)
      }
      if level == .near { near = made } else { far = made }
    }
    canvas = LiveCanvas(near: near, far: far)
    return (view, canvas!)
  }
}
