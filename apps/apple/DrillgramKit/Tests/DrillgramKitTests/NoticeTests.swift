import Foundation
import Testing
@testable import DrillgramKit

/// What "Notices" shows, line by line. IconJourney opens it once; these hold the whole text.
@Suite struct NoticeTests {
  /// The licence texts of the crates compiled into the core (`packages/core/crates.txt`, bundled
  /// from its place), down to the four crates Rust's standard library takes on Apple's systems.
  @Test func theCoresCratesNoticeIsShownWholeLineByLine() throws {
    let file = repository.appendingPathComponent("packages/core/crates.txt")
    let lines = Notice.crates(at: file)
    #expect(lines.first?.hasPrefix("The crates compiled into Drillgram") == true)
    #expect(lines.contains { $0.hasPrefix("bitflags ") }, "the first crate")
    #expect(lines.contains { $0.hasPrefix("addr2line-") }, "Rust's standard library on Apple's systems")
    #expect(lines.count > 1_900, "some 2,000 lines, none cut")
    #expect(lines == (try String(contentsOf: file, encoding: .utf8)).components(separatedBy: "\n"))
    #expect(Notice.crates(at: nil) == ["The notice of the core's crates is missing: reinstall the app."])
  }

  @Test func theIconsNoticeIsShownLineByLine() throws {
    let folder = repository.appendingPathComponent("apps/apple/build/icons")
    let lines = Notice.icons(in: folder)
    #expect(lines.contains { $0.contains("AWS Architecture Icons") })
    #expect(lines == (try #require(Icons.notice(in: folder))).components(separatedBy: "\n"))
    #expect(Notice.icons(in: nil) == ["The notice of the icons is missing: reinstall the app."])
  }
}
