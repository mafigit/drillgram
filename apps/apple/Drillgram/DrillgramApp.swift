import DrillgramKit
import SwiftUI

@main struct DrillgramApp: App {
  var body: some SwiftUI.Scene {
    WindowGroup { WorkspaceScreen() }
  }
}

/// A workspace on one screen: the example, a view of it at a time, what is selected.
struct WorkspaceScreen: View {
  @State private var workspace: Workspace?
  @State private var failed: String?
  @State private var view = "landscape"
  @State private var selected: DrillgramKit.Scene.Hit?

  var body: some View {
    NavigationStack {
      ZStack(alignment: .topTrailing) {
        if let workspace {
          Canvas(scene: DrillgramKit.Scene(workspace: workspace, view: view), selected: $selected)
        } else {
          ProgressView("Opening the example").frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        if let failed { ErrorCard(text: failed) { self.failed = nil } }
      }
      .navigationTitle(title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .bottomBar) {
          Text(said).font(.footnote).foregroundStyle(.secondary).accessibilityIdentifier("selection")
        }
        ToolbarItem(placement: .topBarTrailing) {
          Menu("View") {
            ForEach(workspace?.views ?? [], id: \.id) { shown in
              Button(name(of: shown)) { view = shown.id; selected = nil }
            }
          }
          .accessibilityIdentifier("View")
        }
      }
    }
    .task { open() }
  }

  private func open() {
    do { workspace = try Core.loadExample() } catch { failed = "The example did not open: \(error). Restart the app to try again." }
  }

  private var title: String { workspace?.views.first { $0.id == view }.map(name(of:)) ?? "Drillgram" }

  private var said: String {
    switch selected {
    case .card(let id): "Selected: \(workspace?.model.objects.first { $0.id == id }?.name ?? id)"
    case .line(let id): "Line \(id)"
    case nil: "Nothing selected"
    }
  }

  /// A view's own name, else the name of the box it looks into, else "Landscape".
  private func name(of view: Workspace.View) -> String {
    if let name = view.name { return name }
    if let scope = view.scope, let box = workspace?.model.objects.first(where: { $0.id == scope }) { return box.name }
    return "Landscape"
  }
}

/// What went wrong, on a card in the top right corner (docs/agents/design.md). It goes by itself
/// after 8 seconds, or by its button.
struct ErrorCard: View {
  let text: String
  let close: () -> Void
  var body: some View {
    HStack(alignment: .top) {
      Text(text).font(.callout)
      Button("Close", systemImage: "xmark", action: close).labelStyle(.iconOnly)
    }
    .padding(12)
    .background(.background, in: RoundedRectangle(cornerRadius: 12))
    .shadow(radius: 8)
    .padding()
    .frame(maxWidth: 360)
    .accessibilityElement(children: .contain)
    .accessibilityAddTraits(.isStaticText)
    .task { try? await Task.sleep(for: .seconds(8)); close() }
  }
}

/// The canvas of DrillgramKit in SwiftUI.
struct Canvas: UIViewRepresentable {
  let scene: DrillgramKit.Scene
  @Binding var selected: DrillgramKit.Scene.Hit?

  func makeUIView(context: Context) -> CanvasView {
    let view = CanvasView(scene: scene)
    view.onSelect = { selected = $0 }
    return view
  }

  func updateUIView(_ view: CanvasView, context: Context) {
    if view.scene.cards != scene.cards || view.scene.lines != scene.lines { view.scene = scene }
    view.onSelect = { selected = $0 }
  }
}
