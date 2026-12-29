import XCTest

/// Home (J132 steps 1–2 as far as the iPad has them): every workspace in no file is kept in the
/// app's folder of workspaces, a file each, as the core's folder server keeps them; "Home" under
/// More lists them under "Recent", the one opened last first, each with when it was opened in the
/// core's words, and a row opens its workspace. Another workspace taking its place asks nothing:
/// the one left is on Home. The app still opens at launch where it was left.
@MainActor final class HomeJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var workspace: XCUIElement { app.staticTexts["workspace"] }

  func launch() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
  }

  /// A file of the folder the core does not read (a number beyond a double) is no row: a card on
  /// Home names it and says why, once, and the file stays as it is (core.md, "Said, not guessed").
  func testAFileTheCoreDoesNotReadIsNamedOnHomeOnce() throws {
    let huge = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(#"{"format":"drillgram-workspace","version":1,"name":"Huge","entries":[{"id":"a","type":"change","at":"2026-12-28T10:00:00.000Z","event":{"type":"objectAdded","view":"landscape","kind":"box","name":"Huge box","at":{"x":1e400,"y":0}}}]}"#.utf8).write(to: huge)
    app.launchEnvironment["DRILLGRAM_FOLDER_FILES"] = huge.path
    launch()
    more("Home")
    let named = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", ".drillgram.json\" in the folder is not shown. ")).firstMatch
    XCTAssertTrue(named.waitForExistence(timeout: Journey.patience), "named, with why")
    XCTAssertFalse(app.collectionViews["Recent"].buttons["Huge"].exists, "no row")
    keep("named")
    // A card goes by itself after its seconds.
    XCTAssertTrue(named.waitForNonExistence(timeout: Journey.patience), "gone")
    app.navigationBars["Home"].buttons["Close"].tap()
    more("Home")
    XCTAssertTrue(app.collectionViews["Recent"].waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(named.waitForExistence(timeout: 3), "once: not said again while the file stays as it is")
  }

  func testRecentListsTheWorkspacesKeptTheOneOpenedLastFirstAndOpensOne() {
    launch()
    new("Harbour map")
    addBox()
    new("Tram network")
    addBox()
    more("Home")
    let recent = app.collectionViews["Recent"]
    XCTAssertTrue(recent.waitForExistence(timeout: Journey.patience), "Home, its Recent")
    let tram = recent.buttons["Tram network"], harbour = recent.buttons["Harbour map"]
    XCTAssertTrue(tram.waitForExistence(timeout: Journey.patience) && harbour.exists, "both kept: \(recent.debugDescription)")
    XCTAssertLessThan(tram.frame.minY, harbour.frame.minY, "the one opened last first")
    XCTAssertEqual(harbour.value as? String, "Opened just now", "when, in the core's words")
    keep("home")
    harbour.tap()
    XCTAssertTrue(workspace.waitForLabel("Harbour map"), "it opened")
    XCTAssertTrue(card("Box").waitForExistence(timeout: Journey.patience), "with what it holds")
    more("Home")
    XCTAssertTrue(recent.buttons["Harbour map"].waitForExistence(timeout: Journey.patience))
    XCTAssertLessThan(recent.buttons["Harbour map"].frame.minY, recent.buttons["Tram network"].frame.minY, "now opened last")
  }

  /// A change made right before another workspace takes its place is on Home with it: what is to be
  /// written belongs to its writing, not to the screen.
  func testAChangeMadeRightBeforeASwitchIsOnHome() {
    launch()
    new("Harbour map")
    app.buttons["Add"].tap()
    Journey.shape("Box", in: app).tap()
    XCTAssertTrue(card("Box").waitForExistence(timeout: Journey.patience))
    app.textFields["Name"].typeText("Quay\n")
    XCTAssertTrue(card("Quay").waitForExistence(timeout: Journey.patience))
    // At once, without waiting for it to be written.
    new("Tram network")
    more("Home")
    let harbour = app.collectionViews["Recent"].buttons["Harbour map"]
    XCTAssertTrue(harbour.waitForExistence(timeout: Journey.patience))
    harbour.tap()
    XCTAssertTrue(workspace.waitForLabel("Harbour map"))
    XCTAssertTrue(card("Quay").waitForExistence(timeout: Journey.patience), "its last change too")
  }

  /// A workspace just named is kept at once, without a change, as the web keeps it (J165).
  func testANewWorkspaceWithoutAChangeIsOnHome() {
    launch()
    new("Harbour map")
    new("Tram network")
    more("Home")
    XCTAssertTrue(app.collectionViews["Recent"].buttons["Harbour map"].waitForExistence(timeout: Journey.patience), "kept at once")
  }

  /// What the app kept in its one place before Home (`DRILLGRAM_KEPT_FILE`) comes into the list at
  /// launch, whole, and opens as before.
  func testWhatWasKeptBeforeHomeIsListed() throws {
    let planted = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(#"{"format":"drillgram-workspace","version":1,"name":"Bookshop","entries":[]}"#.utf8).write(to: planted)
    app.launchEnvironment["DRILLGRAM_KEPT_FILE"] = planted.path
    app.launch()
    XCTAssertTrue(workspace.waitForLabel("Bookshop"), "opened as before")
    more("Home")
    XCTAssertTrue(app.collectionViews["Recent"].buttons["Bookshop"].waitForExistence(timeout: Journey.patience), "listed")
  }

  /// A workspace's file opened from Files is on Home too (3b), by a bookmark that follows it, and
  /// opens again from its row.
  func testAFileOpenedIsOnHomeAndOpensFromThere() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(SaveJourney.bookshop.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = file.path
    app.launch()
    XCTAssertTrue(workspace.waitForLabel("Bookshop"))
    new("Harbour map")
    more("Home")
    // The row, not the example's tile of the same name: a row says when it was opened.
    let bookshop = app.collectionViews["Recent"].buttons.matching(NSPredicate(format: "label == 'Bookshop' AND value BEGINSWITH 'Opened'")).firstMatch
    XCTAssertTrue(bookshop.waitForExistence(timeout: Journey.patience), "the file's workspace, on Home")
    bookshop.tap()
    XCTAssertTrue(workspace.waitForLabel("Bookshop"), "opened from its file again")
  }

  /// A workspace of one change each, on the Overview: its file, then from Home one whose change
  /// made the Overview a UML class diagram. The view, the place in the history and its length are
  /// the same; what is asked of the view open is asked of the second anew, its notation its own.
  func testAnotherWorkspaceAtTheSamePlaceSaysItsOwnNotation() throws {
    let file = { (name: String, event: String) throws -> URL in
      let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
      try Data(#"{"format":"drillgram-workspace","version":1,"name":"\#(name)","entries":[{"id":"a","type":"change","at":"2026-12-29T10:00:00.000Z","event":\#(event)}]}"#.utf8).write(to: url)
      return url
    }
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = try file("Shop", #"{"type":"exampleLoaded","edition":2}"#).path
    app.launchEnvironment["DRILLGRAM_FOLDER_FILES"] = try file("Classes", #"{"type":"viewNotationSet","view":"landscape","notation":"umlClass"}"#).path
    app.launch()
    XCTAssertTrue(workspace.waitForLabel("Shop"))
    let notation = app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Notation'")).firstMatch
    app.buttons["View"].tap()
    XCTAssertTrue(notation.waitForExistence(timeout: Journey.patience), "Notation under View")
    XCTAssertEqual(notation.label, "Notation: C4 diagram", "the example's own")
    // The menu closed by a tap on the paper above the diagram.
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).tap()
    XCTAssertTrue(notation.waitForNonExistence(timeout: Journey.patience))
    more("Home")
    let classes = app.collectionViews["Recent"].buttons.matching(NSPredicate(format: "label == 'Classes'")).firstMatch
    XCTAssertTrue(classes.waitForExistence(timeout: Journey.patience), "on Home")
    classes.tap()
    XCTAssertTrue(workspace.waitForLabel("Classes"), "it opened")
    app.buttons["View"].tap()
    XCTAssertTrue(notation.waitForExistence(timeout: Journey.patience), "Notation under View")
    XCTAssertTrue(notation.waitForLabel("Notation: UML class diagram"), "its own, not the one before: \(notation.label)")
  }

  /// A file that is gone says so on its row in the core's words, opens nothing, and can be taken off
  /// Recent; the file itself is never touched.
  func testAFileGoneSaysSoAndIsTakenOffRecent() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(SaveJourney.bookshop.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = file.path
    app.launch()
    XCTAssertTrue(workspace.waitForLabel("Bookshop"))
    new("Harbour map")
    try FileManager.default.removeItem(at: file)
    more("Home")
    let gone = app.collectionViews["Recent"].staticTexts["Not found: deleted, or moved where Drillgram cannot follow it."]
    XCTAssertTrue(gone.waitForExistence(timeout: Journey.patience), "said on its row")
    keep("gone")
    app.collectionViews["Recent"].buttons["Remove from Recent"].tap()
    XCTAssertTrue(gone.waitForNonExistence(timeout: Journey.patience), "off Recent")
    XCTAssertEqual(workspace.label, "Harbour map", "nothing else opened")
  }

  /// "Start something new" (J160, J164, J175 step 1): on a first visit its tiles come first; "Blank
  /// workspace" asks nothing and opens "Untitled"; then Recent comes first and the tiles are folded
  /// to Blank, three examples and "All examples", which shows all seven; an example's tile makes a
  /// workspace of it, which starts there: Undo is off.
  func testStartSomethingNewMakesABlankWorkspaceAndOneFromAnExample() {
    launch()
    more("Home")
    let start = app.collectionViews["Recent"].staticTexts["Start something new"]
    XCTAssertTrue(start.waitForExistence(timeout: Journey.patience), "its tiles")
    XCTAssertFalse(app.collectionViews["Recent"].buttons["All examples"].exists, "a first visit: all of them, unfolded")
    app.collectionViews["Recent"].buttons["Blank workspace"].tap()
    XCTAssertTrue(workspace.waitForLabel("Untitled"), "asked nothing")
    more("Home")
    let all = app.collectionViews["Recent"].buttons["All examples"]
    let untitled = app.collectionViews["Recent"].buttons["Untitled"]
    XCTAssertTrue(untitled.waitForExistence(timeout: Journey.patience) && start.exists)
    XCTAssertLessThan(untitled.frame.minY, start.frame.minY, "Recent first")
    // Below Favourites, Recent and the first examples it may be out of the sheet's sight, and then no element.
    XCTAssertTrue(Journey.scrolledTo(all, in: app.collectionViews["Recent"]), "folded once one was opened")
    XCTAssertEqual(all.value as? String, "7 examples")
    keep("folded")
    // Below the sheet's edge: tapped there, the tap would land outside the sheet and close it.
    app.collectionViews["Recent"].swipeUp()
    XCTAssertEqual(Waiter().wait(for: [Expected(predicate: NSPredicate(format: "isHittable == true"), object: all)], timeout: Journey.patience), .completed, "in sight")
    all.tap()
    // Unfolded: "All examples" gone (the last of the seven is below, made as it comes into sight).
    XCTAssertTrue(all.waitForNonExistence(timeout: Journey.patience), "all seven")
    app.collectionViews["Recent"].buttons["Three-tier web app"].tap()
    XCTAssertTrue(workspace.waitForLabel("Three-tier web app"))
    XCTAssertTrue(card("Application Load Balancer").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(app.buttons.matching(identifier: "Undo").firstMatch.isEnabled, "it starts there: Undo is off")
  }

  /// Pictures on Home (J160): an example's tile shows its diagram ("Bookshop: its Overview"); a
  /// workspace with something on its Overview shows its picture on Recent, one with nothing none.
  func testHomeShowsPicturesOfTheDiagrams() {
    launch()
    new("Harbour map")
    addBox()
    new("Tram network")
    more("Home")
    let recent = app.collectionViews["Recent"]
    XCTAssertTrue(recent.images["Bookshop: its Overview"].waitForExistence(timeout: Journey.patience), "an example's picture")
    XCTAssertTrue(recent.images["Harbour map: its Overview"].waitForExistence(timeout: Journey.patience), "a workspace's picture")
    XCTAssertFalse(recent.images["Tram network: its Overview"].exists, "nothing on its Overview: no picture")
    keep("pictures")
  }

  /// A star, a copy and a delete from a row (J132 step 3, J165): the starred one is under
  /// Favourites; the copy is said with "Open"; a delete asks first, goes from Recent at once, and
  /// "Undo" on its note brings it back; not undone, it is gone for good when the note goes.
  func testStarCopyAndDeleteFromARow() {
    launch()
    new("Tram network")
    new("Harbour map")
    more("Home")
    let home = app.collectionViews["Recent"]
    home.buttons["Star Tram network"].tap()
    XCTAssertTrue(home.staticTexts["Favourites"].waitForExistence(timeout: Journey.patience))
    // Starred, it stands under Favourites and under Recent: its star and its menu are there twice.
    let star = home.buttons.matching(identifier: "star.fill").matching(NSPredicate(format: "label == 'Star Tram network'"))
    XCTAssertTrue(star.firstMatch.waitForExistence(timeout: Journey.patience), "starred")
    XCTAssertEqual(star.count, 2, "under Favourites and under Recent")
    XCTAssertEqual(star.firstMatch.value as? String, "1")
    home.buttons.matching(NSPredicate(format: "label == 'More for Tram network'")).firstMatch.tap()
    app.buttons["Duplicate"].tap()
    XCTAssertTrue(app.staticTexts["Copied as \"Tram network (copy)\"."].waitForExistence(timeout: Journey.patience), "said")
    XCTAssertEqual(app.buttons["note action"].label, "Open", "with Open")
    let copy = home.buttons["Tram network (copy)"]
    XCTAssertTrue(copy.waitForExistence(timeout: Journey.patience), "beside it on Recent")
    home.buttons["More for Tram network (copy)"].tap()
    // The menu's, not the bar's Delete of a card.
    app.collectionViews.buttons["Delete"].tap()
    let asked = app.alerts["Delete the workspace?"]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience), "asked first")
    asked.buttons["Delete workspace"].tap()
    XCTAssertTrue(copy.waitForNonExistence(timeout: Journey.patience), "gone from Recent at once")
    // The note's own button: the bar has an Undo of its own, and the copy's note, with Open, may
    // still stand above this one.
    let undo = app.buttons.matching(identifier: "note action").matching(NSPredicate(format: "label == 'Undo'")).firstMatch
    XCTAssertTrue(app.staticTexts["Deleted \"Tram network (copy)\"."].waitForExistence(timeout: Journey.patience))
    keep("deleted")
    XCTAssertTrue(undo.exists, "with Undo")
    undo.tap()
    XCTAssertTrue(copy.waitForExistence(timeout: Journey.patience), "Undo brings it back")
    // Not undone: gone for good when its note goes, also once Home is opened again.
    home.buttons["More for Tram network (copy)"].tap()
    // The menu's, not the bar's Delete of a card.
    app.collectionViews.buttons["Delete"].tap()
    app.alerts["Delete the workspace?"].buttons["Delete workspace"].tap()
    let note = app.staticTexts["Deleted \"Tram network (copy)\"."]
    XCTAssertTrue(note.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(note.waitForNonExistence(timeout: Journey.patience), "its note goes")
    app.navigationBars["Home"].buttons["Close"].tap()
    more("Home")
    XCTAssertTrue(home.buttons["Tram network"].waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(home.buttons["Tram network (copy)"].exists, "deleted for good")
  }

  func new(_ typed: String) {
    more("New workspace")
    let asked = app.alerts["New workspace"]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience), "asked its name, nothing else")
    XCTAssertTrue(asked.textFields.firstMatch.waitForKeys())
    asked.textFields.firstMatch.typeText(typed)
    asked.buttons["Create"].tap()
    XCTAssertTrue(workspace.waitForLabel(typed))
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "open for editing")
  }

  /// A box added and named: the workspace's first change, which keeps it.
  func addBox() {
    app.buttons["Add"].tap()
    Journey.shape("Box", in: app).tap()
    XCTAssertTrue(card("Box").waitForExistence(timeout: Journey.patience))
    let field = app.textFields["Name"]
    XCTAssertTrue(field.waitForKeys())
    field.typeText("\n")
    XCTAssertTrue(app.staticTexts["kept"].waitForExistence(timeout: Journey.patience), "kept in this app")
  }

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

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
