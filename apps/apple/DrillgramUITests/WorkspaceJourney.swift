import XCTest

/// A workspace from nothing (J58, J161): "New workspace" under "More" asks its name and opens an
/// empty Overview to edit; "Rename workspace" changes the name. One in no file (a new one, the
/// example) is kept in this app from its first change on, which the bar says, in the app's folder of
/// workspaces: another workspace taking its place asks nothing, the one left is on Home. "Save to
/// Files" keeps it in a file from then on. Where to save comes by its path (`DRILLGRAM_SAVE_FILE`),
/// as the picker would answer: Files' picker is not driven here.
@MainActor final class WorkspaceJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var workspace: XCUIElement { app.staticTexts["workspace"] }
  var kept: XCUIElement { app.staticTexts["kept"] }

  func launch() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  /// An item of "More". Where the bar is narrow (the inspector beside the canvas) the system's own
  /// overflow menu is "More", and the app's is an item in it.
  func more(_ item: String) {
    app.buttons["More"].tap()
    let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", [item, "More"])).firstMatch
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience), "\(item) or More in the menu")
    if found.label == "More" {
      found.tap()
      XCTAssertTrue(app.collectionViews.buttons[item].waitForExistence(timeout: Journey.patience), "\(item) under More")
    }
    app.collectionViews.buttons[item].tap()
  }

  /// The question of a name: its field has the cursor; the button takes it once it is typed.
  func name(_ title: String, button: String, _ typed: String) {
    XCTAssertTrue(app.alerts[title].waitForExistence(timeout: Journey.patience))
    // An alert's field takes no identifier of SwiftUI's: its one field.
    let field = app.alerts[title].textFields.firstMatch
    XCTAssertTrue(field.waitForKeys(), "the field has the cursor")
    XCTAssertFalse(app.alerts[title].buttons[button].isEnabled, "no workspace without a name")
    field.typeText(typed)
    app.alerts[title].buttons[button].tap()
  }

  func new(_ typed: String) {
    more("New workspace")
    name("New workspace", button: "Create", typed)
    XCTAssertTrue(workspace.waitForLabel(typed))
  }

  /// A button of the bar: on the phone the box's sheet lies over it, and is pulled down first.
  /// "More" is at the top, clear of it.
  func press(_ button: XCUIElement) {
    if !button.isHittable, app.navigationBars["Box"].exists {
      app.navigationBars["Box"].swipeDown()
      _ = XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "isHittable == true"), object: button)], timeout: 5)
    }
    button.tap()
  }

  /// "+" and a box, its name left as it is: the name's field lets the keys go.
  func addBox() {
    app.buttons["Add"].tap()
    app.buttons["add: Box"].tap()
    XCTAssertTrue(card("Box").waitForExistence(timeout: Journey.patience))
    let field = app.textFields["Name"]
    XCTAssertTrue(field.waitForKeys())
    field.typeText("\n")
  }

  /// J43: "Clear workspace", apart at the end of More and not offered for an empty workspace, asks
  /// first in the web's words; "Cancel" changes nothing; "Clear everything" leaves the workspace as
  /// on its first day, its name kept and nothing to undo, so after a relaunch too, and it works on.
  func testClearingTheWorkspaceAsksFirstAndLeavesItEmpty() {
    launch()
    new("Harbour map")
    app.buttons["More"].tap()
    let clear = app.collectionViews.buttons["Clear workspace"]
    XCTAssertTrue(clear.waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(clear.isEnabled, "nothing in it: not offered")
    // The menu closed by a tap beside it, on the empty canvas.
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.5)).tap()
    XCTAssertTrue(clear.waitForNonExistence(timeout: Journey.patience), "the menu closed")
    addBox()
    XCTAssertTrue(kept.waitForExistence(timeout: Journey.patience))
    more("Clear workspace")
    let asked = app.alerts["Clear the workspace?"]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience))
    let goes = "Every diagram, object and connection of this workspace is deleted, and the change log with them. This cannot be undone. Export first what you want to keep."
    XCTAssertTrue(asked.staticTexts.matching(NSPredicate(format: "label == %@", goes)).firstMatch.exists, "what goes, in the web's words")
    XCTAssertTrue(asked.buttons["Export workspace"].exists)
    asked.buttons["Cancel"].tap()
    XCTAssertTrue(card("Box").exists, "Cancel changes nothing")
    more("Clear workspace")
    asked.buttons["Clear everything"].tap()
    XCTAssertTrue(card("Box").waitForNonExistence(timeout: Journey.patience), "empty")
    XCTAssertEqual(workspace.label, "Harbour map", "its name stays")
    XCTAssertFalse(app.buttons.matching(identifier: "Undo").firstMatch.isEnabled, "nothing to undo")
    app.terminate()
    // What was kept is not forgotten this time (`-DrillgramForgetKept`).
    app.launchArguments.removeAll { $0 == "-DrillgramForgetKept" }
    app.launch()
    XCTAssertTrue(workspace.waitForLabel("Harbour map"), "opened again")
    XCTAssertFalse(card("Box").waitForExistence(timeout: 3), "still empty")
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    addBox()
    XCTAssertTrue(card("Box").exists, "it works on")
  }

  func testANewWorkspaceIsEmptyOpenForEditingAndRenamedLater() {
    launch()
    new("Bookshop")
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "open for editing")
    XCTAssertFalse(card("Customer").exists, "empty")
    XCTAssertTrue(app.navigationBars["Overview"].exists || app.buttons["Trail"].label.contains("Overview"), "at its Overview")
    XCTAssertTrue(kept.waitForExistence(timeout: Journey.patience), "kept in this app at once, as the web keeps a new one")
    keep("new")
    more("Rename workspace")
    name("Rename the workspace", button: "Rename", "Harbour map")
    XCTAssertTrue(workspace.waitForLabel("Harbour map"))
  }

  func testItsFirstChangeSaysWhereItIsKeptAndAnotherWorkspaceLeavesItOnHome() {
    launch()
    new("Bookshop")
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    addBox()
    XCTAssertTrue(kept.waitForExistence(timeout: Journey.patience), "the bar says it is kept in this app only")
    XCTAssertEqual(kept.label, "In this app only")
    keep("kept in this app only")
    new("Second")
    XCTAssertFalse(card("Box").exists)
    XCTAssertTrue(kept.waitForExistence(timeout: Journey.patience), "the new one is kept at once too")
    more("Home")
    XCTAssertTrue(app.collectionViews["Recent"].buttons["Bookshop"].waitForExistence(timeout: Journey.patience), "the one left is on Home")
  }

  func testTheExampleChangedIsKeptOnHomeToo() {
    launch()
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    addBox()
    XCTAssertTrue(kept.waitForExistence(timeout: Journey.patience))
    new("Second")
    more("Home")
    XCTAssertTrue(app.collectionViews["Recent"].buttons["Example"].waitForExistence(timeout: Journey.patience), "kept, on Home")
  }

  func testSavedToFilesItsChangesAreKeptThere() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    app.launchEnvironment["DRILLGRAM_SAVE_FILE"] = file.path
    launch()
    new("Bookshop")
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    addBox()
    XCTAssertTrue(kept.waitForExistence(timeout: Journey.patience))
    more("Save to Files")
    XCTAssertTrue(kept.waitForNonExistence(timeout: Journey.patience), "kept in its file now")
    let saved = entries(of: file, 1)
    XCTAssertEqual(saved.name, "Bookshop")
    XCTAssertEqual(saved.entries.count, 1, "the box added")
    // A change after it is added to the file without asking, as an opened file's.
    // The bar's: on the phone the box's sheet has an Undo of its own.
    press(app.navigationBars.buttons.matching(identifier: "Undo").firstMatch)
    XCTAssertTrue(card("Box").waitForNonExistence(timeout: Journey.patience))
    XCTAssertEqual(entries(of: file, 2).entries.count, 2)
    XCTAssertFalse(kept.exists)
    more("New workspace")
    XCTAssertTrue(app.alerts["New workspace"].waitForExistence(timeout: Journey.patience), "nothing to lose: no question first")
    app.alerts["New workspace"].buttons["Cancel"].tap()
  }

  /// One in a file is renamed in it (`keep_rule`'s `rename`): the file's name in Files stays.
  func testAWorkspaceInAFileIsRenamedInIt() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(SaveJourney.bookshop.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = file.path
    launch()
    XCTAssertTrue(workspace.waitForLabel("Bookshop"))
    more("Rename workspace")
    name("Rename the workspace", button: "Rename", "Harbour map")
    XCTAssertTrue(workspace.waitForLabel("Harbour map"))
    XCTAssertTrue(named(file, "Harbour map"), "in the file")
    XCTAssertTrue(FileManager.default.fileExists(atPath: file.path), "under its own name")
    XCTAssertFalse(kept.exists)
  }

  /// Kept by the app itself: ended in the background, as iPadOS does without asking, and launched
  /// again, it opens as it was left and still says so. Left with "Don\u{2019}t Save", nothing is kept.
  func testItOutlivesTheAppBeingEnded() {
    launch()
    new("Bookshop")
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    addBox()
    XCTAssertTrue(kept.waitForExistence(timeout: Journey.patience))
    app.terminate()
    app.launchArguments.removeAll { $0 == "-DrillgramForgetKept" }
    app.launch()
    XCTAssertTrue(card("Box").waitForExistence(timeout: Journey.patience), "opened as it was left")
    XCTAssertEqual(workspace.label, "Bookshop")
    XCTAssertTrue(kept.exists, "still said")
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "open for editing, as it was left")
    keep("kept after the end")
    new("Second")
    app.terminate()
    app.launch()
    XCTAssertTrue(workspace.waitForLabel("Second"), "the one opened last: Second, kept at once")
    XCTAssertFalse(card("Box").exists)
  }

  /// What the app kept that does not open (`DRILLGRAM_KEPT_FILE` puts it there before launch) is put
  /// aside as it was, said on a card, and the example opens in its place; the first change of
  /// another workspace writes nothing over it. "Save what did not open" under More gives it to Files
  /// as it was, and the next launch opens what is kept now, without the card.
  func testAKeptWorkspaceThatDoesNotOpenIsPutAsideAndOffered() throws {
    let broken = Data(#"{"name": "Bookshop", "entries": ["#.utf8)
    let planted = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    let saved = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try broken.write(to: planted)
    app.launchEnvironment["DRILLGRAM_KEPT_FILE"] = planted.path
    app.launchEnvironment["DRILLGRAM_SAVE_FILE"] = saved.path
    launch()
    let card = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "The workspace kept in this app did not open")).firstMatch
    XCTAssertTrue(card.waitForExistence(timeout: Journey.patience), "said")
    XCTAssertTrue(card.label.contains("It is put aside as it was"), card.label)
    XCTAssertFalse(card.label.contains(".."), card.label)
    keep("put aside")
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    addBox()
    XCTAssertTrue(kept.waitForExistence(timeout: Journey.patience), "the example changed is kept now")
    more("Save what did not open")
    XCTAssertTrue(app.staticTexts["change"].waitForLabel("Saved what did not open to Files"))
    XCTAssertEqual(try Data(contentsOf: saved), broken, "as it was")
    app.terminate()
    app.launchArguments.removeAll { $0 == "-DrillgramForgetKept" }
    app.launchEnvironment["DRILLGRAM_KEPT_FILE"] = nil
    app.launch()
    XCTAssertTrue(self.card("Box").waitForExistence(timeout: Journey.patience), "what is kept now opens")
    XCTAssertFalse(card.exists, "no card")
  }

  /// Whether the file names the workspace so, within 10 seconds.
  func named(_ file: URL, _ name: String) -> Bool {
    for _ in 0..<50 {
      let read = (try? Data(contentsOf: file)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
      if read?["name"] as? String == name { return true }
      Thread.sleep(forTimeInterval: 0.2)
    }
    return false
  }

  /// The file's name and entries once it holds `count` entries, or after 10 seconds.
  func entries(of file: URL, _ count: Int) -> (name: String?, entries: [[String: Any]]) {
    var found: (String?, [[String: Any]]) = (nil, [])
    for _ in 0..<50 {
      let read = (try? Data(contentsOf: file)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
      found = (read?["name"] as? String, read?["entries"] as? [[String: Any]] ?? [])
      if found.1.count >= count { break }
      Thread.sleep(forTimeInterval: 0.2)
    }
    return found
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}

extension XCUIElement {
  func waitForLabel(_ label: String, timeout: TimeInterval = Journey.patience) -> Bool {
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label == %@", label), object: self)
    return XCTWaiter().wait(for: [done], timeout: timeout) == .completed
  }

  /// Its label beginning so, once it does.
  func waitForLabel(beginning start: String, timeout: TimeInterval = Journey.patience) -> Bool {
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label BEGINSWITH %@", start), object: self)
    return XCTWaiter().wait(for: [done], timeout: timeout) == .completed
  }
}
