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
    #expect(steps[0] == Session.Step(id: steps[0].id, number: 1, text: "Reads the basket", technology: nil, from: "Checkout", to: "Basket"))
    #expect(!steps[0].id.isEmpty && Set(steps.map(\.id)).count == 5, "each step by its id, for the tools that change it")
    #expect(steps[3].reverse && !steps[2].reverse, "a reply")
    #expect(steps[1].technology == "RESP")
    #expect(shown.flows["landscape"] == nil, "a view that is no flow has no steps")
  }

  /// A flow's line is the scene's of the id `flow <from> <to>` (the core's scene names its lines).
  @Test func eachStepHasItsLineAsTheCoresSceneDrawsIt() throws {
    let scene = Scene(workspace: try Core.loadExample(), view: "view-1", faces: faces, icons: nil)
    let first = try #require(scene.route(id: "flow Checkout Basket"))
    #expect(first.label == "1. Reads the basket")
    #expect(first.labelBox != nil, "its label's box, as the core boxes it")
    #expect(scene.route(id: "flow Checkout Payments")?.label == "3. Starts the payment [HTTPS/JSON]")
    #expect(scene.route(id: "flow Payments Checkout")?.label == "4. Confirms the payment", "a reply is a line of its own")
    #expect(scene.route(id: "flow Basket Payments") == nil)
    #expect(Session.Step(id: "", number: 1, text: "", technology: nil, from: "Checkout", to: "Basket").line == "flow Checkout Basket")
  }

  /// Flows made and changed (J13): a new flow opens at once with no steps; a step's text is
  /// changed, a step moved and deleted, and one undo brings it back, each a tool of the core.
  @Test func aFlowIsMadeAndItsStepsAreChanged() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.lock(false)
    let made = try await session.change("create_flow", Arguments(["name": "Place an order"])).shown
    #expect(made.kinds[made.view] == "flow" && made.flows[made.view]?.isEmpty == true, "opened at once, with no steps")
    #expect(made.titles[made.view]?.contains("Place an order") == true)
    let steps = try #require(try await session.open(view: "view-1").flows["view-1"])
    let changed = try await session.change("edit_flow_step", Arguments(["step_id": steps[2].id, "text": "Starts paying"])).shown
    #expect(changed.flows["view-1"]?[2].text == "Starts paying")
    #expect(changed.flows["view-1"]?[2].technology == "HTTPS/JSON", "what it was not given stays")
    let moved = try await session.change("move_flow_step", Arguments(["step_id": steps[2].id, "position": 2])).shown
    #expect(moved.flows["view-1"]?.map(\.id) == [steps[0].id, steps[2].id, steps[1].id, steps[3].id, steps[4].id])
    let deleted = try await session.change("delete_flow_step", Arguments(["step_id": steps[1].id])).shown
    #expect(deleted.flows["view-1"]?.map(\.id) == [steps[0].id, steps[2].id, steps[3].id, steps[4].id])
    let back = try await session.undo()
    #expect(back.shown.flows["view-1"]?.count == 5, "one undo brings it back")
    #expect(back.words.hasPrefix("Undid: Deleted step 3"), "said: \(back.words)")
  }

  /// "Add step" (J13): the connections a step goes along and the rest elsewhere in the model, in
  /// the web's words (`session_editor`'s `steps`); a step added along one comes last, one change
  /// that undo takes back. A view that is no flow offers none.
  @Test func aStepIsAddedAlongAConnectionOffered() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.lock(false)
    #expect(try await session.stepOffers() == Session.StepOffers(along: [], elsewhere: []), "no flow, nothing offered")
    _ = try await session.open(view: "view-1")
    let offers = try await session.stepOffers()
    #expect(offers.along.map(\.says).contains("Checkout to Basket: Reads the basket from"))
    #expect(offers.elsewhere.map(\.says).contains("Customer to Support Desk: Asks for help through"))
    #expect(Set(offers.along.map(\.id)).isDisjoint(with: offers.elsewhere.map(\.id)), "each offered once")
    let search = try #require(offers.along.first { $0.says.hasPrefix("Catalogue to Search Index") })
    let added = try await session.addStep(along: search.id, text: "Finds the book", technology: "HTTPS/JSON", reverse: true)
    let last = try #require(added.flows["view-1"]?.last)
    #expect(last.number == 6 && last.text == "Finds the book" && last.technology == "HTTPS/JSON" && last.reverse)
    #expect(try await session.history().last?.text == #"Added step 6 "Finds the book" to the flow "Checkout""#)
    let back = try await session.undo()
    #expect(back.shown.flows["view-1"]?.count == 5, "one undo takes it back")
  }

  /// A line drawn from card to card on a flow picks the connection the next step goes along, back
  /// where it runs the other way; between cards not connected it says why; nothing changes.
  @Test func aLineDrawnOnAFlowPicksTheStepsConnection() async throws {
    let session = try await Session.open(Core.loadExample())
    _ = try await session.lock(false)
    _ = try await session.open(view: "view-1")
    let offers = try await session.stepOffers()
    let basket = try #require(offers.along.first { $0.says.hasPrefix("Checkout to Basket") })
    #expect(try await session.stepPicked(from: "Checkout", onto: "Basket").step == .init(connection: basket.id, back: false))
    #expect(try await session.stepPicked(from: "Basket", onto: "Checkout").step == .init(connection: basket.id, back: true), "a reply")
    let none = try await session.stepPicked(from: "Basket", onto: "Payments")
    #expect(none.step == nil && none.refused?.contains("are not connected") == true, "said: \(String(describing: none.refused))")
    #expect(try await session.place().length == 0, "nothing changed")
  }
}
