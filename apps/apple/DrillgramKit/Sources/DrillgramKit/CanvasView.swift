#if canImport(UIKit)
import UIKit

/// A view of a scene: drawn in tiles off the main thread (`CATiledLayer`), panned and pinched by
/// moving those tiles only, a tap selects what it hits. Each card is an element of accessibility,
/// named "card: …", so VoiceOver and the UI tests find it (spike C, #105). The selection is drawn
/// on layers of its own over the tiles, so it shows at once; `show` moves from one view to
/// another as `Motion` says.
public final class CanvasView: UIView, UIScrollViewDelegate, UIGestureRecognizerDelegate {
  /// What a tap selected, or nil for none.
  public var onSelect: ((Scene.Hit?) -> Void)?
  /// The card a double tap opened. Its first tap has selected it already, without waiting.
  public var onOpen: ((String) -> Void)?

  public var scene: Scene {
    get { content.state.scene }
    set {
      mark(nil, motion: nil)
      // New tiles for a new view: a tiled layer shows its old tiles until it has drawn new ones,
      // and a frame set on a zoomed view is not the frame it gets.
      scroll.zoomScale = 1
      content.removeFromSuperview()
      content = Tiles()
      playVeil = nil
      playDots = nil
      content.state = .init(scene: newValue, selected: nil, theme: theme)
      content.frame = CGRect(origin: .zero, size: newValue.bounds.size)
      content.backgroundColor = backgroundColor
      let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
      let twice = UITapGestureRecognizer(target: self, action: #selector(tappedTwice))
      twice.numberOfTapsRequired = 2
      for recognizer in [tap, twice] {
        recognizer.delegate = self
        content.addGestureRecognizer(recognizer)
      }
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
    theme = traitCollection.userInterfaceStyle == .dark ? .dark : .light
    backgroundColor = UIColor(cgColor: theme.paper)
    scroll.delegate = self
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
      view.paint(in: view.traitCollection.userInterfaceStyle == .dark ? .dark : .light)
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
    content.layer.setNeedsDisplay()
    flow?.strokeColor = theme.ink
    playDots?.strokeColor = theme.ink
    playVeil?.fillColor = theme.paper.copy(alpha: 0.45)
    minimap.paint(in: theme)
  }

  required init?(coder: NSCoder) { fatalError("made in code") }

  public override func layoutSubviews() {
    super.layoutSubviews()
    stage.bounds = CGRect(origin: .zero, size: bounds.size)
    stage.center = CGPoint(x: bounds.midX, y: bounds.midY)
    scroll.frame = stage.bounds
    minimap.frame = CGRect(x: bounds.maxX - safeAreaInsets.right - 12 - Minimap.size.width, y: safeAreaInsets.top + 12, width: Minimap.size.width, height: Minimap.size.height)
    defer { updateMinimap() }
    if fitted, let at = fittedAt, at != bounds.size, bounds.width > 0 { fit(animated: false); return }
    if fitted, fittedAt == nil { centre() }
    guard !fitted, bounds.width > 0, scene.bounds.width > 0 else { return }
    fit(animated: false)
    fitted = true
  }

  /// The whole view in sight, as the web's fit does: from its top left, at no more than 1×.
  public func fit(animated: Bool) {
    guard bounds.width > 0, scene.bounds.width > 0 else { return }
    fittedAt = bounds.size
    let free = room
    let fit = min(free.width / scene.bounds.width, free.height / scene.bounds.height, 1)
    scroll.minimumZoomScale = min(fit, 0.05)
    let place = {
      self.scroll.zoomScale = fit
      // In the middle of the room it has; from its top left, for the offset of the view before
      // would push this one aside.
      let size = self.content.frame.size
      self.scroll.contentInset = UIEdgeInsets(top: free.minY + max(0, (free.height - size.height) / 2), left: free.minX + max(0, (free.width - size.width) / 2), bottom: 0, right: 0)
      self.scroll.contentOffset = CGPoint(x: -self.scroll.contentInset.left, y: -self.scroll.contentInset.top)
    }
    guard animated else { place(); thicken(); return }
    UIView.animate(withDuration: 0.3, delay: 0, options: [.curveEaseOut, .allowUserInteraction], animations: place) { _ in self.thicken() }
  }

  public func viewForZooming(in scrollView: UIScrollView) -> UIView? { content }
  public func scrollViewWillBeginDragging(_ scrollView: UIScrollView) { fittedAt = nil }
  public func scrollViewWillBeginZooming(_ scrollView: UIScrollView, with view: UIView?) { fittedAt = nil }
  public func scrollViewDidZoom(_ scrollView: UIScrollView) { centre(); updateMinimap() }
  public func scrollViewDidScroll(_ scrollView: UIScrollView) { updateMinimap() }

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
  public func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) { thicken() }

  /// Where a fit puts the view: the canvas, or where a panel is the largest part of it beside the
  /// panel that shows the view at the largest zoom.
  private var room: CGRect {
    guard let panel, panel.intersects(bounds) else { return bounds }
    let w = bounds.width, h = bounds.height
    let sides = [CGRect(x: 0, y: 0, width: panel.minX, height: h), CGRect(x: panel.maxX, y: 0, width: w - panel.maxX, height: h),
                 CGRect(x: 0, y: 0, width: w, height: panel.minY), CGRect(x: 0, y: panel.maxY, width: w, height: h - panel.maxY)]
    let zoom = { (r: CGRect) in min(r.width / self.scene.bounds.width, r.height / self.scene.bounds.height) }
    return sides.filter { $0.width > 40 && $0.height > 40 }.max { zoom($0) < zoom($1) } ?? bounds
  }

  private func centre() {
    let size = content.frame.size
    scroll.contentInset = UIEdgeInsets(top: max(0, (bounds.height - size.height) / 2), left: max(0, (bounds.width - size.width) / 2), bottom: 0, right: 0)
  }

  /// A tap on the canvas, whatever it selects: the phone's inspector put away comes back.
  public var onTap: (() -> Void)?

  @objc private func tapped(_ tap: UITapGestureRecognizer) {
    onTap?()
    let at = tap.location(in: content)
    let hit = scene.hit(CGPoint(x: at.x + scene.bounds.minX, y: at.y + scene.bounds.minY))
    select(hit)
  }

  @objc private func tappedTwice(_ tap: UITapGestureRecognizer) {
    let at = tap.location(in: content)
    if case .card(let id) = scene.hit(CGPoint(x: at.x + scene.bounds.minX, y: at.y + scene.bounds.minY)) { onOpen?(id) }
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

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { becomeFirstResponder() }
  }

  /// The undo of the canvas: the session's history (`SessionUndo`), so that the system's Undo and
  /// Redo (the Edit menu, a three-finger swipe) step through it, not the window's own manager.
  public var history: UndoManager?
  public override var undoManager: UndoManager? { history ?? super.undoManager }

  public override var keyCommands: [UIKeyCommand]? {
    guard onStep != nil else { return nil }
    return [UIKeyCommand.inputLeftArrow, UIKeyCommand.inputRightArrow].map { input in
      let command = UIKeyCommand(input: input, modifierFlags: [], action: #selector(stepped))
      command.wantsPriorityOverSystemBehavior = true
      return command
    }
  }

  @objc private func stepped(_ command: UIKeyCommand) {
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
    content.updateElements()
    if hit != before {
      updateMinimap()
      mark(hit, motion: Motion(reduced: UIAccessibility.isReduceMotionEnabled))
      if hit != nil { haptic.selectionChanged() }
    }
    if telling { onSelect?(hit) }
  }

  /// The same view after a change (#105, stage 4.4): drawn anew where it stood, at the same zoom,
  /// what is selected kept where the new scene still has it. A view fitted and untouched since is
  /// fitted again. The picture of the old one fades over the new while its tiles come.
  public func update(_ new: Scene) {
    guard window != nil, bounds.width > 0, scene.bounds.width > 0 else { scene = new; return }
    finishDrill()
    let kept = selected.flatMap { new.has($0) ? $0 : nil }
    let zoom = scroll.zoomScale, offset = scroll.contentOffset, least = scroll.minimumZoomScale
    let shift = CGPoint(x: (new.bounds.minX - scene.bounds.minX) * zoom, y: (new.bounds.minY - scene.bounds.minY) * zoom)
    let refit = fittedAt != nil
    let old = stage.snapshotView(afterScreenUpdates: false)
    scene = new
    if !refit {
      fitted = true
      scroll.minimumZoomScale = min(least, zoom)
      scroll.zoomScale = zoom
      centre()
      scroll.contentOffset = CGPoint(x: offset.x + shift.x, y: offset.y + shift.y)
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

  /// Shows another view of the workspace: drills into the card of the box it looks into, or out
  /// of the card the old one looked into, else fades across (`Motion`). A press during it lands.
  public func show(_ new: Scene) {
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
    let lines = scene.lines(of: id)
    if !lines.isEmpty {
      let path = CGMutablePath()
      for line in lines { path.addLines(between: line.points.map { CGPoint(x: $0.x - scene.bounds.minX, y: $0.y - scene.bounds.minY) }) }
      let dots = CAShapeLayer()
      dots.path = path
      dots.fillColor = nil
      dots.strokeColor = theme.ink
      dots.lineCap = .round
      content.layer.addSublayer(dots)
      flow = dots
    }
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
    if motion.flows, let flow {
      // From the source to the target, as the web's (`connection-flow` in main.css).
      let run = CABasicAnimation(keyPath: "lineDashPhase")
      run.fromValue = flow.lineDashPattern.map { $0.reduce(0) { $0 + $1.doubleValue } } ?? 0
      run.toValue = 0
      run.duration = motion.flow
      run.repeatCount = .infinity
      flow.add(run, forKey: "flow")
    }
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
  struct State { var scene: Scene; var selected: Scene.Hit?; var theme: Theme }
  override class var layerClass: AnyClass { Layer.self }

  /// Tiles show as soon as they are drawn: a fade of their own under the fade of a drill dims
  /// the whole canvas for a moment.
  final class Layer: CATiledLayer {
    override class func fadeDuration() -> CFTimeInterval { 0 }
  }

  /// Called once, on a thread of the tiles, after the next tile is drawn.
  nonisolated var onDrawn: (@Sendable () -> Void)? {
    get { lock.lock(); defer { lock.unlock() }; return drawn }
    set { lock.lock(); drawn = newValue; lock.unlock() }
  }
  nonisolated(unsafe) private var drawn: (@Sendable () -> Void)?

  // CATiledLayer draws on threads of its own: what draw(_:) reads is behind the lock.
  nonisolated private let lock = NSLock()
  nonisolated(unsafe) private var current = State(scene: Scene(workspace: try! .empty(), view: "", faces: nil), selected: nil, theme: .light)
  private var elements: [Scene.Hit: UIAccessibilityElement] = [:]
  /// The cards of the step of a flow being played, and its number.
  var played: (cards: Set<String>, step: Int)?

  /// Read on the threads that draw tiles, set on the main thread.
  nonisolated var state: State {
    get { lock.lock(); defer { lock.unlock() }; return current }
    set { lock.lock(); current = newValue; lock.unlock() }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    let tiled = layer as! CATiledLayer
    tiled.tileSize = CGSize(width: 512, height: 512)
    tiled.levelsOfDetail = 7
    tiled.levelsOfDetailBias = 3
  }

  required init?(coder: NSCoder) { fatalError("made in code") }

  func local(_ r: CGRect) -> CGRect { r.offsetBy(dx: -state.scene.bounds.minX, dy: -state.scene.bounds.minY) }

  nonisolated override func draw(_ rect: CGRect) {
    let now = state, ctx = UIGraphicsGetCurrentContext()!
    ctx.setFillColor(now.theme.paper); ctx.fill(rect)
    // The tiles' units are the picture's. The selection is on layers of its own
    // (CanvasView.mark): a tap redraws no tile.
    if let picture = now.scene.picture { Painter.paint(picture, on: ContextSurface(ctx), visible: rect, scale: ctx.ctm.a, theme: now.theme) }
    lock.lock(); let told = drawn; drawn = nil; lock.unlock()
    told?()
  }

  func makeElements() {
    elements = [:]
    let scene = state.scene
    let cards = scene.cards.map { card in
      let element = UIAccessibilityElement(accessibilityContainer: self)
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
    accessibilityElements = cards + lines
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
      element.accessibilityTraits = id == selected ? [.button, .selected] : .button
      if case .card(let card) = id { element.accessibilityValue = played.flatMap { $0.cards.contains(card) ? "In step \($0.step)" : nil } }
    }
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
    return CGColor(colorSpace: space, components: (0..<3).map { x[$0] * part + y[$0] * (1 - part) } + [1])!
  }
}
#endif
