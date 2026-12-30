#if canImport(UIKit)
import UIKit

/// A view of a scene: drawn in tiles off the main thread (`CATiledLayer`), panned and pinched by
/// moving those tiles only, a tap selects what it hits. Each card is an element of accessibility,
/// named "card: …", so VoiceOver and the UI tests find it (spike C, #105). The selection is drawn
/// on layers of its own over the tiles, so it shows at once; `show` moves from one view to
/// another as `Motion` says.
public final class CanvasView: UIView, UIScrollViewDelegate, UIGestureRecognizerDelegate, UIContextMenuInteractionDelegate {
  /// What a tap selected, or nil for none.
  public var onSelect: ((Scene.Hit?) -> Void)?
  /// The card a double tap opened. Its first tap has selected it already, without waiting.
  public var onOpen: ((String) -> Void)?
  /// The zoom, where the live picture is not decoded at its level of detail yet: asked once a scene.
  public var onLevel: ((Double) -> Void)?
  private var levelAsked = false
  /// A drag began since the finger went down: its lifting is no tap.
  private var draggedThisTouch = false

  /// What a press at a point of the view takes (`Session.hit`): the core's answer on its live
  /// picture, asked off the main thread; none where there is no live picture, and the cards' frames
  /// alone answer.
  public var press: ((_ at: CGPoint, _ zoom: Double, _ finger: Bool) async -> Session.Hit?)?
  /// The quick menu (J34): a long press or a secondary click on a card or the empty canvas; what it
  /// offers is the core's (`Session.quickMenu`), asked as the menu opens; a pick told back.
  public var quickMenu: ((_ card: String?) async -> [Session.QuickItem])?
  public var onQuickPick: ((_ item: Session.QuickItem, _ card: String?, _ offered: [Session.QuickItem]) -> Void)?
  /// The cards in a frame, at any depth (J79): a press on its name selects them.
  public var cardsInFrame: ((String) -> [String])?
  /// A second press on a frame's name: its form.
  public var onFrameForm: ((String) -> Void)?
  /// A sticky note's pin pressed: the note taken off its card (J69).
  public var onPin: ((String) -> Void)?

  /// A comment's pin over the canvas (J17): its tip's place in the diagram's measures, the first
  /// letter of its author's name, the hue that goes with the name, and what VoiceOver says of it.
  public struct CommentPin: Equatable, Sendable {
    public let id: String
    public let tip: CGPoint
    public let letter: String
    public let hue: Double
    public let label: String
    /// Where it is and how many comments it holds, for VoiceOver: "On Web Shop", "2 comments, on the canvas".
    public let value: String
    public init(id: String, tip: CGPoint, letter: String, hue: Double, label: String, value: String = "") {
      self.id = id; self.tip = tip; self.letter = letter; self.hue = hue; self.label = label; self.value = value
    }
  }

  /// The pins of the open view's comments, each where its tip is as the canvas moves and zooms.
  public var pins: [CommentPin] = [] { didSet { if pins != oldValue { makePins() } } }
  /// The badge of a card whose box has decisions (J101, the core's `decisionBadges`): its words,
  /// "2 decisions", standing on the card's top edge as the web's; pressed, the panel on that box's.
  public struct DecisionBadge: Equatable, Sendable {
    public let box: String
    public let says: String
    public let about: String
    public init(box: String, says: String, about: String) { self.box = box; self.says = says; self.about = about }
  }
  public var badges: [DecisionBadge] = [] { didSet { if badges != oldValue { makeBadges() } } }
  public var onBadge: ((String) -> Void)?
  private var badgeButtons: [String: UIButton] = [:]
  /// A pin pressed: its thread.
  public var onCommentPin: ((String) -> Void)?
  /// While set, the next tap places a comment there (J17), on the card under it where there is one.
  public var placingComment: ((CGPoint, String?) -> Void)?
  /// A tap on the paper beside the diagram, outside its bounds, where the diagram's own taps are not.
  private let besideTap = UITapGestureRecognizer()
  private var pinButtons: [String: UIButton] = [:]

  /// The paper beside the diagram: a comment placed there, else what is selected let go, as a tap
  /// on the paper inside it does.
  @objc private func tappedBeside(_ tap: UITapGestureRecognizer) {
    let at = tap.location(in: content)
    guard !content.bounds.contains(at) else { return }
    if let placingComment { placingComment(inScene(at), nil); return }
    onTap?()
    // Not `select(nil)`: that is UIResponder's Select of the edit menu.
    take(nil, adding: false)
  }

  private func makePins() {
    pinButtons.values.forEach { $0.removeFromSuperview() }
    pinButtons = [:]
    for pin in pins {
      var look = UIButton.Configuration.filled()
      look.title = pin.letter
      look.baseBackgroundColor = UIColor(hue: pin.hue, saturation: 0.55, brightness: 0.75, alpha: 1)
      look.baseForegroundColor = .white
      look.cornerStyle = .capsule
      look.contentInsets = .zero
      let button = UIButton(configuration: look, primaryAction: UIAction { [weak self] _ in self?.onCommentPin?(pin.id) })
      button.accessibilityLabel = pin.label
      button.accessibilityValue = pin.value
      button.accessibilityIdentifier = "comment pin"
      addSubview(button)
      pinButtons[pin.id] = button
    }
    placePins()
  }

  private func makeBadges() {
    badgeButtons.values.forEach { $0.removeFromSuperview() }
    badgeButtons = [:]
    for badge in badges {
      var look = UIButton.Configuration.bordered()
      look.title = badge.says
      look.image = UIImage(systemName: "scroll", withConfiguration: UIImage.SymbolConfiguration(pointSize: 9))
      look.imagePadding = 3
      look.cornerStyle = .capsule
      look.contentInsets = NSDirectionalEdgeInsets(top: 2, leading: 6, bottom: 2, trailing: 6)
      look.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { $0.merging(AttributeContainer().font(.systemFont(ofSize: 10, weight: .medium))) }
      let button = UIButton(configuration: look, primaryAction: UIAction { [weak self] _ in self?.onBadge?(badge.box) })
      button.accessibilityHint = badge.about
      button.accessibilityIdentifier = "decisions: \(badge.box)"
      addSubview(button)
      badgeButtons[badge.box] = button
    }
    placePins()
  }

  /// Each pin's tip where its place is on the screen now, the bubble above it to the right; each
  /// badge on its card's top edge, at its left.
  private func placePins() {
    for badge in badges {
      guard let button = badgeButtons[badge.box] else { continue }
      guard let card = scene.cards.first(where: { $0.id == badge.box }) else { button.isHidden = true; continue }
      let place = onScreen(card.frame), size = button.intrinsicContentSize
      button.isHidden = false
      button.frame = CGRect(x: place.minX + 4, y: place.minY - size.height - 2, width: size.width, height: size.height)
    }
    for pin in pins {
      guard let button = pinButtons[pin.id] else { continue }
      let tip = onScreen(CGRect(origin: pin.tip, size: .zero)).origin
      button.frame = CGRect(x: tip.x, y: tip.y - 30, width: 30, height: 30)
    }
  }
  /// Whether the last touch was a finger's, which reaches further than a pointer.
  private var finger = true
  /// The core's answer for where the finger went down, once it has come: what a drag starts on.
  private enum Down { case asking, answered(Session.Hit?) }
  private var down: Down = .asking
  private var downs = 0
  /// While a scene is set: the zoom it passes through on the way is no zoom of the reader's.
  private var settingScene = false

