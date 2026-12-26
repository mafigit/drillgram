import XCTest

/// SysML v2 text imported (J141): "SysML v2", last under More's "Import", reads the text typed or
/// a file opened into the field with "Import model"; each package comes onto the view open as one
/// change, said in the history's words, and one undo takes it back. The lines whose names find
/// nothing are said after it ("Imported from SysML v2"); a text that does not read is said at the
/// field with its line and column, and the form stays with the text to mend.
@MainActor final class SysmlImportJourney: XCTestCase {
  let app = XCUIApplication.journey()

  func launch() {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  var status: XCUIElement { app.staticTexts["change"] }
  var field: XCUIElement { app.textViews["Diagram to import"].exists ? app.textViews["Diagram to import"] : app.textFields["Diagram to import"] }

  func testPackagesComeInAsOneChangeAndOneUndoTakesThemBack() {
    launch()
    importingSysml()
    XCTAssertFalse(app.buttons["Import model"].isEnabled, "nothing to import yet")
    field.tap()
    field.typeText("package Vehicles {\npart def Vehicle;\n}\npackage Power {\npart def Battery;\n}")
    app.buttons["Import model"].tap()
    XCTAssertTrue(card("Vehicles").waitForExistence(timeout: Journey.patience), "a package came in")
    XCTAssertTrue(card("Power").exists, "and the other")
    XCTAssertTrue(said(status, "Imported"), "said in the history's words: \(status.label)")
    XCTAssertTrue(card("Customer").exists, "beside what was there")
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    XCTAssertTrue(card("Vehicles").waitForNonExistence(timeout: Journey.patience), "one undo takes it back")
    XCTAssertFalse(card("Power").exists)
  }

  func testATextThatDoesNotReadIsSaidAtTheFieldWithItsLine() {
    launch()
    importingSysml()
    field.tap()
    field.typeText("package Vehicles {\npart def Vehicle;\npart engine : ;\n}")
    app.buttons["Import model"].tap()
    let problem = app.staticTexts["import problem"]
    XCTAssertTrue(problem.waitForExistence(timeout: Journey.patience), "said at the field")
    XCTAssertTrue(problem.label.hasPrefix("Line 3, column "), "its line and column: \(problem.label)")
    XCTAssertTrue(problem.label.hasSuffix("Nothing was imported: mend the text and import it again."), problem.label)
    XCTAssertTrue(app.navigationBars["SysML v2"].exists, "the form stays")
    keep("refused")
    app.buttons["Cancel"].tap()
    XCTAssertFalse(card("Vehicles").exists, "nothing came in")
  }

  func testANameThatFindsNothingIsSaidAfterIt() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).sysml")
    try Data("package A {\n    part def Engine;\n}\npackage B {\n    part def Car :> Engine;\n}\n".utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_IMPORT_FILE"] = file.path
    launch()
    importingSysml()
    app.buttons["Open a file"].tap()
    XCTAssertTrue(app.buttons["Import model"].waitForEnabled(), "the file in the field")
    app.buttons["Import model"].tap()
    let report = app.alerts["Imported from SysML v2"]
    XCTAssertTrue(report.waitForExistence(timeout: Journey.patience), "the lines left out")
    XCTAssertTrue(report.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Engine")).firstMatch.exists)
    keep("report")
    report.buttons["Close"].tap()
    XCTAssertTrue(card("A").waitForExistence(timeout: Journey.patience), "what reads came in")
  }

  /// SysML v2's form under More's "Import", the last of its items; where the bar is narrow the
  /// system's own overflow menu is "More", and the app's is an item in it.
  func importingSysml() {
    app.buttons["More"].tap()
    let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", ["Import", "More"])).firstMatch
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience), "Import or More in the menu")
    if found.label == "More" {
      found.tap()
      XCTAssertTrue(app.collectionViews.buttons["Import"].waitForExistence(timeout: Journey.patience), "Import under More")
    }
    app.collectionViews.buttons["Import"].tap()
    let items = app.collectionViews.buttons
    let item = items.matching(NSPredicate(format: "label BEGINSWITH %@", "SysML v2")).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "SysML v2 under Import")
    let xmi = items.matching(NSPredicate(format: "label BEGINSWITH %@", "XMI")).firstMatch
    XCTAssertGreaterThan(item.frame.minY, xmi.frame.minY, "last, after XMI")
    item.tap()
    XCTAssertTrue(app.navigationBars["SysML v2"].waitForExistence(timeout: Journey.patience), "its form")
  }

  /// Whether the element's words come to have these in them, within the patience.
  func said(_ element: XCUIElement, _ words: String) -> Bool {
    let done = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", words), object: element)
    return XCTWaiter().wait(for: [done], timeout: Journey.patience) == .completed
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
