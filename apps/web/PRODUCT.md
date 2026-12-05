# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences, equally primary:

- **Product engineers** who draw and explain their own team's system: onboarding, design reviews,
  recording decisions next to the boxes they are about.
- **Architects across teams** who keep an organisation's landscape: each team keeps its own
  workspace, and the Overview gathers their people and software systems into one picture.

AI agents (Claude, Codex, any MCP client) are a third kind of user: they navigate and edit the
open workspace while a person watches.

## Product Purpose

Architecture diagrams you can drill into. A box holds a diagram of its own; open it to see its
parts, go back with the breadcrumb. Diagrams are kept on a server the user signs in to, or in
the browser alone. Success: a reader understands a system level by level, and the diagram stays
true to the system as it changes.

## Positioning

- **A model, not a drawing**: boxes open into deeper diagrams, and a connection of a part also
  shows one level up.
- **History you can scrub**: every change is logged with its time; undo, redo and a timeline
  show the diagram as it was. Architecture decisions (ADRs) sit next to the boxes and live in
  the same history.
- **Agents edit it live**: over MCP, an agent changes the open workspace and the person sees each
  change as it is made.
- **Open and self-hosted**: Apache-2.0; runs on the user's own server, on Kubernetes, on
  Cloudflare Workers, or in the browser with no server at all.

## Operating Context

- A canvas editor (Vue Flow) used on desktop browsers first; tablet is tested.
- Sharing a workspace under a link: others edit live and see each other's pointers (WebRTC).
- Import from Mermaid, D2, Docker Compose and XMI; export to SVG, PNG, Mermaid, D2, PlantUML,
  XMI and a workspace file with its history.
- A first-visit tour of about four minutes, on an example.

## Capabilities and Constraints

- Shapes: C4 (Person, Software System, Container, Component, Infrastructure Node, Code), a plain
  box, flowchart outlines, tables, and UML as a typed layer on boxes.
- C4 and free drawing come first. UML is there for who asks for it: its controls show only where
  it is used (a view in a UML notation, a box or line that is UML), never by default.
- Layout engine in Rust/WebAssembly (`packages/layout`); "Arrange" runs off the main thread.
- Behaviour rules are binding (`docs/agents/design.md`): every press gives feedback at once, the
  page never freezes, results move into place, errors are cards in the top right.
- Every user-facing feature is a journey with an end-to-end test (`docs/journeys.md`); every
  diagram feature is also an MCP tool.
- The repository is public: nothing private, no employer, no work names in any file.
- Not decided: iOS and Android apps may follow the web app.

## Brand Commitments

- Name: Drillgram. Tagline: "Architecture diagrams you can drill into." Logo: `public/logo.svg`.
- Voice: short, plain sentences. No jargon, no marketing tone.
- Geist (font) and shadcn-vue (component base) stay as fixed constraints.
- C4 notation and c4model.com terms are kept faithful, not restyled loosely.
- Icons on cards come only from the allow-list in `docs/icon-licences.md` and are never changed.

## Evidence on Hand

- Screenshot: `docs/preview.png` (the example Web Shop, opened).
- Example catalogue in the app: a bookshop in every C4 diagram, three AWS and three Google Cloud
  architectures.
- No testimonials, customers, usage numbers or press exist. Do not invent them.

## Product Principles

1. Depth over sprawl: one level at a time, the next level one click away.
2. Nothing ever just sticks: every action answers at once and says so when it fails.
3. The record is the product: history, decisions and comments outlive any single picture.
4. People and agents share one surface: whatever an agent does, the person sees happen.
5. Faithful to the notation: C4 means what c4model.com says it means.

## Accessibility & Inclusion

WCAG 2.2 AA is the required standard. Controls have roles and accessible names (tests find
them that way); work in progress sets `aria-busy`; `prefers-reduced-motion` keeps the spinner
and drops the movement.
