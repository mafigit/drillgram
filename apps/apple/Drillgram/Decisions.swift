import DrillgramKit
import SwiftUI

/// What the panel of decisions opens on: every decision, or those about one box (its badge pressed).
struct DecisionsAsk: Identifiable, Equatable {
  let id = UUID()
  var about: String? = nil
}

/// The panel of architecture decisions (J101, the web's decisions panel): the list, one opened, the
/// form. What it lists, offers and says is the core's (`Session.decisions`, `decision`,
/// `decisionForm`), asked off the main thread and again after every answer; what is offered only
/// while the session is not locked the core leaves out itself.
struct DecisionsSheet: View {
  let session: Session
  /// Grows with every answer to a change: what is shown is asked again.
  let answers: Int
  @State var about: String?
  /// A tool of the session: one change.
  let change: (String, [String: Any]) -> Void
  /// What the form wrote, saved through the app; told the decision it opens, none where nothing was.
  let save: (_ day: String, _ written: [String: String], _ number: Int?, _ boxes: [String]?, _ opened: @escaping (Int?) -> Void) -> Void
  /// A box opened where it stands: that view, its card selected.
  let openBox: (_ view: String, _ box: String) -> Void
  /// An error card's words; an error in them.
  let failed: (String) -> Void
  let said: (Error) -> String
  let share: (Session.DecisionsFile) -> Void

  @Environment(\.dismiss) private var dismiss
  @State private var status: String?
  @State private var list: Session.Decisions?
  @State private var path: [Int] = []
  @State private var form: FormAsk?

  struct FormAsk: Identifiable {
    let id = UUID()
    let form: Session.DecisionForm
    let number: Int?
  }

  /// Today on this device's calendar, as the core takes a day.
  static var today: String {
    let format = DateFormatter()
    format.calendar = Calendar(identifier: .gregorian)
    format.locale = Locale(identifier: "en_US_POSIX")
    format.dateFormat = "yyyy-MM-dd"
    return format.string(from: Date())
  }

  var body: some View {
    NavigationStack(path: $path) {
      List {
        if let list {
          if let about = list.about {
            Section {
              HStack {
                Text(about.says).frame(maxWidth: .infinity, alignment: .leading)
                Button(about.all) { self.about = nil }
                  .accessibilityHint(about.allSays)
                  .buttonStyle(.borderless)
              }
            }
          }
          Section {
            Picker(list.words.filter, selection: $status) {
              ForEach(list.filters) { filter in Text(filter.says).tag(filter.status) }
            }
            .accessibilityIdentifier("Filter by status")
          }
          Section(list.words.list) {
            if let none = list.none { Text(none).foregroundStyle(.secondary) }
            ForEach(list.decisions) { one in
              NavigationLink(value: one.number) {
                VStack(alignment: .leading, spacing: 2) {
                  Text("\(one.adr): \(one.title)").foregroundStyle(.primary)
                  Text(one.says).font(.caption).foregroundStyle(.secondary)
                }
              }
              .accessibilityIdentifier("decision: \(one.adr)")
            }
          }
        } else {
          ProgressView()
        }
      }
      .navigationTitle(list?.title ?? "")
      .navigationBarTitleDisplayMode(.inline)
      .navigationDestination(for: Int.self) { number in
        DecisionView(session: session, number: number, answers: answers, change: change, openBox: { view, box in dismiss(); openBox(view, box) },
                     failed: failed, said: said, edit: { askForm(number: number) }, open: { path.append($0) }, gone: { if path.last == number { path.removeLast() } },
                     close: { dismiss() })
      }
      .toolbar {
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
        if let export = list?.export {
          ToolbarItem(placement: .secondaryAction) {
            Button(export.says, systemImage: "square.and.arrow.up") { exportFile() }
              .disabled(!export.ready)
              .accessibilityHint(export.about)
              .accessibilityIdentifier("Export as Markdown")
          }
        }
        if let add = list?.add {
          ToolbarItem(placement: .primaryAction) {
            Button(add.says, systemImage: "plus") { askForm(number: nil) }
              .accessibilityIdentifier("New decision")
          }
        }
      }
      .onKeyPress(.escape) { dismiss(); return .handled }
    }
    .task(id: "\(about ?? "")|\(status ?? "")|\(answers)") {
      let (about, status) = (about, status)
      do { list = try await session.decisions(about: about, status: status) } catch {
        failed("The decisions could not be read: \(said(error))")
      }
    }
    .sheet(item: $form) { asked in
      DecisionFormSheet(asked: asked.form) { written, done in
        save(Self.today, written, asked.number, asked.form.boxes) { opens in
          done()
          guard let opens else { return }
          form = nil
          if path.last != opens { path.append(opens) }
        }
      }
    }
  }

