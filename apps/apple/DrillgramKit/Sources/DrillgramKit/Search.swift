import Foundation

/// The search of the web (`ObjectSearch.vue`, `searchable` and `viewShowing` in DiagramEditor.vue):
/// every box that a view shows, found by a part of its name. That rule is the web's and lives in
/// TypeScript alone, not in the core; this is its plain equivalent, for what the app shows.
public enum Search {
  public struct Found: Sendable, Equatable, Identifiable {
    public let id: String
    public let name: String
    public let kind: String
    /// The view it is gone to on: the view open if it shows it, else the first that does.
    public let view: String
    /// That view's title, the core's; nil when it is the view open.
    public let `where`: String?

    public init(id: String, name: String, kind: String, view: String, where: String?) {
      self.id = id; self.name = name; self.kind = kind; self.view = view; self.where = `where`
    }
  }

  /// `KIND_LABEL` of the web (scene/kinds.ts): what a box is, said where it is on the view open.
  public static let kinds = [
    "box": "Box", "person": "Person", "softwareSystem": "Software System", "container": "Container",
    "component": "Component", "code": "Code", "infrastructureNode": "Infrastructure Node", "deploymentNode": "Deployment Node",
  ]

  /// Every box a view of the workspace shows, as the session shows it, in the model's order.
  public static func searchable(in shown: Session.Shown) -> [Found] {
    let views = shown.workspace.views
    let open = views.first { $0.id == shown.view }
    return shown.workspace.model.objects.compactMap { box in
      let on = open?.positions[box.id] != nil ? shown.view : views.first { $0.positions[box.id] != nil }?.id
      guard let on else { return nil }
      return Found(id: box.id, name: box.name, kind: box.kind, view: on, where: on == shown.view ? nil : shown.titles[on] ?? on)
    }
  }

  /// Those whose name holds what was typed, whatever its case, the first 50.
  public static func matching(_ text: String, in all: [Found]) -> [Found] {
    let wanted = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    return Array(all.lazy.filter { wanted.isEmpty || $0.name.lowercased().contains(wanted) }.prefix(50))
  }
}
