#if canImport(UIKit)
import UIKit

/// A view of a scene: drawn in tiles off the main thread (`CATiledLayer`), panned and pinched by
/// moving those tiles only, a tap selects what it hits. Each card is an element of accessibility,
/// named "card: …", so VoiceOver and the UI tests find it (spike C, #105). The selection is drawn
/// on layers of its own over the tiles, so it shows at once; `show` moves from one view to
/// another as `Motion` says.
public final class CanvasView: UIView, UIScrollViewDelegate {
  /// What a tap selected, or nil for none.
  public var onSelect: ((Scene.Hit?) -> Void)?

  public var scene: Scene {
    get { content.state.scene }
    set {
      mark(nil, motion: nil)
      // New tiles for a new view: a tiled layer shows its old tiles until it has drawn new ones,
      // and a frame set on a zoomed view is not the frame it gets.
      scroll.zoomScale = 1
      content.removeFromSuperview()
      content = Tiles()
      content.state = .init(scene: newValue, selected: nil)
      content.frame = CGRect(origin: .zero, size: newValue.bounds.size)
      content.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
      scroll.addSubview(content)
      scroll.contentSize = newValue.bounds.size
      fitted = false
      setNeedsLayout()
      content.makeElements()
    }
  }

  public var selected: String? { content.state.selected }

  /// Holds the scroll view, so that a drill can move it as a whole.
  private let stage = UIView()
  private let scroll = UIScrollView()
  private var content = Tiles()
  private var fitted = false
  private var ring: CAShapeLayer?
  private var flow: CAShapeLayer?
  private var drillingOld: UIView?
  private var starting: (() -> Void)?
  private let haptic = UISelectionFeedbackGenerator()

  public init(scene: Scene) {
    super.init(frame: .zero)
    backgroundColor = UIColor(cgColor: Renderer.paper)
    scroll.delegate = self
    scroll.backgroundColor = backgroundColor
    scroll.minimumZoomScale = 0.05
    scroll.maximumZoomScale = 4
    scroll.showsHorizontalScrollIndicator = false
    scroll.showsVerticalScrollIndicator = false
    addSubview(stage)
    stage.addSubview(scroll)
    self.scene = scene
  }

  required init?(coder: NSCoder) { fatalError("made in code") }

  public override func layoutSubviews() {
    super.layoutSubviews()
    stage.bounds = CGRect(origin: .zero, size: bounds.size)
    stage.center = CGPoint(x: bounds.midX, y: bounds.midY)
    scroll.frame = stage.bounds
    guard !fitted, bounds.width > 0, scene.bounds.width > 0 else { return }
    fit(animated: false)
    fitted = true
  }

  /// The whole view in sight, as the web's fit does: from its top left, at no more than 1×.
  public func fit(animated: Bool) {
    guard bounds.width > 0, scene.bounds.width > 0 else { return }
    let fit = min(bounds.width / scene.bounds.width, bounds.height / scene.bounds.height, 1)
    scroll.minimumZoomScale = min(fit, 0.05)
    let place = {
      self.scroll.zoomScale = fit
      self.centre()
      // From the top left of the view: the offset of the view before would push this one aside.
      self.scroll.contentOffset = CGPoint(x: -self.scroll.contentInset.left, y: -self.scroll.contentInset.top)
    }
    guard animated else { place(); thicken(); return }
    UIView.animate(withDuration: 0.3, delay: 0, options: [.curveEaseOut, .allowUserInteraction], animations: place) { _ in self.thicken() }
  }

  public func viewForZooming(in scrollView: UIScrollView) -> UIView? { content }
  public func scrollViewDidZoom(_ scrollView: UIScrollView) { centre() }
  public func scrollViewDidEndZooming(_ scrollView: UIScrollView, with view: UIView?, atScale scale: CGFloat) { thicken() }

  private func centre() {
    let size = content.frame.size
    scroll.contentInset = UIEdgeInsets(top: max(0, (bounds.height - size.height) / 2), left: max(0, (bounds.width - size.width) / 2), bottom: 0, right: 0)
  }

