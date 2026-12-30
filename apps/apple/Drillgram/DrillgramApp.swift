import DrillgramKit
import SwiftUI
import UniformTypeIdentifiers

@main struct DrillgramApp: App {
  /// Animations off, for the journeys (`XCUIApplication.journey()` gives `-DrillgramStill`): no
  /// press waits out a movement. Read by a debug build alone, never by one that ships.
  static let still: Bool = {
    #if DEBUG
    ProcessInfo.processInfo.arguments.contains("-DrillgramStill")
    #else
    false
    #endif
  }()

  /// Dark by the app's own style, for the journeys (`journey(dark: true)` gives
  /// `-DrillgramAppearance dark`), the system's appearance left as it is. Read by a debug build alone.
  static let appearance: ColorScheme? = {
    #if DEBUG
    UserDefaults.standard.string(forKey: "DrillgramAppearance") == "dark" ? .dark : nil
    #else
    nil
    #endif
  }()

  /// For the journeys: comments of this kind ("started", "replied") said not taken, as the core
  /// refuses none the forms can send. Read by a debug build alone.
  static let refuseComments: String? = {
    #if DEBUG
    UserDefaults.standard.string(forKey: "DrillgramRefuseComments")
    #else
    nil
    #endif
  }()

  /// What the app kept of a workspace in no file forgotten at launch, for the journeys
  /// (`XCUIApplication.journey()` gives `-DrillgramForgetKept`): each starts with the example, as
  /// one that ends the app and launches it again does not. Read by a debug build alone.
  static let forgetKept: Bool = {
    #if DEBUG
    ProcessInfo.processInfo.arguments.contains("-DrillgramForgetKept")
    #else
    false
    #endif
  }()

  init() {
    if Self.forgetKept {
      // The shapes picked last too (J34): the quick menu starts with the plain box.
      UserDefaults.standard.removeObject(forKey: "DrillgramPickedShapes")
      try? Keeper.forget(Keeper.inThisApp)
      try? Keeper.forget(FolderServer.inThisApp.folder)
      try? Keeper.forget(FolderServer.inThisApp.notes)
      try? Keeper.forget(RecentFiles.inThisApp.list)
      UserDefaults.standard.removeObject(forKey: "DrillgramCommentName")
      UserDefaults.standard.removeObject(forKey: "DrillgramShortLines")
    }
    #if DEBUG
    // For the journeys: a file put where the app keeps one in no file, as if it had kept it.
    if let path = ProcessInfo.processInfo.environment["DRILLGRAM_KEPT_FILE"], let planted = try? Data(contentsOf: URL(fileURLWithPath: path)) {
      try? FileManager.default.createDirectory(at: Keeper.inThisApp.deletingLastPathComponent(), withIntermediateDirectories: true)
      try? planted.write(to: Keeper.inThisApp)
    }
    // Workspaces put in the app's folder, as if made in it, one path a line (J99's teams).
    for path in (ProcessInfo.processInfo.environment["DRILLGRAM_FOLDER_FILES"] ?? "").split(separator: "\n") {
      guard let planted = try? Data(contentsOf: URL(fileURLWithPath: String(path))) else { continue }
      try? FileManager.default.createDirectory(at: FolderServer.inThisApp.folder, withIntermediateDirectories: true)
      try? planted.write(to: FolderServer.inThisApp.file(of: UUID().uuidString.lowercased()))
    }
    #endif
    if Self.still { UIView.setAnimationsEnabled(false) }
    #if DEBUG
    _ = KeysReport.launched
    #endif
  }

  var body: some SwiftUI.Scene {
    WindowGroup {
      WorkspaceScreen()
        .modifier(Blue.InTheDark())
        .transaction { if Self.still { $0.disablesAnimations = true } }
        .preferredColorScheme(Self.appearance)
        #if DEBUG
        .overlay(alignment: .bottomLeading) { if KeysReport.asked { KeysReport() } }
        .overlay(alignment: .bottomTrailing) { if TouchesReport.asked { TouchesReport() } }
        .overlay(alignment: .topLeading) { if TouchesReport.asked { SaidReport() } }
        #endif
    }
  }
}

#if DEBUG
/// For a journey that presses keys (`-DrillgramKeysReport`, read by a debug build alone): what has
/// the keys, whether the window is the key one, and which keys reached the canvas with no command
/// taking them, said by an element of its own that a failed journey attaches.
struct KeysReport: View {
  static let asked = ProcessInfo.processInfo.arguments.contains("-DrillgramKeysReport")
  /// When the app was opened, to say how long after it each key came.
  static let launched = Date()

  var body: some View {
    TimelineView(.periodic(from: .now, by: 0.5)) { _ in
      Color.clear.frame(width: 2, height: 2)
        .accessibilityElement()
        .accessibilityIdentifier("keys report")
        .accessibilityLabel(KeysReport.said())
    }
  }

  static func said() -> String {
    UIResponder.reported = nil
    UIApplication.shared.sendAction(#selector(UIResponder.reportFirst(_:)), to: nil, from: nil, for: nil)
    let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
    let first = UIResponder.reported.map { String(describing: type(of: $0)) } ?? "none"
    let keys = CanvasView.pressesSeen.map { String(format: "%@ at %.1f s", $0.key, $0.at.timeIntervalSince(launched)) }
    return "first responder: \(first); key window: \(window?.isKeyWindow == true ? "yes" : "none"); keys at the canvas: \(keys.isEmpty ? "none" : keys.joined(separator: ", "))"
  }
}

/// For every journey (`-DrillgramTouchesReport`, read by a debug build alone): the words the app
/// said last, in an element that stays, "said report". The note over the canvas says them for a
/// few seconds only, which a slow Mac's query outlasted on GitHub.
struct SaidReport: View {
  static var last = ""

  var body: some View {
    TimelineView(.periodic(from: .now, by: 0.5)) { _ in
      Color.clear.frame(width: 2, height: 2)
        .allowsHitTesting(false)
        .accessibilityElement()
        .accessibilityIdentifier("said report")
        .accessibilityLabel(SaidReport.last)
    }
  }
}

/// For every journey (`-DrillgramTouchesReport`, read by a debug build alone): the touches that
/// reached the window, each phase of them (began, ended, cancelled) with when, the view it hit and
/// the control round it, and the recognisers that took it; said by an element of its own that a
/// failed journey attaches (`TouchesOnFailure`), to tell a tap whose action never ran.
struct TouchesReport: View {
  static let asked = ProcessInfo.processInfo.arguments.contains("-DrillgramTouchesReport")

  var body: some View {
    TimelineView(.periodic(from: .now, by: 0.5)) { _ in
      Color.clear.frame(width: 2, height: 2)
        .allowsHitTesting(false)
        .accessibilityElement()
        .accessibilityIdentifier("touches report")
        .accessibilityLabel(TouchWatch.said())
    }
    .onAppear { TouchWatch.watch() }
  }
}

/// Watches the touches of the app's windows and never takes one: it neither recognises, nor
/// delays, nor cancels a touch for the views under it.
final class TouchWatch: UIGestureRecognizer, UIGestureRecognizerDelegate {
  static var seen: [String] = []
  private static var watching = false

  static func watch() {
    guard !watching else { return }
    watching = true
    watchAll()
    // A window that comes later (a sheet's, an alert's) is watched too.
    let again: @Sendable (Notification) -> Void = { _ in MainActor.assumeIsolated { TouchWatch.watchAll() } }
    NotificationCenter.default.addObserver(forName: UIWindow.didBecomeVisibleNotification, object: nil, queue: .main, using: again)
    // For the question of `Field.report`, to go with it: the keyboard's own events and its height,
    // which grows by the prediction bar when that comes.
    let keyboard: [(Notification.Name, String)] = [
      (UIResponder.keyboardWillShowNotification, "will show"), (UIResponder.keyboardDidShowNotification, "did show"),
      (UIResponder.keyboardWillHideNotification, "will hide"), (UIResponder.keyboardDidChangeFrameNotification, "frame"),
    ]
    for (name, said) in keyboard {
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { notice in
        let end = (notice.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue ?? .zero
        let line = String(format: "  keyboard %@: top %.0f, height %.0f", said, end.minY, end.height)
        MainActor.assumeIsolated { TouchWatch.note(line) }
      }
    }
    NotificationCenter.default.addObserver(forName: UITextInputMode.currentInputModeDidChangeNotification, object: nil, queue: .main) { _ in
      MainActor.assumeIsolated { TouchWatch.note("  keyboard input mode: \(UITextInputMode.activeInputModes.first?.primaryLanguage ?? "none")") }
    }
  }

  /// A line of the report, with when.
  static func note(_ line: String) {
    seen.append(String(format: "%@ at %.2f s", line, Date().timeIntervalSince(KeysReport.launched)))
  }

  static func watchAll() {
    for window in UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).flatMap(\.windows)
    where !(window.gestureRecognizers ?? []).contains(where: { $0 is TouchWatch }) {
      window.addGestureRecognizer(TouchWatch())
    }
  }

  init() {
    super.init(target: nil, action: nil)
    cancelsTouchesInView = false
    delaysTouchesBegan = false
    delaysTouchesEnded = false
    delegate = self
  }

  static func said() -> String {
    seen.isEmpty ? "touches: none" : "touches: " + seen.suffix(80).joined(separator: "; ")
  }

  private func note(_ phase: String, _ touches: Set<UITouch>, alone: Bool = false) {
    for touch in touches {
      let at = touch.location(in: nil)
      var line = String(format: "%@ (%.0f, %.0f) at %.1f s", phase, at.x, at.y, Date().timeIntervalSince(KeysReport.launched))
      // A drag that ends elsewhere after no move never reached the app as one.
      if phase != "began" { line += " after \(moves.removeValue(forKey: ObjectIdentifier(touch)) ?? 0) moves" }
      if let view = touch.view {
        line += " on \(type(of: view))"
        if let name = view.accessibilityIdentifier ?? view.accessibilityLabel, !name.isEmpty { line += " \"\(name)\"" }
        var control: UIView? = view
        while let one = control, !(one is UIControl) { control = one.superview }
        if let control { line += ", control \(type(of: control))" }
      }
      // At a one-finger touch's end, every recogniser the touch met when it began with its state now, and the
      // scroll view it went down in: its offset, zoom and pan (CanvasJourney:109 on GitHub's iPad
      // Pro, 2026-12-28). Met when it began: at its end a touch has no view, and fewer recognisers.
      let key = ObjectIdentifier(touch)
      if phase == "began" {
        let scroll = sequence(first: touch.view, next: { $0?.superview }).compactMap({ $0 as? UIScrollView }).first
        met[key] = ((touch.gestureRecognizers ?? []).filter { $0 !== self }.map { Weak(it: $0) }, scroll.map { Weak(it: $0) })
      } else if let (recognisers, scroll) = met.removeValue(forKey: key), alone {
        line += "; met: " + recognisers.compactMap(\.it).map { "\(type(of: $0)) \(TouchWatch.said($0))" }.joined(separator: ", ")
        if let scroll = scroll?.it {
          let inset = scroll.adjustedContentInset
          line += String(format: "; scroll offset (%.0f, %.0f) of content (%.0f, %.0f) in (%.0f, %.0f) inset (%.0f, %.0f, %.0f, %.0f), zoom %.2f, pan %@",
                         scroll.contentOffset.x, scroll.contentOffset.y, scroll.contentSize.width, scroll.contentSize.height,
                         scroll.bounds.width, scroll.bounds.height, inset.top, inset.left, inset.bottom, inset.right,
                         scroll.zoomScale, TouchWatch.said(scroll.panGestureRecognizer))
          if let content = scroll.subviews.first(where: { String(describing: type(of: $0)) == "Tiles" }) {
            let t = content.transform
            line += String(format: ", its content's frame (%.0f, %.0f, %.0f, %.0f) bounds (%.0f, %.0f) scaled %.2f",
                           content.frame.minX, content.frame.minY, content.frame.width, content.frame.height, content.bounds.width, content.bounds.height, t.a)
          }
        }
      }
      TouchWatch.seen.append(line)
      // Which recognisers take it: each the touch meets says so when it fires (`fired`).
      for recogniser in touch.gestureRecognizers ?? [] where recogniser !== self && TouchWatch.followed.insert(ObjectIdentifier(recogniser)).inserted {
        recogniser.addTarget(TouchWatch.self, action: #selector(TouchWatch.fired(_:)))
      }
    }
  }

  private static var followed: Set<ObjectIdentifier> = []
  /// What each touch met when it began: its recognisers and the scroll view under it.
  private struct Weak<T: AnyObject> { weak var it: T? }
  private var met: [ObjectIdentifier: ([Weak<UIGestureRecognizer>], Weak<UIScrollView>?)] = [:]

  /// A recogniser's state, and "off" where it is not enabled.
  static func said(_ recogniser: UIGestureRecognizer) -> String {
    let state = switch recogniser.state {
    case .possible: "possible"
    case .began: "began"
    case .changed: "changed"
    case .ended: "ended"
    case .cancelled: "cancelled"
    case .failed: "failed"
    @unknown default: "state \(recogniser.state.rawValue)"
    }
    return recogniser.isEnabled ? state : state + " off"
  }

  @objc static func fired(_ recogniser: UIGestureRecognizer) {
    guard [.began, .ended].contains(recogniser.state) else { return }
    seen.append(String(format: "  taken by %@ at %.1f s", "\(type(of: recogniser))", Date().timeIntervalSince(KeysReport.launched)))
  }

  /// How often each touch moved between its start and its end.
  private var moves: [ObjectIdentifier: Int] = [:]

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) { note("began", touches) }
  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    for touch in touches { moves[ObjectIdentifier(touch), default: 0] += 1 }
  }
  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    note("ended", touches, alone: event.allTouches?.count == 1)
    if numberOfTouches == touches.count { state = .failed }
  }
  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    note("CANCELLED", touches, alone: event.allTouches?.count == 1)
    if numberOfTouches == touches.count { state = .failed }
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
  override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }
}

extension UIResponder {
  static weak var reported: UIResponder?
  /// Sent to the first responder by `sendAction(_:to: nil, …)`: it says who that is.
  @objc func reportFirst(_ sender: Any?) { UIResponder.reported = self }
}
#endif

/// A workspace on one screen: the example or a workspace's file, a view of it at a time, what is
/// selected, the way back out of the boxes it is inside.
struct WorkspaceScreen: View {
  /// The session the app reads through (#119), and what it shows: the view open in the workspace
  /// as the session opens it, and the way back out.
  @State private var session: Session?
  @State private var shown: Session.Shown?
  /// A frame of the view being changed in its form, from a second press on its name.
  @State private var framing: FrameEdit?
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
  /// What is typed in the search, and in "Find a card": kept here, as the panel is made anew when the
  /// text size changes, which lost it on iPadOS 26.5. Each starts empty.
  @State private var searchText = ""
  @State private var endText = ""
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
  /// Every ask of the session, one after the other in the order asked (#105, stage 4.4).
  @State private var changes = Changes()
  /// Whether the scene drawn last is the same view after a change: drawn where it stood.
  @State private var inPlace = false
  /// What a change, an undo or a redo did, in the history's words (J125), for a few seconds.
  @State private var note: Note?
  struct Note: Equatable { let words: String; let count: Int }
  /// A delete that asks first (J88), or a card left off the view instead (J94).
  @State private var deleting: Deleting?
  /// The title of Delete, the core's.
  @State private var deleteTitleSaid: String?
  @State private var canvasLink = CanvasLink()
  /// "Model graph" (J98) is up.
  @State private var modelGraphShown = false
  /// The dialogs of the core's "Model views" (J98, J88, J144), in its order, and the one up.
  @State private var modelViewsMenu: [Session.ModelViews.Entry] = []
  @State private var modelViewAsk: ModelViewAsk?
  /// The icons of those dialogs, by the core's keys.
  private static let modelViewIcons = ["matrix": "tablecells", "graph": "circle.hexagongrid", "tree": "list.bullet.indent", "requirements": "checklist"]
  /// Counts the answers to changes, refused or not: the inspector's fields say the workspace again.
  @State private var answers = 0
  /// The inspector put away on the phone, until another selection.
  @State private var inspectorAway = false
  private var inspectorShown: Bool { editing && selected != nil && !inspectorAway }
  /// The cards the last drop let go elsewhere than they land: they glide there.
  @State private var glide: CanvasView.Glide?
  /// The box just added, whose name is to be typed: the inspector's field takes the keys.
  @State private var naming: String?
  /// The box a line is being drawn from: the card tapped next, or found, is its other end.
  @State private var connecting: String?
  /// The shapes this reader picked last, the latest first (J34): what the quick menu offers.
  @AppStorage("DrillgramPickedShapes") private var pickedShapesKept = Data()
  private var pickedShapes: [Session.Picked] { (try? JSONDecoder().decode([Session.Picked].self, from: pickedShapesKept)) ?? [] }
  /// "Icons" from the quick menu (J34): the box whose icons are picked, the app's own sheet.
  @State private var iconsFor: String?
  /// "Compare with Docker Compose" (J100): the box whose panel is open.
  @State private var composeFor: String?
  /// The cards selected beside the one selected (Shift or Command and a tap).
  @State private var besides: [String] = []
  /// "Select several" (J47): while it holds, a tap adds a card to the selection or takes it out.
  @State private var several = false
  /// Arrange asked and not answered yet: its button a spinner.
  @State private var arranging = false
  /// "Add existing object": what the view can take, while its picker is up.
  @State private var offers: [Session.Offer]?
  /// "Find a card" is open; a line drawn from it takes its label's keys once it has gone.
  @State private var finderOpen = false
  @State private var labelNext: String?
  @State private var findingEnd = false
  /// Grown as a panel over the canvas goes, for the canvas to take the keys again (`Canvas.keysBack`).
  @State private var keysBack = 0
  /// A panel over the canvas is up: the search, a popover, a sheet, a file's panel, a question.
  private var panelUp: Bool {
    searching || lensing || keying || notices || picking || findingEnd || framing != nil || offers != nil || copy != nil || deleting != nil
      || replacing != nil || askingName != nil || addingView || renamingView != nil || addingFlow || changingStep != nil || addingStep != nil || messageAsk != nil || fragmentAsk != nil || commentDraft != nil || threadShown != nil || commentsShown || addingSequence != nil || editingSysmlView != nil || historyShown || restoring || importing != nil || importReport != nil
  }
  /// What to select once the view is drawn again: a line just drawn.
  @State private var selecting: DrillgramKit.Scene.Hit?
  /// What is to be written of the open workspace (#105, stage 4.4): its file, a person's or one of
  /// the app's folder, made with its first change where it has none yet. It belongs to its writing:
  /// another workspace taking its place leaves it to finish.
  @State private var kept: Kept?
  /// Each session with what writes its workspace, set together (`keep`) and shown together
  /// (`took`): a change always writes into the workspace it was made in.
  @State private var keepings = Keepings()
  /// Why the file did not take the changes; then nothing more is written into it.
  @State private var notKept: String?
  /// A workspace left that did not take its changes, said on the card: its copy.
  @State private var failedCopy: (kept: Kept, said: String)?
  /// What a `Kept` that failed told, on the main thread.
  @State private var keptFailures = KeptFailures()
  /// A failure taken for a card, its words on their way: no other is taken until that card closes.
  @State private var failureShown = false
  @State private var copy: WorkspaceDocument?
  /// The copy being saved is where the workspace is kept from then on: it was in no file.
  @State private var toFiles = false
  /// What the app kept that did not open, put aside, the newest first: offered to Files under More.
  @State private var asides = Keeper.putAside(in: Keeper.asides)
  /// The one put aside on its way to Files.
  @State private var savingAside: URL?
  /// Changes to a workspace in no file (a new one, the example) that the app could not keep itself.
  @State private var unsaved = false
  /// The workspace is in no file of the person's, its changes kept by the app (`Keeper.inThisApp`)
  /// so that they outlive the app being ended: said in the bar, and another workspace asks first
  /// (`replacing`).
  @State private var inApp = false
  /// Kept in the app's folder (Home) once it has a change, or at once (a new one).
  @State private var inFolder = false
  /// Kept in a file of the person's.
  @State private var inFile = false
  @State private var homeShown = false
  /// Home's note after a copy or a delete, also while Home is closed (J165).
  @State private var homeNotes = HomeNotes.home
  /// This window, for the workspaces open in the app's windows (none is deleted while open in one).
  @State private var window = UUID()
  @Environment(\.scenePhase) private var scenePhase
  /// What a field of the inspector has typed and not sent (`FieldEdit`).
  @State private var fieldEdit = FieldEdit()
  private var inThisAppOnly: Bool { inApp || (unsaved && !inFile) }
  /// What waits for the question whether to save the changes first.
  @State private var replacing: Replacing?
  struct Replacing { let then: () -> Void }
  /// What waits for the workspace to be saved to Files: the answer "Save to Files" to that question.
  @State private var savedThen: (() -> Void)?
  /// The name of a new workspace asked, or the open one's new name.
  @State private var askingName: NameAsk?
  enum NameAsk { case new, rename }
  @State private var typedName = ""
  /// "New view…" (J51): its form is up.
  @State private var addingView = false
  /// ⌘G pressed (J35): the form of "Group" the core offers for the cards selected, shown by the
  /// app itself, whether the inspector is there or not.
  @State private var groupKeyed: GroupAsk?
  /// The format of the import whose form is up (J162).
  @State private var importing: ImportRule.Format?
  /// The import menu's formats, as the core gives them (`import_rule`, J162).
  @State private var importFormats: [ImportRule.Format] = []
  /// Why the text given to the import was not read, in the core's words, said at its field.
  @State private var importProblem: String?
  @State private var importWorking = false
  /// What an import brought and left out, where the core says it (J114, J180, J182).
  @State private var importReport: ImportReport?
  /// The history's panel is up (J31).
  @State private var historyShown = false
  /// The changes of the history as last read, for its panel and the bar of the past.
  @State private var changesRead: [Session.Change] = []
  /// The past viewed (J149): a change picked in the history; nothing changes until "Back to now".
  @State private var viewingPast = false
  /// "Restore this version" (J149) asks first.
  @State private var restoring = false
  /// What "Notation" offers on the view open (J89, J117), the core's; none on a flow or a sequence.
  @State private var notations: Session.NotationMenu?
  /// What "Examples" offers on the open view (J90), the core's; its sheet, and the catalogue once read.
  @State private var examplesMenu: Session.ExamplesMenu?
  @State private var examplesShown = false
  @State private var catalogue: [Examples.Group]?
  /// "+" (J41, J46): the core's libraries; the libraries picked, the newest first, and those picked
  /// on the view open, which the core takes to say which have a tab; "More libraries".
  @State private var shapeMenu: Session.ShapeMenu?
  @State private var recentLibraries: [String] = []
  @State private var hereLibraries: [String] = []
  @State private var shapesShown = false
  /// "From other workspaces" (J99), the core's entry on the Overview; its sheet, the button spinning
  /// while the workspaces are read, and the core's problem where none could be.
  @State private var gatherEntry: Session.GatherMenu?
  @State private var gatherShown = false
  @State private var gathering = false
  @State private var gatherProblem: String?
  /// Cards said at once beyond the one shown (J99's, a card each), shown one after the other.
  @State private var cardsWaiting: [String] = []
  /// "Clear workspace" (J43) asks first.
  @State private var clearing = false
  /// "Arrange for short lines" (J131), the web's `useShortLines`: kept on this device.
  @AppStorage("DrillgramShortLines") private var shortLines = false
  /// "New sequence diagram…" (J107): its form is up, for UML's or SysML's.
  @State private var addingSequence: SequenceAsk?
  /// "SysML view…" (J147): the form of the SysML view open is up.
  @State private var editingSysmlView: SysmlViewAsk?
  /// Comments (J17): the next tap places one; its form; the open view's, as the core gives them,
  /// asked again after each; a thread opened; "Comments" under More; the name they go out under.
  @State private var commenting = false
  @State private var commentDraft: CommentDraft?
  @State private var comments: Session.Comments?
  @State private var commentsDone = 0
  @State private var threadShown: ThreadShown?
  @State private var commentsShown = false
  @AppStorage("DrillgramCommentName") private var commentName = ""
  /// Decisions (J101): the panel, on every decision or one box's; the badges of the cards, asked
  /// again after each answer; none of it while the past is viewed.
  @State private var decisionsAsk: DecisionsAsk?
  @State private var badges: [Session.DecisionBadge] = []
  /// What Share offers (J5, J135, J80), the core's, asked again after each answer.
  @State private var exportsOffer: Session.Exports?
  /// Hints (J87), the core's, asked again after each answer; their panel.
  @State private var hintsRead: Session.Hints?
  @State private var hinting = false
  /// "New flow…" (J13): its form is up.
  @State private var addingFlow = false
  /// The step of the flow open being changed in its form (J13).
  @State private var changingStep: Session.Step?
  /// "Add step…" (J13): what it offers to go along, the core's, and the connection a line drawn on
  /// the flow picked, while its form is up.
  @State private var addingStep: StepAsk?
  /// A sequence diagram open (J107): what its panel offers and the messages it holds, the core's.
  @State private var sequence: SequenceShown?
  /// A message being added, or one changed, in its form.
  @State private var messageAsk: MessageAsk?
  /// A fragment being added (none), or one whose guards change, in its form.
  @State private var fragmentAsk: FragmentAsk?
  /// The added view whose new title is asked.
  @State private var renamingView: String?
  @State private var viewTitle = ""

  // The body in parts each typed by itself: as one expression its toolbar alone took Xcode 26's
  // type checker past its limit on GitHub's Macs.
  var body: some View { files(asking(screen)).environment(\.fieldEdit, fieldEdit) }

  private var screen: some View {
    NavigationStack {
      // The forms are presented from inside the navigation: from outside it, beside the inspector,
      // iPadOS 26.5 gave their fields no keys (`@FocusState` set and nothing focused).
      forms(stage)
        .overlay(alignment: compact ? .bottom : .topTrailing) { flowPanel }
        // Over a flow's steps and a sequence's messages too: an error stands on top, top right.
        .overlay(alignment: .topTrailing) {
          if let failed { ErrorCard(text: failed, copy: copyOffered(for: failed)) { self.failed = nil } }
        }
        .coordinateSpace(.named("canvas"))
        // Where the bar is narrow, the menu of the crumbs says it instead.
        .navigationTitle(compact ? "" : title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          // The bar (#105, stage 4.2): the way back out at the left; what finds and shows a view at
          // the right, with what is seldom needed under "More"; what works on the selection and
          // the canvas below, beside what is selected.
          wayBack
          adding
          more
          nameAndSelection
          selectionActions
          viewActions
        }
    }
    .task {
      open()
      // How the journeys hand a file over, as Files' "Open in" does (FileJourney).
      if let path = ProcessInfo.processInfo.environment["DRILLGRAM_OPEN_FILE"] { openFile(URL(fileURLWithPath: path)) }
    }
    .onOpenURL { openFile($0) }
    .onChange(of: selected) { _, now in
      // Typed for the card before and not sent: sent for it now.
      fieldEdit.flush()
      // While "Select several" holds, the phone's sheet put away stays away: it would lie over
      // the cards still to be tapped.
      if !several { inspectorAway = false }
      // Drawing a line: the card tapped is its other end.
      if let from = connecting, case .card(let to) = now, to != from { connect(from, to: to) }
    }
    // The phone's sheet swiped away (or closed under an alert) is put away until the next tap on
    // the canvas.
    // A column UIKit brings back empty at a launch is taken down until something is selected.
    .background { InspectorColumn(shown: inspectorShown) }
    .inspector(isPresented: Binding(get: { inspectorShown }, set: { if !$0 { inspectorAway = true } })) { inspector }
    .onChange(of: panelUp) { _, up in if !up { keysBack += 1 } }
    .onChange(of: searching) { _, open in if !open { searchText = "" } }
    .onChange(of: findingEnd) { _, open in if !open { endText = "" } }
    // A sequence diagram's panel and messages, asked again as the view or the history changes.
    // What is asked of the view open is asked again for another workspace, view or place in the
    // history (`openAsked`); an answer that comes after its question was replaced is dropped.
    .task(id: "\(openAsked)|sequence") {
      guard let session, shown?.kinds[view] == "interaction" else { sequence = nil; return }
      if let panel = try? await session.interactionPanel(), let held = try? await session.interaction(), !Task.isCancelled {
        sequence = SequenceShown(panel: panel, interaction: held)
      }
    }
    .task(id: "\(openAsked)|\(String(describing: selected))|\(chosenCards)|delete") {
      guard let session, editing else { return }
      let (line, cards) = (selected.flatMap { if case .line(let id) = $0 { id } else { nil } }, chosenCards)
      let said: String?
      if let line { said = try? await session.deletionTitle(line: line) } else { said = try? await session.deletionTitle(cards: cards) }
      if !Task.isCancelled { deleteTitleSaid = said }
    }
    .task(id: "\(openAsked)|hints") {
      let read = shown == nil ? nil : try? await session?.hints()
      if !Task.isCancelled { hintsRead = read }
    }
    .task(id: "\(openAsked)|\(commentsDone)") {
      let read = shown == nil ? nil : try? await session?.comments()
      if !Task.isCancelled { comments = read }
    }
    .task(id: "\(openAsked)|\(viewingPast)|decisions") {
      if viewingPast { decisionsAsk = nil }
      let read = viewingPast || shown == nil ? [] : (try? await session?.decisionBadges()) ?? []
      if !Task.isCancelled { badges = read }
    }
    // The workspace's name told to the session: the Markdown is named after it.
    .task(id: "\(openAsked)|\(String(describing: shown?.lens))|\(name)|exports") {
      guard let session, shown != nil else { exportsOffer = nil; return }
      try? await session.name(name)
      if let offer = try? await session.exports(), !Task.isCancelled { exportsOffer = offer }
    }
    // Home's note: its seconds counted while the app is active; a delete that failed, said.
    .onChange(of: scenePhase) { homeNotes.active(scenePhase == .active, window: window) }
    .overlay(alignment: .bottom) { if !homeShown { HomeNotesView(notes: homeNotes).padding(.bottom, 80) } }
    .overlay(alignment: .topTrailing) { if !homeShown { HomeFailuresView(notes: homeNotes) } }
    .onAppear {
      homeNotes.active(scenePhase == .active, window: window)
      if let kept { hold(kept) }
    }
    .onDisappear {
      homeNotes.active(false, window: window)
      OpenWorkspaces.shared.hold(nil, in: window)
    }
    // One card after the other: none of them folded into another.
    .onChange(of: keptFailures.count) { nextFailure() }
    .onChange(of: failed) {
      guard failed == nil else { return }
      if !cardsWaiting.isEmpty {
        failed = cardsWaiting.removeFirst()
        return
      }
      failureShown = false
      nextFailure()
    }
    // Asked again as the workspace, the view or the history changes: a pick is a change of the history.
    .task(id: openAsked) {
      let session = shown == nil ? nil : session
      let notations = try? await session?.notations()
      let examples = try? await session?.examples()
      let gather = try? await session?.gatherMenu(current: nil, workspaces: [])
      let shapes = try? await session?.shapeMenu(recent: recentLibraries, here: hereLibraries)
      guard !Task.isCancelled else { return }
      (self.notations, examplesMenu, gatherEntry, shapeMenu) = (notations, examples, gather, shapes)
    }
    // Picked on this view: none on another.
    .onChange(of: shown?.view) { hereLibraries = [] }
    // Now reached again, by Redo or another workspace: the past is no longer viewed (J149).
    .onChange(of: shown?.place) { _, place in if let place, place.cursor == place.length { viewingPast = false } }
  }

