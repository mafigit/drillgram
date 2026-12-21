import DrillgramKit
import SwiftUI
import UniformTypeIdentifiers

@main struct DrillgramApp: App {
  var body: some SwiftUI.Scene {
    WindowGroup { WorkspaceScreen() }
  }
}

/// A workspace on one screen: the example or a workspace's file, a view of it at a time, what is
/// selected, the way back out of the boxes it is inside.
struct WorkspaceScreen: View {
  @State private var workspace: Workspace?
  @State private var failed: String?
  @State private var view = "landscape"
  /// The view drawn, made off the main thread whenever the workspace or the view changes.
  @State private var scene: DrillgramKit.Scene?
  /// Counts the scenes asked for: an answer to an older ask is dropped.
  @State private var drawing = 0
  @State private var selected: DrillgramKit.Scene.Hit?
  /// Counts the presses of "Fit": the canvas fits the view again when it changes.
  @State private var fits = 0
  @State private var crumbs: [Core.Crumb] = []
  @State private var name = "Example"
  /// The file being read and played, off the main thread.
  @State private var opening: String?
  @State private var picking = false
  @State private var notices = false

  var body: some View {
    NavigationStack {
      ZStack(alignment: .topTrailing) {
        if let scene {
          Canvas(scene: scene, selected: $selected, fits: fits) { open($0) }
        } else {
          ProgressView("Opening the example").frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        if let opening { ProgressView("Opening \(opening)").padding().background(.background, in: RoundedRectangle(cornerRadius: 12)).frame(maxWidth: .infinity, maxHeight: .infinity) }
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
          Text(name).font(.footnote.weight(.semibold)).accessibilityIdentifier("workspace")
        }
        ToolbarItem(placement: .bottomBar) {
          Text(said).font(.footnote).foregroundStyle(.secondary).accessibilityIdentifier("selection")
        }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Open a file", systemImage: "folder") { picking = true }
            .disabled(opening != nil)
            .accessibilityIdentifier("Open a file")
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
          Button("Notices", systemImage: "info.circle") { notices = true }
            .accessibilityIdentifier("Notices")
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
    .task {
      open()
      // How the journeys hand a file over, as Files' "Open in" does (FileJourney).
      if let path = ProcessInfo.processInfo.environment["DRILLGRAM_OPEN_FILE"] { openFile(URL(fileURLWithPath: path)) }
    }
    .onOpenURL { openFile($0) }
    .sheet(isPresented: $notices) { Notices() }
    .fileImporter(isPresented: $picking, allowedContentTypes: [.json]) { picked in
      switch picked {
      case .success(let url): openFile(url)
      case .failure(let error): failed = "The file did not open: \(error.localizedDescription)"
      }
    }
  }

  /// A workspace's file, read and its log played by the core off the main thread; one the
  /// reference refuses says why in its words, and what was open stays.
  private func openFile(_ url: URL) {
    opening = url.lastPathComponent
    failed = nil
    Task {
      let read = await Task.detached { () -> Result<(String, Workspace), Error> in
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        return Result {
          let file = try Core.readWorkspaceFile(try Data(contentsOf: url))
          return (file.name, try Core.open(file))
        }
      }.value
      opening = nil
      switch read {
      case .success(let (name, opened)):
        self.name = name
        workspace = opened
        show(opened.views.contains { $0.id == "landscape" } ? "landscape" : opened.views.first?.id ?? "landscape")
      case .failure(CoreError.refused(let words)): failed = words
      case .failure(let error): failed = "\(url.lastPathComponent) did not open: \(error)"
      }
    }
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
    draw(id, of: workspace)
  }

  /// The view as the core draws it, laid out off the main thread; what was shown stays until then.
  private func draw(_ id: String, of workspace: Workspace) {
    drawing += 1
    let asked = drawing
    Task {
      let drawn = await Task.detached { DrillgramKit.Scene(workspace: workspace, view: id) }.value
      guard asked == drawing else { return }
      scene = drawn
      if Faces.bundled == nil { failed = "The app has lost its fonts: reinstall it to draw the diagram." }
      else if let why = drawn.failure { failed = "This view is not drawn yet: \(why)" }
    }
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
      if let scene, let line = scene.lines.first(where: { $0.id == id }) {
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

/// What the licences of the icons the app carries ask to go with them: the web's notice of them
/// (docs/icon-licences.md), line by line.
struct Notices: View {
  @Environment(\.dismiss) private var dismiss
  private let lines = (Icons.notice() ?? "The notice of the icons is missing: reinstall the app.").components(separatedBy: "\n")

  var body: some View {
    NavigationStack {
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
            Text(line.isEmpty ? " " : line).font(.footnote.monospaced()).textSelection(.enabled)
          }
        }
        .padding()
      }
      .navigationTitle("Notices of the icons")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
    }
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
