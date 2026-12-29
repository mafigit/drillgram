import Foundation
import Testing
@testable import DrillgramKit

/// The rounds of `text_layout` (core.md), as the web's `measuredRounds` takes them now: asked again as
/// long as the core names a width it was not given yet, however many rounds that takes; one that names
/// only widths it has is an error in plain words. It always ends.
@Suite struct MeasuredTests {
  @Test func aCoreThatNamesNewWidthsTenTimesIsAskedTenTimesMore() throws {
    var rounds = 0, measured: [String] = []
    let answer = try Core.measured("text_layout", [], measure: { runs in measured += runs.map(\.1); return runs.map { _ in 10 } }, asking: { _ in
      rounds += 1
      return Data((rounds <= 10 ? #"{"needs":[["label","run \#(rounds)"]]}"# : #"{"done":true}"#).utf8)
    })
    #expect(String(decoding: answer, as: UTF8.self) == #"{"done":true}"#)
    #expect(rounds == 11 && measured == (1...10).map { "run \($0)" })
  }

  @Test func aCoreThatNamesTheSameWidthsAgainIsAnErrorInPlainWords() {
    var rounds = 0
    #expect(throws: CoreError.self) {
      _ = try Core.measured("text_layout", [], measure: { $0.map { _ in 10 } }, asking: { _ in
        rounds += 1
        return Data(#"{"needs":[["label","道"]]}"#.utf8)
      })
    }
    #expect(rounds == 2, "asked once again, then given up")
    do {
      _ = try Core.measured("text_layout", [], measure: { $0.map { _ in 10 } }, asking: { _ in Data(#"{"needs":[["label","道"]]}"#.utf8) })
    } catch {
      #expect("\(error)".contains("asked again for widths it was given"), "\(error)")
    }
  }
}
