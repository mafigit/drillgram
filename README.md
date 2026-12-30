# Drillgram

Architecture diagrams you can drill into.

A design tool for **product engineers**: draw software architecture as boxes that open into
deeper diagrams, and export them as pictures or as text. A web app with a server of its own:
you sign in, and your diagrams are kept there, in as many workspaces as you like.

![The Web Shop of the example, opened: its parts inside the frame, its neighbours outside](docs/preview.png)

## Drillgram, drawn in Drillgram

This is Drillgram's own architecture as a [C4](https://c4model.com) diagram, from the whole down to
the code. Press a picture to open that diagram in the viewer. There a box drawn as a stack of sheets
opens into its parts, and the three ways to run Drillgram are tabs at the top.

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/view-1"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/context-dark.svg"><img src="docs/diagram/context-light.svg" alt="System context: a Product Engineer draws with Drillgram, a Diagram Reader looks at embedded diagrams, and an AI Agent edits over MCP. Drillgram uses an Identity Provider, Miro, and STUN and TURN."></picture></a>

<details>
<summary>Inside Drillgram: its containers</summary>

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/inside-Drillgram"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/containers-dark.svg"><img src="docs/diagram/containers-light.svg" alt="Containers of Drillgram: the Web App keeps workspaces on the Server, which has a Database, or in Browser Storage. An Edge Worker relays for the build without a server. The Apple App edits files, and the Viewer shows exported diagrams."></picture></a>

<details>
<summary>Inside the Web App: its components</summary>

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/inside-WebApp"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/web-app-dark.svg"><img src="docs/diagram/web-app-light.svg" alt="Components of the Web App around one open diagram: the Editor shows it on the Canvas, changes it in the Workspace Store, reads files with the Diagram Model and arranges cards with the Layout Engine. The store applies edits with the Core, which also gives the canvas its pictures."></picture></a>

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/view-5"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/web-app-saving-and-sharing-dark.svg"><img src="docs/diagram/web-app-saving-and-sharing-light.svg" alt="Components of the Web App that save and share: Pages and the Workspace Store use the API Client, which saves on the server or in the browser. The store tells other browsers through Collaboration, and the Editor shares a diagram with an agent through the Agent Tools."></picture></a>

<details>
<summary>Inside the Diagram Model: its code</summary>

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/inside-DiagramModel"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/diagram-model-dark.svg"><img src="docs/diagram/diagram-model-light.svg" alt="Code of the Diagram Model, TypeScript interfaces: a Workspace holds one Model and many of View. The model holds each ModelObject once and each Connection, which joins two of them. A view places some of the boxes and may tell a Flow."></picture></a>

</details>

</details>

<details>
<summary>Inside the Server: its components</summary>

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/inside-Server"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/server-dark.svg"><img src="docs/diagram/server-light.svg" alt="Components of the Server: the HTTP API asks Sign-In who is there, reads and writes through the Store and tells Rooms of changes. Rooms connect browsers, and the Agent Relay passes on the calls of an agent."></picture></a>

<details>
<summary>Inside the Store: its tables</summary>

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/inside-Store"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/store-dark.svg"><img src="docs/diagram/store-light.svg" alt="Tables of the Store: workspaces stand in spaces. The tables workspace_members and space_members give users their roles, and workspace_log keeps every change of a workspace and whose it was."></picture></a>

</details>

</details>

<details>
<summary>Inside the Edge Worker: its components</summary>

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/inside-EdgeWorker"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/edge-worker-dark.svg"><img src="docs/diagram/edge-worker-light.svg" alt="Components of the Edge Worker: the Router hands tabs and tool calls to an Agent Session, which answers with the MCP Endpoint, and browsers to a Signal Room."></picture></a>

<details>
<summary>Inside the Agent Session: its code</summary>

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/inside-AgentSession"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/agent-session-dark.svg"><img src="docs/diagram/agent-session-light.svg" alt="Code of the Agent Session in TypeScript: the class AgentSession sends the tab an AgentCall, which names one AgentTool, and waits for its AgentReply."></picture></a>

