import DrillgramKit
import SwiftUI

/// The hints of the workspace (J87, the web's HintsPanel), the core's panel (`Session.hints`): each
/// hint in its words, a press opens its view with its card or line; its pencil the card's form too,
/// to put it right; "Ignore here" and each rule set's switch give the core's event. What changes
/// something is shown only while the workspace may be changed and the past is not viewed.
struct HintsPanel: View {
  let panel: Session.Hints
  let go: (Session.Hints.Hint) -> Void
  /// None while it may not be changed.
  let edit: ((Session.Hints.Hint) -> Void)?
  /// An event of the core's given (`session_event`); none while it may not be changed.
  let give: ((RawObject) -> Void)?

  var body: some View {
    NavigationStack {
      List {
        if !panel.ruleSets.isEmpty {
          Section {
            ForEach(panel.ruleSets) { set in
              Toggle(set.says, isOn: Binding(get: { set.on }, set: { _ in if let event = set.event { give?(event) } }))
                .disabled(give == nil || set.event == nil)
                .accessibilityHint(set.about)
            }
          }
        }
        Section {
          if let none = panel.none {
            Text(none).foregroundStyle(.secondary)
          }
          ForEach(panel.hints) { hint in
            HStack(alignment: .firstTextBaseline) {
              Button { go(hint) } label: {
                Label(hint.message, systemImage: hint.warning ? "exclamationmark.triangle" : "lightbulb")
                  .frame(maxWidth: .infinity, alignment: .leading)
                  .contentShape(Rectangle())
              }
              .accessibilityHint(hint.go)
              if let edit, let offer = hint.edit, hint.box != nil {
                Button(offer.says, systemImage: "pencil") { edit(hint) }
                  .labelStyle(.iconOnly)
                  .buttonStyle(.borderless)
                  .frame(minWidth: 44, minHeight: 44)
                  .contentShape(Rectangle())
                  .accessibilityHint(offer.about)
              }
              if let give, let offer = hint.ignore, let event = offer.event {
                Button(offer.says, systemImage: "eye.slash") { give(event) }
                  .labelStyle(.iconOnly)
                  .buttonStyle(.borderless)
                  .frame(minWidth: 44, minHeight: 44)
                  .contentShape(Rectangle())
                  .accessibilityHint(offer.about)
              }
            }
          }
        }
      }
      .navigationTitle(panel.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .status) { Text(panel.count).foregroundStyle(.secondary) } }
    }
    .frame(minWidth: 360, idealWidth: 420, minHeight: 240, idealHeight: 420)
  }
}
