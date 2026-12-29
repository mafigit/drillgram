import XCTest

/// Imports (J162, J182): "Import" under More offers the web's formats; a diagram typed or pasted, or
/// a file opened into the field, comes onto the view open as one change when "Import diagram" is
/// pressed, said in the history's words, and one undo takes it back. A drawing says what came and
/// what was left out ("Imported from draw.io"); what is no such diagram is said at the field in the
/// core's words, and the form stays. The file comes by its path (`DRILLGRAM_IMPORT_FILE`), as the
/// picker would answer: Files' picker is not driven here. A `.drawio.png` comes in as the file it
/// carries (J182).
@MainActor final class ImportJourney: XCTestCase {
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

  func testADiagramTypedComesInAsOneChangeAndOneUndoTakesItBack() {
    launch()
    importing("Mermaid")
    XCTAssertFalse(app.buttons["Import diagram"].isEnabled, "nothing to import yet")
    field.tap()
    field.typeText("C4Context\n  System(billing, \"Billing\")")
    app.buttons["Import diagram"].tap()
    XCTAssertTrue(card("Billing").waitForExistence(timeout: Journey.patience), "it came in")
    XCTAssertTrue(said(status, "Imported 1 object"), "said in the history's words: \(status.label)")
    XCTAssertTrue(card("Customer").exists, "beside what was there")
    app.buttons.matching(identifier: "Undo").firstMatch.tap()
    XCTAssertTrue(card("Billing").waitForNonExistence(timeout: Journey.patience), "one undo takes it back")
  }

  func testWhatIsNoDiagramIsSaidAtTheFieldAndTheFormStays() {
    launch()
    importing("draw.io")
    field.tap()
    field.typeText("<mxfile><nothing/></mxfile>")
    app.buttons["Import diagram"].tap()
    XCTAssertTrue(app.staticTexts["import problem"].waitForExistence(timeout: Journey.patience), "said at the field")
    XCTAssertTrue(app.navigationBars["draw.io"].exists, "the form stays")
    keep("refused")
    app.buttons["Cancel"].tap()
    XCTAssertFalse(app.buttons.matching(identifier: "Undo").firstMatch.isEnabled, "nothing changed")
  }

  func testADrawingSaysWhatCameAndWhatWasLeftOut() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drawio")
    try Data(Self.drawio.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_IMPORT_FILE"] = file.path
    launch()
    importing("draw.io")
    app.buttons["Open a file"].tap()
    XCTAssertTrue(app.buttons["Import diagram"].waitForEnabled(), "the file in the field")
    app.buttons["Import diagram"].tap()
    let report = app.alerts["Imported from draw.io"]
    XCTAssertTrue(report.waitForExistence(timeout: Journey.patience), "what came and what was left out")
    XCTAssertTrue(report.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", #"Left out: 1 other page ("Other")"#)).firstMatch.exists)
    keep("report")
    report.buttons["Close"].tap()
    XCTAssertTrue(card("Web App").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(card("Elsewhere").exists, "its first page only")
  }

  /// A diagram of draw.io's given where Mermaid was chosen (J182) is read as draw.io, and says so.
  func testADrawioFileGivenAsMermaidIsReadAsDrawio() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).txt")
    try Data(Self.drawio.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_IMPORT_FILE"] = file.path
    launch()
    importing("Mermaid")
    app.buttons["Open a file"].tap()
    XCTAssertTrue(app.buttons["Import diagram"].waitForEnabled(), "the file in the field")
    app.buttons["Import diagram"].tap()
    let report = app.alerts["Imported from draw.io"]
    XCTAssertTrue(report.waitForExistence(timeout: Journey.patience), "read as draw.io, and said so")
    report.buttons["Close"].tap()
    XCTAssertTrue(card("Web App").waitForExistence(timeout: Journey.patience))
  }

  /// The menu's formats (J162) in the core's order and groups.
  func testTheMenuOffersTheFormatsInTheirOrder() {
    launch()
    app.buttons["More"].tap()
    let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", ["Import", "More"])).firstMatch
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience))
    if found.label == "More" { found.tap() }
    app.collectionViews.buttons["Import"].tap()
    let names = ["Mermaid", "D2", "PlantUML", "Docker Compose", "Excalidraw", "draw.io", "XMI", "SysML v2"]
    let items = names.map { app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", $0)).firstMatch }
    XCTAssertTrue(items[0].waitForExistence(timeout: Journey.patience))
    for (one, next) in zip(items, items.dropFirst()) {
      XCTAssertLessThan(one.frame.minY, next.frame.minY, "\(one.label) before \(next.label)")
    }
    XCTAssertTrue(app.staticTexts["From other tools"].exists, "in their groups")
  }

