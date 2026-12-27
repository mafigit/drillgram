import XCTest

/// A SysML view's filters (J147): "SysML view…" under View, on a view of SysML's, edits its filters
/// and viewpoints, one a line; saved, the boxes they leave out leave the view, and taken off they
/// come back. A filter that does not read is said at its field in the core's words, and nothing
/// changes. What the filters leave out is the core's (`create_view` with `sysml`).
@MainActor final class SysmlViewJourney: XCTestCase {
  let app = XCUIApplication.journey()

  static let car = "package Car {\nmetadata def Hazard {\nattribute critical : ScalarValues::Boolean;\n}\npart seat {\n@Hazard { critical = true; }\n}\npart horn {\n@Hazard { critical = false; }\n}\npart radio;\nview hazards {\nexpose Car::*[@Hazard];\n}\n}"

  override func setUp() async throws {
    continueAfterFailure = false
    app.launch()
    XCTAssertTrue(card("Customer").waitForExistence(timeout: Journey.patience))
    app.buttons["Edit"].tap()
    XCTAssertTrue(app.buttons["Add"].waitForEnabled(), "editing")
  }

  func card(_ name: String) -> XCUIElement { app.descendants(matching: .any)["card: \(name)"] }
  /// The Filters field's prompt, its value while empty.
  static let filtersPrompt = "@Safety and (as Safety).isMandatory"
  var filters: XCUIElement { app.textViews["Filters"].exists ? app.textViews["Filters"] : app.textFields["Filters"] }

