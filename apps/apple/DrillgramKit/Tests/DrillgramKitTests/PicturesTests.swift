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
  /// outside the store, which only keeps them.
  @Test func aSlowFileHoldsUpNoOther() async throws {
    let pictures = Pictures(limit: 4)
    let file = try file([example])
    let order = Order()
    await withTaskGroup(of: Void.self) { group in
      group.addTask {
        _ = await pictures.picture(key: "slow", named: "Shop", size: size, scale: 1, theme: .light) {
          Thread.sleep(forTimeInterval: 0.5)
          return try Data(contentsOf: file)
        }
        await order.add("slow")
      }
      group.addTask {
        try? await Task.sleep(for: .milliseconds(50))
        _ = await pictures.picture(key: "quick", named: "Shop", size: size, scale: 1, theme: .light) { try Data(contentsOf: file) }
        await order.add("quick")
      }
    }
    #expect(await order.names == ["quick", "slow"])
  }

  /// Gone with its row: nothing read, nothing drawn.
  @Test func aCancelledPictureReadsNothing() async throws {
    let pictures = Pictures(limit: 4)
    let read = Order()
    let task = Task {
      await pictures.picture(key: "a", named: "Shop", size: size, scale: 1, theme: .light) {
        Task { await read.add("read") }
        return Data()
      }
    }
    task.cancel()
    #expect(await task.value == nil)
    try await Task.sleep(for: .milliseconds(50))
    #expect(await read.names.isEmpty, "not read once cancelled")
  }

  /// A file whose content is not on the device gets no picture: Home fetches nothing for one.
  @Test func noDownloadForAPicture() {
    #expect(Pictures.onDevice(ubiquitous: nil, status: nil), "a file of the device")
    #expect(Pictures.onDevice(ubiquitous: true, status: .current))
    #expect(!Pictures.onDevice(ubiquitous: true, status: .notDownloaded))
    #expect(!Pictures.onDevice(ubiquitous: true, status: .downloaded), "an older copy is no picture of it now")
  }
}

actor Order {
  var names: [String] = []
  func add(_ name: String) { names.append(name) }
}
