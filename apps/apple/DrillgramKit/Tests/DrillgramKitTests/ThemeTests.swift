import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// The canvas's colours in every theme of the web: the tokens of apps/web/src/assets/main.css, as
/// its classes on `<html>` switch them (useTheme.ts), read from the CSS here.
@Suite struct ThemeTests {
  func source(_ path: String) throws -> String { try String(contentsOf: repository.appendingPathComponent(path), encoding: .utf8) }

  /// The custom properties of a rule of main.css whose selector is exactly `selector`.
  func block(_ css: String, _ selector: String) throws -> [String: String] {
    let start = try #require(css.range(of: "\n\(selector) {\n"), "\(selector) in main.css")
    let body = css[start.upperBound...].prefix { $0 != "}" }
    let plain = String(body).replacing(/\/\*[\s\S]*?\*\//, with: "")
    return Dictionary(plain.matches(of: /--([\w-]+):\s*([^;]+);/).map { (String($0.1), String($0.2).trimmingCharacters(in: .whitespaces)) }, uniquingKeysWith: { _, b in b })
  }

  /// The themes of the menu (THEMES in useTheme.ts): id, whether on a dark ground, its palette.
  func webThemes() throws -> [(id: String, dark: Bool, palette: String?)] {
    let ts = try source("apps/web/src/composables/useTheme.ts")
    return ts.matches(of: /\{ id: '([\w-]+)', name: '[^']*', dark: (true|false)(?:, palette: '(\w+)')?/).map { (String($0.1), $0.2 == "true", $0.3.map(String.init)) }
  }

  /// A theme's custom properties as the cascade has them: :root, .dark, the palette, the palette on a dark ground.
  func cascade(_ css: String, _ web: (id: String, dark: Bool, palette: String?)) throws -> [String: String] {
    var tokens = try block(css, ":root")
    if web.dark { tokens.merge(try block(css, ".dark")) { _, b in b } }
    if let palette = web.palette {
      tokens.merge(try block(css, ".\(palette)")) { _, b in b }
      if web.dark { tokens.merge(try block(css, ".\(palette).dark")) { _, b in b } }
    }
    return tokens
  }

  @Test func everyThemeOfTheWebHasTheCanvasTokensOfMainCSS() throws {
    let css = try source("apps/web/src/assets/main.css")
    let themes = try webThemes()
    #expect(themes.count == 6)
    #expect(Theme.all.map(\.id) == themes.map(\.id))
    for web in themes {
      let tokens = try cascade(css, web)
      let theme = try #require(Theme.all.first { $0.id == web.id })
      #expect(theme.dark == web.dark, "\(web.id)")
      for name in Palette.light.keys { #expect(theme.tokens[name] == tokens[name], "\(web.id) --\(name)") }
      #expect(Set(theme.tokens.keys) == Set(Palette.light.keys), "\(web.id): the tokens the display list names")
      for name in Palette.lines.keys { #expect(theme.lines[name] == tokens["line-\(name)"], "\(web.id) --line-\(name)") }
      #expect(Set(theme.lines.keys) == Set(Palette.lines.keys))
    }
  }

  /// An external card's ground is `--external` on the canvas (`.object-card.is-external`), lighter
  /// than `--muted` in the dark theme, `var(--muted)` in the others; the display list says `muted`.
  @Test func anExternalCardIsGroundedInTheExternalColourOfEveryTheme() throws {
    let css = try source("apps/web/src/assets/main.css")
    for web in try webThemes() {
      let tokens = try cascade(css, web)
      var external = try #require(tokens["external"], "\(web.id) --external")
      if let named = external.firstMatch(of: /^var\(--([\w-]+)\)$/) { external = try #require(tokens[String(named.1)]) }
      let theme = try #require(Theme.all.first { $0.id == web.id })
      let drawn = try ThemedPainterTests().painted(theme)
      #expect(try ThemedPainterTests().paper(drawn, of: "Bank") == hex(#require(Palette.colour(css: external))), "\(web.id): --external is \(external)")
    }
  }

  @Test func theLightThemeIsTheExports() {
    #expect(Theme.light.tokens == Palette.light)
    #expect(Theme.light.lines == Palette.lines)
  }

  @Test func aTokenIsReadAsMainCSSWritesIt() throws {
    #expect(hex(try #require(Theme.dark.colour(of: .token("card")))) == Palette.hex(oklch: "oklch(0.205 0 0)"))
    let border = try #require(Theme.dark.colour(of: .token("border")))
    #expect(hex(border) == "#ffffff" && abs(border.alpha - 0.1) < 1e-9, "oklch(1 0 0 / 10%)")
    let solarized = try #require(Theme.all.first { $0.id == "solarized-dark" }?.colour(of: .token("border")))
    #expect(hex(solarized) == "#93a1a1" && abs(solarized.alpha - 0.22) < 1e-9, "rgb(147 161 161 / 22%)")
    #expect(hex(try #require(Theme.dark.colour(of: .line("red")))) == "#f87171")
    // A card's paper is the model's in every theme: light, for dark ink.
    #expect(hex(try #require(Theme.dark.colour(of: .fill("yellow")))) == "#fee685")
  }
}

/// One picture, painted in the theme the screen is in: the same picture, no new scene.
@Suite struct ThemedPainterTests {
  static let workspace = try! Workspace(json: Data(#"""
  {"model":{"objects":[
    {"id":"Customer","kind":"person","name":"Customer"},
    {"id":"Shop","kind":"softwareSystem","name":"Shop","fill":"yellow","description":"On yellow"},
    {"id":"Note","kind":"box","name":"Remember","shape":"stickyNote","description":"Ink on paper"},
    {"id":"Bank","kind":"softwareSystem","name":"Bank","external":true}],
   "connections":[{"id":"c1","from":"Customer","to":"Shop","label":"Buys from","colour":"red"}]},
   "views":[{"id":"landscape","positions":{"Customer":{"x":40,"y":40},"Shop":{"x":40,"y":360},"Note":{"x":440,"y":40},"Bank":{"x":440,"y":360}},"connections":["c1"]}]}
  """#.utf8))

  let scene = Scene(workspace: ThemedPainterTests.workspace, view: "landscape", faces: faces)

  func painted(_ theme: Theme) throws -> Recording {
    let picture = try #require(scene.picture, "drawn: \(scene.failure ?? "")")
    let surface = Recording()
    Painter.paint(picture, on: surface, visible: CGRect(x: 0, y: 0, width: picture.width, height: picture.height), scale: 1, theme: theme)
    return surface
  }

  func frame(_ id: String) throws -> CGRect {
    let card = try #require(scene.cards.first { $0.id == id })
    return card.frame.offsetBy(dx: -scene.bounds.minX, dy: -scene.bounds.minY)
  }

  func ink(_ drawn: Recording, _ text: String) throws -> String {
    try hex(#require(drawn.inks.first { $0.0.text == text }?.1, "\(text) in \(drawn.inks.map(\.0.text))"))
  }

  func paper(_ drawn: Recording, of id: String) throws -> String {
    let card = try frame(id)
    let fill = try #require(drawn.fills.first { path, _ in abs(path.boundingBoxOfPath.midX - card.midX) < 1 && abs(path.boundingBoxOfPath.width - card.width) < 2 && abs(path.boundingBoxOfPath.minY - card.minY) < 2 })
    return hex(fill.1)
  }

  @Test func inTheDarkThemeACardIsDrawnOnTheDarkCardInItsInk() throws {
    let dark = try painted(.dark), light = try painted(.light)
    #expect(try paper(dark, of: "Customer") == Palette.hex(oklch: "oklch(0.205 0 0)"))
    #expect(try ink(dark, "Customer") == Palette.hex(oklch: "oklch(0.985 0 0)"))
    #expect(try paper(light, of: "Customer") == "#ffffff")
    #expect(try ink(light, "Customer") == Palette.hex(oklch: "oklch(0.145 0 0)"))
    // The canvas's own paper under the label, and the line in the dark theme's red.
    #expect(dark.fills.contains { hex($0.1) == Palette.hex(oklch: "oklch(0.17 0 0)") })
    #expect(dark.strokes.contains { hex($0.1) == "#f87171" })
    #expect(!dark.strokes.contains { hex($0.1) == "#dc2626" })
  }

  /// A card filled with a colour, and a sticky note, are light paper in every theme: their ink is
  /// the note's (main.css: `.object-card.has-fill`, `.is-note`), not the theme's light one.
  @Test func onLightPaperTheInkIsDarkInTheDarkThemeToo() throws {
    let dark = try painted(.dark)
    let noteInk = Palette.hex(oklch: "oklch(0.268 0.007 34.298)")
    #expect(try paper(dark, of: "Shop") == "#fee685")
    #expect(try ink(dark, "Shop") == noteInk)
    #expect(try ink(dark, "On yellow") == noteInk)
    #expect(try ink(dark, "Remember") == noteInk)
    // Off the paper the theme's ink stays: the label of the line.
    #expect(try ink(dark, "Buys from") == Palette.hex(oklch: "oklch(0.985 0 0)"))
  }
}
