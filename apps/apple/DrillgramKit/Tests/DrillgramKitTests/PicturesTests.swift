import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// The pictures on Home's rows (J160): a workspace's Overview, small, from the core's
/// (`example_rule`'s `preview`), drawn off the main thread no larger than a row shows; none where it
/// cannot be drawn or the Overview is empty; a store with a limit.
@Suite struct PicturesTests {
  let size = CGSize(width: 120, height: 60)

  func file(_ entries: [Data]) throws -> URL {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Keeper.file(named: "Shop", entries: entries).write(to: file)
    return file
  }

  var example: Data {
    Data(#"{"id":"e1","type":"change","at":"2026-12-28T10:00:00.000Z","event":{"type":"exampleLoaded","edition":2,"start":true}}"#.utf8)
  }

  @Test func aWorkspaceIsDrawnTheSizeOfItsRow() async throws {
    let pictures = Pictures(limit: 4)
    let file = try file([example])
    let drawn = try #require(await pictures.picture(key: "a", named: "Shop", size: size, scale: 2, theme: .light) { try Data(contentsOf: file) })
    #expect(drawn.image.width == 240 && drawn.image.height == 120, "no larger than the row")
    #expect(drawn.says == "Shop: its Overview", "said by its name, in the core's words")
  }

  @Test func noneWhereNothingIsOnItsOverviewOrItDoesNotRead() async throws {
    let pictures = Pictures(limit: 4)
    let empty = try file([])
    #expect(await pictures.picture(key: "empty", named: "Shop", size: size, scale: 2, theme: .light) { try Data(contentsOf: empty) } == nil)
    #expect(await pictures.picture(key: "broken", named: "Shop", size: size, scale: 2, theme: .light) { Data("not a workspace".utf8) } == nil)
    #expect(await pictures.picture(key: "gone", named: "Shop", size: size, scale: 2, theme: .light) { throw CocoaError(.fileNoSuchFile) } == nil)
  }

  @Test func theStoreKeepsNoMoreThanItsLimitTheLeastUsedGoingFirst() async throws {
    let pictures = Pictures(limit: 2)
    let file = try file([example])
    let read: @Sendable () throws -> Data = { try Data(contentsOf: file) }
    _ = await pictures.picture(key: "a", named: "Shop", size: size, scale: 1, theme: .light, read: read)
    _ = await pictures.picture(key: "b", named: "Shop", size: size, scale: 1, theme: .light, read: read)
    _ = await pictures.picture(key: "a", named: "Shop", size: size, scale: 1, theme: .light, read: read)
    _ = await pictures.picture(key: "c", named: "Shop", size: size, scale: 1, theme: .light, read: read)
    #expect(await pictures.kept.sorted() == ["a", "c"], "b, the least used, went")
  }

  /// A slow file (not on the device yet, or very large) holds up no other picture: reading is done
  /// outside the store, which only keeps them. The slow read waits for the quick one to be done.
  @Test func aSlowFileHoldsUpNoOther() async throws {
    let pictures = Pictures(limit: 4)
    let file = try file([example])
    let quickDone = DispatchSemaphore(value: 0), slowReading = DispatchSemaphore(value: 0)
    let waited = Count()
    async let slow = pictures.picture(key: "slow", named: "Shop", size: size, scale: 1, theme: .light) {
      slowReading.signal()
      // Long as a failure only: the quick one, not held up, signals at once.
      if quickDone.wait(timeout: .now() + 30) == .success { waited.add() }
      return try Data(contentsOf: file)
    }
    // The quick one begins once the slow one is reading.
    await Task.detached { blockUntil(slowReading) }.value
    _ = await pictures.picture(key: "quick", named: "Shop", size: size, scale: 1, theme: .light) { try Data(contentsOf: file) }
    quickDone.signal()
    _ = await slow
    #expect(waited.count == 1, "the quick one was done while the slow one was reading")
  }

  /// Gone with its row: nothing read, nothing drawn.
  @Test func aCancelledPictureReadsNothing() async throws {
    let pictures = Pictures(limit: 4)
    let reads = Count()
    let task = Task { () -> Pictures.Drawn? in
      withUnsafeCurrentTask { $0?.cancel() }
      return await pictures.picture(key: "a", named: "Shop", size: size, scale: 1, theme: .light) {
        reads.add()
        return Data()
      }
    }
    #expect(await task.value == nil)
    #expect(reads.count == 0, "not read once cancelled")
  }

  /// A file whose content is not on the device gets no picture: Home fetches nothing for one.
  @Test func noDownloadForAPicture() {
    #expect(Pictures.onDevice(ubiquitous: nil, status: nil), "a file of the device")
    #expect(Pictures.onDevice(ubiquitous: true, status: .current))
    #expect(!Pictures.onDevice(ubiquitous: true, status: .notDownloaded))
    #expect(!Pictures.onDevice(ubiquitous: true, status: .downloaded), "an older copy is no picture of it now")
  }
}

/// A count kept under a lock, in the closure itself.
final class Count: @unchecked Sendable {
  private let lock = NSLock()
  private var counted = 0
  func add() { lock.withLock { counted += 1 } }
  var count: Int { lock.withLock { counted } }
}

/// Waits for a signal, long as a failure only; outside any async context.
func blockUntil(_ signal: DispatchSemaphore) { _ = signal.wait(timeout: .now() + 30) }
