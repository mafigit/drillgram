import XCTest

/// "From other workspaces" (J99 as far as the iPad has it): under More's "Import" on the Overview,
/// a sheet that lists the other workspaces of the app's folder, not the open one; those ticked and
/// gathered come onto the Overview as one change, said in the history's words, and one undo takes
/// them back. A source changed is brought again by "Update from sources", what changed as one
/// change. With no other workspace the sheet says so, and "New workspace" asks for one's name.
/// The teams' workspaces are planted in the folder before launch (`DRILLGRAM_FOLDER_FILES`).
@MainActor final class GatherJourney: XCTestCase {
  let app = XCUIApplication.journey()

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  func line(_ said: String) -> XCUIElement { app.descendants(matching: .any)["line: \(said)"] }
  var status: XCUIElement { app.staticTexts["change"] }
  var nameField: XCUIElement { app.textFields["Name"] }
  var undo: XCUIElement { app.buttons.matching(identifier: "Undo").firstMatch }

  /// A team's workspace file: its Overview a C4 diagram, so "+" offers C4's shapes first; its boxes
  /// there, and the lines between them by the boxes' ids (a name without its spaces).
  func team(_ name: String, _ boxes: [(kind: String, name: String)], _ lines: [(from: String, to: String, label: String)] = []) throws -> String {
    var entries = [#"{"id":"\#(UUID().uuidString.lowercased())","type":"change","at":"2026-12-28T10:00:00.000Z","event":{"type":"viewNotationSet","view":"landscape","notation":"c4"}}"#]
    entries += boxes.enumerated().map { at, box in
      #"{"id":"\#(UUID().uuidString.lowercased())","type":"change","at":"2026-12-28T10:00:00.000Z","event":{"type":"objectAdded","view":"landscape","kind":"\#(box.kind)","name":"\#(box.name)","at":{"x":\#(at * 320),"y":0}}}"#
    }
    entries += lines.map { line in
      #"{"id":"\#(UUID().uuidString.lowercased())","type":"change","at":"2026-12-28T10:00:01.000Z","event":{"type":"connected","view":"landscape","from":"\#(line.from)","to":"\#(line.to)","label":"\#(line.label)"}}"#
    }
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(#"{"format":"drillgram-workspace","version":1,"name":"\#(name)","entries":[\#(entries.joined(separator: ","))]}"#.utf8).write(to: file)
    return file.path
  }

  func launch(planting files: [String] = []) {
    continueAfterFailure = false
    if !files.isEmpty { app.launchEnvironment["DRILLGRAM_FOLDER_FILES"] = files.joined(separator: "\n") }
    app.launch()
    // The example, or with teams planted the one of them the app opens first.
    let open = app.descendants(matching: .any).matching(NSPredicate(format: "identifier IN %@", ["card: Customer", "card: Fleet Registry"])).firstMatch
    XCTAssertTrue(open.waitForExistence(timeout: Journey.patience), "a workspace open")
  }

  /// A text by its label, which may be longer than a query's identifier may be.
  func text(_ label: String) -> XCUIElement { app.staticTexts.matching(NSPredicate(format: "label == %@", label)).firstMatch }

  /// A workspace of its own, named, empty and open for editing.
  func new(_ name: String) {
    more("New workspace")
    let asked = app.alerts["New workspace"]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(asked.textFields.firstMatch.waitForKeys(), "the field has the cursor")
    asked.textFields.firstMatch.typeText(name)
    asked.buttons["Create"].tap()
    for name in ["Customer", "Fleet Registry"] { XCTAssertTrue(card(name).waitForNonExistence(timeout: Journey.patience), "empty") }
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  func gather() {
    more("Import")
    let item = app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "From other workspaces")).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "under Import")
    item.tap()
    XCTAssertTrue(app.navigationBars["Import from other workspaces"].waitForExistence(timeout: Journey.patience), "its sheet")
  }

  func testTheTeamsGatheredComeOntoTheOverviewAsOneChange() throws {
    let payments = try team("Payments team", [("person", "Customer"), ("softwareSystem", "Ride Platform")], [("Customer", "RidePlatform", "Uses")])
    let core = try team("Core team", [("softwareSystem", "Fleet Registry")])
    launch(planting: [payments, core])
    new("Bike Share landscape")
    gather()
    XCTAssertTrue(text("The people and software systems on the Overview of each workspace come here as linked boxes, with what connects them. Their names and descriptions stay theirs; Undo takes it back.").waitForExistence(timeout: Journey.patience), "its words")
    let (pay, team) = (app.switches["gather: Payments team"], app.switches["gather: Core team"])
    XCTAssertTrue(pay.waitForExistence(timeout: Journey.patience), "the other workspaces")
    XCTAssertTrue(team.exists)
    XCTAssertFalse(app.switches["gather: Bike Share landscape"].exists, "not the open one")
    XCTAssertFalse(app.buttons["Gather"].isEnabled, "none ticked yet")
    keep("listed")
    pay.switches.firstMatch.tap()
    team.switches.firstMatch.tap()
    app.buttons["Gather"].tap()
    for name in ["Customer", "Ride Platform", "Fleet Registry"] {
      XCTAssertTrue(card(name).waitForExistence(timeout: Journey.patience), "\(name) came in")
    }
    XCTAssertTrue(line("Customer → Ride Platform").waitForExistence(timeout: Journey.patience), "what connects them")
    XCTAssertTrue(status.label.hasPrefix("Gathered from"), status.label)
    keep("gathered")
    gather()
    XCTAssertTrue(app.staticTexts["Sources"].waitForExistence(timeout: Journey.patience), "the sources gathered")
    XCTAssertTrue(app.switches["gather: Payments team"].staticTexts["gathered"].exists, "marked")
    app.buttons["Cancel"].tap()
    undo.tap()
    XCTAssertTrue(card("Customer").waitForNonExistence(timeout: Journey.patience), "one undo takes it back")
    XCTAssertFalse(card("Fleet Registry").exists)
  }

