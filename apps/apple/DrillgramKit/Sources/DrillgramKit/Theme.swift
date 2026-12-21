import CoreGraphics

/// The colours the canvas draws in besides the picture: its paper, its ink, the selection's accent.
public enum Theme {
  public static let paper = Palette.colour(of: .token("canvas"))!
  public static let ink = Palette.colour(of: .token("foreground"))!
  public static let accent = CGColor(red: 0.15, green: 0.39, blue: 0.92, alpha: 1)
}