  public var scene: Scene {
    get { content.state.scene }
    set {
      settingScene = true
      defer { settingScene = false }
      mark(nil, motion: nil)
      // New tiles for a new view: a tiled layer shows its old tiles until it has drawn new ones,
      // and a frame set on a zoomed view is not the frame it gets.
      scroll.zoomScale = 1
      content.removeFromSuperview()
      content = Tiles()
      playVeil = nil
      playDots = nil
      (cardVeil, lineVeil) = (nil, nil)
      askFocus()
      content.state = .init(scene: newValue, selected: nil, theme: theme, screen: traitCollection.displayScale)
      levelAsked = false
      content.frame = CGRect(origin: .zero, size: newValue.bounds.size)
      content.backgroundColor = backgroundColor
      let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
      let twice = UITapGestureRecognizer(target: self, action: #selector(tappedTwice))
      twice.numberOfTapsRequired = 2
      for recognizer in [tap, twice] {
        recognizer.delegate = self
        content.addGestureRecognizer(recognizer)
      }
      // A selected card dragged, or a handle of it pulled, by a finger, the Pencil or the pointer;
      // anywhere else a finger pans, as the scroll view waits for this one to say no.
      let moving = UIPanGestureRecognizer(target: self, action: #selector(dragged))
      moving.allowedTouchTypes = [UITouch.TouchType.direct, .pencil, .indirectPointer].map { NSNumber(value: $0.rawValue) }
      moving.maximumNumberOfTouches = 1
      moving.delegate = self
      content.addGestureRecognizer(moving)
      movingRecognizer = moving
      scroll.panGestureRecognizer.require(toFail: moving)
      content.addInteraction(UIContextMenuInteraction(delegate: self))
      dragging = nil
      clearDrag()
      content.actions = { [weak self] id in self?.actions(for: id) ?? [] }
      scroll.addSubview(content)
      scroll.contentSize = newValue.bounds.size
      fitted = false
      setNeedsLayout()
      content.makeElements()
      minimap.show(newValue)
    }
  }

  public var selected: Scene.Hit? { content.state.selected }

  /// Holds the scroll view, so that a drill can move it as a whole.
  private let stage = UIView()
  private let scroll = UIScrollView()
  private var content = Tiles()
  private var fitted = false
  /// The size the view was last fitted at, while nobody has moved it since: turned, it fits again.
  private var fittedAt: CGSize?
  private var ring: CAShapeLayer?
  private var flow: CAShapeLayer?
  private var drillingOld: UIView?
  private var starting: (() -> Void)?
  private let haptic = UISelectionFeedbackGenerator()
  private let minimap = MinimapView()
  /// While a flow is played: the veil that steps back all but the step, and the dots on its line.
  private var playVeil: CAShapeLayer?
  private var playDots: CAShapeLayer?
  /// What a selection fades and which lines flow (J22), the core's (`Session.focus`): asked with
  /// the cards selected each time they or the scene change.
  public var focusOf: (([String]) async -> Session.Focus?)?
  /// The veils of paper over the cards and over the lines a selection fades.
  private var cardVeil: CAShapeLayer?
  private var lineVeil: CAShapeLayer?
  private var focusAsked = 0

  /// Moving and resizing (#105): what the canvas asks of the core while the workspace may be
  /// changed; none while it is locked. A hand on `card` with `selected` the cards selected, gone
  /// from `from` to `to` in the scene's units.
  public struct Editing {
    /// What the cards held show (`session_look`'s `drag`): where each is, the landing, the guides,
    /// the gaps and the frames; none where the card stays put.
    public var held: (_ card: String, _ selected: [String], _ from: CGPoint, _ to: CGPoint) async -> Session.Held?
    /// The cards let go there (`drop`): one change.
    public var drop: (_ card: String, _ selected: [String], _ from: CGPoint, _ to: CGPoint) -> Void
    /// The cards moved a step without a hand (`drop` by a step): one change.
    public var step: (_ card: String, _ selected: [String], _ by: CGSize) -> Void
    /// A card's handles pulled to a frame (`pull_box`).
    public var pull: (String, CGRect) -> Void
    /// The live picture with the cards where the core holds them (`held`): what is painted while
    /// they are held; none without a live picture, and the outlines stand in.
    public var picture: ((_ cards: [Session.Held.Card], _ zoom: Double) async -> Session.HeldPicture?)?
    /// A message or a state change in the hand (`dragItem`, J107, J115): how far it is shown from
    /// where it stands; and let go (`dropItem`): one change, or the core's refusal.
    public var itemHeld: ((_ item: Session.Item, _ from: CGPoint, _ to: CGPoint) async -> Session.ItemHeld?)?
    public var itemDropped: ((_ item: Session.Item, _ from: CGPoint, _ to: CGPoint) -> Void)?
    /// A line in the hand from `card`'s handle (J194, `connect`): from where to where it is drawn and
    /// the card that would take it; `left`, it has left its card. Let go (`connected`): one change.
    public var lineHeld: ((_ card: String, _ to: CGPoint, _ left: Bool) async -> Session.LineHeld?)?
    public var lineDropped: ((_ card: String, _ to: CGPoint, _ left: Bool) -> Void)?
    public init(held: @escaping (String, [String], CGPoint, CGPoint) async -> Session.Held?, drop: @escaping (String, [String], CGPoint, CGPoint) -> Void,
                step: @escaping (String, [String], CGSize) -> Void, pull: @escaping (String, CGRect) -> Void) {
      (self.held, self.drop, self.step, self.pull) = (held, drop, step, pull)
    }
  }

  public var editing: Editing? {
    didSet { if (editing == nil) != (oldValue == nil) { showHandles(); content.updateElements(); if editing == nil { besides = []; markBesides() } } }
  }

  /// Cards selected beside the one selected (Shift or Command and a tap): a drag moves them all.
  public private(set) var besides: [String] = []
  /// Told the cards selected beside the one whenever they change.
  public var onBesides: (([String]) -> Void)?
  /// "Select several" (J47): a finger has no Shift, so a tap adds a card or takes it out.
  public var severalHeld = false
  /// What a drag does while it lasts: the card under the hand and the cards it moves, or the
  /// corner of a card it pulls.
  private enum Drag { case move(String, [String]), pull(String, Moving.Corner), item(Session.Item), line(String) }
  private var dragging: Drag?
  private weak var movingRecognizer: UIPanGestureRecognizer?
  /// Where the finger of a drag went down, in the canvas's units.
  private var downAt: CGPoint?
  /// What a drag shows over the tiles: the outlines where the hand has them, the lines to them,
  /// where the one card would land, and the core's guides, gaps and frames.
  private var dragOutline: CAShapeLayer?
  private var dragLines: CAShapeLayer?
  private var landing: CAShapeLayer?
  private var dragGuides: CAShapeLayer?
  private var dragFrames: CAShapeLayer?
  /// What the drag of cards shows: the hand's way, or the core's answer while it holds them.
  private var following: DragFollow?
  private var handles: CAShapeLayer?
  private var besideRings: CAShapeLayer?
  /// A step of the drag asked of the core and not answered yet, and the newest asked for after it.
  private var asking = false
  /// The held picture painted over the tiles while cards are held, and what is asked of it next.
  private var heldView: HeldView?
  private var painting = false
  /// The item in the hand asked of the core, one at a time.
  private var itemAsking = false
  private var itemNext: (Session.Item, CGPoint, CGPoint)?
  private var paintNext: [Session.Held.Card]?
  /// The live picture's pieces by id, for the one it is of.
  private var piecesById: (of: ObjectIdentifier, near: Bool, pieces: [String: Session.Piece])?
  private var askNext: (lead: String, cards: [String], from: CGPoint, to: CGPoint)?
  /// The handle a line is drawn from on the one card selected, where the core says it is (J194).
  private var lineHandle: (card: String, frame: CGRect, at: CGPoint)?
  private var lineHandleLayer: CAShapeLayer?
  /// The line in the hand: drawn at once to the finger, then as the core says; the ring round the
  /// card that would take it; whether it has left its card; one ask at a time, the newest next.
  private var lineLayer: CAShapeLayer?
  private var lineRing: CAShapeLayer?
  private var lineLeft = false
  private var lineFrom: CGPoint?
  private var lineAsking = false
  private var lineNext: (String, CGPoint)?
  /// Near the canvas's edge the view goes along while a line is held (J194).
  private var edgeLink: CADisplayLink?
  private var edgePush = CGVector.zero

  /// A panel over the canvas, in its points (a flow's steps): a fit keeps the cards clear of it,
  /// as the web fits a flow beside its list of steps.
  public var panel: CGRect? {
    didSet { if panel != oldValue, fittedAt != nil { fit(animated: false) } }
  }

  /// What kind of view is shown (`read_workspace`'s `kind`): a flow and an interaction have no minimap.
  public var kind: String? { didSet { updateMinimap() } }

  /// The theme the canvas is drawn in: the system's appearance, light or dark, as the web's
  /// canvas follows it where no theme is chosen.
  public private(set) var theme: Theme = .light

  public init(scene: Scene) {
    super.init(frame: .zero)
    theme = .canvas(dark: traitCollection.userInterfaceStyle == .dark)
    backgroundColor = UIColor(cgColor: theme.paper)
    scroll.delegate = self
    // The diagram's own taps are on it alone.
    besideTap.addTarget(self, action: #selector(tappedBeside))
    besideTap.delegate = self
    scroll.addGestureRecognizer(besideTap)
    scroll.backgroundColor = backgroundColor
    scroll.minimumZoomScale = 0.05
    scroll.maximumZoomScale = 4
    scroll.showsHorizontalScrollIndicator = false
    scroll.showsVerticalScrollIndicator = false
    addSubview(stage)
    stage.addSubview(scroll)
    addSubview(minimap)
    minimap.paint(in: theme)
    minimap.onMove = { [weak self] point, animated in self?.centre(on: point, animated: animated) }
    self.scene = scene
    registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: CanvasView, _: UITraitCollection) in
      view.paint(in: .canvas(dark: view.traitCollection.userInterfaceStyle == .dark))
    }
  }

  /// Draws the same picture again in another theme: the tiles anew, nothing of the scene.
  public func paint(in theme: Theme) {
    guard theme != self.theme else { return }
    self.theme = theme
    backgroundColor = UIColor(cgColor: theme.paper)
    scroll.backgroundColor = backgroundColor
    content.backgroundColor = backgroundColor
    content.state.theme = theme
    content.redraw()
    flow?.strokeColor = theme.ink
    playDots?.strokeColor = theme.ink
    playVeil?.fillColor = theme.paper.copy(alpha: 0.45)
    cardVeil?.fillColor = theme.paper.copy(alpha: Self.cardPaper)
    lineVeil?.fillColor = theme.paper.copy(alpha: Self.linePaper)
    minimap.paint(in: theme)
  }

  required init?(coder: NSCoder) { fatalError("made in code") }

  public override func layoutSubviews() {
    super.layoutSubviews()
    stage.bounds = CGRect(origin: .zero, size: bounds.size)
    stage.center = CGPoint(x: bounds.midX, y: bounds.midY)
    scroll.frame = stage.bounds
    minimap.frame = CGRect(x: bounds.maxX - safeAreaInsets.right - 12 - Minimap.size.width, y: safeAreaInsets.top + 12, width: Minimap.size.width, height: Minimap.size.height)
    defer { updateMinimap(); showTiles(); placePins() }
    if fitted, let at = fittedAt, at != bounds.size, bounds.width > 0 { fit(animated: false); return }
    if fitted, fittedAt == nil { centre() }
    guard !fitted, bounds.width > 0, scene.bounds.width > 0 else { return }
    fit(animated: false)
    fitted = true
    askLevel()
  }

  /// The whole view in sight, as the web's fit does: from its top left, at no more than 1×. Its
  /// cards and lines, that is (`Scene.whole`): the room a name takes far out is the canvas's, not
  /// the fit's, so that a fit is the same before the rooms come and after.
  public func fit(animated: Bool) {
    guard bounds.width > 0, scene.bounds.width > 0 else { return }
    fittedAt = bounds.size
    let free = room, whole = scene.whole
    let fit = min(free.width / whole.width, free.height / whole.height, 1)
    scroll.minimumZoomScale = min(fit, 0.05)
    let place = {
      self.scroll.zoomScale = fit
      // In the middle of the room it has; from its top left, for the offset of the view before
      // would push this one aside.
      let size = CGSize(width: whole.width * fit, height: whole.height * fit)
      let inset = UIEdgeInsets(top: free.minY + max(0, (free.height - size.height) / 2), left: free.minX + max(0, (free.width - size.width) / 2), bottom: 0, right: 0)
      self.scroll.contentInset = inset
      self.scroll.contentOffset = CGPoint(x: (whole.minX - self.scene.bounds.minX) * fit - inset.left, y: (whole.minY - self.scene.bounds.minY) * fit - inset.top)
    }
    defer { askLevel() }
    guard animated else { place(); thicken(); return }
    UIView.animate(withDuration: 0.3, delay: 0, options: [.curveEaseOut, .allowUserInteraction], animations: place) { _ in self.thicken() }
  }

  public func viewForZooming(in scrollView: UIScrollView) -> UIView? { content }
  public func scrollViewWillBeginDragging(_ scrollView: UIScrollView) { fittedAt = nil }
  public func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) { fittedAt = nil }
  public func scrollViewDidZoom(_ scrollView: UIScrollView) { keepRoom(); centre(); updateMinimap(); askLevel(); showTiles(zooming: scrollView.isZooming); placePins() }

  /// The scroll view's room is the canvas at the zoom it has. A pinch that crosses to the other level
  /// of detail lays the canvas anew while it goes on (`askLevel`, `update`): UIKit then scales the
  /// new content but keeps the room of the zoom the update set, and the last cards were out of reach.
  private func keepRoom() {
    if scroll.contentSize != content.frame.size { scroll.contentSize = content.frame.size }
  }

  /// The tiles of what is in sight; while a pinch goes on, those there are, scaled.
  private func showTiles(zooming: Bool = false) {
    guard scroll.bounds.width > 0, content.bounds.width > 0 else { return }
    content.show(visible: scroll.convert(scroll.bounds, to: content), zoom: scroll.zoomScale, zooming: zooming)
  }

  /// Asks for the level of detail of the zoom where the live picture lacks it; tiles paint the
  /// other until it comes.
  func askLevel() {
    guard !settingScene, fitted, !levelAsked, let live = scene.live, !live.has(LiveCanvas.level(at: Double(scroll.zoomScale))) else { return }
    levelAsked = true
    let zoom = Double(scroll.zoomScale)
    DispatchQueue.main.async { [weak self] in self?.onLevel?(zoom) }
  }
  public func scrollViewDidScroll(_ scrollView: UIScrollView) { updateMinimap(); showTiles(zooming: scrollView.isZooming); placePins() }

  /// The part of the scene on screen, in its units.
  var visible: CGRect {
    scroll.convert(scroll.bounds, to: content).offsetBy(dx: scene.bounds.minX, dy: scene.bounds.minY)
  }

  /// The minimap shows while some card or the frame is out of sight (`Minimap.shown`), its mark
  /// where the part on screen is; it redraws no card, only moves its picture and its mark.
  func updateMinimap() {
    let parts = scene.cards.map(\.frame) + [scene.frame].compactMap { $0 }
    let shown = Minimap.shown(cards: scene.cards.count, kind: kind, window: window?.bounds.size ?? bounds.size, fits: Minimap.fits(parts, in: visible))
    minimap.isHidden = !shown
    if shown {
      bringSubviewToFront(minimap)
      minimap.mark(visible, selected: content.state.selected)
    }
  }