  /// The form, of the decision `number`, else of a new one about the cards selected or the box the
  /// list is about.
  private func askForm(number: Int?) {
    let about = about
    Task {
      do {
        if let read = try await session.decisionForm(day: Self.today, number: number, about: number == nil ? about : nil) { form = FormAsk(form: read, number: number) }
      } catch {
        failed("The form did not open: \(said(error))")
      }
    }
  }

  private func exportFile() {
    Task {
      do { share(try await session.decisionsFile()) } catch { failed("The decisions were not exported: \(said(error))") }
    }
  }
}

/// One decision, opened (`Session.decision`): its status, what supersedes it and what it supersedes,
/// its sections, the boxes and connections it is about; and while not locked what can be done.
struct DecisionView: View {
  let session: Session
  let number: Int
  let answers: Int
  let change: (String, [String: Any]) -> Void
  let openBox: (_ view: String, _ box: String) -> Void
  let failed: (String) -> Void
  let said: (Error) -> String
  let edit: () -> Void
  /// Another decision opened.
  let open: (Int) -> Void
  /// It is gone: the list again.
  let gone: () -> Void
  /// The panel closed ("Done").
  let close: () -> Void

  @State private var decision: Session.Decision?
  /// "Superseded" picked: by which, asked before it changes anything.
  @State private var superseding = false
  @State private var deleting = false

  var body: some View {
    List {
      if let decision {
        Section {
          LabeledContent(decision.statusSays, value: decision.date ?? "")
            .accessibilityIdentifier("decision status")
          if let statuses = decision.statuses {
            Menu {
              ForEach(statuses) { status in
                Button { pick(status) } label: {
                  if status.picked { Label(status.says, systemImage: "checkmark") } else { Text(status.says) }
                }
                .disabled(!status.can)
              }
            } label: {
              Text(statuses.first { $0.picked }?.says ?? decision.statusSays).wholeRow()
            }
            .accessibilityIdentifier("Status")
          }
          if let by = decision.by, superseding || decision.status == "superseded" {
            Menu {
              ForEach(by.choices) { choice in
                Button { superseding = false; change("supersede_decision", ["number": number, "by": choice.number]) } label: {
                  if choice.picked { Label(choice.says, systemImage: "checkmark") } else { Text(choice.says) }
                }
              }
            } label: {
              LabeledContent(by.label, value: by.choices.first { $0.picked }?.says ?? by.asks).wholeRow()
            }
            .accessibilityIdentifier("Superseded by")
          }
          if let by = decision.supersededBy {
            Button(by.says) { open(by.number) }
          }
          ForEach(decision.supersedes) { other in
            Button(other.says) { open(other.number) }
          }
        }
        ForEach(decision.sections) { section in
          Section(section.heading) {
            if let text = section.text {
              Text((try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(text))
            } else if let none = section.none {
              Text(none).foregroundStyle(.secondary)
            }
          }
        }
        Section(decision.words.about) {
          if let none = decision.none { Text(none).foregroundStyle(.secondary) }
          ForEach(decision.boxes) { box in
            Button(box.says) {
              if let view = box.view { openBox(view, box.id) } else if let nowhere = box.nowhere { failed(nowhere) }
            }
            .swipeActions { unlink(box.unlink, ["box_ids": [box.id]]) }
            .contextMenu { unlink(box.unlink, ["box_ids": [box.id]]) }
          }
          ForEach(decision.connections) { line in
            Text(line.says)
              .swipeActions { unlink(line.unlink, ["relationship_ids": [line.id]]) }
              .contextMenu { unlink(line.unlink, ["relationship_ids": [line.id]]) }
          }
          if let link = decision.link {
            Menu {
              if !link.boxes.isEmpty {
                Section(decision.words.boxes) {
                  ForEach(link.boxes) { box in Button(box.name) { change("link_decision", ["number": number, "box_ids": [box.id]]) } }
                }
              }
              if !link.connections.isEmpty {
                Section(decision.words.connections) {
                  ForEach(link.connections) { line in Button(line.says) { change("link_decision", ["number": number, "relationship_ids": [line.id]]) } }
                }
              }
            } label: {
              Label(link.label, systemImage: "link").wholeRow()
            }
            .accessibilityHint(link.asks)
            .accessibilityIdentifier("Link a box")
          }
        }
      } else {
        ProgressView()
      }
    }
    .navigationTitle(decision?.says ?? "")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .confirmationAction) { Button("Done") { close() } }
      if let edit = decision?.edit {
        ToolbarItem(placement: .primaryAction) { Button(edit.says) { self.edit() }.accessibilityIdentifier("Edit decision") }
      }
      if let remove = decision?.remove {
        ToolbarItem(placement: .secondaryAction) {
          Button(remove.says, systemImage: "trash", role: .destructive) { deleting = true }
            .accessibilityIdentifier("Delete decision")
        }
      }
    }
    .confirmationDialog(decision?.says ?? "", isPresented: $deleting, titleVisibility: .visible) {
      Button(decision?.remove?.says ?? "", role: .destructive) { change("delete_decision", ["number": number]) }
    }
    .task(id: "\(number)|\(answers)") {
      do {
        guard let read = try await session.decision(number) else { gone(); return }
        decision = read
      } catch {
        failed("The decision did not open: \(said(error))")
      }
    }
  }

  private func pick(_ status: Session.Decision.Status) {
    if status.status == "superseded" { superseding = true; return }
    superseding = false
    change("edit_decision", ["number": number, "status": status.status])
  }

  @ViewBuilder private func unlink(_ unlink: Session.Decision.Unlink?, _ what: [String: Any]) -> some View {
    if let unlink {
      Button(unlink.says, role: .destructive) { change("unlink_decision", what.merging(["number": number]) { a, _ in a }) }
        .accessibilityHint(unlink.about)
    }
  }
}

