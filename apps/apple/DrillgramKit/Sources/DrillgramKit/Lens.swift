import Foundation

/// How the reader looks at a workspace (J12, J69; apps/web scene/reader.ts `TagLens` and the notes
/// hidden): a perspective, a group of tags whose tag every card shows, and sticky notes hidden.
/// The session's state, not a change of the workspace. Focus on tags and tags hidden wait for the
/// core to say which boxes they leave out: that rule (`hiddenOf`) is the session's own and not
/// asked from outside it.
public struct Lens: Sendable, Equatable {
  /// The id of the tag group looked through.
  public var perspective: String?
  public var notesHidden: Bool

  public init(perspective: String? = nil, notesHidden: Bool = false) {
    self.perspective = perspective
    self.notesHidden = notesHidden
  }

  /// The lens as the session says it (`session_shown`'s `lens`).
  struct Said: Decodable { let focus: [String]; let hidden: [String]; let perspective: String? }

  init(_ said: Said, notesHidden: Bool) {
    self.init(perspective: said.perspective, notesHidden: notesHidden)
  }

  /// The session's lens (`session_set`): `{focus, hidden, perspective}`.
  var session: Data {
    var lens: [String: Any] = ["focus": [String](), "hidden": [String]()]
    if let perspective { lens["perspective"] = perspective }
    return try! JSONSerialization.data(withJSONObject: lens, options: .sortedKeys)
  }

  /// What a scene and a display list are drawn with (`input`): the notes hidden and the
  /// perspective's group, as the workspace holds it; a group that is not there is no perspective.
  public func input(in workspace: Workspace) throws -> Data {
    var input = Data(#"{"notesHidden":\#(notesHidden)"#.utf8)
    if let group = workspace.tags.first(where: { $0.id == perspective }) {
      input.append(Data(#","perspective":"#.utf8))
      input.append(try JSONEncoder().encode(group))
    }
    input.append(Data("}".utf8))
    return input
  }
}
