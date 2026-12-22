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
  /// The session the app reads through (#119), and what it shows: the view open in the workspace
  /// as the session opens it, and the way back out.
  @State private var session: Session?
  @State private var shown: Session.Shown?
  /// Counts the asks of a session; an answer older than the one shown is dropped.
  @State private var asked = 0
  @State private var answered = 0
  @State private var failed: String?
  /// The view drawn, made off the main thread whenever the workspace or the view changes.
  @State private var scene: DrillgramKit.Scene?
  /// Counts the scenes asked for: an answer to an older ask is dropped.
  @State private var drawing = 0
  @State private var selected: DrillgramKit.Scene.Hit?
  /// Counts the presses of "Fit": the canvas fits the view again when it changes.
  @State private var fits = 0
  @State private var name = "Example"
  /// The file being read and played, off the main thread.
  @State private var opening: String?
  @State private var picking = false
  @Environment(\.horizontalSizeClass) private var sizeClass
  private var compact: Bool { sizeClass == .compact }
  @State private var notices = false
  @State private var searching = false
  @State private var lensing = false
  /// The step of the flow open being played, by its place; nil while it is not played.
  @State private var playing: Int?
  /// Where the steps of a flow stand over the canvas, which a fit keeps the cards clear of.
  @State private var panel: CGRect?
  @State private var keying = false
  /// The format of the file being made to share, while it is made.
  @State private var sharing: String?
  /// The card the search went to: selected and brought into sight once its view is drawn.
  @State private var revealing: String?
  @State private var reveal: Canvas.Reveal?

  var body: some View {
    NavigationStack {
      ZStack(alignment: .topTrailing) {
        if let scene {
          Canvas(scene: scene, kind: shown?.kinds[view], selected: $selected, fits: fits, reveal: reveal, played: played, panel: shown?.kinds[view] == "flow" ? panel : nil, step: { by in
            guard let at = playing, let count = shown?.flows[view]?.count else { return }
            playing = by == 0 ? nil : min(max(at + by, 0), count - 1)
          }) { open($0) }
        } else {
          ProgressView("Opening the example").frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        if let opening { ProgressView("Opening \(opening)").padding().background(.background, in: RoundedRectangle(cornerRadius: 12)).frame(maxWidth: .infinity, maxHeight: .infinity) }
        if let failed { ErrorCard(text: failed) { self.failed = nil } }
        // The lens leaves out every card the view has: said, with the way back.
        if let scene, let shown, scene.cards.isEmpty, !shown.hidden.isEmpty,
           shown.workspace.views.first(where: { $0.id == shown.view })?.positions.isEmpty == false {
          // On a card of its own: the core still draws the diagram's title where the cards were.
          VStack(spacing: 12) {
            Text("The tags leave out every card of this view.").multilineTextAlignment(.center)
            Button("Show all") { look(shown.lens.cleared) }.buttonStyle(.bordered)
          }
          .padding(20)
          .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
          .padding()
          .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
      }
      .overlay(alignment: compact ? .bottom : .topTrailing) {
        if let shown, shown.kinds[view] == "flow" {
          FlowPanel(steps: shown.flows[view] ?? [], names: names, compact: compact, playing: $playing)
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .named("canvas")) } action: { panel = $0 }
            .onDisappear { panel = nil }
        }
      }
      .coordinateSpace(.named("canvas"))
      // Where the bar is narrow, the menu of the crumbs says it instead.
      .navigationTitle(compact ? "" : title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        // The bar (#105, stage 4.2): the way back out at the left; what finds and shows a view at
        // the right, with what is seldom needed under "More"; what works on the selection and
        // the canvas below, beside what is selected.
        ToolbarItem(placement: .topBarLeading) { Trail(crumbs: crumbs, title: title, compact: compact) { show($0) } }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Search", systemImage: "magnifyingglass") { searching = true }
            .disabled(shown == nil)
            .keyboardShortcut("k", modifiers: .command)
            .accessibilityIdentifier("Search")
            .popover(isPresented: $searching) {
              SearchPanel(all: shown.map(Search.searchable(in:)) ?? []) { go(to: $0) }
                .presentationDetents([.medium, .large])
            }
        }
        ToolbarItem(placement: .topBarTrailing) {
          Menu("View") {
            ForEach(workspace?.views ?? [], id: \.id) { shown in
              let titled = self.shown?.titles[shown.id] ?? name(of: shown)
              Button(titled) { show(shown.id) }
                .accessibilityIdentifier("view: \(titled)")
            }
          }
          .accessibilityIdentifier("View")
        }
        ToolbarItem(placement: .topBarTrailing) {
          Menu {
            Button { share("png") } label: { Label("PNG", systemImage: "photo"); Text("Picture, twice the size") }
              .accessibilityIdentifier("PNG")
            Button { share("pdf") } label: { Label("PDF", systemImage: "doc.richtext"); Text("Document, to print") }
              .accessibilityIdentifier("PDF")
            Button { share("svg") } label: { Label("SVG", systemImage: "scribble"); Text("Drawing, sharp at any size") }
              .accessibilityIdentifier("SVG")
          } label: {
            if let sharing { ProgressView().accessibilityLabel("Making the \(sharing.uppercased())") } else { Label("Share", systemImage: "square.and.arrow.up") }
          }
          .disabled(sharing != nil || scene?.picture == nil)
          .accessibilityLabel("Share")
          .accessibilityValue(sharing.map { "Making the \($0.uppercased())" } ?? "")
          .accessibilityIdentifier("Share")
        }
        ToolbarItem(placement: .topBarTrailing) {
          Menu("More", systemImage: "ellipsis.circle") {
            Button("Open a file", systemImage: "folder") { picking = true }
              .disabled(opening != nil)
              .accessibilityIdentifier("Open a file")
            Button("Notices", systemImage: "info.circle") { notices = true }
              .accessibilityIdentifier("Notices")
          }
          .accessibilityIdentifier("More")
        }
        ToolbarItem(placement: .bottomBar) {
          VStack(alignment: .leading, spacing: 0) {
            Text(name).font(.footnote.weight(.semibold)).accessibilityIdentifier("workspace")
            // The primary ink: the secondary one fails Apple's contrast on the bar's glass.
            Text(said).font(.footnote).accessibilityIdentifier("selection")
          }
          .lineLimit(1)
        }
        ToolbarItem(placement: .bottomBar) {
          Button("Open", systemImage: "arrow.down.forward.and.arrow.up.backward") { if let card = selectedCard { open(card.id) } }
            .disabled(selectedCard == nil)
            .accessibilityLabel(selectedCard.map { "Open \($0.name)" } ?? "Open")
            .accessibilityIdentifier("Open")
        }
        ToolbarItem(placement: .bottomBar) {
          Button("Fit", systemImage: "arrow.up.left.and.arrow.down.right") { fits += 1 }
            .disabled(workspace == nil)
            .accessibilityIdentifier("Fit")
        }
        ToolbarItem(placement: .bottomBar) {
          // Filled while a tag is focused on, hidden or a perspective is on, as the web marks its
          // "Model views"; held, "Show all" clears it.
          Button("Tags", systemImage: shown?.lens.active == true ? "tag.fill" : "tag") { lensing.toggle() }
            .disabled(shown == nil)
            // A bar's button takes its name alone, not a value: "on" is in its name.
            .accessibilityLabel(shown?.lens.active == true ? "Tags and perspectives, on" : "Tags and perspectives")
            .accessibilityIdentifier("Tags")
            .contextMenu {
              if let lens = shown?.lens, lens.active { Button("Show all", systemImage: "eye") { look(lens.cleared) } }
            }
            .popover(isPresented: $lensing) {
              if let shown {
                LensPanel(groups: shown.workspace.tags, lens: shown.lens, count: { shown.workspace.boxes(taggedWith: $0) }) { look($0) }
              }
            }
        }
        ToolbarItem(placement: .bottomBar) {
          Button("Key", systemImage: "list.bullet.rectangle") { keying.toggle() }
            .disabled(session == nil)
            .accessibilityIdentifier("Key")
            .popover(isPresented: $keying) {
              if let session, let shown {
                KeyPanel(session: session, picture: scene?.picture, asked: "\(shown.view)\u{0}\(shown.lens)") { failed = $0 }
              }
            }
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

  private var workspace: Workspace? { shown?.workspace }
  private var view: String { shown?.view ?? "landscape" }
  private var crumbs: [Core.Crumb] { shown?.crumbs ?? [] }

  /// A workspace's file: read by the core and its log played into a new session, off the main
  /// thread. One the reference refuses says why in its words, and what was open stays.
  private func openFile(_ url: URL) {
    opening = url.lastPathComponent
    failed = nil
    ask(failing: { error in
      if case CoreError.refused(let words) = error { return words }
      return "\(url.lastPathComponent) did not open: \(error)"
    }) {
      let file = try await Task.detached {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        return try Core.readWorkspaceFile(try Data(contentsOf: url))
      }.value
      let session = try await Session.open(file)
      return (session, try await session.shown(), file.name)
    } done: { opening = nil }
  }

  /// The example of the catalogue, in a session of its own.
  private func open() {
    ask(failing: { "The example did not open: \($0). Restart the app to try again." }) {
      let session = try await Session.open(try await Task.detached { try Core.loadExample() }.value)
      return (session, try await session.shown(), "Example")
    }
  }

  /// Another view of the workspace, opened by the session, nothing selected in it.
  private func show(_ id: String) {
    guard let session else { return }
    ask(failing: { "The view did not open: \(said($0))" }) { (session, try await session.open(view: id), nil) }
  }

  /// Asks the session off the main thread; its answer is shown unless a newer one already is, and
  /// what was shown stays until then. What went wrong is said on the error card.
  private func ask(failing: @escaping (Error) -> String, _ work: @escaping () async throws -> (Session, Session.Shown, String?), done: @escaping () -> Void = {}) {
    asked += 1
    let number = asked
    Task {
      do {
        let (session, now, name) = try await work()
        done()
        guard number > answered else { return }
        answered = number
        // Another view ends the play, as on the web.
        if now.view != shown?.view { playing = nil }
        self.session = session
        if let name { self.name = name }
        shown = now
        selected = nil
        draw(now.view, of: now.workspace, through: now.lens, hidden: now.hidden)
      } catch {
        done()
        if number > answered { failed = failing(error) }
      }
    }
  }

  /// The words of a refusal as the core says them, else the error.
  private func said(_ error: Error) -> String {
    if case CoreError.refused(let words) = error { return words }
    return "\(error)."
  }

  /// The view as the core draws it through the reader's lens, laid out off the main thread; what
  /// was shown stays until then.
  private func draw(_ id: String, of workspace: Workspace, through lens: Lens, hidden: Set<String>) {
    drawing += 1
    let asked = drawing
    Task {
      let drawn = await Task.detached { DrillgramKit.Scene(workspace: workspace, view: id, lens: lens, hidden: hidden) }.value
      guard asked == drawing else { return }
      scene = drawn
      if let card = revealing {
        revealing = nil
        reveal = Canvas.Reveal(card: card, count: (reveal?.count ?? 0) + 1)
      }
      if Faces.bundled == nil { failed = "The app has lost its fonts: reinstall it to draw the diagram." }
      else if let why = drawn.failure { failed = "This view is not drawn yet: \(why)" }
    }
  }

  /// Another lens, set in the session: the view drawn again through it.
  private func look(_ lens: Lens) {
    guard let session else { return }
    ask(failing: { "The lens did not change: \(said($0))" }) { (session, try await session.set(lens), nil) }
  }

  /// The view open as a file to share: SVG as the core exports it, PNG and PDF painted from the
  /// picture shown, in the export's light theme; made off the main thread, then the system's share
  /// sheet. The button turns into a spinner at once and stays so until the sheet is up.
  private func share(_ format: String) {
    guard let session, let picture = scene?.picture, let shown else { return }
    sharing = format
    Task {
      defer { sharing = nil }
      do {
        let svg = try? await session.svg(faces: Faces.bundled, icons: Icons.bundled)
        let name = svg.map { Export.name($0.name, as: format) } ?? "\(shown.titles[shown.view] ?? "diagram").\(format)"
        let data: Data
        switch format {
        case "svg":
          guard let svg else { data = try await session.svg(faces: Faces.bundled, icons: Icons.bundled).data; break }
          data = svg.data
        case "pdf": data = try await Task.detached { try Export.pdf(picture) }.value
        default: data = try await Task.detached { try Export.png(picture) }.value
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appendingPathComponent(name)
        try data.write(to: file)
        ShareSheet.present(file)
      } catch {
        failed = "The \(format.uppercased()) could not be made: \(said(error))"
      }
    }
  }

  /// A box the search found: its view opened unless it is the one open, its card selected and
  /// brought into sight.
  private func go(to found: Search.Found) {
    searching = false
    if found.view == view {
      reveal = Canvas.Reveal(card: found.id, count: (reveal?.count ?? 0) + 1)
    } else {
      revealing = found.id
      show(found.view)
    }
  }

  /// The view inside a box, opened from its card by the session (`open_view`, `drillDown`).
  private func open(_ box: String) {
    guard let session, let workspace else { return }
    let name = workspace.model.objects.first { $0.id == box }?.name ?? box
    ask(failing: { "\(name) did not open: \(said($0))" }) { (session, try await session.open(inside: box), nil) }
  }

  /// The step being played: its ends and its number.
  private var played: Canvas.Played? {
    guard let at = playing, let steps = shown?.flows[view], steps.indices.contains(at), let from = steps[at].from, let to = steps[at].to else { return nil }
    return Canvas.Played(from: from, to: to, line: steps[at].line, step: steps[at].number)
  }

  /// The boxes' names by their ids.
  private var names: [String: String] {
    Dictionary(workspace?.model.objects.map { ($0.id, $0.name) } ?? [], uniquingKeysWith: { a, _ in a })
  }

  private var selectedCard: Workspace.Box? {
    guard case .card(let id) = selected else { return nil }
    return workspace?.model.objects.first { $0.id == id }
  }

  /// The title of the view open as the session gives it (`viewTitle`): "Overview", "Shop API: Checkout".
  private var title: String { shown?.name ?? "Drillgram" }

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

/// The way back out (`breadcrumb`): every crumb a button, the last the view shown. Where the bar
/// is narrow, a menu of them under the last one.
struct Trail: View {
  let crumbs: [Core.Crumb]
  /// The view's title, which the menu shows where the bar is narrow.
  let title: String
  let compact: Bool
  let go: (String) -> Void

  var body: some View {
    if compact, !crumbs.isEmpty {
      Menu {
        ForEach(Array(crumbs.enumerated().reversed()), id: \.offset) { at, crumb in
          Button(crumb.label) { go(crumb.viewId) }
            .accessibilityIdentifier("crumb: \(crumb.label)")
            .accessibilityAddTraits(at == crumbs.count - 1 ? .isSelected : [])
        }
      } label: {
        // Words and a sign side by side: a toolbar shows a `Label` as its icon alone.
        HStack(spacing: 4) {
          Text(title).lineLimit(1).truncationMode(.tail)
          Image(systemName: "chevron.up.chevron.down").font(.caption).accessibilityHidden(true)
        }
        .frame(maxWidth: 180)
      }
      .accessibilityLabel("Way back out, \(title)")
      .accessibilityIdentifier("Trail")
    } else {
      HStack(spacing: 4) {
        ForEach(Array(crumbs.enumerated()), id: \.offset) { at, crumb in
          if at > 0 { Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary).accessibilityHidden(true) }
          let here = at == crumbs.count - 1
          Button(crumb.label) { go(crumb.viewId) }
            .fontWeight(here ? .semibold : .regular)
            .lineLimit(1)
            .accessibilityIdentifier("crumb: \(crumb.label)")
            .accessibilityAddTraits(here ? .isSelected : [])
        }
      }
    }
  }
}

/// How the reader looks (the web's "Tags and perspectives", J12, and its sticky notes, J69): a
/// perspective of a group of tags, one at most, and sticky notes hidden. The session's, not the
/// workspace's.
struct LensPanel: View {
  @Environment(\.dismiss) private var dismiss
  let groups: [Workspace.TagGroup]
  @State var lens: Lens
  /// How many boxes have a tag.
  let count: (String) -> Int
  let set: (Lens) -> Void

  var body: some View {
    NavigationStack {
      Form {
        Section {
          Toggle("Hide sticky notes", isOn: Binding(get: { lens.notesHidden }, set: { lens.notesHidden = $0; set(lens) }))
            .accessibilityIdentifier("Hide sticky notes")
        }
        if groups.isEmpty {
          Section { Text("No tags yet.").foregroundStyle(.secondary) }
        }
        ForEach(groups, id: \.id) { group in
          Section {
            Toggle("Perspective", isOn: Binding(
              get: { lens.perspective == group.id },
              set: { lens.perspective = $0 ? group.id : nil; set(lens) }))
              .accessibilityLabel("Perspective \(group.name)")
              .accessibilityIdentifier("Perspective \(group.name)")
            ForEach(group.tags, id: \.id) { tag in
              row(of: tag)
            }
          } header: {
            Text(group.name)
          }
        }
      }
      .navigationTitle("Tags and perspectives")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        if lens.active {
          ToolbarItem(placement: .cancellationAction) {
            Button("Show all") { lens = lens.cleared; set(lens) }
              .accessibilityHint("Leaves every focus, hidden tag and perspective.")
          }
        }
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
      }
    }
    .frame(minWidth: 320, idealWidth: 380, minHeight: 320, idealHeight: 480)
    .presentationDetents([.medium, .large])
  }

  /// A tag: its name, how many boxes have it, "Focus" (only its boxes) and "Hide" (not them).
  func row(of tag: Workspace.Tag) -> some View {
    let focused = lens.focus.contains(tag.id), hidden = lens.hidden.contains(tag.id)
    return HStack(spacing: 8) {
      VStack(alignment: .leading, spacing: 0) {
        Text(tag.name)
        Text(Lens.counted(count(tag.id))).font(.footnote).foregroundStyle(.secondary)
      }
      Spacer()
      Button { lens.focus = focused ? lens.focus.filter { $0 != tag.id } : lens.focus + [tag.id]; set(lens) } label: {
        Image(systemName: focused ? "scope" : "scope").fontWeight(focused ? .bold : .regular)
          .padding(6).background(focused ? Color.accentColor.opacity(0.2) : .clear, in: RoundedRectangle(cornerRadius: 6))
      }
      .buttonStyle(.borderless)
      .accessibilityLabel("Focus \(tag.name)")
      .accessibilityHint("Shows only the boxes tagged \(tag.name).")
      .accessibilityAddTraits(focused ? .isSelected : [])
      Button { lens.hidden = hidden ? lens.hidden.filter { $0 != tag.id } : lens.hidden + [tag.id]; set(lens) } label: {
        Image(systemName: hidden ? "eye.slash.fill" : "eye.slash")
          .padding(6).background(hidden ? Color.accentColor.opacity(0.2) : .clear, in: RoundedRectangle(cornerRadius: 6))
      }
      .buttonStyle(.borderless)
      .accessibilityLabel("Hide \(tag.name)")
      .accessibilityHint("Hides the boxes tagged \(tag.name).")
      .accessibilityAddTraits(hidden ? .isSelected : [])
    }
  }
}

/// The key of the view open, as the core gives it (`read_diagram`'s `key`): each entry's words
/// and what the workspace says it means, with its sign as the core's display list draws it.
struct KeyPanel: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.colorScheme) private var scheme
  @Environment(\.displayScale) private var displayScale
  @ScaledMetric private var signSize: CGFloat = 22
  let session: Session
  let picture: Picture?
  /// The view and the lens the key is of: read again when either changes.
  let asked: String
  let fail: (String) -> Void
  @State private var entries: [Session.KeyEntry]?

  var body: some View {
    NavigationStack {
      Group {
        if let entries, entries.isEmpty {
          Text("This view has no key.").foregroundStyle(.secondary).frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if let entries {
          List(entries) { entry in
            HStack(alignment: .center, spacing: 12) {
              sign(of: entry.id).frame(width: signSize, height: signSize).accessibilityHidden(true)
              VStack(alignment: .leading, spacing: 2) {
                Text(entry.label)
                if let meaning = entry.meaning { Text(meaning).font(.footnote).foregroundStyle(.secondary) }
              }
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("key: \(entry.label)")
          }
          .listStyle(.plain)
        } else {
          ProgressView("Reading the key").frame(maxWidth: .infinity, maxHeight: .infinity)
        }
      }
      .navigationTitle("Key")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
    }
    .frame(minWidth: 320, idealWidth: 360, minHeight: 320, idealHeight: 440)
    .presentationDetents([.medium, .large])
    .task(id: asked) {
      do { entries = try await session.key() } catch {
        entries = []
        fail("The key could not be read: \(error)")
      }
    }
  }

  /// The entry's sign painted in the canvas's theme, fitted into its square.
  @ViewBuilder func sign(of entry: String) -> some View {
    if let sign = picture?.sign(of: entry) {
      let zoom = min(signSize / max(sign.width, 1), signSize / max(sign.height, 1))
      let format = UIGraphicsImageRendererFormat()
      let _ = format.scale = displayScale
      let image = UIGraphicsImageRenderer(size: CGSize(width: sign.width * zoom, height: sign.height * zoom), format: format).image { context in
        context.cgContext.scaleBy(x: zoom, y: zoom)
        Painter.paint(sign, on: ContextSurface(context.cgContext), visible: CGRect(x: 0, y: 0, width: sign.width, height: sign.height), scale: zoom * displayScale, theme: scheme == .dark ? .dark : .light)
      }
      Image(uiImage: image)
    } else {
      Color.clear
    }
  }
}

/// The system's share sheet for a file, over whatever is shown; on the iPad from the bar's right.
@MainActor enum ShareSheet {
  static func present(_ file: URL) {
    guard let window = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first, var top = window.rootViewController else { return }
    while let next = top.presentedViewController { top = next }
    let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
    if let popover = sheet.popoverPresentationController {
      popover.sourceView = top.view
      popover.sourceRect = CGRect(x: top.view.bounds.maxX - 120, y: top.view.safeAreaInsets.top, width: 1, height: 1)
      popover.permittedArrowDirections = .up
    }
    top.present(sheet, animated: true)
  }
}

/// The steps of a flow (the web's FlowSteps.vue, J13), and "Play flow", which goes through them:
/// the step's words said in a status, on and back with the buttons or the arrow keys, Escape stops.
struct FlowPanel: View {
  @Environment(\.dynamicTypeSize) private var typeSize
  private var large: Bool { typeSize.isAccessibilitySize }
  let steps: [Session.Step]
  let names: [String: String]
  let compact: Bool
  @Binding var playing: Int?
  @State private var folded = false

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack {
        Button { folded.toggle() } label: {
          HStack(spacing: 4) {
            Text("Steps").font(.headline)
            Image(systemName: "chevron.up").font(.caption).rotationEffect(.degrees(folded ? 180 : 0)).accessibilityHidden(true)
          }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Steps")
        .accessibilityHint(folded ? "Shows the steps." : "Folds the steps away.")
        Spacer()
        if playing == nil {
          Button("Play flow", systemImage: "play.fill") { playing = 0 }
            .buttonStyle(.bordered)
            .disabled(steps.isEmpty)
            .accessibilityIdentifier("Play flow")
        }
      }
      if let at = playing, steps.indices.contains(at) {
        let step = steps[at], said = words(step), between = ends(step)
        VStack(alignment: .leading, spacing: 2) {
          Text("Step \(step.number) of \(steps.count)").font(.caption).foregroundStyle(.secondary)
          Text(said).font(.body.weight(.medium))
          Text(between).font(.caption).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Step \(step.number) of \(steps.count). \(said). \(between)")
        .accessibilityAddTraits([.isStaticText, .updatesFrequently])
        .accessibilityIdentifier("Flow step")
        HStack {
          Button("Previous step", systemImage: "chevron.left") { playing = at - 1 }
            .labelStyle(.iconOnly)
            .disabled(at == 0)
          Button("Next step", systemImage: "chevron.right") { playing = at + 1 }
            .labelStyle(.iconOnly)
            .disabled(at == steps.count - 1)
          Spacer()
          // At the largest text sizes its sign alone: its word broke letter by letter.
          Button("Stop", systemImage: "stop.fill") { playing = nil }
            .labelStyle(StopLabel(large: large))
            .keyboardShortcut(.cancelAction)
            .accessibilityLabel("Stop playing")
        }
        .buttonStyle(.bordered)
      }
      if !folded {
        if steps.isEmpty {
          Text("No steps yet.").foregroundStyle(.secondary)
        } else {
          ScrollView {
            VStack(alignment: .leading, spacing: 2) {
              ForEach(Array(steps.enumerated()), id: \.offset) { i, step in
                Text("\(step.number). \(words(step))")
                  .frame(maxWidth: .infinity, alignment: .leading)
                  .padding(.horizontal, 6).padding(.vertical, 4)
                  .background(playing == i ? Color.accentColor.opacity(0.18) : .clear, in: RoundedRectangle(cornerRadius: 6))
                  .accessibilityAddTraits(playing == i ? .isSelected : [])
              }
            }
          }
          .frame(maxHeight: compact ? 120 : 260)
        }
      }
    }
    .padding(12)
    .frame(width: compact ? nil : large ? 480 : 320)
    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("Flow")
    .padding(12)
    .onChange(of: playing) { _, now in
      guard let now, steps.indices.contains(now) else { return }
      AccessibilityNotification.Announcement("Step \(steps[now].number) of \(steps.count). \(words(steps[now]))").post()
    }
  }

  /// A step's words and its technology: "Loads the basket [RESP]".
  func words(_ step: Session.Step) -> String {
    step.technology.map { "\(step.text) [\($0)]" } ?? step.text
  }

  /// Between which cards, in its direction: "Checkout to Basket".
  func ends(_ step: Session.Step) -> String {
    guard let from = step.from, let to = step.to else { return "" }
    return "\(names[from] ?? from) to \(names[to] ?? to)"
  }
}

/// Stop's look: its sign and word, or its sign alone at the largest text sizes.
struct StopLabel: LabelStyle {
  let large: Bool
  func makeBody(configuration: Configuration) -> some View {
    if large { configuration.icon } else { HStack { configuration.icon; configuration.title } }
  }
}

/// The search's field and what it finds (the web's `ObjectSearch.vue`): every box on a view, by a
/// part of its name, where it is when that is another view; a tap goes to it.
struct SearchPanel: View {
  @Environment(\.dynamicTypeSize) private var typeSize
  private var large: Bool { typeSize.isAccessibilitySize }
  let all: [Search.Found]
  let pick: (Search.Found) -> Void
  @State private var text = ""
  @FocusState private var focused: Bool

  var body: some View {
    let results = Search.matching(text, in: all)
    VStack(spacing: 0) {
      HStack {
        Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
        TextField("Search", text: $text, prompt: Text("Find an object by its title"))
          .focused($focused)
          .textInputAutocapitalization(.never)
          .autocorrectionDisabled()
          .submitLabel(.go)
          .onSubmit { if let first = results.first { pick(first) } }
          .accessibilityIdentifier("Search")
      }
      .padding(12)
      Divider()
      if results.isEmpty {
        Text("No object found.").foregroundStyle(.secondary).padding().frame(maxWidth: .infinity, alignment: .leading)
        Spacer(minLength: 0)
      } else {
        List(results) { found in
          let said = found.where ?? Search.kinds[found.kind] ?? found.kind
          Button { pick(found) } label: {
            // At the largest text sizes where it is goes under the name, whole.
            if large {
              VStack(alignment: .leading, spacing: 2) {
                Text(found.name).foregroundStyle(.primary)
                Text(said).font(.footnote).foregroundStyle(.secondary)
              }
            } else {
              HStack {
                Text(found.name).foregroundStyle(.primary)
                Spacer()
                Text(said).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
              }
            }
          }
          .accessibilityLabel("\(found.name), \(said)")
          .accessibilityIdentifier("found: \(found.name)")
        }
        .listStyle(.plain)
      }
    }
    .frame(minWidth: 320, idealWidth: large ? 560 : 380, minHeight: 360, idealHeight: large ? 720 : 480)
    .onAppear { focused = true }
  }
}

/// The canvas of DrillgramKit in SwiftUI.
struct Canvas: UIViewRepresentable {
  let scene: DrillgramKit.Scene
  /// The kind of view it is: a flow and an interaction have no minimap.
  let kind: String?
  @Binding var selected: DrillgramKit.Scene.Hit?
  let fits: Int
  /// A card to select and bring into sight, again each time its count grows.
  struct Reveal: Equatable { let card: String; let count: Int }
  let reveal: Reveal?
  /// The step of a flow being played: its two cards and its number.
  struct Played: Equatable { let from: String; let to: String; let line: String?; let step: Int }
  let played: Played?
  /// A panel over the canvas that a fit keeps clear.
  let panel: CGRect?
  /// The keys while a flow is played: -1 back, 1 on, 0 stop.
  var step: ((Int) -> Void)? = nil
  let open: (String) -> Void

  final class Coordinator { var fits = 0; var reveal = 0; var played: Played? }
  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> CanvasView {
    let view = CanvasView(scene: scene)
    view.kind = kind
    view.onSelect = { selected = $0 }
    view.onOpen = open
    context.coordinator.fits = fits
    context.coordinator.reveal = reveal?.count ?? 0
    return view
  }

  func updateUIView(_ view: CanvasView, context: Context) {
    if view.kind != kind { view.kind = kind }
    // A new scene is a new picture: another view, or the same through another lens.
    if view.scene.picture !== scene.picture || view.scene.cards != scene.cards || view.scene.lines != scene.lines {
      view.show(scene)
      context.coordinator.played = nil
    }
    view.onStep = played == nil ? nil : step
    if view.panel != panel { view.panel = panel }
    if context.coordinator.played != played {
      context.coordinator.played = played
      view.play(from: played?.from, to: played?.to, line: played?.line, step: played?.step)
    }
    view.onSelect = { selected = $0 }
    view.onOpen = open
    if context.coordinator.fits != fits {
      context.coordinator.fits = fits
      view.fit(animated: !UIAccessibility.isReduceMotionEnabled)
    }
    if let reveal, context.coordinator.reveal != reveal.count {
      context.coordinator.reveal = reveal.count
      view.reveal(reveal.card)
    }
  }
}
