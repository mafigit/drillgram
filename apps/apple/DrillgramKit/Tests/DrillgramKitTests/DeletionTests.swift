import Foundation
import Testing
@testable import DrillgramKit

/// What Delete does with what is selected is the core's (`session_look`'s `deletion` and
/// `deletionTitle`, the web's canvas/deletion.ts): every card selected, not the first alone.
@Suite struct DeletionTests {
  @Test func severalCardsAreDeletedTogetherAndTitledSo() async throws {
    let session = try await Session.open(try Core.loadExample())
    #expect(try await session.deletionTitle(cards: ["AdNetwork", "SMSGateway"]) == "Delete 2 cards")
    #expect(try await session.deletionTitle(cards: ["AdNetwork"]) == "Delete \"Ad Network\"")
    // On the Overview alone: deleted at once, both.
    #expect(try await session.deletion(cards: ["AdNetwork", "SMSGateway"]) == .remove(["AdNetwork", "SMSGateway"]))
  }

  @Test func insideABoxACardFromOutsideIsLeftOffAndTheRestDeletedAfter() async throws {
    let session = try await Session.open(try Core.loadExample())
    let inside = try await session.open(inside: "WebShop")
    let api = try #require(inside.workspace.model.objects.first { $0.name == "Shop API" }).id
    let deletion = try #require(try await session.deletion(cards: ["Customer", api]))
    #expect(deletion == .leaveOff(cards: ["Customer"], rest: [api], title: "Leave \"Customer\" off this view?"), "\(deletion)")
    // The rest, once Customer is left off: deleted as any other, nothing offered to leave off.
    let rest = try #require(try await session.deletion(cards: [api], left: true))
    if case .leaveOff = rest { Issue.record("\(rest)") }
  }

  @Test func aLineIsDeletedAsALine() async throws {
    let session = try await Session.open(try Core.loadExample())
    let line = try #require(Scene(workspace: try Core.loadExample(), view: "landscape", faces: faces, icons: nil).lines.first { $0.id == "c1" })
    #expect(try await session.deletion(line: line.id) == .line("c1"))
    #expect(try await session.deletionTitle(line: "c1") == "Delete the line \"Customer\" to \"Support Desk\"")
  }
}
