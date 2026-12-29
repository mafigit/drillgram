import CoreGraphics
import Foundation
import Testing
@testable import DrillgramKit

/// A new box is put in sight (J124): its event the core's (`boxSaved`, the web's addBoxEvent), its
/// place the core's (`session_look`'s `placeNew`) by the camera and the canvas the app gives.
@Suite struct PlaceNewTests {
  /// One box A at (0, 0), selected: the new one goes beside it, its card's width and five steps of the
  /// grid to the right, at its top (`newCardPlace`): (320, 0). Shown, it is in sight; with the canvas
  /// far off, it goes there all the same and the view is to go to it.
  func besideA(camera: Session.Camera) async throws -> (at: CGPoint, unseen: Bool) {
    let session = try await Session.open(Session.new(named: "Places"))
    let (answer, _) = try await session.change("add_box", Arguments(["name": "A", "kind": "box", "at": ["x": 0, "y": 0]]))
    let a = try #require((try JSONSerialization.jsonObject(with: answer) as? [String: Any])?["id"] as? String)
    try await session.select([a])
    let added = try await session.addBox(kind: "box", name: "B", details: Data("{}".utf8), camera: camera, canvas: CGSize(width: 800, height: 600))
    let box = try #require(added.box)
    return (try #require(added.shown.workspace.views.first { $0.id == added.shown.view }?.positions[box]), added.unseen)
  }

  @Test func aNewBoxGoesBesideTheCardSelectedInSight() async throws {
    // The canvas shows the diagram from (-100, -100) to (700, 500): (320, 0) and its card are in it.
    let placed = try await besideA(camera: Session.Camera(x: 100, y: 100, zoom: 1))
    #expect(placed.at == CGPoint(x: 320, y: 0) && !placed.unseen, "\(placed)")
  }

  @Test func aNewBoxBesideACardOutOfSightIsSaidUnseen() async throws {
    // The canvas shows (3000, 3000) to (3800, 3600): the row beside A is far off it.
    let placed = try await besideA(camera: Session.Camera(x: -3000, y: -3000, zoom: 1))
    #expect(placed.at == CGPoint(x: 320, y: 0) && placed.unseen, "\(placed)")
  }

  @Test func aStickyNoteIsMadeByTheSameWay() async throws {
    let session = try await Session.open(try Core.loadExample())
    _ = try await session.lock(false)
    let details = try JSONSerialization.data(withJSONObject: ["shape": "stickyNote", "description": "Ask legal"])
    let added = try await session.addBox(kind: "box", name: "Sticky note", details: details, camera: Session.Camera(x: 0, y: 0, zoom: 1), canvas: CGSize(width: 800, height: 600))
    let box = try #require(added.box)
    #expect(added.shown.workspace.model.objects.first { $0.id == box }?.name == "Ask legal", "named by its text, the core's")
  }

  /// A shape of "+" (J124, J76): its `add`, an icon among it, made by `boxSaved` and put in sight as any
  /// new box, the icon kept whole.
  @Test func aShapeOfPlusWithItsIconGoesBesideTheCardSelected() async throws {
    let given: @Sendable () -> Data? = { library.catalogue() }
    let session = try await Session.open(Session.new(named: "Shapes"))
    let (answer, _) = try await session.change("add_box", Arguments(["name": "A", "kind": "box", "at": ["x": 0, "y": 0]]))
    let a = try #require((try JSONSerialization.jsonObject(with: answer) as? [String: Any])?["id"] as? String)
    let menu = try await session.shapeMenu(recent: [], here: [], appIcons: given)
    let shapes = menu.libraries.flatMap(\.shapes)
    let shape = try #require(shapes.first { ($0.add.dictionary(adding: [:])["icons"] as? [String])?.count == 1 }, "a shape with an icon")
    let icon = try #require((shape.add.dictionary(adding: [:])["icons"] as? [String])?.first)
    try await session.select([a])
    let added = try await session.addShape(shape.add, name: shape.label, camera: Session.Camera(x: 100, y: 100, zoom: 1), canvas: CGSize(width: 800, height: 600))
    let box = try #require(added.box)
    #expect(added.shown.workspace.views.first { $0.id == added.shown.view }?.positions[box] == CGPoint(x: 320, y: 0) && !added.unseen)
    let model = (try JSONSerialization.jsonObject(with: added.shown.workspace.json) as? [String: Any])?["model"] as? [String: Any]
    let made = (model?["objects"] as? [[String: Any]])?.first { $0["id"] as? String == box }
    #expect(made?["kind"] as? String == shape.kind && made?["icons"] as? [String] == [icon], "\(String(describing: made))")
  }
}
