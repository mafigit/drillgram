import CoreGraphics
import Foundation

/// The picture the core keeps of a session's open view for a live canvas (`picture_keep`,
/// packages/core src/display/kept.rs, the web's `core.pictures`): kept on the session's thread and
/// kept up after each change, which the core says by the pieces that are gone and those to be
/// painted anew; their items decoded there into what `Painter` paints, so that the main thread
/// only paints what is there already. Freed when the view changes, and with the session.
extension Session {
  /// What became of the picture: the pieces that are no more, with the room they took, and those
  /// to be painted anew, from back to front (`was` the room taken before; `after` the piece right
  /// under it; `room` all it paints at any zoom, where rooms were asked and that is more than
  /// `box`). What is in neither is painted as it was, where it was. Asked with rooms, a piece whose
  /// room alone is another is put too, its `box` its `was`.
  public struct PictureChange: Decodable, Sendable {
    public struct Gone: Decodable, Sendable { public let id: String; public let was: Box }
    public struct Put: Decodable, Sendable {
      public let id: String; public let box: Box; public let room: Box?; public let was: Box?; public let after: String?
      /// The room it takes at any zoom.
      public var reach: CGRect { (room ?? box).cg }
    }
    public let handle: Int
    public let title: String
    public let gone: [Gone]
    public let put: [Put]
    /// The view was another or none was kept: every piece is new.
    public var anew = false
    /// Each piece's room was asked for (`rooms`): every piece put says it.
    public var rooms = false
    enum CodingKeys: String, CodingKey { case handle, title, gone, put }
  }

  /// A piece of the picture (`Piece`): one thing of the view, a card, a line, a frame, with what it
  /// is called and the room it paints, its items decoded for the painter.
  public struct Piece: @unchecked Sendable {
    public let id: String
    /// What it belongs to: "card", "port", "note", "line", "group", …
    public let of: String
    /// The id in the workspace of what it draws.
    public let thing: String?
    /// What it is called, for who does not see it.
    public let name: String?
    /// All the room it paints.
    public let box: CGRect
    /// The box itself, without what stands out of it.
    public let rect: CGRect?
    public let faded: Bool
    let nodes: [Picture.Node]
  }

  /// The pieces asked for and how much of them is drawn (`full` or `names`, by the zoom).
  public struct Pieces: Sendable {
    public let level: String
    public let pieces: [Piece]
    /// Far out, labels the core is still to place (`picture_more`, the web's `rest`).
    public var more = false
  }

  /// What a press at a point takes (`PictureHit`, src/display/hit.rs).
  public struct Hit: Decodable, Sendable, Equatable {
    public struct Taken: Decodable, Sendable, Equatable {
      public let id: String
      public let of: String
      public let thing: String?
      /// Which part: "title", "open", "pin", "link", "label", "operator"; none, the thing itself.
      public let part: String?
      public let href: String?
      /// What a second press there is for: "open", "rename", "write", "form".
      public let twice: String?
    }
    public let hit: Taken?
    /// The innermost frame around cards the point is in, or the one whose name it is on.
    public let frame: String?
  }

  /// The open view's picture kept up (`picture_keep`), measured by the core; where the view is
  /// another than the one kept, the old picture is freed and the view kept anew.
  /// `icons`: the pictures the workspace's boxes may show; the core draws an icon only where it is
  /// told there is one, else a sign that it is gone (as the web's page tells it, `IconsKnown`).
  /// `workspace`: the session's as read already, else it is read here.
  /// `rooms`: each piece's room at any zoom is asked for too, though never of a view kept anew: that
  /// costs half a second on a thousand cards, so a view is painted first.
  public func keepPicture(icons: Icons? = nil, in workspace: Workspace? = nil, rooms: Bool = false) throws -> PictureChange {
    let (view, json) = try state()
    if let icons { try give(icons.offered(for: try workspace ?? Workspace(json: json))) }
    var anew = false
    if let kept = picture, kept.view != view {
      freePicture()
      anew = true
    }
    var asked: [(String, Data)] = [("session", it.1)]
    if let kept = picture { asked.append(("handle", Data("\(kept.handle)".utf8))) }
    let rooms = rooms && picture != nil
    if rooms { asked.append(("rooms", Data("true".utf8))) }
    let answer = try Core.measured("picture_keep", asked, measure: Core.measuredWith(Faces.bundled))
    var change: PictureChange
    do { change = try JSONDecoder().decode(PictureChange.self, from: answer) } catch { throw CoreError(try Core.said(answer)) }
    change.anew = anew || picture == nil
    change.rooms = rooms
    picture = (change.handle, view)
    return change
  }

