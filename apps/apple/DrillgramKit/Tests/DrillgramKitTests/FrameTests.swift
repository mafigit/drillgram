import Foundation
import Testing
@testable import DrillgramKit

/// The frames of a view (J52, J79), as packages/model's `framesWithin` and `cardsWithin`.
@Suite struct FrameTests {
  let view = try! JSONDecoder().decode(Workspace.View.self, from: Data(#"""
  {"id":"v","positions":{},"groups":[
    {"id":"outer","name":"Cloud","members":["a"]},
    {"id":"inner","name":"VPC","members":["b","c"],"parent":"outer","style":"awsVpc","colour":"blue","opacity":30},
    {"id":"deep","name":"Subnet","members":["d"],"parent":"inner"},
    {"id":"other","name":"Else","members":["e"]}]}
  """#.utf8))

  @Test func aFrameHoldsItsCardsAndThoseOfTheFramesInIt() {
    #expect(view.frames(within: "outer") == ["outer", "inner", "deep"])
    #expect(view.cards(inFrame: "outer") == ["a", "b", "c", "d"])
    #expect(view.cards(inFrame: "inner") == ["b", "c", "d"])
    #expect(view.cards(inFrame: "other") == ["e"])
    #expect(view.cards(inFrame: "none").isEmpty)
  }

  @Test func aFrameSaysItsStyleColourOpacityAndTheFrameItStandsIn() throws {
    let inner = try #require(view.groups.first { $0.id == "inner" })
    #expect(inner.parent == "outer" && inner.style == "awsVpc" && inner.colour == "blue" && inner.opacity == 30)
    #expect(view.frames(outside: "outer").map(\.id) == ["other"], "not itself, nor a frame in it")
  }
}
