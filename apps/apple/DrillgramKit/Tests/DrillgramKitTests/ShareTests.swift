import Foundation
import Testing

/// The journeys GitHub's Macs run in shares (`apps/apple/bin/shares`, `.github/workflows/apple.yml`):
/// every class of the journeys in one share and one only, none left out, none twice.
@Suite struct ShareTests {
  /// The classes of DrillgramUITests, as their files declare them.
  func classes() throws -> Set<String> {
    let folder = repository.appendingPathComponent("apps/apple/DrillgramUITests")
    var found: Set<String> = []
    for file in try FileManager.default.contentsOfDirectory(atPath: folder.path) where file.hasSuffix(".swift") {
      let text = try String(contentsOf: folder.appendingPathComponent(file), encoding: .utf8)
      for match in text.matches(of: /final class (\w+): XCTestCase/) { found.insert(String(match.1)) }
    }
    return found
  }

  /// The classes `bin/shares` gives share `k` of `n`, a line each.
  func share(_ k: Int, of n: Int) throws -> [String] { try shares("\(k)/\(n)") }

  /// What `bin/shares` prints for `argument`, a line each.
  func shares(_ argument: String) throws -> [String] {
    let run = Process()
    run.executableURL = repository.appendingPathComponent("apps/apple/bin/shares")
    run.arguments = [argument]
    let out = Pipe()
    run.standardOutput = out
    try run.run()
    run.waitUntilExit()
    #expect(run.terminationStatus == 0)
    return String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).split(separator: "\n").map(String.init)
  }

  /// GitHub gives five Macs at a time: five shares, as the workflow's matrix lists them.
  static let count = 5

  @Test func everyJourneyIsInOneShareOfFive() throws {
    let all = try classes()
    #expect(all.count >= 20)
    let shares = try (1...Self.count).map { try share($0, of: Self.count) }
    #expect(shares.allSatisfy { !$0.isEmpty }, "five shares, none empty")
    #expect(Set(shares.flatMap { $0 }) == all, "none left out, none made up")
    #expect(shares.flatMap { $0 }.count == all.count, "none in two")
  }

  /// The workflow plays the shares this test holds, each once.
  @Test func theWorkflowPlaysEveryShare() throws {
    let workflow = try String(contentsOf: repository.appendingPathComponent(".github/workflows/apple.yml"), encoding: .utf8)
    let listed = (1...Self.count).map { "\($0)/\(Self.count)" }.joined(separator: ", ")
    #expect(workflow.contains("share: [\(listed)]"), "the matrix: [\(listed)]")
  }

  /// The seconds the shares are made by (`bin/shares --timed`): of every class, and of no class gone.
  @Test func everyJourneyIsTimedAndNoneGoneIs() throws {
    let all = try classes(), timed = Set(try shares("--timed"))
    #expect(timed.subtracting(all).isEmpty, "timed, but gone: \(timed.subtracting(all).sorted())")
    #expect(all.subtracting(timed).isEmpty, "not timed: \(all.subtracting(timed).sorted())")
  }
}
