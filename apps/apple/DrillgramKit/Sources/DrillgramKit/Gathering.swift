import Foundation

/// People and software systems gathered from the user's other workspaces (J99), as the web's
/// dialog gathers them: the tool (`gather_workspaces`, or `update_from_sources`) asked in rounds,
/// the client giving the workspaces it knows and then what those chosen say, each read from its file
/// after its last writes (`landscape_of`). What reads comes in as one change; each that does not is
/// said by its name (`gatherSaid`), and where none reads nothing changes.
public enum Gathering {
  /// Another workspace: one of the app's folder, or a file of Files by its URL.
  public struct Other: Sendable {
    public let id: String
    public let name: String
    public let file: URL
    public let folder: FolderServer?
    public init(id: String, name: String, file: URL, folder: FolderServer?) {
      self.id = id
      self.name = name
      self.file = file
      self.folder = folder
    }
  }

  /// What is offered: the workspaces of the folder, then the files on Recent that are found; one
  /// gone, or closed for now, is not. A file's id is Recent's, told apart from the folder's.
  public static func others(folder: FolderServer = .inThisApp, recent: RecentFiles = .inThisApp) async throws -> [Other] {
    let kept = try await folder.workspaces().map { Other(id: $0.id, name: $0.name, file: folder.file(of: $0.id), folder: folder) }
    let files = try await recent.listed().compactMap { entry -> Other? in
      guard case .here(let url) = entry.state else { return nil }
      return Other(id: "file:\(entry.id)", name: entry.name, file: url, folder: nil)
    }
    return kept + files
  }

  public struct Done: Sendable {
    /// The session after it; none where nothing came in.
    public let shown: Session.Shown?
    public let said: Session.GatherSaid?
  }

  /// `chosen` (ids) gathered onto the Overview; `update`: what was gathered before, read again.
  public static func gather(into session: Session, chosen: [String], from others: [Other], update: Bool = false) async throws -> Done {
    let tool = update ? "update_from_sources" : "gather_workspaces"
    let arguments = try JSONSerialization.data(withJSONObject: update ? [:] : ["workspaces": chosen])
    var client: [(String, Data)] = [("workspaces", try JSONSerialization.data(withJSONObject: others.map { ["id": $0.id, "name": $0.name] }))]
    var said: (read: Int, unread: [String], later: [String], broken: [String])?
    for _ in 0..<3 {
      let (answer, wants) = try await session.call(tool, arguments, client: client)
      if answer != nil {
        let shown = try await session.shown()
        guard let said, !(said.unread + said.later + said.broken).isEmpty else { return Done(shown: shown, said: nil) }
        return Done(shown: shown, said: try await session.gatherSaid(read: said.read, unread: said.unread, later: said.later, broken: said.broken))
      }
      guard let wants, let asked = try JSONSerialization.jsonObject(with: wants) as? [[String: Any]] else { break }
      for want in asked where want["want"] as? String == "landscapes" {
        let chosen = (want["chosen"] as? [[String: Any]] ?? []).map { (id: $0["workspace"] as? String ?? "", name: $0["name"] as? String ?? "") }
        let read = await landscapes(chosen, from: others)
        said = (read.sources.count, read.unread, read.later, read.broken)
        if read.sources.isEmpty {
          return Done(shown: nil, said: try await session.gatherSaid(read: 0, unread: read.unread, later: read.later, broken: read.broken))
        }
        // What reads comes in; what does not is said after, not a refusal of the rest.
        let given: [String: Any] = ["sources": read.sources, "unread": [String](), "later": [String](), "broken": [String]()]
        client.append(("landscapes", try JSONSerialization.data(withJSONObject: given)))
      }
    }
    throw CoreError.refused("Gathering asked for what this app does not give.")
  }

  struct Read: @unchecked Sendable {
    var sources: [Any] = []
    var unread: [String] = []
    var later: [String] = []
    var broken: [String] = []
  }

  /// Each chosen one's landscape, read from its file once its last writes are done.
  static func landscapes(_ chosen: [(id: String, name: String)], from others: [Other]) async -> Read {
    var read = Read()
    for one in chosen {
      guard let other = others.first(where: { $0.id == one.id }) else { read.unread.append(one.name); continue }
      if let folder = other.folder { await folder.settled(for: other.id) } else { await Kept.settled(at: other.file) }
      let scoped = other.file.startAccessingSecurityScopedResource()
      defer { if scoped { other.file.stopAccessingSecurityScopedResource() } }
      // Sorted as the web's `readLandscapes`: no log read is gone, a change the core does not take
      // is of a later version, anything else broke.
      guard let data = try? Data(contentsOf: other.file), let file = try? Core.readWorkspaceFile(data) else {
        read.unread.append(other.name)
        continue
      }
      let asked = Core.object([("entries", file.entries), ("workspace", Core.text(other.id)), ("name", Core.text(other.name))])
      let answer = (try? JSONSerialization.jsonObject(with: Core.ask("landscape_of", asked))) as? [String: Any]
      if let source = answer?["source"] { read.sources.append(source) }
      else if answer?["unported"] != nil { read.later.append(other.name) }
      else { read.broken.append(other.name) }
    }
    return read
  }
}
