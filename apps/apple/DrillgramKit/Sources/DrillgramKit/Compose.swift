import Foundation

/// A box compared with a Docker Compose file (J100, `compare_with_compose`, the web's compose drift).
extension Session {
  /// One difference: "missing", a service the box has no container for (`service`, its
  /// `technology` and `description`); "differing", a container whose technology is not the file's
  /// (`box`, `name`, `model`, `file`); "extra", a container with an image the file has no service for
  /// (`box`, `name`, `technology`).
  public struct ComposeDifference: Decodable, Sendable, Equatable, Identifiable {
    public let kind: String
    public let service, technology, description: String?
    public let box, name, model, file: String?
    public var id: String { "\(kind)\u{0}\(service ?? box ?? "")" }
  }

  public func composeDifferences(box: String, text: String) throws -> [ComposeDifference] {
    struct Said: Decodable { let differences: [ComposeDifference] }
    let answer = try tool("compare_with_compose", ["box_id": box, "text": text])
    return try JSONDecoder().decode(Said.self, from: answer).differences
  }
}
