import CoreGraphics
import Foundation

/// What the canvas paints (#105): the pieces of the picture the core keeps of the view open
/// (`LivePicture`), from back to front, kept up by what each change says (`PictureChange`): the
/// pieces that are gone go, those put are painted anew, each right over the piece the core names
/// (`after`), or where it stood. Made on the session's thread; the main thread only paints it.
public final class LiveCanvas: @unchecked Sendable {
  /// From back to front, all of each.
  public let pieces: [Session.Piece]
  /// The same far out, as the core draws them there (its level `names`): the small print a bar.
  public let far: [Session.Piece]
  /// All the room the pieces paint, with a margin round it, in the view's pixels.
  public let bounds: CGRect

  /// The room left round the pieces, as the display list leaves it round a diagram.
  static let margin: CGFloat = 40
  /// Pixels of the screen to one of the view's from which on all of it is drawn: the core's
  /// `level_at` (src/display/levels.rs), the smallest run read, 4 px, of the small print, 10.
  public static let near: Double = 0.4
  /// A zoom the core draws its level `names` at, to ask for `far`.
  static let farOut: Double = 0.1

  public init(_ pieces: [Session.Piece], far: [Session.Piece]) {
    self.pieces = pieces
    self.far = far
    let all = pieces.reduce(CGRect.null) { $0.union($1.box) }
    bounds = all.isNull ? .zero : all.insetBy(dx: -LiveCanvas.margin, dy: -LiveCanvas.margin)
  }

  /// The canvas after a change: `put` the pieces the core gave for `change.put`, `farPut` the same
  /// far out.
  public func applying(_ change: Session.PictureChange, _ put: [Session.Piece], far farPut: [Session.Piece]) -> LiveCanvas {
    LiveCanvas(LiveCanvas.applying(change, put, to: pieces), far: LiveCanvas.applying(change, farPut, to: far))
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

  /// The pieces that paint in `area` (the view's pixels), from back to front, at `zoom`.
  public func pieces(in area: CGRect, zoom: Double = 1) -> [Session.Piece] {
    (zoom >= LiveCanvas.near ? pieces : far).filter { $0.box.intersects(area) }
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
  /// `workspace`: the session's as read already, for the icons its boxes show.
  public func liveCanvas(in workspace: Workspace? = nil, faces: Faces? = Faces.bundled, icons: Icons? = Icons.bundled) throws -> (view: String, canvas: LiveCanvas) {
    let change = try keepPicture(icons: icons, in: workspace)
    let view = picture?.view ?? ""
    if let previous = canvas, !change.anew {
      let ids = change.put.map(\.id)
      let put = ids.isEmpty ? [] : try pieces(ids: ids, faces: faces, icons: icons).pieces
      let far = ids.isEmpty ? [] : try pieces(ids: ids, zoom: LiveCanvas.farOut, faces: faces, icons: icons).pieces
      canvas = previous.applying(change, put, far: far)
    } else {
      canvas = LiveCanvas(try pieces(faces: faces, icons: icons).pieces, far: try pieces(zoom: LiveCanvas.farOut, faces: faces, icons: icons).pieces)
    }
    return (view, canvas!)
  }
}
