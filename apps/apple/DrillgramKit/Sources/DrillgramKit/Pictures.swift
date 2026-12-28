import CoreGraphics
import Foundation

/// The pictures on Home's rows (J160): a workspace's Overview, small, as the core gives it
/// (`example_rule`'s `preview`) and `Examples.picture` draws it, read and drawn off the main thread at
/// the size a row shows. One that cannot be drawn (its file gone or no workspace, nothing on its
/// Overview) is none, never an error in the way. The store keeps `limit` of them, the least used
/// going first; a caller's key says what it is of (its file as it is now), so a changed one is drawn
/// anew.
public actor Pictures {
  /// A picture handed back from where it was drawn.
  public struct Drawn: @unchecked Sendable, Equatable {
    public let image: CGImage
    /// What it is said as, the core's ("Harbour map: its Overview").
    public let says: String
    public init(image: CGImage, says: String) {
      self.image = image
      self.says = says
    }
  }

  public static let home = Pictures(limit: 48)

  private let limit: Int
  private var store: [String: Drawn] = [:]
  /// The keys, the least used first.
  private var used: [String] = []

  public init(limit: Int) { self.limit = limit }

  /// The caller's keys of the pictures kept, for tests.
  var kept: [String] { used.map { String($0.prefix { $0 != "|" }) } }

  /// The picture of the workspace whose file `read` gives, `size` points at `scale`.
  public func picture(key: String, named name: String, size: CGSize, scale: CGFloat, theme: Theme, read: @Sendable () throws -> Data) -> Drawn? {
    let full = "\(key)|\(name)|\(Int(size.width))x\(Int(size.height))@\(scale)|\(theme.id)"
    if let drawn = store[full] {
      used.removeAll { $0 == full }
      used.append(full)
      return drawn
    }
    guard let file = try? Core.readWorkspaceFile(read()),
          let workspace = try? Core.open(file),
          let shown = try? Examples.preview(of: workspace, named: name),
          let image = Examples.picture(shown.preview, in: shown.frame, size: size, scale: scale, theme: theme) else { return nil }
    let drawn = Drawn(image: image, says: shown.says)
    store[full] = drawn
    used.append(full)
    while used.count > limit { store[used.removeFirst()] = nil }
    return drawn
  }
}