  /// What is asked over the screen: a deletion confirmed, the notices, a frame's form, an existing
  /// object to add, the phone's search.
  private func asking(_ content: some View) -> some View {
    content
      .alert(deleting?.title ?? "", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { asked in
        Button(asked.leave ? "Leave off" : "Delete", role: asked.leave ? nil : .destructive) { confirm(asked) }
        Button("Cancel", role: .cancel) {}
      } message: { asked in
        Text(asked.text)
      }
      .sheet(isPresented: $notices) { Notices() }
      .sheet(item: $framing) { frame in
        GroupForm(edit: frame) { choice in
          framing = nil
          if let choice { group(choice) }
        }
      }
      .sheet(isPresented: Binding(get: { offers != nil }, set: { if !$0 { offers = nil } })) {
        ExistingPicker(offers: offers ?? []) { id in
          offers = nil
          place(id)
        }
      }
      .sheet(isPresented: Binding(get: { compact && searching }, set: { searching = $0 })) { searchPanel }
  }

  /// The forms of views, flows and their steps, and the history.
  private func forms(_ content: some View) -> some View {
    content
      // The web's "New flow" (J13): a title; the flow opens at once, with no steps.
      .sheet(isPresented: $addingFlow) {
        NewFlowForm { title in
          addingFlow = false
          if let title { change("create_flow", ["name": title], words: true) }
        }
      }
      // A step changed in place (J13), the web's form in the list of steps.
      .sheet(item: $changingStep) { step in
        StepForm(step: step) { asked in
          changingStep = nil
          if let asked {
            change("edit_flow_step", ["step_id": step.id, "text": asked.text, "technology": asked.technology, "reverse": asked.reverse], words: true)
          }
        }
      }
      // A comment written where it was placed (J17); the name asked with the first only.
      .sheet(item: $commentDraft) { draft in
        CommentForm(askName: commentName.isEmpty) { asked, answer in
          guard let asked else { commentDraft = nil; return }
          // The form stays, its text in it, until the comment is taken.
          let name = asked.name ?? author
          postComment(.started(at: draft.at, card: draft.card, author: name, text: asked.text)) { why in
            answer(why)
            guard why == nil else { return }
            if let given = asked.name { commentName = given }
            commentDraft = nil
          }
        }
      }
      .sheet(item: $threadShown) { shown in
        ThreadSheet(thread: comments?.pins.first { $0.id == shown.id }) { said, answer in
          switch said {
          case .reply(let text): postComment(.replied(thread: shown.id, author: author, text: text), then: answer)
          case .resolve: threadShown = nil; postComment(.resolved(thread: shown.id, author: author))
          case .delete: threadShown = nil; postComment(.deleted(thread: shown.id))
          }
        }
      }
      .sheet(isPresented: $modelGraphShown) {
        if let session { ModelGraphSheet(session: session, open: openOnItsDiagram, failed: { failed = $0 }) }
      }
      .sheet(item: $modelViewAsk) { asked in
        if let session { ModelViewSheet(key: asked.key, session: session, open: openOnItsDiagram, failed: { failed = $0 }, said: said) }
      }
      .task(id: ModelViewsAsked(session: session.map(ObjectIdentifier.init), place: shown?.place, locked: shown?.locked)) {
        guard let session else { modelViewsMenu = []; return }
        do {
          // Set only when they differ: the View menu made anew while a key's modifier is held took
          // the modifier from the key (ShortcutsJourney, ⌘D and ⌥↑ right after Edit).
          let dialogs = try await session.modelViews().entries.filter { $0.opens == "dialog" }
          if dialogs != modelViewsMenu { modelViewsMenu = dialogs }
        } catch { failed = said(error) }
      }
      .sheet(item: $decisionsAsk) { asked in
        if let session {
          DecisionsSheet(session: session, answers: answers, about: asked.about, change: { tool, arguments in change(tool, arguments, words: true) },
                         save: saveDecision, openBox: openWhereItStands, failed: { failed = $0 }, said: said, share: shareDecisions)
        }
      }
      .sheet(isPresented: $commentsShown) {
        CommentsList(comments: comments) { said in
          switch said {
          case .open(let id): commentsShown = false; threadShown = ThreadShown(id: id)
          case .reopen(let id): postComment(.reopened(thread: id))
          case .delete(let id): postComment(.deleted(thread: id))
          }
        }
      }
      // A SysML view's filters and viewpoints (J147): saved by the core, a refusal said at its field.
      .sheet(item: $editingSysmlView) { asked in
        SysmlViewForm(filters: asked.filters, viewpoints: asked.viewpoints, doc: asked.doc, aliases: asked.aliases, choices: asked.choices) { saved, answer in
          guard let saved else { editingSysmlView = nil; return }
          saveSysmlView(asked.view, saved) { why in
            answer(why)
            if why == nil { editingSysmlView = nil }
          }
        }
      }
      // The web's "New sequence diagram" (J107): a title; it opens at once, the view's notation as it was.
      .sheet(item: $addingSequence) { asked in
        NewSequenceForm(sysml: asked.notation == "sysmlSequence") { title in
          addingSequence = nil
          if let title { change("create_interaction", ["name": title, "notation": asked.notation], words: true) }
        }
      }
      // The web's "Add message" and a message's edit (J107): its ends, kind, operation, text and time.
      .sheet(item: $messageAsk) { asked in
        if let sequence {
          MessageForm(shown: sequence, names: names, message: asked.message, ends: asked.ends) { given in
            messageAsk = nil
            guard var given else { return }
            if let message = asked.message {
              given["message_id"] = message.id
              change("edit_message", given, words: true)
            } else {
              change("add_message", given, words: true)
            }
          }
        }
      }
      // The web's "Add fragment" and a fragment's guards (J107).
      .sheet(item: $fragmentAsk) { asked in
        if let sequence {
          if let fragment = asked.fragment {
            GuardsForm(fragment: fragment) { guards in
              fragmentAsk = nil
              if let guards { change("edit_fragment", ["fragment_id": fragment.id, "guards": guards], words: true) }
            }
          } else {
            FragmentForm(shown: sequence) { given in
              fragmentAsk = nil
              if let given { change("add_fragment", given, words: true) }
            }
          }
        }
      }
      // The web's "Add step" (J13): along a connection, its text, technology and way.
      .sheet(item: $addingStep) { ask in
        AddStepForm(offers: ask.offers, along: ask.along, reverse: ask.reverse) { asked in
          addingStep = nil
          if let asked { addStep(asked) }
        }
      }
      // The web's import (J162): the text or a file, read by the core; what it is not said at the field.
      .sheet(item: $importing) { format in
        ImportForm(format: format, problem: $importProblem, working: importWorking) { input in importDiagram(input, as: format) }
      }
      // Home (J132): Recent, a row opening its workspace.
      .sheet(isPresented: $homeShown) {
        HomeSheet(notes: homeNotes) { chosen in
          homeShown = false
          switch chosen {
          case .row(let row):
            if let url = row.file { replace { open(file: url) } } else { replace { openKept(FolderServer.inThisApp.file(of: row.id), id: row.id, named: row.name) } }
          case .blank(let name): replace { create(named: name) }
          case .example(let example): replace { create(from: example) }
          }
        }
      }
      // The catalogue of examples (J90): its words at once, its pictures as they are drawn.
      .sheet(isPresented: $examplesShown) {
        if let examplesMenu {
          ExamplesSheet(menu: examplesMenu, catalogue: $catalogue) { id in
            examplesShown = false
            addExample(id)
          }
        }
      }
      // ⌘G (J35): the form of "Group", as the inspector's button opens it.
      .sheet(item: $groupKeyed) { ask in
        GroupForm(ask: ask) { choice in
          groupKeyed = nil
          if let choice { group(choice) }
        }
      }
      // "Compare with Docker Compose" (J100): the web's panel, as a sheet.
      .sheet(item: composeShown) { asked in composePanel(asked.id) }
      // "Icons" from the quick menu (J34): the inspector's sheet, the inspector there or not.
      .sheet(item: iconsShown) { quickIcons($0.id) }
      // "More libraries" (J41, J46): every library and the core's search.
      .sheet(isPresented: $shapesShown) {
        if let shapeMenu, let session {
          ShapesSheet(menu: shapeMenu, find: { query in (try? await session.shapesFound(query)) ?? [] }) { shape, library in
            shapesShown = false
            addShape(shape, from: library)
          }
        }
      }
      // The other workspaces (J99): listed as the sheet opens, gathered onto the Overview.
      .sheet(isPresented: $gatherShown) {
        if let session {
          GatherSheet(session: session, current: { [kept] in await kept?.id }, problem: gatherProblem, working: gathering, gather: gather) {
            gatherShown = false
            typedName = ""
            askingName = .new
          }
        }
      }
      // "Clear workspace" (J43): what goes, first, in the web's words.
      .alert("Clear the workspace?", isPresented: $clearing) {
        Button("Export workspace") { saveCopy() }
        Button("Cancel", role: .cancel) {}
        Button("Clear everything", role: .destructive) { clearWorkspace() }
      } message: {
        Text(clearSaid)
      }
      // What came and what was left out, in the web's words (J182).
      .alert("Imported from \(importReport?.from ?? "")", isPresented: Binding(get: { importReport != nil }, set: { if !$0 { importReport = nil } }), presenting: importReport) { _ in
        Button("Close", role: .cancel) {}
      } message: { report in
        Text(report.text)
      }
      // "Restore this version" (J149), in the web's words: what goes, and for good.
      .alert("Restore this version?", isPresented: $restoring, presenting: shown?.place) { _ in
        Button("Cancel", role: .cancel) {}
        Button("Restore", role: .destructive) { restoreVersion() }
      } message: { place in
        let later = place.length - place.cursor
        Text("The diagram goes back to change \(place.cursor), and the \(later == 1 ? "later change goes" : "\(later) later changes go") from the history for good.")
      }
      // The history (J31): every change in its words, the timeline, and a change picked viewed.
      .sheet(isPresented: $historyShown) {
        HistoryPanel(changes: changesRead, place: shown?.place, viewing: viewingPast) { lookBack($0) }
          .task(id: shown?.place) { await readHistory() }
      }
      // The web's "New view" (J51): a title, and whether it starts with the cards of the view open.
      .sheet(isPresented: $addingView) {
        NewViewForm { asked in
          addingView = false
          if let asked { change("create_view", ["name": asked.title, "copy": asked.cards], words: true) }
        }
      }
      // An added view renamed (J51), the web's rename in its tab.
      .alert("Rename the view", isPresented: Binding(get: { renamingView != nil }, set: { if !$0 { renamingView = nil } }), presenting: renamingView) { id in
        TextField("Title", text: $viewTitle, prompt: Text(workspace?.views.first { $0.id == id }?.name ?? "Title"))
        Button("Cancel", role: .cancel) {}
        Button("Rename") { change("rename_view", ["view_id": id, "name": viewTitle.trimmingCharacters(in: .whitespaces)], words: true) }
          .disabled(viewTitle.trimmingCharacters(in: .whitespaces).isEmpty)
      }
  }

  /// A copy saved, a file opened.
  private func files(_ content: some View) -> some View {
    content
      .fileExporter(isPresented: Binding(get: { copy != nil }, set: { if !$0 { copy = nil } }), document: copy, contentType: .json, defaultFilename: savingAside.map(Self.asideName) ?? Keeper.fileName(of: name)) { saved in
        switch saved {
        case .success(let url):
          if let aside = savingAside { savedAside(aside) } else if toFiles { keepIn(url) }
        case .failure(let error):
          savedThen = nil
          failed = "The copy was not saved: \(error.localizedDescription)"
        }
        savingAside = nil
      }
      .fileImporter(isPresented: $picking, allowedContentTypes: [.json]) { picked in
        switch picked {
        case .success(let url): openFile(url)
        case .failure(let error): failed = "The file did not open: \(error.localizedDescription)"
        }
      }
      // Before another workspace takes the place of one kept in this app only.
      .alert("Save the changes to \u{201C}\(name)\u{201D}?", isPresented: Binding(get: { replacing != nil }, set: { if !$0 { replacing = nil } }), presenting: replacing) { asked in
        Button("Save to Files") { saveToFiles(then: asked.then) }
        Button("Don\u{2019}t Save", role: .destructive) { asked.then() }
        Button("Cancel", role: .cancel) {}
      } message: { _ in
        Text("They are kept in this app only, and go when another workspace takes their place.")
      }
      // The web's dialog of a name (J58, J161): a new workspace's, or the open one's new name.
      .alert(askingName == .rename ? "Rename the workspace" : "New workspace", isPresented: Binding(get: { askingName != nil }, set: { if !$0 { askingName = nil } }), presenting: askingName) { asked in
        // Empty, the name it has its prompt: an alert's button taken back from disabled stays so.
        TextField("Name", text: $typedName, prompt: Text(asked == .rename ? name : "Name"))
          .accessibilityIdentifier("Name")
        Button("Cancel", role: .cancel) {}
        Button(asked == .rename ? "Rename" : "Create") { named(asked) }
          .disabled(typedName.trimmingCharacters(in: .whitespaces).isEmpty)
      } message: { asked in
        Text(asked == .rename ? "Its diagrams stay as they are." : "It starts empty, with diagrams of its own.")
      }
  }

  /// The canvas and what stands over it.
  private var stage: some View {
    ZStack(alignment: .topTrailing) {
      if let scene {
        canvas(scene)
      } else {
        ProgressView("Opening the example").frame(maxWidth: .infinity, maxHeight: .infinity)
      }
      if let opening { ProgressView("Opening \(opening)").padding().background(.background, in: RoundedRectangle(cornerRadius: 12)).frame(maxWidth: .infinity, maxHeight: .infinity) }
      if arranging { ProgressView("Arranging").padding().background(.background, in: RoundedRectangle(cornerRadius: 12)).frame(maxWidth: .infinity, maxHeight: .infinity).accessibilityIdentifier("Arranging") }
      if let from = connecting { connectingCard(from) }
      if commenting { commentingCard }
      if viewingPast, let place = shown?.place { pastBar(place) }
      if let note { NoteChip(note: note, trailing: !compact && hasPanel ? panel?.width ?? 0 : 0) }
      lensLeavesAllOut
    }
  }

  private func canvas(_ scene: DrillgramKit.Scene) -> some View {
    Canvas(scene: scene, inPlace: inPlace, kind: shown?.kinds[view], selected: $selected, fits: fits, reveal: reveal, played: played,
           panel: hasPanel ? panel : nil,
           undo: undo, editing: moving, glide: glide, several: several && editing, besides: { besides = $0 }, step: { by in
      guard let at = playing, let count = shown?.flows[view]?.count else { return }
      playing = by == 0 ? nil : min(max(at + by, 0), count - 1)
    }, tapped: { if !several { inspectorAway = false } }, level: { zoom in
      // A zoom into the level of detail the canvas lacks: drawn where it stands, with it.
      guard let shown else { return }
      draw(shown.view, of: shown.workspace, through: shown.lens, hidden: shown.hidden, inPlace: true, zoom: zoom)
    }, press: session.map { session in { at, zoom, finger in try? await session.hit(at: at, zoom: zoom, finger: finger) } },
      focus: session.map { session in { chosen in try? await session.focus(selected: chosen) } },
      cardsInFrame: { group in shownView?.cards(inFrame: group) ?? [] },
      frameForm: { group in
        guard editing, let view = shownView, let frame = view.groups.first(where: { $0.id == group }) else { return }
        framing = FrameEdit(group: frame, frames: view.frames(outside: group).map { ($0.id, $0.name) })
      },
      pin: { note in change("detach_note", ["note_id": note], words: true) },
      key: { pressed($0) },
      pins: commentPins, commentPin: { threadShown = ThreadShown(id: $0) },
      badges: badges.map { CanvasView.DecisionBadge(box: $0.box, says: $0.says, about: $0.about) }, badge: { decisionsAsk = DecisionsAsk(about: $0) },
      placingComment: commenting ? { at, card in commenting = false; commentDraft = CommentDraft(at: at, card: card) } : nil,
      quickMenu: quickMenuAsk, quickPick: { item, card, offered in quickPicked(item, on: card, offered: offered) },
      keysBack: keysBack, link: canvasLink) { open($0) }
  }

  /// A table's rows saved as the core takes them, where they differ from the table's then (J56):
  /// in the queue of changes at the press, so that a Lock after it comes after it.
  private func saveColumns(_ box: String, _ rows: [DatabaseColumn]) {
    guard let session, editing else { return }
    ask(failing: { said($0) }, keep: true) {
      let now = try await session.shown()
      let saved = now.workspace.model.objects.first { $0.id == box }?.columns ?? []
      guard let take = try await session.columnsMenu(rows).take, take != saved else { return (session, now, nil) }
      let given = try JSONSerialization.jsonObject(with: JSONEncoder().encode(take))
      let after = try await session.change("edit_box", Arguments(["box_id": box, "columns": given])).shown
      if let sentence = try await session.said(at: after.place.cursor) { say(sentence) }
      return (session, after, nil)
    }
  }

  /// A key on the canvas (J35), done as the core's `key` says, as the web's keys.ts: a copy of the
  /// card selected, its group's form or why it has none, "More libraries" of "+", a comment placed
  /// next, the level above. What changes something is the core's to offer: locked or in the past,
  /// none.
  private func pressed(_ press: Session.KeyPress) {
    guard let session else { return }
    let past = viewingPast
    Task {
      guard let deed = try? await session.keyDeed(press, past: past, comments: true) else { return }
      switch deed {
      case "duplicate": if case .card(let id) = selected { duplicate(id) }
      case "group": groupKeyed = await groupAsk()
      case "whyNoGroup":
        if let first = chosenCards.first, let why = try? await session.acts(on: first, selected: chosenCards).noGroup { failed = why }
      case "addShape": if shapeMenu != nil, editing { shapesShown = true }
      case "comment": commenting = true
      case "goUp": if crumbs.count > 1 { show(crumbs[crumbs.count - 2].viewId) }
      default: break
      }
    }
  }

  /// Drawing a line from `from`: what to do, a card found instead, or cancel.
  private func connectingCard(_ from: String) -> some View {
    VStack(spacing: 8) {
      Text("Tap the card to connect \"\(names[from] ?? from)\" to, or find it.")
        .multilineTextAlignment(.center)
        .accessibilityIdentifier("connecting")
      HStack {
        Button("Find a card", systemImage: "magnifyingglass") { findingEnd = true }
          .popover(isPresented: $findingEnd) {
            SearchPanel(all: ends(from: from), text: $endText, prompt: "Find a card") { found in
              findingEnd = false
              connect(from, to: found.id)
            }
            .presentationDetents([.medium, .large])
            .onAppear { finderOpen = true }
            // The label takes the keys once the finder's field has let go of them: both at once
            // laid the keyboard's window out on a thread of the tiles, which stopped the app.
            .onDisappear {
              finderOpen = false
              if let id = labelNext { labelNext = nil; naming = id }
            }
          }
        Button("Cancel", role: .cancel) { connecting = nil }
          .accessibilityLabel("Cancel connecting")
          .accessibilityIdentifier("Cancel connecting")
      }
      .buttonStyle(.bordered)
    }
    .padding(14)
    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
    .padding(.top, 12)
    .frame(maxWidth: .infinity, alignment: .top)
  }

  /// Viewing the past (J149): which change, its time, and the way back to now.
  private func pastBar(_ place: Session.Place) -> some View {
    let at = place.cursor > 0 ? changesRead.first { $0.position == place.cursor }?.at : nil
    let words = VStack(alignment: .leading, spacing: 2) {
      Text(place.cursor == 0 ? "Start of the history" : "Viewing change \(place.cursor) of \(place.length)")
        .font(.callout.weight(.medium))
        .accessibilityIdentifier("past")
      if let time = at.flatMap(HistoryPanel.time) { Text(time).font(.caption).foregroundStyle(.secondary) }
    }
    let buttons = Group {
      Button("Back to now") { lookBack(place.length) }
        .buttonStyle(.borderedProminent)
        .tint(Blue.fill)
        .disabled(changes.waiting > 0)
      Button("Restore this version") { restoring = true }
        .buttonStyle(.bordered)
        .disabled(!unlocked || changes.waiting > 0)
    }
    // The buttons under the words where they do not fit beside them (the phone).
    return ViewThatFits(in: .horizontal) {
      HStack(spacing: 12) { words; buttons }
      VStack(alignment: .leading, spacing: 8) { words; HStack(spacing: 12) { buttons } }
    }
    .padding(.horizontal, 14).padding(.vertical, 10)
    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    .padding(.top, 12)
    .padding(.trailing, !compact && hasPanel ? panel?.width ?? 0 : 0)
    .frame(maxWidth: .infinity, alignment: .top)
    .accessibilityElement(children: .contain)
  }


  /// The lens leaves out every card the view has: said, with the way back.
  @ViewBuilder private var lensLeavesAllOut: some View {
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

  private var commentButton: some View {
    Button("Comment", systemImage: commenting ? "bubble.left.fill" : "bubble.left") { commenting.toggle() }
      .disabled(session == nil)
      .accessibilityIdentifier("Comment")
  }

  /// The name comments go out under: the one given, else the core's own word for none.
  private var author: String { commentName.isEmpty ? "Guest" : commentName }

  /// The open view's comments as pins: the first letter of the author's name, in the hue that goes
  /// with the name, said as "Comment by Ada: Who owns this?".
  private var commentPins: [CanvasView.CommentPin] {
    (comments?.pins ?? []).compactMap { thread in
      guard let place = thread.place, let first = thread.comments.first else { return nil }
      // Where it is, for VoiceOver: on its card by the card's name, or on the canvas.
      let on = thread.card.map { card in workspace?.model.objects.first { $0.id == card.object }?.name ?? card.object } ?? "the canvas"
      let count = thread.comments.count
      return CanvasView.CommentPin(id: thread.id, tip: place.cg, letter: Self.initial(first.author), hue: Self.hue(first.author),
                                   label: "Comment by \(first.author): \(first.text)",
                                   value: count > 1 ? "\(count) comments, on \(on)" : "On \(on)")
    }
  }

  static func initial(_ name: String) -> String {
    name.trimmingCharacters(in: .whitespaces).first.map { String($0).localizedUppercase } ?? "?"
  }

  /// The same hue for a name everywhere, as the web's `pinColour` keeps one colour for it.
  static func hue(_ name: String) -> Double {
    var hash: UInt32 = 0
    for unit in name.unicodeScalars { hash = hash &* 31 &+ unit.value }
    return Double(hash % 360) / 360
  }

  /// What a person does to the comments, through the core; kept for the file, as a change is.
  /// `then`: nil once it is taken, else why not, for the field it came from to say; without one a
  /// card says it.
  private func postComment(_ event: Session.CommentEvent, then: ((String?) -> Void)? = nil) {
    let answer = then ?? { why in if let why { failed = why } }
    // Every way out answers the form, which spins until then.
    guard let session else { answer("The comment was not taken: no workspace is open."); return }
    Task {
      do {
        if DrillgramApp.refuseComments == event.kind { answer("The comment was not taken: try again."); return }
        if try await session.comment(event) {
          commentsDone += 1
          await note(session)
          answer(nil)
        } else {
          answer("The comment was not taken: its thread is no longer there.")
        }
      } catch CoreError.refused(let words) {
        answer(words)
      } catch {
        answer("The comment was not taken: \(said(error))")
      }
    }
  }

  /// Placing a comment: said, with the way out.
  private var commentingCard: some View {
    VStack(spacing: 8) {
      Text("Tap where the comment goes").multilineTextAlignment(.center)
      // Escape lets go of it too, as on the web.
      Button("Cancel", role: .cancel) { commenting = false }
        .buttonStyle(.bordered)
        .keyboardShortcut(.cancelAction)
        .accessibilityIdentifier("Cancel comment")
    }
    .padding(14)
    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
    .padding(.top, 12)
    .frame(maxWidth: .infinity, alignment: .top)
  }

  /// A SysML view's filters and viewpoints saved through the core, said in the history's words;
  /// `then`: nil once saved, else why not, for the form to say.
  /// Every way out answers the form, which spins until then.
  private func saveSysmlView(_ view: String, _ saved: SysmlViewForm.Saved, then: @escaping (String?) -> Void) {
    guard let session, editing else { then("The view was not saved: the workspace is not open for editing."); return }
    ask(failing: { error in then("The view was not saved: \(said(error))"); return said(error) }, keep: true) {
      do {
        let now = try await session.saveSysmlView(view, filters: saved.filters, viewpoints: saved.viewpoints, doc: saved.doc, aliases: saved.aliases,
                                                  metaclass: saved.metaclass, home: saved.home)
        then(nil)
        if let sentence = try await session.said(at: now.place.cursor) { say(sentence) }
        return (session, now, nil)
      } catch CoreError.refused(let words) {
        then(words)
        return (session, try await session.shown(), nil)
      } catch {
        then("The view was not saved: \(said(error))")
        return (session, try await session.shown(), nil)
      }
    }
  }

  /// "Add step…": what the core offers to go along, then its form.
  private func offerSteps() {
    guard let session else { return }
    Task {
      do { addingStep = StepAsk(offers: try await session.stepOffers()) } catch { failed = "Add step did not open: \(said(error))" }
    }
  }

  /// A step added along the connection chosen, last (`add_flow_step`), said in the history's words.
  private func addStep(_ asked: AddStepForm.Asked) {
    var given: [String: Any] = ["relationship_id": asked.along, "text": asked.text]
    if !asked.technology.isEmpty { given["technology"] = asked.technology }
    if asked.reverse { given["reverse"] = true }
    change("add_flow_step", given, words: true)
  }

  /// While editing and no change is under way: what changes a step of the flow open (J13).
  private var stepsChangeable: ((Session.Step, StepChange) -> Void)? {
    guard editing, changes.waiting == 0 else { return nil }
    return { step, how in changeStep(step, how) }
  }

  /// A flow's steps beside or under the canvas.
  /// A panel beside the canvas: a flow's steps, or a sequence diagram's messages.
  private var hasPanel: Bool { ["flow", "interaction"].contains(shown?.kinds[view] ?? "") }

  @ViewBuilder private var flowPanel: some View {
    if let shown, shown.kinds[view] == "flow" {
      FlowPanel(steps: shown.flows[view] ?? [], names: names, compact: compact, playing: $playing,
                changing: stepsChangeable, adding: stepsChangeable == nil ? nil : { offerSteps() },
                style: shown.workspace.views.first { $0.id == view }?.flowStyle ?? "collaboration",
                drawAs: editing && changes.waiting == 0 ? { change("set_flow_style", ["style": $0], words: true) } : nil)
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .named("canvas")) } action: { panel = $0 }
        .onDisappear { panel = nil }
    } else if let shown, shown.kinds[view] == "interaction", let sequence {
      SequencePanel(shown: sequence, names: names, compact: compact, changing: editing && changes.waiting == 0) { asked in
        switch asked {
        case .add: messageAsk = MessageAsk(message: nil)
        case .edit(let message): messageAsk = MessageAsk(message: message)
        case .move(let message, let position): change("move_message", ["message_id": message.id, "position": position], words: true)
        case .delete(let message): change("delete_message", ["message_id": message.id], words: true)
        case .addFragment: fragmentAsk = FragmentAsk(fragment: nil)
        case .editFragment(let fragment): fragmentAsk = FragmentAsk(fragment: fragment)
        case .deleteFragment(let fragment): change("delete_fragment", ["fragment_id": fragment.id], words: true)
        }
      }
      .onGeometryChange(for: CGRect.self) { $0.frame(in: .named("canvas")) } action: { panel = $0 }
      .onDisappear { panel = nil }
      .id(shown.view)
    }
  }

  /// The way back out, Undo and Redo.
  @ToolbarContentBuilder private var wayBack: some ToolbarContent {
    ToolbarItem(placement: .topBarLeading) { Trail(crumbs: crumbs, title: title, compact: compact) { show($0) } }
    // Undo and Redo, disabled while locked as on the web (J66), and while a change is made. The
    // phone's bar holds five: there they, "+" and the lock's "Lock" (under "More") come with
    // editing, and "Edit" goes.
    if !compact || unlocked {
    ToolbarItemGroup(placement: .topBarLeading) {
      Button("Undo", systemImage: "arrow.uturn.backward") { move(back: true) }
        .disabled(!unlocked || shown?.place.canUndo != true || changes.waiting > 0)
        .keyboardShortcut("z", modifiers: .command)
        .accessibilityIdentifier("Undo")
      Button("Redo", systemImage: "arrow.uturn.forward") { move(back: false) }
        .disabled(!unlocked || shown?.place.canRedo != true || changes.waiting > 0)
        .keyboardShortcut("z", modifiers: [.command, .shift])
        .accessibilityIdentifier("Redo")
    }
    }
  }

  /// "+", the lock, and Search, View and Share where the bar has room.
  @ToolbarContentBuilder private var adding: some ToolbarContent {
    if !compact || unlocked {
    ToolbarItem(placement: .topBarTrailing) {
      // The web's "Add shape" (J41, J46): the core's libraries that have a tab, the first first,
      // and "More libraries" for every library and the core's search.
      Menu {
        // The web's "Sticky note" beside "Add shape" (J69): a note, its text typed at once.
        Button("Sticky note", systemImage: "note.text") { addNote() }
          .accessibilityIdentifier("Sticky note")
        // The web's "Add existing object" (J48): a box of the model this view can take.
        Button("Add existing object", systemImage: "plus.square.on.square") { pickExisting() }
          .accessibilityIdentifier("Add existing object")
        if let shapeMenu {
          ForEach(tabbed(shapeMenu)) { library in
            Section(library.name) {
              ForEach(library.shapes) { shape in
                Button { addShape(shape, from: library.name) } label: { Text(shape.label); Text(shape.about) }
                  .accessibilityIdentifier("add: \(shape.label)")
              }
            }
          }
          Button(shapeMenu.words.more, systemImage: "square.grid.2x2") { shapesShown = true }
        }
      } label: {
        Label("Add", systemImage: "plus")
      }
      .disabled(!editing || changes.waiting > 0)
      .accessibilityIdentifier("Add")
    }
    }
    if !compact || !unlocked {
    ToolbarItem(placement: .topBarTrailing) {
      // The web's lock (J66): a workspace opens locked, to look at it; "Edit" unlocks it.
      Button(unlocked ? "Lock" : "Edit") { lock(unlocked) }
        .disabled(session == nil)
        .accessibilityHint(unlocked ? "Look at the workspace without changing it." : "Unlocks the workspace to change it.")
        .accessibilityIdentifier(unlocked ? "Lock" : "Edit")
    }
    }
    // Where the bar is compact (the phone) View, Share and Search are under "More": "Edit"
    // and, while editing, "+" stay in sight.
    if !compact {
      ToolbarItem(placement: .topBarTrailing) {
        Button("Search", systemImage: "magnifyingglass") { searching = true }
          .disabled(shown == nil)
          .keyboardShortcut("k", modifiers: .command)
          .accessibilityIdentifier("Search")
          .popover(isPresented: $searching) { searchPanel }
      }
      ToolbarItem(placement: .topBarTrailing) {
        Menu("View") { viewItems }
          .accessibilityIdentifier("View")
      }
      ToolbarItem(placement: .topBarTrailing) {
        Menu { shareItems } label: {
          if let sharing { ProgressView().accessibilityLabel("Making the \(sharing.uppercased())") } else { Label("Share", systemImage: "square.and.arrow.up") }
        }
        .disabled(sharing != nil || scene == nil || exportsOffer?.ready != true)
        .accessibilityLabel("Share")
        .accessibilityValue(sharing.map { "Making the \($0.uppercased())" } ?? "")
        .accessibilityIdentifier("Share")
      }
    }
  }

  /// What is seldom needed, under "More".
  @ToolbarContentBuilder private var more: some ToolbarContent {
    ToolbarItem(placement: .topBarTrailing) {
      Menu("More", systemImage: "ellipsis.circle") {
        // Arrange (J32, J33), the diagram or the cards selected: here, as the bar has no room
        // for it with the inspector beside the canvas or larger text; there it pushed View and
        // Share into the system's own overflow menu.
        if unlocked {
          arrangeButton
          // How Arrange lays out (J131), kept on this device as the web keeps it in the browser.
          Toggle("Arrange for short lines", systemImage: "point.topleft.down.to.point.bottomright.curvepath", isOn: $shortLines)
            .accessibilityHint("Arrange keeps the lines short rather than putting cards in levels and rows")
            .accessibilityIdentifier("Arrange for short lines")
        }
        // In a menu a toggle: ticked while it holds, said "selected" by VoiceOver.
        if compact && unlocked {
          Toggle("Select several", systemImage: "checklist", isOn: $several)
            .accessibilityIdentifier("Select several")
        }
        if compact && unlocked {
          Button("Lock", systemImage: "lock") { lock(true) }
            .accessibilityHint("Look at the workspace without changing it.")
            .accessibilityIdentifier("Lock")
        }
        if compact {
          Button("Search", systemImage: "magnifyingglass") { searching = true }
            .disabled(shown == nil)
            .keyboardShortcut("k", modifiers: .command)
            .accessibilityIdentifier("Search")
          Menu("View", systemImage: "rectangle.stack") { viewItems }
            .accessibilityIdentifier("View")
          Menu("Share", systemImage: "square.and.arrow.up") { shareItems }
            .disabled(sharing != nil || scene == nil || exportsOffer?.ready != true)
            .accessibilityIdentifier("Share")
        }
        // Home (J132): the workspaces the app keeps, the one opened last first.
        Button("Home", systemImage: "house") { homeShown = true }
          .disabled(opening != nil)
          .accessibilityIdentifier("Home")
        Button("New workspace", systemImage: "square.and.pencil") { replace { typedName = ""; askingName = .new } }
          .disabled(opening != nil)
          .accessibilityIdentifier("New workspace")
        Button("Open a file", systemImage: "folder") { picking = true }
          .disabled(opening != nil)
          .accessibilityIdentifier("Open a file")
        Button("Rename workspace", systemImage: "pencil") { typedName = ""; askingName = .rename }
          .disabled(session == nil)
          .accessibilityIdentifier("Rename workspace")
        // One in no file is kept in the file saved from then on; the example itself is never
        // written. A file whose changes it did not take is kept in a copy.
        if !inFile {
          Button("Save to Files", systemImage: "square.and.arrow.down") { saveToFiles() }
            .disabled(session == nil)
            .accessibilityIdentifier("Save to Files")
        } else {
          Button("Save a copy", systemImage: "square.and.arrow.down.on.square") { saveCopy() }
            .disabled(session == nil)
            .accessibilityIdentifier("Save a copy")
        }
        // What the app kept that did not open, put aside: to Files, as it was.
        if let aside = asides.first {
          Button("Save what did not open", systemImage: "exclamationmark.triangle") { saveAside(aside) }
            .accessibilityIdentifier("Save what did not open")
        }
        // The web's "Import" (J162): another tool's diagram, as text or its file.
        Menu("Import", systemImage: "square.and.arrow.down.on.square") {
          // In the web's groups (J162): text, then drawings and models of other tools.
          ForEach(Self.groups(of: importFormats), id: \.title) { group in
            Section(group.title) {
              ForEach(group.formats) { format in
                Button { importProblem = nil; importing = format } label: { Text(format.name); Text(format.hint) }
                  .accessibilityIdentifier("import: \(format.name)")
              }
            }
          }
          // The examples (J90), in the core's words.
          if let examplesMenu {
            Section(examplesMenu.entry.group) {
              Button { examplesShown = true } label: { Text(examplesMenu.entry.label); Text(examplesMenu.entry.hint) }
                .accessibilityIdentifier("import: \(examplesMenu.entry.label)")
            }
          }
          // The landscape of other workspaces (J99), in the core's words, on the Overview only.
          if let gatherEntry {
            Section(gatherEntry.entry.group) {
              Button { gatherProblem = nil; gatherShown = true } label: { Text(gatherEntry.entry.label); Text(gatherEntry.entry.hint) }
                .accessibilityIdentifier("import: \(gatherEntry.entry.label)")
            }
          }
        }
        .disabled(!editing || changes.waiting > 0)
        .task { if importFormats.isEmpty { importFormats = (try? await Task.detached { try ImportRule.formats() }.value) ?? [] } }
        .accessibilityIdentifier("Import")
        // The web's history (J31, J149): every change, and the past viewed.
        Button("History", systemImage: "clock.arrow.circlepath") { historyShown = true }
          .disabled(session == nil)
          .accessibilityIdentifier("History")
        if compact { commentButton }
        // The web's "Comments" (J17): the open ones and the resolved, to reopen.
        Button("Comments", systemImage: "text.bubble") { commentsShown = true }
          .disabled(session == nil)
          .accessibilityIdentifier("Comments")
        // The web's "Decisions" (J101): why the boxes are as they are.
        Button("Decisions", systemImage: "scroll") { decisionsAsk = DecisionsAsk() }
          .disabled(session == nil || viewingPast)
          .accessibilityIdentifier("Decisions")
        Button("Notices", systemImage: "info.circle") { notices = true }
          .accessibilityIdentifier("Notices")
        // The web's "Clear workspace" (J43), apart at the end as in its File menu.
        Section {
          Button("Clear workspace", systemImage: "trash", role: .destructive) { clearing = true }
            .disabled(!editing || !clearable)
            .accessibilityIdentifier("Clear workspace")
        }
      }
      .accessibilityIdentifier("More")
    }
  }

  /// The workspace's name and what is selected.
  @ToolbarContentBuilder private var nameAndSelection: some ToolbarContent {
    ToolbarItem(placement: .bottomBar) {
      VStack(alignment: .leading, spacing: 0) {
        HStack(spacing: 8) {
          Text(name).font(.footnote.weight(.semibold)).accessibilityIdentifier("workspace")
          // Said from the first change of one in no file on: where it is kept, and the way to a file.
          if inThisAppOnly {
            Label("In this app only", systemImage: "internaldrive").labelStyle(.titleAndIcon).font(.footnote)
              .accessibilityHint("\u{201C}Save to Files\u{201D} under More keeps it in a file.")
              .accessibilityIdentifier("kept")
          }
        }
        // The primary ink: the secondary one fails Apple's contrast on the bar's glass.
        HStack(spacing: 6) {
          Text(said).font(.footnote).accessibilityIdentifier("selection")
          if changes.waiting > 0 { ProgressView().controlSize(.mini).accessibilityLabel("Changing") }
        }
      }
      .lineLimit(1)
    }
  }

  /// What works on the selection.
  @ToolbarContentBuilder private var selectionActions: some ToolbarContent {
    if !compact && unlocked {
      ToolbarItem(placement: .bottomBar) { severalButton }
    }
    ToolbarItem(placement: .bottomBar) {
      Button("Delete", systemImage: "trash") { delete() }
        .disabled(!editing || selected == nil || changes.waiting > 0)
        .accessibilityLabel(deleteTitle)
        .accessibilityIdentifier("Delete")
    }
    ToolbarItem(placement: .bottomBar) {
      Button("Open", systemImage: "arrow.down.forward.and.arrow.up.backward") { if let card = selectedCard { open(card.id) } }
        .disabled(selectedCard == nil)
        .accessibilityLabel(selectedCard.map { "Open \($0.name)" } ?? "Open")
        .accessibilityIdentifier("Open")
    }
  }

