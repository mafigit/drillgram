import XCTest

/// A workspace's file opened (#115): its log played by the core, its name in the bar; a file the
/// reference refuses says why in its words, and what was open stays. The file comes as Files'
/// "Open in" hands it over, by its URL (`DRILLGRAM_OPEN_FILE`): Files' picker is not driven here.
@MainActor final class FileJourney: XCTestCase {
  let app = XCUIApplication()

  override func setUp() async throws {
    continueAfterFailure = false
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }

  func launch(with text: String) throws {
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).drillgram.json")
    try Data(text.utf8).write(to: file)
    app.launchEnvironment["DRILLGRAM_OPEN_FILE"] = file.path
    app.launch()
  }

  func testAWorkspacesFileOpensWithItsNameAndItsLogPlayed() throws {
    try launch(with: #"{"format":"drillgram-workspace","version":1,"name":"Bookshop","entries":[{"id":"e1","type":"change","at":"2026-12-21T10:00:00.000Z","event":{"type":"exampleLoaded","edition":2}},{"id":"e2","type":"change","at":"2026-12-21T10:01:00.000Z","event":{"type":"objectRenamed","object":"Customer","name":"Reader"}}]}"#)
    XCTAssertTrue(card("Reader").waitForExistence(timeout: 10), "the file's log is played: Customer renamed")
    XCTAssertFalse(card("Customer").exists)
    XCTAssertEqual(app.staticTexts["workspace"].label, "Bookshop")
    keep("opened")
  }

  func testAFileThatIsNoWorkspaceIsRefusedInTheReferencesWords() throws {
    try launch(with: "these are notes, not a workspace")
    XCTAssertTrue(app.staticTexts["This file is not a workspace of Drillgram: it cannot be read."].waitForExistence(timeout: 10))
    XCTAssertTrue(card("Customer").exists, "the example stays open")
    keep("refused")
  }

  func testAFileOfANewerVersionIsRefusedInTheReferencesWords() throws {
    try launch(with: #"{"format":"drillgram-workspace","version":2,"entries":[]}"#)
    XCTAssertTrue(app.staticTexts["This workspace was saved by a newer version of Drillgram. Reload the app to get the newest one, then try again."].waitForExistence(timeout: 10))
  }

  /// "Open a file" under "More" in the bar brings up Files' picker.
  func testOpenAFileShowsThePicker() {
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 10))
    app.buttons["More"].tap()
    app.buttons["Open a file"].tap()
    XCTAssertTrue(app.buttons["Cancel"].waitForExistence(timeout: 10))
    app.buttons["Cancel"].tap()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: 5))
  }

  func keep(_ name: String) {
    let shot = XCTAttachment(screenshot: app.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }
}
