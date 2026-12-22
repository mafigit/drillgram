import XCTest

/// The app read through as a user (#105, stage 4.2): Apple's accessibility audit on what is ours,
/// the largest text, a keyboard, and a workspace of 500 boxes.
@MainActor final class ReadThroughJourney: XCTestCase {
  let app = XCUIApplication()

  override func setUp() async throws {
    continueAfterFailure = false
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  /// The audit's issues of some kinds on our own elements (cards, lines, our panels' words); the
  /// system's bars are the system's.
  func audit(_ types: XCUIAccessibilityAuditType, of ours: @escaping (XCUIElement) -> Bool) throws -> [String] {
    var found: [String] = []
    try app.performAccessibilityAudit(for: types) { issue in
      if let element = issue.element, ours(element) { found.append("\(issue.compactDescription): \(element.identifier) \(element.label)") }
      return true
    }
    return found
  }

  /// Every line can be pressed: its element at least 44 points either way on the screen, as a
  /// card's is, fitted or zoomed.
  func testEveryLineIsLargeEnoughToPress() throws {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    let isLine = { (element: XCUIElement) in element.identifier.hasPrefix("line: ") }
    XCTAssertEqual(try audit(.hitRegion, of: isLine), [])
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: 5))
    XCTAssertEqual(try audit(.hitRegion, of: isLine), [])
  }

  /// At the largest text size the words of our panels are whole: the steps of a flow, the search.
  func testTheLargestTextIsNotCutShort() throws {
    app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    app.buttons["Search"].tap()
    app.typeText("shop")
    XCTAssertTrue(app.buttons["found: Shop API"].waitForExistence(timeout: 5))
    let found = { (element: XCUIElement) in element.identifier.hasPrefix("found: ") || element.label.contains("Web Shop") || element.label.contains("Software System") }
    XCTAssertEqual(try audit(.textClipped, of: found), [])
    keep("search, largest text")
    app.buttons["found: Shop API"].tap()
    app.buttons["View"].tap()
    app.buttons["view: Shop API: Checkout"].tap()
    XCTAssertTrue(app.buttons["Play flow"].waitForExistence(timeout: 5))
    app.buttons["Play flow"].tap()
    let flow = app.otherElements["Flow"].frame
    let inFlow = { (element: XCUIElement) in flow.contains(CGPoint(x: element.frame.midX, y: element.frame.midY)) }
    XCTAssertEqual(try audit([.textClipped, .hitRegion], of: inFlow), [])
    keep("flow, largest text")
  }

  /// What is selected is said in words dark enough to read on the bar.
  func testWhatIsSelectedIsReadable() throws {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    card("Customer").tap()
    XCTAssertEqual(try audit(.contrast, of: { $0.identifier == "selection" || $0.identifier == "workspace" }), [])
  }

  /// The inspector reads at the largest text in the dark (#105, stage 4.4): its words whole, dark
  /// enough, every control large enough to press.
  func testTheInspectorReadsAtTheLargestTextInTheDark() throws {
    XCUIDevice.shared.appearance = .dark
    defer { XCUIDevice.shared.appearance = .light }
    app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    app.buttons["Edit"].tap()
    card("Customer").tap()
    let name = app.textFields["Name"]
    XCTAssertTrue(name.waitForExistence(timeout: 5))
    keep("inspector, largest text, dark")
    let column = app.navigationBars["Box"].frame.minX
    let inInspector = { (element: XCUIElement) in element.frame.minX >= column - 1 && element.frame.width > 0 }
    XCTAssertEqual(try audit([.textClipped, .contrast, .hitRegion], of: inInspector), [])
  }

  /// ⌘K on a keyboard opens the search, its field ready to type in.
  func testCommandKOpensTheSearch() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    app.typeKey("k", modifierFlags: .command)
    XCTAssertTrue(app.textFields["Search"].waitForExistence(timeout: 5))
  }

  /// A workspace of 500 boxes opens, every box a card one can find, and the view pans.
  func testFiveHundredBoxesOpenAndPan() throws {
    let entries = (0..<500).map { i in
      #"{"id":"e\#(i)","type":"change","at":"2026-12-22T10:00:00.000Z","event":{"type":"objectAdded","view":"landscape","kind":"softwareSystem","name":"Box \#(i)","at":{"x":\#((i % 25) * 300),"y":\#((i / 25) * 200)}}}"#
    }
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(#"{"format":"drillgram-workspace","version":1,"name":"Five hundred","entries":[\#(entries.joined(separator: ","))]}"#.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = file.path
    app.launch()
    XCTAssertTrue(app.staticTexts["Five hundred"].waitForExistence(timeout: 60))
    XCTAssertTrue(card("Box 499").waitForExistence(timeout: 60))
    // Zoomed in as the search goes to a box (at 1×): XCUITest pinches a card no further than its size.
    app.buttons["Search"].tap()
    XCTAssertTrue(app.textFields["Search"].waitForExistence(timeout: 5))
    app.typeText("Box 262")
    app.buttons["found: Box 262"].tap()
    XCTAssertTrue(card("Box 262").wait(for: \.isSelected, toEqual: true, timeout: 10))
    let before = card("Box 262").frame
    app.swipeLeft()
    XCTAssertNotEqual(card("Box 262").frame.minX, before.minX, "the view pans")
    keep("500 boxes")
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