  /// A `.drawio.png` (J182), exported with a copy of its diagram: it comes in as the file it carries.
  func testADrawioPngComesInAsTheFileItCarries() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drawio.png")
    try Self.png(carrying: Self.drawio).write(to: file)
    app.launchEnvironment["DRILLGRAM_IMPORT_FILE"] = file.path
    launch()
    importing("draw.io")
    app.buttons["Open a file"].tap()
    XCTAssertTrue(app.buttons["Import diagram"].waitForEnabled(), "the diagram it carries in the field")
    app.buttons["Import diagram"].tap()
    let report = app.alerts["Imported from draw.io"]
    XCTAssertTrue(report.waitForExistence(timeout: Journey.patience), "what came and what was left out")
    report.buttons["Close"].tap()
    XCTAssertTrue(card("Web App").waitForExistence(timeout: Journey.patience), "its first page came in")
  }

  /// A PNG that holds no diagram is said at the field in the core's words.
  func testAPngWithoutADiagramIsSaidAtTheField() throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).png")
    try Self.png(carrying: nil).write(to: file)
    app.launchEnvironment["DRILLGRAM_IMPORT_FILE"] = file.path
    launch()
    importing("draw.io")
    app.buttons["Open a file"].tap()
    let problem = app.staticTexts["import problem"]
    XCTAssertTrue(problem.waitForExistence(timeout: Journey.patience), "said at the field")
    XCTAssertTrue(problem.label.hasPrefix("This PNG holds no draw.io diagram."), problem.label)
    XCTAssertFalse(app.buttons["Import diagram"].isEnabled, "nothing to import")
  }

  /// A file too long to show (over 50,000 UTF-16 units of text, J197) is named with its size in
  /// place of the field and read whole; "Paste text instead" brings back what was typed before.
  func testAFileTooLongToShowIsNamedWithItsSizeAndReadWhole() throws {
    let long = String(repeating: "x", count: 60_000)
    app.launchEnvironment["DRILLGRAM_IMPORT_FILE"] = try Self.file("plan.mmd", "C4Context\n%% \(long)\n  System(billing, \"Billing\")\n")
    launch()
    importing("Mermaid")
    paste("C4Context")
    XCTAssertTrue(field.waitForValue(["C4Context"]), "in the field before")
    app.buttons["Open a file"].tap()
    XCTAssertTrue(app.staticTexts["This file is read whole. Its text is too long to show here:"].waitForExistence(timeout: Journey.patience), "named")
    let row = app.descendants(matching: .any)["File"]
    XCTAssertTrue(row.staticTexts["plan.mmd"].exists && row.staticTexts["60 KB"].exists, "its name and size: \(row.debugDescription)")
    XCTAssertFalse(field.exists, "in place of the field")
    keep("named")
    app.buttons["Paste text instead"].tap()
    XCTAssertTrue(field.waitForExistence(timeout: Journey.patience), "the field again")
    XCTAssertEqual(field.value as? String, "C4Context", "what was in it before")
    XCTAssertFalse(row.exists, "the file gone")
    app.buttons["Open a file"].tap()
    XCTAssertTrue(row.waitForExistence(timeout: Journey.patience), "named again")
    app.buttons["Import diagram"].tap()
    XCTAssertTrue(card("Billing").waitForExistence(timeout: Journey.patience), "read whole")
  }

  /// A named file that does not read says its name and line under its row, which stays; "Paste
  /// text instead" takes the words away with it.
  func testANamedFileThatDoesNotReadSaysItsNameAndLine() throws {
    let long = String(repeating: "x", count: 60_000)
    app.launchEnvironment["DRILLGRAM_IMPORT_FILE"] = try Self.file("shop.puml", "@startuml\n' \(long)\nrectangle {\n@enduml\n")
    launch()
    importing("PlantUML")
    app.buttons["Open a file"].tap()
    let row = app.descendants(matching: .any)["File"]
    XCTAssertTrue(row.waitForExistence(timeout: Journey.patience), "named")
    app.buttons["Import diagram"].tap()
    let problem = app.staticTexts["import problem"]
    XCTAssertTrue(problem.waitForExistence(timeout: Journey.patience), "said")
    XCTAssertEqual(problem.label, "shop.puml, line 3: Cannot read this line of a PlantUML diagram: rectangle {")
    XCTAssertTrue(row.exists, "the row stays")
    keep("named refused")
    app.buttons["Paste text instead"].tap()
    XCTAssertTrue(field.waitForExistence(timeout: Journey.patience), "the field again")
    XCTAssertFalse(problem.exists, "the words gone")
  }

  /// A paste too long to show, into the empty field, is named "Pasted text" with its size by its
  /// UTF-16 units, and a line it does not read is said by that name.
  func testAPasteTooLongToShowIsNamedPastedText() {
    launch()
    importing("PlantUML")
    paste("@startuml\n' \(String(repeating: "x", count: 60_000))\nrectangle {\n@enduml\n")
    XCTAssertTrue(app.staticTexts["This text is read whole. It is too long to show here:"].waitForExistence(timeout: Journey.patience), "named")
    let row = app.descendants(matching: .any)["Text"]
    XCTAssertTrue(row.staticTexts["Pasted text"].exists && row.staticTexts["60 KB"].exists, "its name and size: \(row.debugDescription)")
    XCTAssertFalse(field.exists, "in place of the field")
    app.buttons["Import diagram"].tap()
    let problem = app.staticTexts["import problem"]
    XCTAssertTrue(problem.waitForExistence(timeout: Journey.patience), "said")
    XCTAssertEqual(problem.label, "Pasted text, line 3: Cannot read this line of a PlantUML diagram: rectangle {")
    app.buttons["Paste text instead"].tap()
    XCTAssertTrue(field.waitForExistence(timeout: Journey.patience), "the field again")
    XCTAssertEqual(field.value as? String ?? "", "", "empty, as before the paste")
  }

  /// The text pasted into the empty field by its edit menu, as a person without a keyboard does.
  /// Not ⌘V from XCUITest's keys: on iPadOS 27.2 the first one into the field was lost (the second
  /// pasted), on 26.5 the system asked first about a paste from the test runner; and text typed by
  /// those keys turns the keyboard to a hardware one's bar, which the next touch turns back, moving
  /// the sheet under it (2026-12-28).
  /// The press is at a place of the field well away from the tap (more than 60 points) and once the
  /// field has the keys: else the two can be taken for a double tap and hold, which brings no menu.
  func paste(_ text: String) {
    UIPasteboard.general.string = text
    field.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.5)).tap()
    XCTAssertTrue(field.waitForKeys(), "the field has the keys")
    XCTAssertGreaterThan(field.frame.width * 0.8, 60, "the press far enough from the tap")
    field.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).press(forDuration: 1.2)
    let item = app.menuItems["Paste"]
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "the field's menu")
    item.tap()
  }

  /// A file of this name, in a folder of its own; its path, as the picker answers.
  static func file(_ name: String, _ text: String) throws -> String {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent(name)
    try Data(text.utf8).write(to: file)
    return file.path
  }

  /// A PNG of our own: its signature, a `tEXt` "mxfile" with the diagram as a URI component where
  /// one is given, as draw.io writes it, and its end; no check is read.
  static func png(carrying diagram: String?) -> Data {
    var data = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    var chunks: [(String, Data)] = [("IEND", Data())]
    if let diagram { chunks.insert(("tEXt", Data("mxfile\0\(diagram.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!)".utf8)), at: 0) }
    for (kind, body) in chunks {
      withUnsafeBytes(of: UInt32(body.count).bigEndian) { data.append(contentsOf: $0) }
      data.append(Data(kind.utf8))
      data.append(body)
      data.append(Data(count: 4))
    }
    return data
  }

  static let drawio = """
    <mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>\
    <mxCell id="a" value="Web App" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="120" height="60" as="geometry"/></mxCell>\
    <mxCell id="b" value="Orders DB" style="shape=cylinder3;" vertex="1" parent="1"><mxGeometry x="240" y="40" width="80" height="80" as="geometry"/></mxCell>\
    <mxCell id="e" value="Reads from" edge="1" source="a" target="b" parent="1"><mxGeometry relative="1" as="geometry"/></mxCell>\
    </root></mxGraphModel></diagram><diagram name="Other"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>\
    <mxCell id="c" value="Elsewhere" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>\
    </root></mxGraphModel></diagram></mxfile>
    """

  /// The form of a format under More's "Import"; where the bar is narrow the system's own overflow
  /// menu is "More", and the app's is an item in it.
  func importing(_ format: String) {
    app.buttons["More"].tap()
    let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", ["Import", "More"])).firstMatch
    XCTAssertTrue(found.waitForExistence(timeout: Journey.patience), "Import or More in the menu")
    if found.label == "More" {
      found.tap()
      XCTAssertTrue(app.collectionViews.buttons["Import"].waitForExistence(timeout: Journey.patience), "Import under More")
    }
    app.collectionViews.buttons["Import"].tap()
    let item = app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", format)).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "\(format) under Import")
    item.tap()
    XCTAssertTrue(app.navigationBars[format].waitForExistence(timeout: Journey.patience), "its form")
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
