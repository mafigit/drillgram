import Foundation

/// How the reader looks at a workspace (J12, J69; apps/web scene/reader.ts `TagLens` and the notes
/// hidden): a perspective, a group of tags whose tag every card shows, and sticky notes hidden.
/// The session's state, not a change of the workspace. Focus on tags and tags hidden wait for the
/// core to say which boxes they leave out: that rule (`hiddenOf`) is the session's own and not
/// How the reader looks at a workspace (J12, J69; apps/web scene/reader.ts `TagLens` and the notes
/// hidden): tags focused on and tags hidden, a perspective (a group of tags whose tag every card
/// shows) and sticky notes hidden. The session's state, not a change of the workspace; which boxes
/// it leaves out is the session's to say (`session_shown`'s `hidden`).
public struct Lens: Sendable, Equatable {
  /// The ids of the tags focused on and of the tags hidden.
  public var focus: [String]
  public var hidden: [String]
  /// The id of the tag group looked through.
  public var perspective: String?
  public var notesHidden: Bool

  public init(focus: [String] = [], hidden: [String] = [], perspective: String? = nil, notesHidden: Bool = false) {
    self.focus = focus
    self.hidden = hidden
    self.perspective = perspective
    self.notesHidden = notesHidden
  }

  /// The lens as the session says it (`session_shown`'s `lens`).
  struct Said: Decodable { let focus: [String]; let hidden: [String]; let perspective: String? }

  init(_ said: Said, notesHidden: Bool) {
    self.init(focus: said.focus, hidden: said.hidden, perspective: said.perspective, notesHidden: notesHidden)
  }

  /// Whether a tag is focused on, hidden or a perspective is on (the web's `tagged`); notes hidden
  /// are a lens of their own.
  public var active: Bool { !focus.isEmpty || !hidden.isEmpty || perspective != nil }

  /// The tags left alone: what "Show all" leaves (the web's `clear`).
  public var cleared: Lens { Lens(notesHidden: notesHidden) }

  /// "1 box", "2 boxes" (TagsPanel.vue's `counted`).
  public static func counted(_ boxes: Int) -> String { boxes == 1 ? "1 box" : "\(boxes) boxes" }

  /// The session's lens (`session_set`): `{focus, hidden, perspective}`.
  var session: Data {
    var lens: [String: Any] = ["focus": focus, "hidden": hidden]
    if let perspective { lens["perspective"] = perspective }
    return try! JSONSerialization.data(withJSONObject: lens, options: .sortedKeys)
  }

  /// What a scene and a display list are drawn with (`input`): the boxes the session says the lens
  /// leaves out, the notes hidden and the perspective's group as the workspace holds it; a group
  /// that is not there is no perspective.
  public func input(in workspace: Workspace, hidden boxes: Set<String> = []) throws -> Data {
    var input = Data(#"{"notesHidden":\#(notesHidden)"#.utf8)
    if !boxes.isEmpty {
      input.append(Data(#","hidden":"#.utf8))
      input.append(try JSONEncoder().encode(workspace.model.objects.map(\.id).filter(boxes.contains)))
    }
    if let group = workspace.tags.first(where: { $0.id == perspective }) {
      input.append(Data(#","perspective":"#.utf8))
      input.append(try JSONEncoder().encode(group))
    }
    input.append(Data("}".utf8))
    return input
  }
}
