import Foundation
import Testing
@testable import DrillgramKit

/// A System Context view of a box on the Overview (J95): which card offers one is the core's scene's
/// (`context`); `create_view` with `context_of` makes it the first time and opens it after, filled
/// with the box and what it is connected to.
@Suite struct ContextViewTests {
  @Test func aBoxOnTheOverviewOffersItsSystemContextAndTheCoreFillsIt() async throws {
    let example = try Core.loadExample()
    let overview = Scene(workspace: example, view: "landscape", faces: faces, icons: nil)
    #expect(overview.cards.first { $0.id == "WebShop" }?.context == true)
    let session = try await Session.open(example)
    let opened = try await session.change("create_view", Arguments(["context_of": "WebShop"])).shown
    #expect(opened.view != "landscape", "the context view opened")
    let context = Scene(workspace: opened.workspace, view: opened.view, faces: faces, icons: nil)
    let names = Set(context.cards.map(\.name))
    #expect(names.contains("Web Shop") && names.contains("Customer"), "\(names)")
    #expect(!names.contains("Support Desk"), "nothing it is not connected to")
    let again = try await session.change("create_view", Arguments(["context_of": "WebShop"])).shown
    #expect(again.view == opened.view, "opened after, not made again")
  }
}