  /// The icons there are pictures of, told the core where they are others than it was told; those
  /// the pieces draw by.
  private func give(_ offered: [String: Icon]) throws {
    for (name, icon) in offered { pictureIcons[name] = .some(icon) }
    let names = offered.keys.sorted()
    guard names != iconsGiven else { return }
    // That there is one is all the picture needs; the SVG is given the files themselves (`svg`).
    let known = try JSONSerialization.data(withJSONObject: Dictionary(uniqueKeysWithValues: names.map { ($0, "") }), options: .sortedKeys)
    let said = try Core.said(Core.ask("session_set", Core.object([it, ("platform", Core.object([("icons", known)]))])))
    guard said.isEmpty else { throw CoreError(said) }
    iconsGiven = names
  }

  /// The pieces of the kept picture: those of `ids`, or those that paint in `area`, all where neither
  /// is said, from back to front, at the zoom's level of detail; decoded here, on the session's thread.
  public func pieces(ids: [String]? = nil, area: CGRect? = nil, zoom: Double? = nil, faces: Faces? = Faces.bundled, icons: Icons? = Icons.bundled) throws -> Pieces {
    guard let kept = picture else { throw CoreError.error("no picture is kept: keepPicture first") }
    var asked: [(String, Data)] = [("handle", Data("\(kept.handle)".utf8))]
    if let ids { asked.append(("ids", try JSONSerialization.data(withJSONObject: ids))) }
    if let area { asked.append(("area", Data(#"{"x":\#(Double(area.minX)),"y":\#(Double(area.minY)),"width":\#(Double(area.width)),"height":\#(Double(area.height))}"#.utf8))) }
    if let zoom { asked.append(("zoom", Data("\(zoom)".utf8))) }
    let answer = Core.ask("picture_pieces", Core.object(asked))
    guard let raw = RawPieces(json: answer) else { throw CoreError(try Core.said(answer)) }
    return try decode(raw, faces: faces, icons: icons)
  }

  /// The core's answer of all the pieces at a zoom, as it is: for tests.
  func piecesAnswer(zoom: Double?) throws -> Data {
    guard let kept = picture else { throw CoreError.error("no picture is kept: keepPicture first") }
    var asked: [(String, Data)] = [("handle", Data("\(kept.handle)".utf8))]
    if let zoom { asked.append(("zoom", Data("\(zoom)".utf8))) }
    return Core.ask("picture_pieces", Core.object(asked))
  }

  private func decode(_ raw: RawPieces, faces: Faces?, icons: Icons?) throws -> Pieces {
    guard let faces else { throw CoreError.error("no fonts to decode a picture with") }
    // The icons the pieces name, looked up once: the workspace is read again only for a name not
    // looked up yet (its own sets are in it), so that a few pieces cost a few, however large it is.
    var named: Set<String> = []
    func walk(_ items: [Picture.Item]) { for item in items { if let icon = item.icon { named.insert(icon) }; if let inner = item.items { walk(inner) } } }
    for piece in raw.pieces { walk(piece.items) }
    if let icons, !named.isSubset(of: Set(pictureIcons.keys)) {
      let offered = icons.offered(for: try Workspace(json: try state().workspace))
      for name in named where pictureIcons[name] == nil { pictureIcons[name] = .some(offered[name]) }
    }
    var maker = Picture.Maker(faces: faces, pictures: pictureIcons.compactMapValues { $0 })
    let measure = Core.measuredWith(faces)
    try maker.layOut(raw.pieces.flatMap(\.items), measure: measure)
    let pieces = raw.pieces.map { piece in
      Piece(id: piece.id, of: piece.of, thing: piece.thing, name: piece.name, box: piece.box.cg, rect: piece.rect?.cg, faded: piece.faded ?? false,
            nodes: piece.items.compactMap { maker.node($0, Picture.Style()) })
    }
    return Pieces(level: raw.level, pieces: pieces, more: raw.more)
  }

  /// The core's answer of pieces as it is, read by `JSONSerialization`: `JSONDecoder` took three
  /// quarters of the time of decoding a picture (`Picture.Item(json:)`).
  struct RawPieces {
    struct Piece { let id: String; let of: String; let thing: String?; let name: String?; let box: Box; let rect: Box?; let faded: Bool?; let items: [Picture.Item] }
    let level: String
    let pieces: [Piece]
    let more: Bool

    init?(json: Data) {
      guard let top = (try? JSONSerialization.jsonObject(with: json)) as? NSDictionary, let level = top.object(forKey: "level") as? String, let all = top.object(forKey: "pieces") as? NSArray else { return nil }
      more = (top.object(forKey: "more") as? NSNumber)?.boolValue ?? false
      func number(_ d: NSDictionary, _ key: String) -> Double? { (d.object(forKey: key) as? NSNumber)?.doubleValue }
      func box(_ any: Any?) -> Box? {
        guard let b = any as? NSDictionary, let x = number(b, "x"), let y = number(b, "y"), let w = number(b, "width"), let h = number(b, "height") else { return nil }
        return Box(x: x, y: y, width: w, height: h)
      }
      var pieces: [Piece] = []
      pieces.reserveCapacity(all.count)
      for one in all {
        guard let one = one as? NSDictionary, let id = one.object(forKey: "id") as? String, let of = one.object(forKey: "of") as? String,
              let at = box(one.object(forKey: "box")), let items = one.object(forKey: "items") as? NSArray else { return nil }
        var read: [Picture.Item] = []
        read.reserveCapacity(items.count)
        for item in items {
          guard let item = item as? NSDictionary, let made = Picture.Item(json: item) else { return nil }
          read.append(made)
        }
        pieces.append(Piece(id: id, of: of, thing: one.object(forKey: "thing") as? String, name: one.object(forKey: "name") as? String, box: at,
                            rect: box(one.object(forKey: "rect")), faded: (one.object(forKey: "faded") as? NSNumber)?.boolValue, items: read))
      }
      self.level = level
      self.pieces = pieces
    }
  }

  /// What of the kept picture is otherwise while cards are held (`held`): the pieces as far as the
  /// hand went, those gone, and those put anew (a line laid to where the cards are, a frame grown),
  /// painted; the kept picture staying as it was.
  public struct HeldPicture: Sendable {
    public struct Moved: Sendable { public let id: String; public let by: CGSize; public let box: CGRect }
    public let moved: [Moved]
    /// What is no more while they are held, and the room it took.
    public let gone: [(id: String, was: CGRect)]
    public let put: [PictureChange.Put]
    /// What to paint of `put`, from back to front.
    public let pieces: [Piece]
  }

  /// The kept picture with `cards` where the hand has them (each card's top left), at the zoom's
  /// level of detail; decoded here, on the session's thread.
  public func heldPicture(cards: [Held.Card], zoom: Double, faces: Faces? = Faces.bundled, icons: Icons? = Icons.bundled) throws -> HeldPicture {
    guard let kept = picture else { throw CoreError.error("no picture is kept: keepPicture first") }
    let hand = try JSONSerialization.data(withJSONObject: cards.map { ["card": $0.card, "at": ["x": $0.at.x, "y": $0.at.y]] })
    let answer = try Core.measured("picture_held", [("handle", Data("\(kept.handle)".utf8)), ("cards", hand), ("zoom", Data("\(zoom)".utf8))], measure: Core.measuredWith(faces))
    struct Said: Decodable {
      struct Moved: Decodable { let id: String; let by: Point; let box: Box }
      let moved: [Moved]
      let gone: [PictureChange.Gone]
      let put: [PictureChange.Put]
    }
    guard let raw = RawPieces(json: answer), let said = try? JSONDecoder().decode(Said.self, from: answer) else { throw CoreError(try Core.said(answer)) }
    return HeldPicture(moved: said.moved.map { .init(id: $0.id, by: CGSize(width: $0.by.x, height: $0.by.y), box: $0.box.cg) },
                       gone: said.gone.map { ($0.id, $0.was.cg) }, put: said.put, pieces: try decode(raw, faces: faces, icons: icons).pieces)
  }

  /// What a press at `at` (the view's pixels) takes at the zoom, with a finger's reach or a pointer's.
  public func hit(at: CGPoint, zoom: Double, finger: Bool) throws -> Hit {
    guard let kept = picture else { throw CoreError.error("no picture is kept: keepPicture first") }
    let answer = Core.ask("picture_hit", Core.object([
      ("handle", Data("\(kept.handle)".utf8)), ("at", Session.point(at)), ("zoom", Data("\(zoom)".utf8)), ("finger", Data("\(finger)".utf8)),
    ]))
    do { return try JSONDecoder().decode(Hit.self, from: answer) } catch { throw CoreError(try Core.said(answer)) }
  }

  /// The kept picture let go of.
  func freePicture() {
    guard let kept = picture else { return }
    _ = Core.ask("picture_free", Core.object([("handle", Data("\(kept.handle)".utf8))]))
    picture = nil
    pictureIcons = [:]
    canvas = nil
  }

  /// How many pictures the core keeps on the sessions' thread: for tests, that what is let go of is freed.
  public static func picturesKept() async throws -> Int {
    try await thread.run {
      let said = try Core.said(Core.ask("picture_kept", "{}".data(using: .utf8)!))
      guard let kept = said["kept"] as? Int else { throw CoreError(said) }
      return kept
    }
  }
}