  @objc private func tapped(_ tap: UITapGestureRecognizer) {
    let at = tap.location(in: content)
    let hit = scene.hit(CGPoint(x: at.x + scene.bounds.minX, y: at.y + scene.bounds.minY))
    select(hit)
  }

  /// Selects a card (a line is told, not drawn as selected yet).
  public func select(_ hit: Scene.Hit?) {
    let before = content.state.selected
    var now: String?
    if case .card(let id) = hit { now = id }
    content.state.selected = now
    content.updateElements()
    if now != before {
      mark(now, motion: Motion(reduced: UIAccessibility.isReduceMotionEnabled))
      if now != nil { haptic.selectionChanged() }
    }
    onSelect?(hit)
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

  /// The ring around the selected card and the flowing dots on its lines, over the tiles.
  private func mark(_ id: String?, motion: Motion?) {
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
    guard let motion, let id, let card = scene.cards.first(where: { $0.id == id }) else { return }
    let frame = content.local(card.frame)
    let lines = scene.lines(of: id)
    if !lines.isEmpty {
      let path = CGMutablePath()
      for line in lines { path.addLines(between: line.points.map { CGPoint(x: $0.x - scene.bounds.minX, y: $0.y - scene.bounds.minY) }) }
      let dots = CAShapeLayer()
      dots.path = path
      dots.fillColor = nil
      dots.strokeColor = Renderer.ink
      dots.lineCap = .round
      content.layer.addSublayer(dots)
      flow = dots
    }
    let outline = CAShapeLayer()
    outline.frame = frame
    outline.path = CGPath(roundedRect: CGRect(origin: .zero, size: frame.size).insetBy(dx: 1, dy: 1), cornerWidth: 14, cornerHeight: 14, transform: nil)
    outline.fillColor = nil
    outline.strokeColor = Renderer.accent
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
    ring?.lineWidth = max(3, 2 / zoom)
    ring?.contentsScale = sharp
    if let flow {
      let width = max(3, 3 / zoom)
      flow.lineWidth = width
      flow.lineDashPattern = [NSNumber(value: Double(width) / 30), NSNumber(value: Double(width) * 4)]
      flow.contentsScale = sharp
    }
  }
}

/// The content of the scroll view: the scene's bounds at zoom 1, drawn in tiles.
final class Tiles: UIView {
  struct State { var scene: Scene; var selected: String? }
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
  nonisolated(unsafe) private var current = State(scene: Scene(workspace: try! .empty(), view: ""), selected: nil)
  nonisolated private let renderer = Renderer()
  private var elements: [String: UIAccessibilityElement] = [:]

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
    backgroundColor = UIColor(cgColor: Renderer.paper)
  }

  required init?(coder: NSCoder) { fatalError("made in code") }

  func local(_ r: CGRect) -> CGRect { r.offsetBy(dx: -state.scene.bounds.minX, dy: -state.scene.bounds.minY) }

  nonisolated override func draw(_ rect: CGRect) {
    let now = state, ctx = UIGraphicsGetCurrentContext()!
    ctx.setFillColor(Renderer.paper); ctx.fill(rect)
    ctx.translateBy(x: -now.scene.bounds.minX, y: -now.scene.bounds.minY)
    // The selection is on layers of its own (CanvasView.mark): a tap redraws no tile.
    renderer.draw(now.scene, in: ctx, visible: rect.offsetBy(dx: now.scene.bounds.minX, dy: now.scene.bounds.minY), scale: ctx.ctm.a)
    lock.lock(); let told = drawn; drawn = nil; lock.unlock()
    told?()
  }

  func makeElements() {
    elements = [:]
    accessibilityElements = state.scene.cards.map { card in
      let element = UIAccessibilityElement(accessibilityContainer: self)
      element.accessibilityIdentifier = "card: \(card.name)"
      element.accessibilityLabel = card.type.isEmpty ? card.name : "\(card.name), \(card.type)"
      element.accessibilityFrameInContainerSpace = local(card.frame)
      elements[card.id] = element
      return element
    }
    updateElements()
  }

  func updateElements() {
    let selected = state.selected
    for (id, element) in elements { element.accessibilityTraits = id == selected ? [.button, .selected] : .button }
  }
}
#endif