/// The form of a decision (`Session.DecisionForm`): its fields in the core's order and words; the
/// day picked; what is written saved by the core, which says nothing while the title is blank.
struct DecisionFormSheet: View {
  let asked: Session.DecisionForm
  /// What the fields say, and done once the save is answered.
  let save: (_ written: [String: String], _ done: @escaping () -> Void) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var written: [String: String] = [:]
  @State private var saving = false

  private func text(_ field: String) -> Binding<String> {
    Binding(get: { written[field] ?? asked.text[field] ?? "" }, set: { written[field] = $0 })
  }

  /// The day field as a date, its text the core's form: 2026-12-29.
  private func day(_ field: String) -> Binding<Date> {
    let format = DateFormatter()
    format.calendar = Calendar(identifier: .gregorian)
    format.locale = Locale(identifier: "en_US_POSIX")
    format.dateFormat = "yyyy-MM-dd"
    return Binding(get: { format.date(from: text(field).wrappedValue) ?? Date() }, set: { written[field] = format.string(from: $0) })
  }

  var body: some View {
    NavigationStack {
      Form {
        if let about = asked.about { Text(about).foregroundStyle(.secondary) }
        ForEach(asked.fields) { field in
          switch field.field {
          case "title":
            TextField(field.label, text: text(field.field), prompt: field.placeholder.map { Text($0) })
              .accessibilityIdentifier("decision \(field.field)")
          case "date":
            DatePicker(field.label, selection: day(field.field), displayedComponents: .date)
              .accessibilityIdentifier("decision \(field.field)")
          default:
            Section(field.label) {
              TextField(field.label, text: text(field.field), axis: .vertical)
                .lineLimit(3...10)
                .accessibilityIdentifier("decision \(field.field)")
            }
          }
        }
      }
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button(asked.cancel) { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          if saving { ProgressView() } else {
            Button(asked.save) {
              saving = true
              let all = Dictionary(uniqueKeysWithValues: asked.fields.map { ($0.field, text($0.field).wrappedValue) })
              save(all) { saving = false }
            }
            .accessibilityIdentifier("Save decision")
          }
        }
      }
    }
  }
}

extension View {
  /// A menu's label as wide as its row: in a list a menu opens only where its label is.
  func wholeRow() -> some View { frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle()) }
}
