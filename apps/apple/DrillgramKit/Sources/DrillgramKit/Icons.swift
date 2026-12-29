import Foundation

/// The icons the app carries (apps/apple/bin/icons: the web's library, each file's bytes as they
/// are, in `icons.bin` at the places `icons.json` says, the web's `NOTICE.txt`, and
/// `catalogue.json`, what the core is given of them), read by `Icon` when first asked for; with the pictures of a workspace's own sets (#104). Only what `Icon`
/// draws is offered to the core.
public final class Icons: @unchecked Sendable {
  /// The app's own, in its bundle; nil where it has none.
  public static let bundled: Icons? = Bundle.main.url(forResource: "icons", withExtension: nil).map { Icons(directory: $0) }

  /// The names of the library's icons.
  public let names: Set<String>
  private let blob: Data
  private let directory: URL
  private let index: [String: (Int, Int)]
  private let lock = NSLock()
  private var read: [String: Icon?] = [:]

  public init(directory: URL) {
    self.directory = directory
    let places = (try? JSONDecoder().decode([String: [Int]].self, from: Data(contentsOf: directory.appendingPathComponent("icons.json")))) ?? [:]
    index = places.compactMapValues { $0.count == 2 ? ($0[0], $0[1]) : nil }
    names = Set(index.keys)
    blob = (try? Data(contentsOf: directory.appendingPathComponent("icons.bin"), options: .mappedIfSafe)) ?? Data()
  }

  /// The licences' notice that goes with the icons (`tech-icons/NOTICE.txt` of the web).
  public static func notice(in directory: URL? = Bundle.main.url(forResource: "icons", withExtension: nil)) -> String? {
    directory.flatMap { try? String(contentsOf: $0.appendingPathComponent("NOTICE.txt"), encoding: .utf8) }
  }

  /// What the core is given of the app's icons (`appIcons`, `catalogue.json` of bin/icons): each
  /// one's name, title, set and licence as the web's library has them. Read when asked: half a
  /// megabyte, given once.
  public func catalogue() -> Data? { try? Data(contentsOf: directory.appendingPathComponent("catalogue.json")) }

  /// A file of the library as it is.
  public func data(named name: String) -> Data? {
    guard let (at, length) = index[name], at >= 0, length >= 0, at + length <= blob.count else { return nil }
    return blob.subdata(in: at..<at + length)
  }

  /// An icon of the library as drawn; nil for one it does not have or `Icon` does not draw.
  public func icon(named name: String) -> Icon? {
    lock.lock(); defer { lock.unlock() }
    if let known = read[name] { return known }
    let icon = data(named: name).flatMap { try? Icon.read($0) }
    read[name] = icon
    return icon
  }

  /// An icon by the name a box takes (the picker's, `set_box_icons`'): one of the library, or
  /// `prefix:name` of one of the workspace's own sets.
  public func icon(named name: String, in workspace: Workspace?) -> Icon? {
    guard let colon = name.firstIndex(of: ":") else { return icon(named: name) }
    let prefix = String(name[..<colon]), own = String(name[name.index(after: colon)...])
    guard let workspace, let json = try? JSONSerialization.jsonObject(with: workspace.json) as? [String: Any] else { return nil }
    let set = (json["iconSets"] as? [[String: Any]] ?? []).first { $0["prefix"] as? String == prefix }
    return ((set?["icons"] as? [String: String])?[own]).flatMap(custom)
  }

  private func custom(_ svg: String) -> Icon? {
    let key = "\u{0}" + svg
    lock.lock(); defer { lock.unlock() }
    if let known = read[key] { return known }
    let icon = try? Icon.read(svg)
    read[key] = icon
    return icon
  }

  /// The pictures a workspace's views may show, by name: the icons its boxes and frames name that
  /// the library has, and those of its own sets (`prefix:name`), each one `Icon` draws.
  public func offered(for workspace: Workspace) -> [String: Icon] {
    var found: [String: Icon] = [:]
    for (name, file) in files(for: workspace) {
      if let icon = file.custom.flatMap(custom) ?? (file.custom == nil ? icon(named: name) : nil) { found[name] = icon }
    }
    return found
  }

  /// The files of the icons a workspace names, as they are, by name: as a session takes them for
  /// an SVG (`platform.icons`), `data:` URLs, which any reader of SVG draws.
  public func urls(for workspace: Workspace) -> [String: String] {
    files(for: workspace).reduce(into: [:]) { urls, entry in
      let bytes = entry.value.custom.map { Data($0.utf8) } ?? data(named: entry.key)
      if let bytes { urls[entry.key] = "data:image/svg+xml;base64,\(bytes.base64EncodedString())" }
    }
  }

  /// Each icon a workspace names that the library or one of its own sets has; a set's with its SVG.
  private func files(for workspace: Workspace) -> [String: (custom: String?, Void)] {
    var found: [String: (custom: String?, Void)] = [:]
    guard let json = try? JSONSerialization.jsonObject(with: workspace.json) as? [String: Any] else { return found }
    var sets: [String: String] = [:]
    for set in json["iconSets"] as? [[String: Any]] ?? [] {
      guard let prefix = set["prefix"] as? String, let icons = set["icons"] as? [String: String] else { continue }
      for (name, svg) in icons { sets["\(prefix):\(name)"] = svg }
    }
    var named: Set<String> = []
    func walk(_ value: Any) {
      if let object = value as? [String: Any] {
        for (key, inner) in object {
          if key == "iconSets" { continue }
          if key == "icons", let list = inner as? [String] { named.formUnion(list) } else if key == "icon", let one = inner as? String { named.insert(one) } else { walk(inner) }
        }
      } else if let list = value as? [Any] {
        for inner in list { walk(inner) }
      }
    }
    walk(json)
    for name in named {
      if let svg = sets[name] { found[name] = (svg, ()) } else if names.contains(name) { found[name] = (nil, ()) }
    }
    return found
  }
}