  /// The view moved so that a point of the scene is in the middle of the screen, the zoom kept.
  func centre(on point: CGPoint, animated: Bool) {
    fittedAt = nil
    let zoom = scroll.zoomScale, inset = scroll.contentInset
    let wanted = CGPoint(x: (point.x - scene.bounds.minX) * zoom - scroll.bounds.width / 2, y: (point.y - scene.bounds.minY) * zoom - scroll.bounds.height / 2)
    let most = CGPoint(x: max(-inset.left, scroll.contentSize.width + inset.right - scroll.bounds.width), y: max(-inset.top, scroll.contentSize.height + inset.bottom - scroll.bounds.height))
    scroll.setContentOffset(CGPoint(x: min(max(wanted.x, -inset.left), most.x), y: min(max(wanted.y, -inset.top), most.y)), animated: animated && !UIAccessibility.isReduceMotionEnabled)
  }
  public func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) { thicken(); showTiles() }

  /// Where a fit puts the view: the canvas, or where a panel is the largest part of it beside the
  /// panel that shows the view at the largest zoom.
  private var room: CGRect {
    guard let panel, panel.intersects(bounds) else { return bounds }
    let w = bounds.width, h = bounds.height
    let sides = [CGRect(x: 0, y: 0, width: panel.minX, height: h), CGRect(x: panel.maxX, y: 0, width: w - panel.maxX, height: h),
                 CGRect(x: 0, y: 0, width: w, height: panel.minY), CGRect(x: 0, y: panel.maxY, width: w, height: h - panel.maxY)]
    let zoom = { (r: CGRect) in min(r.width / self.scene.whole.width, r.height / self.scene.whole.height) }
    return sides.filter { $0.width > 40 && $0.height > 40 }.max { zoom($0) < zoom($1) } ?? bounds
  }

  private func centre() {
    let size = content.frame.size
    scroll.contentInset = UIEdgeInsets(top: max(0, (bounds.height - size.height) / 2), left: max(0, (bounds.width - size.width) / 2), bottom: 0, right: 0)
  }

  /// A tap on the canvas, whatever it selects: the phone's inspector put away comes back.
  public var onTap: (() -> Void)?

  @objc private func tapped(_ tap: UITapGestureRecognizer) {
    // A card dragged or a handle pulled is no tap where the finger is let go.
    guard !draggedThisTouch else { return }
    if let placingComment {
      let point = inScene(tap.location(in: content))
      placingComment(point, scene.card(at: point))
      return
    }
    onTap?()
    let (point, zoom) = tapPlace(tap)
    // With Shift or Command, or while "Select several" holds, a card joins those selected or
    // leaves them, as the web's (J2, J47).
    let adding = severalHeld || !tap.modifierFlags.intersection([.shift, .command]).isEmpty
    guard let press else { take(scene.card(at: point).map { .card($0) }, adding: adding); return }
    let finger = self.finger
    Task { @MainActor [weak self] in
      let answer = await press(point, zoom, finger)
      self?.pressed(answer, adding: adding)
    }
  }

  /// What a press took, as the web's canvas does it: a sticky note's pin takes it off, a card's
  /// "open" sign opens it, a frame's name selects the cards in it; else the card or the line.
  private func pressed(_ answer: Session.Hit?, adding: Bool) {
    if let taken = answer?.hit, let thing = taken.thing {
      if taken.part == "pin", editing != nil { onPin?(thing); return }
      if taken.part == "open" { onOpen?(thing); return }
      if taken.of == "group" { selectFrame(thing, adding: adding); return }
    }
    take(answer.flatMap(scene.taken), adding: adding)
  }

  /// The cards in a frame selected, the first the one, beside those selected with Shift.
  private func selectFrame(_ group: String, adding: Bool) {
    let cards = (cardsInFrame?(group) ?? []).filter { scene.has(.card($0)) }
    guard let first = cards.first else { return }
    if adding, case .card = selected {
      let one = selectedCards.first
      besides = (besides + cards.filter { !besides.contains($0) }).filter { $0 != one }
    } else {
      select(.card(first))
      besides = Array(cards.dropFirst())
    }
    markBesides()
  }

  /// A card or a line taken by a tap: selected, or with Shift added to the cards selected.
  private func take(_ hit: Scene.Hit?, adding: Bool) {
    if editing != nil, adding, case .card(let id) = hit, case .card(let first) = selected {
      if first == id {
        // The first taken out: the next is the one, else none is selected.
        let rest = besides
        select(rest.first.map { .card($0) })
        besides = Array(rest.dropFirst())
      } else {
        besides = besides.contains(id) ? besides.filter { $0 != id } : besides + [id]
      }
      markBesides()
      return
    }
    select(hit)
  }

  /// A second press: on a card it opens its box, as it always has in the app, one with nothing in it
  /// onto a view made for it (the web writes its text there); on a frame's name the frame's form.
  @objc private func tappedTwice(_ tap: UITapGestureRecognizer) {
    let (point, zoom) = tapPlace(tap)
    guard let press else { if let id = scene.card(at: point) { onOpen?(id) }; return }
    let finger = self.finger
    Task { @MainActor [weak self] in
      guard let taken = await press(point, zoom, finger)?.hit, let thing = taken.thing else { return }
      if taken.of == "group", taken.twice == "form" { self?.onFrameForm?(thing) }
      else if let self, case .card(let card)? = self.scene.taken(Session.Hit(hit: taken, frame: nil)) { self.onOpen?(card) }
    }
  }

  /// The last tap that was its own place (`Taps`), and the views shown so far.
  private var firstTap: Taps.Tap?
  /// When the last finger on the canvas went down (`UITouch.timestamp`, the clock of `CACurrentMediaTime`).
  private var fingerDown: CFTimeInterval = 0
  private var viewsShown = 0

  /// Where a tap is reckoned on the scene, and at which zoom (`Taps.place`): the second tap of a
  /// pair is where the first was only where the canvas moved under the finger meanwhile.
  private func tapPlace(_ tap: UITapGestureRecognizer) -> (point: CGPoint, zoom: Double) {
    let now = Taps.Tap(point: inScene(tap.location(in: content)), screen: tap.location(in: nil), zoom: Double(scroll.zoomScale),
                       down: fingerDown, view: viewsShown, origin: content.convert(CGPoint.zero, to: nil))
    let place = Taps.place(of: now, after: firstTap)
    if tap.numberOfTapsRequired == 1, place.point == now.point { firstTap = now }
    return (place.point, place.zoom)
  }

  /// A tap selects at once and a double tap opens: neither waits for the other.
  public func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    gestureRecognizer.view === content && other.view === content
  }

  /// While a flow is played: the arrow keys go back (-1) and on (1), ahead of the scroll view,
  /// which takes them to scroll. Escape is the panel's Stop (`.cancelAction`).
  public var onStep: ((Int) -> Void)? {
    // A press on the panel's buttons may have taken the keys: the canvas takes them back.
    didSet { if onStep != nil, window != nil, !isFirstResponder { becomeFirstResponder() } }
  }

  public override var canBecomeFirstResponder: Bool { true }

  #if DEBUG
  /// The keys that reached the canvas, those no command took and those its own commands took, each
  /// with when, for a journey's report of a key that did not come through (the app's `KeysReport`).
  /// A debug build alone.
  public static var pressesSeen: [(key: String, at: Date)] = []
  static func saw(_ key: String) { pressesSeen.append((key, Date())) }

  /// A key as the report writes it: every modifier held, the key, and whether the canvas's
  /// commands held the move (Shift and an arrow) at that moment.
  func said(_ key: UIKey) -> String {
    let flags = key.modifierFlags
    let held = [(UIKeyModifierFlags.control, "⌃"), (.alternate, "⌥"), (.shift, "⇧"), (.command, "⌘")].filter { flags.contains($0.0) }.map(\.1).joined()
    let moves = keyCommands?.contains { $0.action == #selector(nudged) } == true
    return held + key.charactersIgnoringModifiers + (moves ? " [move held]" : " [no move held]")
  }
  #endif

  /// A key of a hardware keyboard the canvas does nothing with itself (J35), by the web's names:
  /// what it does is the core's (`Session.keyDeed`), asked by whoever shows the canvas.
  public var onKey: ((Session.KeyPress) -> Void)?

  /// A key by the web's names (`KeyboardEvent.key`): the arrows, Escape and Enter by theirs, a letter
  /// or a sign as typed (`Session.KeyPress.typed`).
  static func webName(_ key: UIKey) -> String {
    switch key.charactersIgnoringModifiers {
    case UIKeyCommand.inputUpArrow: "ArrowUp"
    case UIKeyCommand.inputDownArrow: "ArrowDown"
    case UIKeyCommand.inputLeftArrow: "ArrowLeft"
    case UIKeyCommand.inputRightArrow: "ArrowRight"
    case UIKeyCommand.inputEscape: "Escape"
    case "\r": "Enter"
    case let bare:
      Session.KeyPress.typed(key.characters, without: bare, modified: !key.modifierFlags.isDisjoint(with: [.command, .control]),
                             alt: key.modifierFlags.contains(.alternate))
    }
  }

  /// The presses the canvas took itself, whose end is not handed on either.
  private var takenPresses: Set<ObjectIdentifier> = []

  /// A press no key command took. Shift and an arrow while a card is selected to edit are the move
  /// (J174) all the same: on iPadOS 26.5 such a press came here untaken, the card unmoved. Taken
  /// here, it is not handed on, and nor is a plain arrow; any other is, and an arrow handed on cost
  /// the canvas the keys there, which it takes back where nothing holds them.
  public override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    var rest = Set<UIPress>()
    var arrow = false
    for press in presses {
      guard let key = press.key else { rest.insert(press); continue }
      #if DEBUG
      CanvasView.saw(said(key))
      #endif
      if key.keyCode == .keyboardEscape, callOffLine() {
        takenPresses.insert(ObjectIdentifier(press))
      } else if key.modifierFlags.contains(.shift), editing != nil, case .card = selected, let by = Moving.arrowStep(key.charactersIgnoringModifiers) {
        #if DEBUG
        CanvasView.saw("⇧\(key.charactersIgnoringModifiers) (moves, at the canvas)")
        #endif
        takenPresses.insert(ObjectIdentifier(press))
        nudge(by: by)
      } else if key.modifierFlags.intersection([.shift, .control, .alternate, .command]).isEmpty, Moving.arrowStep(key.charactersIgnoringModifiers) != nil,
                onStep == nil || ![UIKeyCommand.inputLeftArrow, UIKeyCommand.inputRightArrow].contains(key.charactersIgnoringModifiers) {
        // A plain arrow no command of the canvas wants (left and right step a flow played, handed
        // on to its commands) does nothing here; handed on it went to the focus system, which moved
        // the focus and took the keys from the canvas for good (iPadOS 27.2): taken, and let be.
        takenPresses.insert(ObjectIdentifier(press))
      } else {
        arrow = arrow || Moving.arrowStep(key.charactersIgnoringModifiers) != nil
        rest.insert(press)
        // Asked of the core, and handed on all the same: whether it is taken is known only then.
        let flags = key.modifierFlags
        onKey?(Session.KeyPress(key: Self.webName(key), modified: !flags.isDisjoint(with: [.command, .control]),
                                alt: flags.contains(.alternate), shift: flags.contains(.shift)))
      }
    }
    guard !rest.isEmpty else { return }
    super.pressesBegan(rest, with: event)
    if arrow { takeKeysBack() }
  }

  public override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let rest = presses.filter { takenPresses.remove(ObjectIdentifier($0)) == nil }
    if !rest.isEmpty { super.pressesEnded(rest, with: event) }
  }

  public override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    let rest = presses.filter { takenPresses.remove(ObjectIdentifier($0)) == nil }
    if !rest.isEmpty { super.pressesCancelled(rest, with: event) }
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    keysWatch.forEach(NotificationCenter.default.removeObserver)
    keysWatch = []
    guard let window else { return }
    becomeFirstResponder()
    // Asked for once here, the keys were lost for good where the window was not the key one yet,
    // or once what held them let them go: a field typed in and left. A panel going is the app's to
    // say (`takeKeysBack`).
    let center = NotificationCenter.default, back: @Sendable (Notification) -> Void = { [weak self] _ in MainActor.assumeIsolated { self?.takeKeysBack() } }
    keysWatch = [
      center.addObserver(forName: UIWindow.didBecomeKeyNotification, object: window, queue: .main, using: back),
      center.addObserver(forName: UITextField.textDidEndEditingNotification, object: nil, queue: .main, using: back),
      center.addObserver(forName: UITextView.textDidEndEditingNotification, object: nil, queue: .main, using: back),
    ]
  }

  private var keysWatch: [NSObjectProtocol] = []

  /// The keys taken again where nothing holds them and the window is the key one: never from a
  /// field being typed in, and on the phone never from under a sheet. After the one letting go has.
  public func takeKeysBack() {
    DispatchQueue.main.async { [weak self] in
      MainActor.assumeIsolated {
        guard let self, let window = self.window, window.isKeyWindow, !self.isFirstResponder, CanvasView.nobodyHoldsKeys() else { return }
        if self.traitCollection.userInterfaceIdiom == .phone, window.rootViewController?.presentedViewController != nil { return }
        self.becomeFirstResponder()
      }
    }
  }

  /// Whether nothing is first responder: an action sent to it finds none.
  static func nobodyHoldsKeys() -> Bool {
    UIResponder.holdingKeys = nil
    UIApplication.shared.sendAction(#selector(UIResponder.drillgramHoldsKeys(_:)), to: nil, from: nil, for: nil)
    return UIResponder.holdingKeys == nil
  }

  /// The undo of the canvas: the session's history (`SessionUndo`), so that the system's Undo and
  /// Redo (the Edit menu, a three-finger swipe) step through it, not the window's own manager.
  public var history: UndoManager?
  public override var undoManager: UndoManager? { history ?? super.undoManager }

  public override var keyCommands: [UIKeyCommand]? {
    var commands: [UIKeyCommand] = []
    if onStep != nil {
      commands += [UIKeyCommand.inputLeftArrow, UIKeyCommand.inputRightArrow].map { input in
        let command = UIKeyCommand(input: input, modifierFlags: [], action: #selector(stepped))
        command.wantsPriorityOverSystemBehavior = true
        return command
      }
    }
    // Shift and an arrow key move the selected cards a step of the grid, as the web's (J174).
    if editing != nil, case .card = selected {
      commands += [UIKeyCommand.inputLeftArrow, UIKeyCommand.inputRightArrow, UIKeyCommand.inputUpArrow, UIKeyCommand.inputDownArrow].map { input in
        let command = UIKeyCommand(title: "Move", action: #selector(nudged), input: input, modifierFlags: .shift)
        command.wantsPriorityOverSystemBehavior = true
        return command
      }
    }
    // ⌘G, which the system's menu takes first for Find Next: asked of the core as any key (J35).
    if onKey != nil {
      let group = UIKeyCommand(input: "g", modifierFlags: .command, action: #selector(keyed))
      group.wantsPriorityOverSystemBehavior = true
      commands.append(group)
    }
    return commands.isEmpty ? nil : commands
  }

  @objc private func keyed(_ command: UIKeyCommand) {
    #if DEBUG
    CanvasView.saw("⌘\(command.input ?? "?") (asked)")
    #endif
    onKey?(Session.KeyPress(key: command.input ?? "", modified: true))
  }

  @objc private func nudged(_ command: UIKeyCommand) {
    #if DEBUG
    CanvasView.saw("⇧\(command.input ?? "?") (moves)")
    #endif
    if let by = Moving.arrowStep(command.input ?? "") { nudge(by: by) }
  }

  @objc private func stepped(_ command: UIKeyCommand) {
    #if DEBUG
    CanvasView.saw("\(command.input ?? "?") (steps)")
    #endif
    onStep?(command.input == UIKeyCommand.inputLeftArrow ? -1 : 1)
  }

  /// The step of a flow being played (J13), as the web plays it: its two cards and its line
  /// brought out, the rest stepped back behind a veil of the canvas's paper (a card at 0.55, as
  /// the web fades it), dots running along its line from where it starts; nil ends the play.
  /// Layers over the tiles: no tile is drawn again.
  public func play(from: String?, to: String?, line: String?, step: Int?) {
    playVeil?.removeFromSuperlayer()
    playDots?.removeFromSuperlayer()
    playVeil = nil
    playDots = nil
    content.played = from.flatMap { from in to.map { to in (Set([from, to]), step ?? 0) } }
    content.updateElements()
    guard let from, let to else { return }
    let shift = CGAffineTransform(translationX: -scene.bounds.minX, y: -scene.bounds.minY)
    let holes = CGMutablePath()
    for id in [from, to] {
      if let card = scene.cards.first(where: { $0.id == id }) { holes.addRoundedRect(in: card.frame.applying(shift).insetBy(dx: -4, dy: -4), cornerWidth: 16, cornerHeight: 16) }
    }
    let route = line.flatMap(scene.route(id:))
    if let route, route.points.count > 1 {
      let line = CGMutablePath()
      line.addLines(between: route.points.map { $0.applying(shift) })
      holes.addPath(line.copy(strokingWithWidth: 16, lineCap: .round, lineJoin: .round, miterLimit: 1))
      if let box = route.labelBox { holes.addRect(box.applying(shift).insetBy(dx: -2, dy: -2)) }
    }
    let veil = CAShapeLayer()
    veil.frame = CGRect(origin: .zero, size: scene.bounds.size)
    veil.path = CGPath(rect: veil.frame, transform: nil).subtracting(holes.normalized())
    veil.fillColor = theme.paper.copy(alpha: 0.45)
    content.layer.addSublayer(veil)
    playVeil = veil
    guard let route, route.points.count > 1 else { return }
    let dots = CAShapeLayer()
    let path = CGMutablePath()
    path.addLines(between: route.points.map { $0.applying(shift) })
    dots.path = path
    dots.fillColor = nil
    dots.strokeColor = theme.ink
    dots.lineCap = .round
    content.layer.addSublayer(dots)
    playDots = dots
    thicken()
    if !UIAccessibility.isReduceMotionEnabled {
      let run = CABasicAnimation(keyPath: "lineDashPhase")
      run.fromValue = dots.lineDashPattern.map { $0.reduce(0) { $0 + $1.doubleValue } } ?? 0
      run.toValue = 0
      run.duration = Motion(reduced: false).flow
      run.repeatCount = .infinity
      dots.add(run, forKey: "flow")
    }
  }

  /// Selects a card and brings it into sight, as the web's search goes to it: where the whole card
  /// is on the screen at a zoom it reads at, it stays there; else the view zooms to it, to 1× at
  /// most, the card in the middle. Moving there unless Reduce Motion is on.
  public func reveal(_ id: String) {
    guard let card = scene.cards.first(where: { $0.id == id }) else { return }
    layoutIfNeeded()
    select(.card(id))
    guard !bounds.contains(onScreen(card.frame)) || scroll.zoomScale < 0.6 else { return }
    fittedAt = nil
    let local = content.local(card.frame)
    let zoom = min(scroll.maximumZoomScale, max(scroll.zoomScale, min(1, bounds.width / (local.width * 3))))
    let size = CGSize(width: bounds.width / zoom, height: bounds.height / zoom)
    scroll.zoom(to: CGRect(x: local.midX - size.width / 2, y: local.midY - size.height / 2, width: size.width, height: size.height), animated: !UIAccessibility.isReduceMotionEnabled)
    if UIAccessibility.isReduceMotionEnabled { thicken() }
  }

  /// Selects a card or a line, or nothing; `telling`: says so to `onSelect`.
  public func select(_ hit: Scene.Hit?, telling: Bool = true) {
    let before = content.state.selected
    content.state.selected = hit
    if hit != before { besides = []; markBesides() }
    content.updateElements()
    showHandles()
    if hit != before {
      updateMinimap()
      mark(hit, motion: Motion(reduced: UIAccessibility.isReduceMotionEnabled))
      if hit != nil { haptic.selectionChanged() }
    }
    if telling { onSelect?(hit) }
  }

  /// The same view after a change (#105, stage 4.4): drawn anew where it stood, at the same zoom,
  /// what is selected kept where the new scene still has it. A view fitted and untouched since is
  /// fitted again, but for the answer that first says the rooms far out: then nothing moves. The
  /// picture of the old one fades over the new while its tiles come.
  public func update(_ new: Scene) {
    // Not fitted yet: the layout fits the new one.
    guard window != nil, bounds.width > 0, scene.bounds.width > 0, fitted else { scene = new; return }
    finishDrill()
    let kept = selected.flatMap { new.has($0) ? $0 : nil }
    let zoom = scroll.zoomScale, offset = scroll.contentOffset, least = scroll.minimumZoomScale
    let held = LiveCanvas.offset(offset, zoom: zoom, from: scene.bounds, to: new.bounds)
    let rooms = new.live?.roomsSaid == true && scene.live?.roomsSaid != true
    let refit = fittedAt != nil && !rooms
    let old = stage.snapshotView(afterScreenUpdates: false)
    scene = new
    if !refit {
      fitted = true
      scroll.minimumZoomScale = min(least, zoom)
      scroll.zoomScale = zoom
      keepRoom()
      centre()
      scroll.contentOffset = held
      // The new tiles at the zoom kept: a line's element 44 points on the screen, not at 1×.
      thicken()
    }
    layoutIfNeeded()
    // Said after this pass: SwiftUI asks for this update, and a state is not to change inside it.
    select(kept, telling: false)
    DispatchQueue.main.async { [weak self] in self?.onSelect?(self?.selected) }
    guard let old, !UIAccessibility.isReduceMotionEnabled else { return }
    old.frame = stage.frame
    old.isUserInteractionEnabled = false
    insertSubview(old, aboveSubview: stage)
    bringSubviewToFront(minimap)
    UIView.animate(withDuration: 0.15, delay: 0.05, options: [.allowUserInteraction]) { old.alpha = 0 } completion: { _ in old.removeFromSuperview() }
  }

  /// Cards let go somewhere else than they land (`Dropped.glides`): each card, drawn as the core
  /// draws it where it lies now, goes there in motion from where the hand let it go, over a patch of
  /// paper where it lands; none with Reduce Motion (`Motion.glide`).
  public struct Glide: Equatable, Sendable {
    public struct Move: Equatable, Sendable {
      public let card: String
      public let from: CGPoint
      public let to: CGPoint
      public init(card: String, from: CGPoint, to: CGPoint) { (self.card, self.from, self.to) = (card, from, to) }
    }
    public let count: Int
    public let moves: [Move]
    public init(count: Int, moves: [Move]) { (self.count, self.moves) = (count, moves) }
  }

  /// Whether the scene shows each card of a glide where it lands: the glide waits for it.
  public func lands(_ glide: Glide) -> Bool {
    glide.moves.allSatisfy { move in card(move.card).map { $0.frame.origin == move.to } ?? true }
  }

  public func glide(_ glide: Glide) {
    let motion = Motion(reduced: UIAccessibility.isReduceMotionEnabled)
    guard motion.glide > 0, scene.live != nil || scene.picture != nil else { return }
    let scale = (window?.screen.scale ?? 2) * scroll.zoomScale
    for move in glide.moves {
      guard let card = card(move.card) else { continue }
      let at = content.local(card.frame), start = content.local(CGRect(origin: move.from, size: card.frame.size))
      let format = UIGraphicsImageRendererFormat()
      format.scale = scale
      let image = UIGraphicsImageRenderer(size: at.size, format: format).image { drawn in
        drawn.cgContext.translateBy(x: -at.minX, y: -at.minY)
        if let live = scene.live {
          // The card's own pieces, in the view's pixels.
          let own = live.pieces(in: card.frame, zoom: Double(scroll.zoomScale)).filter { $0.thing == move.card && $0.of != "line" }.flatMap(\.nodes)
          drawn.cgContext.translateBy(x: -scene.bounds.minX, y: -scene.bounds.minY)
          Painter.paint(own, on: ContextSurface(drawn.cgContext), visible: card.frame, scale: scale, theme: theme, bars: false)
        } else if let picture = scene.picture {
          Painter.paint(picture, on: ContextSurface(drawn.cgContext), visible: at, scale: scale, theme: theme)
        }
      }
      let paper = CALayer()
      paper.frame = at.insetBy(dx: -2, dy: -2)
      paper.backgroundColor = theme.paper
      let ghost = CALayer()
      ghost.contents = image.cgImage
      ghost.contentsScale = scale
      ghost.frame = at
      content.layer.addSublayer(paper)
      content.layer.addSublayer(ghost)
      CATransaction.begin()
      CATransaction.setCompletionBlock { paper.removeFromSuperlayer(); ghost.removeFromSuperlayer() }
      let travel = CABasicAnimation(keyPath: "position")
      travel.fromValue = CGPoint(x: start.midX, y: start.midY)
      travel.toValue = CGPoint(x: at.midX, y: at.midY)
      travel.duration = motion.glide
      travel.timingFunction = CAMediaTimingFunction(name: .easeOut)
      ghost.add(travel, forKey: "glide")
      CATransaction.commit()
    }
  }

  /// Shows another view of the workspace: drills into the card of the box it looks into, or out
  /// of the card the old one looked into, else fades across (`Motion`). A press during it lands.
  public func show(_ new: Scene) {
    viewsShown += 1
    finishDrill()
    let motion = Motion(reduced: UIAccessibility.isReduceMotionEnabled), drill = Motion.Drill(from: scene, to: new)
    guard window != nil, bounds.width > 0, scene.bounds.width > 0 else {
      scene = new
      return
    }
    // The old view as a picture, without its selection: a ring would blur as the picture grows.
    mark(nil, motion: nil)
    guard let old = stage.snapshotView(afterScreenUpdates: true) else {
      scene = new
      return
    }
    var grows = CGAffineTransform.identity, starts = CGAffineTransform.identity
    if motion.zooms, case .into(let card) = drill {
      let place = onScreen(card)
      grows = Motion.zoom(onto: place, in: bounds)
      starts = grows.inverted()
      // A hole where the card is: the new view, shrunk into it, shows through as the card grows.
      let hole = CAShapeLayer()
      let path = CGMutablePath()
      path.addRect(CGRect(origin: .zero, size: bounds.size))
      path.addRoundedRect(in: place.offsetBy(dx: -stage.frame.minX, dy: -stage.frame.minY), cornerWidth: 4, cornerHeight: 4)
      hole.path = path
      hole.fillRule = .evenOdd
      old.layer.mask = hole
    }
    scene = new
    layoutIfNeeded()
    if motion.zooms, case .outOf(let card) = drill {
      starts = Motion.zoom(onto: onScreen(card), in: bounds)
      grows = starts.inverted()
    }
    old.frame = stage.frame
    old.isUserInteractionEnabled = false
    insertSubview(old, aboveSubview: stage)
    bringSubviewToFront(minimap)
    drillingOld = old
    var duration = motion.drill, fade = (from: 0.0, to: 1.0)
    if case .into = drill, motion.zooms { fade = motion.fadeInto }
    if case .outOf = drill, motion.zooms { duration = motion.drillOut; fade = motion.fadeOutOf }
    // The new view's tiles draw first, the picture of the old over them, so that the two move
    // together and nothing fades into an empty canvas; a tenth of a second at most.
    starting = { [weak self] in self?.drill(old: old, starts: starts, grows: grows, duration: duration, fade: fade) }
    content.onDrawn = { [weak self] in
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.016) { MainActor.assumeIsolated { self?.startDrill() } }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in MainActor.assumeIsolated { self?.startDrill() } }
  }

  private func startDrill() {
    guard let go = starting else { return }
    starting = nil
    go()
  }

  /// A second switch, or a new scene, ends the drill under way where it was going.
  private func finishDrill() {
    starting = nil
    stage.layer.removeAnimation(forKey: "drill")
    drillingOld?.removeFromSuperview()
    drillingOld = nil
  }

  private func drill(old: UIView, starts: CGAffineTransform, grows: CGAffineTransform, duration: TimeInterval, fade: (from: Double, to: Double)) {
    // Decelerating, but not so steep at the start that the first frame leaps.
    let curve = CAMediaTimingFunction(controlPoints: 0.25, 0.1, 0.25, 1)
    CATransaction.begin()
    CATransaction.setCompletionBlock { [weak self] in
      old.removeFromSuperview()
      if self?.drillingOld === old { self?.drillingOld = nil }
    }
    if starts != .identity {
      stage.layer.add(zoom(from: starts, to: .identity, duration, curve), forKey: "drill")
      old.layer.add(zoom(from: .identity, to: grows, duration, curve), forKey: "drill")
      old.layer.setAffineTransform(grows)
    }
    let goes = CAKeyframeAnimation(keyPath: "opacity")
    goes.values = [1, 1, 0, 0]
    goes.keyTimes = [0, fade.from, fade.to, 1].map { NSNumber(value: $0) }
    goes.duration = duration
    old.layer.add(goes, forKey: "fade")
    old.layer.opacity = 0
    CATransaction.commit()
  }

  private func zoom(from: CGAffineTransform, to: CGAffineTransform, _ duration: TimeInterval, _ curve: CAMediaTimingFunction) -> CAKeyframeAnimation {
    let move = CAKeyframeAnimation(keyPath: "transform")
    move.values = Motion.path(from: from, to: to, steps: 16).map { NSValue(caTransform3D: CATransform3DMakeAffineTransform($0)) }
    move.duration = duration
    move.timingFunction = curve
    return move
  }

  /// Where a frame of the scene is on this view now.
  private func onScreen(_ frame: CGRect) -> CGRect { content.convert(content.local(frame), to: self) }

  /// What the canvas shows, for the core to put a new card in sight (`Session.addBox`): where the
  /// diagram's origin lies on it, the zoom, and its size, in points.
  public var seen: (camera: Session.Camera, canvas: CGSize) {
    let origin = onScreen(.zero).origin
    return (Session.Camera(x: Double(origin.x), y: Double(origin.y), zoom: Double(scroll.zoomScale)), bounds.size)
  }

  /// The ring around the selected card and the flowing dots on its lines, or the selected line
  /// drawn over in the accent, over the tiles.
  private func mark(_ hit: Scene.Hit?, motion: Motion?) {
    for layer in [ring, flow].compactMap({ $0 }) {
      guard let motion else { layer.removeFromSuperlayer(); continue }
      CATransaction.begin()
      CATransaction.setAnimationDuration(motion.ringOut)
      CATransaction.setCompletionBlock { layer.removeFromSuperlayer() }
      layer.opacity = 0
      CATransaction.commit()
    }
    ring = nil
    flow = nil
    guard let motion, let hit else { return }
    if case .line(let id) = hit, let line = scene.lines.first(where: { $0.id == id }) {
      let over = CAShapeLayer()
      let path = CGMutablePath()
      path.addLines(between: line.points.map { CGPoint(x: $0.x - scene.bounds.minX, y: $0.y - scene.bounds.minY) })
      over.path = path
      over.fillColor = nil
      over.strokeColor = Theme.accent
      over.lineCap = .round
      // Its label stays readable: the overlay has a hole where the label's box is.
      if let box = line.labelBox {
        let hole = CAShapeLayer()
        let shape = CGMutablePath()
        shape.addRect(CGRect(origin: .zero, size: scene.bounds.size))
        shape.addRect(box.offsetBy(dx: -scene.bounds.minX, dy: -scene.bounds.minY))
        hole.path = shape
        hole.fillRule = .evenOdd
        over.mask = hole
      }
      over.frame = CGRect(origin: .zero, size: scene.bounds.size)
      content.layer.addSublayer(over)
      ring = over
      thicken()
      let appear = CABasicAnimation(keyPath: "opacity")
      appear.fromValue = 0.3
      appear.duration = motion.ringIn
      appear.timingFunction = CAMediaTimingFunction(controlPoints: 0.16, 1, 0.3, 1)
      over.add(appear, forKey: "settle")
      return
    }
    guard case .card(let id) = hit, let card = scene.cards.first(where: { $0.id == id }) else { return }
    let frame = content.local(card.frame)
    let outline = CAShapeLayer()
    outline.frame = frame
    outline.path = CGPath(roundedRect: CGRect(origin: .zero, size: frame.size).insetBy(dx: 1, dy: 1), cornerWidth: 14, cornerHeight: 14, transform: nil)
    outline.fillColor = nil
    outline.strokeColor = Theme.accent
    content.layer.addSublayer(outline)
    ring = outline
    thicken()

    let settle = CAMediaTimingFunction(controlPoints: 0.16, 1, 0.3, 1)
    let appear = CABasicAnimation(keyPath: "opacity")
    appear.fromValue = 0.3
    let grow = CABasicAnimation(keyPath: "transform.scale")
    grow.fromValue = motion.ringGrowth
    let both = CAAnimationGroup()
    both.animations = motion.ringGrowth > 1 ? [appear, grow] : [appear]
    both.duration = motion.ringIn
    both.timingFunction = settle
    outline.add(both, forKey: "settle")
  }

  /// Over the tiles (layers of `content` too), under the rings and handles of what is selected.
  private func underMarks(_ layer: CALayer) {
    let all = content.layer.sublayers ?? []
    let lowest = [ring, besideRings, handles].compactMap { $0 }.compactMap { all.firstIndex(of: $0) }.min()
    if let lowest { content.layer.insertSublayer(layer, below: all[lowest]) } else { content.layer.addSublayer(layer) }
  }

  /// A veil of paper over a card faded, as the web fades it to 0.55, and over a line, to 0.35.
  private static let cardPaper = 0.45, linePaper = 0.65

  /// Asks what the cards selected fade, once this pass is over (a new scene says its selection
  /// after it); an answer to an older ask is dropped.
  private func askFocus() {
    guard let focusOf else { return }
    focusAsked += 1
    let asked = focusAsked
    Task { @MainActor [weak self] in
      guard let self, asked == self.focusAsked else { return }
      let focus = await focusOf(self.selectedCards)
      guard asked == self.focusAsked else { return }
      self.show(focus: focus ?? Session.Focus.none)
    }
  }

  /// The core's focus over the tiles, under the rings: veils over what fades, but a card the
  /// picture draws pale already; the dots of the lines that flow, running from source to target
  /// unless Reduce Motion is on or many flow.
  private func show(focus: Session.Focus) {
    for layer in [cardVeil, lineVeil, flow].compactMap({ $0 }) { layer.removeFromSuperlayer() }
    (cardVeil, lineVeil, flow) = (nil, nil, nil)
    let shift = CGAffineTransform(translationX: -scene.bounds.minX, y: -scene.bounds.minY)
    let around = { (card: Scene.Card) in card.frame.applying(shift).insetBy(dx: -4, dy: -4) }
    let (faded, edges, flowing) = (Set(focus.cards), Set(focus.edges), Set(focus.flowing))
    let cards = CGMutablePath(), lines = CGMutablePath(), clear = CGMutablePath(), dots = CGMutablePath()
    for card in scene.cards {
      clear.addRoundedRect(in: around(card), cornerWidth: 16, cornerHeight: 16)
      if faded.contains(card.id), !card.faded { cards.addRoundedRect(in: around(card), cornerWidth: 16, cornerHeight: 16) }
    }
    for line in scene.lines where line.points.count > 1 && (edges.contains(line.id) || flowing.contains(line.id)) {
      let route = CGMutablePath()
      route.addLines(between: line.points.map { $0.applying(shift) })
      let room = route.copy(strokingWithWidth: 12, lineCap: .round, lineJoin: .round, miterLimit: 1)
      let label = line.labelBox?.applying(shift).insetBy(dx: -2, dy: -2)
      if edges.contains(line.id) {
        lines.addPath(room)
        if let label { lines.addRect(label) }
      } else {
        clear.addPath(room)
        if let label { clear.addRect(label) }
        dots.addPath(route)
      }
    }
    for (path, paper) in [(cards as CGPath, Self.cardPaper), (lines.normalized().subtracting(clear.normalized()), Self.linePaper)] where !path.isEmpty {
      let veil = CAShapeLayer()
      veil.frame = CGRect(origin: .zero, size: scene.bounds.size)
      veil.path = path
      veil.fillColor = theme.paper.copy(alpha: paper)
      underMarks(veil)
      if paper == Self.cardPaper { cardVeil = veil } else { lineVeil = veil }
    }
    guard !dots.isEmpty else { return }
    let shape = CAShapeLayer()
    shape.path = dots
    shape.fillColor = nil
    shape.strokeColor = theme.ink
    shape.lineCap = .round
    underMarks(shape)
    flow = shape
    thicken()
    guard Motion(reduced: UIAccessibility.isReduceMotionEnabled).flows, flowing.count <= Motion.manyFlowing else { return }
    // From the source to the target, as the web's (`connection-flow` in main.css).
    let run = CABasicAnimation(keyPath: "lineDashPhase")
    run.fromValue = shape.lineDashPattern.map { $0.reduce(0) { $0 + $1.doubleValue } } ?? 0
    run.toValue = 0
    run.duration = Motion(reduced: false).flow
    run.repeatCount = .infinity
    shape.add(run, forKey: "flow")
  }

  /// The ring and the dots no thinner on the screen than at 1×, wherever the zoom stands; drawn
  /// sharp at the zoom they are shown at.
  private func thicken() {
    let zoom = max(scroll.zoomScale, 0.01), sharp = (window?.screen.scale ?? 2) * max(1, zoom)
    content.zoom = zoom
    ring?.lineWidth = max(3, 2 / zoom)
    ring?.contentsScale = sharp
    for dots in [flow, playDots].compactMap({ $0 }) {
      let width = max(3, 3 / zoom)
      dots.lineWidth = width
      dots.lineDashPattern = [NSNumber(value: Double(width) / 30), NSNumber(value: Double(width) * 4)]
      dots.contentsScale = sharp
    }
  }
}

/// The content of the scroll view: the scene's bounds at zoom 1, drawn in tiles.
final class Tiles: UIView {
  /// `screen`: the screen's pixels to a point, for the zoom a tile is drawn at.
  struct State: Sendable { var scene: Scene; var selected: Scene.Hit?; var theme: Theme; var screen: CGFloat = 2 }

  /// Called once, on the main thread, after the next tile is shown.
  var onDrawn: (() -> Void)?

  // The tiles are drawn off the main thread from a snapshot of this, shown on it (`TileKeeper`).
  nonisolated private let lock = NSLock()
  nonisolated(unsafe) private var current = State(scene: Scene(workspace: try! .empty(), view: "", faces: nil), selected: nil, theme: .light)
  private lazy var keeper: TileKeeper<State> = {
    let keeper = TileKeeper(host: layer, painting: state) { state, rect, scale in Tiles.render(state, rect: rect, scale: scale) }
    keeper.onShown = { [weak self] _, _ in
      guard let told = self?.onDrawn else { return }
      self?.onDrawn = nil
      told()
    }
    return keeper
  }()
  private var elements: [Scene.Hit: UIAccessibilityElement] = [:]
  /// The cards of the step of a flow being played, and its number.
  var played: (cards: Set<String>, step: Int)?
  /// VoiceOver's actions on a card (moving and resizing), and the cards selected beside the one.
  var actions: ((String) -> [UIAccessibilityCustomAction])?
  var besides: Set<String> = []

  /// Read on the threads that draw tiles, set on the main thread.
  nonisolated var state: State {
    get { lock.lock(); defer { lock.unlock() }; return current }
    set { lock.lock(); current = newValue; lock.unlock() }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    NotificationCenter.default.addObserver(self, selector: #selector(memoryWarning), name: UIApplication.didReceiveMemoryWarningNotification, object: nil)
  }

  @objc private func memoryWarning() { keeper.trim() }

  /// What is in sight of the scroll view, in this view's points, at its zoom.
  func show(visible: CGRect, zoom: CGFloat, zooming: Bool) {
    keeper.show(visible: visible, size: bounds.size, zoom: zoom, screen: state.screen, zooming: zooming)
  }

  /// The tiles drawn anew (another theme): the old ones shown until the new are there.
  func redraw() { keeper.redraw(state) }

  required init?(coder: NSCoder) { fatalError("made in code") }

  func local(_ r: CGRect) -> CGRect { r.offsetBy(dx: -state.scene.bounds.minX, dy: -state.scene.bounds.minY) }

  /// A tile: the room `rect` of this view at `scale` pixels to a point, drawn into an image of its
  /// own off the main thread, from the snapshot `now`.
  nonisolated static func render(_ now: State, rect: CGRect, scale: CGFloat) -> TileKeeper<State>.Drawn? {
    let side = Int((rect.width * scale).rounded())
    guard side > 0, let ctx = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0,
                                        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    // As a view's drawing has it: y down, the tile's room at its place.
    ctx.translateBy(x: 0, y: CGFloat(side))
    ctx.scaleBy(x: scale, y: -scale)
    ctx.translateBy(x: -rect.minX, y: -rect.minY)
    paint(now, in: ctx, rect: rect)
    return ctx.makeImage().map { TileKeeper<State>.Drawn(image: $0) }
  }

  nonisolated static func paint(_ now: State, in ctx: CGContext, rect: CGRect) {
    ctx.setFillColor(now.theme.paper); ctx.fill(rect)
    // The tiles' units are the picture's. The selection is on layers of its own
    // (CanvasView.mark): a tap redraws no tile.
    // The live picture is in the view's pixels: the tile's room there, the context moved to it.
    if let live = now.scene.live {
      let bounds = now.scene.bounds, area = rect.offsetBy(dx: bounds.minX, dy: bounds.minY)
      ctx.saveGState()
      ctx.translateBy(x: -bounds.minX, y: -bounds.minY)
      // At the level of detail of the tile's zoom, as the core draws it there: no bars of the painter's.
      let zoom = Double(ctx.ctm.a / max(now.screen, 1))
      Painter.paint(live.nodes(in: area, zoom: zoom), on: ContextSurface(ctx), visible: area, scale: ctx.ctm.a, theme: now.theme, bars: false)
      ctx.restoreGState()
    } else if let picture = now.scene.picture {
      Painter.paint(picture, on: ContextSurface(ctx), visible: rect, scale: ctx.ctm.a, theme: now.theme)
    }
  }

  func makeElements() {
    elements = [:]
    let scene = state.scene
    // The frames of the groups first, as VoiceOver reads a frame before what stands in it (J52).
    let frames = scene.frames.map { frame in
      let element = UIAccessibilityElement(accessibilityContainer: self)
      element.accessibilityIdentifier = "frame: \(frame.name)"
      element.accessibilityLabel = "\(frame.name), frame"
      element.accessibilityFrameInContainerSpace = local(frame.box)
      return element
    }
    let cards = scene.cards.map { card in
      let element = CardElement(accessibilityContainer: self)
      element.read = { card.text }
      element.accessibilityIdentifier = "card: \(card.name)"
      element.accessibilityLabel = ([card.name, card.type] + [card.badge].compactMap { $0 }).filter { !$0.isEmpty }.joined(separator: ", ")
      element.accessibilityFrameInContainerSpace = local(card.frame)
      elements[.card(card.id)] = element
      return element
    }
    // After the cards; the frame holds the line widened by a tap's slop, its middle on the line where no card is.
    lineFrames = [:]
    let lines = scene.lines.map { line in
      let element = UIAccessibilityElement(accessibilityContainer: self)
      element.accessibilityIdentifier = "line: \(scene.name(of: line))"
      element.accessibilityLabel = scene.said(of: line)
      lineFrames[line.id] = (local(scene.frame(of: line, slop: 8)), local(CGRect(origin: scene.spot(of: line), size: .zero)).origin)
      elements[.line(line.id)] = element
      return element
    }
    // The messages and state changes of a sequence or a timing diagram, by the words the live
    // picture gives them ("Customer to Web Shop: placeOrder()"), as the web's are read; a hand drags
    // them while the workspace may be changed (J107, J115).
    let items = (scene.live?.pieces ?? []).filter { $0.of == "message" || $0.of == "stateChange" }.compactMap { piece -> UIAccessibilityElement? in
      guard let name = piece.name else { return nil }
      let element = UIAccessibilityElement(accessibilityContainer: self)
      element.accessibilityIdentifier = "\(piece.of == "message" ? "message" : "state change"): \(name)"
      element.accessibilityLabel = name
      element.accessibilityFrameInContainerSpace = local(piece.rect ?? piece.box)
      return element
    }
    accessibilityElements = frames + cards + lines + items
    sizeLines()
    updateElements()
  }

  /// Each line's box and its spot on it, in the tiles' units.
  private var lineFrames: [String: (box: CGRect, spot: CGPoint)] = [:]

  /// The zoom the tiles are shown at: a line's element is at least 44 points either way on the
  /// screen there, round its spot, as Apple's least hit area; a straight line's own box is thin.
  var zoom: CGFloat = 1 { didSet { if zoom != oldValue { sizeLines() } } }

  private func sizeLines() {
    let least = 44 / max(zoom, 0.01)
    for (id, frame) in lineFrames {
      let square = CGRect(x: frame.spot.x - least / 2, y: frame.spot.y - least / 2, width: least, height: least)
      elements[.line(id)]?.accessibilityFrameInContainerSpace = frame.box.union(square)
    }
  }

  func updateElements() {
    let selected = state.selected
    for (id, element) in elements {
      let chosen = id == selected || { if case .card(let card) = id { besides.contains(card) } else { false } }()
      element.accessibilityTraits = chosen ? [.button, .selected] : .button
      if case .card(let card) = id {
        // Where it is in a flow played, else its text as the canvas reads it (`CardElement`).
        (element as? CardElement)?.step = played.flatMap { $0.cards.contains(card) ? "In step \($0.step)" : nil }
        element.accessibilityCustomActions = actions?(card) ?? []
      }
    }
  }
}
extension UIResponder {
  static weak var holdingKeys: UIResponder?
  /// Sent to the first responder by `sendAction(_:to: nil, …)`: it says who holds the keys.
  @objc func drillgramHoldsKeys(_ sender: Any?) { UIResponder.holdingKeys = self }
}

/// A card for VoiceOver: its value its step in a flow played, else its text as the canvas reads it,
/// read only when asked for, not for every card each time the elements change.
final class CardElement: UIAccessibilityElement {
  var step: String?
  var read: (() -> String?)?
  override var accessibilityValue: String? {
    get { step ?? read?() }
    set {}
  }
}

/// The minimap (J45): the scene's cards as grey boxes, the selected one in the primary colour,
/// the frame of an opened box dashed, the part on screen left clear in a veil. Its picture is
/// drawn once a scene, in the scene's units; the part on screen moves it and its veil only. A tap
/// in it brings the view's middle there, a drag carries the part on screen along.
final class MinimapView: UIView {
  var onMove: ((CGPoint, Bool) -> Void)?
  private let world = CALayer()
  private let cards = CAShapeLayer()
  private let chosen = CAShapeLayer()
  private let box = CAShapeLayer()
  private let veil = CAShapeLayer()
  private var scene: Scene?
  private var place = CGAffineTransform.identity
  private var viewport = CGRect.zero
  /// While a drag goes on: where it began, in the scene and on the minimap, at the minimap's scale then.
  private var dragged: (centre: CGPoint, at: CGPoint, place: CGAffineTransform)?
  private var theme = Theme.light

  override init(frame: CGRect) {
    super.init(frame: frame)
    isHidden = true
    clipsToBounds = true
    layer.cornerRadius = 12
    layer.borderWidth = 1
    world.anchorPoint = .zero
    for shape in [cards, chosen, box] { world.addSublayer(shape) }
    box.lineDashPattern = [3, 2]
    layer.addSublayer(world)
    veil.fillRule = .evenOdd
    layer.addSublayer(veil)
    isAccessibilityElement = true
    accessibilityLabel = "Minimap"
    accessibilityHint = "Drag to move the view."
    accessibilityIdentifier = "Minimap"
    accessibilityTraits = .allowsDirectInteraction
    addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
    addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(panned)))
    paint(in: theme)
  }

  required init?(coder: NSCoder) { fatalError("made in code") }

  /// The cards of another scene, drawn once.
  func show(_ scene: Scene) {
    self.scene = scene
    let path = CGMutablePath()
    for card in scene.cards { path.addRoundedRect(in: card.frame, cornerWidth: 12, cornerHeight: 12) }
    without { cards.path = path; box.path = scene.frame.map { CGPath(roundedRect: $0, cornerWidth: 24, cornerHeight: 24, transform: nil) } }
  }

  /// The colours of the web's minimap (`.canvas-minimap` in main.css) in a theme.
  func paint(in theme: Theme) {
    self.theme = theme
    let popover = theme.colour(of: .token("popover"))!, foreground = theme.colour(of: .token("foreground"))!, muted = theme.colour(of: .token("muted-foreground"))!
    without {
      backgroundColor = UIColor(cgColor: popover)
      layer.borderColor = theme.colour(of: .token("border"))
      layer.shadowOpacity = 0
      cards.fillColor = MinimapView.mix(muted, 0.4, popover)
      chosen.fillColor = theme.colour(of: .token("primary"))
      box.fillColor = foreground.copy(alpha: 0.05)
      box.strokeColor = muted.copy(alpha: 0.7)
      veil.fillColor = foreground.copy(alpha: 0.09)
      veil.strokeColor = foreground.copy(alpha: 0.3)
    }
  }

  /// The part on screen and what is selected: the picture placed so that both are in it, the veil
  /// round the part on screen.
  func mark(_ visible: CGRect, selected: Scene.Hit?) {
    guard let scene else { return }
    viewport = visible
    let all = scene.cards.reduce(CGRect.null) { $0.union($1.frame) }
    let place = Minimap.transform(Minimap.viewBox(cards: all, viewport: visible), into: bounds.size)
    self.place = place
    let scale = place.a
    without {
      world.setAffineTransform(place)
      box.lineWidth = 1 / max(scale, 0.0001)
      if case .card(let id) = selected, let card = scene.cards.first(where: { $0.id == id }) {
        chosen.path = CGPath(roundedRect: card.frame, cornerWidth: 12, cornerHeight: 12, transform: nil)
      } else {
        chosen.path = nil
      }
      let path = CGMutablePath()
      path.addRect(bounds)
      path.addRect(visible.applying(place))
      veil.path = path
      veil.lineWidth = 1
    }
  }

  /// A tap on the canvas, whatever it selects: the phone's inspector put away comes back.
  public var onTap: (() -> Void)?

  @objc private func tapped(_ tap: UITapGestureRecognizer) {
    onTap?()
    onMove?(tap.location(in: self).applying(place.inverted()), true)
  }

  @objc private func panned(_ pan: UIPanGestureRecognizer) {
    let at = pan.location(in: self)
    switch pan.state {
    case .began: dragged = (CGPoint(x: viewport.midX, y: viewport.midY), at, place)
    case .changed:
      guard let dragged else { return }
      let scale = max(dragged.place.a, 0.0001)
      onMove?(CGPoint(x: dragged.centre.x + (at.x - dragged.at.x) / scale, y: dragged.centre.y + (at.y - dragged.at.y) / scale), false)
    default: dragged = nil
    }
  }

  private func without(_ change: () -> Void) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    change()
    CATransaction.commit()
  }

  /// `color-mix(in srgb, a part, b)`.
  static func mix(_ a: CGColor, _ part: CGFloat, _ b: CGColor) -> CGColor {
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let x = a.converted(to: space, intent: .defaultIntent, options: nil)?.components ?? [0, 0, 0, 1]
    let y = b.converted(to: space, intent: .defaultIntent, options: nil)?.components ?? [1, 1, 1, 1]
    // A part at a time: as one expression it took 0.4 s to type-check.
    var mixed: [CGFloat] = []
    for channel in 0..<3 {
      let ours: CGFloat = x[channel] * part, theirs: CGFloat = y[channel] * (1 - part)
      mixed.append(ours + theirs)
    }
    mixed.append(1)
    return CGColor(colorSpace: space, components: mixed)!
  }
}
#endif

