import DrillgramKit
import SwiftUI

@main struct DrillgramApp: App {
  var body: some SwiftUI.Scene {
    WindowGroup { WorkspaceScreen() }
  }
}

/// A workspace on one screen: the example, a view of it at a time, what is selected, the way
/// back out of the boxes it is inside.
struct WorkspaceScreen: View {
  @State private var workspace: Workspace?
  @State private var failed: String?
  @State private var view = "landscape"
  @State private var selected: DrillgramKit.Scene.Hit?
  /// Counts the presses of "Fit": the canvas fits the view again when it changes.
  @State private var fits = 0
  @State private var crumbs: [Core.Crumb] = []

  var body: some View {
    NavigationStack {
      ZStack(alignment: .topTrailing) {
        if let workspace {
          Canvas(scene: DrillgramKit.Scene(workspace: workspace, view: view), selected: $selected, fits: fits) { open($0) }
        } else {
          ProgressView("Opening the example").frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        if let failed { ErrorCard(text: failed) { self.failed = nil } }
      }
      .navigationTitle(title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
          HStack(spacing: 4) {
            ForEach(Array(crumbs.enumerated()), id: \.offset) { at, crumb in
              if at > 0 { Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary).accessibilityHidden(true) }
              let here = at == crumbs.count - 1
              Button(crumb.label) { show(crumb.viewId) }
                .fontWeight(here ? .semibold : .regular)
                .accessibilityIdentifier("crumb: \(crumb.label)")
                .accessibilityAddTraits(here ? .isSelected : [])
            }
          }
        }
        ToolbarItem(placement: .bottomBar) {
          Text(said).font(.footnote).foregroundStyle(.secondary).accessibilityIdentifier("selection")
        }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Open", systemImage: "arrow.down.forward.and.arrow.up.backward") { if let card = selectedCard { open(card.id) } }
            .disabled(selectedCard == nil)
            .accessibilityLabel(selectedCard.map { "Open \($0.name)" } ?? "Open")
            .accessibilityIdentifier("Open")
        }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Fit", systemImage: "arrow.up.left.and.arrow.down.right") { fits += 1 }
            .disabled(workspace == nil)
            .accessibilityIdentifier("Fit")
        }
        ToolbarItem(placement: .topBarTrailing) {
          Menu("View") {
            ForEach(workspace?.views ?? [], id: \.id) { shown in
              Button(name(of: shown)) { show(shown.id) }
            }
          }
          .accessibilityIdentifier("View")
        }
      }
    }
    .task { open() }
  }

  private func open() {
    do { workspace = try Core.loadExample(); show(view) } catch { failed = "The example did not open: \(error). Restart the app to try again." }
  }

  /// Another view of the workspace, nothing selected in it, and the way back out of it.
  private func show(_ id: String) {
    guard let workspace else { return }
    view = id
    selected = nil
    do { crumbs = try Core.breadcrumb(of: id, in: workspace) } catch { crumbs = []; failed = "The way back out is not there: \(error)." }
  }

  /// The view inside a box, opened from its card (`drillDown`).
  private func open(_ box: String) {
    guard let workspace else { return }
    let name = workspace.model.objects.first { $0.id == box }?.name ?? box
    do {
      switch try Core.drillDown(into: box, from: view, in: workspace) {
      case .view(let opened, let id): self.workspace = opened; show(id)
      case .none: failed = "\(name) opens onto nothing here."
      }
    } catch { failed = "\(name) did not open: \(error)." }
  }

  private var selectedCard: Workspace.Box? {
    guard case .card(let id) = selected else { return nil }
    return workspace?.model.objects.first { $0.id == id }
  }

  private var title: String { workspace?.views.first { $0.id == view }.map(name(of:)) ?? "Drillgram" }

  private var said: String {
    switch selected {
    case .card(let id): "Selected: \(workspace?.model.objects.first { $0.id == id }?.name ?? id)"
    case .line(let id):
      if let workspace, case let scene = DrillgramKit.Scene(workspace: workspace, view: view), let line = scene.lines.first(where: { $0.id == id }) {
        "Selected: \(scene.said(of: line))"
      } else { "Nothing selected" }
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
  let fits: Int
  let open: (String) -> Void

  final class Coordinator { var fits = 0 }
  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> CanvasView {
    let view = CanvasView(scene: scene)
    view.onSelect = { selected = $0 }
    view.onOpen = open
    context.coordinator.fits = fits
    return view
  }

  func updateUIView(_ view: CanvasView, context: Context) {
    if view.scene.cards != scene.cards || view.scene.lines != scene.lines { view.show(scene) }
    view.onSelect = { selected = $0 }
    view.onOpen = open
    if context.coordinator.fits != fits {
      context.coordinator.fits = fits
      view.fit(animated: !UIAccessibility.isReduceMotionEnabled)
    }
  }
}
