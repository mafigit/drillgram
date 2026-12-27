import Foundation
import Testing
@testable import DrillgramKit

/// Imports (J162, J182): another tool's diagram, as text or its file, read by the core
/// (`import_diagram`) and brought onto the open view as one change, with what came and what was
/// left out in the web's words where the core says it.
@Suite struct ImportTests {
  static let drawio = """
    <mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>\
    <mxCell id="a" value="Web App" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="120" height="60" as="geometry"/></mxCell>\
    <mxCell id="b" value="Orders DB" style="shape=cylinder3;" vertex="1" parent="1"><mxGeometry x="240" y="40" width="80" height="80" as="geometry"/></mxCell>\
    <mxCell id="e" value="Reads from" edge="1" source="a" target="b" parent="1"><mxGeometry relative="1" as="geometry"/></mxCell>\
    </root></mxGraphModel></diagram><diagram name="Other"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>\
    <mxCell id="c" value="Elsewhere" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>\
    </root></mxGraphModel></diagram></mxfile>
    """

  func opened() async throws -> Session {
    let session = try await Session.open(Session.new(named: "Shop"))
    _ = try await session.lock(false)
    return session
  }

  @Test func aDiagramAsTextComesInAsOneChange() async throws {
    let session = try await opened()
    let text = "C4Context\n  Person(customer, \"Customer\")\n  System(shop, \"Online Shop\")\n  Rel(customer, shop, \"Places orders in\")"
    let imported = try await session.importDiagram("mermaid", text: text)
    #expect(Set(imported.shown.workspace.model.objects.map(\.name)) == ["Customer", "Online Shop"])
    #expect(imported.shown.place.length == 1, "one change")
    let back = try await session.undo()
    #expect(back.shown.workspace.model.objects.isEmpty, "one undo takes it back")
  }

  @Test func aDrawingSaysWhatCameAndWhatWasLeftOut() async throws {
    let session = try await opened()
    let imported = try await session.importDiagram("drawio", text: Self.drawio)
    let names = Set(imported.shown.workspace.model.objects.map(\.name))
    #expect(names.isSuperset(of: ["Web App", "Orders DB"]) && !names.contains("Elsewhere"), "its first page: \(names)")
    let report = try #require(imported.report)
    #expect(report.contains(#"Left out: 1 other page ("Other")"#), "said: \(report)")
  }

  @Test func whatIsNoDiagramIsRefusedAndNothingChanges() async throws {
    let session = try await opened()
    await #expect(throws: CoreError.self) { try await session.importDiagram("drawio", text: "<mxfile><nothing/></mxfile>") }
    #expect(try await session.shown().place.length == 0)
  }
}

/// SysML v2 text (J141), read by the core (`import_sysml`): each package a box on the open view,
/// one change; the lines whose names find nothing are said; what does not read is refused with
/// its line and column.
/// A `.drawio.png` (J182): the core reads the draw.io file a PNG carries, and a file that is no PNG
/// is its text (`drawio_file`).
@Suite struct DrawioFileTests {
  /// A PNG of our own: its signature, the chunks given and its end; no check is read.
  static func png(_ chunks: [(String, Data)]) -> Data {
    var data = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    for (kind, body) in chunks + [("IEND", Data())] {
      withUnsafeBytes(of: UInt32(body.count).bigEndian) { data.append(contentsOf: $0) }
      data.append(Data(kind.utf8))
      data.append(body)
      data.append(Data(count: 4))
    }
    return data
  }

  @Test func aPngIsTheDiagramItCarries() throws {
    let xml = "<mxfile><diagram name=\"Page-1\"/></mxfile>"
    let carried = Self.png([("tEXt", Data("mxfile\0\(xml.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!)".utf8))])
    #expect(try Core.drawioFileText(carried) == xml)
    #expect(try Core.drawioFileText(Data(xml.utf8)) == xml, "a file that is no PNG is its text")
  }

  @Test func aPngWithoutADiagramIsRefusedInTheCoresWords() {
    #expect(throws: CoreError.self) { try Core.drawioFileText(Self.png([])) }
    do {
      _ = try Core.drawioFileText(Self.png([]))
    } catch CoreError.refused(let words) {
      #expect(words.hasPrefix("This PNG holds no draw.io diagram."), "said: \(words)")
    } catch {
      Issue.record("refused: \(error)")
    }
  }
}

/// Files opened for an import (J150, J182), read off the main thread: one as text, or as the core
/// reads a draw.io file's bytes; several by their names in the order `import_sysml` reads them,
/// each with an id of its own.
@Suite struct ImportFilesTests {
  func written(_ files: [(String, Data)]) throws -> [URL] {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return try files.map { name, data in
      let sub = folder.appendingPathComponent(UUID().uuidString)
      try FileManager.default.createDirectory(at: sub, withIntermediateDirectories: true)
      let url = sub.appendingPathComponent(name)
      try data.write(to: url)
      return url
    }
  }

