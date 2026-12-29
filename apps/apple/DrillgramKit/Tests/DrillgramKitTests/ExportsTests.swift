import Foundation
import Testing
@testable import DrillgramKit

/// What Share offers (J5, J135) is the core's (`session_editor`'s `exports`): its words and file
/// names; a text file is `export_diagram`'s, and one it does not write yet is not offered.
@Suite struct ExportsTests {
  @Test func theCoreSaysWhatIsOfferedAndTheWorkspaceAsMarkdownIsNamedAfterIt() async throws {
    let session = try await Session.open(try Core.loadExample())
    let exports = try await session.exports()
    #expect(exports.ready)
    let llm = try #require(exports.formats.first { $0.format == "llm" })
    #expect(llm.label == "LLM" && llm.hint == "All of it as Markdown, for AI", "\(llm)")
    #expect(exports.formats.first { $0.format == "png" }?.hint == "Picture, twice the size")
    try await session.name("Harbour map")
    #expect(try await session.exports().formats.first { $0.format == "llm" }?.file == "harbour-map.md")
    let file = try #require(try await session.exported(llm))
    #expect(file.name == "harbour-map.md" && String(decoding: file.data, as: UTF8.self).contains("Web Shop"))
  }

  @Test func eachTextFormatOfferedIsWrittenTheViewersFileToo() async throws {
    let session = try await Session.open(try Core.loadExample())
    let formats = try await session.exports().formats.filter { !["png", "svg"].contains($0.format) }
    #expect(Set(formats.map(\.format)).isSuperset(of: ["mermaid", "d2", "viewer", "llm"]), "\(formats.map(\.format))")
    for format in formats {
      let file = try #require(try await session.exported(format), "\(format.format)")
      #expect(file.name == format.file && !file.data.isEmpty, "\(format.format): \(file.name)")
    }
    let offered = try #require(formats.first { $0.format == "viewer" })
    let viewer = try #require(try await session.exported(offered))
    #expect(String(decoding: viewer.data, as: UTF8.self).contains("\"format\":\"drillgram-diagram\""))
  }
}