</details>

</details>

<details>
<summary>Inside the Apple App: its components</summary>

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/inside-AppleApp"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/apple-app-dark.svg"><img src="docs/diagram/apple-app-light.svg" alt="Components of the Apple App: Screens show the view on the Tiled Canvas, send changes to the Session and keep them with the File Keeper. Both ask the Native Core."></picture></a>

<details>
<summary>Inside the Session: its code</summary>

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/inside-Session"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/session-dark.svg"><img src="docs/diagram/session-light.svg" alt="Code of the Session in Swift: the actor Session runs on a CoreThread, asks the native core through the enum Core and answers with a Shown, which holds one Workspace."></picture></a>

</details>

</details>

</details>

<details>
<summary>Where it runs: three setups</summary>

**On iPad and iPhone.** The app alone, with the core in it: no server and no account. You build it from
its source with Xcode, or let a tool like Sidelight or SideStore sign and install a
[ready build](https://github.com/mafigit/drillgram/releases/tag/app) with your own Apple account; it
is not in the App Store.

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/view-2"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/on-ipad-and-iphone-dark.svg"><img src="docs/diagram/on-ipad-and-iphone-light.svg" alt="Drillgram on iPad and iPhone: a Mac with Xcode installs the Installed App on the device, and a Product Engineer edits files in it. It reads and writes workspaces in Files, and keeps a workspace that is in no file yet in its App Storage."></picture></a>

**On Cloudflare.** The web app as static files, and a Worker for what is no file: agents and drawing
together. No accounts and no database: the browser keeps the workspaces.

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/view-3"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/on-cloudflare-dark.svg"><img src="docs/diagram/on-cloudflare-light.svg" alt="Drillgram on Cloudflare: the Browser loads the app from Static Assets and keeps the workspaces. It relays through a Worker, which an AI Agent calls too and which keeps its sockets in Durable Objects."></picture></a>

**Self-hosted with Helm.** One Pod with the server and the web app in it, and PostgreSQL. The chart brings
the database, keeps it on a volume and dumps it before each upgrade, or takes one you run. The chart's Service is the
one way in; an Ingress in front of it, with a host name and TLS, is optional and off by default.

<a href="https://mafigit.github.io/drillgram/#/w/diagrams/view/view-4"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/diagram/self-hosted-with-helm-dark.svg"><img src="docs/diagram/self-hosted-with-helm-light.svg" alt="Drillgram self-hosted with Helm: Any Browser and Any MCP Client reach the Service of a Kubernetes cluster, which passes on to the App Pod with the server and the web app. The Pod reads and writes PostgreSQL, which is bundled, on a volume, or a database of your own."></picture></a>

</details>

## What it does

- **Home**: the workspaces you opened last, your favourites (a star on any of them), all of them
  to browse, sorted and filtered, and a search by name. Start a blank workspace, an example or a
  course from there.
- **Spaces** (with a server): a team's workspaces under one name. Its members open each of them
  with their role in the space: owner, editor or viewer.
- **Boxes that open**: every box holds a diagram of its own. Open it to see its parts, go back
  with the breadcrumb. A connection of a part also shows one level up.
- **Shapes**: C4's Person, Software System, Container, Component, Infrastructure Node and Code, a plain box, 46
  flowchart outlines and tables.
- **Icons of your own**: import SVG files or an Iconify set as a set of icons, into your
  browser's library or, with a server, a space's for all its workspaces. A picked icon goes into
  the workspace, cleaned of anything that could run, and an exported SVG names its set, licence
  and author.
- **Layout**: connectors run around the cards, a dragged card snaps to a free place, and
  "Arrange" lays out the whole diagram; "Arrange for short lines" in the menu "More" makes it keep the
  lines short rather than put cards in levels and rows.
- **Undo, redo and a timeline**: every change is logged with its time. Step back and forth, or
  drag the timeline to see the diagram as it was. The log survives a reload.
- **Lock**: look at a workspace without changing it by accident. Kept in the browser.
- **Comments**: pin a remark to a place on the diagram or to a card, reply, resolve. They
  reach the others in a shared session at once, and undo leaves them alone.
- **Flows**: C4's dynamic diagram. A flow tells a use case as numbered steps along the
  connections of the model, each with its own text, a reply going back; play it step by step,
  and export it as a picture or as a Mermaid or D2 sequence diagram.
- **Decisions**: diagrams show what was decided, not why. Record architecture decisions (ADRs:
  context, decision, consequences, a status such as "Superseded by ADR-002") next to the boxes
  they are about; a badge on each card counts them. Kept in the history like any change, and
  exported as one Markdown document.
- **Import and export**: SVG, PNG, Mermaid and D2 out, UML as PlantUML and XMI 2.5.1 (with its layout, UMLDI), the whole workspace as Markdown for an LLM; Mermaid (C4 and flowcharts), D2 and
  Docker Compose in.
- **SysML v2** (based on OMG SysML 2.0): read, draw and write its textual notation. A `.sysml`
  file's (or a whole folder's, read as one model) parts, ports, connections, requirements, actions, states, cases, sequences and
  allocations become boxes and lines in the general, interconnection, action flow, state
  transition and sequence views; written back, what you did not change comes back byte for byte,
  and the places of the boxes travel in the file. Hints say where a model goes against SysML.
