import Foundation
import Testing
@testable import DrillgramKit

/// What the key asks where an entry's meaning is written (J92, `session_editor`'s `key`): what C4
/// means by a kind, by the entry's id, else "What it means".
@Suite struct KeyWordsTests {
  @Test func aKindSaysWhatC4MeansByItAndAnyOtherEntryAsks() async throws {
    let session = try await Session.open(Core.loadExample())
    let words = try await session.keyWords()
    #expect(words.asks == "What it means")
    #expect(words.about["kind:person"] == "A user, actor or role")
    #expect(words.placeholder(of: "kind:person") == "A user, actor or role")
    #expect(words.placeholder(of: "fill:blue") == "What it means")
  }
}
