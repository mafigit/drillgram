import XCTest

/// SysML v2 text imported (J141): "SysML v2", last under More's "Import", reads the text typed or
/// a file opened into the field with "Import model"; each package comes onto the view open as one
/// change, said in the history's words, and one undo takes it back. The lines whose names find
/// nothing are said after it ("Imported from SysML v2"); a text that does not read is said at the
/// field with its line and column, and the form stays with the text to mend. Several files picked
/// together are read as one model (J150).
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
    app.launchEnvironment["DRILLGRAM_IMPORT_FILES"] = file.path
    launch()
    importingSysml()
    // One file picked alone goes into the field (J150).
    app.buttons["Open files"].tap()
    XCTAssertTrue(app.buttons["Import model"].waitForEnabled(), "the file in the field")
    app.buttons["Import model"].tap()
    let report = app.alerts["Imported from SysML v2"]
    XCTAssertTrue(report.waitForExistence(timeout: Journey.patience), "the lines left out")
    XCTAssertTrue(report.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Engine")).firstMatch.exists)
    keep("report")
    report.buttons["Close"].tap()
    XCTAssertTrue(card("A").waitForExistence(timeout: Journey.patience), "what reads came in")
  }

  /// A model's files picked together (J150), as a tablet picks them where the web opens a folder:
  /// listed in the order they are read, they come in as one model and one change, a name of one
  /// found in another, and one undo takes them all back.
  func testFilesPickedTogetherComeInAsOneModel() throws {
    app.launchEnvironment["DRILLGRAM_IMPORT_FILES"] = try files([
      "Vehicle.sysml": "private import Ports::*;\npart def Vehicle {\n    attribute mass : Real;\n    port fuel : FuelPort;\n}\n",
      "SportsCar.sysml": "part def SportsCar :> Vehicle;\n",
      "Ports.sysml": "package Ports {\n    port def FuelPort;\n}\n",
    ])
    launch()
    importingSysml()
    app.buttons["Open files"].tap()
    XCTAssertTrue(app.staticTexts["These 3 files are read as one model, in this order:"].waitForExistence(timeout: Journey.patience), "listed")
    let rows = ["Ports.sysml", "SportsCar.sysml", "Vehicle.sysml"].map { app.staticTexts[$0] }
    XCTAssertTrue(rows.allSatisfy(\.exists), "each by its name")
    XCTAssertLessThan(rows[0].frame.minY, rows[1].frame.minY, "in the order of their names")
    XCTAssertLessThan(rows[1].frame.minY, rows[2].frame.minY)
    keep("listed")
    app.buttons["Import model"].tap()
    XCTAssertTrue(card("Vehicle").waitForExistence(timeout: Journey.patience), "one model came in")
    XCTAssertTrue(card("SportsCar").exists, "the part def of another file")
    XCTAssertTrue(card("Ports").exists)
    XCTAssertTrue(said(status, "Imported"), "said in the history's words: \(status.label)")
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    XCTAssertTrue(card("Vehicle").waitForNonExistence(timeout: Journey.patience), "one undo takes it all back")
    XCTAssertFalse(card("SportsCar").exists)
    XCTAssertFalse(card("Ports").exists)
  }

  /// A file of those picked that does not read (J150) is named at the field with its line and
  /// column; the form stays, and nothing comes in.
  func testAFileThatDoesNotReadIsNamedAtTheField() throws {
    app.launchEnvironment["DRILLGRAM_IMPORT_FILES"] = try files([
      "Car.sysml": "part def Car;\n",
      "Engine.sysml": "part def Engine {\n    part piston : ;\n}\n",
    ])
    launch()
    importingSysml()
    app.buttons["Open files"].tap()
    XCTAssertTrue(app.staticTexts["These 2 files are read as one model, in this order:"].waitForExistence(timeout: Journey.patience), "listed")
    app.buttons["Import model"].tap()
    let problem = app.staticTexts["import problem"]
    XCTAssertTrue(problem.waitForExistence(timeout: Journey.patience), "said at the field")
    XCTAssertTrue(problem.label.hasPrefix("Engine.sysml, line 2, column 19:"), "the file, its line and column: \(problem.label)")
    XCTAssertTrue(problem.label.hasSuffix("Nothing was imported: mend the file and import it again."), problem.label)
    XCTAssertTrue(app.navigationBars["SysML v2"].exists, "the form stays")
    app.buttons["Cancel"].tap()
    XCTAssertFalse(card("Car").exists, "nothing came in")
  }

  /// A file picked alone that is too long to show (J197) is named with its size in place of the
  /// field; a line it does not read is said by its name, with the file to mend.
  func testAFileTooLongToShowIsNamedAndItsLineSaidByItsName() throws {
    let long = String(repeating: "x", count: 60_000)
    app.launchEnvironment["DRILLGRAM_IMPORT_FILES"] = try files(["robots.sysml": "package Robots {\n  // \(long)\n  part arm : Arm [;\n}\n"])
    launch()
    importingSysml()
    app.buttons["Open files"].tap()
    XCTAssertTrue(app.staticTexts["This file is read whole. Its text is too long to show here:"].waitForExistence(timeout: Journey.patience), "named")
    let row = app.descendants(matching: .any)["File"]
    XCTAssertTrue(row.staticTexts["robots.sysml"].exists && row.staticTexts["60 KB"].exists, "its name and size: \(row.debugDescription)")
    app.buttons["Import model"].tap()
    let problem = app.staticTexts["import problem"]
    XCTAssertTrue(problem.waitForExistence(timeout: Journey.patience), "said")
    XCTAssertEqual(problem.label, "robots.sysml, line 3, column 19: Expected an expression, found ';'. Nothing was imported: mend the file and import it again.")
    XCTAssertTrue(row.exists, "the row stays")
  }

  /// A folder chosen (J150): its `.sysml` files and those of its folders listed by their paths in the
  /// order they are read, its README left out, and read as one model, one undo taking all back.
  func testAFolderComesInAsOneModelItsOtherFilesLeftOut() throws {
    app.launchEnvironment["DRILLGRAM_IMPORT_FOLDER"] = try folder("garage", [
      "Vehicle.sysml": "private import Ports::*;\npart def Vehicle {\n    attribute mass : Real;\n    port fuel : FuelPort;\n}\n",
      "cars/SportsCar.sysml": "part def SportsCar :> Vehicle;\n",
      "ports/Ports.sysml": "package Ports {\n    port def FuelPort;\n}\n",
      "README.md": "# Our garage\n",
    ])
    launch()
    importingSysml()
    app.buttons["Open a folder"].tap()
    XCTAssertTrue(app.staticTexts["These 3 files are read as one model, in this order:"].waitForExistence(timeout: Journey.patience), "listed")
    let rows = ["garage/Vehicle.sysml", "garage/cars/SportsCar.sysml", "garage/ports/Ports.sysml"].map { app.staticTexts[$0] }
    XCTAssertTrue(rows.allSatisfy(\.exists), "each by its path")
    XCTAssertLessThan(rows[0].frame.minY, rows[1].frame.minY, "in the order they are read")
    XCTAssertLessThan(rows[1].frame.minY, rows[2].frame.minY)
    XCTAssertFalse(app.staticTexts["garage/README.md"].exists, "the README is not read")
    keep("a folder")
    app.buttons["Import model"].tap()
    XCTAssertTrue(card("Vehicle").waitForExistence(timeout: Journey.patience), "one model came in")
    XCTAssertTrue(card("SportsCar").exists)
    XCTAssertTrue(card("Ports").exists)
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    XCTAssertTrue(card("Vehicle").waitForNonExistence(timeout: Journey.patience), "one undo takes it all back")
  }

  /// A folder whose file does not read (J150): the file named at the field by its path, with its line
  /// and column; the form stays, and nothing comes in.
  func testAFolderWithAFileThatDoesNotReadNamesIt() throws {
    app.launchEnvironment["DRILLGRAM_IMPORT_FOLDER"] = try folder("broken", [
      "Car.sysml": "part def Car;\n",
      "parts/Engine.sysml": "part def Engine {\n    part piston : ;\n}\n",
    ])
    launch()
    importingSysml()
    app.buttons["Open a folder"].tap()
    XCTAssertTrue(app.staticTexts["These 2 files are read as one model, in this order:"].waitForExistence(timeout: Journey.patience))
    app.buttons["Import model"].tap()
    let problem = app.staticTexts["import problem"]
    XCTAssertTrue(problem.waitForExistence(timeout: Journey.patience), "said at the field")
    XCTAssertTrue(problem.label.hasPrefix("broken/parts/Engine.sysml, line 2, column 19"), problem.label)
    XCTAssertTrue(problem.label.hasSuffix("Nothing was imported: mend the file and import it again."), problem.label)
    app.buttons["Cancel"].tap()
    XCTAssertFalse(card("Car").exists, "nothing came in")
  }

  /// Words that start no SysML (J175) are told so in plain words, not as what the parser expected
  /// where; the text stays, nothing comes in. Its steps on Home and with examples are not the iPad's yet.
  func testWordsThatStartNoSysmlAreToldSoInPlainWords() {
    launch()
    importingSysml()
    field.tap()
    field.typeText("Hello world, this is my robot.")
    app.buttons["Import model"].tap()
    let problem = app.staticTexts["import problem"]
    XCTAssertTrue(problem.waitForExistence(timeout: Journey.patience), "said at the field")
    XCTAssertEqual(problem.label, "This does not read as SysML v2: a model starts with a package or a definition, as \"package Robots {\" or \"part def Arm;\" do. Nothing was imported.")
    XCTAssertTrue(field.waitForValue(["Hello world, this is my robot."]), "the text stays: \(String(describing: field.value))")
    XCTAssertEqual(app.buttons.matching(identifier: "Undo").firstMatch.isEnabled, false, "nothing came in")
  }

  /// A folder named `name` of these files by their paths in it; its path, as the picker answers.
  func folder(_ name: String, _ texts: [String: String]) throws -> String {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent(name)
    for (path, text) in texts {
      let file = root.appendingPathComponent(path)
      try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
      try Data(text.utf8).write(to: file)
    }
    return root.path
  }

  /// The files written to a folder of their own; their paths, one a line, as the picker answers.
  func files(_ texts: [String: String]) throws -> String {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return try texts.map { name, text in
      let file = folder.appendingPathComponent(name)
      try Data(text.utf8).write(to: file)
      return file.path
    }.joined(separator: "\n")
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
