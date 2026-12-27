import CoreGraphics
import Foundation
import QuartzCore

/// The tiles of a canvas, drawn off the main thread into images and shown on it (#105): a tile is
/// a layer of the host, made, given its image and taken away on the main thread only; the work
/// off it gets a snapshot of what it paints and gives back an image, nothing else. (A tiled
/// layer drew and committed on a thread of its own, which laid the keyboard's window out there
/// while the Markdown pad was up and crashed the app, 2026-12-24.)
///
/// A tile drawn for an older painting, level or bounds is thrown away, never shown; while new
/// tiles are made the old ones stay, so nothing flashes empty; only those in sight and a tile
/// round them are kept, the rest freed, all but those in sight on a memory warning; at most one
/// fewer drawn at once than there are cores. Nothing here waits for a tile.
@MainActor public final class TileKeeper<Painting: Sendable> {
  /// A tile: its level (2^level pixels to a point) and its place in that level's grid.
  public struct Key: Hashable, Sendable {
    public let level: Int, x: Int, y: Int
  }

  /// What a drawing gives back: the image for a tile of a painting.
  public struct Drawn: @unchecked Sendable {
    let image: CGImage
  }

  /// A tile's edge in pixels.
  public static var pixels: CGFloat { 512 }
  /// The levels there are: 1/16 of a pixel to a point up to 16.
  static var levels: ClosedRange<Int> { -4...4 }

  /// The level of detail for a zoom on a screen of so many pixels to a point: the next power of
  /// two up, so that a tile is never drawn coarser than it is shown.
  public static func level(zoom: CGFloat, screen: CGFloat) -> Int {
    let wanted = max(zoom * screen, 0.0001)
    return min(max(Int(ceil(log2(wanted) - 0.0001)), levels.lowerBound), levels.upperBound)
  }

  /// A tile's room in the host's points.
  public static func rect(of key: Key) -> CGRect {
    let side = pixels / pow(2, CGFloat(key.level))
    return CGRect(x: CGFloat(key.x) * side, y: CGFloat(key.y) * side, width: side, height: side)
  }

  /// The tiles of a level over `visible`, a tile round it besides, within `size` (the host's).
  public static func keys(visible: CGRect, size: CGSize, level: Int) -> Set<Key> {
    let all = CGRect(origin: .zero, size: size)
    let side = pixels / pow(2, CGFloat(level))
    let area = visible.insetBy(dx: -side, dy: -side).intersection(all)
    guard !area.isNull, area.width > 0, area.height > 0 else { return [] }
    let x0 = Int(floor(area.minX / side)), x1 = Int(ceil(area.maxX / side)) - 1
    let y0 = Int(floor(area.minY / side)), y1 = Int(ceil(area.maxY / side)) - 1
    var out: Set<Key> = []
    for y in y0...max(y0, y1) { for x in x0...max(x0, x1) { out.insert(Key(level: level, x: x, y: y)) } }
    return out
  }

  private let host: CALayer
  private let draw: @Sendable (Painting, CGRect, CGFloat) -> Drawn?
  private let makeLayer: () -> CALayer
  private var painting: Painting
  /// Counts the paintings, the bounds and the levels drawn for: a tile of another is thrown away.
  private var generation = 0
  private var size: CGSize = .zero
  private var level = 0
  private var visible: CGRect = .null
  private var layers: [Key: CALayer] = [:]
  /// What was shown before the painting changed: shown until the new tiles in sight are there.
  private var stale: [CALayer] = []
  private var asked: [Key: Operation] = [:]
  /// Where the tiles are drawn: one queue for all the canvases, so that the tiles of a canvas just
  /// let go of and those of its successor count together; no thread waits for a turn.
  private let queue: OperationQueue
  /// The most drawn at once.
  public let most: Int
  /// Told on the main thread of each tile shown, with its generation: for tests and for the
  /// first tile of a drill.
  public var onShown: ((Key, Int) -> Void)?

  /// `most`: drawn at once on a queue of its own; without it, on the queue all canvases share.
  public init(host: CALayer, painting: Painting, most: Int? = nil,
              makeLayer: @escaping () -> CALayer = { CALayer() }, draw: @escaping @Sendable (Painting, CGRect, CGFloat) -> Drawn?) {
    self.host = host
    self.painting = painting
    self.most = most ?? TileQueue.most
    self.makeLayer = makeLayer
    self.draw = draw
    if let most {
      queue = OperationQueue()
      queue.maxConcurrentOperationCount = most
      queue.qualityOfService = .userInitiated
    } else {
      queue = TileQueue.shared
    }
  }