  @Test func oneFileIsItsTextOrTheDiagramItsPngCarries() async throws {
    let xml = "<mxfile><diagram name=\"Page-1\"/></mxfile>"
    let png = DrawioFileTests.png([("tEXt", Data("mxfile\0\(xml.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!)".utf8))])
    let urls = try written([("a.txt", Data("package A;".utf8)), ("b.drawio.png", png)])
    #expect(try await ImportFiles.text(of: urls[0], drawio: false) == ImportFiles.Opened(name: "a.txt", text: "package A;", shown: .field))
    #expect(try await ImportFiles.text(of: urls[1], drawio: true) == ImportFiles.Opened(name: "b.drawio.png", text: xml, shown: .field))
  }

  /// Too long to show (J197): named by its bytes on disk, as the core says.
  @Test func aFileTooLongToShowIsNamedByItsBytesOnDisk() async throws {
    let long = "@startuml\n' \(String(repeating: "x", count: 60_000))\n@enduml\n"
    let urls = try written([("shop.puml", Data(long.utf8))])
    let opened = try await ImportFiles.text(of: urls[0], drawio: false)
    #expect(opened.name == "shop.puml" && opened.text == long)
    #expect(opened.shown == .named(ImportRule.Named(says: "This file is read whole. Its text is too long to show here:", list: "File", name: "shop.puml", size: "60 KB")))
  }

  /// A `.drawio.png` is measured by the diagram it carries and named by the picture's bytes.
  @Test func aDrawioPngIsMeasuredByWhatItCarriesAndSizedByThePicture() async throws {
    let picture = ("IDAT", Data(count: 1_900_000))
    func png(_ xml: String) -> Data {
      DrawioFileTests.png([("tEXt", Data("mxfile\0\(xml.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!)".utf8)), picture])
    }
    let long = "<mxfile><diagram name=\"\(String(repeating: "x", count: 60_000))\"/></mxfile>"
    let urls = try written([("big.drawio.png", png(long)), ("small.drawio.png", png("<mxfile><diagram name=\"Page-1\"/></mxfile>"))])
    let big = try await ImportFiles.text(of: urls[0], drawio: true)
    #expect(big.text == long)
    #expect(big.shown == .named(ImportRule.Named(says: "This file is read whole. Its text is too long to show here:", list: "File", name: "big.drawio.png", size: "2 MB")))
    #expect(try await ImportFiles.text(of: urls[1], drawio: true).shown == .field, "a large picture of a short diagram goes into the field")
  }

  @Test func aFileThatIsNotThereOrNoTextIsRefused() async throws {
    let gone = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).sysml")
    await #expect(throws: (any Error).self) { try await ImportFiles.text(of: gone, drawio: false) }
    let urls = try written([("bytes.sysml", Data([0xff, 0xfe, 0x00, 0xd8]))])
    await #expect(throws: (any Error).self) { try await ImportFiles.text(of: urls[0], drawio: false) }
  }

  @Test func aFolderIsItsSysmlFilesByTheirPathsInTheOrderTheCoreReadsThem() async throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent("garage")
    for (path, text) in ["Vehicle.sysml": "part def Vehicle;", "cars/SportsCar.sysml": "part def SportsCar :> Vehicle;", "ports/Ports.sysml": "package Ports;", "README.md": "# garage"] {
      let file = root.appendingPathComponent(path)
      try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
      try Data(text.utf8).write(to: file)
    }
    guard case .files(let picked) = try await ImportFiles.sysml([root], folder: true) else { Issue.record("files"); return }
    #expect(picked.map(\.name) == ["garage/Vehicle.sysml", "garage/cars/SportsCar.sysml", "garage/ports/Ports.sysml"], "the README not read")
  }

  @Test func aFolderThatCannotBeReadInPartIsRefusedNotImportedInPart() async throws {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent("garage")
    let shut = root.appendingPathComponent("shut")
    try FileManager.default.createDirectory(at: shut, withIntermediateDirectories: true)
    try Data("part def Vehicle;".utf8).write(to: root.appendingPathComponent("Vehicle.sysml"))
    try Data("part def Engine;".utf8).write(to: shut.appendingPathComponent("Engine.sysml"))
    try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: shut.path)
    defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: shut.path) }
    await #expect(throws: (any Error).self, "a folder that cannot be read whole is said, not read in part") {
      try await ImportFiles.sysml([root], folder: true)
    }
  }

  @Test func onePickedAloneGoesIntoTheFieldWhateverItsName() async throws {
    let urls = try written([("notes.txt", Data("package A;".utf8))])
    #expect(try await ImportFiles.sysml(urls, folder: false) == .field(ImportFiles.Opened(name: "notes.txt", text: "package A;", shown: .field)))
  }

  @Test func severalComeInTheOrderTheCoreReadsThemEachItsOwn() async throws {
    let urls = try written([("Vehicle.sysml", Data("part def Vehicle;".utf8)), ("Ports.sysml", Data("package Ports;".utf8)), ("Ports.sysml", Data("package Other;".utf8))])
    guard case .files(let picked) = try await ImportFiles.sysml(urls, folder: false) else { Issue.record("files"); return }
    #expect(picked.map(\.name) == ["Ports.sysml", "Ports.sysml", "Vehicle.sysml"])
    #expect(Set(picked.map(\.id)).count == 3, "two of one name from two folders: each its own")
    #expect(picked.last?.text == "part def Vehicle;")
  }
}