  /// What works on the view: Fit, the tags, the key.
  @ToolbarContentBuilder private var viewActions: some ToolbarContent {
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
            LensPanel(groups: shown.workspace.tags, lens: shown.lens, count: { shown.workspace.boxes(taggedWith: $0) },
                      edit: editing ? { tool, arguments in change(tool, arguments, words: true) } : nil) { look($0) }
          }
        }
    }
    // The web's "Comment" (J17): the next tap places one; a locked workspace takes them too.
    // Where the bar is compact (the phone) it is under More, as Search is.
    if !compact {
      ToolbarItem(placement: .bottomBar) { commentButton }
    }
    // The web's count of hints in the header (J87): only while the workspace uses a rule set's shapes.
    if let hintsRead, !hintsRead.ruleSets.isEmpty {
      ToolbarItem(placement: .bottomBar) {
        // The count on the bulb, as a badge: a bar shows a label's icon alone, and an item wider
        // than an icon is the first it leaves out while the inspector takes room.
        Button { hinting.toggle() } label: {
          Image(systemName: "lightbulb")
            .overlay(alignment: .topTrailing) {
              Text("\(hintsRead.hints.count)").font(.system(size: 9, weight: .bold)).monospacedDigit()
                .padding(.horizontal, 3).background(Capsule().fill(.background)).offset(x: 8, y: -6)
            }
        }
        .accessibilityLabel(hintsRead.says)
        .accessibilityIdentifier("Hints")
          .popover(isPresented: $hinting) {
            HintsPanel(panel: hintsRead, go: { hint in hinting = false; go(to: hint, form: false) },
                       edit: editing ? { hint in hinting = false; go(to: hint, form: true) } : nil,
                       give: editing ? { give($0) } : nil)
          }
      }
    }
    ToolbarItem(placement: .bottomBar) {
      Button("Key", systemImage: "list.bullet.rectangle") { keying.toggle() }
        .disabled(session == nil)
        .accessibilityIdentifier("Key")
        .popover(isPresented: $keying) {
          if let session, let shown {
            KeyPanel(session: session, draw: { try? await exportPicture(shown) }, asked: "\(shown.view)\u{0}\(shown.lens)\u{0}\(shown.place.cursor)",
                     mean: editing ? { entry, said in change("set_key_meaning", ["entry_id": entry.id, "meaning": said], words: true) } : nil) { failed = $0 }
          }
        }
    }
  }

  /// The inspector beside the canvas; on the phone a sheet that leaves the canvas and the bar at
  /// the top to be pressed.
  private var inspector: some View {
    Inspector(selected: selected, workspace: workspace, scene: scene, answers: answers, deleting: deleteTitle, delete: delete,
              history: (undo: shown?.place.canUndo == true && changes.waiting == 0, redo: shown?.place.canRedo == true && changes.waiting == 0, move: { move(back: $0) }),
              connect: { connecting = $0; inspectorAway = true }, duplicate: { duplicate($0) },
              moveMenu: { [session] id in try? await session?.moveMenu(box: id) }, moveInto: { moveBox($0, into: $1) },
              iconMenu: { [session] id, text, set in try? await session?.iconMenu(box: id, text: text, set: set) },
              setIcons: { change("set_box_icons", ["box_id": $0, "icons": $1], words: true) },
              contextView: { change("create_view", ["context_of": $0], words: true) },
              compareCompose: { composeFor = $0 },
              kindMenu: { [session] id in try? await session?.kindMenu(box: id) },
              columnsAsk: ColumnsAsk(menu: { [session] rows in try? await session?.columnsMenu(rows) },
                                     pasted: { [session] text, at, rows in try? await session?.columnsPasted(text, at: at, into: rows) },
                                     save: { box, rows in saveColumns(box, rows) }),
              importIcons: { [session] files, form, chosen in
                guard let session else { throw CoreError.refused("No workspace is open.") }
                return try await session.importIcons(files: files, form: form, chosen: chosen)
              },
              bringIcons: { change("import_icons", $0.dictionary(adding: [:]), words: true) },
              removeIconSet: { change("remove_icon_set", ["prefix": $0], words: true) },
              fail: { failed = $0 },
              grouping: { await groupAsk() }, grouped: { group($0) },
              stuck: shown.map { now in now.workspace.views.first { $0.id == now.view }?.attached ?? [:] } ?? [:],
              takeOff: { change("detach_note", ["note_id": $0], words: true) },
              stickOn: { change("attach_note", ["note_id": $0, "box_id": $1], words: true) },
              naming: $naming) { change($0, $1) }
      .inspectorColumnWidth(min: 300, ideal: 340, max: 420)
      // On the phone a sheet that leaves the canvas and the bar at the top to be pressed.
      .presentationDetents([.fraction(0.45), .large])
      .presentationBackgroundInteraction(.enabled(upThrough: .fraction(0.45)))
  }

  /// A box chosen in "Move into…": moved as one change, said in the history's words.
  private func moveBox(_ box: String, into: String?) {
    var arguments: [String: Any] = ["box_id": box]
    if let into { arguments["into_box_id"] = into }
    change("move_box_into", arguments, words: true)
  }

  private var searchPanel: some View {
    SearchPanel(all: shown.map(Search.searchable(in:)) ?? [], text: $searchText) { go(to: $0) }
      .presentationDetents([.medium, .large])
  }

  /// Every view of the workspace by its title, the core's.
  @ViewBuilder private var viewItems: some View {
    ForEach(workspace?.views ?? [], id: \.id) { shown in
      let titled = self.shown?.titles[shown.id] ?? name(of: shown)
      Button(titled) { show(shown.id) }
        .accessibilityIdentifier("view: \(titled)")
    }
    // The web's "Model views" that open a dialog (J98, J88, J144): read-only, also while locked;
    // which there are is the core's ("Requirements" where SysML is used).
    Divider()
    ForEach(modelViewsMenu) { entry in
      Button(entry.says, systemImage: Self.modelViewIcons[entry.key] ?? "square.grid.2x2") {
        if entry.key == "graph" { modelGraphShown = true } else { modelViewAsk = ModelViewAsk(key: entry.key) }
      }
      .disabled(session == nil)
      .accessibilityIdentifier(entry.says)
    }
    // The web's tabs (J51): a view added, an added one renamed or deleted; the first view is
    // neither, as the core says ("Choose an added view").
    Divider()
    Button("New view\u{2026}", systemImage: "plus.rectangle.on.rectangle") { addingView = true }
      .disabled(!editing || changes.waiting > 0)
      .accessibilityIdentifier("New view\u{2026}")
    Button("New flow\u{2026}", systemImage: "point.3.connected.trianglepath.dotted") { addingFlow = true }
      .disabled(!editing || changes.waiting > 0)
      .accessibilityIdentifier("New flow\u{2026}")
    let added = shownView.flatMap { $0.name?.isEmpty == false ? $0 : nil }
    Button("Rename this view\u{2026}", systemImage: "pencil") { viewTitle = ""; renamingView = added?.id }
      .disabled(!editing || added == nil || changes.waiting > 0)
      .accessibilityIdentifier("Rename this view\u{2026}")
    Button("Delete this view", systemImage: "trash", role: .destructive) { if let added { deleteView(added) } }
      .disabled(!editing || added == nil || changes.waiting > 0)
      .accessibilityIdentifier("Delete this view")
    // The web's "Notation" beside the tabs (J89, J117): its groups folded while the workspace
    // uses none of their language, open once it does.
    // A submenu takes no `.disabled`: while it may not change, an item that says it, disabled.
    if let notations, !editing || changes.waiting > 0 {
      Button(Self.notationTitle(notations), systemImage: "pencil.and.ruler") {}
        .disabled(true)
        .accessibilityIdentifier("Notation")
    } else if let notations {
      Menu {
        ForEach(notations.choices, id: \.self) { notationChoice($0) }
        ForEach(notations.groups, id: \.title) { group in
          if group.used {
            Section(group.title) { ForEach(group.choices, id: \.self) { notationChoice($0) }; sequenceItem(group) }
          } else {
            Menu(group.title) { ForEach(group.choices, id: \.self) { notationChoice($0) }; sequenceItem(group) }
          }
        }
      } label: {
        Label(Self.notationTitle(notations), systemImage: "pencil.and.ruler")
      }
      .accessibilityIdentifier("Notation")
    }
    // A SysML view's own (J147): its filters and viewpoints, in its form.
    if let view = shownView, let sysml = view.sysml {
      Button("SysML view\u{2026}", systemImage: "line.3.horizontal.decrease.circle") {
        // What it is and what it is a view of are the core's choices, asked as the form opens.
        Task {
          let choices = try? await session?.sysmlViewChoices()
          editingSysmlView = SysmlViewAsk(view: view.id, filters: sysml.filters ?? [], viewpoints: sysml.viewpoints ?? [], doc: sysml.doc ?? "", aliases: sysml.aliases ?? [], choices: choices)
        }
      }
      .disabled(!editing || changes.waiting > 0)
      .accessibilityIdentifier("SysML view\u{2026}")
    }
    // What the view leaves off (J94), each shown again where the diagram puts it.
    if let left = shownView?.leftOff, !left.isEmpty {
      Section("Left off this view") {
        ForEach(left, id: \.self) { id in
          let called = workspace?.model.objects.first { $0.id == id }?.name ?? id
          Button("Show \(called) again", systemImage: "eye") { change("show_on_view_again", ["box_id": id], words: true) }
            .disabled(!editing || changes.waiting > 0)
            .accessibilityIdentifier("Show \(called) again")
        }
      }
    }
  }

  /// "New sequence diagram…" or "New SysML sequence view…", last in its group (J107, J146): its form.
  @ViewBuilder private func sequenceItem(_ group: Session.NotationMenu.Group) -> some View {
    if let sequence = group.sequence {
      Button(sequence.label) { addingSequence = SequenceAsk(notation: sequence.notation) }
    }
  }

  /// A notation of the menu, ticked where it is the view's (none: no notation of its own).
  private func notationChoice(_ choice: Session.NotationMenu.Choice) -> some View {
    Toggle(choice.label, isOn: Binding(get: { choice.picked }, set: { on in
      if on { change("set_view_notation", ["notation": choice.notation ?? "none"], words: true) }
    }))
  }

  /// "Notation", as the web's button says it: the view's own, or the one taken on from around it.
  static func notationTitle(_ menu: Session.NotationMenu) -> String {
    let all = menu.choices + menu.groups.flatMap(\.choices)
    let label = { (notation: String) in all.first { $0.notation == notation }?.label ?? notation }
    if let own = menu.own { return "Notation: \(label(own))" }
    if let drawnIn = menu.drawnIn { return "Notation: \(label(drawnIn)), taken on from around it" }
    return "Notation"
  }

  /// Another tool's diagram brought onto the view open as one change (`import_diagram`, J162);
  /// what the core refuses is said at the form's field, which stays up, and nothing changes. A text
  /// is read as what it is, whichever format was chosen (J182), and SysML v2's refusal is said in the
  /// field's words (J141, J175): both the core's (`import_rule`).
  private func importDiagram(_ input: ImportInput, as format: ImportRule.Format) {
    guard let session, editing else { return }
    importWorking = true
    importProblem = nil
    ask(failing: { said($0) }, keep: true, {
      var asSysml = format.id == "sysml"
      do {
        let imported: Session.Imported
        var from = format.name
        switch input {
        case .text(let text):
          let reading = try await Task.detached { try ImportRule.readAs(format.id, text: text) }.value
          if let refused = reading.refused {
            importProblem = refused
            return (session, try await session.shown(), nil)
          }
          from = reading.name
          asSysml = reading.readAs == "sysml"
          imported = asSysml ? try await session.importSysml(text: text) : try await session.importDiagram(reading.readAs, text: text)
        case .files(let files):
          imported = try await session.importSysml(files: files.map { (name: $0.name, text: $0.text) })
        case .named(let named):
          // Read whole, as the field's text is; a line it does not read is said by its name (J197).
          let text = named.text, name = named.shown.name
          let reading = try await Task.detached { try ImportRule.readAs(format.id, text: text) }.value
          if let refused = reading.refused {
            importProblem = await Task.detached { ImportRule.named(refused, name: name) }.value
            return (session, try await session.shown(), nil)
          }
          from = reading.name
          asSysml = reading.readAs == "sysml"
          do {
            if asSysml && named.file {
              imported = try await session.importSysml(files: [(name: name, text: text)])
            } else {
              imported = asSysml ? try await session.importSysml(text: text) : try await session.importDiagram(reading.readAs, text: text)
            }
          } catch CoreError.refused(let words) {
            let file = named.file
            importProblem = await Task.detached {
              // A file's is named by the reader, which read it as a file.
              asSysml ? ImportRule.sysmlRefused(words, text: text, name: file ? nil : name, file: file) : ImportRule.named(words, name: name)
            }.value
            return (session, try await session.shown(), nil)
          }
        }
        importing = nil
        if let report = imported.report { importReport = ImportReport(from: from, text: report) }
        if let sentence = try await session.said(at: imported.shown.place.cursor) { say(sentence) }
        return (session, imported.shown, nil)
      } catch CoreError.refused(let words) {
        guard asSysml else { importProblem = words; return (session, try await session.shown(), nil) }
        let text: String? = if case .text(let text) = input { text } else { nil }
        importProblem = await Task.detached { ImportRule.sysmlRefused(words, text: text) }.value
        return (session, try await session.shown(), nil)
      }
    }, done: { importWorking = false })
  }

  /// An example of the catalogue brought in as one change (`load_example`, J90), said in the
  /// history's words; where none can come onto this view, the core's words on a card and no tool.
  private func addExample(_ id: String) {
    guard let session, editing else { return }
    if let refused = examplesMenu?.refused {
      failed = refused
      return
    }
    ask(failing: { said($0) }, keep: true) {
      let now = try await session.loadExample(id)
      if let sentence = try await session.said(at: now.place.cursor) { say(sentence) }
      return (session, now, nil)
    }
  }

  /// The workspaces ticked gathered onto the Overview (`update`: those gathered before read again)
  /// as one change, said in the history's words; each that did not read is a card of its own, and
  /// where none read the core's problem stays in the sheet and nothing changes.
  private func gather(_ chosen: [String], from others: [Gathering.Other], update: Bool) {
    guard let session, editing, !gathering else { return }
    gathering = true
    gatherProblem = nil
    ask(failing: { said($0) }, keep: true, {
      let done = try await Gathering.gather(into: session, chosen: chosen, from: others, update: update)
      if let problem = done.said?.problem {
        gatherProblem = problem
        return (session, try await session.shown(), nil)
      }
      gatherShown = false
      show(cards: done.said?.cards ?? [])
      guard let now = done.shown else { return (session, try await session.shown(), nil) }
      if let sentence = try await session.said(at: now.place.cursor) { say(sentence) }
      return (session, now, nil)
    }, done: { gathering = false })
  }

  /// Cards said at once, one after the other.
  private func show(cards: [String]) {
    cardsWaiting += cards
    if failed == nil, !cardsWaiting.isEmpty { failed = cardsWaiting.removeFirst() }
  }

  /// Whether there is anything to clear: greyed as the web greys it (DiagramEditor.vue, `canClear`:
  /// a change in the log, an object or a connection), which is when the entry is offered, not a rule
  /// of the model.
  private var clearable: Bool {
    guard let shown else { return false }
    return shown.place.length > 0 || !shown.workspace.model.objects.isEmpty || !shown.workspace.model.connections.isEmpty
  }

  /// What "Clear workspace" says first, in the web's words (ClearWorkspace.vue); for a file of
  /// Files, that the file itself is emptied.
  private var clearSaid: String {
    let goes = "Every diagram, object and connection of this workspace is deleted, and the change log with them. This cannot be undone. Export first what you want to keep."
    return inFile ? goes + " The file itself is emptied, where it is in Files." : goes
  }

  /// Everything of the workspace gone (J43): its file emptied by what writes it, once its writes are
  /// done, and a session of nothing under the same name in its place, written by the same; the
  /// workspace stays, on its Overview, with nothing to undo.
  private func clearWorkspace() {
    guard let session, editing else { return }
    let keeping = keepings[session], name = name
    ask(failing: { "The workspace was not cleared. \(said($0))" }) {
      try await keeping?.kept.clear()
      let fresh = try await Session.open(Session.new(named: name))
      let now = try await fresh.lock(false)
      if let keeping { keep(keeping, for: fresh) }
      return (fresh, now, name)
    }
  }

  /// The menu's groups of the formats (J162), in the order they first come.
  static func groups(of formats: [ImportRule.Format]) -> [(title: String, formats: [ImportRule.Format])] {
    var order: [String] = []
    for format in formats where !order.contains(format.group) { order.append(format.group) }
    return order.map { group in (group, formats.filter { $0.group == group }) }
  }

  /// The history as the core reads it, for its panel and the bar of the past.
  private func readHistory() async {
    guard let session else { return }
    changesRead = (try? await session.history()) ?? changesRead
  }

  /// "Restore this version" (J149): what comes after the change viewed goes from the history for
  /// good (`Session.restore`), and the past is now.
  private func restoreVersion() {
    guard let session, unlocked, viewingPast else { return }
    ask(failing: { said($0) }, keep: true) {
      let restored = try await session.restore()
      viewingPast = false
      await readHistory()
      return (session, restored.shown, nil)
    }
  }

  /// A place of the history gone to (J31, J149): before now the past is viewed, and nothing
  /// changes until "Back to now"; now, the editor edits again.
  private func lookBack(_ position: Int) {
    guard let session else { return }
    // While it may still be changed: the past is looked at read only.
    fieldEdit.flush()
    ask(failing: { said($0) }, keep: true) {
      let now = try await session.go(to: position)
      viewingPast = now.place.cursor < now.place.length
      return (session, now, nil)
    }
  }

  /// A step of the flow open changed in its form, moved to a place counted from 1, or deleted,
  /// each a tool of the core (J13), said in the history's words.
  private func changeStep(_ step: Session.Step, _ how: StepChange) {
    switch how {
    case .edit: changingStep = step
    case .move(let place): change("move_flow_step", ["step_id": step.id, "position": place], words: true)
    case .delete: change("delete_flow_step", ["step_id": step.id], words: true)
    }
  }

  /// An added view deleted at once, without a question, as the web's tab does (J51): said with
  /// the way back, undo.
  private func deleteView(_ gone: Workspace.View) {
    let called = gone.name ?? ""
    change("delete_view", ["view_id": gone.id]) { _ in
      say("Deleted the view \u{201C}\(called)\u{201D}. Undo brings it back.")
    }
  }

  /// What Share offers, in the core's order and words (`exports`): the PNG drawn by the app, every
  /// other file the core's. The PDF is the app's own, after the PNG.
  @ViewBuilder private var shareItems: some View {
    ForEach(exportsOffer?.formats ?? []) { format in
      Button { share(format.format, as: format) } label: { Label(format.label, systemImage: Self.icon(format.format)); Text(format.hint) }
        .accessibilityIdentifier(format.label)
      if format.format == "png" {
        Button { share("pdf") } label: { Label("PDF", systemImage: "doc.richtext"); Text("Document, to print") }
          .accessibilityIdentifier("PDF")
      }
    }
  }

  static func icon(_ format: String) -> String {
    switch format {
    case "png": "photo"
    case "svg": "scribble"
    case "llm": "text.document"
    case "viewer": "macwindow"
    default: "doc.plaintext"
    }
  }

  private var workspace: Workspace? { shown?.workspace }
  /// What the asks of the view open are of: the session (each workspace opened is another), the view
  /// and the place in the history. Two workspaces at the same view and place are not one.
  private var openAsked: String {
    "\(session.map { "\(ObjectIdentifier($0).hashValue)" } ?? "")|\(shown?.view ?? "")|\(shown?.place.cursor ?? -1)|\(shown?.place.length ?? -1)"
  }
  /// The view open, as the session says it.
  private var shownView: Workspace.View? { shown.flatMap { now in now.workspace.views.first { $0.id == now.view } } }
  private var view: String { shown?.view ?? "landscape" }
  private var crumbs: [Core.Crumb] { shown?.crumbs ?? [] }

  /// A workspace's file: read by the core and its log played into a new session, off the main
  /// thread. One the reference refuses says why in its words, and what was open stays.
  private func openFile(_ url: URL) {
    replace { open(file: url) }
  }

  private func open(file url: URL) {
    opening = url.lastPathComponent
    failed = nil
    ask(failing: { error in
      if case CoreError.refused(let words) = error { return words }
      return "\(url.lastPathComponent) did not open: \(error)"
    }) {
      // Opened again while its last write goes on (or the open one): read after it.
      await Kept.settled(at: url)
      let (read, file) = try await Task.detached {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let read = try Data(contentsOf: url)
        return (read, try Core.readWorkspaceFile(read))
      }.value
      let session = try await Session.open(file)
      // Opened to look at, as the web's lock keeps it (J66); "Edit" unlocks it.
      let shown = try await session.lock(true)
      // Its changes are kept in it from now on (#105, stage 4.4).
      let base = Keeper.entries(of: file)
      keep(Keeping(kept: Kept(keeper: Keeper(url: url, read: read), named: file.name, entries: base, failed: keptFailures.told), inFile: true), for: session)
      onRecent(url, named: file.name)
      return (session, shown, file.name)
    } done: { opening = nil }
  }

  /// The example of the catalogue, in a session of its own.
  /// At launch: what the app kept in its one place before Home, then the workspace of the folder
  /// opened last (Home's first), else the example.
  private func open() {
    if FileManager.default.fileExists(atPath: Keeper.inThisApp.path) { return openKept(Keeper.inThisApp, id: nil) }
    // Asked first, as a file given at launch is asked after it and takes its place.
    ask(failing: { "The example did not open: \($0). Restart the app to try again." }) {
      let last: FolderServer.Listed?
      do {
        last = try await Task.detached { try HomeLists.recent(await FolderServer.inThisApp.workspaces()).first }.value
      } catch {
        // Not taken for nothing kept: said, and the example opens meanwhile.
        let opened = try await exampleOpened()
        failed = "Your workspaces in this app could not be read: \(said(error)) The example opens meanwhile."
        return opened
      }
      if let last { return try await keptOpened(FolderServer.inThisApp.file(of: last.id), id: last.id, named: last.name, atLaunch: true) }
      return try await exampleOpened()
    }
  }

  private func exampleOpened() async throws -> (Session, Session.Shown, String?) {
    let example = Session.example()
    let session = try await Session.open(example)
    let shown = try await session.lock(true)
    let base = Keeper.entries(of: example)
    // Kept nowhere until its first change, then in the app's folder.
    keep(Keeping(kept: Kept(newIn: FolderServer.inThisApp, named: "Example", entries: base, failed: keptFailures.told), inFolder: true), for: session)
    return (session, shown, "Example")
  }

  /// A workspace in no file the app kept, open for editing as it was left: one of its folder (`id`),
  /// or the one of its one place before Home, moved into the folder once it opened. Marked opened.
  /// One that does not open is put aside as it is, before anything is written in its place, and
  /// offered to Files; the example opens instead, so no launch is stuck on it.
  private func openKept(_ place: URL, id: String?, named listed: String? = nil) {
    ask(failing: { error in
      // From Home: the open workspace stays, and so does the file, where it is.
      let why = said(error)
      return "\(listed ?? "The workspace") did not open: \(why.hasSuffix(".") ? why : why + ".") It stays in this app, as it is."
    }) {
      try await keptOpened(place, id: id, named: listed, atLaunch: id == nil)
    }
  }

  /// `atLaunch`: one that does not open leaves the example open, said on a card; only the one
  /// place of before is put aside, as the next change would write over it. A file of the folder
  /// stays where it is: nothing writes over it there, and another program may be writing it.
  private func keptOpened(_ place: URL, id: String?, named listed: String? = nil, atLaunch: Bool) async throws -> (Session, Session.Shown, String?) {
    // Open in this window from when it begins to open: no window deletes it meanwhile.
    if let id { OpenWorkspaces.shared.hold(id, in: window) }
    // Opened again while its writes still go on (left a moment ago, or the open one): read after them.
    if let id { await FolderServer.inThisApp.settled(for: id) }
    do {
      let (read, file) = try await Task.detached { () -> (Data, Core.WorkspaceFile) in
        let read = try Data(contentsOf: place)
        return (read, try Core.readWorkspaceFile(read))
      }.value
      let session = try await Session.open(file)
      let shown = try await session.lock(false)
      let folder = FolderServer.inThisApp
      var kept = id
      // The one place of before moved into the folder; where that fails it stays kept there.
      if kept == nil { kept = try? await folder.takeIn(place) }
      let base = Keeper.entries(of: file)
      guard let kept else {
        keep(Keeping(kept: Kept(keeper: Keeper(url: place, read: read), named: file.name, entries: base, failed: keptFailures.told), inApp: true), for: session)
        return (session, shown, file.name)
      }
      try? await folder.opened(kept)
      keep(Keeping(kept: Kept(keeper: Keeper(url: folder.file(of: kept), read: read), named: file.name, entries: base, id: kept, folder: folder, failed: keptFailures.told),
                   inApp: true, inFolder: true), for: session)
      return (session, shown, file.name)
    } catch {
      // Not opened: what this window still has open is held again, or nothing.
      if let kept { hold(kept) } else { OpenWorkspaces.shared.hold(nil, in: window) }
      guard atLaunch else { throw error }
      guard id == nil else {
        let opened = try await exampleOpened()
        let why = said(error)
        failed = "\(listed ?? "The workspace opened last") did not open: \(why.hasSuffix(".") ? why : why + ".") It stays in this app, as it is; the example opens meanwhile."
        return opened
      }
      // Not put aside, it stays where it is, and nothing opens that could write over it.
      let aside = try Keeper.putAside(place, into: Keeper.asides)
      asides = Keeper.putAside(in: Keeper.asides)
      let opened = try await exampleOpened()
      let why = said(error)
      failed = "The workspace kept in this app did not open: \(why.hasSuffix(".") ? why : why + ".") It is put aside as it was, as \u{201C}\(Self.asideName(aside))\u{201D}: \u{201C}Save what did not open\u{201D} under More gives it to Files."
      return opened
    }
  }

  /// What was put aside, by the name it is offered under: without the time it was put aside.
  static func asideName(_ aside: URL) -> String {
    let name = aside.lastPathComponent
    guard let space = name.dropFirst(19).firstIndex(of: " ") else { return name }
    return String(name[name.index(after: space)...])
  }

  /// What was put aside, to Files as it was; forgotten by the app once it is there. The journeys
  /// give the place by its path (`DRILLGRAM_SAVE_FILE`), as the picker would answer.
  private func saveAside(_ aside: URL) {
    do {
      let document = WorkspaceDocument(data: try Data(contentsOf: aside))
      if let path = ProcessInfo.processInfo.environment["DRILLGRAM_SAVE_FILE"] {
        try document.data.write(to: URL(fileURLWithPath: path))
        savedAside(aside)
      } else {
        toFiles = false
        savingAside = aside
        copy = document
      }
    } catch {
      failed = "What did not open was not saved: \(said(error))"
    }
  }

  private func savedAside(_ aside: URL) {
    try? Keeper.forget(aside)
    asides = Keeper.putAside(in: Keeper.asides)
    say("Saved what did not open to Files")
  }

  /// A workspace from nothing (J58): an empty Overview, open for editing, in no file.
  private func create(named name: String) {
    ask(failing: { "The new workspace did not open: \(said($0))" }) {
      let session = try await Session.open(Session.new(named: name))
      let shown = try await session.lock(false)
      // Kept in the app's folder at once, as the web keeps a new workspace (J165).
      let kept = Kept(newIn: FolderServer.inThisApp, named: name, entries: [], failed: keptFailures.told)
      var keeping = Keeping(kept: kept, inFolder: true)
      do {
        try await kept.makeNow()
        keeping.inApp = true
      } catch {
        keeping.unsaved = true
        failed = "\(name) is not kept, not even in this app: \(said(error)) Save it to Files to keep it."
      }
      keep(keeping, for: session)
      return (session, shown, name)
    }
  }

  /// A workspace made from an example of the catalogue on Home (J175 step 1), kept in the app's
  /// folder at once: it starts there, Undo off.
  private func create(from example: Examples.Example) {
    ask(failing: { "\(example.name) could not be made: \(said($0))" }) {
      let file = Session.fromExample(example.id, named: example.name, edition: example.edition)
      let session = try await Session.open(file)
      let shown = try await session.lock(false)
      let kept = Kept(newIn: FolderServer.inThisApp, named: example.name, entries: Keeper.entries(of: file), failed: keptFailures.told)
      var keeping = Keeping(kept: kept, inFolder: true)
      do {
        try await kept.makeNow()
        keeping.inApp = true
      } catch {
        keeping.unsaved = true
        failed = "\(example.name) is not kept, not even in this app: \(said(error)) Save it to Files to keep it."
      }
      keep(keeping, for: session)
      return (session, shown, example.name)
    }
  }

  /// The name asked answered: a new workspace of it, or the open one renamed.
  private func named(_ asked: NameAsk) {
    let typed = typedName.trimmingCharacters(in: .whitespaces)
    guard !typed.isEmpty else { return }
    switch asked {
    case .new: create(named: typed)
    case .rename:
      // One in a file (or kept by the app) has its name changed there first, once its writes are done.
      guard let kept else { name = typed; return }
      Task {
        do {
          // Its file renamed once its writes are done, or, kept nowhere yet, made with the new name.
          try await kept.rename(to: typed)
          if kept === self.kept { name = typed }
          // A file's row on Recent has the new name at once.
          if let url = await kept.url, inFile { try? await RecentFiles.inThisApp.renamed(url, to: typed) }
        } catch {
          let file = await kept.url?.lastPathComponent ?? typed
          failed = switch error {
          case Keeper.Failure.refused(let words): words
          case Keeper.Failure.changedBehind: "The workspace was not renamed: \(file) was changed elsewhere since it was opened."
          case Keeper.Failure.unwritable(let words): "The workspace was not renamed: \(file) cannot be written. \(words)"
          default: "The workspace was not renamed: \(said(error))"
          }
        }
      }
    }
  }

  /// `then`, once the changes kept in this app only are saved, or left on purpose.
  private func replace(_ then: @escaping () -> Void) {
    // What is typed goes to its own workspace first: a change not saved yet, so it asks too.
    let typed = fieldEdit.holds
    fieldEdit.flush()
    // Kept in the folder, a workspace stays on Home: only one the app could not keep asks.
    if (unsaved || typed) && !inFile { replacing = Replacing(then: then) } else { then() }
  }

  /// Another view of the workspace, opened by the session, nothing selected in it.
  private func show(_ id: String) {
    guard let session else { return }
    fieldEdit.flush()
    ask(failing: { "The view did not open: \(said($0))" }) { (session, try await session.open(view: id), nil) }
  }

  /// Asks the session off the main thread; its answer is shown unless a newer one already is, and
  /// what was shown stays until then. What went wrong is said on the error card.
  /// Asked after every ask before it (`Changes`), so that two at once keep their order. `keep`:
  /// what is selected stays where the answer still has it (a change, the lock), and the same view
  /// is drawn where it stood.
  private func ask(failing: @escaping (Error) -> String, keep: Bool = false, _ work: @escaping () async throws -> (Session, Session.Shown, String?), done: @escaping () -> Void = {}) {
    asked += 1
    let number = asked
    changes.run {
      do {
        let (session, now, name) = try await work()
        done()
        took(now, of: session, named: name, number: number, keep: keep)
        if keep { await note(session) }
      } catch {
        done()
        if keep { answers += 1 }
        if number > answered { failed = failing(error) }
      }
    }
  }

  /// What the session answered, shown unless a newer answer is.
  private func took(_ now: Session.Shown, of session: Session, named name: String? = nil, number: Int, keep: Bool) {
    if keep { answers += 1 }
    guard number > answered else { return }
    answered = number
    // Another view ends the play, as on the web.
    if now.view != shown?.view { playing = nil }
    let same = keep && now.view == shown?.view && session === self.session
    // Another session: nothing typed for the one before goes to it.
    if session !== self.session { fieldEdit.drop() }
    if session !== self.session, let keeping = keepings[session] {
      show(keeping)
      keepings.keep(only: [session, self.session])
    }
    self.session = session
    if let name { self.name = name }
    shown = now
    if !same { selected = nil }
    draw(now.view, of: now.workspace, through: now.lens, hidden: now.hidden, inPlace: same)
  }

  /// What writes the workspace of `session` from now on: shown with it (`took`), at once where it is
  /// the open one already.
  private func keep(_ keeping: Keeping, for session: Session) {
    keepings[session] = keeping
    if session === self.session { show(keeping) }
  }

  private func show(_ keeping: Keeping) {
    hold(keeping.kept)
    kept = keeping.kept
    inApp = keeping.inApp
    inFolder = keeping.inFolder
    inFile = keeping.inFile
    unsaved = keeping.unsaved
    notKept = nil
  }

  /// What this window has open, for every window of the app: at once where its id is known (one of
  /// the folder), else once its file is made.
  private func hold(_ kept: Kept) {
    let window = window
    Task {
      if let id = await kept.id {
        OpenWorkspaces.shared.hold(id, in: window)
        return
      }
      OpenWorkspaces.shared.hold(nil, in: window)
      await kept.settled()
      if kept === self.kept { OpenWorkspaces.shared.hold(await kept.id, in: window) }
    }
  }

  /// The entries of the log the changes just made (`session_noted`), given to what writes the
  /// workspace they were made in, always; what the screen shows of it only while it is the open one.
  private func note(_ session: Session) async {
    guard let keeping = keepings[session], let fresh = try? await session.noted(), !fresh.isEmpty else { return }
    await keeping.kept.take(fresh)
    guard session === self.session else { return }
    if inFolder && !inApp && !unsaved, await keeping.kept.failure == nil {
      // The first change of one in no file: kept in the app's folder from now on, said in the bar.
      inApp = true
      keepings[session]?.inApp = true
      hold(keeping.kept)
      AccessibilityNotification.Announcement("\(name) is kept in this app only, until it is saved to Files.").post()
    }
  }

  /// What a `Kept` told of its failure: of the open workspace, nothing more is written and "Save a
  /// copy" keeps its changes; of one left, the card names it and offers its copy.
  private func keptFailed(_ failure: KeptFailure) {
    Task {
      let file = await failure.kept.url?.lastPathComponent
      let keptName = await failure.kept.name
      let said = file.map { Keeper.said(failure.error, file: $0) }
        ?? "\(keptName) is not kept, not even in this app: \(self.said(failure.error)) Save a copy to keep it."
      if failure.kept === kept {
        notKept = said
        if !inFile { unsaved = true }
        // Nothing of it kept in the app: the bar says nothing of it.
        if !(await failure.kept.made) { inApp = false }
        if let session { keepings[session]?.unsaved = !inFile; keepings[session]?.inApp = inApp }
      } else {
        failedCopy = (failure.kept, said)
      }
      failed = said
    }
  }

  private func nextFailure() {
    guard failed == nil, !failureShown, let next = keptFailures.next() else { return }
    // Marked at once, on the main thread: its card's words come after awaits.
    failureShown = true
    keptFailed(next)
  }

  /// "Save a copy" on the card of a workspace that did not take its changes.
  private func copyOffered(for text: String) -> (() -> Void)? {
    if text == notKept { return inApp || !inFile ? { saveToFiles() } : { saveCopy() } }
    if let failedCopy, text == failedCopy.said {
      return {
        Task {
          let all = await failedCopy.kept.everything, copyName = await failedCopy.kept.name
          do { copy = WorkspaceDocument(data: try Keeper.file(named: copyName, entries: all)) } catch { failed = "The copy could not be made: \(said(error))" }
        }
      }
    }
    return nil
  }

  /// A new file of the workspace, its log as the app knows it: the example's, or one whose file
  /// did not take the changes.
  private func saveCopy() {
    toFiles = false
    guard let kept else { return }
    let name = name
    Task {
      let all = await kept.everything
      do { copy = WorkspaceDocument(data: try Keeper.file(named: name, entries: all)) } catch { failed = "The copy could not be made: \(said(error))" }
    }
  }

  /// One in no file saved where the person picks, and kept there from then on; `then` once it is.
  /// The journeys give the place by its path (`DRILLGRAM_SAVE_FILE`), as the picker would answer.
  private func saveToFiles(then: (() -> Void)? = nil) {
    guard let kept else { return }
    let name = name
    Task {
      let all = await kept.everything
      saveToFiles(WorkspaceDocument(data: try Keeper.file(named: name, entries: all)), then: then)
    }
  }

  private func saveToFiles(_ made: @autoclosure () throws -> WorkspaceDocument, then: (() -> Void)?) {
    do {
      let document = try made()
      savedThen = then
      if let path = ProcessInfo.processInfo.environment["DRILLGRAM_SAVE_FILE"] {
        let url = URL(fileURLWithPath: path)
        try document.data.write(to: url)
        keepIn(url)
      } else {
        toFiles = true
        copy = document
      }
    } catch {
      savedThen = nil
      failed = "The workspace was not saved: \(said(error))"
    }
  }

  /// A workspace's file opened or saved, on Home's Recent by its bookmark (3b); where that fails, it
  /// is said: the file is open all the same.
  private func onRecent(_ url: URL, named name: String) {
    Task {
      do { try await RecentFiles.inThisApp.opened(url, named: name) } catch {
        failed = "\(name) is open, but is not on Home: \(said(error))"
      }
    }
  }

  /// The file just saved keeps the changes from now on, as one opened does.
  private func keepIn(_ url: URL) {
    toFiles = false
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    do {
      let left = kept, leftName = name
      let read = try Data(contentsOf: url)
      let saved = Keeper.entries(of: try Core.readWorkspaceFile(read))
      if let session {
        keep(Keeping(kept: Kept(keeper: Keeper(url: url, read: read), named: name, entries: saved, failed: keptFailures.told), inFile: true), for: session)
      }
      onRecent(url, named: name)
      // Kept in a file of the person's from now on: its copy in the app's folder goes from Home once
      // its writes are done and the file saved holds them all; else it stays, and that is said.
      Task {
        do { try await left?.leave(for: url) } catch is Kept.NotWhole {
          failed = "\(leftName) is saved to Files, but the file does not hold every change: its copy stays in this app, on Home."
        } catch {
          failed = "\(leftName) is saved to Files; its copy stays in this app, on Home: \(said(error))"
        }
      }
      savedThen?()
    } catch {
      failed = "The workspace was saved, but is not kept in its file: \(error.localizedDescription)"
    }
    savedThen = nil
  }

  /// Unlocked: the editing bar, Undo and Redo.
  private var unlocked: Bool { shown?.locked == false }
  /// Whether the workspace may be changed: unlocked, and not the past viewed (J149).
  private var editing: Bool { unlocked && !viewingPast }

  /// The system's undo while unlocked: a step where the history has one and no change is under way.
  private var undo: UndoManager? {
    guard unlocked else { return nil }
    return SessionUndo(can: { back in (back ? shown?.place.canUndo : shown?.place.canRedo) == true && changes.waiting == 0 }, move: { move(back: $0) })
  }

  /// The lock (J66), on or off; what is selected stays.
  private func lock(_ on: Bool) {
    guard let session else { return }
    // While it may still be changed: what a field has typed is saved first.
    if on {
      fieldEdit.flush()
      several = false
    }
    ask(failing: { "The lock did not change: \(said($0))" }, keep: true) { (session, try await session.lock(on), nil) }
  }

  /// A change through a tool of the session (the tools the web's agent uses); what the core
  /// refuses is said in its words. `words`: the history's sentence of it is said after (J151).
  private func change(_ tool: String, _ arguments: [String: Any], words: Bool = false, then: ((Data) -> Void)? = nil) {
    guard let session, editing else { return }
    let given = Arguments(arguments)
    ask(failing: { said($0) }, keep: true) {
      let (answer, now) = try await session.change(tool, given)
      then?(answer)
      // `{changed: false}`: the core made nothing of it (a person has no technology in C4).
      if (try? JSONSerialization.jsonObject(with: answer) as? [String: Any])?["changed"] as? Bool == false { say("Nothing changed.") }
      else if words, let sentence = try await session.said(at: now.place.cursor) { say(sentence) }
      return (session, now, nil)
    }
  }

  /// Undo or redo a step of the history, said in its words (J125).
  private func move(back: Bool) {
    // While the past is viewed too (J149): undo and redo step along the log as ever.
    guard let session, unlocked else { return }
    fieldEdit.drop()
    ask(failing: { said($0) }, keep: true) {
      let moved = try await back ? session.undo() : session.redo()
      say(moved.words)
      return (session, moved.shown, nil)
    }
  }

  /// The libraries of "+" that have a tab, the one the core shows first first.
  private func tabbed(_ menu: Session.ShapeMenu) -> [Session.ShapeMenu.Library] {
    let tabs = menu.libraries.filter { menu.tabs.contains($0.name) }
    return tabs.filter { $0.name == menu.first } + tabs.filter { $0.name != menu.first }
  }

  /// A shape added as the core says (its `add`), named after it, selected, its name ready to type
  /// over in the inspector; its library is the one picked last, and picked on this view. Nothing is
  /// presented between the menu and the box: an alert raised from the menu's press was sometimes
  /// taken away with the menu.
  private func addShape(_ shape: Session.Shape, from library: String) {
    // Kept for the quick menu (J34): the latest first, each once.
    let kept = Session.Picked(library: library, label: shape.label)
    keepPicked([kept] + pickedShapes.filter { $0 != kept })
    recentLibraries = [library] + recentLibraries.filter { $0 != library }
    if !hereLibraries.contains(library) { hereLibraries.append(library) }
    // Put where the canvas shows it, beside the card selected (`Session.addShape`, J124); brought
    // into sight only where the core puts it out of sight.
    guard let session, editing else { return }
    guard let seen = canvasLink.view?.seen else {
      failed = "\(shape.label) was not added: no diagram is shown to put it on."
      return
    }
    ask(failing: { said($0) }, keep: true) {
      let added = try await session.addShape(shape.add, name: shape.label, camera: seen.camera, canvas: seen.canvas)
      if let box = added.box { await MainActor.run { if added.unseen { revealing = box } else { selected = .card(box) }; naming = box } }
      return (session, added.shown, nil)
    }
  }

  /// A sticky note (J69): a box drawn as a note, "Sticky note" its text to type over at once, shown
  /// where notes were hidden, as the web's toolbar adds one.
  private func addNote() {
    if shown?.lens.notesHidden == true, let lens = shown?.lens { var shownNotes = lens; shownNotes.notesHidden = false; look(shownNotes) }
    // A note is its text alone, named by its first line (the core's `note_title`), put where the
    // canvas shows it, beside the card selected (`Session.addBox`, J124); brought into sight only
    // where the core puts it out of sight.
    guard let session, editing, let details = try? JSONSerialization.data(withJSONObject: ["shape": "stickyNote", "description": "Sticky note"]) else { return }
    guard let seen = canvasLink.view?.seen else {
      failed = "The note was not added: no diagram is shown to put it on."
      return
    }
    ask(failing: { said($0) }, keep: true) {
      let added = try await session.addBox(kind: "box", name: "Sticky note", details: details, camera: seen.camera, canvas: seen.canvas)
      // In sight it is selected where it is; out of sight the view goes to it (`reveal` zooms to read).
      if let box = added.box { await MainActor.run { if added.unseen { revealing = box } else { selected = .card(box) }; naming = box } }
      return (session, added.shown, nil)
    }
  }

  /// What "Group" asks the core of the cards selected (`acts`), with the frames of the view.
  private func groupAsk() async -> GroupAsk? {
    guard let session, editing, let first = chosenCards.first else { return nil }
    let chosen = chosenCards
    guard let acts = try? await session.acts(on: first, selected: chosen) else { return nil }
    let groups = shown.flatMap { now in now.workspace.views.first { $0.id == now.view }?.groups } ?? []
    return GroupAsk(cards: acts.group, selected: chosen, grouped: acts.grouped, existing: groups, why: acts.noGroup)
  }

  /// The form of "Group" let go: the cards in a frame (`group_boxes`; a name the view has joins
  /// that frame), or out of theirs (`ungroup_boxes`), said in the history's words.
  private func group(_ choice: GroupChoice) {
    switch choice {
    case .group(let cards, let name, let what, let look):
      var arguments: [String: Any] = ["box_ids": cards, "name": name]
      if let what { arguments["description"] = what }
      if !look.style.isEmpty { arguments["style"] = look.style }
      if !look.colour.isEmpty { arguments["color"] = look.colour }
      if let opacity = look.opacity { arguments["opacity"] = opacity }
      change("group_boxes", arguments, words: true)
    case .ungroup(let cards):
      change("ungroup_boxes", ["box_ids": cards], words: true)
    case .edit(let group, let name, let what, let look, let parent):
      var arguments: [String: Any] = ["group_id": group, "name": name, "description": what, "style": look.style, "color": look.colour, "parent_group_id": parent]
      if let opacity = look.opacity { arguments["opacity"] = opacity }
      change("edit_group", arguments, words: true)
    case .delete(let group):
      change("delete_group", ["group_id": group], words: true)
    }
  }

  /// A line from one box to another (`add_relationship`), selected after: its label next.
  private func connect(_ from: String, to: String) {
    connecting = nil
    // On a flow a line picks the connection the next step goes along (J13): the core's answer.
    if shown?.kinds[view] == "flow", let session {
      Task {
        do {
          let picked = try await session.stepPicked(from: from, onto: to)
          if let step = picked.step {
            addingStep = StepAsk(offers: try await session.stepOffers(), along: step.connection, reverse: step.back)
          } else if let words = picked.refused {
            failed = words
          }
        } catch {
          failed = "No step was picked: \(said(error))"
        }
      }
      return
    }
    change("add_relationship", ["from": from, "to": to]) { answer in
      if let id = (try? JSONSerialization.jsonObject(with: answer) as? [String: Any])?["id"] as? String {
        selecting = .line(id)
        // Its label next, the keys in it: what is typed is the line's label.
        if finderOpen { labelNext = id } else { naming = id }
      }
    }
  }

  /// The cards a line from `from` can be drawn to, found by name: those of the view open.
  private func ends(from: String) -> [Search.Found] {
    (scene?.cards ?? []).filter { $0.id != from }.map { Search.Found(id: $0.id, name: $0.name, kind: $0.kind, view: view, where: nil) }
  }

  private func say(_ words: String) {
    #if DEBUG
    SaidReport.last = words
    #endif
    note = Note(words: words, count: (note?.count ?? 0) + 1)
    AccessibilityNotification.Announcement(words).post()
  }

  /// A delete that asks first, as the web's (J88, J94).
  struct Deleting: Identifiable {
    let id = UUID()
    /// The cards it is asked of: deleted, or left off this view.
    let cards: [String]
    let title: String
    let text: String
    /// Left off this view rather than deleted: cards from outside the box the view is of; `rest`,
    /// the others selected with them, deleted after.
    let leave: Bool
    var rest: [String] = []
  }

  /// Delete: the selected line, or every card selected, as the core says (`deletion`, the web's
  /// canvas/deletion.ts): at once, after a question that says what goes with them, or cards from
  /// outside the box the view is of offered to be left off this view, the rest deleted after.
  private func delete() {
    guard editing, let session else { return }
    // What was typed for the card that goes goes with it.
    fieldEdit.drop()
    switch selected {
    case .line(let id):
      Task {
        guard case .line(let line)? = try? await session.deletion(line: id) else {
          failed = "This line stands for lines inside its cards: delete those on the view they are on."
          return
        }
        change("delete_relationships", ["relationship_ids": [line]], words: true)
      }
    case .card:
      delete(chosenCards, left: false)
    case nil: break
    }
  }

  /// The cards, by the core's answer; `left`: those to be left off already are.
  private func delete(_ cards: [String], left: Bool) {
    guard let session, !cards.isEmpty else { return }
    let open = view
    ask(failing: { said($0) }, keep: true) {
      switch try await session.deletion(cards: cards, left: left) {
      case .remove(let cards)?:
        return try await removeCards(cards, from: open, of: session)
      case .ask(let cards, let title, let text)?:
        deleting = Deleting(cards: cards, title: title, text: "\(text) Undo brings it back.", leave: false)
      case .leaveOff(let cards, let rest, let title)?:
        deleting = Deleting(cards: cards, title: title, text: "A card outside the frame is deleted on its own diagram. Here it can be left off: the note \"Left off this view\" beside the key names it, and the view no longer brings it. Undo brings it back.", leave: true, rest: rest)
      case .line?, nil:
        break
      }
      return (session, try await session.shown(), nil)
    }
  }

  private func confirm(_ asked: Deleting) {
    deleting = nil
    guard let session else { return }
    if asked.leave {
      let rest = asked.rest
      change("leave_off_view", ["box_ids": asked.cards], words: true) { _ in
        Task { @MainActor in delete(rest, left: true) }
      }
    } else {
      let open = view
      ask(failing: { said($0) }, keep: true) { try await removeCards(asked.cards, from: open, of: session) }
    }
  }

  /// The cards taken off the view (`cardsRemoved`), said in the history's words; one that stays,
  /// a card from outside the frame, is said on the error card in the web's words.
  private func removeCards(_ cards: [String], from open: String, of session: Session) async throws -> (Session, Session.Shown, String?) {
    let now = try await session.removeCards(cards, from: open).shown
    if now.place.cursor > 0, let sentence = try await session.said(at: now.place.cursor) { say(sentence) }
    if let positions = now.workspace.views.first(where: { $0.id == open })?.positions, cards.contains(where: { positions[$0] != nil }) {
      failed = "Cards outside the frame are deleted on their own diagram, not here."
    }
    return (session, now, nil)
  }

  /// Moving and resizing cards while editing (#105): what cards held show, where they land and
  /// what a frame allows are the core's (`session_look`'s `drag` and `drop`, `pull_box`); each drag
  /// or pull is one change, said in the history's words, a refusal on the error card in the core's.
  private var moving: CanvasView.Editing? {
    guard editing, let session else { return nil }
    var editing = CanvasView.Editing(
      held: { card, selected, from, to in try? await session.drag(card, selected: selected, from: from, to: to) },
      drop: { card, selected, from, to in dropped { try await session.drop(card, selected: selected, from: from, to: to) } },
      step: { card, selected, by in dropped { try await session.drop(card, selected: selected, by: by) } },
      pull: { id, frame in
        change("pull_box", ["box_id": id, "x": Double(frame.minX), "y": Double(frame.minY), "width": Double(frame.width), "height": Double(frame.height)], words: true)
      })
    // While cards are held, the live picture with them where the core holds them (`held`).
    editing.picture = { cards, zoom in try? await session.heldPicture(cards: cards, zoom: zoom) }
    // A message or a state change dragged (J107, J115): where the core shows it, and let go one
    // change said in the history's words, a refusal on the error card in the core's.
    editing.itemHeld = { item, from, to in try? await session.dragItem(item, from: from, to: to) }
    editing.itemDropped = { item, from, to in
      ask(failing: { said($0) }, keep: true) {
        let made = try await session.dropItem(item, from: from, to: to)
        if let why = made?.refused { failed = why }
        let now = try await session.shown()
        if made?.moved == true, let sentence = try await session.said(at: now.place.cursor) { say(sentence) }
        return (session, now, nil)
      }
    }
    // A line drawn from a card's handle (J194): what it shows held and what letting it go makes
    // are the core's (`connect`, `connected`).
    editing.lineHeld = { card, to, left in try? await session.lineHeld(card, to: to, left: left) }
    editing.lineDropped = { card, to, left in lineDrawn(card, to: to, left: left) }
    return editing
  }

  /// A line let go (J194): on a card that takes it, one change said in the history's words, the
  /// line selected and its label next, as "Connect to…" does; on a flow the step along it (J13);
  /// a refusal on the error card in the core's words; elsewhere nothing, and nothing is said.
  private func lineDrawn(_ card: String, to: CGPoint, left: Bool) {
    guard let session, editing else { return }
    ask(failing: { said($0) }, keep: true) {
      let made = try await session.lineDropped(card, to: to, left: left)
      if let words = made.refused { failed = words }
      if let step = made.step { addingStep = StepAsk(offers: try await session.stepOffers(), along: step.connection, reverse: step.back) }
      // On a sequence diagram the message between the two lifelines, asked in its form.
      if let message = made.message { messageAsk = MessageAsk(message: nil, ends: (message.from, message.to)) }
      let now = try await session.shown()
      if let line = made.line {
        if let sentence = try await session.said(at: now.place.cursor) { say(sentence) }
        selecting = .line(line)
        if finderOpen { labelNext = line } else { naming = line }
      }
      return (session, now, nil)
    }
  }

  /// Cards let go: the change the core made of it, said in the history's words; where it made
  /// none, why in its words on the error card, and the cards stay where they were.
  private func dropped(_ letting: @escaping () async throws -> Session.Dropped?) {
    guard let session, editing else { return }
    ask(failing: { said($0) }, keep: true) {
      guard let made = try await letting() else { return (session, try await session.shown(), nil) }
      if let why = made.refused { failed = why }
      else if made.moved, let sentence = try await session.said(at: made.shown.place.cursor) { say(sentence) }
      if !made.glides.isEmpty {
        glide = CanvasView.Glide(count: (glide?.count ?? 0) + 1, moves: made.glides.map { .init(card: $0.card, from: $0.from.cg, to: $0.to.cg) })
      }
      return (session, made.shown, nil)
    }
  }

  /// The cards selected, the one first.
  private var chosenCards: [String] {
    guard case .card(let id) = selected else { return [] }
    return [id] + besides.filter { $0 != id }
  }

  /// "Select several", the web's button for a finger (J47): it stays pressed, and while it is each
  /// tap adds a card to the selection or takes it out; Shift and Command with a keyboard do so too.
  private var severalButton: some View {
    Button("Select several", systemImage: several ? "checklist.checked" : "checklist") { several.toggle() }
      .disabled(!editing)
      .tint(several ? .accentColor : nil)
      .accessibilityAddTraits(several ? .isSelected : [])
      .accessibilityHint("A tap adds a card or takes it out.")
      .accessibilityIdentifier("Select several")
  }

  /// Arrange, as the web's button: the diagram, or the cards selected where there are two or more.
  /// Busy, it is disabled; the canvas shows "Arranging".
  private var arrangeButton: some View {
    let some = chosenCards.count >= 2
    return Button("Arrange", systemImage: "rectangle.3.group") { arrangeNow() }
      .disabled(!editing || arranging || changes.waiting > 0)
      .keyboardShortcut("a", modifiers: .shift)
      .accessibilityHint(some ? "Arranges the \(chosenCards.count) selected cards." : "Arranges the diagram.")
      .accessibilityIdentifier("Arrange")
  }

  /// Arranged by the core's layout engine (`arrange_diagram`) off the main thread, one step of the
  /// history, said in its words; nothing moved is said as the web says it.
  private func arrangeNow() {
    guard editing, let session, !arranging else { return }
    let chosen = chosenCards
    var arguments: [String: Any] = ["short_paths": shortLines]
    if chosen.count >= 2 { arguments["box_ids"] = chosen }
    arranging = true
    ask(failing: { said($0) }, keep: true, {
      let before = try await session.shown().place
      let now = try await session.change("arrange_diagram", Arguments(arguments)).shown
      if now.place.cursor != before.cursor, let sentence = try await session.said(at: now.place.cursor) { say(sentence) }
      else { say("Already arranged: every card is in place") }
      return (session, now, nil)
    }, done: { arranging = false })
  }

  /// "Duplicate" on a card: the cards selected with it copied beside them (`duplicate_boxes`).
  private func duplicate(_ id: String) {
    let chosen = chosenCards.contains(id) ? chosenCards : [id]
    change("duplicate_boxes", ["box_ids": chosen], words: true)
  }

  /// "Compare with Docker Compose" (J100), shown while a box is named.
  private var composeShown: Binding<QuickIcons?> {
    Binding(get: { composeFor.map { QuickIcons(id: $0) } }, set: { composeFor = $0?.id })
  }

  /// The panel of the comparison for a box (J100): what differs is the core's; "Add" opens the box
  /// and adds the service as its container, "Update" gives a container the file's technology, each
  /// one change; a press on an entry opens the box with that container selected.
  private func composePanel(_ box: String) -> some View {
    let session = session
    return ComposePanel(name: names[box] ?? box, answers: answers, locked: !editing,
                        compare: { text in
                          guard let session else { return (nil, "No workspace is open.") }
                          do { return (try await session.composeDifferences(box: box, text: text), nil) }
                          catch { return (nil, said(error)) }
                        },
                        add: { composeAdd($0, into: box) },
                        update: { item in if let id = item.box { change("edit_box", ["box_id": id, "technology": item.file ?? ""], words: true) } },
                        select: { container in composeFor = nil; selecting = .card(container); open(box) })
  }

  private func composeAdd(_ item: Session.ComposeDifference, into box: String) {
    guard let session, editing, let name = item.service else { return }
    var arguments: [String: Any] = ["name": name, "kind": "container"]
    if let technology = item.technology { arguments["technology"] = technology }
    if let description = item.description { arguments["description"] = description }
    let given = Arguments(arguments)
    ask(failing: { said($0) }, keep: true) {
      // A box lands in the view open: the box's own.
      _ = try await session.open(inside: box)
      let now = try await session.change("add_box", given).shown
      if let sentence = try await session.said(at: now.place.cursor) { say(sentence) }
      return (session, now, nil)
    }
  }

  /// "Icons" from the quick menu (J34), shown while a box is named.
  private var iconsShown: Binding<QuickIcons?> {
    Binding(get: { iconsFor.map { QuickIcons(id: $0) } }, set: { iconsFor = $0?.id })
  }

  /// The inspector's sheet of icons for a box, from the quick menu (J34).
  private func quickIcons(_ box: String) -> some View {
    let session = session
    return IconSheet(box: box, workspace: workspace, answers: answers,
                     ask: { id, text, set in try? await session?.iconMenu(box: id, text: text, set: set) },
                     importAsk: { files, form, chosen in
                       guard let session else { throw CoreError.refused("No workspace is open.") }
                       return try await session.importIcons(files: files, form: form, chosen: chosen)
                     },
                     bring: { change("import_icons", $0.dictionary(adding: [:]), words: true) },
                     remove: { change("remove_icon_set", ["prefix": $0], words: true) },
                     fail: { failed = $0 }) { change("set_box_icons", ["box_id": box, "icons": $0], words: true) }
  }

  /// What the quick menu offers on a card or the canvas (J34), the core's, with the shapes picked last.
  private var quickMenuAsk: (String?) async -> [Session.QuickItem] {
    let (session, recent) = (session, pickedShapes)
    return { card in (try? await session?.quickMenu(card: card, recent: recent)) ?? [] }
  }

  /// A shape picked, kept first, the others after it (J34), as many as the quick menu ever offers.
  private func keepPicked(_ list: [Session.Picked]) {
    pickedShapesKept = (try? JSONEncoder().encode(Array(list.prefix(12)))) ?? Data()
  }

  /// What the quick menu's pick does (J34), as the web's ring: a shape added as "+" adds it, the
  /// others of the menu kept after it; "Add existing object"; on a card Open, Edit (its inspector),
  /// Icons, Connect to… and Delete.
  private func quickPicked(_ item: Session.QuickItem, on card: String?, offered: [Session.QuickItem]) {
    if let shape = item.shape, let library = shape.library {
      let others = offered.compactMap { one in one.shape.flatMap { s in s.library.map { Session.Picked(library: $0, label: s.label) } } }
      keepPicked(Session.picked(Session.Picked(library: library, label: shape.label), after: others))
      addShape(shape, from: library)
      return
    }
    switch item.key {
    case "existing": pickExisting()
    case "open": if let card { open(card) }
    case "edit": if let card { selected = .card(card); inspectorAway = false }
    case "icons": if let card { selected = .card(card); iconsFor = card }
    case "connect": if let card { selected = .card(card); connecting = card; inspectorAway = true }
    case "delete": if let card { selected = .card(card); delete() }
    default: break
    }
  }

  /// "Add existing object": the picker of what the view can take, as the core says it.
  private func pickExisting() {
    guard editing, let session else { return }
    Task {
      do { offers = try await session.placeable() } catch { failed = said(error) }
    }
  }

  /// A box of the model put on the view open (`place_box`), then selected and brought into sight.
  private func place(_ id: String) {
    change("place_box", ["box_id": id], words: true) { _ in revealing = id }
  }

  /// What Delete deletes, as the core titles it (`deletionTitle`), asked as the selection changes;
  /// until then the web's words for nothing selected.
  private var deleteTitle: String { deleteTitleSaid ?? "Select the cards to delete first, or a line" }

  /// The words of a refusal as the core says them, else the error.
  private func said(_ error: Error) -> String {
    if case CoreError.refused(let words) = error { return words }
    return "\(error)."
  }

  /// The view as the core draws it through the reader's lens, laid out off the main thread; what
  /// was shown stays until then.
  /// `zoom`: the canvas is at a level of detail its live picture lacks. `rooms`: asked for again for
  /// the rooms far out, once.
  private func draw(_ id: String, of workspace: Workspace, through lens: Lens, hidden: Set<String>, inPlace: Bool = false, zoom: Double? = nil, rooms: Bool = false) {
    drawing += 1
    let asked = drawing
    // The canvas paints the picture the core keeps of the session's view (`LiveCanvas`), kept up on
    // the session's thread; the old scene stays up until the new one has come. A view opened is
    // decoded at the level of detail it is fitted at, in about the window's room.
    let session = self.session
    let room = inPlace ? nil : UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.bounds.size }.first
    Task {
      var live: LiveCanvas?
      if let session, let kept = try? await session.liveCanvas(in: workspace, fitting: room, zoom: zoom), kept.view == id { live = kept.canvas }
      let drawn = await Task.detached { [live] in DrillgramKit.Scene(workspace: workspace, view: id, lens: lens, hidden: hidden, live: live) }.value
      guard asked == drawing else { return }
      self.inPlace = inPlace
      scene = drawn
      if let card = revealing {
        revealing = nil
        reveal = Canvas.Reveal(card: card, count: (reveal?.count ?? 0) + 1)
      }
      if let hit = selecting {
        selecting = nil
        if drawn.has(hit) { selected = hit }
      }
      if Faces.bundled == nil { failed = "The app has lost its fonts: reinstall it to draw the diagram." }
      else if let why = drawn.failure { failed = "This view is not drawn yet: \(why)" }
      // Painted, the view is asked for again with the room each piece takes far out; nothing moves.
      else if live?.roomsSaid == false, !rooms { draw(id, of: workspace, through: lens, hidden: hidden, inPlace: true, rooms: true) }
    }
  }

  /// The view open as the export draws it (`display_list`), off the main thread: what Share writes
  /// as PNG and PDF and the key's signs are painted from.
  private func exportPicture(_ shown: Session.Shown) async throws -> Picture {
    if let picture = scene?.picture { return picture }
    let (workspace, view, lens, hidden) = (shown.workspace, shown.view, shown.lens, shown.hidden)
    return try await Task.detached {
      guard let faces = Faces.bundled else { throw CoreError.error("the app has lost its fonts") }
      return try Picture.of(workspace: workspace, view: view, faces: faces, icons: Icons.bundled, input: try lens.input(in: workspace, hidden: hidden))
    }.value
  }

  /// Another lens, set in the session: the view drawn again through it.
  private func look(_ lens: Lens) {
    guard let session else { return }
    ask(failing: { "The lens did not change: \(said($0))" }) { (session, try await session.set(lens), nil) }
  }

  /// The view open as a file to share: SVG as the core exports it, PNG and PDF painted from the
  /// picture shown, in the export's light theme, a text the core writes (the workspace as Markdown
  /// for "LLM"); named as the core names it, made off the main thread, then the system's share
  /// sheet. The button turns into a spinner at once and stays so until the sheet is up.
  private func share(_ format: String, as offered: Session.Exports.Format? = nil) {
    guard let session, scene != nil, let shown else { return }
    sharing = format
    Task {
      defer { sharing = nil }
      do {
        let svg = format == "svg" || format == "pdf" || format == "png" ? try? await session.svg(faces: Faces.bundled, icons: Icons.bundled) : nil
        var name = offered?.file ?? svg.map { Export.name($0.name, as: format) } ?? "\(shown.titles[shown.view] ?? "diagram").\(format)"
        let data: Data
        switch format {
        case "svg":
          guard let svg else { data = try await session.svg(faces: Faces.bundled, icons: Icons.bundled).data; break }
          data = svg.data
        case "pdf":
          let picture = try await exportPicture(shown)
          data = try await Task.detached { try Export.pdf(picture) }.value
        case "png":
          let picture = try await exportPicture(shown)
          data = try await Task.detached { try Export.png(picture) }.value
        default:
          guard let offered, let file = try await session.exported(offered) else {
            failed = [offered?.failed, exportsOffer?.again].compactMap { $0 }.joined(separator: " ")
            return
          }
          name = file.name
          data = file.data
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appendingPathComponent(name)
        try data.write(to: file)
        #if DEBUG
        // The journeys read what is shared from the path they give (ShareJourney).
        if let path = ProcessInfo.processInfo.environment["DRILLGRAM_SHARED_FILE"] { try? data.write(to: URL(fileURLWithPath: path)) }
        #endif
        ShareSheet.present(file)
      } catch {
        failed = offered.map { "\($0.failed) \(said(error))" } ?? "The \(format.uppercased()) could not be made: \(said(error))"
      }
    }
  }

  /// What the decision form wrote, saved by the core through `session_event`: one change; told the
  /// decision it opens once the answer is in, none where the core saved nothing (a blank title) or
  /// the session failed (said on a card): the form stays, with what was written.
  private func saveDecision(day: String, written: [String: String], number: Int?, boxes: [String]?, opened: @escaping (Int?) -> Void) {
    guard let session, editing else { opened(nil); return }
    final class Opens: @unchecked Sendable { var number: Int? }
    let opens = Opens()
    ask(failing: { "The decision was not saved: \(said($0))" }, keep: true, {
      guard let saved = try await session.saveDecision(day: day, written: written, number: number, boxes: boxes) else {
        return (session, try await session.shown(), nil)
      }
      opens.number = saved.opens
      return (session, saved.shown, nil)
    }, done: { opened(opens.number) })
  }

  /// What a hint is about (J87), opened: its view, its card or line selected; `form`: the
  /// inspector up to put it right (the web's pencil, "Open its form").
  private func go(to hint: Session.Hints.Hint, form: Bool) {
    let there = hint.view ?? view
    if let box = hint.box {
      openWhereItStands(view: there, box: box)
    } else if let line = hint.line {
      if there != view { show(there) }
      selected = .line(line)
    }
    if form { inspectorAway = false }
  }

  /// An event the core offers in a panel ("Ignore here", a rule set's switch, J87): one change, said
  /// in the history's words, a refusal on the error card in the core's.
  private func give(_ event: RawObject) {
    guard let session, editing else { return }
    ask(failing: { said($0) }, keep: true) {
      let made = try await session.event(json: event.json)
      if made.changed, let sentence = try await session.said(at: made.shown.place.cursor) { say(sentence) }
      return (session, made.shown, nil)
    }
  }

  /// A box of the model graph, the tree or the requirements opened on its diagram (J98, J144):
  /// where the core says (`boxShownAt`), its card selected and in sight.
  private func openOnItsDiagram(_ box: String) {
    guard let session else { return }
    Task {
      do {
        guard let at = try await session.boxShownAt(box) else { return }
        openWhereItStands(view: at.view, box: at.card)
      } catch {
        failed = said(error)
      }
    }
  }

  /// A box a decision is about, opened where it stands: that view, its card selected and in sight.
  private func openWhereItStands(view: String, box: String) {
    if view == self.view {
      reveal = Canvas.Reveal(card: box, count: (reveal?.count ?? 0) + 1)
    } else {
      revealing = box
      show(view)
    }
  }

  /// "Export as Markdown" of the decisions: the core's document, to the share sheet.
  private func shareDecisions(_ file: Session.DecisionsFile) {
    do {
      let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      let url = folder.appendingPathComponent(file.name)
      try Data(file.text.utf8).write(to: url)
      #if DEBUG
      if let path = ProcessInfo.processInfo.environment["DRILLGRAM_SHARED_FILE"] { try? Data(file.text.utf8).write(to: URL(fileURLWithPath: path)) }
      #endif
      ShareSheet.present(url)
    } catch {
      failed = "The decisions were not exported: \(said(error))"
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

/// The app's blue, set once for all of it. In the light the system's. In the dark the system's reads
/// 4.37 : 1 on the grey rows of forms and panels (Apple's contrast audit, the inspector at the largest
/// text), so text and symbols take a lighter blue there; white text cannot read on that, so what is
/// filled behind white text (a prominent button) takes a deeper one.
/// In the light nothing is set: the system draws as it always did (a bar's buttons in the text's
/// colour, not blue).
enum Blue {
  static let dark = Color(red: 0.353, green: 0.675, blue: 1)
  static let fill = Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0, green: 0.4, blue: 0.867, alpha: 1) : .systemBlue })

  /// The app's tint in the dark only.
  struct InTheDark: ViewModifier {
    @Environment(\.colorScheme) private var scheme
    func body(content: Content) -> some View { content.tint(scheme == .dark ? Blue.dark : nil) }
  }
}