  /// The tiles kept now.
  public var kept: Set<Key> { Set(layers.keys) }
  /// The layers shown from before the last change.
  public var staleCount: Int { stale.count }
  /// The drawings asked for on its queue and not done yet: for tests, to know when nothing more can
  /// come. On the shared queue, those of every canvas.
  var working: Int { queue.operationCount }

  /// What is in sight of the host (its points), at a zoom on a screen; `zooming`: while a pinch
  /// goes on the level stays, and the tiles there are are scaled, none waited for.
  public func show(visible: CGRect, size: CGSize, zoom: CGFloat, screen: CGFloat, zooming: Bool = false) {
    let level = zooming && !layers.isEmpty ? self.level : TileKeeper.level(zoom: zoom, screen: screen)
    if size != self.size || level != self.level { changed() }
    self.size = size
    self.level = level
    self.visible = visible
    fill()
  }

  /// A new painting: the tiles drawn anew, the old shown until the new are there.
  public func redraw(_ painting: Painting) {
    self.painting = painting
    changed()
    fill()
  }

  /// A memory warning: all but the tiles in sight let go, the old ones too where they are out of
  /// sight; those in sight stay while their new ones are not there yet (a pinch, a new theme).
  public func trim() {
    let wanted = TileKeeper.keys(visible: visible, size: size, level: level).filter { visible.intersects(TileKeeper.rect(of: $0)) }
    for (key, layer) in layers where !wanted.contains(key) { layer.removeFromSuperlayer(); layers[key] = nil }
    for (key, work) in asked where !wanted.contains(key) { work.cancel(); asked[key] = nil }
    stale.removeAll { layer in
      guard !layer.frame.intersects(visible) else { return false }
      layer.removeFromSuperlayer()
      return true
    }
  }

  private func changed() {
    generation += 1
    latestLock.lock(); latest = generation; latestLock.unlock()
    stale += layers.values
    layers = [:]
    asked.values.forEach { $0.cancel() }
    asked = [:]
  }

  private func fill() {
    let wanted = TileKeeper.keys(visible: visible, size: size, level: level)
    for (key, layer) in layers where !wanted.contains(key) { layer.removeFromSuperlayer(); layers[key] = nil }
    for (key, work) in asked where !wanted.contains(key) { work.cancel(); asked[key] = nil }
    let generation = self.generation, painting = self.painting, draw = self.draw
    for key in wanted where layers[key] == nil && asked[key] == nil {
      let rect = TileKeeper.rect(of: key), scale = pow(2, CGFloat(key.level))
      let work = BlockOperation()
      work.addExecutionBlock { [weak self, unowned work] in
        // Thrown away before it is drawn where the painting has moved on meanwhile, or the
        // canvas is gone.
        guard !work.isCancelled, self?.still(generation) ?? false else { return }
        let drawn = draw(painting, rect, scale)
        DispatchQueue.main.async { MainActor.assumeIsolated { self?.put(drawn, key: key, generation: generation) } }
      }
      asked[key] = work
      queue.addOperation(work)
    }
    dropStaleIfDone()
  }

  /// The generation, for the work off the main thread to ask whether it still counts.
  nonisolated private let latestLock = NSLock()
  nonisolated(unsafe) private var latest = 0
  nonisolated private func still(_ generation: Int) -> Bool {
    latestLock.lock(); defer { latestLock.unlock() }
    return latest == generation
  }

  private func put(_ drawn: Drawn?, key: Key, generation: Int) {
    dispatchPrecondition(condition: .onQueue(.main))
    guard generation == self.generation, asked[key] != nil else { return }
    asked[key] = nil
    // No image (no memory for its context): asked for again at the next look, not at once.
    guard let drawn else { return }
    let layer = layers[key] ?? makeLayer()
    layer.frame = TileKeeper.rect(of: key)
    layer.contents = drawn.image
    if layer.superlayer == nil { host.insertSublayer(layer, at: UInt32(stale.count)) }
    layers[key] = layer
    onShown?(key, generation)
    dropStaleIfDone()
  }

  /// The old tiles go once every tile in sight is drawn anew.
  private func dropStaleIfDone() {
    guard !stale.isEmpty else { return }
    let inSight = TileKeeper.keys(visible: visible, size: size, level: level).filter { visible.intersects(TileKeeper.rect(of: $0)) }
    guard inSight.allSatisfy({ layers[$0] != nil }) else { return }
    stale.forEach { $0.removeFromSuperlayer() }
    stale = []
  }
}

/// The queue all canvases draw their tiles on: one fewer at once than there are cores.
enum TileQueue {
  static let most = max(1, ProcessInfo.processInfo.activeProcessorCount - 1)
  static let shared: OperationQueue = {
    let queue = OperationQueue()
    queue.name = "drillgram.tiles"
    queue.maxConcurrentOperationCount = most
    queue.qualityOfService = .userInitiated
    return queue
  }()
}
