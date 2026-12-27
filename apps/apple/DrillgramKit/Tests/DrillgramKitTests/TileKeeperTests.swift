import CoreGraphics
import Foundation
import QuartzCore
import Testing
@testable import DrillgramKit

/// The canvas's own tiles (#105): drawn off the main thread into images, shown on it; an old one
/// thrown away, the old ones shown until the new are there, no more kept than in sight and a ring,
/// no more drawn at once than allowed.
@Suite(.serialized) @MainActor struct TileKeeperTests {
  typealias Keeper = TileKeeper<Int>

  /// A one-pixel image for a painting.
  nonisolated static func image(_ painting: Int) -> Keeper.Drawn? {
    let ctx = CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.setFillColor(CGColor(srgbRed: CGFloat(painting % 255) / 255, green: 0, blue: 0, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: 1, height: 1))
    return Keeper.Drawn(image: ctx.makeImage()!)
  }

  /// Until `done` holds, the main thread turning meanwhile; false after five seconds.
  func until(_ done: () -> Bool) async -> Bool {
    for _ in 0..<500 where !done() { try? await Task.sleep(for: .milliseconds(10)) }
    return done()
  }

  /// Until the keeper draws nothing, then a turn of the main queue: what its drawings sent it has
  /// come, as the main queue keeps its order. What did not come by then never will.
  func settled(_ keeper: Keeper) async -> Bool {
    let idle = await until { keeper.working == 0 }
    await withCheckedContinuation { (turned: CheckedContinuation<Void, Never>) in DispatchQueue.main.async { turned.resume() } }
    return idle
  }

  /// A gate a drawing waits at, opened by the test.
  final class Gate: @unchecked Sendable {
    private let semaphore = DispatchSemaphore(value: 0)
    func wait() { semaphore.wait() }
    func open(_ times: Int = 64) { for _ in 0..<times { semaphore.signal() } }
  }

  /// A layer that notes where its contents are set.
  final class Watched: CALayer, @unchecked Sendable {
    nonisolated(unsafe) static var offMain = 0
    nonisolated(unsafe) static var set = 0
    override var contents: Any? {
      didSet { Watched.set += 1; if !Thread.isMainThread { Watched.offMain += 1 } }
    }
  }

  let size = CGSize(width: 4096, height: 4096)

  @Test func theLevelIsTheNextPowerOfTwoOfTheScreensPixels() {
    #expect(Keeper.level(zoom: 1, screen: 2) == 1)
    #expect(Keeper.level(zoom: 1.5, screen: 2) == 2)
    #expect(Keeper.level(zoom: 0.25, screen: 2) == -1)
    #expect(Keeper.level(zoom: 0.001, screen: 2) == -4, "no coarser than a sixteenth")
    #expect(Keeper.level(zoom: 40, screen: 3) == 4, "no finer than sixteen")
    #expect(Keeper.rect(of: Keeper.Key(level: 1, x: 2, y: 1)) == CGRect(x: 512, y: 256, width: 256, height: 256))
  }

  @Test func aTileDrawnForAnOlderPaintingIsNeverShown() async {
    let host = CALayer(), gate = Gate()
    final class Started: @unchecked Sendable { let lock = NSLock(); var count = 0 }
    let started = Started()
    // A queue of its own with room for both paintings: the first's drawings wait at the gate.
    let keeper = Keeper(host: host, painting: 1, most: 8) { painting, _, _ in
      if painting == 1 { started.lock.withLock { started.count += 1 }; gate.wait() }
      return TileKeeperTests.image(painting)
    }
    var shown: [Int] = []
    keeper.onShown = { _, generation in shown.append(generation) }
    keeper.show(visible: CGRect(x: 0, y: 0, width: 100, height: 100), size: size, zoom: 1, screen: 2)
    // The first painting's tiles being drawn already when the second comes.
    #expect(await until { started.lock.withLock { started.count } > 0 })
    keeper.redraw(2)
    #expect(await until { !shown.isEmpty && keeper.staleCount == 0 })
    let first = Set(shown)
    gate.open()
    #expect(await settled(keeper), "the first painting's drawings ended")
    #expect(Set(shown) == first, "the drawings of the first painting came, and none was shown")
    #expect(first.count == 1)
    for layer in host.sublayers ?? [] {
      #expect((layer.contents as! CGImage).dataProvider.map { CFDataGetBytePtr($0.data)![0] } == 2, "each tile the second painting's")
    }
  }

  @Test func theOldTilesStayUntilTheNewInSightAreThere() async {
    let host = CALayer(), gate = Gate()
    let keeper = Keeper(host: host, painting: 1, most: 8) { painting, _, _ in
      if painting == 2 { gate.wait() }
      return TileKeeperTests.image(painting)
    }
    let visible = CGRect(x: 0, y: 0, width: 600, height: 600)
    keeper.show(visible: visible, size: size, zoom: 1, screen: 2)
    #expect(await until { keeper.kept.count == Keeper.keys(visible: visible, size: size, level: 1).count })
    let before = host.sublayers?.count ?? 0
    keeper.redraw(2)
    #expect(keeper.staleCount == before && (host.sublayers?.count ?? 0) == before, "nothing empty while the new are made")
    gate.open()
    #expect(await until { keeper.staleCount == 0 })
    #expect((host.sublayers?.count ?? 0) == keeper.kept.count, "the old ones gone once the new are there")
  }