  func testAViewsFiltersDecideItsBoxes() {
    importCar()
    viewItem("Car: hazards")
    XCTAssertTrue(card("horn").waitForExistence(timeout: Journey.patience), "the hazards")
    XCTAssertTrue(card("seat").exists)
    XCTAssertFalse(card("radio").exists, "no hazard")
    sysmlView()
    filters.tap()
    filters.typeText("@@")
    app.buttons["Save the view"].tap()
    let problem = app.staticTexts["filters problem"]
    XCTAssertTrue(problem.waitForExistence(timeout: Journey.patience), "said at its field")
    XCTAssertTrue(problem.label.hasPrefix("The filter '@@' does not read as a SysML expression"), problem.label)
    XCTAssertTrue(app.navigationBars["SysML view"].exists, "the form stays")
    filters.typeText(XCUIKeyboardKey.delete.rawValue + XCUIKeyboardKey.delete.rawValue + "(as Hazard).critical")
    app.buttons["Save the view"].tap()
    XCTAssertTrue(card("horn").waitForNonExistence(timeout: Journey.patience), "the horn leaves")
    XCTAssertTrue(card("seat").exists, "the critical one stays")
    keep("filtered")
    sysmlView()
    XCTAssertTrue(filters.waitForValue(["(as Hazard).critical"]), "its filter, to change: \(String(describing: filters.value))")
    // The cursor at its end: a tap in the middle of the field puts it there.
    filters.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5)).tap()
    XCTAssertTrue(filters.waitForKeys())
    filters.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "(as Hazard).critical".count))
    XCTAssertTrue(filters.waitForValue(["", Self.filtersPrompt]), "the filter taken off: \(String(describing: filters.value))")
    app.buttons["Save the view"].tap()
    XCTAssertTrue(card("horn").waitForExistence(timeout: Journey.patience), "taken off, the horn comes back")
  }

  /// Its doc and aliases (J147), in the same form: an alias that does not read is said at its field;
  /// saved, both are there when the form opens again.
  func testAViewsDocAndAliasesAreSaved() {
    importCar()
    viewItem("Car: hazards")
    XCTAssertTrue(card("horn").waitForExistence(timeout: Journey.patience))
    sysmlView()
    let aliases = field("Aliases"), doc = field("Doc")
    aliases.tap()
    aliases.typeText("Loud for")
    app.buttons["Save the view"].tap()
    let problem = app.staticTexts["aliases problem"]
    XCTAssertTrue(problem.waitForExistence(timeout: Journey.patience), "said at its field")
    XCTAssertTrue(problem.label.hasPrefix("The alias 'Loud for' does not read"), problem.label)
    aliases.typeText(" Car::horn")
    doc.tap()
    doc.typeText("What can hurt.")
    app.buttons["Save the view"].tap()
    XCTAssertTrue(app.navigationBars["SysML view"].waitForNonExistence(timeout: Journey.patience), "saved")
    sysmlView()
    XCTAssertTrue(field("Doc").waitForValue(["What can hurt."]), "its doc: \(String(describing: field("Doc").value))")
    XCTAssertTrue(field("Aliases").waitForValue(["Loud for Car::horn"]), "its aliases: \(String(describing: field("Aliases").value))")
    keep("doc and aliases")
  }

  /// What it is and what it is a view of (J147), the core's choices: "Is a" says why "view def"
  /// waits; "A view of" moves it to the Overview, said in the history's words.
  func testAViewIsMovedAndWhatItIsWaitsWhereItMust() {
    importCar()
    viewItem("Car: hazards")
    XCTAssertTrue(card("horn").waitForExistence(timeout: Journey.patience))
    sysmlView()
    XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Is a' AND label CONTAINS 'view'")).firstMatch.exists, "what it is")
    let waits = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "view def waits: A view def exposes nothing in SysML 2.0")).firstMatch
    XCTAssertTrue(waits.exists, "why view def waits, the core's words")
    let home = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'A view of'")).firstMatch
    XCTAssertTrue(home.exists && home.label.contains("Car"), "a view of Car: \(home.label)")
    home.tap()
    let overview = app.buttons.matching(NSPredicate(format: "label == 'The Overview'")).firstMatch
    XCTAssertTrue(overview.waitForExistence(timeout: Journey.patience))
    overview.tap()
    app.buttons["Save the view"].tap()
    XCTAssertTrue(saidLast(app, #"Moved the view "hazards" to the Overview"#), lastSaid(app))
    keep("moved")
  }

  func field(_ name: String) -> XCUIElement { app.textViews[name].exists ? app.textViews[name] : app.textFields[name] }

  /// The file "Car" imported as SysML v2, then the view inside its package opened.
  func importCar() {
    more("Import")
    let item = app.collectionViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "SysML v2")).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience))
    item.tap()
    let field = app.textViews["Diagram to import"].exists ? app.textViews["Diagram to import"] : app.textFields["Diagram to import"]
    XCTAssertTrue(field.waitForExistence(timeout: Journey.patience))
    field.tap()
    field.typeText(Self.car)
    app.buttons["Import model"].tap()
    XCTAssertTrue(card("Car").waitForExistence(timeout: Journey.patience), "the package came in")
  }

  /// "SysML view…" under View: its form.
  func sysmlView() {
    viewItem("SysML view\u{2026}")
    XCTAssertTrue(app.navigationBars["SysML view"].waitForExistence(timeout: Journey.patience), "its form")
  }

  /// An item of View, by its words: in the phone's View under More an item carries no identifier.
  func viewItem(_ label: String) {
    let inBar = app.buttons["View"]
    if inBar.exists, inBar.isHittable {
      inBar.tap()
    } else {
      app.buttons["More"].tap()
      let found = app.collectionViews.buttons.matching(NSPredicate(format: "label IN %@", ["View", "More"])).firstMatch
      XCTAssertTrue(found.waitForExistence(timeout: Journey.patience))
      if found.label == "More" { found.tap() }
      app.collectionViews.buttons["View"].tap()
    }
    let item = app.collectionViews.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
    XCTAssertTrue(item.waitForExistence(timeout: Journey.patience), "\(label) under View")
    item.tap()
  }

  /// An item of "More". Where the bar is narrow the system's own overflow menu is "More", and the
  /// app's is an item in it.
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
