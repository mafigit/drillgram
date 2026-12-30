import Foundation
import Testing
@testable import DrillgramKit

/// A box compared with a Docker Compose file (J100): what differs is the core's
/// (`compare_with_compose`): services the box has no container for, containers whose technology is
/// not the file's, containers with an image the file has no service for.
@Suite struct ComposeTests {
  let first = """
  name: shop
  services:
    web:
      build: ./web
      depends_on: [api]
    api:
      image: ghcr.io/acme/shop-api:1.4
    cache:
      image: redis:latest
  """
  let later = """
  name: shop
  services:
    web:
      build: ./web
    api:
      image: ghcr.io/acme/shop-api:1.5
    mailer:
      image: acme/mailer:2
      labels:
        org.opencontainers.image.description: Sends the mails
  """

  @Test func whatDiffersFromALaterFile() async throws {
    let session = try await Session.open(try Workspace.empty())
    _ = try await session.importDiagram("compose", text: first)
    let shop = try #require(try await session.shown().workspace.model.objects.first { $0.name == "shop" })
    let differences = try await session.composeDifferences(box: shop.id, text: later)
    let missing = try #require(differences.first { $0.kind == "missing" })
    #expect(missing.service == "mailer" && missing.technology == "acme/mailer:2" && missing.description == "Sends the mails")
    let differing = try #require(differences.first { $0.kind == "differing" })
    #expect(differing.name == "api" && differing.model == "acme/shop-api:1.4" && differing.file == "acme/shop-api:1.5")
    let extra = try #require(differences.first { $0.kind == "extra" })
    #expect(extra.name == "cache" && extra.technology == "redis" && extra.box != nil)
    #expect(differences.count == 3, "\(differences)")
  }

  /// Which cards offer the comparison (the web's cardMenu): a software system with containers, as
  /// the core's scene says it (`containers`).
  @Test func aSoftwareSystemWithContainersOffersIt() throws {
    let example = try Core.loadExample()
    let overview = Scene(workspace: example, view: "landscape", faces: faces, icons: nil)
    #expect(overview.cards.first { $0.id == "WebShop" }?.containers == true)
    #expect(overview.cards.first { $0.id == "Customer" }?.containers == false)
  }
}