/// What went wrong, on a card in the top right corner (docs/agents/design.md). It goes by itself
/// after 8 seconds, or by its button.
struct ErrorCard: View {
  let text: String
  /// "Save a copy", where what went wrong is a file that did not take the changes.
  var copy: (() -> Void)? = nil
  let close: () -> Void
  var body: some View {
    HStack(alignment: .top) {
      VStack(alignment: .leading, spacing: 8) {
        Text(text).font(.callout)
        if let copy { Button("Save a copy", action: copy).buttonStyle(.borderedProminent).tint(Blue.fill) }
      }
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

/// What the licences of what the app carries ask to go with it, line by line: the web's notice of
/// the icons (docs/icon-licences.md), and the licence texts of the crates compiled into the core
/// (`packages/core/crates.txt`, bundled from its place; Rust's standard library among them).
struct Notices: View {
  @Environment(\.dismiss) private var dismiss
  enum Part: String, CaseIterable, Identifiable {
    case icons = "Icons", crates = "Crates of the core"
    var id: String { rawValue }
  }
  @State private var part = Part.icons
  private static let icons = Notice.icons()
  private static let crates = Notice.crates()

  var body: some View {
    NavigationStack {
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          ForEach(Array((part == .icons ? Self.icons : Self.crates).enumerated()), id: \.offset) { _, line in
            Text(line.isEmpty ? " " : line).font(.footnote.monospaced()).textSelection(.enabled)
          }
        }
        .padding()
        .id(part)
      }
      .safeAreaInset(edge: .top) {
        Picker("Notices of", selection: $part) {
          ForEach(Part.allCases) { Text($0.rawValue).tag($0) }
        }
        .pickerStyle(.segmented)
        .padding(.horizontal)
        .padding(.vertical, 8)
        .background(.bar)
      }
      .navigationTitle("Notices")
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
        .frame(maxWidth: 130)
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
/// workspace's. Editing, a tag or a group is renamed or deleted there, a change of the workspace
/// (TagsPanel.vue: the tools `rename_tag`, `delete_tag`, `rename_tag_group`, `delete_tag_group`).
struct LensPanel: View {
  @Environment(\.dismiss) private var dismiss
  let groups: [Workspace.TagGroup]
  @State var lens: Lens
  /// How many boxes have a tag.
  let count: (String) -> Int
  /// A tool of the workspace's tags asked; none where it is looked at, not changed (J66).
  var edit: ((String, [String: Any]) -> Void)? = nil
  let set: (Lens) -> Void
  /// A tag or a group being renamed: its form's title, the tool and its id's key, and the name typed.
  @State private var renaming: (title: String, tool: String, key: String, id: String)?
  @State private var typed = ""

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
            HStack {
              Text(group.name)
              Spacer()
              if edit != nil {
                changes(name: group.name, rename: ("Rename the tag group \(group.name)", "rename_tag_group", "group_id", group.id),
                        delete: ("Delete the tag group \(group.name)", "Deletes the group and its tags.", "delete_tag_group", "group_id", group.id))
              }
            }
          }
        }
      }
      .alert(renaming?.title ?? "", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } }), presenting: renaming) { asked in
        TextField("Name", text: $typed)
        Button("Cancel", role: .cancel) {}
        Button("Rename") {
          let name = typed.trimmingCharacters(in: .whitespaces)
          if !name.isEmpty { edit?(asked.tool, [asked.key: asked.id, "name": name]) }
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
      if edit != nil {
        changes(name: tag.name, rename: ("Rename the tag \(tag.name)", "rename_tag", "tag_id", tag.id),
                delete: ("Delete the tag \(tag.name)", "Deletes the tag, from every box.", "delete_tag", "tag_id", tag.id))
      }
    }
  }

  /// "Rename" and "Delete" of a tag or a group, in the web's words; a delete is one change, which
  /// undo takes back, so nothing is asked first.
  func changes(name: String, rename: (label: String, tool: String, key: String, id: String),
               delete: (label: String, hint: String, tool: String, key: String, id: String)) -> some View {
    // Each a finger's size, 44 points both ways, side by side and apart.
    HStack(spacing: 0) {
      Button { typed = name; renaming = (rename.label, rename.tool, rename.key, rename.id) } label: {
        Image(systemName: "pencil").frame(width: 44, height: 44).contentShape(Rectangle())
      }
      .buttonStyle(.borderless)
      .accessibilityLabel(rename.label)
      Button(role: .destructive) { edit?(delete.tool, [delete.key: delete.id]) } label: {
        Image(systemName: "trash").frame(width: 44, height: 44).contentShape(Rectangle())
      }
      .buttonStyle(.borderless)
      .accessibilityLabel(delete.label)
      .accessibilityHint(delete.hint)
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
  /// The view as the export draws it, which holds the key's signs; the live canvas has no key.
  let draw: () async -> Picture?
  /// The view, the lens and the place in the history the key is of: read again when one changes.
  let asked: String
  /// Says what an entry means (J92, `set_key_meaning`; empty words take it off); none where the
  /// workspace is looked at, not changed: the entries are no buttons then.
  var mean: ((Session.KeyEntry, String) -> Void)? = nil
  let fail: (String) -> Void
  @State private var entries: [Session.KeyEntry]?
  @State private var picture: Picture?
  /// The entry whose meaning is asked for, and what is typed (CanvasKey.vue's `start`); what the
  /// field says until something is typed, the core's (`keyWords`), read once.
  @State private var meaning: Session.KeyEntry?
  @State private var keyWords: Session.KeyWords?
  @State private var typed = ""

  var body: some View {
    NavigationStack {
      Group {
        if let entries, entries.isEmpty {
          Text("This view has no key.").foregroundStyle(.secondary).frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if let entries {
          List(entries) { entry in
            if let mean {
              editable(entry, mean: mean)
            } else {
              row(of: entry, pencil: false)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("key: \(entry.label)")
            }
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
      do {
        if keyWords == nil { keyWords = try? await session.keyWords() }
        let read = try await session.key()
        if !read.isEmpty { picture = await draw() }
        entries = read
      } catch {
        entries = []
        fail("The key could not be read: \(error)")
      }
    }
  }

  /// A press says what the entry means, as the web's key: its words with a pencil after them.
  func editable(_ entry: Session.KeyEntry, mean: @escaping (Session.KeyEntry, String) -> Void) -> some View {
    let asking = Binding(get: { meaning == entry }, set: { if !$0 { meaning = nil } })
    return Button { typed = entry.meaning ?? ""; meaning = entry } label: { row(of: entry, pencil: true) }
      .buttonStyle(.plain)
      .accessibilityLabel("What \(entry.label) means")
      .accessibilityValue(entry.meaning ?? "")
      .accessibilityIdentifier("key: \(entry.label)")
      .alert("Meaning of \(entry.label)", isPresented: asking) {
        TextField(keyWords?.placeholder(of: entry.id) ?? "", text: $typed)
        Button("Cancel", role: .cancel) {}
        Button("Keep") {
          let said = typed.trimmingCharacters(in: .whitespaces)
          if said != (entry.meaning ?? "") { mean(entry, said) }
        }
      }
  }

  /// An entry: its sign, its words and what the workspace says it means.
  func row(of entry: Session.KeyEntry, pencil: Bool) -> some View {
    HStack(alignment: .center, spacing: 12) {
      sign(of: entry.id).frame(width: signSize, height: signSize).accessibilityHidden(true)
      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: 4) {
          Text(entry.label)
          if pencil { Image(systemName: "pencil").font(.footnote).foregroundStyle(.secondary).accessibilityHidden(true) }
        }
        if let meaning = entry.meaning { Text(meaning).font(.footnote).foregroundStyle(.secondary) }
      }
      Spacer(minLength: 0)
    }
    .contentShape(Rectangle())
    .frame(minHeight: 44)
  }

  /// The entry's sign painted in the canvas's theme, fitted into its square.
  @ViewBuilder func sign(of entry: String) -> some View {
    if let sign = picture?.sign(of: entry) {
      let zoom = min(signSize / max(sign.width, 1), signSize / max(sign.height, 1))
      let format = UIGraphicsImageRendererFormat()
      let _ = format.scale = displayScale
      let image = UIGraphicsImageRenderer(size: CGSize(width: sign.width * zoom, height: sign.height * zoom), format: format).image { context in
        context.cgContext.scaleBy(x: zoom, y: zoom)
        Painter.paint(sign, on: ContextSurface(context.cgContext), visible: CGRect(x: 0, y: 0, width: sign.width, height: sign.height), scale: zoom * displayScale, theme: .canvas(dark: scheme == .dark))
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
  /// While editing: a step changed, moved or deleted (J13); nil while locked or a change is under way.
  var changing: ((Session.Step, StepChange) -> Void)?
  /// "Add step…" under the steps, where they may change and the flow is not played.
  var adding: (() -> Void)?
  /// The flow's style (J97), the workspace's: "collaboration" or "sequence"; and the flow drawn in
  /// another, while it may change (`set_flow_style`).
  var style = "collaboration"
  var drawAs: ((String) -> Void)?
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
        // C4's two ways of drawing a dynamic diagram, the same steps (DiagramEditor.vue's "Flow style").
        if let drawAs, playing == nil {
          Picker("Flow style", selection: Binding(get: { style }, set: { if $0 != style { drawAs($0) } })) {
            Label("Collaboration", systemImage: "point.3.connected.trianglepath.dotted").labelStyle(.iconOnly).tag("collaboration")
              .accessibilityLabel("Collaboration")
            Label("Sequence", systemImage: "chart.bar.doc.horizontal").labelStyle(.iconOnly).tag("sequence")
              .accessibilityLabel("Sequence")
          }
          .pickerStyle(.segmented)
          .fixedSize()
          .accessibilityLabel("Flow style")
        }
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
                HStack(spacing: 2) {
                  Text("\(step.number). \(words(step))")
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityAddTraits(playing == i ? .isSelected : [])
                  if let changing {
                    // The web's buttons of a step, in its words.
                    Group {
                      Button("Edit step \(step.number)", systemImage: "pencil") { changing(step, .edit) }
                        .accessibilityIdentifier("Edit step \(step.number)")
                      Button("Move step \(step.number) up", systemImage: "arrow.up") { changing(step, .move(to: i)) }
                        .accessibilityIdentifier("Move step \(step.number) up")
                        .disabled(i == 0)
                      Button("Move step \(step.number) down", systemImage: "arrow.down") { changing(step, .move(to: i + 2)) }
                        .accessibilityIdentifier("Move step \(step.number) down")
                        .disabled(i == steps.count - 1)
                      Button("Delete step \(step.number)", systemImage: "trash") { changing(step, .delete) }
                        .accessibilityIdentifier("Delete step \(step.number)")
                    }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.borderless)
                    .frame(minWidth: 32, minHeight: 32)
                  }
                }
                .padding(.horizontal, 6).padding(.vertical, 4)
                .background(playing == i ? Color.accentColor.opacity(0.18) : .clear, in: RoundedRectangle(cornerRadius: 6))
              }
            }
          }
          .frame(maxHeight: compact ? 120 : 260)
        }
        if let adding, playing == nil {
          Button("Add step\u{2026}", systemImage: "plus", action: adding)
            .buttonStyle(.bordered)
            .accessibilityIdentifier("Add step\u{2026}")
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
  /// What is typed, kept by the one that opens the panel.
  @Binding var text: String
  /// What the field asks for: the web's search, or "Find a card" to connect to (ConnectToDialog).
  var prompt = "Find an object by its title"
  let pick: (Search.Found) -> Void
  @FocusState private var focused: Bool

  var body: some View {
    let results = Search.matching(text, in: all)
    VStack(spacing: 0) {
      HStack {
        Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
        TextField("Search", text: $text, prompt: Text(prompt))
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

/// The canvas shown, held for what it shows when a card is added (J124).
@MainActor final class CanvasLink {
  weak var view: CanvasView?
}

/// The canvas of DrillgramKit in SwiftUI.
struct Canvas: UIViewRepresentable {
  let scene: DrillgramKit.Scene
  /// The same view after a change: drawn where it stood, not switched to.
  var inPlace = false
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
  /// The session's history as the system's undo, while the workspace may be changed.
  var undo: UndoManager? = nil
  /// Moving and resizing cards, while the workspace may be changed.
  var editing: CanvasView.Editing? = nil
  /// Cards a drop let go elsewhere than they land, to glide there once the scene shows them there.
  var glide: CanvasView.Glide? = nil
  /// "Select several" holds: a tap adds a card or takes it out.
  var several = false
  /// Told the cards selected beside the one, after the canvas's update pass.
  var besides: (([String]) -> Void)? = nil
  /// The keys while a flow is played: -1 back, 1 on, 0 stop.
  var step: ((Int) -> Void)? = nil
  /// A tap on the canvas, whatever it selects.
  var tapped: (() -> Void)? = nil
  /// A zoom at a level of detail the live picture is not decoded at yet.
  var level: ((Double) -> Void)? = nil
  /// What a press takes, the core's (`Session.hit`); the cards in a frame; a frame's form; a pin.
  var press: ((CGPoint, Double, Bool) async -> Session.Hit?)? = nil
  /// What the cards selected fade (J22), the core's.
  var focus: (([String]) async -> Session.Focus?)? = nil
  var cardsInFrame: ((String) -> [String])? = nil
  var frameForm: ((String) -> Void)? = nil
  var pin: ((String) -> Void)? = nil
  /// A key of a hardware keyboard on the canvas (J35).
  var key: ((Session.KeyPress) -> Void)? = nil
  /// The comments' pins (J17); a pin pressed; where the next tap places a comment, while one is.
  var pins: [CanvasView.CommentPin] = []
  var commentPin: ((String) -> Void)? = nil
  /// The decision badges of the cards (J101); a badge pressed.
  var badges: [CanvasView.DecisionBadge] = []
  var badge: ((String) -> Void)? = nil
  var placingComment: ((CGPoint, String?) -> Void)? = nil
  /// The quick menu (J34): the core's items, and a pick.
  var quickMenu: ((String?) async -> [Session.QuickItem])? = nil
  var quickPick: ((Session.QuickItem, String?, [Session.QuickItem]) -> Void)? = nil
  /// Grown each time a panel over the canvas goes (the search, a popover, a sheet): the canvas takes
  /// the keys again where nothing holds them.
  var keysBack = 0
  /// The canvas, for what it shows (`CanvasView.seen`).
  var link: CanvasLink? = nil
  let open: (String) -> Void

  final class Coordinator { var fits = 0; var reveal = 0; var glided = 0; var keysBack = 0; var played: Played? }
  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> CanvasView {
    let view = CanvasView(scene: scene)
    link?.view = view
    view.kind = kind
    view.onSelect = { selected = $0 }
    view.onOpen = open
    view.onLevel = level
    view.press = scene.live == nil ? nil : press
    view.focusOf = focus
    view.cardsInFrame = cardsInFrame
    view.onFrameForm = frameForm
    view.onPin = pin
    view.onKey = key
    view.quickMenu = quickMenu
    view.onQuickPick = quickPick
    context.coordinator.fits = fits
    context.coordinator.reveal = reveal?.count ?? 0
    context.coordinator.keysBack = keysBack
    return view
  }

  func updateUIView(_ view: CanvasView, context: Context) {
    if view.kind != kind { view.kind = kind }
    // A new scene is a new picture: another view, or the same through another lens.
    let changed = view.scene.picture !== scene.picture || view.scene.live !== scene.live || view.scene.cards != scene.cards || view.scene.lines != scene.lines
    if changed {
      if inPlace { view.update(scene) } else { view.show(scene) }
      context.coordinator.played = nil
    }
    // Selected from outside the canvas (a line just drawn), where the scene has it; the canvas
    // says its selection after this pass.
    if view.selected != selected, selected.map(scene.has) ?? true, !changed || inPlace {
      view.select(selected, telling: false)
    }
    view.onStep = played == nil ? nil : step
    view.history = undo
    view.editing = editing
    view.onBesides = { [besides] chosen in Task { @MainActor in besides?(chosen) } }
    view.severalHeld = several
    if view.panel != panel { view.panel = panel }
    if context.coordinator.played != played {
      context.coordinator.played = played
      view.play(from: played?.from, to: played?.to, line: played?.line, step: played?.step)
    }
    view.onSelect = { selected = $0 }
    view.onTap = tapped
    view.onLevel = level
    view.press = scene.live == nil ? nil : press
    view.focusOf = focus
    view.cardsInFrame = cardsInFrame
    view.onFrameForm = frameForm
    view.onPin = pin
    view.onKey = key
    view.quickMenu = quickMenu
    view.onQuickPick = quickPick
    view.onOpen = open
    view.pins = pins
    view.badges = badges
    view.onBadge = badge
    view.onCommentPin = commentPin
    view.placingComment = placingComment
    if let glide, context.coordinator.glided != glide.count, view.lands(glide) {
      context.coordinator.glided = glide.count
      view.glide(glide)
    }
    if context.coordinator.keysBack != keysBack {
      context.coordinator.keysBack = keysBack
      view.takeKeysBack()
    }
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

/// What is selected, to change it (#105, stage 4.4): beside the canvas, a sheet where the width is
/// compact. A box: its name, technology, description, kind, colour and tags; a line: its label,
/// technology and direction. Every change is a tool of the session; a field is sent when it is
/// left or Return is pressed, and says the workspace again after every answer.
struct Inspector: View {
  let selected: DrillgramKit.Scene.Hit?
  let workspace: Workspace?
  let scene: DrillgramKit.Scene?
  /// Grows with every answer to a change, refused or not.
  let answers: Int
  /// What Delete deletes, in words: on the phone the sheet lies over the bar's.
  let deleting: String
  let delete: () -> Void
  /// Undo and Redo, whether each can be pressed: on the phone the sheet lies over the bar's.
  let history: (undo: Bool, redo: Bool, move: (Bool) -> Void)
  @Environment(\.horizontalSizeClass) private var width
  /// "Connect to…": a line from this box to the card tapped or found next.
  let connect: (String) -> Void
  /// "Duplicate": the box copied beside it, with those selected beside it.
  let duplicate: (String) -> Void
  /// "Move into…" (J121): what the core offers for a box, none for a note or a port; and a pick
  /// (a box's id, nil for the top).
  let moveMenu: (String) async -> Session.MoveMenu?
  let moveInto: (_ box: String, _ into: String?) -> Void
  /// "Icons" (J36): what the core's picker offers for a box, for a text and a set; and the box's icons
  /// set to what a press sets.
  let iconMenu: (_ box: String, _ text: String, _ set: String?) async -> Session.IconMenu?
  let setIcons: (_ box: String, _ icons: [String]) -> Void
  /// "Open System Context view" (J95): the box's view made the first time, opened after.
  let contextView: (String) -> Void
  /// "Compare with Docker Compose" (J100): its panel for the box.
  let compareCompose: (String) -> Void
  /// "Change kind…" (J122): what the core offers for a box.
  let kindMenu: (String) async -> Session.KindMenu?
  /// A table's columns (J56): what the core says of the rows.
  let columnsAsk: ColumnsAsk
  /// "Import icons…" (J183): what the core says of the files and the fields; the set brought in
  /// (`import_icons` with what the core says it takes); a set taken out of the workspace.
  let importIcons: IconSheet.ImportAsk
  let bringIcons: (RawObject) -> Void
  let removeIconSet: (String) -> Void
  let fail: (String) -> Void
  /// "Group": what the core says of the cards selected, for the form; and what it came to.
  let grouping: () async -> GroupAsk?
  let grouped: (GroupChoice) -> Void
  /// The card a sticky note is stuck on, by note (J69), and "Take off".
  let stuck: [String: String]
  let takeOff: (String) -> Void
  /// "Stick on…": the note stuck on a card of the view without a drag (`attach_note`).
  let stickOn: (_ note: String, _ card: String) -> Void
  /// A box just added: its name field takes the keys, its words selected.
  @Binding var naming: String?
  let change: (String, [String: Any]) -> Void
  @State private var groupForm: GroupAsk?
  /// What "Move into…" offers for the selected box, asked again with every answer; its sheet.
  @State private var moveOffer: (box: String, menu: Session.MoveMenu)?
  @State private var moving = false
  /// The box whose icons are being chosen; the box the core offers icons for.
  @State private var choosingIcons: String?
  @State private var iconsFor: String?
  private struct Chosen: Identifiable { let id: String }
  private var selectedBox: String? { if case .card(let id)? = selected { id } else { nil } }
  /// The note "Stick on…" asks a card for.
  @State private var stickingOn: String?

  var body: some View {
    NavigationStack {
      Form {
        switch selected {
        case .card(let id):
          if let box = workspace?.model.objects.first(where: { $0.id == id }) {
            Section {
              Button("Connect to…", systemImage: "arrow.right") { connect(box.id) }
                .accessibilityHint("Draws a line from \(box.name) to the card you tap or find next.")
              Button("Duplicate", systemImage: "doc.on.doc") { duplicate(box.id) }
                .accessibilityHint("Copies \(box.name) beside it, with its details.")
                .accessibilityIdentifier("Duplicate")
              // The web's card action (J95), where the core's scene says the card offers one.
              if scene?.cards.first(where: { $0.id == box.id })?.context == true {
                Button("Open System Context view", systemImage: "scope") { contextView(box.id) }
                  .accessibilityHint("\(box.name) and what it is connected to, on a view of its own.")
              }
              // The web's card action (J100): a software system with containers, as the core's
              // scene says.
              if box.kind == "softwareSystem", scene?.cards.first(where: { $0.id == box.id })?.containers == true {
                Button("Compare with Docker Compose", systemImage: "shippingbox") { compareCompose(box.id) }
                  .accessibilityHint("What differs between \(box.name)'s containers and a Compose file.")
              }
              // The web's "Icons" on a card (J36), where it carries one: none on a sticky note.
              if iconsFor == box.id {
                Button("Icons", systemImage: "photo") { choosingIcons = box.id }
                  .accessibilityHint("Finds an icon for \(box.name) and puts it on its card.")
              }
              // The web's "Move into…" (J121), where the core offers it for this box.
              if let offer = moveOffer, offer.box == box.id {
                Button("Move into…", systemImage: "arrow.down.right.square") { moving = true }
                  .accessibilityHint(offer.menu.says)
              }
              // The web's "Group" (J52): the cards selected in a frame, or out of theirs.
              Button("Group", systemImage: "square.on.square.dashed") { Task { groupForm = await grouping() } }
                .accessibilityHint("Puts the selected cards in a frame with a name.")
                .accessibilityIdentifier("Group")
              // A sticky note stuck on a card (J69): the web's pin, "Take off".
              if let on = stuck[box.id] {
                Button("Take off", systemImage: "pin.slash") { takeOff(box.id) }
                  .accessibilityHint("Takes the note off \(names[on] ?? on).")
                  .accessibilityIdentifier("Take off")
              } else if box.shape == "stickyNote" {
                // Without a drag (VoiceOver): stepped, a note lands clear of the cards as any card.
                Button("Stick on…", systemImage: "pin") { stickingOn = box.id }
                  .accessibilityHint("Sticks the note on a card: it then goes where the card goes.")
                  .accessibilityIdentifier("Stick on")
                  .confirmationDialog("Stick it on", isPresented: Binding(get: { stickingOn == box.id }, set: { if !$0 { stickingOn = nil } }), titleVisibility: .visible) {
                    ForEach(cardsToStickOn(besides: box.id), id: \.id) { card in Button(card.name) { stickOn(box.id, card.id) } }
                    Button("Cancel", role: .cancel) {}
                  }
              }
            }
            // At the accessibility sizes the actions say their words alone: a word that cannot
            // break ("Group") then has the icon's room too, and is not cut.
            .labelStyle(ActionLabelStyle())
            BoxFields(box: box, groups: workspace?.tags ?? [], answers: answers, naming: $naming, kindMenu: kindMenu, columnsAsk: columnsAsk, change: change)
          }
        case .line(let id):
          if let line = workspace?.model.connections.first(where: { $0.id == id }) {
            LineFields(line: line, names: names, answers: answers, naming: $naming, change: change)
          } else {
            Text("This line stands for lines inside its cards: change those on the view they are on.").foregroundStyle(.secondary)
          }
        case nil: EmptyView()
        }
        if selected != nil {
          Section {
            Button(deleting, systemImage: "trash", role: .destructive, action: delete)
              .accessibilityIdentifier("Delete selected")
          }
        }
      }
      // Made anew for each selection: a field typed in and left by a tap on another card goes, and
      // saves what was typed for its own card (`Field`'s commit as it goes), never for the next.
      .id(String(describing: selected))
      .navigationTitle(title)
      .navigationBarTitleDisplayMode(.inline)
      .sheet(item: $groupForm) { ask in
        GroupForm(ask: ask) { choice in
          groupForm = nil
          if let choice { grouped(choice) }
        }
      }
      .sheet(item: Binding(get: { choosingIcons.map { Chosen(id: $0) } }, set: { choosingIcons = $0?.id })) { chosen in
        IconSheet(box: chosen.id, workspace: workspace, answers: answers, ask: iconMenu, importAsk: importIcons, bring: bringIcons, remove: removeIconSet, fail: fail) { setIcons(chosen.id, $0) }
      }
      .sheet(isPresented: $moving) {
        if let offer = moveOffer {
          MoveIntoSheet(menu: offer.menu) { into in
            moving = false
            moveInto(offer.box, into)
          }
        }
      }
      // Asked off the main thread for the box selected, again after every answer.
      .task(id: "\(selectedBox ?? "")|\(answers)") {
        guard let id = selectedBox else { moveOffer = nil; return }
        let menu = await moveMenu(id)
        moveOffer = menu.map { (id, $0) }
        iconsFor = await iconMenu(id, "", nil) == nil ? nil : id
      }
      .toolbar {
        if width == .compact {
          ToolbarItemGroup(placement: .topBarLeading) {
            Button("Undo", systemImage: "arrow.uturn.backward") { history.move(true) }
              .disabled(!history.undo)
              .accessibilityIdentifier("Undo in the sheet")
            Button("Redo", systemImage: "arrow.uturn.forward") { history.move(false) }
              .disabled(!history.redo)
              .accessibilityIdentifier("Redo in the sheet")
          }
        }
      }
    }
  }

  private var names: [String: String] {
    Dictionary(workspace?.model.objects.map { ($0.id, $0.name) } ?? [], uniquingKeysWith: { a, _ in a })
  }

  /// The cards of the view a note can be stuck on: any but notes, in the order the scene draws them.
  private func cardsToStickOn(besides note: String) -> [DrillgramKit.Scene.Card] {
    let notes = Set(workspace?.model.objects.filter { $0.shape == "stickyNote" }.map(\.id) ?? [])
    return (scene?.cards ?? []).filter { $0.id != note && !notes.contains($0.id) }
  }

  private var title: String {
    switch selected {
    case .card: "Box"
    case .line: "Line"
    case nil: ""
    }
  }
}

struct BoxFields: View {
  let box: Workspace.Box
  let groups: [Workspace.TagGroup]
  let answers: Int
  @Binding var naming: String?
  /// What "Change kind…" offers for the box, the core's; none for a note or a port.
  let kindMenu: (String) async -> Session.KindMenu?
  let columnsAsk: ColumnsAsk
  let change: (String, [String: Any]) -> Void
  @State private var group = ""
  @State private var tag = ""
  @State private var kinds: Session.KindMenu?
  @State private var kindsShown = false

  var body: some View {
    if box.shape == "stickyNote" {
      // A sticky note is its text alone (J69): its first line names it, as the core says.
      Section {
        Field(title: "Text", value: box.description ?? "", answers: answers, lines: true, focus: naming == box.id ? { naming = nil } : nil) {
          change("edit_box", ["box_id": box.id, "description": $0])
        }
      }
    } else {
    Section {
      // A box gathered from other workspaces says their name, description and technology (J99).
      let linked = box.linkedFrom
      Field(title: "Name", value: box.name, answers: answers, fixed: linked != nil, focus: naming == box.id ? { naming = nil } : nil) { change("edit_box", ["box_id": box.id, "name": $0]) }
        // What "Change kind…" offers, off the main thread for the box, again after every answer.
        .task(id: "\(box.id)|\(answers)") { kinds = await kindMenu(box.id) }
      // Only what its kind takes, as the core says (the web's form): a person has no technology.
      if (try? Core.kindDetails(box.kind))?.technologyField ?? true {
        Field(title: "Technology", value: box.technology ?? "", answers: answers, fixed: linked != nil) { change("edit_box", ["box_id": box.id, "technology": $0]) }
      }
      Field(title: "Description", value: box.description ?? "", answers: answers, lines: true, fixed: linked != nil) { change("edit_box", ["box_id": box.id, "description": $0]) }
      if let linked {
        Text("From \(linked): change its name and description there. \"Update from sources\" on the Overview brings them here.")
          .font(.footnote).foregroundStyle(.secondary)
      }
      // "Change kind…" (J122): the core's kinds (asked with the name's row, below), what the box is
      // now said in the row.
      if let kinds {
        Button { kindsShown = true } label: { LabeledContent("Kind", value: kinds.groups.flatMap(\.shapes).first { $0.now }?.label ?? "") }
          .accessibilityIdentifier("Kind")
          .sheet(isPresented: $kindsShown) {
            KindsSheet(menu: kinds) { to in
              kindsShown = false
              change("change_box_kind", to.dictionary(adding: ["box_id": box.id]))
            }
          }
      }
    }
    }
    if box.shape == "table" { ColumnsSection(box: box, answers: answers, ask: columnsAsk, change: change) }
    Section {
      // Its title a row of the section: as a section's header it failed Apple's contrast in the dark.
      Text("Colour")
      LazyVGrid(columns: Array(repeating: GridItem(.flexible(minimum: 44)), count: 5), spacing: 8) {
        swatch(nil)
        ForEach(Kinds.colours, id: \.self) { swatch($0) }
      }
      .padding(.vertical, 4)
    }
    Section {
      ForEach(tagged, id: \.id) { tag in
        HStack {
          Text(tag.said)
          Spacer()
          Button("Untag \(tag.said)", systemImage: "minus.circle") { change("untag_box", ["box_id": box.id, "tag_id": tag.id]) }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderless)
        }
      }
      TextField("Tag group", text: $group, prompt: Text("Group, as Team"))
        .accessibilityIdentifier("Tag group")
        .textInputAutocapitalization(.words)
      TextField("Tag", text: $tag, prompt: Text("Tag, as Shop"))
        .accessibilityIdentifier("Tag")
        .textInputAutocapitalization(.words)
        .submitLabel(.done)
        .onSubmit {
          change("tag_box", ["box_id": box.id, "group": group, "tag": tag])
          tag = ""
        }
    } header: {
      Text("Tags")
    }
  }

  /// The box's tags, "Team: Shop", in the order of their groups.
  private var tagged: [(id: String, said: String)] {
    let mine = Set(box.tags ?? [])
    return groups.flatMap { group in group.tags.filter { mine.contains($0.id) }.map { (id: $0.id, said: "\(group.name): \($0.name)") } }
  }

  private func swatch(_ colour: String?) -> some View {
    let on = box.fill == colour
    return Button { change("set_box_color", ["box_id": box.id, "color": colour ?? NSNull()]) } label: {
      Circle()
        .fill(colour.flatMap { Palette.fills[$0] }.map { Color(cgColor: Palette.colour(hex: $0)) } ?? Color(.secondarySystemBackground))
        .overlay(Circle().strokeBorder(on ? Color.accentColor : Color.secondary.opacity(0.4), lineWidth: on ? 3 : 1))
        .overlay { if colour == nil { Image(systemName: "slash.circle").foregroundStyle(.secondary).accessibilityHidden(true) } }
        .frame(width: 32, height: 32)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(Kinds.name(of: colour))
    .accessibilityAddTraits(on ? .isSelected : [])
  }
}

struct LineFields: View {
  let line: Workspace.Connection
  let names: [String: String]
  let answers: Int
  /// A line just drawn: its label takes the keys.
  @Binding var naming: String?
  let change: (String, [String: Any]) -> Void

  var body: some View {
    Section {
      Field(title: "Label", value: line.label ?? "", answers: answers, focus: naming == line.id ? { naming = nil } : nil) { change("edit_relationship", ["relationship_id": line.id, "label": $0]) }
      Field(title: "Technology", value: line.technology ?? "", answers: answers) { change("edit_relationship", ["relationship_id": line.id, "technology": $0]) }
    }
    Section {
      // As the web's line form (J55): no colour first, then the line colours; a press colours it.
      Text("Colour")
      LazyVGrid(columns: Array(repeating: GridItem(.flexible(minimum: 44)), count: 5), spacing: 8) {
        swatch(nil)
        ForEach(LineFields.colours, id: \.self) { swatch($0) }
      }
      .padding(.vertical, 4)
    }
    Section {
      // Solid, dashed or dotted (J85).
      Text("Line")
      HStack(spacing: 8) {
        ForEach(["solid", "dashed", "dotted"], id: \.self) { style in
          let on = (line.line ?? "solid") == style
          Button { change("set_relationship_line", ["relationship_id": line.id, "line": style]) } label: {
            LineSample(style: style)
              .stroke(Color.primary, style: StrokeStyle(lineWidth: 2, dash: style == "dashed" ? [6, 4] : style == "dotted" ? [2, 3] : []))
              .frame(width: 36, height: 4)
              .frame(minWidth: 56, minHeight: 44)
              .background(on ? Color.accentColor.opacity(0.18) : .clear, in: RoundedRectangle(cornerRadius: 8))
              .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(on ? Color.accentColor : .clear, lineWidth: 2))
              .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
          .accessibilityLabel(style.prefix(1).uppercased() + style.dropFirst())
          .accessibilityAddTraits(on ? .isSelected : [])
        }
      }
    }
    Section {
      Text("From \(names[line.from] ?? line.from) to \(names[line.to] ?? line.to)")
    } header: {
      Text("Direction")
    }
  }

  /// The line colours, in the web's order (`LINE_COLOURS`).
  static let colours = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"]

  @Environment(\.colorScheme) private var scheme

  private func swatch(_ colour: String?) -> some View {
    let on = line.colour == colour
    // The colour the line gets on the canvas, in the theme the canvas is painted in.
    let theme = Theme.canvas(dark: scheme == .dark)
    // Each part typed by itself: in one expression they took 0.1 s to type-check.
    let painted: CGColor? = colour.flatMap { theme.colour(of: .line($0)) }
    let fill: Color = painted.map { Color(cgColor: $0) } ?? Color(.secondarySystemBackground)
    let ring: Color = on ? Color.accentColor : Color.secondary.opacity(0.4)
    let name: String = colour.map { String($0.prefix(1)).uppercased() + String($0.dropFirst()) } ?? "No colour"
    return Button { change("set_relationship_color", ["relationship_id": line.id, "color": colour ?? NSNull()]) } label: {
      Circle()
        .fill(fill)
        .overlay(Circle().strokeBorder(ring, lineWidth: on ? 3 : 1))
        .overlay { if colour == nil { Image(systemName: "slash.circle").foregroundStyle(.secondary).accessibilityHidden(true) } }
        .frame(width: 32, height: 32)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(name)
    .accessibilityAddTraits(on ? .isSelected : [])
  }
}

/// A line across, for the styles of a line.
struct LineSample: Shape {
  let style: String
  func path(in rect: CGRect) -> Path {
    var path = Path()
    path.move(to: CGPoint(x: rect.minX, y: rect.midY))
    path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
    return path
  }
}

/// "Add existing object" (J48, the web's ExistingObjectPicker): the boxes of the model the view
/// can take, under where each stands, found by a part of the name.
struct ExistingPicker: View {
  let offers: [Session.Offer]
  let pick: (String) -> Void
  @State private var find = ""
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      List {
        if found.isEmpty { Text("No object found.").foregroundStyle(.secondary) }
        ForEach(places, id: \.self) { place in
          Section(place) {
            ForEach(found.filter { $0.where == place }) { offer in
              Button { pick(offer.id) } label: {
                HStack {
                  Text(offer.name)
                  Spacer()
                  Text(Kinds.label(of: offer.kind)).font(.footnote).foregroundStyle(.secondary)
                }
              }
              .accessibilityIdentifier("existing: \(offer.name)")
            }
          }
        }
      }
      .searchable(text: $find, placement: .navigationBarDrawer(displayMode: .always), prompt: "Find an object")
      .navigationTitle("Add existing object")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
    }
  }

  private var found: [Session.Offer] {
    let words = find.trimmingCharacters(in: .whitespaces)
    return words.isEmpty ? offers : offers.filter { $0.name.localizedCaseInsensitiveContains(words) }
  }

  /// The places in the order they first come in.
  private var places: [String] {
    var seen: [String] = []
    for offer in found where !seen.contains(offer.where) { seen.append(offer.where) }
    return seen
  }
}

/// A text of what is selected: sent when it is left or Return is pressed and differs from what
/// the workspace says; after every answer it says the workspace again, unless it is being typed in.
struct Field: View {
  let title: String
  let value: String
  let answers: Int
  var lines = false
  /// Read only: what it says comes from elsewhere.
  var fixed = false
  /// Takes the keys with its words selected, to type over them; then says it has.
  var focus: (() -> Void)? = nil
  let send: (String) -> Void
  @State private var text = ""
  @State private var selection: TextSelection?
  @State private var selectAll = false
  @State private var sent: String?
  @Environment(\.fieldEdit) private var fieldEdit
  @FocusState private var focusedLine: Bool
  /// A field of lines has the keys: its text view says so (#122).
  @State private var focusedLines = false
  private var focused: Bool { lines ? focusedLines : focusedLine }

  var body: some View {
    Group {
      if lines {
        // Lines of their own take the row's width under their title.
        VStack(alignment: .leading, spacing: 4) {
          Text(title).font(.footnote).foregroundStyle(.secondary).accessibilityHidden(true)
          field
        }
      } else {
        LabeledContent(title) { field }
      }
    }
    .onAppear { text = value; report("made") }
    .onDisappear { report("gone") }
    .onChange(of: text) { _, now in report("text '\(now)'") }
    .onChange(of: value) {
      report("value '\(value)' at answer \(answers), focused \(focused)")
      if !focused { text = value; report("text set from answer \(answers)") }
    }
    .onChange(of: answers) {
      report("answer \(answers), focused \(focused)")
      sent = nil
      if !focused { text = value; report("text set from answer \(answers)") }
    }
    .onChange(of: focused) { _, now in
      report(now ? "has the keys" : "let the keys go")
      if !now { commit() }
      // Its words selected once it has the keys: set before, the field dropped the selection.
      else if selectAll, !lines {
        selectAll = false
        selection = TextSelection(range: text.startIndex..<text.endIndex)
      }
    }
    .task(id: focus == nil) {
      guard let focus else { return }
      text = value
      report("text set to take the keys, answer \(answers)")
      selectAll = true
      if lines { focusedLines = true } else { focusedLine = true }
      focus()
    }
  }

  @ViewBuilder private var field: some View {
    if lines {
      // Markdown, written with its pad (#122): the bar over the keyboard ends the typing.
      MarkdownField(title: title, text: typed, focused: $focusedLines, selectAll: $selectAll, fixed: fixed)
    } else {
      line
    }
  }

  private var line: some View {
    TextField(title, text: typed, selection: $selection, prompt: Text("None"))
      .lineLimit(1...1)
      .multilineTextAlignment(.leading)
      .focused($focusedLine)
      .submitLabel(.done)
      .onSubmit(commit)
      .disabled(fixed)
      .accessibilityIdentifier(title)
  }

  /// For one question, and to go once it is answered: on GitHub's iPadOS 26.5 "Billing" typed into
  /// a box's new name stops at "Bil" every time. Is the field made, set or focused anew between the
  /// keys (the app), or not (the test tool)? The Name field's life, in the touches report beside the
  /// keyboard's own events (`TouchWatch`), which a failed journey attaches.
  private func report(_ what: String) {
    #if DEBUG
    guard title == "Name", TouchesReport.asked else { return }
    TouchWatch.note("  name field: \(what)")
    #endif
  }

  /// The text as typed: held by the app where it is written (`FieldEdit`), none once it is what
  /// the workspace says again, so that a Return in the same turn finds it.
  private var typed: Binding<String> {
    Binding(get: { text }, set: { now in
      // UIKit writes the same text again as a field lets go of the keys: that is no typing, and it
      // must neither hold again what was dropped nor let go of another field's.
      guard now != text else { return }
      text = now
      guard let fieldEdit else { return }
      if now != value, now != sent {
        let send = self.send
        fieldEdit.hold { send(now) }
      } else {
        fieldEdit.hold(nil)
      }
    })
  }

  private func commit() {
    // Sent already by the app (`FieldEdit.flush`), dropped with its card or an undo: not again,
    // and it says the workspace again.
    guard text != value, text != sent, fieldEdit?.holds ?? true else {
      if text != value, text != sent { text = value }
      return
    }
    fieldEdit?.hold(nil)
    sent = text
    send(text)
  }
}

/// What the import form reads: the text in its field, SysML v2 files picked together (J150), or a
/// text too long to show named in place of the field (J197): a file by its name, or a paste.
enum ImportInput {
  case text(String)
  case files([ImportFiles.Picked])
  case named(Named)

  /// A text named in place of the field, read whole; `file` whether it is a file's.
  struct Named {
    let shown: ImportRule.Named
    let text: String
    let file: Bool
  }
}

/// What an import brought and left out, said after it (J182): "Imported from draw.io".
struct ImportReport: Identifiable {
  let from: String
  let text: String
  var id: String { from + text }
}

/// The web's import of a format (ImportMenu.vue, J162): the diagram typed or pasted, or a file
/// opened into the field; "Import diagram" reads it, and spins meanwhile. What is no such diagram
/// is said at the field in the core's words, and the form stays.
/// SysML v2 (J150) picks files together or a folder: one picked alone goes into the field, the rest
/// are listed as the core reads them (which, and in what order) and read as one model. The journeys
/// give the file by its path (`DRILLGRAM_IMPORT_FILE`), SysML v2's files by theirs, one a line
/// (`DRILLGRAM_IMPORT_FILES`), and a folder by its path (`DRILLGRAM_IMPORT_FOLDER`), as the picker would.
/// A text too long to show (J197), a file's or one pasted over the whole field, is named in place of
/// the field with its size, as the core says, and read whole; "Paste text instead" brings back what
/// was typed before.
struct ImportForm: View {
  let format: ImportRule.Format
  @Binding var problem: String?
  let working: Bool
  let run: (ImportInput) -> Void
  @State private var text = ""
  @State private var files: [ImportFiles.Picked]?
  @State private var named: ImportInput.Named?
  /// The most the field takes, the core's; a paste over its whole text past it is named.
  @State private var fieldAtMost = Int.max
  @State private var picking = false
  /// What the picker is asked for: a folder (SysML v2, J150), several files, or one.
  @State private var pickingFolder = false
  /// The file or files being read: their button spins meanwhile, and a second press starts nothing.
  /// The form closed, what comes late is dropped.
  @State private var reading: Task<Void, Never>?
  @Environment(\.dismiss) private var dismiss

  private var sysml: Bool { format.id == "sysml" }

  /// Files picked or a folder (J150, J182), read off the main thread (`ImportFiles`): one into the
  /// field, as the core reads its bytes for draw.io (a `.drawio.png`'s diagram); SysML v2's several,
  /// or a folder's, listed as the core reads them, which says which and in what order.
  private func open(_ urls: [URL], folder: Bool = false) {
    guard reading == nil, let first = urls.first else { return }
    problem = nil
    let sysml = sysml, drawio = format.id == "drawio"
    reading = Task {
      defer { reading = nil }
      do {
        if sysml {
          let picked = try await ImportFiles.sysml(urls, folder: folder)
          guard !Task.isCancelled else { return }
          switch picked {
          case .field(let read): opened(read)
          case .files(let read): files = read; named = nil
          case .refused(let words): problem = words
          }
        } else {
          let read = try await ImportFiles.text(of: first, drawio: drawio)
          if !Task.isCancelled { opened(read) }
        }
      } catch CoreError.refused(let words) {
        if !Task.isCancelled { problem = words }
      } catch {
        if !Task.isCancelled {
          problem = sysml && (folder || urls.count > 1) ? "Drillgram could not read the files: \(error.localizedDescription)" : "The file did not open: \(error.localizedDescription)"
        }
      }
    }
  }

  /// A file for the field: into it, or named in its place (J197).
  private func opened(_ read: ImportFiles.Opened) {
    files = nil
    switch read.shown {
    case .field: named = nil; text = read.text
    case .named(let shown): named = ImportInput.Named(shown: shown, text: read.text, file: true)
    }
  }

  /// A paste over the whole field past what it takes (J197): named as the core says, off the main thread.
  private func pasted(_ pasted: String) {
    problem = nil
    Task {
      let shown = await Task.detached { try? ImportRule.shown(pasted, file: nil) }.value
      switch shown {
      case .named(let shown): files = nil; named = ImportInput.Named(shown: shown, text: pasted, file: false)
      case .field, nil: text = pasted
      }
    }
  }

  private func pick(folder: Bool = false) {
    guard reading == nil else { return }
    let given = ProcessInfo.processInfo.environment
    if folder, let path = given["DRILLGRAM_IMPORT_FOLDER"] {
      open([URL(fileURLWithPath: path)], folder: true)
    } else if !folder, sysml, let paths = given["DRILLGRAM_IMPORT_FILES"] {
      open(paths.split(separator: "\n").map { URL(fileURLWithPath: String($0)) })
    } else if !folder, !sysml, let path = given["DRILLGRAM_IMPORT_FILE"] {
      open([URL(fileURLWithPath: path)])
    } else {
      pickingFolder = folder
      picking = true
    }
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          if let files {
            Text("These \(files.count) files are read as one model, in this order:").foregroundStyle(.secondary)
            ForEach(files) { file in
              Text(file.name).font(.system(.footnote, design: .monospaced))
            }
            Button("Paste text instead") { self.files = nil; problem = nil }
          } else if let named {
            Text(named.shown.says).foregroundStyle(.secondary)
            HStack {
              Text(named.shown.name).font(.system(.footnote, design: .monospaced))
              Spacer()
              Text(named.shown.size).foregroundStyle(.secondary)
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(named.shown.list)
            Button("Paste text instead") { self.named = nil; problem = nil }
          } else {
            ImportField(text: $text, name: format.name, prompt: format.example, atMost: fieldAtMost) { pasted($0) }
              .onChange(of: text) { problem = nil }
          }
          if reading != nil {
            ProgressView().accessibilityLabel("Opening the file")
          } else {
            Button(sysml ? "Open files" : "Open a file", systemImage: "doc") { pick() }
              .disabled(working)
            if sysml {
              Button("Open a folder", systemImage: "folder") { pick(folder: true) }
                .disabled(working)
            }
          }
        } footer: {
          if let problem { Text(problem).foregroundStyle(.red).accessibilityIdentifier("import problem") }
        }
      }
      .navigationTitle(format.name)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          if working {
            ProgressView().accessibilityLabel("Importing")
          } else {
            Button(sysml ? "Import model" : "Import diagram") { run(files.map { .files($0) } ?? named.map { .named($0) } ?? .text(text)) }
              .disabled(reading != nil || files == nil && named == nil && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
          }
        }
      }
      .fileImporter(isPresented: $picking, allowedContentTypes: pickingFolder ? [.folder] : [.item], allowsMultipleSelection: sysml && !pickingFolder) { picked in
        switch picked {
        case .success(let urls): open(urls, folder: pickingFolder)
        case .failure(let error): problem = "The file did not open: \(error.localizedDescription)"
        }
      }
    }
    .onDisappear { reading?.cancel() }
    .task { fieldAtMost = await Task.detached { (try? ImportRule.fieldAtMost()) ?? Int.max }.value }
    .presentationDetents([.large])
  }
}

/// The import's field: a text view whose paste over its whole text, or into it empty, past `atMost`
/// UTF-16 units is handed to `tooLong` before it is laid out (J197), as laying out a longer one held
/// the screen still for seconds. Monospaced, 8 to 16 lines high, then it scrolls.
struct ImportField: UIViewRepresentable {
  @Binding var text: String
  let name: String
  let prompt: String
  let atMost: Int
  let tooLong: (String) -> Void

  func makeUIView(context: Context) -> UITextView {
    let view = UITextView()
    view.font = UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .monospacedSystemFont(ofSize: 13, weight: .regular))
    view.adjustsFontForContentSizeCategory = true
    view.autocorrectionType = .no
    view.autocapitalizationType = .none
    view.smartQuotesType = .no
    view.smartDashesType = .no
    view.spellCheckingType = .no
    view.backgroundColor = .clear
    view.textContainerInset = .zero
    view.textContainer.lineFragmentPadding = 0
    view.accessibilityIdentifier = "Diagram to import"
    view.accessibilityLabel = name
    view.delegate = context.coordinator
    view.text = text
    return view
  }

  func updateUIView(_ view: UITextView, context: Context) {
    context.coordinator.field = self
    if view.text != text { view.text = text }
    context.coordinator.placeholder(in: view)
  }

  func sizeThatFits(_ proposal: ProposedViewSize, uiView view: UITextView, context: Context) -> CGSize? {
    let width = proposal.width ?? 320
    let line = view.font?.lineHeight ?? 16
    let fits = view.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
    return CGSize(width: width, height: min(max(fits, line * 8), line * 16))
  }

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  final class Coordinator: NSObject, UITextViewDelegate {
    var field: ImportField
    private let shown = UILabel()

    init(_ field: ImportField) { self.field = field }

    func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText words: String) -> Bool {
      let whole = range.location == 0 && range.length == (view.text as NSString).length
      guard whole, words.utf16.count > field.atMost else { return true }
      field.tooLong(words)
      return false
    }

    func textViewDidChange(_ view: UITextView) {
      field.text = view.text
      placeholder(in: view)
    }

    /// The format's example in the empty field, as a prompt.
    func placeholder(in view: UITextView) {
      if shown.superview == nil {
        shown.numberOfLines = 0
        shown.textColor = .placeholderText
        shown.isAccessibilityElement = false
        shown.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(shown)
        NSLayoutConstraint.activate([
          shown.topAnchor.constraint(equalTo: view.topAnchor),
          shown.leadingAnchor.constraint(equalTo: view.frameLayoutGuide.leadingAnchor),
          shown.trailingAnchor.constraint(equalTo: view.frameLayoutGuide.trailingAnchor),
        ])
      }
      shown.font = view.font
      shown.text = field.prompt
      shown.isHidden = !view.text.isEmpty
    }
  }
}

/// What a `Kept` that failed told, brought to the main thread for the screen (`onChange(of: count)`).
@MainActor @Observable final class KeptFailures {
  private(set) var count = 0
  /// Those not yet said, the first first.
  private var waiting: [KeptFailure] = []
  nonisolated var told: Kept.Failed { { [weak self] kept, error in await self?.add(KeptFailure(kept: kept, error: error)) } }
  private func add(_ failure: KeptFailure) {
    waiting.append(failure)
    count += 1
  }
  func next() -> KeptFailure? { waiting.isEmpty ? nil : waiting.removeFirst() }
}

/// A session's workspace and what writes it, with what the bar says of it.
struct Keeping {
  let kept: Kept
  var inApp = false
  var inFolder = false
  var inFile = false
  var unsaved = false
}

/// The keepings of the sessions still about: the open one, and the one it took the place of.
@MainActor final class Keepings {
  private var bySession: [ObjectIdentifier: Keeping] = [:]
  subscript(session: Session) -> Keeping? {
    get { bySession[ObjectIdentifier(session)] }
    set { bySession[ObjectIdentifier(session)] = newValue }
  }
  func keep(only sessions: [Session?]) {
    let kept = Set(sessions.compactMap { $0.map(ObjectIdentifier.init) })
    bySession = bySession.filter { kept.contains($0.key) }
  }
}

struct KeptFailure: @unchecked Sendable {
  let kept: Kept
  let error: Error
}

/// Home (J132, as far as the iPad has it): the workspaces of the app's folder under "Recent", the one
/// opened last first and when each was opened, both the core's (`home_ask`); read off the main
/// thread, and said meanwhile in the web's words.
struct HomeSheet: View {
  /// What was chosen on Home: a row of Recent, "Blank workspace" with the name it gets, an example.
  enum Chosen {
    case row(Row)
    case blank(String)
    case example(Examples.Example)
  }
  let notes: HomeNotes
  let open: (Chosen) -> Void
  /// The row being copied: one at a time, and it says so.
  @State private var copying: String?
  @State private var favourites: [Row] = []
  @State private var favouritesNone = ""
  @State private var deleting: Row?
  /// A row of Recent: a workspace of the app's folder, or a file by its bookmark (`file`, where it
  /// is found and opens); one that does not open says why (`unable`) and offers to go off Recent.
  struct Row: Sendable {
    let id: String
    let name: String
    let said: String
    var file: URL? = nil
    var unable: String? = nil
    var fileId: String? = nil
    var starred = false
    var words: HomeLists.RowWords? = nil
  }
  @State private var rows: [Row]?
  @State private var unread: String?
  @State private var removeLabel = "Remove from Recent"
  @State private var filesUnread: String?
  /// "Start something new", the core's, and the catalogue's examples by their ids (kept by the app).
  @State private var start: Examples.Start?
  @State private var startUnread: String?
  /// "All examples" pressed: all of them for this visit.
  @State private var unfolded = false
  @State private var catalogue: [String: Examples.Example] = [:]
  @State private var untitled = "Untitled"
  @State private var listed: [FolderServer.Listed] = []
  @Environment(\.dismiss) private var dismiss
  /// The size of a picture on a row: no larger is drawn.
  nonisolated static let picture = CGSize(width: 96, height: 48)

  var body: some View {
    NavigationStack {
      List {
        ForEach(start?.order ?? ["start", "recent"], id: \.self) { part in
          if part == "start" { startSection } else { favouritesSection; recentSection }
        }
      }
      // The list's own: on the notes over it, it would cover their buttons' identifiers.
      .accessibilityIdentifier("Recent")
      .overlay(alignment: .bottom) { HomeNotesView(notes: notes).padding() }
      .overlay(alignment: .topTrailing) { HomeFailuresView(notes: notes) }
      .alert(deleting?.words?.ask.title ?? "", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { row in
        Button(row.words?.ask.confirm ?? "", role: .destructive) { delete(row) }
        Button(row.words?.ask.cancel ?? "", role: .cancel) {}
      } message: { row in
        Text(row.words?.ask.says ?? "")
      }
      .navigationTitle("Home")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
      .task { await read() }
    }
  }

  @ViewBuilder private var startSection: some View {
    if let start {
      Section {
        tile(start.blank.label, start.blank.hint) { open(.blank(untitled)) }
        ForEach(start.examples, id: \.id) { shown in
          if let example = catalogue[shown.id] {
            HStack {
              ExamplePicture(example: example)
              tile(example.name, "\(example.brief) · \(shown.tag)") { open(.example(example)) }
            }
          }
        }
        if let more = start.more {
          tile(more.label, more.hint) { unfold() }
        }
        if let startUnread { Text(startUnread).foregroundStyle(.red) }
      } header: { header(start.title) }
    } else if let startUnread {
      Section { Text(startUnread).foregroundStyle(.red) }
    }
  }

  /// A second line on Home, dark enough to read in light and in dark (4.5 : 1 and more on its pixels).
  static let second = Color.primary.opacity(0.68)

  /// A section's title on Home, in the second lines' colour: the list's own grey reads 3.3 : 1.
  private func header(_ title: String) -> some View { Text(title).foregroundStyle(Self.second) }

  private func tile(_ label: String, _ hint: String, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      VStack(alignment: .leading, spacing: 2) {
        Text(label).foregroundStyle(.primary)
        Text(hint).font(.footnote).foregroundStyle(Self.second)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .contentShape(Rectangle())
    }
    // Plain: the tint would colour its words too light to read.
    .buttonStyle(.plain)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label)
    .accessibilityValue(hint)
    .accessibilityAddTraits(.isButton)
  }

  /// "All examples": every one, for this visit; what is shown stays where that fails, and it is said.
  private func unfold() {
    let listed = listed
    Task {
      do {
        start = try await Task.detached { try Examples.start(workspaces: listed, unfolded: true) }.value
        unfolded = true
        startUnread = nil
      } catch {
        startUnread = "All the examples could not be shown: \(Self.said(error))"
      }
    }
  }

  @ViewBuilder private var favouritesSection: some View {
    if rows != nil {
      Section {
        if favourites.isEmpty { Text(favouritesNone).foregroundStyle(Self.second) }
        ForEach(favourites.filter { !notes.hidden.contains($0.id) }, id: \.id) { row in rowView(row) }
      } header: { header("Favourites") }
    }
  }

  @ViewBuilder private var recentSection: some View {
    Section {
      if let rows {
        ForEach(rows.filter { !notes.hidden.contains($0.id) }, id: \.id) { row in
          if let unable = row.unable, let fileId = row.fileId {
            VStack(alignment: .leading, spacing: 4) {
              Text(row.name)
              Text(unable).font(.footnote).foregroundStyle(Self.second)
              Button(removeLabel) { remove(fileId) }.font(.footnote)
            }
          } else {
            rowView(row)
          }
        }
      } else if let unread {
        Text(unread).foregroundStyle(.red)
      } else {
        ProgressView("Loading your workspaces")
      }
      if let filesUnread { Text(filesUnread).foregroundStyle(.red) }
    } header: { header("Recent") }
  }

  /// A row that opens: its picture, its name and when it was opened; its star (a workspace of the
  /// folder) and "More for …" with Duplicate and Delete (not for the one open; a file of Files is
  /// only taken off Recent there), in the core's words.
  private func rowView(_ row: Row) -> some View {
    HStack {
      RowPicture(id: row.id, name: row.name, url: row.file ?? FolderServer.inThisApp.file(of: row.id))
      Button { open(.row(row)) } label: {
        VStack(alignment: .leading, spacing: 2) {
          Text(row.name).foregroundStyle(.primary)
          Text(row.said).font(.footnote).foregroundStyle(Self.second)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(row.name)
      .accessibilityValue(row.said)
      .accessibilityAddTraits(.isButton)
      Spacer(minLength: 0)
      if let words = row.words {
        if row.file == nil {
          Button(words.star, systemImage: row.starred ? "star.fill" : "star") { star(row) }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderless)
            .accessibilityValue(row.starred ? "1" : "0")
        }
        if copying == row.id { ProgressView().accessibilityLabel(words.duplicate) }
        Menu(words.more, systemImage: "ellipsis.circle") {
          Button(words.duplicate) { duplicate(row) }.disabled(copying != nil)
          if let fileId = row.fileId ?? (row.file != nil ? row.id : nil), row.file != nil {
            Button(removeLabel) { remove(String(fileId.dropFirst("file:".count))) }
          } else if !OpenWorkspaces.shared.isOpen(row.id) {
            Button(words.delete, role: .destructive) { deleting = row }
          }
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.borderless)
      }
    }
  }

  private func star(_ row: Row) {
    Task {
      do {
        try await FolderServer.inThisApp.star(row.id, !row.starred)
        await read()
      } catch {
        notes.fail(Self.said(error))
      }
    }
  }

  /// A copy beside it in the app's folder, said with "Open" (J165): one at a time, of what it holds
  /// with its last changes (its writing waited for first).
  private func duplicate(_ row: Row) {
    guard copying == nil else { return }
    copying = row.id
    let url = row.file ?? FolderServer.inThisApp.file(of: row.id), inFolder = row.file == nil, id = row.id
    Task {
      defer { copying = nil }
      do {
        if inFolder { await FolderServer.inThisApp.settled(for: id) } else { await Kept.settled(at: url) }
        let made = try await Task.detached { () -> FolderServer.Listed in
          let scoped = url.startAccessingSecurityScopedResource()
          defer { if scoped { url.stopAccessingSecurityScopedResource() } }
          return try await FolderServer.inThisApp.duplicate(of: Data(contentsOf: url))
        }.value
        await read()
        let words = try HomeLists.rowWords(made.name)
        let copy = Row(id: made.id, name: made.name, said: "")
        notes.say(words.copied.says, action: words.copied.open) { open(.row(copy)) }
      } catch {
        notes.fail("\(row.words?.copyFailed ?? row.name) \(Self.said(error))")
      }
    }
  }

  /// Gone from Recent at once; deleted for good when its note goes, "Undo" on it bringing it back
  /// meanwhile, also once Home is closed (J165); not where it is open in a window by then.
  private func delete(_ row: Row) {
    guard let words = row.words else { return }
    notes.deleteSoon(row.id, says: words.deleted.says, undo: words.deleted.undo, failed: words.deleteFailed)
  }

  nonisolated static func said(_ error: Error) -> String {
    switch error {
    case let refused as FolderServer.Refused: refused.words
    case CoreError.refused(let words): words
    default: error.localizedDescription
    }
  }

  /// Off the main thread, each part by itself, each failing in its own place: the folder's
  /// workspaces and the files (Recent), then "Start something new" (asked even where the folder does
  /// not read, so "Blank workspace" stays), shown at once; the catalogue's examples after, kept by the
  /// app.
  private func read() async {
    struct Read: Sendable {
      var rows: [Row]?
      var unread: String?
      var filesUnread: String?
      /// The folder's files that are no workspace of the list, in words; none where it did not read.
      var notShown: String?
      var listed: [FolderServer.Listed] = []
      var start: Examples.Start?
      var startUnread: String?
      var untitled = "Untitled"
      var remove = "Remove from Recent"
      var favourites: [Row] = []
      var favouritesNone = ""
    }
    let unfolded = unfolded
    let read = await Task.detached { () -> Read in
      var read = Read()
      let now = Date()
      var listed: [FolderServer.Listed] = []
      var files: [RecentFiles.Entry] = []
      do {
        // The one left a moment ago, its file perhaps still being made, listed too.
        await FolderServer.inThisApp.settled(for: nil)
        listed = try await FolderServer.inThisApp.workspaces()
        read.notShown = FolderServer.unreadSaid(await FolderServer.inThisApp.unread)
        do { files = try await RecentFiles.inThisApp.listed() } catch {
          read.filesUnread = "The files on Recent could not be read: \(error.localizedDescription)"
        }
        let byId = Dictionary(uniqueKeysWithValues: files.map { ("file:\($0.id)", $0) })
        listed += files.map(\.listed)
        func row(_ one: FolderServer.Listed) throws -> Row {
          let said = try HomeLists.openedSaid(one.openedAt, now: now)
          let words = try HomeLists.rowWords(one.name)
          guard let file = byId[one.id] else { return Row(id: one.id, name: one.name, said: said, starred: one.starred, words: words) }
          switch file.state {
          case .here(let url): return Row(id: one.id, name: one.name, said: said, file: url, fileId: one.id, words: words)
          case .gone, .closed: return Row(id: one.id, name: one.name, said: said, unable: try HomeLists.fileSaid(file.state), fileId: file.id)
          }
        }
        read.rows = try HomeLists.recent(listed).map(row)
        read.favourites = try HomeLists.favourites(listed.filter { byId[$0.id] == nil }).map(row)
        read.favouritesNone = try HomeLists.favouritesNone()
        read.remove = try HomeLists.removeFromRecent()
      } catch {
        read.unread = "Your workspaces could not be read: \(HomeSheet.said(error))"
      }
      read.listed = listed
      do {
        read.start = try Examples.start(workspaces: listed, unfolded: unfolded)
        read.untitled = try HomeLists.untitled(taken: listed.map(\.name))
      } catch {
        read.startUnread = "Start something new could not be read: \(HomeSheet.said(error))"
      }
      return read
    }.value
    rows = read.rows
    unread = read.unread
    if let notShown = read.notShown { notes.nameUnread(notShown) }
    filesUnread = read.filesUnread
    listed = read.listed
    start = read.start ?? start
    startUnread = read.startUnread
    untitled = read.untitled
    removeLabel = read.remove
    favourites = read.favourites
    favouritesNone = read.favouritesNone
    // The examples' names and words: the catalogue, built once for as long as the app runs.
    do {
      catalogue = Dictionary(uniqueKeysWithValues: try await Examples.kept().flatMap(\.examples).map { ($0.id, $0) })
    } catch {
      startUnread = "The examples could not be read: \(Self.said(error))"
    }
  }

  /// Off Recent: its bookmark goes, the file stays.
  private func remove(_ id: String) {
    Task {
      do {
        try await RecentFiles.inThisApp.remove(id)
        rows?.removeAll { $0.fileId == id }
      } catch {
        unread = "It could not be taken off Recent: \(error.localizedDescription)"
      }
    }
  }
}

/// Home's notes, one above the other, each with its action; each announced for VoiceOver.
struct HomeNotesView: View {
  let notes: HomeNotes
  var body: some View {
    VStack(spacing: 8) {
      ForEach(notes.shown) { note in
        HStack(spacing: 12) {
          Text(note.says).font(.callout)
          Button(note.action) { notes.act(note.id) }.accessibilityIdentifier("note action")
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .background(.regularMaterial, in: Capsule())
      }
    }
    .onChange(of: notes.shown.count) { old, now in
      if now > old, let said = notes.shown.last?.says { AccessibilityNotification.Announcement(said).post() }
    }
  }
}

/// What went wrong on Home, a card each, top right (design.md), each announced for VoiceOver.
struct HomeFailuresView: View {
  let notes: HomeNotes
  var body: some View {
    VStack(alignment: .trailing, spacing: 0) {
      ForEach(notes.failures) { failure in
        ErrorCard(text: failure.words) { notes.close(failure.id) }
      }
    }
    .onChange(of: notes.failures.count) { old, now in
      if now > old, let said = notes.failures.last?.words { AccessibilityNotification.Announcement(said).post() }
    }
  }
}

/// The picture of a row of Recent (J160): asked for when the row appears, by its id and the colour
/// scheme, shown as it is drawn, gone with the row (its task cancelled: nothing more read or drawn).
/// A file not on the device gets none, and nothing is fetched for it; one that cannot be drawn
/// leaves the row without one. The store (`Pictures.home`) keeps them, with its limit.
struct RowPicture: View {
  let id: String
  let name: String
  let url: URL
  @State private var drawn: Pictures.Drawn?
  @Environment(\.displayScale) private var scale
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    // Always there, the picture's size: its task starts, and the name beside it does not move.
    // A faint frame where there is no picture (yet, or an empty Overview): the name does not look
    // indented for nothing.
    RoundedRectangle(cornerRadius: 6).strokeBorder(.quaternary)
      .frame(width: HomeSheet.picture.width, height: HomeSheet.picture.height)
      .overlay { if let drawn { Image(drawn.image, scale: scale, label: Text(drawn.says)) } }
      .task(id: "\(id)|\(name)|\(scheme)") {
      drawn = await Self.picture(id: id, name: name, url: url, scale: scale, theme: Theme.canvas(dark: scheme == .dark))
    }
  }

  /// Off the main thread: access to the file started (one of Files), its stamp the key, so that a
  /// changed one is drawn anew.
  nonisolated static func picture(id: String, name: String, url: URL, scale: CGFloat, theme: Theme) async -> Pictures.Drawn? {
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    guard !Task.isCancelled, Pictures.onDevice(url) else { return nil }
    let stamp = (try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate?.timeIntervalSince1970) ?? 0
    return await Pictures.home.picture(key: "\(id)@\(stamp)", named: name, size: HomeSheet.picture, scale: scale, theme: theme) {
      try Data(contentsOf: url)
    }
  }
}

/// The picture of an example's tile, from the catalogue's, drawn when the tile appears.
struct ExamplePicture: View {
  let example: Examples.Example
  @State private var drawn: Pictures.Drawn?
  @Environment(\.displayScale) private var scale
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    // A faint frame where there is no picture (yet, or an empty Overview): the name does not look
    // indented for nothing.
    RoundedRectangle(cornerRadius: 6).strokeBorder(.quaternary)
      .frame(width: HomeSheet.picture.width, height: HomeSheet.picture.height)
      .overlay { if let drawn { Image(drawn.image, scale: scale, label: Text(drawn.says)) } }
      .task(id: "\(example.id)|\(example.name)|\(scheme)") {
      drawn = await Self.picture(example, scale: scale, theme: Theme.canvas(dark: scheme == .dark))
    }
  }

  nonisolated static func picture(_ example: Examples.Example, scale: CGFloat, theme: Theme) async -> Pictures.Drawn? {
    guard !Task.isCancelled, let image = Examples.picture(of: example, size: HomeSheet.picture, scale: scale, theme: theme) else { return nil }
    return Pictures.Drawn(image: image, says: example.says.preview)
  }
}

/// A card's icons (J36, J76), as the web's picker: the core's tabs, what the text finds in its order
/// and words, each icon drawn as the card draws it, unchanged (docs/icon-licences.md), off the main
/// thread; a press sets what the core says it sets: the icon in the place of the one there, or none
/// where it was there. Asked again at every key and after every answer.
struct IconSheet: View {
  typealias ImportAsk = (_ files: [(name: String, text: String)], _ form: Session.IconImport.Form?, _ chosen: Bool) async throws -> Session.IconImport
  let box: String
  let workspace: Workspace?
  let answers: Int
  let ask: (_ box: String, _ text: String, _ set: String?) async -> Session.IconMenu?
  let importAsk: ImportAsk
  let bring: (RawObject) -> Void
  let remove: (String) -> Void
  /// What went wrong, said on a card (design.md).
  let fail: (String) -> Void
  let set: ([String]) -> Void
  /// "Import icons…" (J183): the files chosen, read, for its form; Files' picker.
  @State private var importing: ImportFiles?
  @State private var picking = false
  struct ImportFiles: Identifiable { let id = UUID(); let files: [(name: String, text: String)] }
  @State private var text = ""
  @State private var tab: String?
  /// The tab of a set being imported, shown once the change is answered (`answers` moves on, the
  /// import done or refused): asked before, the core knows no such set yet and says "All".
  @State private var wanted: (tab: String?, at: Int)?
  @State private var menu: Session.IconMenu?
  @State private var pictures: [String: CGImage] = [:]
  @Environment(\.dismiss) private var dismiss
  @Environment(\.displayScale) private var scale

  static let side: CGFloat = 36

  /// The pictures drawn, handed back from where they were drawn.
  struct Drawn: @unchecked Sendable { let images: [String: CGImage] }

  var body: some View {
    NavigationStack {
      ScrollView {
        if let menu {
          VStack(alignment: .leading, spacing: 12) {
            ScrollView(.horizontal, showsIndicators: false) {
              HStack {
                ForEach(menu.tabs, id: \.name) { one in
                  Button(one.name) { tab = one.set }
                    .buttonStyle(.bordered)
                    .tint(menu.set == one.set ? .accentColor : .secondary)
                    .accessibilityAddTraits(menu.set == one.set ? .isSelected : [])
                }
              }
            }
            .accessibilityLabel(menu.words.sets)
            HStack {
              Button(menu.words.import, systemImage: "square.and.arrow.down") { pick() }
              // A set of the workspace's own, chosen: it can be taken out again. A browser's or a
              // space's library is none of the device's.
              if let chosen = menu.chosen, chosen.places.contains("workspace") {
                Spacer()
                Button(menu.words.remove.workspace, role: .destructive) { remove(chosen.prefix) }
              }
            }
            if let chosen = menu.chosen { Text(chosen.says).font(.footnote).foregroundStyle(.secondary) }
            if menu.icons.isEmpty { Text(menu.words.none).foregroundStyle(.secondary) }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 88), spacing: 8)], spacing: 8) {
              ForEach(menu.icons) { icon in
                Button { set(icon.to) } label: {
                  VStack(spacing: 4) {
                    Group {
                      if let image = pictures[icon.name] { Image(image, scale: scale, label: Text(icon.title)) } else { Color.clear }
                    }
                    .frame(width: Self.side, height: Self.side)
                    Text(icon.short).font(.caption).lineLimit(2).multilineTextAlignment(.center)
                  }
                  .frame(maxWidth: .infinity, minHeight: 72)
                  .padding(4)
                  .background(icon.attached ? Color.accentColor.opacity(0.18) : .clear, in: RoundedRectangle(cornerRadius: 8))
                  .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(icon.title)
                .accessibilityValue(icon.said)
                .accessibilityAddTraits(icon.attached ? .isSelected : [])
              }
            }
            if let more = menu.more { Text(more).font(.footnote).foregroundStyle(.secondary) }
            Text(menu.words.licences).font(.footnote).foregroundStyle(.secondary)
          }
          .padding()
        } else {
          ProgressView().accessibilityLabel("Reading the icons").padding()
        }
      }
      .searchable(text: $text, placement: .navigationBarDrawer(displayMode: .always), prompt: menu?.words.hint ?? "")
      .navigationTitle(menu?.words.title ?? "")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
      .task(id: "\(text)\u{0}\(tab ?? "")\u{0}\(answers)") { await read() }
      .onChange(of: answers) { _, now in
        if let wanted, now != wanted.at { tab = wanted.tab; self.wanted = nil }
      }
      .fileImporter(isPresented: $picking, allowedContentTypes: [.svg, .json], allowsMultipleSelection: true) { result in
        switch result {
        case .success(let urls): open(urls)
        case .failure(let error): fail("The files could not be chosen: \(error.localizedDescription)")
        }
      }
      .sheet(item: $importing) { chosen in
        ImportIconsSheet(files: chosen.files, ask: importAsk, fail: fail) { take, tab in
          importing = nil
          wanted = (tab, answers)
          bring(take)
        }
      }
    }
  }

  /// The files to import: Files' picker, or for the journeys their paths (`DRILLGRAM_ICON_FILES`).
  private func pick() {
    #if DEBUG
    if let paths = ProcessInfo.processInfo.environment["DRILLGRAM_ICON_FILES"] {
      return open(paths.split(separator: "\n").map { URL(fileURLWithPath: String($0)) })
    }
    #endif
    picking = true
  }

  /// The files read off the main thread, each by its own name, their access held while they are read;
  /// one that does not read as text is named on a card, and the others go on.
  private func open(_ urls: [URL]) {
    Task {
      struct Read: Sendable { var files: [(name: String, text: String)] = []; var unread: [String] = [] }
      let read = await Task.detached { () -> Read in
        var read = Read()
        for url in urls {
          let scoped = url.startAccessingSecurityScopedResource()
          defer { if scoped { url.stopAccessingSecurityScopedResource() } }
          do { read.files.append((url.lastPathComponent, try String(contentsOf: url, encoding: .utf8))) } catch {
            read.unread.append("\"\(url.lastPathComponent)\": \(error.localizedDescription)")
          }
        }
        return read
      }.value
      if !read.unread.isEmpty { fail("Drillgram could not read \(read.unread.joined(separator: "; "))") }
      if !read.files.isEmpty { importing = ImportFiles(files: read.files) }
    }
  }

  /// The menu for what is typed and the tab, then the pictures it lacks, drawn off the main thread.
  /// An answer that comes after its question was replaced (another key, tab or answer) is dropped.
  private func read() async {
    guard let read = await ask(box, text, tab) else { if !Task.isCancelled { dismiss() }; return }
    guard !Task.isCancelled else { return }
    menu = read
    // A set that is there no more (taken out of the workspace while its tab was open) is none: the
    // tab is the one the core shows.
    if tab != read.set { tab = read.set }
    let names = read.icons.map(\.name).filter { pictures[$0] == nil }
    guard !names.isEmpty, let library = Icons.bundled else { return }
    let scale = scale, side = Self.side, workspace = workspace
    let drawn = await Task.detached { () -> Drawn in
      var images: [String: CGImage] = [:]
      let format = UIGraphicsImageRendererFormat()
      format.scale = scale
      for name in names {
        guard !Task.isCancelled, let icon = library.icon(named: name, in: workspace) else { continue }
        let image = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { context in
          icon.draw(in: context.cgContext, rect: CGRect(x: 0, y: 0, width: side, height: side))
        }
        if let cg = image.cgImage { images[name] = cg }
      }
      return Drawn(images: images)
    }.value
    guard !Task.isCancelled else { return }
    pictures.merge(drawn.images) { _, new in new }
  }
}