  /// J99 step 5: in "Payments team" a box renamed and one added; "Update from sources" brings both
  /// as one change, the renamed box the same card with its line, said in the history's words.
  func testAnUpdateFromSourcesBringsWhatChangedAsOneChange() throws {
    let payments = try team("Payments team", [("person", "Customer"), ("softwareSystem", "Ride Platform")], [("Customer", "RidePlatform", "Uses")])
    let core = try team("Core team", [("softwareSystem", "Fleet Registry")])
    launch(planting: [payments, core])
    new("Bike Share landscape")
    gather()
    let pay = app.switches["gather: Payments team"]
    XCTAssertTrue(pay.waitForExistence(timeout: Journey.patience))
    pay.switches.firstMatch.tap()
    app.switches["gather: Core team"].switches.firstMatch.tap()
    app.buttons["Gather"].tap()
    XCTAssertTrue(card("Ride Platform").waitForExistence(timeout: Journey.patience), "gathered")
    // The team changes its own workspace.
    open("Payments team")
    XCTAssertTrue(card("Ride Platform").waitForExistence(timeout: Journey.patience))
    card("Ride Platform").tap()
    XCTAssertTrue(nameField.waitForExistence(timeout: Journey.patience))
    retype(nameField, "Bike Rentals")
    XCTAssertTrue(card("Bike Rentals").waitForExistence(timeout: Journey.patience), "renamed")
    app.buttons["Add"].tap()
    Journey.shape("Software System", in: app).tap()
    XCTAssertTrue(nameField.waitForValue(["Software System"]))
    XCTAssertTrue(nameField.waitForKeys(), "the name takes the keys")
    app.typeText("Docking Station\n")
    XCTAssertTrue(card("Docking Station").waitForExistence(timeout: Journey.patience), "added")
    open("Bike Share landscape")
    XCTAssertTrue(card("Ride Platform").waitForExistence(timeout: Journey.patience), "as gathered before")
    gather()
    let update = app.buttons["Update from sources"]
    XCTAssertTrue(update.waitForExistence(timeout: Journey.patience), "under Sources")
    keep("sources")
    update.tap()
    XCTAssertTrue(card("Bike Rentals").waitForExistence(timeout: Journey.patience), "the rename came")
    XCTAssertTrue(card("Docking Station").exists, "the new system came")
    XCTAssertFalse(card("Ride Platform").exists)
    XCTAssertTrue(line("Customer → Bike Rentals").exists, "the same box: its line kept")
    XCTAssertEqual(status.label, "Updated from 2 workspaces: 1 added, 1 changed")
    keep("updated")
    undo.tap()
    XCTAssertTrue(card("Ride Platform").waitForExistence(timeout: Journey.patience), "one undo takes the update back")
    XCTAssertFalse(card("Docking Station").exists)
  }

  func testWithNoOtherWorkspaceItSaysSoAndOffersANewOne() {
    launch()
    new("Bike Share landscape")
    gather()
    let says = "There is no other workspace to gather from yet. Give each team a workspace of its own, its people and systems on its Overview; then gather them here."
    XCTAssertTrue(text(says).waitForExistence(timeout: Journey.patience), "says so")
    app.buttons["New workspace"].tap()
    XCTAssertTrue(app.alerts["New workspace"].waitForExistence(timeout: Journey.patience), "asks for its name")
  }

  /// Another workspace of the folder opened from Home, open for editing as it was left.
  func open(_ name: String) {
    more("Home")
    let row = app.collectionViews["Recent"].buttons[name]
    XCTAssertTrue(row.waitForExistence(timeout: Journey.patience), "\(name) on Home")
    row.tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "\(name) open for editing")
  }

  /// Types into a field anew (EditJourney's `retype`): the cursor at its end, what it held deleted.
  func retype(_ field: XCUIElement, _ text: String) {
    field.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.9)).tap()
    let held = field.value as? String ?? ""
    XCTAssertTrue(field.waitForKeys(), "\(field.identifier) takes the keys")
    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: held.count) + text + "\n")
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
