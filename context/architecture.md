# Architecture

## Layout

| Path | Package | Role |
| --- | --- | --- |
| `apps/web` | `@drillgram/web` | Vue 3 app. `vite.config.ts` holds the PWA manifest (`VitePWA`); `src/components/ReloadPrompt.vue` registers the Workbox service worker and asks before updating. A script in `index.html` throws the service worker away and loads the page anew when a file of `assets/` fails to load (a kept copy of an earlier build, J72). |
| `apps/web/src/components/DiagramEditor.vue` | | The editor: toolbar, canvas, the screen around the canvas. `AppHeader.vue` is the top bar (name, breadcrumb slot, theme menu: `useTheme.ts` sets the classes `dark` and the palette's (`solarized`, `catppuccin`) on `<html>`, the tokens are in `assets/main.css`); the editor's tools sit in a floating bar at the bottom of the canvas. The canvas itself is Vue Flow (`@xyflow/vue`) with our node, edge and controls in `src/components/canvas/`; cards can be dragged, the canvas panned and zoomed (wheel pans, Ctrl or pinch zooms). `src/components/ui/` holds the shadcn-vue components (generated, owned by us). It shows the view named in the address (`src/router/index.ts`: `/` is the System Landscape, `/view/<id>` any other view, unknown addresses fall back to `/`), with a breadcrumb, an Open button on objects that have a next level, a picker for objects that are already in the model, and the connections made inside its cards, one level up. The workspace comes from `src/composables/useWorkspaceStore.ts`: it holds the `History`, gives the workspace at the cursor, and `dispatch(event)` is the one way to change it (also `undo`, `redo`, `goTo`). What a browser saved under an earlier name of the app (keys starting with `ped.` or `drillplan.`) is taken over once at start (`src/lib/formerKeys.ts`). Saved on every change under the `localStorage` keys `drillgram.workspace.v1` (the workspace, the truth) and `drillgram.history.v1` (start, events, cursor); a saved log that does not replay to the saved workspace is dropped. The editor shows `openView(workspace, view)`: opening a view is no change. `HistoryPanel.vue` is the timeline (a range input) and the change log; undo, redo and the History button sit in the top bar. On a flow (J13) `FlowSteps.vue` takes the top right corner (where the minimap is on other views): the steps, the form that adds one, "Play flow"; a line drawn from card to card there picks its connection for the next step, and the played step fades the rest as a selected card does. `ViewTabs.vue` has "New flow" beside "New view", and the notation of the view (J89) beside them. "Dependency matrix" (`DependencyMatrix.vue`, a read-only dialog) stands above the controls of the view, bottom right, in a row of its own (`CanvasControls.vue` takes it in its slot): beside the tabs, with the notation, the row covered the labels of connectors near the top of the canvas, and the header has no room left on a tablet. The view inside a box that stands in another draws that box as a dashed boundary (`enclosure`, J96) around the frame and its other parts' cards; a drop, a resize and "Arrange" (`arrangeAroundEnclosure`: the frame among those cards first, then that block among the rest) keep it whole, and the notation's popover has its switch. "System Context" on a card opens its System Context view (J95). "Where used" on a card opens `UsagesPanel.vue` in the top right corner (J88), where the history and the comments also open; a delete used elsewhere asks first in a dialog. A flow drawn as a sequence (J97) has its cards placed by `canvas/sequenceLayout.ts` instead of the view's positions, and its lifelines and arrows in the label layer; "Flow style" stands where the notation's button stands on other views. "Model graph" (`ModelGraph.vue`, laid out in `workers/graph.worker.ts`) and "Model tree" (`ModelTree.vue`) are read-only dialogs beside the matrix (J98). "Tags and perspectives" beside "Dependency matrix" opens `TagsPanel.vue` in the same corner (J12); the reader's focus, hidden tags and perspective (`useTagLens.ts`) leave boxes out of `nodes` and `links` and put badges on the cards. Delete on a card outside the frame asks to leave it off the view (J94); `CanvasKey.vue` shows the note of what is not shown for brevity above the key.|
| `apps/web/src/export` | | Export of the open diagram. `svg.ts` draws a `Scene` (cards, connectors, frame, group frames, title, key; built by `exportScene` in `DiagramEditor.vue`) as a standalone SVG; `key.ts` (J92) turns what is on the diagram (`DiagramKey`: kinds, shapes, icons, card and line colours, line styles, lifted lines, counts, notes, frames, UML) into the key's entries (`keyList`: an ID, words and a sign each), which `canvas/CanvasKey.vue` and `svg.ts` both draw, with the meanings the workspace gives them under their words (`Workspace.key`, the event `keyMeaningSet`), and which `read_diagram` reports; pure and unit-tested with a fake text measure; `palette.ts` holds the light theme as hex (a test keeps it equal to `assets/main.css`); `download.ts` measures text, puts the font and icons in as `data:` URLs, paints the PNG and saves the file. A UML classifier is drawn with its compartments (`umlCard`) and a UML relationship with its ends (`umlEndMarks`, from `canvas/umlEnds.ts`), as the canvas draws them (issue #41); a pseudostate is its sign alone (J105). `textOf` writes a state machine with what its composite states hold (`states`, from `stateDiagramOfView`) in Mermaid and PlantUML. The menu is `src/components/ExportMenu.vue` (PlantUML only for a view in a UML notation); `src/components/ImportMenu.vue` is the import dialog (Mermaid, D2), and `bringDiagram` in `DiagramEditor.vue` lays an imported file out, with the lines the diagram will draw (`importedLines` in the model: one per pair and way round one level up, with its label), and dispatches `diagramImported`. |
| `deploy/helm/drillgram` | Helm | The hosted image, a Service and optional Ingress (with ingress-nginx's timeouts an hour long for WebSockets). One replica: the server keeps the tabs that share with an agent and the rooms of shared sessions in memory. PostgreSQL runs as a StatefulSet with a volume claim, or the app uses an external connection URL from a Secret. |
| `apps/web/src/tour` | | The tour of the first visit (J63). `steps.ts`: the steps in their order, what each says and points at (CSS selectors), the diagram of the example it is about (the Overview, the inside of "Web Shop", the flow "Checkout", the view "Deployment"; `TourPlace`), whether it shows that diagram whole, and how it knows that it was answered, from a `TourScene` the editor gives (where it is, how many objects, connections and changes, whether the history is open). `place.ts`: where the card stands beside its target. `seen.ts`: the browser's note that the tour was begun or skipped. All pure and unit-tested; `components/TourGuide.vue` draws the card and the light and is mounted by `DiagramEditor.vue`. |
| `apps/web/src/collab` | | Working together (J19), with a server and without one. `rooms.ts`: a room of the signalling server as a pure function (who is seated as host or guest, who gets which message of a handshake; the host proves itself with the secret the room's name is a hash of). `apps/web/worker/signalRoom.ts` is that server in the Worker (a Durable Object per room, WebSockets that hibernate, STUN and TURN servers handed to who takes a seat), beside the MCP relay; `signal.vite.ts` beside the app's config is the same for the dev server of the app without a server, which has no Worker; the server's is `internal/rooms` (Go), held to `rooms.ts` by scenarios both play (`apps/server/internal/api/testdata/rooms.json`). `signal.ts` is the browser's WebSocket to a room, `peer.ts` the direct connection (WebRTC data channel; `frames.ts` cuts large messages), `relay.ts` the way through the room for two browsers without a direct one (AES-GCM with the key of the link, pointers said more seldom), `session.ts` what is said over it: the host serves its change log (`LogServer`: read, append) to the guests, tells them when it moved, and passes on who is there and where everybody points. `sharing.ts` puts these together for the editor; `name.ts` keeps the name somebody goes by. See "Working together" below. |
| `apps/web/src/viewer` | | The viewer (J80), its own build (`build:viewer`, `viewer.html`, `base: './'`): `load.ts` reads the file of `?src=`, `readOnlyStore.ts` gives it to the editor as a store that changes nothing (`readOnly`: the editor is locked and shows no control that changes anything), `main.ts` a hash router with the editor's addresses (`/w/diagrams/view/<id>`, `lib/viewPath.ts`). `embed.js` is a plain script, copied as it is, that puts the viewer in an iframe for each `[data-drillgram]`; the viewer names the frame by `postMessage`. |
| `packages/viewer` | `drillgram-viewer` | The viewer as an npm package: `build:package` copies `apps/web/dist-viewer` with `LICENSE` and `NOTICE` into `dist/`; `bin/drillgram-viewer.mjs` copies that into a folder of a site. |
| `apps/web/licences.vite.ts` | | `THIRD-PARTY-NOTICES.txt` in every build: each package whose module or file is in the bundle (and those our stylesheets `@import` by name), with its licence files as they are. The icons' notice is `tech-icons.vite.ts`. |
| `apps/web/e2e` | | Playwright journeys `j<N>-<name>.spec.ts`, PWA tests `pwa-*.spec.ts`, fixtures in `fixtures.ts`, page object `pages/editor.ts`. |
| `packages/model` | `@drillgram/model` | Domain types shared by all apps, no Vue. |
| `packages/model/src/diagram` | | `workspace.ts`: the `Workspace` the editor holds, one `Model` (objects with an optional `parent`, connections with ids) and `View`s (optional `scope`, positions of the objects placed on it, ids of the connections shown). Editing functions never mutate their input; `validateWorkspace` guards what is loaded. Everything is a box: an object has a kind (a plain box or one of C4's five shapes, `ELEMENT_KINDS` in `model.ts`) and no kind says what lives in what. One kind counts for what comes onto a diagram by itself: an infrastructure node (`isInfrastructureNode`, J82) stands only on the views it was added to or placed on; `syncView` puts none on the Overview, `withNeighbours` neither it nor a box for it around a frame, and `reachesCard` keeps its connections off every view it is not on (`liftedConnections`, the boundary relationships of `diagramOfView`, the editor's red lines to the frame); `removeCards` deletes it with its last card. Views are the Overview (`ROOT_VIEW_ID`) and one view inside each object that was opened (`scope`); there are no levels. `drillDown` opens the view inside any object and creates it on first use, or, from an added view, the object's view of the same name when there is one (J74); `syncView` fills the Overview with the objects that stand inside no other and an inner view with its object's neighbours each time they are opened, each neighbour as the card `outsideCard` names (the box that holds it beside the opened box: another system's container stands as that system, J81; a card already there for it stays); `addObject` on an inner view sets `parent`; `breadcrumb` gives the way back. `parseWorkspace` upgrades workspaces saved with C4 levels and System Context views. `placeObject` shows an existing object on another view (only kinds that belong on that level). A card is `CARD` in size unless its view stores another size for it (`View.sizes`, read with `cardSize`). Cards never come closer than `CARD_GAP`, each with its own size: `fitsOnView` tells, `moveObject` refuses a bad place, new cards take the first free one. `arrangeView` puts listed cards at new places with new sizes in one go and refuses the whole arrangement if one card does not fit. A `View` with a `name` is one that was added to a box beside its first view (`addView`, `renameView`, `removeView`, `viewsOf`; ids `view-<n>`): `syncView` puts nothing on it, `findViewInside` and the breadcrumb mean the first view. `canShow` holds the rule for what a diagram may show (any object, from any depth, but not the object the diagram is inside nor what that stands inside); `viewTitle` gives its short title (tabs, history, breadcrumb). `viewType` reads the C4 diagram a view is off what it shows, never stored (J93): the Overview a System Landscape, inside a software system a Container, inside a container a Component, inside a component Code, a flow Dynamic, a view inside a deployment or infrastructure node or an added view with a deployment node on it Deployment, an added view else its box's type, inside any other box none; it has the place where a System Context view will be named. `diagramTitle` is the title C4 gives it, "Container View: Online Shop - Runtime", the view's title where there is no type; the canvas (`titleParts`), the export, `diagramOfView` and `flowSequence` write it. `Workspace.key` keeps what the entries of the key mean (J92), by the entries' IDs (`apps/web/src/export/key.ts`); `applyEvent` carries it over every other change as it does the hints' settings. a view lists the connections made on it; `liftedConnections` derives, per view, those made inside its cards, between the cards that hold their ends (one per pair of cards and direction, none where the view has its own between the same two cards); they are never stored. `liftedLabel` says what such a line says: its one connection's label and technology, or "n connections"; the canvas and `diagramOfView` both use it. `viewToDiagram` turns a view into the format-neutral C4 `Diagram` that the `DiagramFormat` converters (`mermaid.ts`, `d2.ts`) read and write; `diagramOfView` gives what the canvas shows for export (title, the opened object as `boundary`, the connections drawn on it and those lifted from inside its cards, ids unique also without regard to case). `writableAsMermaid` makes any diagram fit for Mermaid (no double quotes or line breaks, no relationships to the boundary; a plain box a system, code a component, an infrastructure node a container). Deployments (J83, J91): `deployments(ws)` works out once per workspace (a `WeakMap`, as a workspace never changes) the nodes each box is deployed in (`deploymentsOf`, its instances) and each node's environment (`environmentOf`: the first added view its outermost node stands on); `endCards` gives the cards a view draws a connection's end at, the box's own card or one per instance of the view's environment, for `liftedConnections` and `deploymentDiagramOfView`; `chainsFor` gives the way up of each instance for the neighbours around a node's frame. `deploymentDiagramOfView` is a view as C4's deployment diagram (level `deployment`, nodes nested with `inside`, one element per instance), which only `mermaid.ts` writes (`C4Deployment`; D2 refuses the level and writes the cards of `diagramOfView`); `importDiagram` brings one in through `importDeployment`. A flow (J13) is an added view with `flow: { steps }` (`addFlow`, `isFlow`): each `FlowStep` goes along a connection by its id, with its own text, technology and `reverse`; `addFlowStep` places its ends, `editFlowStep`, `moveFlowStep`, `removeFlowStep` change the list, `flowSteppable` says which connections can be steps there, `flowAtHand` which of them the list of "Add step" offers (drawn on a diagram of the same box, or both ends on the flow). A flow never shows a connection of the model: `syncView` gives it nothing, `connectable` refuses, `liftedConnections` is empty; `flowLines` gives its numbered lines (one per pair of cards and way round), which the canvas and `diagramOfView` draw. `keptSteps` drops the steps whose connection or card is gone (after `removeConnections`, `removeObjects`, `removeCards`), and `parseWorkspace` mends a saved one the same way; `validateWorkspace` refuses any other wrong flow. `sequence.ts`: `flowSequence` gives a flow as a sequence (participants, numbered messages), `sequenceAsMermaid` and `sequenceAsD2` write it. A System Context view (J95) is an added view of the Overview with `context` (the box it is about): `addContextView` makes it once per box that stands on the Overview (`contextable`), `syncView` fills it (`withContext`: the box, and the outermost box of each other end of a connection of it or its parts, kept in `around` so that one nothing brings goes again), `viewTitle` and `viewsOf` call it "<box>: System Context", `viewType` "System Context" and `diagramTitle` "System Context View: <box>", `renameView` leaves it, `removeObjects` takes it with its box. The box around the opened one (J96): `enclosingSwitch` (the box a view's box stands in, and whether it is drawn: `View.enclosing`, else for C4's shapes), `enclosingOf` (that box and the cards of its other parts), `setViewEnclosing`, `enclosingStaysClear` (as `groupFramesStayClear` for frames, with `ENCLOSING_FRAME` around the frame and those cards); `withNeighbours`, `addObject` and `placeObject` put cards where it stays clear (`clearOfEnclosing`), and `diagramOfView` writes it as `Diagram.enclosing`, which Mermaid and D2 nest around the boundary. A view's `leftOff` (J94) lists what it leaves off, not shown for brevity: `canLeaveOff` (a card around the frame, a box of the Overview's first view), `leaveOff`, `showAgain`; `syncView` and `withNeighbours` skip them, `keptLeftOff` (after every event, and on load) forgets one that stands on the view again or is gone. `tags.ts` (J12): `Workspace.tags` (groups with their tags) and `ModelObject.tags` (tag ids, one per group), `tagObject` by names, `untagObject`, `renameTag`, `removeTag`, `renameTagGroup`, `removeTagGroup`, `validateTags`; `applyEvent` carries the groups over every other change (`keptTags`), as with the settings of hints. `usages.ts` (J88): `findUsages` (views, connections with parts', flows, deployment of a box), `dependencyMatrix` (a box's parts or the Overview's boxes, connections counted at the first box of the matrix in `cardsFor`, the chain `liftedConnections` draws by: the object, its boxes, every deployment node it runs in), `deletionImpact` and `impactText` (what `removeCards` takes along, for the question before a delete); `boxesIn`, the boxes in a box as the matrix has them. `graph.ts` (J98): `modelGraph` (nodes and edges of the whole model) and `modelTree`; `forceLayout.ts`: a seeded force simulation. Derived, never stored. A flow's `style` (J97, `setFlowStyle`, `flowStyle`) is kept through every change of its steps. |
| `packages/model/src/uml` | | UML as a typed layer on the box model ([uml.md](../docs/agents/uml.md)). `model.ts`: `UmlElement` (a classifier: metaclass, visibility, abstract, stereotypes, attributes, operations, literals) on `DiagramElement`/`ModelObject.uml`, `UmlConnection` (metaclass, `source` and `target` ends with multiplicity, role, navigability and a diamond) on `Relationship`/`Connection.uml`, `View.notation` (`VIEW_NOTATIONS`); `umlElementProblem` and `umlConnectionProblem` say what is not well formed (`validateWorkspace`, `validateDiagram` use them; no UML rule is checked), `tidyUmlElement`/`tidyUmlConnection` make what a form or an agent gives into what is kept. `multiplicity.ts` parses and prints `1..*`; `members.ts` reads and writes a feature as UML writes it, and as Mermaid does; `mermaidClass.ts` is `mermaidClassFormat`, a Mermaid `classDiagram` both ways, which `textOf` (apps/web `export/download.ts`) writes for a view with the notation `umlClass` and `parseDiagramText` reads whatever was chosen. PlantUML (issue #41) is written only: `diagram/plantuml.ts` is `plantumlFormat`, a `DiagramWriter` (`format.ts`: `diagramWriters`, `getDiagramWriter`; `diagramFormats` are those read too) that hands a diagram to the writer of its notation (`PLANTUML_WRITERS`; `plantumlWrites` says whether there is one) and refuses one without; `plantumlClass.ts` writes the class diagram, `plantumlText.ts` what every writer writes alike. `d2.ts` writes a classifier as a `shape: class` and a UML relationship as a block (a comment says its metaclass and the ends that are not navigable, the arrowheads its marks, their labels the role over the multiplicity), and reads both back, the notation in `vars`. In `workspace.ts`: `ObjectDetails.uml` (`null`: none), `connect(…, uml)`, `setConnectionUml`, `setViewNotation`; `diagramOfView` carries both and the notation, `importDiagram` brings them and gives an empty notation the diagram's. Events: `connectionTyped`, `viewNotationSet`, and `uml` on `connected`. The state machine (J105, UML 4/15): `state.ts` has the vertices (`State`, `FinalState`, `Pseudostate` with its `kind`; `UML_ELEMENT_METACLASSES` are the classifiers and these), their signs (`vertexShape`, `vertexSize`: `addObject` and `importDiagram` give a pseudostate its outline and its small card) and a transition's parts (`trigger`, `guard`, `effect` on `UmlConnection`; `transitionLabel` and `parseTransitionLabel`: `connect` and `setConnectionUml` make a transition's label what its parts say). `connectable` lets a card be connected with itself; `ensureViewInside` opens a state onto a view with the notation `umlState`. `stateView.ts` (`stateDiagramOfView`) gives a view's state machine nested: the states inside each composite state, from the view inside it, with `DiagramElement.region` the name of the frame each stands in; `importDiagram` makes those frames again. `stateTree.ts` places each state and transition in its region, for `mermaidState.ts` (`mermaidStateFormat`, `isStateDiagram`: a `stateDiagram-v2` both ways, which `textOf` writes and `parseDiagramText` reads) and `plantumlState.ts` (in `PLANTUML_WRITERS`). |
| `packages/model/src/diagram/events.ts`, `history.ts` | | The change log. `WorkspaceEvent` is every change the editor can make (add, place, move, rename, delete, connect, label, load the example, arrange a view); `applyEvent` is the one reducer and must stay deterministic, `describeEvent` says a change in words. `History` is a start workspace, the logged events with their times and a cursor; `record`, `undo`, `redo`, `goTo`; one workspace per event is kept in memory (`states`, sharing what did not change), only start, events and cursor are saved. `History.comments` are the comments (J17, `comments.ts`: `applyComment`, `threadPlace`): from the log's `comment` entries, beside the cursor, so undo and the timeline leave them alone (`commentEntry` in `log.ts`). `renameObject`, `removeObjects`, `removeCards` and `openView` are in `workspace.ts`. "Delete" writes `cardsRemoved` (per view); `objectsRemoved` stays for older logs and the agent's `delete_boxes`. Flows (J13) have `flowAdded`, `flowStepAdded`, `flowStepEdited`, `flowStepMoved` and `flowStepRemoved` (positions from 0); renaming and deleting a flow are `viewRenamed` and `viewRemoved`. The description of a deletion that took steps of flows along says so. `exampleLoaded` carries the example's id (`example`, from the catalogue in `catalogue.ts`; without one the bookshop) and its `edition` (`EXAMPLE_EDITION` in `examples.ts` for the bookshop); without one it is the first, so an old log replays the example it was made on. The server and the browser's own server keep these entries as they keep any (opaque), so they needed no change. |
| `packages/model/src/diagram/hints.ts`, `c4Hints.ts` | | Hints (J87, issue #24): soft checks of the rules of a notation. A `RuleSet` belongs to a shape library (`owns` a box; C4's is `C4_RULES` in `c4Hints.ts`, its seven rules there), has `HintRule`s, pure functions from the workspace to `{rule, severity, element, view?, message}`, and is registered by `registerRuleSet` (UML well-formedness and OCL constraints register the same way later). `checkWorkspace` runs the rule sets the workspace uses (`ruleSetsOf`: one of its boxes is theirs) and has not switched off, keeps only hints about a rule set's own boxes and the connections between two of them, and leaves out those ignored (`hintKey`: rule, element and, for a hint about a place, the view). `hintsOnView` gives a view's. The settings are the workspace's own (`Workspace.hints`: `off`, `ignored`), changed by the events `hintsSwitched` and `hintIgnored`; `applyEvent` carries them over every other change (`keptHintSettings`, which drops an ignored hint whose element is gone), as the model's functions do not know them. In the editor `useHints` works them out in `workers/hints.worker.ts`, 150 ms after the last change; `HintsPanel.vue` lists them, the count is in the header (below `lg` the marker and the number with the controls of the view, bottom right: the header has no room there), markers on cards (`CANVAS_HINTS`; top left beside "Open", clear of the bottom of the card, where a double-click writes the description, and of the corners that resize it) and lines (`ConnectionEdge.vue`), one entry in the key. The agent's `check_diagram` (J7) answers the same. Nothing is refused and no error card is shown. |
| `packages/model/src/diagram/gather.ts`, `apps/web/src/lib/landscapes.ts` | | A landscape gathered from other workspaces (J99, C4's maturity level 5). `landscapeOf` takes a workspace's people and software systems that stand on its Overview and one relationship per pair and direction (parts' connections lifted to them); `gatherSources` brings such snapshots in (the event `workspacesGathered` carries them, so the log replays alike whatever the sources say later): matched by link, else by kind and name on the Overview, else new; name, description and external from the owner (a source that does not hold the box as external); what no source has any more is deleted. `ModelObject.sources` and `Connection.sources` (`SourceLink` in `model.ts`) keep the links; `renameObject` refuses and `editObject` keeps the name, description and external of a linked box. In the editor `GatherDialog.vue` (on the Overview, beside Import) lists the workspaces (`useWorkspaces`), `readLandscapes` reads each one's log through the API (`GET /workspaces/:id/log`, which the server and `browserServer.ts` answer already: nothing new on either, nor on the Worker) and replays it in `workers/landscape.worker.ts`; a workspace that cannot be read is said on a card. The card says "from …" (`linkedFrom`), the key "From another workspace". |
| `packages/model/src/diagram/compose.ts` | | Docker Compose (J100): `readCompose` (YAML through the `yaml` package, ISC; errors with their line), `composeDiagram` (a container per service in a software system named after the project, as `importDiagram` takes a boundary: the open software system itself, or a new one), `imageTechnology`, and `composeDrift`, what differs between a file and a box's containers. The import menu has it beside Mermaid and D2 (`parseDiagramText('compose', …)`); `ComposeDriftPanel.vue` is the comparison, opened by "Compare with Docker Compose" on a software system's card, in the corner of "Where used"; its lists are worked out again from the model at each change. |
| `packages/model/src/diagram/decisions.ts`, `apps/web/src/components/decisions/` | | Architecture decisions (J101): ADRs in Nygard's format beside the boxes (`Workspace.decisions`: number, title, status with `supersededBy`, a day, the Markdown sections Context, Decision, Consequences, and the ids of the boxes and connections each is about). Changed by the events `decisionAdded`, `decisionEdited`, `decisionStatusSet`, `decisionLinked`, `decisionUnlinked`, `decisionRemoved`, applied before the model's own like the hints' events; `applyEvent` carries them over every other change (`keptDecisions`, which lets go of a box or connection that is gone). `validateDecisions` is part of `validateWorkspace`. `decisionsMarkdown` writes them as one Markdown document. In the editor `DecisionsPanel.vue` (opened by "Decisions" in the `CanvasControls` slot, or by the badge a card draws from `CANVAS_DECISIONS`), one entry in the key; the agent's `*_decision(s)` tools answer the same. |
| `packages/layout` | `tidy-layout` | A git submodule, the engine's own public repository (`github.com/mafigit/tidy-layout`). The layout engine: Rust (`src/`), compiled to WebAssembly (`pkg/`, built by `bin/engine`), with a small JavaScript wrapper (`js/index.ts`). A port of parts of TALA (D2), MPL-2.0, checked against answers recorded from TALA's own code. |
| `packages/model/src/issues` | | Provider-neutral issue model, read-only `IssueProvider` interface, adapters `gitea.ts`, `github.ts`, `gitlab.ts`, `contract.ts` (shared contract test), recorded fixtures. |
| `apps/server` | Go module | The server: users, sign-in, workspaces and the change log of each, in PostgreSQL, under `/api`. Can also give out the built web app. See "Server" below. |
| `deploy/licences` | `@drillgram/licences` | The licence gate (`pnpm licences`: npm packages and crates against an allow-list) and the REUSE check of every file (`reuse`). See `docs/agents/licences.md`. |
| `bin/` | | `ci-check` (full check), `with-postgres` (a PostgreSQL for the server's tests), `publish`, `public-check`, `engine`, `docker-build`. |
| `apps/web/worker` | Cloudflare Workers | MCP relay and meeting point of shared sessions for the browser-only app; the server has its own of both (`apps/server/internal/agent`, `internal/rooms`). |

## Server

Go with Fiber 3, PostgreSQL through `pgx` (`apps/server`; rules in `docs/agents/server.md`).
The web app needs it: see "The web app and the server" below.

- **Tables** (`internal/store/migrations`): `users` (role `admin` or `user`, a password hash or
  none), `identities` (who a user is at an identity provider), `sessions` (the SHA-256 of the
  cookie's token), `workspaces` (with `head`, the number of the newest log entry),
  `workspace_members` (role `owner`, `editor` or `viewer`), `workspace_log`.
- **Who a request is from** (`identify`): a signed token in a header, else the header of the
  proxy in front when the request comes from the proxy's address, else the session cookie
  (`drillgram_session`, HTTP-only, `SameSite=Lax`, for HTTPS only when `DRILLGRAM_PUBLIC_URL` is
  https). A request that changes something and comes from another site is refused (`sameSite`):
  the browser's own word counts (`Sec-Fetch-Site`), else the page's origin must be an address
  of the server (`PUBLIC_URL`, the request's host, or the host the proxy passes on).
- **Workspaces:** a user has many and starts with one. A workspace has members; for anybody else
  it is not there. A viewer reads, an editor appends to the log, an owner renames, deletes,
  shares and clears. A workspace keeps an owner, the server an admin.
- **The change log is the truth about a workspace.** `GET /api/workspaces/:id/log?after=n`
  gives the entries after number n and the head; `POST` appends after the entry the sender has
  seen last (`after`) and is refused with 409 and the head when the log has moved on; `DELETE`
  removes every entry and leaves one that says so, the numbers going on. The server keeps an
  entry as it came (`jsonb`) and does not read it.
- **API:** `/api/health`, `/api/session` (who is signed in, or nobody: never a refusal),
  `/api/auth/config|login|logout`, `/api/auth/oidc/start|callback`,
  `/api/me` (and `/password`), `/api/users` (admins), `/api/workspaces` with `/:id`,
  `/:id/members` and `/:id/log`. Errors are `{"error": "…"}` with the status.
- **Beside the API, as the Worker of the app without a server has them**, so that the same web
  app works with both: the agent's relay (J7: the tab's WebSocket `/api/agent/socket`, the MCP
  endpoint `/mcp`; `internal/agent`, `api/agent.go`) and the meeting point of shared sessions
  (J19: `/signal/<room>`; `internal/rooms`, `api/signal.go`). What they answer is the Worker's,
  word for word: the cases in `internal/api/testdata/mcp.json` and the scenarios in
  `rooms.json` are played by the server's tests through HTTP and WebSockets and by the web
  app's on the Worker's code (`src/lib/__tests__/agentRelay.spec.ts`,
  `src/collab/__tests__/roomScenarios.spec.ts`). The tools an agent is offered are
  `internal/agent/tools.json`, written from `agentTools.ts` by that spec. The Worker's MCP SDK
  checks a call's arguments before the tab is asked; the server passes them on as they came,
  and the tab checks them with the same schemas and says what is wrong in the SDK's words
  (`parseAgentTool`).
- **Who may use them** (2026-12-01): the tab's socket and a room take a signed-in user of the
  server, from one of its own pages (`Origin`), as any request of the app; `/mcp` knows only
  the bearer token, the hash of the tab's secret, as on the Worker. So a guest of a shared
  session signs in to the server first, as anybody who uses that app; whoever has an agent's
  token reaches that tab and nothing else, for an hour at most.
- **In memory**: the sessions of tabs and the rooms live in the one server and end with it
  (a restart, a new release). One replica therefore (the chart's). A session ends after an
  hour, when its tab goes, or when the server goes; a call waits 30 s for the tab, 16 at a
  time. The server pings every socket every 25 s (a proxy in front sees traffic, a dead
  connection is found), which the Worker leaves to Cloudflare. STUN: `DRILLGRAM_STUN_URL`,
  none by default (nothing goes outside the deployment), handed to who takes a seat in a room as the Worker hands it; no
  TURN (the Worker's needs a key of Cloudflare's): browsers without a direct way talk through
  the room, encrypted.
- **The web app from the same server:** with `DRILLGRAM_WEB_DIR` it gives out the built app;
  an address that is no file (a diagram, `/login`) gets the app's page.

## The web app and the server

- **`src/lib/api.ts`**: every request to `/api`, `ApiError` with the status and the server's
  words. What is sent may outlive the page (`keepalive`), so a change is not cut off by a reload.
- **Without a server** (`build:browser` sets `VITE_BROWSER_ONLY=1`; `browserOnly` in `api.ts`):
  a request does not leave the browser. `src/lib/browserServer.ts` answers it in the server's
  place, with the server's statuses and words, from IndexedDB (database `drillgram`: the store
  `workspaces`, and `log` with every entry under `[workspace, seq]`). One transaction is one
  piece of work for all tabs, as the row lock of a workspace is on the server, so an append
  after an entry that is not the newest gets its 409 there too. It keeps what the server keeps
  and nothing else: no users, no members. `/api/session` always names one user, who is no
  admin, so the router lets everybody in and nobody to `/users`; `AppHeader.vue` shows
  `AboutSite.vue` where the account menu is: where the diagrams are, and links to the imprint
  and the privacy policy. Those are `imprint.html` and `privacy.html` beside `index.html`,
  pages of their own (no Vue; `src/legal.ts` gives them the app's stylesheet and theme) and
  inputs of this build alone (`vite.config.ts`): the build with a server has neither. The
  service worker keeps them like every other file, so they are not answered with the app. Everything above `api.ts` is the same code.
  A change to what the app asks of the server needs its answer in `browserServer.ts` too
  (its tests say of it what `workspaces_test.go` says of the server), and in `folderServer.ts`.
- **In a folder** (J71, Chromium only): `src/lib/folder.ts` decides where `api.ts` asks, the
  browser's database or `src/lib/folderServer.ts`, which answers from a folder the user chose
  (`showDirectoryPicker`; the handle is kept in the IndexedDB database `drillgram-folder`,
  store `place`). A workspace is a file `<id>.drillgram.json` of J64's format; the files are the
  truth. `navigator.locks` is the row lock. The app counts entries by number and only forward:
  the store `logs` remembers how far each file was counted, a file that grew goes on, a file
  written anew from outside is a "cleared" and its entries after it. `WorkspacePage.vue` pulls
  every 2 s while the tab is shown, the workspace menu lists the folder again when it opens.
  Where the browser wants its user's word again, `FolderGate.vue` asks before anything is read.
  "Keep in a folder" (`AboutSite.vue`) copies the browser's workspaces with changes in; "Keep in
  this browser instead" forgets the folder, and the browser's workspaces are as they were.
- **Agent sharing** (J7; with a server, and without one in `build:cloudflare`, `agentRelay` in
  `api.ts`): the tab opens a same-origin WebSocket to the relay when the user starts sharing:
  the server (see "Server" above), or on Cloudflare a Durable Object. The MCP client sends its bearer token to `/mcp`.
  The token is the hash of the tab credential. The Worker hashes the token to find its session.
  Each session ends after one hour or when the tab disconnects. The Worker routes MCP requests
  to the session's Durable Object, which handles Streamable HTTP and validates the input with
  the schemas in `apps/web/src/lib/agentTools.ts`. The tab runs calls in order against the
  shared editor. Edits and history moves use the editor's change log and confirm success after
  IndexedDB saves them. Import, layout and export use the same code as the editor. The relay
  does not persist diagram content. Plain static hosts still use `build:browser`.
- **Who is signed in:** `useSession` (one answer for the app, from `/api/session`). The router
  (`src/router/index.ts`) lets nobody past `/login` who is not, and brings them to where they
  wanted to go afterwards (`next`). Pages are in `src/pages/`: `SignIn`, `StartPage` (on to the
  workspace that was open last, or the form for a first one), `WorkspacePage`, `UsersPage`.
- **A workspace opens** in `WorkspacePage.vue`: `openWorkspaceStore` reads its log and gives the
  store to the editor (`OpenWorkspace.vue` provides it; `useWorkspaceStore()` in the editor is
  as before). Another workspace is another page: `App.vue` keys the page by the workspace.
- **The log** (`src/lib/workspaceLog.ts`, no Vue, no fetch: both are given to it): the history
  the editor works on is `replay` of the server's entries (`@drillgram/model`, `log.ts`). A
  change is applied at once and its entry (`change`, `comment` for a comment, or `wentTo` for
  undo, redo and the timeline) joins those that wait; they go to the server in order, one request at a time, up to
  500 in one. What waits is also in the browser's storage (`drillgram.outbox.<workspace>`), so a
  reload loses nothing. Every entry has an id of the browser's making: by it the browser knows
  its own entries again when a request's answer got lost, or a reload cut it off. When the
  server refuses an append because the log moved on and the new entries are somebody else's,
  theirs win: the history is made again from the server's log, what waited is dropped, and a
  card says so.
- **What the log cannot say** is said on a card (`WorkspacePage.vue`, `said`): the server does
  not answer (it is tried again), the workspace was changed elsewhere, the user may only look,
  the workspace is gone; a session that ended leads to the sign-in page.
- **Before the server** the app kept one workspace in the browser (`drillgram.workspace.v1`,
  `drillgram.history.v1`). `src/lib/localWorkspace.ts` reads it; the editor offers to bring it
  into an empty workspace (`WorkspaceLog.bring`: the event `workspaceBrought` for where its log
  began, then its changes with their times). The app writes nothing there any more.

## Working together

With a server and without one (J19). The workspace stays where it is: in the browser of who
shares it, or on the server that browser writes to, as a change log that is the one truth. A
shared session makes that browser the server of this one log for the others: with a server,
guests read and write it through the host's browser, which writes as the host (so a host who
may only look shares a workspace nobody changes).

- **The host is the server.** A guest's editor is the same editor on a `WorkspaceLog` whose
  `LogServer` is not `lib/api.ts` but the connection to the host (`GuestSession.server`): read
  and append go to the host's browser, which answers from its own log (`HostSession`) with the
  rules it has anyway (an append after an entry that is not the newest is refused). A guest
  keeps nothing: no outbox, no database. Only the host can clear.
- **Live.** After every append the host tells the others that the log moved (`moved`), and
  each takes what is new (`WorkspaceLog.pull`): the host's own editor too when a guest wrote.
  A change that is on its way when somebody else's lands is refused as between two browsers of
  a server: its maker sees the workspace as it is and is told. Undo, redo and the place on the
  timeline are entries of the log, so they are shared: one history for everybody.
- **Direct.** Host and guest talk over a WebRTC data channel, one per guest (a star: guests
  never connect to each other, the host passes on what all must know). The browsers encrypt it;
  no server of ours sees it. They find each other through a room on the signalling server,
  named by the link: the guest offers, the host answers, both send the addresses they can be
  reached at. The guest leaves the room once connected; the host stays for the next guest and
  takes its seat again when the server lets go of it.
- **Through the server, when there is no direct way.** A guest whose connection does not open
  in 8 seconds (3 when the room names no STUN server: then only browsers of one network
  connect directly, and at once; or whose browser, or the host's, has no WebRTC: then at once) sends what it
  has to say through the room instead (`relay` in `rooms.ts`), and stays in the room for it.
  Both sides seal every piece with AES-GCM under a key that the host made and put into the
  link after its "#": a browser sends that part to no server, so the room passes on what it
  cannot read, and who has only the room's name cannot talk to the host this way. To the
  session it is a connection like the other. Pointers go through at most 5 times a second
  there: every message counts against the free plan's day. Such a guest's session ends when
  the host's connection to the room does; a direct one does not.
- **The link** is `/s/<room>#<key>`. The room's name is a hash of a secret only the host has,
  and the server seats as host only who shows the secret: nobody else can sit down as the
  host of a link that is around. Who has the link can join and change the workspace: it is
  the key. Addresses inside a session keep the "#" part (`viewPath`), so a reload joins again.
- **People and pointers** are not in the log. The host gives everybody an id and a colour and
  says who is there; a pointer is a place in a diagram's own measures on one view, sent at
  most 20 times a second (`canvas/pointerReporter.ts`: a move still held when the pointer
  leaves the canvas is dropped) and drawn by `canvas/CanvasPointers.vue` over the cards.
- **What ends a session:** the host stops sharing or leaves the workspace (reload, another
  workspace, the tab closed). Guests are told at once where the browser has the time to say
  so, else when the connection is found dead.

## Issue providers

`IssueProvider` has `getIssue` and `listIssues`; pull and merge requests are never returned. Adapters
get `baseUrl`, `getToken` and `fetch` through `ProviderConfig` and never read globals. Every adapter
runs `runIssueProviderContract` against recorded JSON fixtures; an unrecorded request throws.

## Stack

Vue 3, Vite, TypeScript, Tailwind CSS 4 with shadcn-vue on Reka UI, Vue Flow, Vitest (with `@vue/test-utils` and jsdom), Playwright (projects `chromium`,
`webkit`, `tablet`), pnpm workspace, vite-plugin-pwa with Workbox. Node and pnpm pinned in `mise.toml`.
The app keeps the Tailwind rules its shadcn-vue components use in `apps/web/src/assets/shadcn-vue.css`.
Capacitor is planned for later mobile apps. Rules: [stack](../docs/agents/stack.md).

## Where it runs

- The repository is <https://github.com/mafigit/drillgram>: the work happens there, and every
  push is public (`docs/agents/publishing.md`).
- The app without a server is files (`apps/web/dist-browser`) for any static host;
  `apps/web/wrangler.jsonc` puts them on Cloudflare as the static assets of a Worker without
  code (`operations.md`, "Without a server").
- The server is deployed nowhere: it and the app are built and run locally
  (`context/operations.md`). CI is `bin/ci-check`, called by `.github/workflows/ci.yml`, which then
  deploys the app without a server from `main`.
- **As one image** (`Dockerfile`): stages build the layout engine (Rust to WebAssembly), the
  web app (Node) and the server (Go, no C); what runs is the program and the built app in a
  distroless image, as a user who owns nothing. `compose.yaml` runs it with a PostgreSQL. No
  image is published yet.