/// "More libraries" of "+" (J41, J46), as the web's: every library, a press shows its shapes; a text
/// asks the core's search off the main thread. A press on a shape adds it as the core says.
struct ShapesSheet: View {
  let menu: Session.ShapeMenu
  let find: (String) async -> [Session.Shape]
  let pick: (_ shape: Session.Shape, _ library: String) -> Void
  @State private var text = ""
  @State private var found: [Session.Shape] = []
  @Environment(\.dismiss) private var dismiss

  private var words: String { text.trimmingCharacters(in: .whitespaces) }

  var body: some View {
    NavigationStack {
      List {
        if words.isEmpty {
          ForEach(menu.libraries) { library in
            NavigationLink(value: library.name) {
              VStack(alignment: .leading) { Text(library.name); Text(library.about).font(.footnote).foregroundStyle(.secondary) }
            }
            .accessibilityIdentifier("library: \(library.name)")
          }
        } else {
          if found.isEmpty { Text(menu.words.none).foregroundStyle(.secondary) }
          ForEach(found) { shape in row(shape, library: shape.library ?? "") }
        }
      }
      .searchable(text: $text, prompt: menu.words.search)
      .task(id: words) { found = words.isEmpty ? [] : await find(words) }
      .navigationDestination(for: String.self) { name in
        if let library = menu.libraries.first(where: { $0.name == name }) {
          List(library.shapes) { shape in row(shape, library: name) }
            .navigationTitle(name)
        }
      }
      .navigationTitle(menu.words.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
    }
  }

  private func row(_ shape: Session.Shape, library: String) -> some View {
    Button { pick(shape, library) } label: {
      VStack(alignment: .leading) { Text(shape.label); Text(shape.about).font(.footnote).foregroundStyle(.secondary) }
    }
    .accessibilityLabel(shape.says)
  }
}

/// "Change kind…" (J122), as the web's dialog: the core's title and words, its kinds by library, what
/// the box is now marked, one it cannot become with why; found by typing what each says.
struct KindsSheet: View {
  let menu: Session.KindMenu
  let pick: (RawObject) -> Void
  @State private var text = ""
  @Environment(\.dismiss) private var dismiss

