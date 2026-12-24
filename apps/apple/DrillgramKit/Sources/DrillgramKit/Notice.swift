import Foundation

/// What the licences of what the app carries ask to go with it, line by line, as "Notices" shows
/// it: the web's notice of the icons and the licence texts of the crates compiled into the core.
public enum Notice {
  public static func icons(in directory: URL? = Bundle.main.url(forResource: "icons", withExtension: nil)) -> [String] {
    lines(directory.flatMap { Icons.notice(in: $0) }, missing: "The notice of the icons is missing: reinstall the app.")
  }

  /// `packages/core/crates.txt`, bundled from its place.
  public static func crates(at file: URL? = Bundle.main.url(forResource: "crates", withExtension: "txt")) -> [String] {
    lines(file.flatMap { try? String(contentsOf: $0, encoding: .utf8) }, missing: "The notice of the core's crates is missing: reinstall the app.")
  }

  static func lines(_ text: String?, missing: String) -> [String] { (text ?? missing).components(separatedBy: "\n") }
}
