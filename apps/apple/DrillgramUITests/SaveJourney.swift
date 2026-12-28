import XCTest

/// Saving (#105, stage 4.4): the changes made to a workspace's file are kept in it without asking,
/// as documents on this system keep theirs, entries added to its log as the core writes them. A
/// file that is read only, or was changed elsewhere since it was opened, is not written: the app
/// says so and offers a copy. The example is never written; "Save to Files" makes a file of it.
@MainActor final class SaveJourney: XCTestCase {
  let app = XCUIApplication.journey()
  var file: URL!

  override func setUp() async throws {
    continueAfterFailure = false
  }

  override func tearDown() async throws {
    if let file { try? FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path) }
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  static let bookshop = #"{"format":"drillgram-workspace","version":1,"name":"Bookshop","exported":"2026-12-21T10:00:00.000Z","entries":["# + "\n" +
    #"{"id":"e1","type":"change","at":"2026-12-21T10:00:00.000Z","event":{"type":"exampleLoaded","edition":2}}"# + "\n]}\n"

  func open(_ text: String = bookshop, permissions: Int? = nil) throws {
    file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(text.utf8).write(to: file)
    if let permissions { try FileManager.default.setAttributes([.posixPermissions: permissions], ofItemAtPath: file.path) }
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = file.path
    app.launch()
    XCTAssertTrue(app.staticTexts["workspace"].waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    XCTAssertEqual(app.staticTexts["workspace"].label, "Bookshop")
  }

  func rename(_ from: String, to name: String) {
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    card(from).tap()
    let field = app.textFields["Name"]
    XCTAssertTrue(field.waitForExistence(timeout: Journey.patience))
    field.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.9)).tap()
    XCTAssertTrue(field.waitForKeys())
    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: from.count) + name + "\n")
    XCTAssertTrue(card(name).waitForExistence(timeout: Journey.patience))
  }

  /// The file as it is on disk once it holds `count` entries, or after 10 seconds.
  func entries(_ count: Int) -> [[String: Any]] {
    var found: [[String: Any]] = []
    for _ in 0..<50 {
      let read = (try? Data(contentsOf: file)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
      found = read?["entries"] as? [[String: Any]] ?? []
      if found.count >= count { break }
      Thread.sleep(forTimeInterval: 0.2)
    }
    return found
  }

  /// J43 for a file of Files: the question says that the file itself is emptied; cleared, the file
  /// holds its name and no entry.
  func testClearingAWorkspaceInAFileEmptiesTheFile() throws {
    try open()
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    app.buttons["More"].tap()
    let clear = app.collectionViews.buttons["Clear workspace"]
    XCTAssertTrue(clear.waitForExistence(timeout: Journey.patience))
    clear.tap()
    let asked = app.alerts["Clear the workspace?"]
    XCTAssertTrue(asked.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(asked.staticTexts.matching(NSPredicate(format: "label ENDSWITH %@", "The file itself is emptied, where it is in Files.")).firstMatch.exists, "said for a file")
    asked.buttons["Clear everything"].tap()
    XCTAssertTrue(card("Customer").waitForNonExistence(timeout: Journey.patience), "empty")
    let file = file!
    let emptied = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
      let read = (try? Data(contentsOf: file)).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
      return read?["name"] as? String == "Bookshop" && (read?["entries"] as? [Any])?.isEmpty == true
    }, object: nil)
    XCTAssertEqual(XCTWaiter().wait(for: [emptied], timeout: Journey.patience), .completed, (try? String(contentsOf: file, encoding: .utf8)) ?? "")
  }

  func testAChangeIsKeptInTheFileItCameFrom() throws {
    try open()
    rename("Customer", to: "Reader")
    let kept = entries(2)
    XCTAssertEqual(kept.count, 2, "the rename added to the file's log")
    XCTAssertEqual(kept.first?["id"] as? String, "e1", "what was read stays")
    XCTAssertEqual((kept.last?["event"] as? [String: Any])?["type"] as? String, "objectEdited")
    XCTAssertNil(kept.last?["by"], "a person's change")
    let text = try String(contentsOf: file, encoding: .utf8)
    XCTAssertTrue(text.hasPrefix(#"{"format":"drillgram-workspace","version":1,"name":"Bookshop","exported":""#), "in the file's own format")
    // An undo is an entry added, not one taken away: the log only grows.
    app.buttons["Undo"].tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    let after = entries(3)
    XCTAssertEqual(after.last?["type"] as? String, "wentTo")
    XCTAssertEqual(after.last?["position"] as? Int, 1)
    // Opened again, the file is as it was left.
    app.terminate()
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    XCTAssertFalse(card("Reader").exists)
  }

  func testAReadOnlyFileIsNotWrittenAndOffersACopy() throws {
    try open(permissions: 0o444)
    rename("Customer", to: "Reader")
    let said = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "cannot be written")).firstMatch
    XCTAssertTrue(said.waitForExistence(timeout: Journey.patience))
    XCTAssertTrue(app.buttons["Save a copy"].exists, "the way to keep the changes")
    keep("read only")
    XCTAssertEqual(try String(contentsOf: file, encoding: .utf8), Self.bookshop, "the file as it was")
    XCTAssertTrue(card("Reader").exists, "and the change still shown, not lost")
    app.buttons["Save a copy"].tap()
    XCTAssertTrue(app.buttons["Cancel"].waitForExistence(timeout: Journey.patience), "where to keep the copy is asked")
    app.buttons["Cancel"].tap()
  }

  func testTheExampleIsNeverWrittenAndACopyIsAFile() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled())
    app.buttons["More"].tap()
    app.buttons["Save to Files"].tap()
    XCTAssertTrue(app.buttons["Cancel"].waitForExistence(timeout: Journey.patience), "where to keep it is asked")
    keep("copy of the example")
    app.buttons["Cancel"].tap()
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