  private var words: String { text.trimmingCharacters(in: .whitespaces) }

  var body: some View {
    NavigationStack {
      List {
        Section { Text(menu.says).foregroundStyle(.secondary) }
        let groups = menu.groups.map { group in (group, group.shapes.filter { words.isEmpty || $0.says.localizedCaseInsensitiveContains(words) }) }
        if groups.allSatisfy({ $0.1.isEmpty }) { Text(menu.words.none).foregroundStyle(.secondary) }
        ForEach(groups, id: \.0.name) { group, shapes in
          if !shapes.isEmpty {
            Section(group.name) {
              ForEach(shapes) { shape in
                Button { pick(shape.to) } label: {
                  HStack {
                    VStack(alignment: .leading) {
                      Text(shape.label)
                      Text(shape.about).font(.footnote).foregroundStyle(.secondary)
                      if let problem = shape.problem { Text(problem).font(.footnote).foregroundStyle(.secondary) }
                    }
                    Spacer()
                    if shape.now { Text(menu.words.now).font(.footnote).foregroundStyle(.secondary) }
                  }
                }
                .disabled(shape.now || shape.problem != nil)
                .accessibilityLabel(shape.says)
                .accessibilityAddTraits(shape.now ? .isSelected : [])
              }
            }
          }
        }
      }
      .searchable(text: $text, prompt: menu.words.search)
      .navigationTitle(menu.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
    }
  }
}

/// "Import icons…" (J183), as the web's dialog: the core's words, what came of the files and what was
/// left out with why, the set's fields (its prefix made of its name until it is typed, the core's), its
/// licence from the core's list, what is wrong; "Import" once the core says what the tool takes.
/// Asked off the main thread at every change of a field.
struct ImportIconsSheet: View {
  let files: [(name: String, text: String)]
  let ask: IconSheet.ImportAsk
  let fail: (String) -> Void
  let bring: (_ take: RawObject, _ tab: String) -> Void
  @State private var answer: Session.IconImport?
  @State private var form: Session.IconImport.Form?
  @Environment(\.dismiss) private var dismiss