  @Test func onlyTheTilesInSightAndARingRoundThemAreKept() async {
    let host = CALayer()
    let keeper = Keeper(host: host, painting: 1) { painting, _, _ in TileKeeperTests.image(painting) }
    let here = CGRect(x: 0, y: 0, width: 600, height: 600), there = CGRect(x: 3000, y: 3000, width: 600, height: 600)
    keeper.show(visible: here, size: size, zoom: 1, screen: 2)
    #expect(await until { keeper.kept == Keeper.keys(visible: here, size: size, level: 1) })
    #expect(keeper.kept.count == 16, "a 600-point window over 256-point tiles at the corner: three by three, and the ring inside: \(keeper.kept.count)")
    keeper.show(visible: there, size: size, zoom: 1, screen: 2)
    #expect(await until { keeper.kept == Keeper.keys(visible: there, size: size, level: 1) })
    #expect((host.sublayers?.count ?? 0) == keeper.kept.count, "the tiles left behind freed")
    keeper.trim()
    #expect(keeper.kept.allSatisfy { there.intersects(Keeper.rect(of: $0)) }, "on a memory warning only those in sight")
  }

  @Test func noMoreAreDrawnAtOnceThanAllowed() async {
    let host = CALayer(), gate = Gate()
    final class Count: @unchecked Sendable { let lock = NSLock(); var now = 0, most = 0, started = 0 }
    let count = Count()
    let keeper = Keeper(host: host, painting: 1, most: 2) { painting, _, _ in
      count.lock.lock(); count.now += 1; count.started += 1; count.most = max(count.most, count.now); count.lock.unlock()
      gate.wait()
      count.lock.lock(); count.now -= 1; count.lock.unlock()
      return TileKeeperTests.image(painting)
    }
    keeper.show(visible: CGRect(x: 0, y: 0, width: 2000, height: 2000), size: size, zoom: 1, screen: 2)
    #expect(await until { count.lock.withLock { count.started } == 2 })
    // The others wait for a slot: never more than two at once, below, however they come.
    gate.open(1_000)
    #expect(await until { keeper.kept.count == Keeper.keys(visible: CGRect(x: 0, y: 0, width: 2000, height: 2000), size: size, level: 1).count })
    #expect(count.most == 2, "no more than two at once")
  }

  /// A drawing that comes back empty (no memory for its context) is asked for again at the next
  /// look, not at once; the old tiles stay until it is there, and then go.
  @Test func aTileThatCouldNotBeDrawnIsAskedForAgainAtTheNextLook() async {
    let host = CALayer()
    final class Tries: @unchecked Sendable { let lock = NSLock(); var count = 0 }
    let tries = Tries(), corner = Keeper.Key(level: 1, x: 0, y: 0), cornerRect = Keeper.rect(of: corner)
    let keeper = Keeper(host: host, painting: 1, most: 8) { painting, rect, _ in
      guard painting == 2, rect == cornerRect else { return TileKeeperTests.image(painting) }
      let tried = tries.lock.withLock { tries.count += 1; return tries.count }
      return tried == 1 ? nil : TileKeeperTests.image(painting)
    }
    let visible = CGRect(x: 0, y: 0, width: 600, height: 600)
    let all = Keeper.keys(visible: visible, size: size, level: 1)
    keeper.show(visible: visible, size: size, zoom: 1, screen: 2)
    #expect(await until { keeper.kept == all })
    keeper.redraw(2)
    #expect(await until { keeper.kept == all.subtracting([corner]) && tries.lock.withLock { tries.count } == 1 })
    #expect(await settled(keeper))
    #expect(tries.lock.withLock { tries.count } == 1 && keeper.working == 0, "not asked for again at once")
    #expect(keeper.staleCount > 0, "the old ones stay while a tile in sight is missing")
    keeper.show(visible: visible, size: size, zoom: 1, screen: 2)
    #expect(await until { keeper.kept == all }, "asked for again at the next look")
    #expect(tries.lock.withLock { tries.count } == 2)
    #expect(await until { keeper.staleCount == 0 }, "the old ones gone once it is there")
  }

  @Test func aTilesImageIsGivenOnTheMainThreadOnly() async {
    let host = CALayer()
    Watched.offMain = 0
    Watched.set = 0
    let keeper = Keeper(host: host, painting: 1, makeLayer: { Watched() }) { painting, _, _ in TileKeeperTests.image(painting) }
    keeper.show(visible: CGRect(x: 0, y: 0, width: 800, height: 800), size: size, zoom: 1, screen: 2)
    #expect(await until { Watched.set >= 9 })
    keeper.redraw(2)
    #expect(await until { keeper.staleCount == 0 })
    #expect(Watched.offMain == 0, "every image given on the main thread")
    #expect(Watched.set > 9)
  }
}
