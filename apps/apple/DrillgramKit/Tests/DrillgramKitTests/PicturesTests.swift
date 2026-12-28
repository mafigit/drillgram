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
}
