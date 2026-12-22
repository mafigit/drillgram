import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// Playing a flow (J13): its steps as the core reads them (`read_workspace`'s `steps`) and each
/// step's line as the core's scene draws it.
@Suite struct FlowTests {
  @Test func theStepsOfAFlowAreTheCores() async throws {
    let shown = try await Session.open(Core.loadExample()).shown()
    let steps = try #require(shown.flows["view-1"])
    #expect(steps.map(\.number) == [1, 2, 3, 4, 5])
    #expect(steps[0] == Session.Step(number: 1, text: "Reads the basket", technology: nil, from: "Checkout", to: "Basket"))
    #expect(steps[1].technology == "RESP")
    #expect(shown.flows["landscape"] == nil, "a view that is no flow has no steps")
  }

  @Test func eachStepHasItsLineAsTheCoresSceneDrawsIt() throws {
    let scene = Scene(workspace: try Core.loadExample(), view: "view-1", faces: faces, icons: nil)
    let first = try #require(scene.route(from: "Checkout", to: "Basket"))
    #expect(first.label == "1. Reads the basket")
    #expect(first.labelBox != nil, "its label's box, as the core boxes it")
    let there = try #require(scene.route(from: "Checkout", to: "Payments")), back = try #require(scene.route(from: "Payments", to: "Checkout"))
    #expect(there.label == "3. Starts the payment [HTTPS/JSON]")
    #expect(back.label == "4. Confirms the payment", "a reply is a line of its own")
    #expect(scene.route(from: "Basket", to: "Payments") == nil)
  }
}