- **A landscape from the teams' workspaces**: each team keeps its own workspace, and "Gather
  from workspaces" brings their people and software systems onto one Overview as linked boxes,
  the same system of two teams as one. "Update from sources" brings their changes in.
- **Models from what runs**: a Docker Compose file's services become containers, and "Compare
  with Docker Compose" on a software system lists what differs between the file and the model.
- **Working together**: share a workspace under a link. Whoever opens it changes the diagrams
  with you, live, and you see each other's pointers. The browsers talk to each other directly
  (WebRTC).
- **Agents over MCP**: on your own server an agent reads your diagrams with an access token, and changes them if you let it, with no tab open. Or pair Claude, Codex or any MCP client with the open workspace. It can
  navigate and edit the diagrams, arrange them, import and export, and undo changes; you see
  each change as it is made.
- **A workspace as a file**: export a workspace with its history, and import it in another
  browser or on another server.
- **On iPad and iPhone**: an app of its own that edits workspace files. It does not connect to a
  server, and you [build it from source](context/operations.md#the-apple-apps) on a Mac.
- **A tour**: the first visit offers a tour of five short steps on an example, in a workspace of
  its own; it ends back in yours, or keeps the example. "More" offers it again.
- **Tutorials**: courses taken in the editor itself, beside the canvas, one small step at a
  time: read, draw, answer a question or mend a diagram, with checks that tick as you work,
  hints, and "Do it for me". The first teaches the C4 model in 17 modules, about three hours,
  on a made-up city bike-sharing company: from a first sketch through context, containers,
  components, code, flows, deployment and the landscape to a review, and last a system of your
  own. Jump to any module; an agent can coach you over MCP.
- **Examples to build on**: a catalogue of whole sets: a bookshop in every C4 diagram, three
  AWS architectures and three on Google Cloud, drawn with the clouds' own icons and frames.
- **Sign-in your way**: a password, single sign-on (OpenID Connect), or the proxy in front of
  the server says who you are, by a header or a signed token, as Grafana does it.

## Not built yet

- **More export formats**, decided in issues.

## Run it

Needs git and Docker.

```sh
git clone --recurse-submodules https://github.com/mafigit/drillgram.git
cd drillgram
docker compose up --build
```

Then open `http://localhost:8080`, sign in as `admin@example.org` with the password
`drillgram-dev`, and choose "Open the bookshop example". The first build takes a few minutes. The
database keeps its data between runs; [compose.yaml](compose.yaml) says how to set your own
passwords and address.

To work on the app instead, with [mise](https://mise.jdx.dev):

```sh
mise install
mise run dev     # the server with a PostgreSQL that keeps its data, and the app on http://localhost:5173
```

More commands, and everything the server can be told:
[context/operations.md](context/operations.md).

To see that the workspaces you have come out the same on the core in Rust as on the model in
TypeScript, in a clone (it only reads, sends nothing and prints counts; `different` is to be 0):

```sh
mise install && mise run setup && mise exec -- packages/core/bin/build small
```

The server's workspaces go from its database straight into the check, so nothing is left to delete;
the database itself refuses to write in that session:

```sh
# docker compose
docker compose exec -T -e PGOPTIONS='-c default_transaction_read_only=on' db \
  psql -U drillgram -At -c 'SELECT row_to_json(e) FROM workspace_log e' |
  mise exec -- packages/core/bin/check-logs /dev/stdin

# the Helm chart with its own PostgreSQL (release and namespace "drillgram")
kubectl -n drillgram exec statefulset/drillgram-postgres -- \
  env PGOPTIONS='-c default_transaction_read_only=on' \
  psql -U drillgram -d drillgram -At -c 'SELECT row_to_json(e) FROM workspace_log e' |
  mise exec -- packages/core/bin/check-logs /dev/stdin

# saved files: those of "Export workspace", or the folder the app keeps workspaces in
mise exec -- packages/core/bin/check-logs ~/Diagrams
```

### On Kubernetes

The [Helm chart](deploy/helm/drillgram/README.md) installs the hosted app with either a
bundled PostgreSQL database or an external PostgreSQL connection. Agent sharing and working
together come with it: see [how to connect an MCP client](context/operations.md#connect-an-mcp-client).

### Without a server

The same app can be built to run in the browser alone: nobody signs in, and the diagrams are
kept on the device in the browser that drew them.

```sh
mise run browser     # on http://localhost:5174
```

`pnpm --filter @drillgram/web build:browser` writes it to `apps/web/dist-browser`: files for any
static host. Agents and working together need a place of the site that is no file, which a
static host does not have. Before you host it for others, put your own name into `apps/web/imprint.html`
and `apps/web/privacy.html`: they say who runs the site. `mise run cloudflare` deploys the app
with both, MCP sharing and shared sessions, on Cloudflare Workers Free. See
[how to connect Claude, Codex, or Claude Code](context/operations.md#connect-an-mcp-client).

## What is where

| Folder | What |
| --- | --- |
| `apps/web` | The app: Vue 3, Vite, TypeScript, a canvas of its own that paints a diagram as one SVG. Journey tests in `e2e/`. |
| `apps/server` | The server: Go with Fiber, PostgreSQL. Users, sign-in, workspaces and their change logs. |
| `apps/apple` | The app for iPad and iPhone: Swift, on the core in Rust linked in natively. It edits workspace files. |
| `packages/model` | Boxes, connections, views and the file formats. No Vue. |
| `packages/core` | The core: the workspace and its change log in Rust, compiled to WebAssembly. The app opens workspaces on it. |
| `packages/layout` | The layout engine: Rust, compiled to WebAssembly. A git submodule. |
| `docs/journeys.md` | What a user can do, each with an end-to-end test. |
| `context/` | What the app does now and how it is built. |

## How it gets built

The design lives in the project's issues.
Development is **test-driven first**: tests come before code, in every PR, with end-to-end
browser tests for everything a user can see.
Each issue is built in a pull request of its own.

See [AGENTS.md](AGENTS.md) for the rules agents follow.

## Licence

[Apache-2.0](LICENSE). Some parts are under other terms, listed in [NOTICE](NOTICE): the layout
engine in `packages/layout` (MPL-2.0), the icons a card can carry (each its own licence, see
[docs/icon-licences.md](docs/icon-licences.md)), the components generated by shadcn-vue (MIT)
and the Geist font (OFL-1.1). `REUSE.toml` says it for every file, and the full check holds
every file, npm package and crate against a list ([docs/agents/licences.md](docs/agents/licences.md)).
SysML is a trademark of the Object Management Group; Drillgram's SysML v2 support is its own
code, written from the OMG specification, and is not certified by OMG.
