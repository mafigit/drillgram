import CoreGraphics

/// The colours the canvas draws a picture in: the tokens of a theme of the web (THEMES in
/// apps/web/src/composables/useTheme.ts), as apps/web/src/assets/main.css gives them on its canvas,
/// written as main.css writes them; ThemeTests keep them equal. The tokens are those the display
/// list names; a card's paper (`fill`) is the model's in every theme.
public struct Theme: Sendable, Equatable {
  public let id: String
  /// On a dark ground: icons get a white ground of their own (`.dark .card-icon`).
  public let dark: Bool
  public let tokens: [String: String]
  /// The colours of a connection, by name (`--line-red`, …).
  public let lines: [String: String]
  /// `--external`, an external card's ground, where main.css gives it a colour of its own; else `muted`.
  public let external: String?
  private let read: [String: CGColor]
  private let lineColours: [String: CGColor]

  init(id: String, dark: Bool, tokens: [String: String], lines: [String: String], external: String? = nil) {
    self.id = id; self.dark = dark; self.tokens = tokens; self.lines = lines; self.external = external
    var read = tokens.compactMapValues { Palette.colour(css: $0) }
    read["external"] = external.flatMap { Palette.colour(css: $0) } ?? read["muted"]
    self.read = read
    lineColours = lines.compactMapValues { Palette.colour(css: $0) }
  }

  public static func == (a: Theme, b: Theme) -> Bool { a.id == b.id }

  /// A paint as a colour in this theme; nil for none, or for a colour nobody can read.
  public func colour(of paint: Paint) -> CGColor? {
    switch paint {
    case .none: nil
    case .token(let name): read[name]
    case .line(let name): lineColours[name]
    case .fill, .colour: Palette.colour(of: paint)
    }
  }

  /// An ink of a picture: its paint in this theme, the note's ink where a card's lies on light
  /// paper, at its opacity.
  func colour(of ink: Picture.Ink) -> CGColor? {
    var paint = ink.paint
    switch (ink.paper, paint) {
    case (.filled, .token("card-foreground")), (.filled, .token("muted-foreground")), (.note, .token("card-foreground")): paint = .token("note-ink")
    default: break
    }
    guard let colour = colour(of: paint) else { return nil }
    return ink.opacity < 1 ? colour.copy(alpha: colour.alpha * ink.opacity) : colour
  }

  /// The canvas's paper, its ink.
  public var paper: CGColor { colour(of: .token("canvas"))! }
  public var ink: CGColor { colour(of: .token("foreground"))! }
  /// The selection's colour.
  public static let accent = CGColor(red: 0.15, green: 0.39, blue: 0.92, alpha: 1)

  /// The theme the canvas is painted in, and so what a line's or a card's colour is on it: the
  /// system's appearance, light or dark, as the web's canvas follows it where no theme is chosen.
  /// Whatever paints or shows a colour of the canvas (its swatches, the key's signs) takes it here.
  public static func canvas(dark: Bool) -> Theme { dark ? .dark : .light }

  public static let light = Theme(id: "light", dark: false, tokens: Palette.light, lines: Palette.lines)

  public static let dark = Theme(id: "dark", dark: true, tokens: Palette.light.merging([
    "canvas": "oklch(0.17 0 0)",
    "foreground": "oklch(0.985 0 0)",
    "card": "oklch(0.205 0 0)",
    "card-foreground": "oklch(0.985 0 0)",
    "popover": "oklch(0.205 0 0)",
    "primary": "oklch(0.922 0 0)",
    "muted": "oklch(0.269 0 0)",
    "muted-foreground": "oklch(0.708 0 0)",
    "border": "oklch(1 0 0 / 10%)",
    "destructive": "oklch(0.704 0.191 22.216)",
    "kind-box": "oklch(0.708 0 0)",
    "kind-person": "oklch(0.72 0.14 240)",
    "kind-softwareSystem": "oklch(0.72 0.16 280)",
    "kind-container": "oklch(0.75 0.12 185)",
    "kind-component": "oklch(0.8 0.14 70)",
    "kind-code": "oklch(0.75 0.02 260)",
    "kind-infrastructureNode": "oklch(0.76 0.14 150)",
    "kind-deploymentNode": "oklch(0.74 0.09 45)",
  ]) { _, b in b }, lines: [
    "red": "#f87171", "orange": "#fb923c", "yellow": "#facc15", "green": "#4ade80",
    "teal": "#2dd4bf", "blue": "#60a5fa", "purple": "#c084fc", "pink": "#f472b6",
  ], external: "oklch(0.32 0 0)")

