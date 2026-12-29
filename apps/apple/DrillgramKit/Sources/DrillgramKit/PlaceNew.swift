import CoreGraphics
import Foundation

/// A new box put in sight (J124), as the web adds one: its event is the core's (`session_editor`'s
/// `boxSaved`, the web's addBoxEvent), its place too (`session_look`'s `placeNew`, `newCardPlace`), by
/// what the canvas shows; the event asked again with that place, then given to `session_event`.
extension Session {
  /// What the canvas shows, as the web's viewport says it: where the diagram's origin lies on the
  /// screen, in points, and the zoom.
  public struct Camera: Equatable, Sendable {
    public var x, y, zoom: Double
    public init(x: Double, y: Double, zoom: Double) { self.x = x; self.y = y; self.zoom = zoom }
  }

  /// The camera told to the session (`session_look`'s `camera`).
  public func show(_ camera: Camera) throws {
    _ = try look("camera", [("camera", try JSONSerialization.data(withJSONObject: ["x": camera.x, "y": camera.y, "zoom": camera.zoom]))])
  }

  /// The box `kind` named `name`, with the `details` its form or its shape gives, added where the
  /// canvas of `canvas` points shows it: one change. `box`: the one added; `unseen`: the core put it
  /// where its row goes, out of sight, and the view is to go to it.
  public func addBox(kind: String, name: String, details: Data, camera: Camera, canvas: CGSize) throws -> (shown: Shown, box: String?, unseen: Bool) {
    var event = try boxSaved(kind: kind, name: name, details: details, at: nil)
    try show(camera)
    let size = try JSONSerialization.data(withJSONObject: ["width": Double(canvas.width), "height": Double(canvas.height)])
    let placed = try Core.said(try look("placeNew", [("event", event), ("canvas", size), ("panels", Data("[]".utf8))]))
    let at = (placed["at"] as? [String: Any]).flatMap { at in (at["x"] as? Double).flatMap { x in (at["y"] as? Double).map { CGPoint(x: x, y: $0) } } }
    if let at { event = try boxSaved(kind: kind, name: name, details: details, at: at) }
    let before = Set(try shown().workspace.model.objects.map(\.id))
    let now = try self.event(json: event).shown
    let box = now.workspace.model.objects.map(\.id).first { !before.contains($0) }
    return (now, box, placed["unseen"] as? Bool ?? false)
  }

  /// A shape of "+" added in sight (J124): its `add` (the core's, `Session.Shape.add`) gives its kind,
  /// and the rest of it, shape, icons and what else it holds, goes on whole as the form's details.
  public func addShape(_ add: RawObject, name: String, camera: Camera, canvas: CGSize) throws -> (shown: Shown, box: String?, unseen: Bool) {
    var details = add.dictionary(adding: [:])
    let kind = details.removeValue(forKey: "kind") as? String ?? "box"
    return try addBox(kind: kind, name: name, details: try JSONSerialization.data(withJSONObject: details), camera: camera, canvas: canvas)
  }

  /// `boxSaved` of a new box: the `objectAdded` to give `session_event`, measured as a tool is.
  func boxSaved(kind: String, name: String, details: Data, at: CGPoint?) throws -> Data {
    var asked: [(String, Data)] = [it, ("do", Core.text("boxSaved")), ("kind", Core.text(kind)), ("name", Core.text(name)), ("details", details)]
    if let at { asked.append(("at", Self.point(at))) }
    let answer = try Core.measured("session_editor", asked, measure: Core.measuredWith(Faces.bundled))
    if let event = RawJSON.member("event", of: answer) { return event }
    let said = try Core.said(answer)
    if let words = said["refused"] as? String { throw CoreError.refused(words) }
    throw CoreError(said)
  }
}
