/// What a box can be, in the web's words and order (`KIND_LABEL` in scene/kinds.ts, `KIND_ABOUT`
/// and the libraries Basic and C4 in components/canvas/kinds.ts), and the colours a card takes
/// (`FILL_COLOURS` in packages/model, named as the web's swatches name them).
public enum Kinds {
  public struct Kind: Sendable, Identifiable, Equatable {
    public let id: String
    public let label: String
    public let about: String
  }

  public static let all: [Kind] = [
    Kind(id: "box", label: "Box", about: "Anything, with a name and a description"),
    Kind(id: "person", label: "Person", about: "A user, actor or role"),
    Kind(id: "softwareSystem", label: "Software System", about: "Something one team builds and owns; opens into its containers"),
    Kind(id: "container", label: "Container", about: "An application or data store of a system; opens into its components"),
    Kind(id: "component", label: "Component", about: "A part of a container behind an interface"),
    Kind(id: "code", label: "Code", about: "A piece of code: a class, an interface, a function, a table"),
    Kind(id: "infrastructureNode", label: "Infrastructure Node", about: "A DNS service, load balancer or firewall: on deployment views only"),
    Kind(id: "deploymentNode", label: "Deployment Node", about: "A server, virtual machine or Docker container; opens into what is deployed on it"),
  ]

  public static func label(of kind: String) -> String { all.first { $0.id == kind }?.label ?? kind }

  /// The colours of a card, in the order of the web's swatches.
  public static let colours = ["yellow", "orange", "red", "pink", "purple", "blue", "teal", "green", "grey"]

  /// "Red", as a swatch is named; nil is "No colour".
  public static func name(of colour: String?) -> String {
    guard let colour, let first = colour.first else { return "No colour" }
    return first.uppercased() + colour.dropFirst()
  }
}
