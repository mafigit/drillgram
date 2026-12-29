import DrillgramKit
import SwiftUI

/// The hints of the workspace (J87, the web's HintsPanel): what breaks a rule of the notation its
/// shapes come from, one line each in the core's words (`Session.hints`). Soft: a hint refuses
/// nothing. A press opens its view with its card or line; its pencil, while the workspace may be
/// changed, the card's form too, to put it right. "Ignore here" and switching a rule set off are
/// the core's still to say.
struct HintsPanel: View {
  let hints: [Session.Hints.Hint]
  let go: (Session.Hints.Hint) -> Void
  /// None while it may not be changed.
  let edit: ((Session.Hints.Hint) -> Void)?

  /// The web's count: "1 hint", "3 hints".
  static func count(_ n: Int) -> String { n == 1 ? "1 hint" : "\(n) hints" }

  var body: some View {
    NavigationStack {
      List(hints) { hint in
        HStack(alignment: .firstTextBaseline) {
          Button { go(hint) } label: {
            Label(hint.message, systemImage: hint.warning ? "exclamationmark.triangle" : "lightbulb")
              .frame(maxWidth: .infinity, alignment: .leading)
              .contentShape(Rectangle())
          }
          .accessibilityHint(hint.box != nil ? "Open its view and select it" : "Open its view and its label")
          if let edit, hint.box != nil {
            Button("Open its form", systemImage: "pencil") { edit(hint) }
              .labelStyle(.iconOnly)
              .buttonStyle(.borderless)
              .frame(minWidth: 44, minHeight: 44)
              .contentShape(Rectangle())
          }
        }
      }
      .navigationTitle("Hints")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .status) { Text(Self.count(hints.count)).foregroundStyle(.secondary) } }
    }
    .frame(minWidth: 360, idealWidth: 420, minHeight: 240, idealHeight: 420)
  }
}
