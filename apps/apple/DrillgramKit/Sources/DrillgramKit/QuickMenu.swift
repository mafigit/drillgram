import Foundation

/// The quick menu (J34, `session_editor`'s `quickMenu`, the web's ring): on the empty canvas the
/// shapes this reader picked last (the app keeps them), the plain box where there are none, and
/// "Add existing object"; on a card Open, Edit, Icons, Connect to… and Delete, as the core offers
/// them; nothing on the canvas while locked, Open alone on a card.
extension Session {
  /// A shape picked, kept by the app for the quick menu.
  public struct Picked: Codable, Sendable, Equatable, Hashable {
    public let library, label: String
    public init(library: String, label: String) { (self.library, self.label) = (library, label) }
  }

  public struct QuickItem: Decodable, Sendable, Equatable, Identifiable {
    /// "0"… a shape, else "existing", "open", "edit", "icons", "connect", "delete".
    public let key: String
    public let says: String
    /// A shape's: what "+" adds, with its library.
    public let shape: Shape?
    public let disabled: Bool?
    public let destructive: Bool?
    public var id: String { key }
  }

  /// `card`: the ring of that card; none, the empty canvas's, with the shapes picked last.
  public func quickMenu(card: String? = nil, recent: [Picked] = [], appIcons: @Sendable () -> Data? = { Icons.bundled?.catalogue() }) throws -> [QuickItem] {
    struct Said: Decodable { let items: [QuickItem] }
    var asked: [(String, Data)] = [("recent", try JSONEncoder().encode(recent))]
    if let card { asked.append(("card", Core.text(card))) }
    return try JSONDecoder().decode(Said.self, from: try editor("quickMenu", asked, appIcons: appIcons)).items
  }

  /// The shapes kept after a pick: that one first, then the others the menu's shapes had, each once.
  public static func picked(_ shape: Picked, after offered: [Picked]) -> [Picked] {
    [shape] + offered.filter { $0 != shape }
  }
}
