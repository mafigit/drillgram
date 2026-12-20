#if canImport(UIKit)
import UIKit

/// A view of a scene: drawn in tiles off the main thread (`CATiledLayer`), panned and pinched by
/// moving those tiles only, a tap selects what it hits. Each card is an element of accessibility,
/// named "card: …", so VoiceOver and the UI tests find it (spike C, #105).
public final class CanvasView: UIView, UIScrollViewDelegate {
  /// What a tap selected, or nil for none.
  public var onSelect: ((Scene.Hit?) -> Void)?

  public var scene: Scene {
    get { content.state.scene }
    set {
      content.state = .init(scene: newValue, selected: nil)
      content.frame = CGRect(origin: .zero, size: newValue.bounds.size)
      scroll.contentSize = newValue.bounds.size
      fitted = false
      setNeedsLayout()
      content.setNeedsDisplay()
      content.makeElements()
    }
  }

  public var selected: String? { content.state.selected }

  private let scroll = UIScrollView()
  private let content = Tiles()
  private var fitted = false

  public init(scene: Scene) {
    super.init(frame: .zero)
    backgroundColor = UIColor(cgColor: Renderer.paper)
    scroll.delegate = self
    scroll.backgroundColor = backgroundColor
    scroll.minimumZoomScale = 0.05
    scroll.maximumZoomScale = 4
    scroll.showsHorizontalScrollIndicator = false
    scroll.showsVerticalScrollIndicator = false
    addSubview(scroll)
    scroll.addSubview(content)
    content.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
    self.scene = scene
  }

  required init?(coder: NSCoder) { fatalError("made in code") }

  public override func layoutSubviews() {
    super.layoutSubviews()
    scroll.frame = bounds
    guard !fitted, bounds.width > 0, scene.bounds.width > 0 else { return }
    // The whole view in sight, as the web's fit does.
    let fit = min(bounds.width / scene.bounds.width, bounds.height / scene.bounds.height, 1)
    scroll.minimumZoomScale = min(fit, 0.05)
    scroll.zoomScale = fit
    centre()
    fitted = true
  }

  public func viewForZooming(in scrollView: UIScrollView) -> UIView? { content }
  public func scrollViewDidZoom(_ scrollView: UIScrollView) { centre() }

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
    for id in [before, now].compactMap({ $0 }) {
      if let card = scene.cards.first(where: { $0.id == id }) { content.setNeedsDisplay(content.local(card.frame).insetBy(dx: -4, dy: -4)) }
    }
    content.updateElements()
    onSelect?(hit)
  }
}

/// The content of the scroll view: the scene's bounds at zoom 1, drawn in tiles.
final class Tiles: UIView {
  struct State { var scene: Scene; var selected: String? }
  override class var layerClass: AnyClass { CATiledLayer.self }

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
    renderer.draw(now.scene, in: ctx, visible: rect.offsetBy(dx: now.scene.bounds.minX, dy: now.scene.bounds.minY), scale: ctx.ctm.a, selected: now.selected)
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
