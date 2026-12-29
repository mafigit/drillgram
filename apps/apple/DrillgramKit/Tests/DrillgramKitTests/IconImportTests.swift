import Foundation
import Testing
@testable import DrillgramKit

/// Icons of one's own (J183): what "Import icons…" says and allows is the core's (`importIcons`): what
/// came of the files, each left out with why, the prefix made of the set's name until it is typed,
/// and once the set can come in what `import_icons` takes and the picker's tab that shows it;
/// "Remove from the workspace" is `remove_icon_set`, which undo takes back.
@Suite(.serialized) struct IconImportTests {
  let given: @Sendable () -> Data? = { library.catalogue() }
  static let billing = ##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><script>alert(1)</script><rect width="24" height="24" fill="#2a6" onclick="alert(2)"/></svg>"##
  static let shipping = ##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#36c"/></svg>"##
  let files: [(name: String, text: String)] = [("billing.svg", billing), ("Shipping.svg", shipping), ("readme.svg", "not an svg")]

  @Test func theFilesAreReadAndTheSetComesInUnderItsTab() async throws {
    let session = try await Session.open(Core.loadExample())
    let chosen = try await session.importIcons(files: files, form: nil, chosen: true)
    #expect(chosen.ready == "2 icons are ready: billing, shipping.")
    #expect(chosen.skipped.map(\.name) == ["readme.svg"] && chosen.skipped.first?.reason.isEmpty == false)
    #expect(chosen.take == nil, "the set not named yet")
    #expect(chosen.words.title == "Import icons")
    var form = chosen.form
    form.name = "Acme symbols"
    form.licence = "Own work"
    form.author = "Acme Ltd"
    let named = try await session.importIcons(files: files, form: form, chosen: false)
    #expect(named.form.prefix == "acme-symbols", "made of the name until it is typed")
    form = named.form
    form.prefix = "acme"
    form.prefixTyped = true
    let ready = try await session.importIcons(files: files, form: form, chosen: false)
    let take = try #require(ready.take)
    #expect(ready.tab == "custom:acme")
    let brought = try await session.change("import_icons", take.arguments(adding: [:]))
    #expect(try await session.said(at: brought.shown.place.cursor) == "Brought 2 icons of the set \"Acme symbols\" into the workspace")
    let menu = try #require(try await session.iconMenu(box: "Payments", set: ready.tab, appIcons: given))
    #expect(menu.icons.map(\.name) == ["acme:billing", "acme:shipping"])
    #expect(menu.chosen?.places.contains("workspace") == true)
    let removed = try await session.change("remove_icon_set", Arguments(["prefix": "acme"]))
    #expect(try await session.said(at: removed.shown.place.cursor) == "Removed the icon set \"Acme symbols\" from the workspace")
    #expect(try await session.iconMenu(box: "Payments", appIcons: given)?.tabs.contains { $0.set == "custom:acme" } == false)
    _ = try await session.undo()
    #expect(try await session.iconMenu(box: "Payments", appIcons: given)?.tabs.contains { $0.set == "custom:acme" } == true, "undo brings it back")
  }
}
