import XCTest

/// The app read through as a user (#105, stage 4.2): Apple's accessibility audit on what is ours,
/// the largest text, a keyboard, and a workspace of 500 boxes.
@MainActor final class ReadThroughJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  /// The audit's issues of some kinds on our own elements (cards, lines, our panels' words); the
  /// system's bars are the system's.
  func audit(_ types: XCUIAccessibilityAuditType, of ours: @escaping (XCUIElement) -> Bool) throws -> [String] {
    var found: [String] = []
    try app.performAccessibilityAudit(for: types) { issue in
      guard let element = issue.element, ours(element) else { return true }
      var said = "\(issue.compactDescription): \(element.identifier) \(element.label)"
      if issue.auditType == .contrast {
        let (words, ratio) = self.evidence(of: issue, on: element)
        said += " " + words
        // The audit proposes, the pixels decide: the issue counts where the row's own pixels read
        // under 4.5 : 1, WCAG's limit for text of any size (3 : 1 would do for large text). The
        // audit refused "Colour" at 14.12 : 1, a row partly below the window (2026-12-23).
        if let ratio, ratio >= Self.least {
          XCTContext.runActivity(named: "overruled by its pixels: \(said)") { _ in }
          print("overruled by its pixels: \(said)")
          return true
        }
      }
      found.append(said)
      return true
    }
    return found
  }

  /// The least contrast text of ours has, measured on its pixels: WCAG's for text of any size.
  static let least = 4.5

  /// What a contrast issue was refused on, kept at once: the element's picture and the app's, both
  /// frames, the audit's words, and the contrast measured on the element's pixels as WCAG defines
  /// it (`Pixels.contrast`).
  func evidence(of issue: XCUIAccessibilityAuditIssue, on element: XCUIElement) -> (String, Double?) {
    guard element.exists else { return ("(the element was gone)", nil) }
    let picture = element.screenshot().image
    for (name, image) in [("contrast: element \(element.label)", picture), ("contrast: app", app.screenshot().image)] {
      let shot = XCTAttachment(image: image)
      shot.name = name
      shot.lifetime = .keepAlways
      add(shot)
    }
    let measured = Pixels(picture).contrast()
    let said = "measured \(measured.map { String(format: "%.2f : 1 (text %@ on %@)", $0.ratio, $0.text.description, $0.background.description) } ?? "nothing"); element \(element.frame), window \(app.windows.firstMatch.frame); \(issue.detailedDescription)"
    let note = XCTAttachment(string: said)
    note.name = "contrast: \(element.label)"
    note.lifetime = .keepAlways
    add(note)
    return (said, measured?.ratio)
  }

  /// Every line can be pressed: its element at least 44 points either way on the screen, as a
  /// card's is, fitted or zoomed.
  func testEveryLineIsLargeEnoughToPress() throws {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    let isLine = { (element: XCUIElement) in element.identifier.hasPrefix("line: ") }
    XCTAssertEqual(try audit(.hitRegion, of: isLine), [])
    card("Web Shop").doubleTap()
    XCTAssertTrue(card("Shop API").waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(try audit(.hitRegion, of: isLine), [])
  }

  /// At the largest text size the words of our panels are whole: the steps of a flow, the search.
  func testTheLargestTextIsNotCutShort() throws {
    app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Search"].tap()
    XCTAssertTrue(app.textFields["Search"].waitForKeys(), "the search takes the keys")
    app.typeText("shop")
    XCTAssertTrue(app.buttons["found: Shop API"].waitForExistence(timeout: Journey.patience))
    let found = { (element: XCUIElement) in element.identifier.hasPrefix("found: ") || element.label.contains("Web Shop") || element.label.contains("Software System") }
    XCTAssertEqual(try audit(.textClipped, of: found), [])
    keep("search, largest text")
    app.buttons["found: Shop API"].tap()
    openViewMenu()
    app.buttons["view: Shop API: Checkout"].tap()
    XCTAssertTrue(app.buttons["Play flow"].waitForExistence(timeout: Journey.patience))
    app.buttons["Play flow"].tap()
    let flow = app.otherElements["Flow"].frame
    let inFlow = { (element: XCUIElement) in flow.contains(CGPoint(x: element.frame.midX, y: element.frame.midY)) }
    XCTAssertEqual(try audit([.textClipped, .hitRegion], of: inFlow), [])
    keep("flow, largest text")
  }

  /// What is selected is said in words dark enough to read on the bar.
  func testWhatIsSelectedIsReadable() throws {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    card("Customer").tap()
    XCTAssertEqual(try audit(.contrast, of: { $0.identifier == "selection" || $0.identifier == "workspace" }), [])
  }

  /// The inspector reads at the largest text in the dark (#105, stage 4.4): its words whole, dark
  /// enough, every control large enough to press.
  func testTheInspectorReadsAtTheLargestTextInTheDark() throws {
    // Dark by the app's own style: the simulator's appearance stays.
    app.launchArguments += ["-DrillgramAppearance", "dark"]
    app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    card("Customer").tap()
    let name = app.textFields["Name"]
    XCTAssertTrue(name.waitForExistence(timeout: Journey.patience))
    keep("inspector, largest text, dark")
    let column = app.navigationBars["Box"].frame.minX
    let inInspector = { (element: XCUIElement) in element.frame.minX >= column - 1 && element.frame.width > 0 }
    XCTAssertEqual(try audit([.textClipped, .contrast, .hitRegion], of: inInspector), [])
    // Scrolled on, the rows below are read whole: the audit hardly looks at a row the window's edge
    // cuts off, which "Colour" was there since a person has no technology row.
    // A row scrolled under the inspector's bar is the system's to fade (its scroll edge), not ours.
    let form = app.collectionViews.firstMatch
    let window = app.windows.firstMatch.frame
    let bar = app.navigationBars["Box"].frame.maxY
    let inSight = { (element: XCUIElement) in inInspector(element) && element.frame.minY >= bar }
    var colourWhole = false
    for step in 1...2 {
      form.swipeUp(velocity: .slow)
      XCTAssertEqual(try audit([.contrast], of: inSight), [], "scrolled \(step)")
      let colour = app.staticTexts["Colour"]
      colourWhole = colourWhole || (colour.exists && window.contains(colour.frame))
    }
    XCTAssertTrue(colourWhole, "the colour's row was read whole")
  }

  /// Home's words are dark enough to read, its rows' second lines too, in light and in dark (J132).
  func testHomeIsReadableInLight() throws { try homeIsReadable(dark: false) }
  func testHomeIsReadableInDark() throws { try homeIsReadable(dark: true) }

  func homeIsReadable(dark: Bool) throws {
    if dark { app.launchArguments += ["-DrillgramAppearance", "dark"] }
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["More"].tap()
    let new = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", ["New workspace", "More"])).firstMatch
    XCTAssertTrue(new.waitForExistence(timeout: Journey.patience))
    if new.label == "More" { new.tap() }
    app.collectionViews.buttons["New workspace"].tap()
    let asked = app.alerts["New workspace"]
    XCTAssertTrue(asked.textFields.firstMatch.waitForKeys())
    asked.textFields.firstMatch.typeText("Harbour map")
    asked.buttons["Create"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    app.buttons["More"].tap()
    let home = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", ["Home", "More"])).firstMatch
    XCTAssertTrue(home.waitForExistence(timeout: Journey.patience))
    if home.label == "More" { home.tap() }
    app.collectionViews.buttons["Home"].tap()
    let recent = app.collectionViews["Recent"]
    XCTAssertTrue(recent.buttons["Harbour map"].waitForExistence(timeout: Journey.patience))
    keep(dark ? "home, dark" : "home, light")
    let sheet = recent.frame
    XCTAssertEqual(try audit(.contrast, of: { sheet.contains($0.frame) && $0.frame.width > 0 }), [])
  }

  /// ⌘K on a keyboard opens the search, its field ready to type in.
  func testCommandKOpensTheSearch() {
    app.launchArguments += ["-DrillgramKeysReport"]
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    let opened = press("k", holding: .command, in: app) { app.textFields["Search"].waitForExistence(timeout: Journey.patience) }
    if !opened { attachKeys(app, "⌘K, no search") }
    XCTAssertTrue(opened, "⌘K opened the search")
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
    XCTAssertTrue(app.textFields["Search"].waitForKeys(), "the search takes the keys")
    app.typeText("Box 262")
    app.buttons["found: Box 262"].tap()
    XCTAssertTrue(card("Box 262").wait(for: \.isSelected, toEqual: true, timeout: Journey.patience))
    let before = card("Box 262").frame
    app.swipeLeft()
    XCTAssertNotEqual(card("Box 262").frame.minX, before.minX, "the view pans")
    keep("500 boxes")
  }

  /// The menu View, in the bar or, where the largest text leaves the bar no room, under the
  /// system's own overflow menu "More".
  func openViewMenu() {
    let inBar = app.buttons["View"]
    if inBar.exists, inBar.isHittable {
      inBar.tap()
    } else {
      app.buttons["More"].tap()
      let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", ["View", "More"])).firstMatch
      XCTAssertTrue(found.waitForExistence(timeout: Journey.patience), "View or More in the overflow")
      if found.label == "More" { found.tap() }
      app.collectionViews.buttons["View"].tap()
    }
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
