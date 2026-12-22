import Foundation
import Testing
@testable import DrillgramKit

/// The search (the web's ObjectSearch.vue): every box on a view, found by a part of its name, and
/// where it is when that is not the view open.
@Suite struct SearchTests {
  @Test func everyBoxOnAViewCanBeFoundOnTheViewOpenElseTheFirstThatShowsIt() async throws {
    let session = try await Session.open(Core.loadExample())
    let shown = try await session.shown()
    let all = Search.searchable(in: shown)
    let customer = try #require(all.first { $0.name == "Customer" })
    #expect(customer.view == "landscape" && customer.where == nil, "on the view open: nothing said")
    let catalogue = try #require(all.first { $0.name == "Catalogue" })
    #expect(catalogue.view == "inside-ShopAPI")
    #expect(catalogue.where == "Shop API", "the core's title of the view it is on")
    #expect(Set(all.map(\.id)).count == all.count, "each box once")
  }

  @Test func theTitlesOfTheViewsAreTheCores() async throws {
    let session = try await Session.open(Core.loadExample())
    let titles = try await session.shown().titles
    #expect(titles["landscape"] == "Overview")
    #expect(titles["view-1"] == "Shop API: Checkout")
  }

  @Test func aBoxIsFoundByAPartOfItsNameWhateverItsCase() {
    let all = [
      Search.Found(id: "a", name: "Web Shop", kind: "softwareSystem", view: "v", where: nil),
      Search.Found(id: "b", name: "Shop API", kind: "container", view: "v", where: nil),
      Search.Found(id: "c", name: "Customer", kind: "person", view: "v", where: nil),
    ]
    #expect(Search.matching("  sHOp ", in: all).map(\.id) == ["a", "b"])
    #expect(Search.matching("", in: all).map(\.id) == ["a", "b", "c"], "nothing typed: every box")
    #expect(Search.matching("nobody", in: all).isEmpty)
  }

  @Test func atMostFiftyAreShown() {
    let all = (0..<80).map { Search.Found(id: "\($0)", name: "Box \($0)", kind: "box", view: "v", where: nil) }
    #expect(Search.matching("box", in: all).count == 50)
  }
}
