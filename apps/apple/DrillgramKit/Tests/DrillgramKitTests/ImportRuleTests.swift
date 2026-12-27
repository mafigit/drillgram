import Foundation
import Testing
@testable import DrillgramKit

/// What an import asks beside the readers (`import_rule`, the core's src/import/menu.rs): the cases
/// of packages/core's importRules.spec.ts by hand, with the answers written out, as Swift cannot ask
/// the web's TypeScript. A text with half of a character of two is none a Swift string holds.
@Suite struct ImportRuleTests {
  @Test func theFormatsAreTheMenusInItsOrderWithTheirWords() throws {
    let formats = try ImportRule.formats()
    #expect(formats.map(\.id) == ["mermaid", "d2", "plantuml", "compose", "excalidraw", "drawio", "xmi", "sysml"])
    #expect(formats.map(\.group) == ["Text", "Text", "Text", "Text", "From other tools", "From other tools", "From other tools", "From other tools"])
    let drawio = try #require(formats.first { $0.id == "drawio" })
    #expect(drawio.name == "draw.io" && drawio.hint == "A diagram, or copied shapes")
    #expect(drawio.accept == [".drawio", ".dio", ".svg", ".png", ".xml", ".txt"])
    #expect(formats.last?.example.hasPrefix("package Vehicles {") == true)
  }

  @Test func eachExampleGoesToItsOwnReader() throws {
    for format in try ImportRule.formats() {
      #expect(try ImportRule.readAs(format.id, text: format.example) == ImportRule.Reading(as: format.id, name: format.name, refused: nil), "\(format.id)")
    }
  }

  @Test func theSysmlFilesOfAFolderOrAPick() throws {
    let names = ["g/ports/Ports.sysml", "g/README.md", "g/B.SYSML", "g/.git/x.sysml", "g/a.sysml", ".g/a.sysml", "a.sysml.bak"]
    #expect(try ImportRule.sysmlFiles(names, folder: true) == .read([2, 4, 0]), "by name, hidden ones and others left out")
    #expect(try ImportRule.sysmlFiles(["g/\u{FF5E}.sysml", "g/\u{1F600}.sysml"], folder: true) == .read([1, 0]), "by UTF-16 units")
    #expect(try ImportRule.sysmlFiles(["README.md"], folder: false) == .field(0), "one picked alone, whatever its name")
    #expect(try ImportRule.sysmlFiles(["README.md", "notes.txt"], folder: false) == .refused("None of these is a .sysml file."))
    #expect(try ImportRule.sysmlFiles(["g/README.md"], folder: true) == .refused("This folder has no .sysml file in it, nor in its folders."))
    #expect(try ImportRule.sysmlFiles([], folder: true) == .refused("This folder has no .sysml file in it, nor in its folders."))
  }

  @Test func aTextIsReadAsWhatItIsWhicheverFormatWasChosen() throws {
    let drawio = "<mxfile><diagram name=\"Page-1\"/></mxfile>"
    #expect(try ImportRule.readAs("mermaid", text: drawio) == ImportRule.Reading(as: "drawio", name: "draw.io", refused: nil))
    #expect(try ImportRule.readAs("d2", text: "package Vehicles {\n  part def Vehicle;\n}") == ImportRule.Reading(as: "sysml", name: "SysML v2", refused: nil))
    #expect(try ImportRule.readAs("compose", text: "@startuml\nA -> B\n@enduml") == ImportRule.Reading(as: "plantuml", name: "PlantUML", refused: nil))
    #expect(try ImportRule.readAs("xmi", text: "package Vehicles {\n}").readAs == "xmi", "XMI chosen takes no SysML")
  }

  @Test func whySysmlDidNotComeInInPlainWords() {
    #expect(ImportRule.sysmlRefused("Line 1, column 7: expected a name.", text: "Hello world, this is my robot.")
      == "This does not read as SysML v2: a model starts with a package or a definition, as \"package Robots {\" or \"part def Arm;\" do. Nothing was imported.")
    #expect(ImportRule.sysmlRefused("Line 3, column 15: expected a name.", text: "package A {\n  part x : ;\n}")
      == "Line 3, column 15: expected a name. Nothing was imported: mend the text and import it again.")
    let said = "g/a.sysml, line 2, column 19: expected a type."
    #expect(ImportRule.sysmlRefused(said, text: nil) == "\(said) Nothing was imported: mend the file and import it again.", "of files, the file blamed")
  }
}
