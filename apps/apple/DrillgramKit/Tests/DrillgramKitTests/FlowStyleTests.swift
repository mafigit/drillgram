import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// A flow's style (J97): collaboration until it is changed, sequence by `set_flow_style`, the
/// workspace's (`flowStyleSet`); drawn as a sequence by the core's scene, the cards side by side.
@Suite struct FlowStyleTests {
  @Test func aFlowDrawnAsASequenceSaysSoAndStandsItsCardsSideBySide() async throws {
    let example = try Core.loadExample()
    #expect(example.views.first { $0.id == "view-1" }?.flowStyle == nil, "collaboration until changed")
    let session = try await Session.open(example)
    _ = try await session.open(view: "view-1")
    let drawn = try await session.change("set_flow_style", Arguments(["style": "sequence"])).shown
    #expect(drawn.workspace.views.first { $0.id == "view-1" }?.flowStyle == "sequence")
    #expect(try await session.said(at: drawn.place.cursor)?.hasPrefix("Drew the flow ") == true)
    let scene = Scene(workspace: drawn.workspace, view: "view-1", faces: faces, icons: nil)
    #expect(scene.cards.count > 1 && Set(scene.cards.map { $0.frame.minY.rounded() }).count == 1, "side by side at the top: \(scene.cards.map(\.frame))")
  }
}
