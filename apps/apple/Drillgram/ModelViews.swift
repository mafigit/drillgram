import DrillgramKit
import SwiftUI

/// "Model tree", "Dependency matrix" and "Requirements" under View (J98, J88, J144): read-only, also
/// while locked, every word and line the core's (`Session.modelTree`, `dependencyMatrix`,
/// `requirements`). A box pressed is opened where the core says (`open`, `boxShownAt`).
struct ModelViewSheet: View {
  /// Which: "tree", "matrix" or "requirements", as the core's menu keys them.
  let key: String
  let session: Session
  let open: (String) -> Void
  let failed: (String) -> Void
  let said: (Error) -> String
  @Environment(\.dismiss) private var dismiss
  @State private var tree: Session.ModelTree?
  @State private var filter = ""
  @State private var matrix: Session.Matrix?
  @State private var hideEmpty = false
  @State private var picked: Picked?
  @State private var requirements: Session.Requirements?

  /// A cell of the matrix pressed: what it lists.
  struct Picked: Identifiable, Hashable {
    let title: String
    let lines: [String]
    var id: String { title }
  }

  var body: some View {
    NavigationStack {
      Group {
        switch key {
        case "tree": treeShown
        case "matrix": matrixShown
        default: requirementsShown
        }
      }
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } } }
      .navigationDestination(item: $picked) { cell in
        List(Array(cell.lines.enumerated()), id: \.offset) { Text($0.element) }
          .navigationTitle(cell.title)
      }
    }
  }

  private func opened(_ box: String) {
    dismiss()
    open(box)
  }

  // MARK: The tree

  @ViewBuilder private var treeShown: some View {
    List {
      if let tree {
        TextField(tree.filter.placeholder, text: $filter)
          .textInputAutocapitalization(.never)
          .autocorrectionDisabled()
          .accessibilityLabel(tree.filter.says)
          .accessibilityIdentifier(tree.filter.says)
        if let none = tree.none { Text(none).foregroundStyle(.secondary) }
        ForEach(Self.flat(tree.lines), id: \.line.key) { item in
          Button { opened(item.line.id) } label: {
            Text(item.line.says)
              .padding(.leading, CGFloat(item.depth) * 18)
              .frame(maxWidth: .infinity, alignment: .leading)
          }
          .help(item.line.about)
          .accessibilityIdentifier("line: \(item.line.name)")
        }
      } else {
        ProgressView()
      }
    }
    .navigationTitle(tree?.title ?? "")
    .task(id: filter) {
      do { tree = try await session.modelTree(filter: filter) } catch { failed(said(error)) }
    }
  }

  /// The lines in order, each with how deep it stands.
  static func flat(_ lines: [Session.ModelTree.Line], depth: Int = 0) -> [(line: Session.ModelTree.Line, depth: Int)] {
    lines.flatMap { [($0, depth)] + flat($0.children, depth: depth + 1) }
  }

  // MARK: The matrix

  @ViewBuilder private var matrixShown: some View {
    Group {
      if let matrix {
        ScrollView([.horizontal, .vertical]) {
          VStack(alignment: .leading, spacing: 12) {
            Text(matrix.about).font(.footnote).foregroundStyle(.secondary)
            Toggle(matrix.hides, isOn: $hideEmpty).fixedSize()
            if let none = matrix.none {
              Text(none).foregroundStyle(.secondary)
            } else {
              grid(matrix)
            }
          }
          .padding()
        }
      } else {
        ProgressView()
      }
    }
    .navigationTitle(matrix?.title ?? "")
    .task(id: hideEmpty) {
      do { matrix = try await session.dependencyMatrix(hideEmpty: hideEmpty) } catch { failed(said(error)) }
    }
  }

  private func grid(_ matrix: Session.Matrix) -> some View {
    Grid(alignment: .center, horizontalSpacing: 4, verticalSpacing: 4) {
      GridRow {
        Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
        ForEach(matrix.columns) { column in
          Text(column.name).font(.caption.bold()).lineLimit(2).frame(width: 72)
        }
      }
      ForEach(matrix.rows) { row in
        GridRow {
          Text(row.name).font(.caption.bold()).frame(maxWidth: 160, alignment: .leading)
          ForEach(Array(matrix.columns.enumerated()), id: \.element.id) { at, _ in
            cell(row.cells.first { $0.column == at }, own: row.own == at)
          }
        }
      }
    }
  }

  @ViewBuilder private func cell(_ cell: Session.Matrix.Cell?, own: Bool) -> some View {
    let shape = RoundedRectangle(cornerRadius: 6)
    if let cell {
      Button { picked = Picked(title: cell.title, lines: cell.lines) } label: {
        Text("\(cell.count)").frame(width: 72, height: 36).background(Color.accentColor.opacity(0.18), in: shape)
      }
      .accessibilityLabel(cell.says)
    } else {
      shape.fill(own ? Color.secondary.opacity(0.25) : Color.secondary.opacity(0.06)).frame(width: 72, height: 36)
        .accessibilityHidden(true)
    }
  }

  // MARK: The requirements

  @ViewBuilder private var requirementsShown: some View {
    List {
      if let requirements {
        Text(requirements.about).font(.footnote).foregroundStyle(.secondary)
        if let none = requirements.none { Text(none).foregroundStyle(.secondary) }
        ForEach(requirements.rows) { row in
          let values = [row.shortName, row.name, row.text, row.satisfiedBy, row.verifiedBy]
          Button { opened(row.id) } label: {
            VStack(alignment: .leading, spacing: 4) {
              HStack(alignment: .firstTextBaseline) {
                if !row.shortName.isEmpty { Text(row.shortName).font(.caption.monospaced()).foregroundStyle(.secondary) }
                Text(row.name).font(.body.bold())
              }
              if !row.text.isEmpty { Text(row.text).font(.callout) }
              ForEach(Array(zip(requirements.columns, values).dropFirst(3)), id: \.0) { column, value in
                if !value.isEmpty { Text("\(column): \(value)").font(.caption).foregroundStyle(.secondary) }
              }
            }
            .padding(.leading, CGFloat(row.depth) * 18)
            .frame(maxWidth: .infinity, alignment: .leading)
          }
          .help(row.about)
          // Each column's name with its value, as the grid's head says them.
          .accessibilityLabel(zip(requirements.columns, values).map { "\($0): \($1)" }.joined(separator: ", "))
          .accessibilityIdentifier("requirement: \(row.name)")
        }
      } else {
        ProgressView()
      }
    }
    .navigationTitle(requirements?.title ?? "")
    .task {
      do { requirements = try await session.requirements() } catch { failed(said(error)) }
    }
  }
}

/// A dialog of "Model views" asked for, by the core's key.
struct ModelViewAsk: Identifiable, Equatable {
  let key: String
  var id: String { key }
}

/// What the menu of "Model views" is asked again on: another session, a change, the lock.
struct ModelViewsAsked: Equatable {
  let session: ObjectIdentifier?
  let place: Session.Place?
  let locked: Bool?
}