#if canImport(UIKit)
extension CanvasView {
  /// The cards selected, the one first.
  var selectedCards: [String] {
    guard case .card(let first) = selected else { return [] }
    return [first] + besides.filter { $0 != first }
  }

  private func card(_ id: String) -> Scene.Card? { scene.cards.first { $0.id == id } }

  /// A point of the canvas in the scene's units.
  private func inScene(_ point: CGPoint) -> CGPoint { CGPoint(x: point.x + scene.bounds.minX, y: point.y + scene.bounds.minY) }

  /// The reach of a handle round its corner, in the scene's units: 22 points on the screen.
  private var reach: CGFloat { 22 / max(scroll.zoomScale, 0.01) }

  public override func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
    guard recognizer === movingRecognizer, let pan = recognizer as? UIPanGestureRecognizer else { return true }
    guard editing != nil else { return false }
    // Where the finger went down: the pan begins some points after.
    let at = inScene(downAt ?? pan.location(in: content))
    let chosen = selectedCards
    // The line's handle on the one card selected, where the core put it: a line, not a move.
    // It reaches as a corner's handle does, never more than a quarter of the card.
    if chosen.count == 1, let handle = lineHandle, handle.card == chosen[0], editing?.lineHeld != nil,
       hypot(at.x - handle.at.x, at.y - handle.at.y) <= min(reach, min(handle.frame.width, handle.frame.height) / 4) {
      dragging = .line(handle.card)
      lineHandleLayer?.isHidden = true
      (lineLeft, lineFrom) = (false, handle.at)
      return true
    }
    // A handle reaches 22 points round its corner, never more than a quarter of the card: on a
    // card small on the screen a drag in it moves it.
    if chosen.count == 1, let one = card(chosen[0]), let corner = Moving.corner(at: at, of: one.frame, reach: min(reach, min(one.frame.width, one.frame.height) / 4)) {
      dragging = .pull(one.id, corner)
      return true
    }
    // A message or a state change the core says the finger went down on: dragged along its rows or
    // its time, while the workspace may be changed.
    if case .answered(let answer) = down, let taken = answer?.hit, let thing = taken.thing, ["message", "stateChange"].contains(taken.of), editing?.itemHeld != nil {
      dragging = .item(Session.Item(type: taken.of, id: thing))
      return true
    }
    // The card the core says the finger went down on; until it has answered, the card on top there.
    let under: String? = switch down {
    case .answered(let answer): if case .card(let id)? = answer.flatMap(scene.taken) { id } else { nil }
    case .asking: scene.card(at: at)
    }
    guard let id = under, !Moving.moved(by: id, selected: chosen).isEmpty else { return false }
    dragging = .move(id, Moving.moved(by: id, selected: chosen))
    return true
  }

  public func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    if recognizer === besideTap { return !content.bounds.contains(touch.location(in: content)) }
    finger = touch.type == .direct
    fingerDown = touch.timestamp
    if recognizer === movingRecognizer {
      downAt = touch.location(in: content)
      draggedThisTouch = false
      // Asked at once: by the time the finger has moved far enough to drag, the answer is in.
      downs += 1
      down = .asking
      if let press {
        let asked = downs, at = inScene(downAt!), zoom = Double(scroll.zoomScale), finger = self.finger
        Task { @MainActor [weak self] in
          let answer = await press(at, zoom, finger)
          if let self, self.downs == asked { self.down = .answered(answer) }
        }
      }
    }
    return true
  }

  @objc func dragged(_ pan: UIPanGestureRecognizer) {
    guard let drag = dragging else { return }
    // From where the finger went down: the pan's own translation leaves out the way before it began.
    let now = pan.location(in: content), from = downAt ?? now
    let shift = CGSize(width: now.x - from.x, height: now.y - from.y)
    switch pan.state {
    case .began:
      draggedThisTouch = true
      show(drag, by: shift)
    case .changed:
      show(drag, by: shift)
    case .ended:
      clearDrag()
      dragging = nil
      finish(drag, by: shift)
    default:
      clearDrag()
      dragging = nil
    }
  }

  /// A drag shown at once, while the hand moves: outlines and lines on layers of their own, no tile
  /// drawn again; then where the core holds the cards, with its guides, gaps and frames.
  private func show(_ drag: Drag, by: CGSize) {
    let local = CGAffineTransform(translationX: -scene.bounds.minX, y: -scene.bounds.minY)
    let outline = dragOutline ?? layer(dashed: false)
    dragOutline = outline
    switch drag {
    case .move(let lead, let ids):
      // At once: the hand's own way until the core answers, then the core's (`DragFollow`).
      var now = following ?? DragFollow(cards: ids)
      now.moved(by: by)
      following = now
      draw(now, lead: lead)
      if let down = downAt { askHeld(lead, ids, from: inScene(down), to: inScene(CGPoint(x: down.x + by.width, y: down.y + by.height))) }
    case .pull(let id, let corner):
      if let one = card(id) { outline.path = CGPath(roundedRect: Moving.pulled(one.frame, corner: corner, by: by).applying(local), cornerWidth: 8, cornerHeight: 8, transform: nil) }
      handles?.isHidden = true
    case .item(let item):
      if let down = downAt { askItem(item, from: inScene(down), to: inScene(CGPoint(x: down.x + by.width, y: down.y + by.height))) }
    case .line(let card):
      guard let down = downAt else { return }
      let hand = CGPoint(x: down.x + by.width, y: down.y + by.height)
      // At once: from the handle to the finger; then as the core answers.
      drawLine(from: lineFrom ?? inScene(down), to: inScene(hand), over: nil)
      askLine(card, to: inScene(hand))
      pushAtEdge(content.convert(hand, to: self))
    }
  }

  /// The line from `from` to `to`, and the ring round the card that would take it, in the scene's units.
  private func drawLine(from: CGPoint, to: CGPoint, over: String?) {
    let local = CGAffineTransform(translationX: -scene.bounds.minX, y: -scene.bounds.minY)
    let line = lineLayer ?? layer(dashed: false)
    lineLayer = line
    line.fillColor = nil
    let path = CGMutablePath()
    path.move(to: from.applying(local))
    path.addLine(to: to.applying(local))
    line.path = path
    let ring = lineRing ?? layer(dashed: false)
    lineRing = ring
    ring.fillColor = nil
    ring.path = over.flatMap(card).map { CGPath(roundedRect: $0.frame.insetBy(dx: -6, dy: -6).applying(local), cornerWidth: 12, cornerHeight: 12, transform: nil) }
  }

  /// What the core says of the line with the hand at `to`, one ask at a time, the newest next.
  private func askLine(_ card: String, to: CGPoint) {
    guard let held = editing?.lineHeld else { return }
    if lineAsking { lineNext = (card, to); return }
    lineAsking = true
    let left = lineLeft
    Task { @MainActor in
      let answer = await held(card, to, left)
      lineAsking = false
      if case .line(let now)? = dragging, now == card, let answer {
        lineLeft = answer.left
        lineFrom = answer.from.cg
        drawLine(from: answer.from.cg, to: answer.to.cg, over: answer.makes == nil ? nil : answer.over)
      }
      if let next = lineNext { lineNext = nil; askLine(next.0, to: next.1) }
    }
  }

  /// Within 40 points of the canvas's edge the view goes along, faster nearer it, until the line
  /// is let go or the hand leaves the edge.
  private func pushAtEdge(_ hand: CGPoint) {
    let edge: CGFloat = 40
    func push(_ at: CGFloat, _ size: CGFloat) -> CGFloat {
      at < edge ? -(edge - at) / 4 : at > size - edge ? (at - (size - edge)) / 4 : 0
    }
    edgePush = CGVector(dx: push(hand.x, bounds.width), dy: push(hand.y, bounds.height))
    if edgePush == .zero { edgeLink?.invalidate(); edgeLink = nil; return }
    guard edgeLink == nil else { return }
    let link = CADisplayLink(target: self, selector: #selector(pushed))
    link.add(to: .main, forMode: .common)
    edgeLink = link
  }

  @objc private func pushed() {
    guard case .line? = dragging, let pan = movingRecognizer else { edgeLink?.invalidate(); edgeLink = nil; return }
    let inset = scroll.adjustedContentInset
    let offset = Moving.pushed(scroll.contentOffset, by: edgePush, content: scroll.contentSize, view: scroll.bounds.size,
                               insets: (inset.top, inset.left, inset.bottom, inset.right))
    // At the canvas's end it stands, the hand still at the edge.
    guard offset != scroll.contentOffset else { return }
    scroll.contentOffset = offset
    // The finger stands still on the screen while the canvas goes under it.
    if let down = downAt {
      let now = pan.location(in: content)
      if case .line(let card)? = dragging { show(.line(card), by: CGSize(width: now.x - down.x, height: now.y - down.y)) }
    }
  }

  /// Escape with a line in the hand calls it off (J194).
  public func callOffLine() -> Bool {
    guard case .line? = dragging, let pan = movingRecognizer else { return false }
    pan.isEnabled = false
    pan.isEnabled = true
    return true
  }

  /// Where the core shows the item in the hand, one ask at a time, the newest next: its pieces as
  /// far as it says, over a veil where it stands.
  private func askItem(_ item: Session.Item, from: CGPoint, to: CGPoint) {
    guard let held = editing?.itemHeld else { return }
    if itemAsking { itemNext = (item, from, to); return }
    itemAsking = true
    Task { @MainActor in
      let answer = await held(item, from, to)
      itemAsking = false
      if case .item(let now)? = dragging, now == item, let answer { paint(item, by: CGSize(width: answer.by.x, height: answer.by.y)) }
      if let next = itemNext { itemNext = nil; askItem(next.0, from: next.1, to: next.2) }
    }
  }

  /// The pieces of an item as far as the core shows it from where it stands.
  private func paint(_ item: Session.Item, by: CGSize) {
    guard let live = scene.live else { return }
    let own = live.pieces(in: .infinite, zoom: Double(scroll.zoomScale)).filter { $0.thing == item.id && $0.of == item.type }
    guard !own.isEmpty else { return }
    let was = own.reduce(CGRect.null) { $0.union($1.box) }
    let room = was.union(was.offsetBy(dx: by.width, dy: by.height)).insetBy(dx: -4, dy: -4)
    let view = heldView ?? HeldView()
    heldView = view
    if view.superview !== content { content.addSubview(view) }
    view.frame = room.offsetBy(dx: -scene.bounds.minX, dy: -scene.bounds.minY)
    view.contentScaleFactor = min(max(traitCollection.displayScale * scroll.zoomScale, 1), 3)
    view.show(HeldView.Drawn(veils: own.map(\.box), moved: own.map { ($0.nodes, by) }, put: []), from: room.origin, theme: theme)
  }

  /// The lines of the moved cards following them, `by` as far as the cards went.
  private func follow(_ ids: [String], by: CGSize) {
    let local = CGAffineTransform(translationX: -scene.bounds.minX, y: -scene.bounds.minY)
    let lines = dragLines ?? layer(dashed: true)
    dragLines = lines
    let path = CGMutablePath()
    for (from, to) in Moving.following(scene.lines, cards: scene.cards, moved: Set(ids), by: by) {
      path.move(to: from.applying(local))
      path.addLine(to: to.applying(local))
    }
    lines.path = path
  }

  /// What the drag shows drawn (`DragFollow`): the cards where the hand or the core has them, the
  /// lines following, and of the core's answer the landing, the card a note would stick on, the
  /// guides and gaps, the frames; none of those while the hand has the cards.
  private func draw(_ shown: DragFollow, lead: String) {
    let local = CGAffineTransform(translationX: -scene.bounds.minX, y: -scene.bounds.minY)
    let picture = shown.picture(cards: Dictionary(scene.cards.map { ($0.id, $0.frame) }, uniquingKeysWith: { a, _ in a }))
    let outlines = CGMutablePath()
    for box in picture.outlines { outlines.addRoundedRect(in: box.applying(local), cornerWidth: 8, cornerHeight: 8) }
    if let over = picture.over { outlines.addRoundedRect(in: over.insetBy(dx: -6, dy: -6).applying(local), cornerWidth: 12, cornerHeight: 12) }
    dragOutline?.path = outlines
    if let by = shown.offset(of: lead, from: card(lead)?.frame) { follow(shown.cards, by: by) }
    let ghost = landing ?? layer(dashed: true)
    landing = ghost
    ghost.fillColor = nil
    ghost.path = picture.landing.map { CGPath(roundedRect: $0.applying(local), cornerWidth: 8, cornerHeight: 8, transform: nil) }
    let guides = dragGuides ?? layer(dashed: false)
    dragGuides = guides
    guides.fillColor = nil
    let lines = CGMutablePath()
    // A gap is drawn with a tick at each end, as the web marks one.
    let tick = 6 / max(scroll.zoomScale, 0.01)
    for (a, b) in picture.guides { lines.move(to: a.applying(local)); lines.addLine(to: b.applying(local)) }
    for (a, b) in picture.gaps {
      lines.move(to: a.applying(local)); lines.addLine(to: b.applying(local))
      let across = a.x == b.x ? CGSize(width: tick, height: 0) : CGSize(width: 0, height: tick)
      for end in [a, b] {
        lines.move(to: CGPoint(x: end.x - across.width, y: end.y - across.height).applying(local))
        lines.addLine(to: CGPoint(x: end.x + across.width, y: end.y + across.height).applying(local))
      }
    }
    guides.path = lines
    let frames = dragFrames ?? layer(dashed: true)
    dragFrames = frames
    frames.fillColor = nil
    let boxes = CGMutablePath()
    for box in picture.frames { boxes.addRoundedRect(in: box.applying(local), cornerWidth: 8, cornerHeight: 8) }
    frames.path = boxes
  }

  private func layer(dashed: Bool) -> CAShapeLayer {
    let shape = CAShapeLayer()
    shape.frame = CGRect(origin: .zero, size: scene.bounds.size)
    shape.strokeColor = Theme.accent
    shape.fillColor = dashed ? nil : Theme.accent.copy(alpha: 0.08)
    shape.lineWidth = 2 / max(scroll.zoomScale, 0.01)
    if dashed { shape.lineDashPattern = [6, 4].map { NSNumber(value: Double($0) / Double(max(scroll.zoomScale, 0.01))) } }
    content.layer.addSublayer(shape)
    return shape
  }

  /// What the cards held show, asked of the core one step at a time: the newest place asked for next.
  private func askHeld(_ lead: String, _ ids: [String], from: CGPoint, to: CGPoint) {
    guard let held = editing?.held else { return }
    if asking { askNext = (lead, ids, from, to); return }
    asking = true
    let selected = selectedCards
    Task { @MainActor in
      let answer = await held(lead, selected, from, to)
      asking = false
      // None (the card stays put, the call failed) gives the cards back to the hand.
      if case .move(let now, let moving)? = dragging, now == lead, moving == ids, var follow = following {
        follow.answered(answer)
        following = follow
        draw(follow, lead: lead)
        if let answer { askPicture(answer.cards) }
      }
      if let next = askNext { askNext = nil; askHeld(next.lead, next.cards, from: next.from, to: next.to) }
    }
  }

  /// The held picture for the cards where the core has them, one ask at a time, the newest next.
  private func askPicture(_ cards: [Session.Held.Card]) {
    guard let picture = editing?.picture, scene.live != nil else { return }
    if painting { paintNext = cards; return }
    painting = true
    let zoom = Double(scroll.zoomScale)
    Task { @MainActor in
      let answer = await picture(cards, zoom)
      painting = false
      if case .move? = dragging, let answer { paint(answer) }
      if let next = paintNext { paintNext = nil; askPicture(next) }
    }
  }

  /// The held picture over the tiles: what stood where the cards and their lines were dimmed under
  /// a veil of paper, the cards as far as the hand went, the lines laid anew. The outlines and the
  /// straight lines of the hand's own way (`DragFollow`) go.
  private func paint(_ held: Session.HeldPicture) {
    guard let live = scene.live else { return }
    let zoom = Double(scroll.zoomScale), near = LiveCanvas.level(at: zoom) == .near
    if piecesById?.of != ObjectIdentifier(live) || piecesById?.near != near {
      let level = (near ? live.near ?? live.far : live.far ?? live.near) ?? []
      piecesById = (ObjectIdentifier(live), near, Dictionary(level.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a }))
    }
    let pieces = piecesById!.pieces
    var drawn = HeldView.Drawn(veils: held.moved.map(\.box) + held.gone.map(\.was), moved: [], put: held.pieces.map(\.nodes))
    var room = drawn.veils.reduce(CGRect.null) { $0.union($1) }
    for one in held.moved {
      guard let piece = pieces[one.id] else { continue }
      drawn.moved.append((piece.nodes, one.by))
      room = room.union(one.box.offsetBy(dx: one.by.width, dy: one.by.height))
    }
    for piece in held.pieces { room = room.union(piece.box) }
    guard !room.isNull else { return }
    room = room.insetBy(dx: -4, dy: -4)
    let view = heldView ?? HeldView()
    heldView = view
    if view.superview !== content { content.addSubview(view) }
    view.frame = room.offsetBy(dx: -scene.bounds.minX, dy: -scene.bounds.minY)
    view.contentScaleFactor = min(max(traitCollection.displayScale * scroll.zoomScale, 1), 3)
    view.show(drawn, from: room.origin, theme: theme)
    dragOutline?.path = nil
    dragLines?.path = nil
  }

  private func finish(_ drag: Drag, by: CGSize) {
    guard let editing, abs(by.width) + abs(by.height) > 0.5 else { showHandles(); return }
    switch drag {
    case .move(let lead, _):
      guard let down = downAt else { showHandles(); return }
      editing.drop(lead, selectedCards, inScene(down), inScene(CGPoint(x: down.x + by.width, y: down.y + by.height)))
    case .pull(let id, let corner):
      if let one = card(id) { editing.pull(id, Moving.pulled(one.frame, corner: corner, by: by)) }
    case .item(let item):
      guard let down = downAt else { return }
      editing.itemDropped?(item, inScene(down), inScene(CGPoint(x: down.x + by.width, y: down.y + by.height)))
    case .line(let card):
      guard let down = downAt else { return }
      editing.lineDropped?(card, inScene(CGPoint(x: down.x + by.width, y: down.y + by.height)), lineLeft)
    }
  }

  func clearDrag() {
    for shape in [dragOutline, dragLines, landing, dragGuides, dragFrames, lineLayer, lineRing] { shape?.removeFromSuperlayer() }
    (dragOutline, dragLines, landing, dragGuides, dragFrames) = (nil, nil, nil, nil, nil)
    (lineLayer, lineRing, lineNext, lineFrom) = (nil, nil, nil, nil)
    edgeLink?.invalidate()
    edgeLink = nil
    heldView?.removeFromSuperview()
    heldView = nil
    paintNext = nil
    itemNext = nil
    following = nil
    askNext = nil
    showHandles()
  }

  /// Shift and an arrow key, or VoiceOver's "Move left": the selected cards a step of the grid.
  func nudge(by: CGSize) {
    guard let editing, let lead = selectedCards.first else { return }
    editing.step(lead, selectedCards, by)
  }

  /// The quick menu at a point (J34): the card the core says the press is on, else the empty canvas;
  /// its items asked of the core as the menu opens. None on the empty canvas while locked.
  public func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint) -> UIContextMenuConfiguration? {
    guard let quickMenu, dragging == nil else { return nil }
    let at = inScene(location), zoom = Double(scroll.zoomScale), finger = self.finger
    let guess = scene.card(at: at)
    if editing == nil && guess == nil { return nil }
    return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
      let asked = UIDeferredMenuElement.uncached { completion in
        Task { @MainActor in
          guard let self else { completion([]); return }
          var card = guess
          if let press = self.press, let answer = await press(at, zoom, finger) {
            if case .card(let id)? = self.scene.taken(answer) { card = id } else { card = nil }
          }
          let items = await quickMenu(card)
          completion(items.map { item in
            var attributes: UIMenuElement.Attributes = []
            if item.destructive == true { attributes.insert(.destructive) }
            if item.disabled == true { attributes.insert(.disabled) }
            return UIAction(title: item.says, attributes: attributes) { [weak self] _ in self?.onQuickPick?(item, card, items) }
          })
        }
      }
      return UIMenu(children: [asked])
    }
  }

  /// The handles of the one card selected while editing: a square at each corner.
  func showHandles() {
    handles?.removeFromSuperlayer()
    handles = nil
    lineHandleLayer?.removeFromSuperlayer()
    lineHandleLayer = nil
    guard editing != nil, selectedCards.count == 1, let one = card(selectedCards[0]) else { return }
    let shape = CAShapeLayer()
    shape.frame = CGRect(origin: .zero, size: scene.bounds.size)
    let side = 10 / max(scroll.zoomScale, 0.01)
    let path = CGMutablePath()
    for corner in Moving.Corner.allCases {
      let at = corner.point(of: one.frame.offsetBy(dx: -scene.bounds.minX, dy: -scene.bounds.minY))
      path.addRect(CGRect(x: at.x - side / 2, y: at.y - side / 2, width: side, height: side))
    }
    shape.path = path
    shape.fillColor = theme.paper
    shape.strokeColor = Theme.accent
    shape.lineWidth = 1.5 / max(scroll.zoomScale, 0.01)
    content.layer.addSublayer(shape)
    handles = shape
    showLineHandle(of: one.id)
  }

  /// The handle a line is drawn from (J194): where the core says it is on the card (`connect`'s
  /// `from`), asked off the main thread; a dot, as the web's.
  private func showLineHandle(of card: String) {
    guard let held = editing?.lineHeld else { return }
    let frame = self.card(card)?.frame ?? .null
    // Asked again only where the card moved or changed size.
    if let kept = lineHandle, kept.card == card, kept.frame == frame { drawLineHandle(kept.at); return }
    lineHandle = nil
    Task { @MainActor in
      guard let answer = await held(card, .zero, false), selectedCards == [card], editing != nil, dragging == nil else { return }
      lineHandle = (card, frame, answer.from.cg)
      drawLineHandle(answer.from.cg)
    }
  }

  private func drawLineHandle(_ at: CGPoint) {
    lineHandleLayer?.removeFromSuperlayer()
    let shape = CAShapeLayer()
    shape.frame = CGRect(origin: .zero, size: scene.bounds.size)
    let r = 7 / max(scroll.zoomScale, 0.01)
    let local = CGPoint(x: at.x - scene.bounds.minX, y: at.y - scene.bounds.minY)
    shape.path = CGPath(ellipseIn: CGRect(x: local.x - r, y: local.y - r, width: 2 * r, height: 2 * r), transform: nil)
    shape.fillColor = Theme.accent
    shape.strokeColor = theme.paper
    shape.lineWidth = 1.5 / max(scroll.zoomScale, 0.01)
    content.layer.addSublayer(shape)
    lineHandleLayer = shape
  }

  /// Rings round the cards selected beside the one.
  func markBesides() {
    besideRings?.removeFromSuperlayer()
    besideRings = nil
    showHandles()
    content.besides = Set(besides)
    content.updateElements()
    onBesides?(besides)
    askFocus()
    guard !besides.isEmpty else { return }
    let shape = CAShapeLayer()
    shape.frame = CGRect(origin: .zero, size: scene.bounds.size)
    let path = CGMutablePath()
    for id in besides { if let one = card(id) { path.addRoundedRect(in: one.frame.offsetBy(dx: -scene.bounds.minX, dy: -scene.bounds.minY).insetBy(dx: -4, dy: -4), cornerWidth: 12, cornerHeight: 12) } }
    shape.path = path
    shape.fillColor = nil
    shape.strokeColor = Theme.accent
    shape.lineWidth = 2 / max(scroll.zoomScale, 0.01)
    content.layer.addSublayer(shape)
    besideRings = shape
  }

  /// VoiceOver's actions on a selected card while editing: a step of the grid each way, and a step larger or smaller.
  func actions(for id: String) -> [UIAccessibilityCustomAction] {
    guard editing != nil, selectedCards.contains(id) else { return [] }
    let step = Moving.step
    let moves: [(String, CGSize)] = [("Move left", CGSize(width: -step, height: 0)), ("Move right", CGSize(width: step, height: 0)),
                                     ("Move up", CGSize(width: 0, height: -step)), ("Move down", CGSize(width: 0, height: step))]
    var all = moves.map { name, by in UIAccessibilityCustomAction(name: name) { [weak self] _ in self?.nudge(by: by); return true } }
    if selectedCards.count == 1 {
      let sizes: [(String, CGSize)] = [("Wider", CGSize(width: step, height: 0)), ("Narrower", CGSize(width: -step, height: 0)),
                                       ("Taller", CGSize(width: 0, height: step)), ("Shorter", CGSize(width: 0, height: -step))]
      all += sizes.map { name, by in
        UIAccessibilityCustomAction(name: name) { [weak self] _ in
          guard let self, let one = card(id) else { return false }
          editing?.pull(id, Moving.pulled(one.frame, corner: .bottomRight, by: by))
          return true
        }
      }
    }
    return all
  }
}
/// The held picture, over the tiles while cards are held (`CanvasView.paint`): the veils over where
/// pieces stood, the pieces moved, the pieces laid anew; in the view's pixels from `origin`.
final class HeldView: UIView {
  struct Drawn {
    var veils: [CGRect]
    var moved: [(nodes: [Picture.Node], by: CGSize)]
    var put: [[Picture.Node]]
  }
  private var drawn = Drawn(veils: [], moved: [], put: [])
  private var origin = CGPoint.zero
  private var theme = Theme.light

  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    isUserInteractionEnabled = false
    backgroundColor = .clear
  }

  required init?(coder: NSCoder) { fatalError("made in code") }

  func show(_ drawn: Drawn, from origin: CGPoint, theme: Theme) {
    (self.drawn, self.origin, self.theme) = (drawn, origin, theme)
    setNeedsDisplay()
  }

  override func draw(_ rect: CGRect) {
    guard let ctx = UIGraphicsGetCurrentContext() else { return }
    ctx.translateBy(x: -origin.x, y: -origin.y)
    let all = CGRect(origin: origin, size: bounds.size)
    // What stood there, dimmed: a veil of paper, as a piece let go of fades.
    ctx.setFillColor(theme.paper.copy(alpha: 0.8)!)
    for veil in drawn.veils { ctx.fill(veil.insetBy(dx: -2, dy: -2)) }
    let surface = ContextSurface(ctx)
    for put in drawn.put { Painter.paint(put, on: surface, visible: all, scale: ctx.ctm.a, theme: theme, bars: false) }
    for (nodes, by) in drawn.moved {
      ctx.saveGState()
      ctx.translateBy(x: by.width, y: by.height)
      Painter.paint(nodes, on: surface, visible: all.offsetBy(dx: -by.width, dy: -by.height), scale: ctx.ctm.a, theme: theme, bars: false)
      ctx.restoreGState()
    }
  }
}

#endif