  private func field(_ key: WritableKeyPath<Session.IconImport.Form, String>, typed: Bool = false) -> Binding<String> {
    Binding(get: { form?[keyPath: key] ?? "" }, set: { value in
      guard var now = form else { return }
      now[keyPath: key] = value
      if typed { now.prefixTyped = true }
      form = now
    })
  }

  var body: some View {
    NavigationStack {
      Form {
        if let answer {
          Section {
            Self.code(answer.words.about).foregroundStyle(.secondary)
            if let ready = answer.ready { Text(ready) }
          }
          if !answer.skipped.isEmpty {
            Section(answer.words.skipped) {
              ForEach(answer.skipped, id: \.name) { one in Text("\(one.name): \(one.reason)") }
            }
          }
          Section {
            TextField(answer.words.name, text: field(\.name))
            TextField(answer.words.prefix, text: field(\.prefix, typed: true))
              .textInputAutocapitalization(.never)
              .autocorrectionDisabled()
            Picker(answer.words.licence, selection: field(\.licence)) {
              Text(answer.words.licences).tag("")
              ForEach(answer.licences, id: \.self) { Text($0).tag($0) }
            }
            .accessibilityIdentifier(answer.words.licence)
            // Its hint stands in the field: its name said for VoiceOver.
            TextField(answer.words.author, text: field(\.author), prompt: Text(answer.words.authorHint))
              .accessibilityLabel(answer.words.author)
          }
          if let problem = answer.problem { Text(problem).foregroundStyle(.red) }
          Section { Self.code(answer.words.cleaned).font(.footnote).foregroundStyle(.secondary) }
        } else {
          // The core's `words.reading`, which comes with its first answer: until then its words here.
          ProgressView().accessibilityLabel("Reading and cleaning…")
        }
      }
      .navigationTitle(answer?.words.title ?? "")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button(answer?.words.cancel ?? "Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          // What the core says it takes is of the fields it was asked with: off until it has
          // answered the form as it stands, the last key's too.
          Button(answer?.words.import ?? "") { if let take = answer?.take, let tab = answer?.tab, answer?.form == form { bring(take, tab) } }
            .disabled(answer?.take == nil || answer?.form != form)
        }
      }
      .task(id: form) { await read() }
    }
  }

  /// The core's words with what stands between backticks drawn as code, every other part.
  static func code(_ words: String) -> Text {
    words.split(separator: "`", omittingEmptySubsequences: false).enumerated().reduce(Text("")) { text, part in
      text + (part.offset % 2 == 1 ? Text(String(part.element)).font(.body.monospaced()) : Text(String(part.element)))
    }
  }

  /// What the core says of the files and the fields as they stand; the first answer fills the fields,
  /// later ones the prefix while it is not typed. No answer: said on a card, and the sheet goes.
  private func read() async {
    let first = form == nil
    let read: Session.IconImport
    do { read = try await ask(files, form, first) } catch {
      guard !Task.isCancelled else { return }
      fail("The icons could not be imported: \(error.localizedDescription)")
      return dismiss()
    }
    guard !Task.isCancelled else { return }
    answer = read
    if first { form = read.form } else if var now = form, !now.prefixTyped, now.prefix != read.form.prefix {
      now.prefix = read.form.prefix
      form = now
    }
  }
}

/// "Move into…" (J121), as the web's dialog: the core's title and words, the top first where the box
/// stands in a box, then every box it may go into with where it stands, found by typing what each says.
struct MoveIntoSheet: View {
  let menu: Session.MoveMenu
  let pick: (String?) -> Void
  @State private var typed = ""
  @Environment(\.dismiss) private var dismiss

  /// What is typed, without spaces round it: a space alone hides nothing.
  private var words: String { typed.trimmingCharacters(in: .whitespaces) }

  private var found: [Session.MoveMenu.Place] {
    words.isEmpty ? menu.places : menu.places.filter { $0.says.localizedCaseInsensitiveContains(words) }
  }

  var body: some View {
    NavigationStack {
      List {
        Section { Text(menu.says).foregroundStyle(.secondary) }
        Section(menu.words.list) {
          if let top = menu.top, words.isEmpty || top.says.localizedCaseInsensitiveContains(words) {
            Button { pick(nil) } label: { LabeledContent(top.name, value: top.about) }
              .accessibilityLabel(top.says)
          }
          ForEach(found) { place in
            Button { pick(place.id) } label: { LabeledContent(place.says, value: place.about) }
              .accessibilityLabel(place.says)
          }
          if found.isEmpty, menu.top == nil || !words.isEmpty { Text(menu.words.none).foregroundStyle(.secondary) }
        }
      }
      .searchable(text: $typed, placement: .navigationBarDrawer(displayMode: .always), prompt: menu.words.search)
      .navigationTitle(menu.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
    }
  }
}

/// "From other workspaces" (J99), as the web's dialog: the core's words, the other workspaces read
/// as it opens (the folder's and the files on Recent that are found, not the open one), each ticked
/// to be gathered and marked where it was before, the sources with "Update from sources", and where
/// there is none what a landscape needs and "New workspace". "Gather" spins while they are read.
struct GatherSheet: View {
  let session: Session
  let current: () async -> String?
  let problem: String?
  let working: Bool
  let gather: (_ chosen: [String], _ from: [Gathering.Other], _ update: Bool) -> Void
  let newWorkspace: () -> Void
  @State private var menu: Session.GatherMenu?
  @State private var others: [Gathering.Other] = []
  @State private var unlisted = false
  @State private var ticked: Set<String> = []
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      List {
        if let menu {
          Section { Text(menu.says).foregroundStyle(.secondary) }
          if unlisted {
            Text(menu.words.unlisted).foregroundStyle(.red)
          } else if let none = menu.none {
            Section {
              Text(none.says)
              Button(none.make) { newWorkspace() }
            }
          } else {
            Section(menu.words.workspaces) {
              ForEach(menu.workspaces, id: \.id) { one in
                Toggle(isOn: Binding(get: { ticked.contains(one.id) }, set: { if $0 { ticked.insert(one.id) } else { ticked.remove(one.id) } })) {
                  Text(one.name)
                  if one.gathered { Text(menu.words.gathered) }
                }
                .accessibilityIdentifier("gather: \(one.name)")
              }
            }
          }
          if !menu.sources.isEmpty {
            Section(menu.words.sources) {
              ForEach(menu.sources, id: \.workspace) { source in Text(source.now) }
              Button(menu.words.update) { gather([], others, true) }.disabled(working)
            }
          }
          if let problem { Text(problem).foregroundStyle(.red) }
        } else {
          ProgressView().accessibilityLabel("Reading the workspaces")
        }
      }
      .navigationTitle(menu?.title ?? "")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          if working {
            ProgressView().accessibilityLabel(menu?.words.gather ?? "")
          } else if let menu, menu.none == nil, !unlisted {
            Button(menu.words.gather) { gather(Array(ticked), others, false) }.disabled(ticked.isEmpty)
          }
        }
      }
      .task { await read() }
    }
  }

  /// The other workspaces and the core's menu of them; where they cannot be listed, the menu of none
  /// with the core's words for that in their place.
  private func read() async {
    let listed = try? await Gathering.others()
    let id = await current()
    guard let read = try? await session.gatherMenu(current: id, workspaces: (listed ?? []).map { ($0.id, $0.name) }) else { return dismiss() }
    others = listed ?? []
    unlisted = listed == nil
    menu = read
  }
}

/// The catalogue of examples (J90), as the web's dialog shows it: the core's words at once, then its
/// groups, each example's name, what it shows, its views and a picture of its Overview, and "Add".
/// The catalogue is read and the pictures drawn off the main thread; until a picture is drawn its
/// place stands empty.
struct ExamplesSheet: View {
  let menu: Session.ExamplesMenu
  @Binding var catalogue: [Examples.Group]?
  let add: (String) -> Void
  @State private var pictures: [String: CGImage] = [:]
  @State private var unread: String?
  @Environment(\.dismiss) private var dismiss
  @Environment(\.displayScale) private var scale
  @Environment(\.colorScheme) private var scheme

  static let picture = CGSize(width: 160, height: 80)

  /// The pictures drawn, handed back from where they were drawn.
  struct Drawn: @unchecked Sendable { let images: [String: CGImage] }

  var body: some View {
    NavigationStack {
      List {
        Section { Text(menu.says).foregroundStyle(.secondary) }
        if let catalogue {
          ForEach(catalogue, id: \.group) { group in
            Section(group.group) {
              ForEach(group.examples) { example in row(example) }
            }
          }
        } else if let unread {
          Text(unread).foregroundStyle(.red)
        } else {
          ProgressView().accessibilityLabel("Reading the examples")
        }
      }
      .navigationTitle(menu.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
      .task(id: scheme) { await read() }
    }
  }

  private func row(_ example: Examples.Example) -> some View {
    HStack(alignment: .top, spacing: 12) {
      Group {
        if let image = pictures[example.id] {
          Image(image, scale: scale, label: Text(example.says.preview))
        } else {
          RoundedRectangle(cornerRadius: 8).fill(.quaternary).accessibilityHidden(true)
        }
      }
      .frame(width: Self.picture.width, height: Self.picture.height)
      VStack(alignment: .leading, spacing: 4) {
        Text(example.name).font(.headline)
        Text(example.about).font(.subheadline)
        Text(example.says.views).font(.footnote).foregroundStyle(.secondary)
      }
      Spacer(minLength: 0)
      Button("Add") { add(example.id) }
        .buttonStyle(.bordered)
        .accessibilityLabel(example.says.add)
    }
  }

  /// The catalogue, read once, then its pictures in the canvas's theme.
  private func read() async {
    if catalogue == nil {
      do { catalogue = try await Task.detached { try Examples.catalogue() }.value } catch { unread = "The examples could not be read: \(error)." }
    }
    guard let catalogue else { return }
    let examples = catalogue.flatMap(\.examples), scale = scale, theme = Theme.canvas(dark: scheme == .dark), size = Self.picture
    let drawn = await Task.detached {
      var images: [String: CGImage] = [:]
      for example in examples { images[example.id] = Examples.picture(of: example, size: size, scale: scale, theme: theme) }
      return Drawn(images: images)
    }.value
    pictures = drawn.images
  }
}

/// What the last change did, for five seconds. It goes by itself: the screen's state stays as it
/// is, as a change of it makes the bar's menus anew, which closed a submenu open on the iPhone.
struct NoteChip: View {
  let note: WorkspaceScreen.Note
  /// Clear of a flow's steps beside the canvas, which lie over it otherwise.
  let trailing: CGFloat
  /// The note whose five seconds are over.
  @State private var over: WorkspaceScreen.Note?

  var body: some View {
    if over != note {
      Text(note.words)
        .font(.callout)
        .padding(.horizontal, 14).padding(.vertical, 8)
        .background(.regularMaterial, in: Capsule())
        .padding(.top, 12)
        .padding(.trailing, trailing)
        .frame(maxWidth: .infinity, alignment: .top)
        .accessibilityIdentifier("change")
        .task(id: note) { try? await Task.sleep(for: .seconds(5)); over = note }
    }
  }
}

/// A sequence diagram open (J107): what its panel offers, and what it holds.
struct SequenceShown: Equatable {
  let panel: Session.InteractionPanel
  let interaction: Session.Interaction
}

/// A message to add (none) or to change, in its form.
struct MessageAsk: Identifiable {
  let id = UUID()
  let message: Session.Interaction.Message?
  /// A new message's lifelines, from a line drawn between them (J194).
  var ends: (from: String, to: String)? = nil
}

/// The panel of a sequence diagram (the web's InteractionPanel.vue, J107): its messages in their
/// order, each in the web's words with its buttons, and "Add message…" under them.
struct SequencePanel: View {
  enum Asked {
    case add, edit(Session.Interaction.Message), move(Session.Interaction.Message, Int), delete(Session.Interaction.Message)
    case addFragment, editFragment(Session.Interaction.Fragment), deleteFragment(Session.Interaction.Fragment)
  }
  let shown: SequenceShown
  let names: [String: String]
  let compact: Bool
  let changing: Bool
  let asked: (Asked) -> Void
  @State private var folded = false

  private func name(_ id: String) -> String { names[id] ?? id }
  private func kind(_ kind: String) -> String { shown.panel.kinds.first { $0.kind == kind }?.label ?? kind }

  var body: some View {
    let messages = shown.interaction.messages
    VStack(alignment: .leading, spacing: 8) {
      Button { folded.toggle() } label: {
        Label("Messages", systemImage: folded ? "chevron.down" : "chevron.up").labelStyle(.titleAndIcon).font(.headline)
      }
      .buttonStyle(.plain)
      .accessibilityHint(folded ? "Show the messages" : "Fold the messages away")
      if !folded {
        if shown.interaction.lifelines.isEmpty {
          Text("No lifelines yet. Add a box to this diagram: each box is a lifeline.").foregroundStyle(.secondary)
        } else if messages.isEmpty {
          Text("No messages yet. Add one below, or draw from lifeline to lifeline.").foregroundStyle(.secondary)
        } else {
          ScrollView {
            VStack(alignment: .leading, spacing: 2) {
              ForEach(Array(messages.enumerated()), id: \.element.id) { i, message in
                HStack(spacing: 2) {
                  VStack(alignment: .leading, spacing: 2) {
                    Text("\(message.number). \(message.text)")
                    Text("\(name(message.from)) → \(name(message.to)) · \(kind(message.kind))").font(.caption).foregroundStyle(.secondary)
                  }
                  .frame(maxWidth: .infinity, alignment: .leading)
                  if changing {
                    Group {
                      Button("Edit message \(message.number)", systemImage: "pencil") { asked(.edit(message)) }
                        .accessibilityIdentifier("Edit message \(message.number)")
                      Button("Move message \(message.number) up", systemImage: "arrow.up") { asked(.move(message, i)) }
                        .accessibilityIdentifier("Move message \(message.number) up")
                        .disabled(i == 0)
                      Button("Move message \(message.number) down", systemImage: "arrow.down") { asked(.move(message, i + 2)) }
                        .accessibilityIdentifier("Move message \(message.number) down")
                        .disabled(i == messages.count - 1)
                      Button("Delete message \(message.number)", systemImage: "trash") { asked(.delete(message)) }
                        .accessibilityIdentifier("Delete message \(message.number)")
                    }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.borderless)
                    .frame(minWidth: 32, minHeight: 32)
                  }
                }
                .padding(.horizontal, 6).padding(.vertical, 4)
              }
            }
          }
          .frame(maxHeight: compact ? 120 : 260)
        }
        if changing, !shown.interaction.lifelines.isEmpty {
          Button("Add message\u{2026}", systemImage: "plus") { asked(.add) }
            .buttonStyle(.bordered)
            .accessibilityIdentifier("Add message\u{2026}")
        }
        if !shown.interaction.fragments.isEmpty {
          Text("Fragments").font(.caption.weight(.medium)).foregroundStyle(.secondary)
          ForEach(shown.interaction.fragments) { fragment in
            HStack(spacing: 2) {
              VStack(alignment: .leading, spacing: 2) {
                Text(FragmentForm.said(fragment)).font(.system(.body, design: .monospaced))
                if let why = fragment.noInteraction { Text(why).font(.caption).foregroundStyle(.secondary) }
              }
              .frame(maxWidth: .infinity, alignment: .leading)
              if changing {
                let name = FragmentForm.name(fragment)
                Group {
                  // Guards on every fragment but a ref, as on the web.
                  if fragment.operator != "ref" {
                    Button("Edit fragment \(name)", systemImage: "pencil") { asked(.editFragment(fragment)) }
                      .accessibilityIdentifier("Edit fragment \(name)")
                  }
                  Button("Delete fragment \(name)", systemImage: "trash") { asked(.deleteFragment(fragment)) }
                    .accessibilityIdentifier("Delete fragment \(name)")
                }
                .labelStyle(.iconOnly)
                .buttonStyle(.borderless)
                .frame(minWidth: 32, minHeight: 32)
              }
            }
          }
        }
        if changing, !shown.interaction.messages.isEmpty {
          Button("Add fragment\u{2026}", systemImage: "square.dashed") { asked(.addFragment) }
            .buttonStyle(.bordered)
            .accessibilityIdentifier("Add fragment\u{2026}")
        }
      }
    }
    .padding(12)
    .frame(width: compact ? nil : 320)
    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16))
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("Sequence")
    .padding(12)
  }
}

/// A fragment to add (none), or one whose guards change.
struct FragmentAsk: Identifiable {
  let id = UUID()
  let fragment: Session.Interaction.Fragment?
}

/// "Add fragment" (the web's InteractionPanel.vue, J107): its operator with the core's help, and what
/// that asks: operands, each a guard and its messages ("Add operand" for one more), or for a ref
/// the interaction it refers to, picked or a name only.
struct FragmentForm: View {
  let shown: SequenceShown
  /// The tool's arguments, or none: cancelled.
  let done: ([String: Any]?) -> Void
  struct Operand { var guard_ = ""; var messages: Set<String> = [] }
  @State private var operatorPicked: String
  @State private var operands = [Operand()]
  @State private var interaction = ""
  @State private var refersTo = ""

  init(shown: SequenceShown, done: @escaping ([String: Any]?) -> Void) {
    self.shown = shown
    self.done = done
    _operatorPicked = State(initialValue: shown.panel.operators.first?.operator ?? "alt")
  }

  /// A fragment by its name, as the web's list names it: its operator, a ref with what it names.
  static func name(_ fragment: Session.Interaction.Fragment) -> String {
    fragment.operator == "ref" ? "ref \(fragment.text ?? "")" : fragment.operator
  }

  /// Its name and its guards: "alt [paid] [else]".
  static func said(_ fragment: Session.Interaction.Fragment) -> String {
    let guards = fragment.operands.map { operand in operand.guard_.map { $0.isEmpty ? "[ ]" : "[\($0)]" } ?? "[ ]" }
    return ([name(fragment)] + guards).joined(separator: " ")
  }

  private var asked: Session.InteractionPanel.Operator? { shown.panel.operators.first { $0.operator == operatorPicked } }
  private var ready: Bool {
    asked?.asks == "interaction" ? !refersTo.trimmingCharacters(in: .whitespaces).isEmpty : operands.contains { !$0.messages.isEmpty }
  }

  private func add() {
    guard ready, let asked else { return }
    if asked.asks == "interaction" {
      var given: [String: Any] = ["operator": operatorPicked, "text": refersTo.trimmingCharacters(in: .whitespaces)]
      if !interaction.isEmpty { given["interaction_id"] = interaction }
      done(given)
    } else {
      let ordered = shown.interaction.messages.map(\.id)
      done(["operator": operatorPicked, "operands": operands.map { operand -> [String: Any] in
        var one: [String: Any] = ["message_ids": ordered.filter(operand.messages.contains)]
        let said = operand.guard_.trimmingCharacters(in: .whitespaces)
        if !said.isEmpty { one["guard"] = said }
        return one
      }])
    }
  }

  var body: some View {
    let messages = shown.interaction.messages
    NavigationStack {
      Form {
        Section {
          Picker("Operator", selection: $operatorPicked) {
            ForEach(shown.panel.operators, id: \.self) { Text($0.operator).tag($0.operator) }
          }
        } footer: {
          if let help = asked?.help { Text(help) }
        }
        if asked?.asks == "interaction" {
          Section {
            Picker("Interaction", selection: $interaction) {
              Text("A name only").tag("")
              ForEach(shown.panel.interactions, id: \.self) { Text($0.name).tag($0.id) }
            }
            TextField("Refers to", text: $refersTo, prompt: Text("The interaction it refers to"))
              .accessibilityIdentifier("Refers to")
          }
        } else {
          ForEach(operands.indices, id: \.self) { at in
            Section {
              TextField("Guard \(at + 1)", text: $operands[at].guard_, prompt: Text("Guard: paid"))
                .accessibilityIdentifier("Guard \(at + 1)")
              ForEach(messages) { message in
                // A message in another operand is taken there.
                let elsewhere = operands.indices.contains { $0 != at && operands[$0].messages.contains(message.id) }
                Toggle("\(message.number). \(message.text)", isOn: Binding(
                  get: { operands[at].messages.contains(message.id) },
                  set: { on in if on { operands[at].messages.insert(message.id) } else { operands[at].messages.remove(message.id) } }))
                  .disabled(elsewhere)
                  .accessibilityIdentifier("operand \(at + 1): \(message.number). \(message.text)")
              }
            } header: {
              Text("Messages of operand \(at + 1)")
            }
          }
          if asked?.asks == "operands" {
            Button("Add operand", systemImage: "plus") { operands.append(Operand()) }
          }
        }
      }
      .navigationTitle("Add fragment")
      .navigationBarTitleDisplayMode(.inline)
      // A ref picked fills what it refers to with the interaction's name; one operand asked drops the rest.
      .onChange(of: interaction) { _, id in if let named = shown.panel.interactions.first(where: { $0.id == id }) { refersTo = named.name } }
      .onChange(of: operatorPicked) { if asked?.asks == "operand", operands.count > 1 { operands = [operands[0]] } }
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
        ToolbarItem(placement: .confirmationAction) { Button("Add fragment", action: add).disabled(!ready) }
      }
    }
    .presentationDetents([.large])
  }
}

/// A fragment's guards changed (the web's "Edit fragment"), one a operand.
struct GuardsForm: View {
  let fragment: Session.Interaction.Fragment
  let done: ([String]?) -> Void
  @State private var guards: [String]

  init(fragment: Session.Interaction.Fragment, done: @escaping ([String]?) -> Void) {
    self.fragment = fragment
    self.done = done
    _guards = State(initialValue: fragment.operands.map { $0.guard_ ?? "" })
  }

  var body: some View {
    NavigationStack {
      Form {
        ForEach(guards.indices, id: \.self) { at in
          TextField("Guard \(at + 1)", text: $guards[at], prompt: Text("Guard"))
            .accessibilityIdentifier("Guard \(at + 1)")
        }
      }
      .navigationTitle("Edit fragment \(FragmentForm.name(fragment))")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
        ToolbarItem(placement: .confirmationAction) { Button("Save fragment") { done(guards.map { $0.trimmingCharacters(in: .whitespaces) }) } }
      }
    }
    .presentationDetents([.medium])
  }
}

/// "Add message" and a message's edit (the web's InteractionPanel.vue, J107): From and To among the
/// lifelines, its kind and, where the lifeline it goes to has some, an operation, in the core's
/// words; its text; when it is sent, on a timed diagram.
struct MessageForm: View {
  let shown: SequenceShown
  let names: [String: String]
  let message: Session.Interaction.Message?
  /// The tool's arguments, or none: cancelled.
  let done: ([String: Any]?) -> Void
  @State private var from: String
  @State private var to: String
  @State private var kind: String
  @State private var operation: String
  @State private var text: String
  @State private var at: String
  private var trimmed: String { text.trimmingCharacters(in: .whitespaces) }

  init(shown: SequenceShown, names: [String: String], message: Session.Interaction.Message?, ends: (from: String, to: String)? = nil,
       done: @escaping ([String: Any]?) -> Void) {
    self.shown = shown
    self.names = names
    self.message = message
    self.done = done
    let lifelines = shown.interaction.lifelines
    _from = State(initialValue: message?.from ?? ends?.from ?? lifelines.first ?? "")
    _to = State(initialValue: message?.to ?? ends?.to ?? (lifelines.count > 1 ? lifelines[1] : lifelines.first ?? ""))
    _kind = State(initialValue: message?.kind ?? shown.panel.kinds.first?.kind ?? "sync")
    _operation = State(initialValue: message?.operation ?? "")
    _text = State(initialValue: message?.text ?? "")
    _at = State(initialValue: message?.at.map { String($0) } ?? "")
  }

  private func save() {
    guard !trimmed.isEmpty else { return }
    var given: [String: Any] = ["from": from, "to": to, "kind": kind, "text": trimmed]
    if !operation.isEmpty, shown.panel.operations[to]?.contains(operation) == true { given["operation"] = operation }
    if shown.panel.timed, let time = Double(at.trimmingCharacters(in: .whitespaces)) { given["at"] = time }
    done(given)
  }

  var body: some View {
    let lifelines = shown.interaction.lifelines
    let operations = shown.panel.operations[to] ?? []
    NavigationStack {
      Form {
        Picker("From", selection: $from) { ForEach(lifelines, id: \.self) { Text(names[$0] ?? $0).tag($0) } }
        Picker("To", selection: $to) { ForEach(lifelines, id: \.self) { Text(names[$0] ?? $0).tag($0) } }
        Picker("Kind", selection: $kind) { ForEach(shown.panel.kinds, id: \.self) { Text($0.label).tag($0.kind) } }
        if !operations.isEmpty {
          Picker("Operation", selection: $operation) {
            Text("No operation").tag("")
            ForEach(operations, id: \.self) { Text($0).tag($0) }
          }
        }
        TextField("Message text", text: $text, prompt: Text("What it says: placeOrder()"))
          .submitLabel(.done)
          .onSubmit(save)
          .accessibilityIdentifier("Message text")
        if shown.panel.timed {
          TextField("At", text: $at, prompt: Text("At: when it is sent (else at its row)"))
            .keyboardType(.decimalPad)
            .accessibilityIdentifier("At")
        }
      }
      .navigationTitle(message.map { "Edit message \($0.number)" } ?? "Add message")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
        ToolbarItem(placement: .confirmationAction) { Button(message == nil ? "Add message" : "Save message", action: save).disabled(trimmed.isEmpty) }
      }
    }
    .presentationDetents([.medium, .large])
  }
}

/// What is done to a step from its buttons in the list (J13).
enum StepChange {
  case edit
  /// To this place, counted from 1.
  case move(to: Int)
  case delete
}

/// "New flow" (J13), in the web's words: its title; it opens at once, with no steps.
struct NewFlowForm: View {
  let done: (String?) -> Void
  @State private var title = ""
  @FocusState private var naming: Bool
  private var trimmed: String { title.trimmingCharacters(in: .whitespaces) }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Title", text: $title, prompt: Text("Place an order, Sign in, \u{2026}"))
            .focused($naming)
            .submitLabel(.done)
            .onSubmit { if !trimmed.isEmpty { done(trimmed) } }
            .accessibilityIdentifier("Title")
        } footer: {
          Text("A view of its own: each step goes along a connection, numbered in order.")
        }
      }
      .navigationTitle("New flow")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Add flow") { done(trimmed) }.disabled(trimmed.isEmpty)
        }
      }
      .onAppear { naming = true }
    }
    .presentationDetents([.medium])
  }
}

/// A step changed in place (J13), as the web's form in the list of steps: its text, its
/// technology (none takes it away) and whether it is a reply.
struct StepForm: View {
  let step: Session.Step
  let done: ((text: String, technology: String, reverse: Bool)?) -> Void
  @State private var text: String
  @State private var technology: String
  @State private var reverse: Bool
  @FocusState private var writing: Bool
  private var trimmed: String { text.trimmingCharacters(in: .whitespaces) }

  init(step: Session.Step, done: @escaping ((text: String, technology: String, reverse: Bool)?) -> Void) {
    self.step = step
    self.done = done
    _text = State(initialValue: step.text)
    _technology = State(initialValue: step.technology ?? "")
    _reverse = State(initialValue: step.reverse)
  }

  private func save() {
    if !trimmed.isEmpty { done((trimmed, technology.trimmingCharacters(in: .whitespaces), reverse)) }
  }

  var body: some View {
    NavigationStack {
      Form {
        TextField("Step text", text: $text)
          .focused($writing)
          .submitLabel(.done)
          .onSubmit(save)
          .accessibilityIdentifier("Step text")
        TextField("Step technology", text: $technology, prompt: Text("Technology"))
          .onSubmit(save)
          .accessibilityIdentifier("Step technology")
        Toggle("Reply: the other way", isOn: $reverse)
      }
      .navigationTitle("Edit step \(step.number)")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
        ToolbarItem(placement: .confirmationAction) { Button("Save step", action: save).disabled(trimmed.isEmpty) }
      }
      .onAppear { writing = true }
    }
    .presentationDetents([.medium])
  }
}

/// A SysML view to edit (J147): its filters and viewpoints as they are.
struct SysmlViewAsk: Identifiable {
  let id = UUID()
  let view: String
  let filters: [String]
  let viewpoints: [String]
  let doc: String
  let aliases: [String]
  /// What it is and what it is a view of, as the core offers them.
  let choices: Session.SysmlViewChoices?
}

/// "SysML view" (the web's SysmlViewForm.vue, J147): its filters and viewpoints, one a line; what
/// does not read is said at its field in the core's words, and the form stays.
struct SysmlViewForm: View {
  struct Saved {
    let filters: [String]; let viewpoints: [String]; let doc: String; let aliases: [String]
    /// Changed ones only; nil: as it is. `home` "" for the Overview.
    let metaclass: String?; let home: String?
  }
  let done: (Saved?, @escaping (String?) -> Void) -> Void
  @State private var filters: String
  @State private var viewpoints: String
  @State private var doc: String
  @State private var aliases: String
  @State private var problem: String?
  @State private var working = false
  let choices: Session.SysmlViewChoices?
  @State private var metaclass: String
  @State private var home: String

  init(filters: [String], viewpoints: [String], doc: String, aliases: [String], choices: Session.SysmlViewChoices? = nil,
       done: @escaping (Saved?, @escaping (String?) -> Void) -> Void) {
    self.done = done
    self.choices = choices
    _metaclass = State(initialValue: choices?.metaclasses.first { $0.picked }?.metaclass ?? "")
    _home = State(initialValue: choices?.homes.first { $0.picked }.map { $0.id ?? "" } ?? "")
    _filters = State(initialValue: filters.joined(separator: "\n"))
    _viewpoints = State(initialValue: viewpoints.joined(separator: "\n"))
    _doc = State(initialValue: doc)
    _aliases = State(initialValue: aliases.joined(separator: "\n"))
  }

  private static func lines(_ text: String) -> [String] {
    text.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
  }

  /// The core's words name what does not read ("The alias …", "The filter …"): said at that field.
  private func problem(of field: String) -> String? {
    guard let problem else { return nil }
    let about = ["alias": "aliases", "viewpoint": "viewpoints"].first { problem.localizedCaseInsensitiveContains($0.key) }?.value ?? "filters"
    return about == field ? problem : nil
  }

  var body: some View {
    NavigationStack {
      Form {
        // What it is, and what it is a view of: the core's choices; one that waits says why.
        if let choices {
          Section {
            Picker("Is a", selection: $metaclass) {
              ForEach(choices.metaclasses.filter { $0.problem == nil }, id: \.self) { Text($0.label).tag($0.metaclass) }
            }
            Picker("A view of", selection: $home) {
              ForEach(choices.homes, id: \.self) { Text($0.name).tag($0.id ?? "") }
            }
          } footer: {
            ForEach(choices.metaclasses.filter { $0.problem != nil }, id: \.self) { waits in
              Text("\(waits.label) waits: \(waits.problem ?? "")")
            }
          }
        }
        Section {
          TextField("Doc", text: $doc, prompt: Text("What the view shows"), axis: .vertical)
            .onChange(of: doc) { problem = nil }
            .accessibilityIdentifier("Doc")
        } header: {
          Text("Doc")
        }
        Section {
          TextField("Aliases", text: $aliases, prompt: Text("Eng for Car::engine"), axis: .vertical)
            .font(.system(.body, design: .monospaced))
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
            .onChange(of: aliases) { problem = nil }
            .accessibilityIdentifier("Aliases")
        } header: {
          Text("Aliases")
        } footer: {
          if let problem = problem(of: "aliases") { Text(problem).foregroundStyle(.red).accessibilityIdentifier("aliases problem") }
        }
        Section {
          TextField("Filters", text: $filters, prompt: Text("@Safety and (as Safety).isMandatory"), axis: .vertical)
            .font(.system(.body, design: .monospaced))
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
            .onChange(of: filters) { problem = nil }
            .accessibilityIdentifier("Filters")
        } header: {
          Text("Filters")
        } footer: {
          if let problem = problem(of: "filters") { Text(problem).foregroundStyle(.red).accessibilityIdentifier("filters problem") }
        }
        Section {
          TextField("Viewpoints", text: $viewpoints, prompt: Text("satisfy requirement safety : SafetyConcern;"), axis: .vertical)
            .font(.system(.body, design: .monospaced))
            .autocorrectionDisabled()
            .textInputAutocapitalization(.never)
            .onChange(of: viewpoints) { problem = nil }
            .accessibilityIdentifier("Viewpoints")
        } header: {
          Text("Viewpoints")
        } footer: {
          if let problem = problem(of: "viewpoints") { Text(problem).foregroundStyle(.red).accessibilityIdentifier("viewpoints problem") }
        }
      }
      .navigationTitle("SysML view")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) { _ in } } }
        ToolbarItem(placement: .confirmationAction) {
          if working {
            ProgressView().accessibilityLabel("Saving the view")
          } else {
            Button("Save the view") {
              working = true
              let was = (choices?.metaclasses.first { $0.picked }?.metaclass, choices?.homes.first { $0.picked }.map { $0.id ?? "" })
              done(Saved(filters: Self.lines(filters), viewpoints: Self.lines(viewpoints), doc: doc.trimmingCharacters(in: .whitespacesAndNewlines), aliases: Self.lines(aliases),
                         metaclass: choices == nil || metaclass == was.0 ? nil : metaclass, home: choices == nil || home == was.1 ? nil : home)) { why in
                working = false
                problem = why
              }
            }
          }
        }
      }
    }
    // Whole at once: what it is and what it is a view of stand over its fields now.
    .presentationDetents([.large])
  }
}

