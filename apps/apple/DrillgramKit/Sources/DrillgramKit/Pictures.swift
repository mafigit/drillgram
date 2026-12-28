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

  /// Whether a file's content is on the device: one of iCloud that is not (or is an older copy)
  /// gets no picture, and nothing is fetched for one.
  public static func onDevice(ubiquitous: Bool?, status: URLUbiquitousItemDownloadingStatus?) -> Bool {
    ubiquitous != true || status == .current
  }

  public static func onDevice(_ url: URL) -> Bool {
    let values = try? url.resourceValues(forKeys: [.isUbiquitousItemKey, .ubiquitousItemDownloadingStatusKey])
    return onDevice(ubiquitous: values?.isUbiquitousItem, status: values?.ubiquitousItemDownloadingStatus)
  }

  /// The caller's keys of the pictures kept, for tests.
  var kept: [String] { used.map { String($0.prefix { $0 != "|" }) } }

  /// The picture of the workspace whose file `read` gives, `size` points at `scale`: from the store,
  /// else read and drawn outside it (a slow file holds up no other), nothing read or drawn once the
  /// task is cancelled (its row gone).
  public nonisolated func picture(key: String, named name: String, size: CGSize, scale: CGFloat, theme: Theme, read: @Sendable () throws -> Data) async -> Drawn? {
    let full = "\(key)|\(name)|\(Int(size.width))x\(Int(size.height))@\(scale)|\(theme.id)"
    if let drawn = await stored(full) { return drawn }
    guard !Task.isCancelled, let data = try? read() else { return nil }
    guard !Task.isCancelled, let drawn = Self.drawn(data, named: name, size: size, scale: scale, theme: theme) else { return nil }
    await keep(drawn, as: full)
    return drawn
  }

  private func stored(_ full: String) -> Drawn? {
    guard let drawn = store[full] else { return nil }
    used.removeAll { $0 == full }
    used.append(full)
    return drawn
  }

  private func keep(_ drawn: Drawn, as full: String) {
    if store[full] == nil { used.append(full) }
    store[full] = drawn
    while used.count > limit { store[used.removeFirst()] = nil }
  }

  /// A workspace's file drawn: none where it does not read or its Overview is empty.
  static func drawn(_ data: Data, named name: String, size: CGSize, scale: CGFloat, theme: Theme) -> Drawn? {
    guard let file = try? Core.readWorkspaceFile(data),
          let workspace = try? Core.open(file),
          let shown = try? Examples.preview(of: workspace, named: name),
          let image = Examples.picture(shown.preview, in: shown.frame, size: size, scale: scale, theme: theme) else { return nil }
    return Drawn(image: image, says: shown.says)
  }
}