  static let solarizedTokens: [String: String] = [
    "canvas": "#f6f0dd", "foreground": "#073642", "card": "#fdf6e3", "card-foreground": "#073642",
    "popover": "#fdf6e3", "primary": "#073642", "muted": "#eee8d5", "muted-foreground": "#4f6369", "border": "#ddd6c1",
    "destructive": "#dc322f", "kind-box": "#586e75", "kind-person": "#268bd2", "kind-softwareSystem": "#6c71c4",
    "kind-container": "#2aa198", "kind-component": "#b58900", "kind-code": "#657b83",
    "kind-infrastructureNode": "#859900", "kind-deploymentNode": "#cb4b16",
  ]
  static let solarizedLines: [String: String] = [
    "red": "#dc322f", "orange": "#cb4b16", "yellow": "#b58900", "green": "#859900",
    "teal": "#2aa198", "blue": "#268bd2", "purple": "#6c71c4", "pink": "#d33682",
  ]
  static let catppuccinTokens: [String: String] = [
    "canvas": "#e6e9ef", "foreground": "#4c4f69", "card": "#eff1f5", "card-foreground": "#4c4f69",
    "popover": "#eff1f5", "primary": "#4c4f69", "muted": "#e6e9ef", "muted-foreground": "#5c5f77", "border": "#ccd0da",
    "destructive": "#d20f39", "kind-box": "#6c6f85", "kind-person": "#1e66f5", "kind-softwareSystem": "#8839ef",
    "kind-container": "#179299", "kind-component": "#fe640b", "kind-code": "#7c7f93",
    "kind-infrastructureNode": "#40a02b", "kind-deploymentNode": "#fe640b",
  ]

  /// Every theme of the web, in the order of its menu. The app follows the system's appearance
  /// (light or dark); the others are there for a choice of theme.
  public static let all: [Theme] = [
    light,
    dark,
    Theme(id: "solarized-light", dark: false, tokens: Palette.light.merging(solarizedTokens) { _, b in b }, lines: solarizedLines),
    Theme(id: "solarized-dark", dark: true, tokens: dark.tokens.merging(solarizedTokens) { _, b in b }.merging([
      "canvas": "#00252f", "foreground": "#eee8d5", "card": "#073642", "card-foreground": "#eee8d5",
      "popover": "#073642", "primary": "#eee8d5", "muted": "#0f4a58", "muted-foreground": "#adb8b8", "border": "rgb(147 161 161 / 22%)",
      "destructive": "#e5534f", "kind-box": "#93a1a1", "kind-code": "#839496",
    ]) { _, b in b }, lines: solarizedLines),
    Theme(id: "catppuccin-latte", dark: false, tokens: Palette.light.merging(catppuccinTokens) { _, b in b }, lines: [
      "red": "#d20f39", "orange": "#fe640b", "yellow": "#df8e1d", "green": "#40a02b",
      "teal": "#179299", "blue": "#1e66f5", "purple": "#8839ef", "pink": "#ea76cb",
    ]),
    Theme(id: "catppuccin-mocha", dark: true, tokens: dark.tokens.merging(catppuccinTokens) { _, b in b }.merging([
      "canvas": "#181825", "foreground": "#cdd6f4", "card": "#313244", "card-foreground": "#cdd6f4",
      "popover": "#313244", "primary": "#cdd6f4", "muted": "#45475a", "muted-foreground": "#bac2de", "border": "rgb(205 214 244 / 12%)",
      "destructive": "#f38ba8", "kind-box": "#9399b2", "kind-person": "#89b4fa", "kind-softwareSystem": "#cba6f7",
      "kind-container": "#94e2d5", "kind-component": "#fab387", "kind-code": "#a6adc8",
      "kind-infrastructureNode": "#a6e3a1", "kind-deploymentNode": "#fab387",
    ]) { _, b in b }, lines: [
      "red": "#f38ba8", "orange": "#fab387", "yellow": "#f9e2af", "green": "#a6e3a1",
      "teal": "#94e2d5", "blue": "#89b4fa", "purple": "#cba6f7", "pink": "#f5c2e7",
    ]),
  ]
}
