import XCTest

/// The Markdown pad (#122): a box's description written with the pad's keys, its words typed, and
/// read on the card; the pad's two pages, the keyboard back, undo; the sticky note's field too.
@MainActor final class MarkdownPadJourney: XCTestCase {
  let app = XCUIApplication.journey()

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Ad Network").waitForExistence(timeout: Journey.patience))
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  /// A key of the bar or the pad, by its name ("Bold"); Link is in both.
  func key(_ name: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: "pad: \(name)").firstMatch }
  /// Whether a field of Markdown takes the keys: its bar stands over the keyboard. Not the keyboard
  /// itself: a simulator has one plugged in, and iOS then may keep the one on the screen folded for
  /// good (2026-12-29).
  func takesKeys() -> Bool { key("Blocks").waitForExistence(timeout: Journey.patience) }
  func field(_ title: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@ AND elementType IN %@", title, [XCUIElement.ElementType.textView.rawValue, XCUIElement.ElementType.textField.rawValue])).firstMatch
  }

  func press(_ name: String, _ times: Int = 1) {
    for _ in 0..<times {
      XCTAssertTrue(key(name).waitForExistence(timeout: Journey.patience), "\(name) on the pad")
      key(name).tap()
    }
  }

  func until(_ element: XCUIElement, value: String) -> Bool {
    let met = Expected(predicate: NSPredicate(format: "value == %@", value), object: element)
    return Waiter().wait(for: [met], timeout: Journey.patience) == .completed
  }

  func testADescriptionWrittenWithThePadIsReadOnTheCard() {
    app.buttons["Edit"].tap()
    card("Ad Network").tap()
    let about = field("Description")
    XCTAssertTrue(about.waitForExistence(timeout: Journey.patience))
    about.tap()
    XCTAssertTrue(takesKeys(), "the keyboard first")
    XCTAssertFalse(key("Line up").exists, "no pad yet")
    // "+ lines": the second page in the keyboard's place; its keys select all, and delete it.
    press("Blocks")
    XCTAssertTrue(key("Line up").waitForExistence(timeout: Journey.patience), "the pad's second page")
    XCTAssertFalse(app.keyboards.firstMatch.exists, "in the keyboard's place")
    XCTAssertTrue(key("Blocks").isSelected)
    keep("page 2")
    press("Select", 3)
    press("Delete")
    XCTAssertTrue(until(about, value: ""), "all selected and deleted: \(String(describing: about.value))")
    // Swiped across, the first page.
    // Swiped across the pad above its dots, where no key is.
    let dots = app.descendants(matching: .any)["pad: page"].coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    dots.withOffset(CGVector(dx: -150, dy: -24)).press(forDuration: 0.05, thenDragTo: dots.withOffset(CGVector(dx: 250, dy: -24)), withVelocity: .fast, thenHoldForDuration: 0)
    let swiped = Expected(predicate: NSPredicate(format: "label == 'Page 1 of 2'"), object: app.descendants(matching: .any)["pad: page"])
    XCTAssertEqual(Waiter().wait(for: [swiped], timeout: Journey.patience), .completed, "page 1 by a swipe")
    XCTAssertTrue(key("Heading 1").isHittable)
    // "Aa" is now the one on: pressed, the keyboard back, to type the words.
    XCTAssertTrue(key("Text styles").isSelected && !key("Blocks").isSelected)
    press("Text styles")
    XCTAssertTrue(key("Heading 1").waitForNonExistence(timeout: Journey.patience), "the keyboard again, the pad gone")
    XCTAssertTrue(takesKeys(), "the keys still the field's")
    about.typeText("Prices")
    press("Text styles")
    keep("page 1")
    press("Heading 2")
    XCTAssertTrue(until(about, value: "## Prices"))
    XCTAssertTrue(key("Heading 2").isSelected, "the kind of the cursor's line is filled")
    press("Text styles")
    about.typeText("\nFast")
    press("Text styles")
    press("Bold")
    XCTAssertTrue(until(about, value: "## Prices\n**Fast**"), "the word the cursor is at, bold")
    XCTAssertTrue(key("Bold").isSelected)
    // Undo and Redo in the bar: the press, one step.
    press("Undo")
    XCTAssertTrue(until(about, value: "## Prices\nFast"), "undone")
    press("Redo")
    XCTAssertTrue(until(about, value: "## Prices\n**Fast**"), "done again")
    press("Text styles")
    about.typeText(" delivery\none")
    press("Text styles")
    press("Bulleted list")
    press("Text styles")
    // The keyboard's return in a list item: the next item.
    about.typeText("\ntwo\n\nOur site")
    XCTAssertTrue(until(about, value: "## Prices\n**Fast** delivery\n- one\n- two\n\nOur site"), "\(String(describing: about.value))")
    press("Link")
    about.typeText("https://example.org")
    XCTAssertTrue(until(about, value: "## Prices\n**Fast** delivery\n- one\n- two\n\nOur [site](https://example.org)"))
    keep("written")
    app.buttons["Done typing"].tap()
    // On the card, as the canvas reads it: the words, none of their marks.
    let read = Expected(predicate: NSPredicate(format: "value == %@", "Prices\nFast delivery\none\ntwo\nOur site"), object: card("Ad Network"))
    XCTAssertEqual(Waiter().wait(for: [read], timeout: Journey.patience), .completed, "read on the card: \(String(describing: card("Ad Network").value))")
    keep("on the card")
  }

  func testTheStickyNotesTextHasThePad() {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    app.buttons["Add"].tap()
    app.buttons["Sticky note"].tap()
    let text = field("Text")
    XCTAssertTrue(until(text, value: "Sticky note"), "its words selected to type over")
    press("Text styles")
    press("Bold")
    XCTAssertTrue(until(text, value: "**Sticky note**"), "the words selected, bold")
    app.buttons["Done typing"].tap()
    XCTAssertTrue(card("Sticky note").waitForExistence(timeout: Journey.patience), "the note reads its words")
  }

  override func tearDown() async throws {
    XCUIDevice.shared.orientation = .portrait
    XCUIDevice.shared.appearance = .light
  }

  static let pageOne = ["Heading 1", "Heading 2", "Heading 3", "Heading 4", "Heading 5", "Body", "Bold", "Italic", "Strikethrough", "Code",
                        "Bulleted list", "Numbered list", "Task list", "Outdent", "Indent", "Delete", "Link", "Return"]
  static let pageTwo = ["Line up", "Line down", "Outdent", "Indent", "Bulleted list", "Numbered list", "Task list", "Code block", "Rule", "Quote", "Table",
                        "Cursor up", "Cursor left", "Cursor right", "Cursor down", "Delete line", "Select", "Delete", "Return"]

  /// Every key of the page there, at least 44 points each way, none cut off by the window or the
  /// pad's foot (its page dots), and the field typed in above the bar. (The system's audit of cut
  /// words ends the typing: the screenshots show the words.)
  func everyKey(_ names: [String], _ said: String) {
    let foot = key("page").frame.minY
    for name in names {
      let k = key(name)
      XCTAssertTrue(k.exists, "\(name), \(said)")
      XCTAssertGreaterThanOrEqual(k.frame.width, 44, "\(name), \(said): \(k.frame)")
      XCTAssertGreaterThanOrEqual(k.frame.height, 44, "\(name), \(said): \(k.frame)")
      let window = app.windows.firstMatch.frame
      XCTAssertTrue(k.frame.minX >= window.minX - 0.5 && k.frame.maxX <= window.maxX + 0.5, "\(name), \(said): \(k.frame) is cut by the window \(window)")
      XCTAssertLessThanOrEqual(k.frame.maxY, foot + 0.5, "\(name), \(said): \(k.frame) is cut off below, the pad's foot at \(foot)")
    }
    let about = field("Description")
    if about.exists { XCTAssertLessThan(about.frame.minY, key("Undo").frame.minY, "\(said): the field typed in, \(about.frame), in sight above the bar") }
    for name in ["Undo", "Redo", "Link", "Text styles", "Blocks"] {
      let k = key(name), window = app.windows.firstMatch.frame
      XCTAssertTrue(k.frame.width >= 44 && k.frame.minX >= window.minX - 0.5 && k.frame.maxX <= window.maxX + 0.5, "\(name) of the bar, \(said): \(k.frame)")
    }
  }

  /// Upright at the largest text in the dark, every key there to press, none cut by the window.
  func testEveryKeyIsLargeEnoughAtTheLargestTextInTheDark() throws {
    app.terminate()
    XCUIDevice.shared.appearance = .dark
    app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
    app.launch()
    XCTAssertTrue(card("Ad Network").waitForExistence(timeout: Journey.patience))
    openDescription()
    press("Text styles")
    XCTAssertTrue(key("Heading 1").waitForExistence(timeout: Journey.patience))
    everyKey(Self.pageOne, "page 1, largest text")
    keep("page 1, largest text, dark")
    press("Blocks")
    XCTAssertTrue(key("Line up").waitForExistence(timeout: Journey.patience))
    everyKey(Self.pageTwo, "page 2, largest text")
    keep("page 2, largest text, dark")
    // Turned, then light and dark, the pad up: the canvas's tiles drawing meanwhile.
    XCUIDevice.shared.orientation = .landscapeLeft
    let across = Expected(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { self.app.windows.firstMatch.frame.width > self.app.windows.firstMatch.frame.height } }, object: nil)
    XCTAssertEqual(Waiter().wait(for: [across], timeout: Journey.patience), .completed, "on its side")
    XCUIDevice.shared.orientation = .portrait
    XCUIDevice.shared.appearance = .light
    XCUIDevice.shared.appearance = .dark
    XCTAssertTrue(key("Line up").waitForExistence(timeout: Journey.patience), "the pad still up")
    XCTAssertEqual(app.state, .runningForeground, "still running")
    everyKey(Self.pageTwo, "page 2, largest text, after the turns")
  }

  /// On its side, the pad as tall as the keyboard is that way, every key there to press.
  func testEveryKeyIsLargeEnoughOnItsSide() throws {
    openDescription()
    press("Blocks")
    XCTAssertTrue(key("Line up").waitForExistence(timeout: Journey.patience))
    XCUIDevice.shared.orientation = .landscapeLeft
    let across = Expected(predicate: NSPredicate { _, _ in MainActor.assumeIsolated { self.app.windows.firstMatch.frame.width > self.app.windows.firstMatch.frame.height } }, object: nil)
    XCTAssertEqual(Waiter().wait(for: [across], timeout: Journey.patience), .completed, "on its side")
    XCTAssertTrue(key("Line up").waitForExistence(timeout: Journey.patience))
    everyKey(Self.pageTwo, "page 2 on its side")
    keep("page 2 on its side")
    press("Text styles")
    XCTAssertTrue(key("Heading 1").waitForExistence(timeout: Journey.patience))
    everyKey(Self.pageOne, "page 1 on its side")
    keep("page 1 on its side")
  }

  /// Ad Network's description taking the keys: on the phone the inspector is a sheet, its rows made
  /// as they come into sight, so it is pulled up and scrolled.
  func openDescription() {
    app.buttons["Edit"].tap()
    card("Ad Network").tap()
    let about = field("Description")
    if app.navigationBars["Box"].waitForExistence(timeout: 5), UIDevice.current.userInterfaceIdiom == .phone { app.navigationBars["Box"].swipeUp() }
    for _ in 0..<6 where !(about.exists && about.isHittable) { app.collectionViews.firstMatch.swipeUp(velocity: .slow) }
    XCTAssertTrue(about.waitForExistence(timeout: Journey.patience))
    about.tap()
    XCTAssertTrue(takesKeys(), "the keyboard")
  }

  func keep(_ name: String) {
    // The screen's picture: the app's, taken on its side, comes back drawn half across.
    let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
