import DrillgramKit
import SwiftUI

/// "Model graph" (J98, the web's model graph): the whole model as a force-directed graph, read-only.
/// What it draws and where each node goes are the core's (`Session.modelGraph`, `Core.graphLayout`),
/// laid out off the main thread while a busy sign says so. A press on a node keeps it and its
/// neighbours clear (every edge either way) and fades the rest; a pinch zooms, a drag pans, "Fit"
/// shows all of it again; "Open on its diagram" opens the box where it stands.
struct ModelGraphSheet: View {
  let session: Session
  /// The box opened on its diagram.
  let open: (String) -> Void
  let failed: (String) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var drawn: (graph: ModelGraph, placed: ModelGraph.Placed)?
  @State private var focus: String?
  @State private var zoom: CGFloat = 1
  @State private var pan: CGSize = .zero
  @GestureState private var pinching: CGFloat = 1
  @GestureState private var dragging: CGSize = .zero

  var body: some View {
    NavigationStack {
      Group {
        if let drawn {
          GeometryReader { space in graph(drawn.graph, drawn.placed, in: space.size) }
            .clipped()
        } else {
          ProgressView("Laying out the graph")
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityIdentifier("laying out")
        }
      }
      .navigationTitle("Model graph")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } }
        ToolbarItem(placement: .primaryAction) {
          Button("Fit", systemImage: "arrow.up.left.and.arrow.down.right") { withAnimation { zoom = 1; pan = .zero } }
            .disabled(drawn == nil)
        }
        // The graph's file (J98): SVG and JSON as the core writes them, PNG the app's own picture of
        // it; each through the share sheet.
        ToolbarItem(placement: .primaryAction) {
          Menu("Export", systemImage: "square.and.arrow.up") {
            Button("SVG") { export(.svg) }
            Button("PNG") { export(.png) }
            Button("JSON") { export(.json) }
          }
          .disabled(drawn == nil)
          .accessibilityIdentifier("Export")
        }
        if let focus {
          ToolbarItem(placement: .primaryAction) {
            Button("Open on its diagram") { dismiss(); open(focus) }
          }
        }
      }
    }
    .task {
      do {
        let graph = try await session.modelGraph()
        let layout = graph.layout
        let placed = try await Task.detached { try Core.graphLayout(layout) }.value
        drawn = (graph, placed)
      } catch {
        failed("The model graph could not be drawn: \(error)")
        dismiss()
      }
    }
  }

  /// The graph's file shared (J98): named and written as the core says (`graphFile`, with the places
  /// shown); a PNG is the app's picture of the graph as drawn here, at twice its size, under the name
  /// the core gives it. Made off the main thread but for the picture.
  private func export(_ format: Session.GraphFormat) {
    guard let drawn else { return }
    let places = Dictionary(zip(drawn.graph.nodes.map(\.id), drawn.placed.places), uniquingKeysWith: { a, _ in a })
    Task {
      do {
        let file = try await session.graphFile(format, places: places)
        let data: Data
        if format == .png {
          guard let png = picture(drawn.graph, drawn.placed) else { failed("The PNG of the graph could not be made."); return }
          data = png
        } else {
          data = Data(file.text.utf8)
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent(file.name)
        try data.write(to: url)
        #if DEBUG
        // The journeys read what is shared from the path they give (ModelGraphJourney).
        if let path = ProcessInfo.processInfo.environment["DRILLGRAM_SHARED_FILE"] { try? data.write(to: URL(fileURLWithPath: path)) }
        #endif
        ShareSheet.present(url)
      } catch {
        failed("The graph's \(format.rawValue.uppercased()) could not be made: \(error)")
      }
    }
  }

  /// The graph as drawn here, all of it alike with a margin, at twice its size, on white in the light
  /// look: not as the sheet shows it, with a node in focus, zoomed or dark.
  private func picture(_ graph: ModelGraph, _ placed: ModelGraph.Placed) -> Data? {
    let boxes = zip(graph.nodes, placed.places).map { node, at in CGRect(x: at.x - node.width / 2, y: at.y - node.height / 2, width: node.width, height: node.height) }
    let all = boxes.reduce(CGRect.null) { $0.union($1) }.insetBy(dx: -40, dy: -40)
    guard !all.isNull else { return nil }
    // Still and in the light look, as the SVG shows it: on white, dark words and lines.
    let renderer = ImageRenderer(content: self.graph(graph, placed, in: all.size, still: true)
      .frame(width: all.width, height: all.height).background(Color.white).environment(\.colorScheme, .light))
    renderer.scale = 2
    return renderer.uiImage?.pngData()
  }

  /// The ids clear while a node is pressed: it and those an edge joins it to, either way.
  private func clear(_ graph: ModelGraph) -> Set<String>? {
    guard let focus else { return nil }
    var ids: Set<String> = [focus]
    for edge in graph.edges where edge.from == focus || edge.to == focus { ids.insert(edge.from); ids.insert(edge.to) }
    return ids
  }

  /// `still`: the picture of a PNG, all of the graph alike, without the reader's focus, zoom or pan.
  private func graph(_ graph: ModelGraph, _ placed: ModelGraph.Placed, in size: CGSize, still: Bool = false) -> some View {
    // The graph fitted into the sheet at most at 1×, then the reader's zoom and pan.
    let boxes = zip(graph.nodes, placed.places).map { node, at in CGRect(x: at.x - node.width / 2, y: at.y - node.height / 2, width: node.width, height: node.height) }
    let all = boxes.reduce(CGRect.null) { $0.union($1) }.insetBy(dx: -24, dy: -24)
    let fit = all.isNull ? 1 : min(1, size.width / all.width, size.height / all.height)
    let scale = still ? fit : fit * zoom * pinching
    let moved = still ? .zero : CGSize(width: pan.width + dragging.width, height: pan.height + dragging.height)
    let shift = CGSize(width: size.width / 2 - all.midX * scale + moved.width,
                       height: size.height / 2 - all.midY * scale + moved.height)
    let place = { (p: CGPoint) in CGPoint(x: p.x * scale + shift.width, y: p.y * scale + shift.height) }
    let clear = still ? nil : clear(graph)
    let chosen = still ? nil : focus
    let looks = Dictionary(graph.key.edges.map { ($0.type, $0) }, uniquingKeysWith: { a, _ in a })
    return ZStack(alignment: .topLeading) {
      SwiftUI.Canvas { context, _ in
        for (edge, line) in zip(graph.edges, placed.lines) {
          guard let line else { continue }
          let (a, b) = (place(CGPoint(x: line.x1, y: line.y1)), place(CGPoint(x: line.x2, y: line.y2)))
          var path = Path()
          path.move(to: a)
          path.addLine(to: b)
          let look = looks[edge.type]
          let faded = clear.map { !($0.contains(edge.from) && $0.contains(edge.to)) } ?? false
          let ink = GraphicsContext.Shading.color(.primary.opacity(faded ? 0.15 : 0.6))
          context.stroke(path, with: ink, style: StrokeStyle(lineWidth: CGFloat(look?.width ?? 1), dash: look?.pattern ?? []))
          // A connection runs from its source to its target: an arrowhead at the target.
          if edge.type == "connection", hypot(b.x - a.x, b.y - a.y) > 1 {
            let angle = atan2(b.y - a.y, b.x - a.x), side: CGFloat = 8
            var head = Path()
            head.move(to: b)
            head.addLine(to: CGPoint(x: b.x - side * cos(angle - .pi / 7), y: b.y - side * sin(angle - .pi / 7)))
            head.addLine(to: CGPoint(x: b.x - side * cos(angle + .pi / 7), y: b.y - side * sin(angle + .pi / 7)))
            head.closeSubpath()
            context.fill(head, with: ink)
          }
        }
      }
      .accessibilityHidden(true)
      ForEach(Array(zip(graph.nodes, boxes)), id: \.0.id) { node, box in
        let at = place(CGPoint(x: box.midX, y: box.midY))
        Button { focus = focus == node.id ? nil : node.id } label: {
          VStack(spacing: 1) {
            Text(node.name).font(.system(size: 13 * scale, weight: .semibold)).lineLimit(1)
            Text(node.type).font(.system(size: 10 * scale)).foregroundStyle(.secondary).lineLimit(1)
          }
          .frame(width: box.width * scale, height: box.height * scale)
          .background(RoundedRectangle(cornerRadius: 8 * scale).fill(.background))
          .overlay(RoundedRectangle(cornerRadius: 8 * scale).stroke(chosen == node.id ? Color.accentColor : .secondary, lineWidth: chosen == node.id ? 2 : 1))
        }
        .buttonStyle(.plain)
        .opacity(clear.map { $0.contains(node.id) ? 1 : 0.25 } ?? 1)
        .position(at)
        .accessibilityLabel("\(node.name), \(node.type)")
        .accessibilityIdentifier("node: \(node.name)")
        .accessibilityAddTraits(focus == node.id ? .isSelected : [])
      }
    }
    .frame(width: size.width, height: size.height)
    .contentShape(Rectangle())
    .gesture(MagnifyGesture().updating($pinching) { value, state, _ in state = value.magnification }
      .onEnded { zoom = max(0.2, min(8, zoom * $0.magnification)) })
    .simultaneousGesture(DragGesture(minimumDistance: 8).updating($dragging) { value, state, _ in state = value.translation }
      .onEnded { pan.width += $0.translation.width; pan.height += $0.translation.height })
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("model graph")
  }
}