@Suite struct SysmlImportTests {
  func opened() async throws -> Session {
    let session = try await Session.open(Session.new(named: "Shop"))
    _ = try await session.lock(false)
    return session
  }

  @Test func packagesComeInAsOneChange() async throws {
    let session = try await opened()
    let text = "package Vehicles {\n    part def Vehicle;\n    part def Engine;\n}\npackage Power {\n    part def Battery;\n}\n"
    let imported = try await session.importSysml(text: text)
    let names = Set(imported.shown.workspace.model.objects.map(\.name))
    #expect(names.isSuperset(of: ["Vehicles", "Power", "Vehicle", "Engine", "Battery"]), "\(names)")
    #expect(imported.report == nil, "nothing left out")
    #expect(imported.shown.place.length == 1, "one change")
    let back = try await session.undo()
    #expect(back.shown.workspace.model.objects.isEmpty, "one undo takes it back")
  }

  @Test func aNameThatFindsNothingIsSaid() async throws {
    let session = try await opened()
    let text = "package A {\n    part def Engine;\n}\npackage B {\n    part def Car :> Engine;\n}\n"
    let imported = try await session.importSysml(text: text)
    let report = try #require(imported.report)
    #expect(report.contains("Engine"), "said: \(report)")
  }

  /// A model's files (J150), our own: the port def and the part def a file names are in others.
  static let garage = [
    (name: "Vehicle.sysml", text: "private import Ports::*;\npart def Vehicle {\n    attribute mass : Real;\n    port fuel : FuelPort;\n}\n"),
    (name: "SportsCar.sysml", text: "part def SportsCar :> Vehicle;\n"),
    (name: "Ports.sysml", text: "package Ports {\n    port def FuelPort;\n}\n"),
  ]

  @Test func filesComeInAsOneModel() async throws {
    let session = try await opened()
    let imported = try await session.importSysml(files: Self.garage)
    let objects = imported.shown.workspace.model.objects
    #expect(Set(objects.map(\.name)).isSuperset(of: ["Vehicle", "SportsCar", "Ports", "FuelPort"]), "\(objects.map(\.name))")
    let id = { (name: String) in objects.first { $0.name == name }?.id }
    let specializes = imported.shown.workspace.model.connections.contains { $0.from == id("SportsCar") && $0.to == id("Vehicle") }
    #expect(specializes, "a name of one file found in another")
    #expect(imported.shown.place.length == 1, "one change")
    let back = try await session.undo()
    #expect(back.shown.workspace.model.objects.isEmpty, "one undo takes it back")
  }

  @Test func aFileThatDoesNotReadIsNamedWithItsLine() async throws {
    let session = try await opened()
    do {
      _ = try await session.importSysml(files: [(name: "Car.sysml", text: "part def Car;\n"), (name: "Engine.sysml", text: "part def Engine {\n    part piston : ;\n}\n")])
      Issue.record("refused")
    } catch CoreError.refused(let words) {
      #expect(words.hasPrefix("Engine.sysml, line 2, column 19:"), "said: \(words)")
    }
    #expect(try await session.shown().place.length == 0)
  }

  @Test func twoFilesOfOneNameAreRefusedInTheCoresWords() async throws {
    let session = try await opened()
    do {
      _ = try await session.importSysml(files: [(name: "Ports.sysml", text: "package Ports;\n"), (name: "Ports.sysml", text: "package Other;\n")])
      Issue.record("refused")
    } catch CoreError.refused(let words) {
      #expect(words.contains("Name each file once."), "said: \(words)")
    }
    #expect(try await session.shown().place.length == 0)
  }

  @Test func whatDoesNotReadIsRefusedWithItsLine() async throws {
    let session = try await opened()
    do {
      _ = try await session.importSysml(text: "package Vehicles {\n    part def Vehicle;\n    part engine : ;\n}\n")
      Issue.record("refused")
    } catch CoreError.refused(let words) {
      #expect(words.hasPrefix("Line 3, column 19:"), "said: \(words)")
    }
    #expect(try await session.shown().place.length == 0)
  }
}