/// A sequence to add (J107, J146): UML's sequence diagram, or SysML's sequence view.
struct SequenceAsk: Identifiable {
  let id = UUID()
  let notation: String
}

/// "New sequence diagram" (the web's NewSequenceDiagram.vue, J107), in its words: a title.
struct NewSequenceForm: View {
  let sysml: Bool
  let done: (String?) -> Void
  @State private var title = ""
  @FocusState private var naming: Bool
  private var trimmed: String { title.trimmingCharacters(in: .whitespaces) }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Title", text: $title, prompt: Text("Checkout, Sign in, \u{2026}"))
            .focused($naming)
            .submitLabel(.done)
            .onSubmit { if !trimmed.isEmpty { done(trimmed) } }
            .accessibilityIdentifier("Title")
        } footer: {
          Text("A view of its own: each box added to it is a lifeline, the messages go between them.")
        }
      }
      .navigationTitle(sysml ? "New SysML sequence view" : "New sequence diagram")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
        ToolbarItem(placement: .confirmationAction) {
          Button(sysml ? "Add sequence view" : "Add sequence diagram") { done(trimmed) }.disabled(trimmed.isEmpty)
        }
      }
      .onAppear { naming = true }
    }
    .presentationDetents([.medium])
  }
}

/// A comment being placed (J17): where it goes in the diagram's measures, and the card under it.
struct CommentDraft: Identifiable {
  let id = UUID()
  let at: CGPoint
  let card: String?
}

/// A comment's thread opened from its pin.
struct ThreadShown: Identifiable { let id: String }

/// A new comment (the web's CommentCard.vue, J17): its text, and the name with the first one.
struct CommentForm: View {
  struct Asked { let name: String?; let text: String }
  let askName: Bool
  /// What was written, and how to say the answer: nil once taken, else why not. Nil: cancelled.
  let done: (Asked?, @escaping (String?) -> Void) -> Void
  @State private var name = ""
  @State private var text = ""
  @State private var problem: String?
  @State private var working = false
  private var ready: Bool { !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && (!askName || !name.trimmingCharacters(in: .whitespaces).isEmpty) }

  var body: some View {
    NavigationStack {
      Form {
        if askName {
          TextField("Your name", text: $name)
            .textContentType(.name)
            .accessibilityIdentifier("Your name")
        }
        Section {
          TextField("Comment", text: $text, prompt: Text("Write a comment"), axis: .vertical)
            .lineLimit(3...8)
            .onChange(of: text) { problem = nil }
            .accessibilityIdentifier("Comment")
        } footer: {
          if let problem { Text(problem).foregroundStyle(.red).accessibilityIdentifier("comment problem") }
        }
      }
      .navigationTitle("New comment")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) { _ in } } }
        ToolbarItem(placement: .confirmationAction) {
          if working {
            ProgressView().accessibilityLabel("Posting")
          } else {
            Button("Post") {
              working = true
              done(Asked(name: askName ? name.trimmingCharacters(in: .whitespaces) : nil, text: text.trimmingCharacters(in: .whitespacesAndNewlines))) { why in
                working = false
                problem = why
              }
            }
            .disabled(!ready)
          }
        }
      }
    }
    .presentationDetents([.medium])
  }
}

/// A pin opened (J17): its comments, each with its author, time and text; a reply; resolve and delete.
struct ThreadSheet: View {
  enum Said { case reply(String), resolve, delete }
  let thread: Session.Comments.Thread?
  /// What was done, and how to say the answer to a reply: nil once taken, else why not.
  let said: (Said, @escaping (String?) -> Void) -> Void
  @State private var reply = ""
  @State private var problem: String?
  @Environment(\.dismiss) private var dismiss

  /// The reply stays in its field until it is taken.
  private func send() {
    let text = reply.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return }
    said(.reply(text)) { why in
      problem = why
      if why == nil { reply = "" }
    }
  }

  var body: some View {
    NavigationStack {
      List {
        if let thread {
          Section {
            ForEach(thread.comments) { comment in
              VStack(alignment: .leading, spacing: 4) {
                HStack {
                  Text(comment.author).font(.subheadline.weight(.semibold))
                  if let time = HistoryPanel.time(comment.at) { Text(time).font(.caption).foregroundStyle(.secondary) }
                }
                Text(comment.text)
              }
            }
          }
          Section {
            // Sent with Return too, as the web's field sends with Enter.
            TextField("Reply", text: $reply)
              .submitLabel(.send)
              .onSubmit(send)
              .accessibilityIdentifier("Reply")
            Button("Send reply", action: send)
              .disabled(reply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
          } footer: {
            if let problem { Text(problem).foregroundStyle(.red).accessibilityIdentifier("reply problem") }
          }
        }
      }
      .navigationTitle("Comment")
      .navigationBarTitleDisplayMode(.inline)
      // Escape lets go of the thread opened, as on the web.
      .onKeyPress(.escape) { dismiss(); return .handled }
      .toolbar {
        // In sight however long the thread, as the web's card has them at its top.
        if thread != nil {
          ToolbarItemGroup(placement: .topBarLeading) {
            Button("Resolve", systemImage: "checkmark.circle") { said(.resolve) { _ in } }
              .accessibilityIdentifier("Resolve")
            Button("Delete", systemImage: "trash", role: .destructive) { said(.delete) { _ in } }
              .accessibilityIdentifier("Delete comment")
          }
        }
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
      }
    }
    .presentationDetents([.medium, .large])
  }
}

/// "Comments" (the web's CommentsPanel.vue, J17): the open ones, and the resolved to reopen.
struct CommentsList: View {
  enum Said { case open(String), reopen(String), delete(String) }
  let comments: Session.Comments?
  let said: (Said) -> Void
  @Environment(\.dismiss) private var dismiss

  private func first(_ thread: Session.Comments.Thread) -> String { thread.comments.first?.text ?? "" }

  var body: some View {
    NavigationStack {
      List {
        if let comments, comments.pins.isEmpty && comments.resolved.isEmpty {
          Text("No comments yet.").foregroundStyle(.secondary)
        }
        if let open = comments?.pins, !open.isEmpty {
          Section("Open") {
            ForEach(open) { thread in
              Button { said(.open(thread.id)) } label: {
                VStack(alignment: .leading) {
                  Text(first(thread)).foregroundStyle(.primary)
                  Text(thread.comments.first?.author ?? "").font(.caption).foregroundStyle(.secondary)
                }
              }
            }
          }
        }
        if let resolved = comments?.resolved, !resolved.isEmpty {
          Section("Resolved") {
            ForEach(resolved) { thread in
              HStack {
                Text(first(thread)).frame(maxWidth: .infinity, alignment: .leading)
                Button("Reopen") { said(.reopen(thread.id)) }
                  .accessibilityLabel("Reopen \"\(first(thread))\"")
                  .buttonStyle(.borderless)
              }
              .swipeActions { Button("Delete", role: .destructive) { said(.delete(thread.id)) } }
            }
          }
        }
      }
      .navigationTitle("Comments")
      .navigationBarTitleDisplayMode(.inline)
      .onKeyPress(.escape) { dismiss(); return .handled }
      .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
    }
    .presentationDetents([.medium, .large])
  }
}

/// "Add step…" asked (J13): what the core offers to go along, and the connection a line drawn on
/// the flow picked.
struct StepAsk: Identifiable {
  let id = UUID()
  let offers: Session.StepOffers
  /// The connection a line drawn on the flow picked, and whether it was drawn the other way.
  var along: String? = nil
  var reverse = false
}

/// "Add step" (the web's FlowSteps.vue, J13): the connection it goes along, from those offered and,
/// for a word typed, those elsewhere in the model; "Reply: the other way", its text and technology.
struct AddStepForm: View {
  struct Asked { let along: String; let text: String; let technology: String; let reverse: Bool }
  let offers: Session.StepOffers
  let done: (Asked?) -> Void
  @State private var query = ""
  @State private var along: String?
  @State private var reverse: Bool
  @State private var text = ""
  @State private var technology = ""
  @FocusState private var writing: Bool

  init(offers: Session.StepOffers, along: String? = nil, reverse: Bool = false, done: @escaping (Asked?) -> Void) {
    self.offers = offers
    self.done = done
    _along = State(initialValue: along)
    _reverse = State(initialValue: reverse)
  }
  private var trimmed: String { text.trimmingCharacters(in: .whitespaces) }

  private func found(_ all: [Session.StepOffers.Offer]) -> [Session.StepOffers.Offer] {
    let word = query.trimmingCharacters(in: .whitespaces)
    return word.isEmpty ? all : all.filter { $0.says.localizedCaseInsensitiveContains(word) }
  }

  private func add() {
    if let along, !trimmed.isEmpty { done(Asked(along: along, text: trimmed, technology: technology.trimmingCharacters(in: .whitespaces), reverse: reverse)) }
  }

  private func row(_ offer: Session.StepOffers.Offer) -> some View {
    Button { along = offer.id } label: {
      HStack {
        Text(offer.says).foregroundStyle(.primary).frame(maxWidth: .infinity, alignment: .leading)
        if along == offer.id { Image(systemName: "checkmark").foregroundStyle(.tint).accessibilityHidden(true) }
      }
    }
    .accessibilityLabel(offer.says)
    .accessibilityAddTraits(along == offer.id ? .isSelected : [])
  }

  var body: some View {
    NavigationStack {
      Form {
        if offers.along.isEmpty && offers.elsewhere.isEmpty {
          Text("Nothing to go along yet: connect two boxes on a diagram of this box, then add the step here.")
            .foregroundStyle(.secondary)
        } else {
          Section("Along") {
            TextField("Find a connection", text: $query)
              .autocorrectionDisabled()
              .textInputAutocapitalization(.never)
              .accessibilityIdentifier("Find a connection")
            ForEach(found(offers.along)) { row($0) }
            if !query.trimmingCharacters(in: .whitespaces).isEmpty && found(offers.along).isEmpty && found(offers.elsewhere).isEmpty {
              Text("No connection found.").foregroundStyle(.secondary)
            }
          }
          // Reachable only for a word, as on the web.
          if !query.trimmingCharacters(in: .whitespaces).isEmpty, !found(offers.elsewhere).isEmpty {
            Section("Elsewhere in the model") { ForEach(found(offers.elsewhere)) { row($0) } }
          }
          Section {
            Toggle("Reply: the other way", isOn: $reverse)
            TextField("Step text", text: $text, prompt: Text("What happens: Submits the cart"))
              .focused($writing)
              .submitLabel(.done)
              .onSubmit(add)
              .accessibilityIdentifier("Step text")
            TextField("Step technology", text: $technology, prompt: Text("Technology: HTTPS"))
              .onSubmit(add)
              .accessibilityIdentifier("Step technology")
          }
        }
      }
      .navigationTitle("Add step")
      .navigationBarTitleDisplayMode(.inline)
      // A connection picked by a line drawn: the step's text next, as on the web.
      .onAppear { if along != nil { writing = true } }
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
        ToolbarItem(placement: .confirmationAction) { Button("Add step", action: add).disabled(along == nil || trimmed.isEmpty) }
      }
    }
    .presentationDetents([.large])
  }
}

/// The history (the web's HistoryPanel.vue, J31): every change, oldest first, in the history's
/// words with its time; the timeline and a change picked go there, the past viewed (J149). After an
/// undo it says what a change now drops.
struct HistoryPanel: View {
  let changes: [Session.Change]
  let place: Session.Place?
  let viewing: Bool
  let go: (Int) -> Void
  @Environment(\.dismiss) private var dismiss

  /// A change's time as the log has it (ISO 8601), said as the system says a time.
  static func time(_ at: String) -> String? {
    let read = ISO8601DateFormatter()
    read.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    let date = read.date(from: at) ?? ISO8601DateFormatter().date(from: at)
    return date?.formatted(date: .omitted, time: .standard)
  }

  var body: some View {
    let cursor = place?.cursor ?? 0, total = place?.length ?? changes.count, later = total - cursor
    NavigationStack {
      // The change in place kept in sight, as the web's panel keeps it (`scrollIntoView`).
      ScrollViewReader { scroller in
      List {
        Section {
          Slider(value: Binding(get: { Double(cursor) }, set: { go(Int($0.rounded())) }), in: 0...Double(max(total, 1)), step: 1)
            .disabled(total == 0)
            .accessibilityLabel("Timeline")
            .accessibilityValue(cursor > 0 ? changes.first { $0.position == cursor }?.text ?? "\(cursor)" : "Start")
          if later > 0 && !viewing {
            Text(later == 1 ? "A change now drops the later change." : "A change now drops the \(later) later changes.")
              .font(.footnote)
          }
        }
        if changes.isEmpty {
          Text("No changes yet.").foregroundStyle(.secondary)
        } else {
          Section("Change log") {
            ForEach(changes) { change in
              Button { go(change.position) } label: {
                HStack(alignment: .firstTextBaseline) {
                  VStack(alignment: .leading, spacing: 2) {
                    Text(change.text).fontWeight(change.position == cursor ? .semibold : .regular)
                    if let by = change.by { Text(by).font(.caption).foregroundStyle(.secondary).accessibilityLabel("by \(by)") }
                  }
                  Spacer()
                  if let time = change.at.flatMap(Self.time) { Text(time).font(.caption).foregroundStyle(.secondary) }
                }
                .opacity(change.position > cursor ? 0.5 : 1)
              }
              .tint(.primary)
              .listRowBackground(change.position == cursor ? Color.accentColor.opacity(0.15) : nil)
              .accessibilityAddTraits(change.position == cursor ? .isSelected : [])
              .accessibilityValue("\(change.position)")
              .accessibilityIdentifier("change in the history")
              .id(change.position)
            }
          }
        }
      }
      .accessibilityIdentifier("change log")
      .onAppear { scroller.scrollTo(cursor) }
      .onChange(of: cursor) { _, now in scroller.scrollTo(now) }
      .onChange(of: changes.count) { scroller.scrollTo(cursor) }
      }
      .navigationTitle("History")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .principal) {
          VStack(spacing: 0) {
            Text("History").font(.headline)
            Text("\(cursor) of \(total)").font(.caption).foregroundStyle(.secondary)
          }
        }
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
      }
    }
    .presentationDetents([.medium, .large])
  }
}

/// "New view" (J51), in the web's words: its title, and whether it starts with the cards of the
/// view open ("Start with the cards of this view", on as the web has it).
struct NewViewForm: View {
  let done: ((title: String, cards: Bool)?) -> Void
  @State private var title = ""
  @State private var cards = true
  @FocusState private var naming: Bool
  private var trimmed: String { title.trimmingCharacters(in: .whitespaces) }

  var body: some View {
    NavigationStack {
      Form {
        TextField("Title", text: $title, prompt: Text("Deployment, Data flow, \u{2026}"))
          .focused($naming)
          .submitLabel(.done)
          .onSubmit { if !trimmed.isEmpty { done((trimmed, cards)) } }
          .accessibilityIdentifier("Title")
        Toggle("Start with the cards of this view", isOn: $cards)
      }
      .navigationTitle("New view")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Add view") { done((trimmed, cards)) }.disabled(trimmed.isEmpty)
        }
      }
      .onAppear { naming = true }
    }
    .presentationDetents([.medium])
  }
}

/// A workspace's file to save where the person picks (`fileExporter`).
struct WorkspaceDocument: FileDocument {
  static let readableContentTypes: [UTType] = [.json]
  let data: Data
  init(data: Data) { self.data = data }
  init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }
  func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: data) }
}

/// What "Group" asks about the cards selected: which of them can stand in a frame (the core's
/// `acts`), whether one already stands in one, and the frames of the view to join.
struct GroupAsk: Identifiable {
  let id = UUID()
  let cards: [String]
  let selected: [String]
  let grouped: Bool
  let existing: [Workspace.View.Group]
  /// Why there is nothing to group, in the core's words: said in place of the form's fields.
  var why: String? = nil
}

/// What the form of "Group" comes to.
enum GroupChoice {
  /// Into a new frame with a title, what it is and how it looks, or into a frame of the view by its name.
  case group(cards: [String], name: String, what: String?, look: FrameLook)
  case ungroup(cards: [String])
  /// A frame of the view changed (`edit_group`), or taken away, its cards staying (`delete_group`).
  case edit(group: String, name: String, what: String, look: FrameLook, parent: String)
  case delete(group: String)
}

/// How a frame looks (the web's `FrameLook`): its cloud's style, its colour, and how strongly that
/// fills it, none where it has its usual tint.
struct FrameLook: Equatable {
  var style = ""
  var colour = ""
  var opacity: Int?
}

/// A frame of the view to change, with the frames it can stand in.
struct FrameEdit: Identifiable {
  var id: String { group.id }
  let group: Workspace.View.Group
  let frames: [(id: String, name: String)]
}

/// The web's form of a frame (GroupForm.vue), in its words and order: the frame to put the cards in
/// (a new one, or one of the view), its title and what it is, its style, colour and opacity, and
/// for a frame of the view the frame it stands in; "Ungroup" where one of the cards stands in a
/// frame, "Delete" for a frame of the view; "Group" or "Save".
struct GroupForm: View {
  var ask: GroupAsk?
  var edit: FrameEdit?
  let done: (GroupChoice?) -> Void
  @State private var into = ""
  @State private var title = ""
  @State private var what = ""
  @State private var look = FrameLook()
  @State private var opacity = 10.0
  @State private var parent = ""
  @FocusState private var naming: Bool
  @Environment(\.colorScheme) private var scheme

  init(ask: GroupAsk? = nil, edit: FrameEdit? = nil, done: @escaping (GroupChoice?) -> Void) {
    self.ask = ask
    self.edit = edit
    self.done = done
    if let group = edit?.group {
      _title = State(initialValue: group.name)
      _what = State(initialValue: group.type ?? "")
      _look = State(initialValue: FrameLook(style: group.style ?? "", colour: group.colour ?? "", opacity: group.opacity.map { Int($0.rounded()) }))
      _opacity = State(initialValue: group.opacity ?? 10)
      _parent = State(initialValue: group.parent ?? "")
    }
  }

  var body: some View {
    NavigationStack {
      Form {
        if let ask, ask.cards.isEmpty, let why = ask.why {
          Section { Text(why) }
        } else {
        if let ask, !ask.existing.isEmpty {
          Picker("Group", selection: $into) {
            Text("New group").tag("")
            ForEach(ask.existing, id: \.id) { group in Text(group.name).tag(group.name) }
          }
          .accessibilityIdentifier("Group to join")
        }
        if into.isEmpty {
          Section {
            TextField("Title", text: $title, prompt: Text("Title, e.g. prod-appsvc-shop"))
              .focused($naming)
              .submitLabel(.done)
              .onSubmit { if ready { finish() } }
              .accessibilityIdentifier("Title")
            TextField("What it is", text: $what, prompt: Text("What it is, e.g. Deployment Node: Azure App Service"))
              .accessibilityIdentifier("What it is")
          }
          Section { lookFields }
          if let edit {
            Picker("Inside", selection: $parent) {
              Text("No frame").tag("")
              ForEach(edit.frames, id: \.id) { frame in Text(frame.name).tag(frame.id) }
            }
            .accessibilityHint("The frame it stands in.")
            .accessibilityIdentifier("Inside")
          }
        }
        }
        if ask?.grouped == true {
          Section {
            Button("Ungroup", systemImage: "square.dashed") { done(.ungroup(cards: ask?.selected ?? [])) }
              .accessibilityHint("Takes the selected cards out of their frames.")
              .accessibilityIdentifier("Ungroup")
          }
        }
        if let edit {
          Section {
            Button("Delete", systemImage: "trash", role: .destructive) { done(.delete(group: edit.group.id)) }
              .accessibilityHint("Deletes the group: its cards stay.")
              .accessibilityIdentifier("Delete the group")
          }
        }
      }
      .navigationTitle(edit == nil ? "Group the selection" : "Edit the group")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
        ToolbarItem(placement: .confirmationAction) {
          Button(edit == nil ? "Group" : "Save") { finish() }
            .disabled(!ready)
            .accessibilityIdentifier(edit == nil ? "Group these" : "Save")
        }
      }
      .onAppear { naming = edit == nil && (ask?.existing.isEmpty != false || into.isEmpty) }
    }
    .presentationDetents([.medium, .large])
  }

  /// Its style (J77), its colour and how strongly that fills it (J86), as the web's form has them.
  @ViewBuilder private var lookFields: some View {
    Picker("Style", selection: $look.style) {
      Text("Plain frame").tag("")
      ForEach(GroupStyles.clouds, id: \.self) { cloud in
        Section(cloud) {
          ForEach(GroupStyles.all.filter { $0.cloud == cloud }, id: \.id) { style in Text(style.label).tag(style.id) }
        }
      }
    }
    .accessibilityIdentifier("Style")
    Text("Colour")
    LazyVGrid(columns: Array(repeating: GridItem(.flexible(minimum: 44)), count: 5), spacing: 8) {
      swatch("")
      ForEach(LineFields.colours, id: \.self) { swatch($0) }
    }
    .padding(.vertical, 4)
    HStack {
      Text("Opacity")
      Slider(value: $opacity, in: 0...100, step: 5) { Text("Opacity") }
        .accessibilityHint("How strongly the colour fills the frame.")
        .accessibilityIdentifier("Opacity")
        .onChange(of: opacity) { _, now in look.opacity = Int(now.rounded()) }
      Text(look.opacity.map { "\($0)%" } ?? "Usual")
        .monospacedDigit()
        .frame(minWidth: 52, alignment: .trailing)
        .accessibilityIdentifier("Opacity value")
    }
  }

  private func swatch(_ colour: String) -> some View {
    let on = look.colour == colour
    let theme = Theme.canvas(dark: scheme == .dark)
    // Each part typed by itself: in one expression they took 0.2 s to type-check.
    let painted: CGColor? = colour.isEmpty ? nil : theme.colour(of: .line(colour))
    let fill: Color = colour.isEmpty ? Color(.secondarySystemBackground) : painted.map { Color(cgColor: $0) } ?? .clear
    let ring: Color = on ? Color.accentColor : Color.secondary.opacity(0.4)
    let name: String = colour.isEmpty ? "No colour" : String(colour.prefix(1)).uppercased() + String(colour.dropFirst())
    return Button { look.colour = colour } label: {
      Circle()
        .fill(fill)
        .overlay(Circle().strokeBorder(ring, lineWidth: on ? 3 : 1))
        .overlay { if colour.isEmpty { Image(systemName: "slash.circle").foregroundStyle(.secondary).accessibilityHidden(true) } }
        .frame(width: 32, height: 32)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(name)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier("Frame colour: \(colour.isEmpty ? "none" : colour)")
  }

  /// A new frame needs a title or a style, then named after it; one of the view is joined by its name.
  private var ready: Bool {
    if edit != nil { return !title.trimmingCharacters(in: .whitespaces).isEmpty || !look.style.isEmpty }
    return ask?.cards.isEmpty == false && (!into.isEmpty || !title.trimmingCharacters(in: .whitespaces).isEmpty || !look.style.isEmpty)
  }

  private func finish() {
    let typed = title.trimmingCharacters(in: .whitespaces)
    let name = typed.isEmpty ? GroupStyles.look(look.style)?.label ?? typed : typed
    let said = what.trimmingCharacters(in: .whitespaces)
    if let edit {
      done(.edit(group: edit.group.id, name: name, what: said, look: look, parent: parent))
    } else if !into.isEmpty {
      done(.group(cards: ask?.cards ?? [], name: into, what: nil, look: FrameLook()))
    } else {
      done(.group(cards: ask?.cards ?? [], name: name, what: said.isEmpty ? nil : said, look: look))
    }
  }
}

/// An action's label as the system draws it, but at the accessibility text sizes its words alone.
struct ActionLabelStyle: LabelStyle {
  func makeBody(configuration: Configuration) -> some View { Words(configuration: configuration) }

  private struct Words: View {
    let configuration: LabelStyleConfiguration
    @Environment(\.dynamicTypeSize) private var size
    var body: some View {
      if size.isAccessibilitySize { configuration.title } else { Label(configuration) }
    }
  }
}

/// What a field of the inspector has typed and not sent (#105): a tap on the canvas takes no keys
/// from it, so the app sends it for its own card as the selection moves, the workspace is locked or
/// another view opens, and drops it as that card is deleted or a step undone.
@MainActor final class FieldEdit {
  /// What sends it: a field's text, a table's rows (J56). Set where the text is written, none once
  /// it is the saved one again, sent or dropped.
  private(set) var pending: (() -> Void)?
  var holds: Bool { pending != nil }
  func hold(_ edit: (() -> Void)?) { pending = edit }
  func flush() { let edit = pending; pending = nil; edit?() }
  func drop() { pending = nil }
}

private struct FieldEditKey: EnvironmentKey {
  nonisolated(unsafe) static let defaultValue: FieldEdit? = nil
}

extension EnvironmentValues {
  var fieldEdit: FieldEdit? {
    get { self[FieldEditKey.self] }
    set { self[FieldEditKey.self] = newValue }
  }
}

/// What a table's columns form asks of the core (J56): `columns`, with the rows for `take`, and
/// `columnsPasted`.
struct ColumnsAsk {
  let menu: ([DatabaseColumn]?) async -> Session.ColumnsMenu?
  let pasted: (String, Int, [DatabaseColumn]) async -> (columns: [DatabaseColumn], focus: Int)?
  /// The rows saved for a table, in the queue of changes (`saveColumns`).
  let save: (String, [DatabaseColumn]) -> Void
}

/// A table's columns (J56, the web's ColumnsField): a row each, its key by the core's signs, its name
/// and its type (the core's offered beside it, any typed), and a button that removes it; a row to
/// start with. Return in a name or a type saves and starts the next row; lines pasted into a name
/// become columns as the core reads them; "Add column" one more. Saved as the core takes the rows
/// (`take`), when a field is left, a key picked or a row removed.
struct ColumnsSection: View {
  let box: Workspace.Box
  let answers: Int
  let ask: ColumnsAsk
  let change: (String, [String: Any]) -> Void
  enum Spot: Hashable { case name(Int), type(Int) }
  @State private var rows: [DatabaseColumn] = []
  @Environment(\.fieldEdit) private var fieldEdit
  @State private var menu: Session.ColumnsMenu?
  @FocusState private var spot: Spot?
  /// The last line break taken as Return: the field sets the same text twice for one key.
  @State private var broke: (at: Int, text: String)?
  private static let empty = DatabaseColumn(name: "", type: "", key: "")

  var body: some View {
    Section {
      ForEach(rows.indices, id: \.self) { at in row(at) }
      Button("Add column", systemImage: "plus") {
        rows.append(Self.empty)
        hold()
        spot = .name(rows.count - 1)
      }
    } header: {
      Text("Columns")
    } footer: {
      Text("Enter adds one, pasted lines add many")
    }
    .task { menu = await ask.menu(nil) }
    .onAppear { rows = Self.start(box.columns) }
    .onChange(of: answers) { if spot == nil { rows = Self.start(box.columns) } }
    .onChange(of: spot) { was, now in
      guard was != nil else { return }
      let held = fieldEdit?.holds ?? false
      save()
      // Left with nothing held (dropped by an undo or a delete): the table's rows again. What was
      // held is on its way, and the answer brings the rows.
      if now == nil, !held { rows = Self.start(box.columns) }
    }
  }

  static func start(_ saved: [DatabaseColumn]?) -> [DatabaseColumn] { (saved ?? []).isEmpty ? [empty] : saved! }

  /// The row at `at`, or an empty one where it has just gone: SwiftUI may read a removed row's
  /// binding once more.
  private func row(at: Int) -> DatabaseColumn { rows.indices.contains(at) ? rows[at] : Self.empty }

  private func set(_ at: Int, _ change: (inout DatabaseColumn) -> Void) {
    guard rows.indices.contains(at) else { return }
    change(&rows[at])
    hold()
  }

  /// The rows as typed, held by the app where they are written (`FieldEdit`): sent as the
  /// selection moves, the workspace is locked, another view or workspace opens; none once they
  /// are the table's again.
  private func hold() {
    guard let fieldEdit else { return }
    if rows == Self.start(box.columns) { fieldEdit.hold(nil); return }
    let (id, typed, save) = (box.id, rows, ask.save)
    fieldEdit.hold { save(id, typed) }
  }

  /// The web's words for a row: its name, else its place.
  private func said(_ at: Int) -> String { row(at: at).name.isEmpty ? "column \(at + 1)" : row(at: at).name }

  private func row(_ at: Int) -> some View {
    HStack(spacing: 6) {
      let sign = menu?.keys.first { $0.key == row(at: at).key }?.sign ?? row(at: at).key
      Menu {
        ForEach(menu?.keys ?? [], id: \.key) { key in
          Button(key.sign) { set(at) { $0.key = key.key }; save() }
        }
      } label: {
        Text(sign).monospaced().frame(minWidth: 32)
      }
      .accessibilityLabel("Key of \(said(at))")
      .accessibilityValue(sign)
      // Vertical, so that a line break, typed or pasted, comes to `named`; shown on one line.
      TextField("Column", text: Binding(get: { row(at: at).name }, set: { typed in named(typed, at) }), prompt: Text("column"), axis: .vertical)
        .lineLimit(1)
        .monospaced()
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .focused($spot, equals: .name(at))
        .accessibilityIdentifier("Column")
      TextField("Type of \(said(at))", text: Binding(get: { row(at: at).type }, set: { typed in if typed != row(at: at).type { set(at) { $0.type = typed } } }), prompt: Text("type"))
        .monospaced()
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .frame(maxWidth: 110)
        .focused($spot, equals: .type(at))
        .onSubmit { next(after: at) }
        .accessibilityLabel("Type of \(said(at))")
      if let types = menu?.types, !types.isEmpty {
        Menu {
          ForEach(types, id: \.self) { type in Button(type) { set(at) { $0.type = type }; save() } }
        } label: {
          Image(systemName: "chevron.down")
        }
        .accessibilityLabel("Types of \(said(at))")
      }
      Button("Remove the column \(said(at))", systemImage: "xmark") {
        guard rows.indices.contains(at) else { return }
        rows.remove(at: at)
        if rows.isEmpty { rows = [Self.empty] }
        hold()
        save()
      }
      .labelStyle(.iconOnly)
      .buttonStyle(.borderless)
    }
  }

  /// A name typed. What came in with a line break goes to the core alone, as the web's paste does:
  /// lines it reads as columns take the row's place; a line break alone is Return, which saves and
  /// starts the next row, the name as it was.
  private func named(_ typed: String, _ at: Int) {
    // The same text written again as the field lets go is no typing.
    guard rows.indices.contains(at), typed != rows[at].name else { return }
    let came = DatabaseColumn.typedIn(typed, over: rows[at].name)
    guard came.contains(where: \.isNewline) else { rows[at].name = typed; broke = nil; hold(); return }
    if came.allSatisfy(\.isNewline) {
      guard broke?.at != at || broke?.text != typed else { return }
      broke = (at, typed)
      next(after: at)
      return
    }
    let before = rows
    Task {
      if let pasted = await ask.pasted(came, at, before) {
        rows = pasted.columns
        hold()
        save()
        spot = .name(pasted.focus)
      } else {
        set(at) { $0.name = typed.filter { !$0.isNewline } }
      }
    }
  }

  private func next(after at: Int) {
    rows.insert(Self.empty, at: at + 1)
    hold()
    spot = .name(at + 1)
  }

  /// What is held of this table sent, once: a paste or a removal moves the cursor too, and that
  /// save finds nothing held; after an undo or a delete nothing is.
  private func save() { fieldEdit?.flush() }
}

/// The box whose icons the quick menu's "Icons" picks (J34).
struct QuickIcons: Identifiable { let id: String }

/// "Compare with Docker Compose" (J100, the web's ComposeDriftPanel): a Compose file pasted and
/// compared; three lists in the web's words, "Add" and "Update" while it may be changed, a press on
/// an entry opening its container; compared again with every answer, so that the lists follow the
/// model.
struct ComposePanel: View {
  let name: String
  let answers: Int
  let locked: Bool
  /// What differs, else why it cannot be told, in the core's words.
  let compare: (String) async -> (found: [Session.ComposeDifference]?, problem: String?)
  let add: (Session.ComposeDifference) -> Void
  let update: (Session.ComposeDifference) -> Void
  let select: (String) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var text = ""
  @State private var entries: [Session.ComposeDifference]?
  @State private var problem: String?
  @State private var working = false
  @State private var picking = false

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextEditor(text: $text)
            .font(.system(.footnote, design: .monospaced))
            .frame(minHeight: 120)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .accessibilityLabel("Docker Compose")
          if let problem { Text(problem).foregroundStyle(.red).font(.footnote) }
          // The web's "Open a file": a Compose file from Files into the field.
          Button("Open a file", systemImage: "doc") { pick() }
          Button { run() } label: {
            HStack { if working { ProgressView() }; Text("Compare") }
          }
          .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || working)
        }
        if let entries {
          if entries.isEmpty { Text("The file and the model agree.").foregroundStyle(.secondary) }
          let missing = entries.filter { $0.kind == "missing" }, differing = entries.filter { $0.kind == "differing" }, extra = entries.filter { $0.kind == "extra" }
          if !missing.isEmpty {
            Section("Not in the model") {
              ForEach(missing) { item in
                HStack {
                  VStack(alignment: .leading) {
                    Text(item.service ?? "")
                    if let technology = item.technology { Text(technology).font(.caption.monospaced()).foregroundStyle(.secondary) }
                  }
                  Spacer()
                  if !locked { Button("Add", systemImage: "plus") { add(item) }.accessibilityLabel("Add \(item.service ?? "")").buttonStyle(.borderless) }
                }
              }
            }
          }
          if !differing.isEmpty {
            Section("Different") {
              ForEach(differing) { item in
                HStack {
                  Button { if let box = item.box { select(box) } } label: {
                    VStack(alignment: .leading) {
                      Text(item.name ?? "")
                      Text("\(item.model ?? "nothing") in the model, \(item.file ?? "nothing") in the file").font(.caption).foregroundStyle(.secondary)
                    }
                  }
                  .buttonStyle(.borderless)
                  Spacer()
                  if !locked { Button("Update", systemImage: "arrow.clockwise") { update(item) }.accessibilityLabel("Update \(item.name ?? "")").buttonStyle(.borderless) }
                }
              }
            }
          }
          if !extra.isEmpty {
            Section("Not in the file") {
              ForEach(extra) { item in
                Button { if let box = item.box { select(box) } } label: {
                  VStack(alignment: .leading) {
                    Text(item.name ?? "")
                    Text(item.technology ?? "").font(.caption.monospaced()).foregroundStyle(.secondary)
                  }
                }
              }
            }
          }
        }
      }
      .navigationTitle("Compare with Docker Compose: \(name)")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .onChange(of: answers) { if entries != nil { run() } }
    .fileImporter(isPresented: $picking, allowedContentTypes: [.yaml, .plainText, .data]) { picked in
      if case .success(let url) = picked { read(url) }
    }
  }

  /// Files' picker; the journeys give the file by its path (`DRILLGRAM_IMPORT_FILE`), as the picker
  /// would.
  private func pick() {
    #if DEBUG
    if let path = ProcessInfo.processInfo.environment["DRILLGRAM_IMPORT_FILE"] { read(URL(fileURLWithPath: path)); return }
    #endif
    picking = true
  }

  /// The file's text into the field, read off the main thread as the import reads one.
  private func read(_ url: URL) {
    Task {
      do { text = try await ImportFiles.text(of: url, drawio: false).text; problem = nil }
      catch { problem = "The file did not open: \(error.localizedDescription)" }
    }
  }

  private func run() {
    let asked = text
    working = true
    Task {
      let answer = await compare(asked)
      if let found = answer.found { entries = found }
      problem = answer.problem
      working = false
    }
  }
}
