# Drillgram

A design tool for product engineers: draw and maintain software architecture as diagrams of
boxes that open into deeper diagrams (C4's elements are one library of shapes), let AI agents change them over MCP,
and export them to many formats. A web app (installable PWA) with a server of its own, which
keeps the users and their workspaces, or built to run in the browser alone; iOS and Android
may follow.

## How it is built

The product is designed in issues, and each issue is built in a pull request of its own.
Development is
test-driven first, outside-in from end-to-end browser tests of user journeys.
Project started 2026-11-03.

## Status (2026-11-26)

- Done: pnpm workspace with the Vue 3 app shell (installable PWA, offline app shell, update prompt),
  Playwright e2e harness with the journey catalogue, `bin/ci-check` as the one check that CI calls, and
  a provider-neutral issue model with Gitea, GitHub and GitLab adapters (`packages/model`).
- Editor (J2): add a person or software system, connect two elements by dragging the handle and
  label the relationship; kept on the server, survives a reload. The editor holds a workspace:
  one model (objects, connections) and views that place parts of it.
- Around the frame (J42): on a Container or Component diagram the frame is a card of its own
  for the layout engine. Its connectors (the object's own connections) are routed by the engine
  between the frame, as one card, and the cards outside; Arrange lays out the cards inside, then
  the frame with them among its neighbours (connections of a card inside to a card outside count
  for the frame there); a card outside is dropped among the others and the frame. Without the
  engine the old lines with one bend are drawn.
- Boxes, not C4 levels (owner's call, 2026-11-25): everything is a box. A box has a kind (a
  plain Box, or one of C4's shapes: Person, Software System, Container, Component,
  Infrastructure Node), may stand
  inside any other box, and any box can be opened to look inside. No kind says what lives in
  what; there are no diagram types and no System Context diagram. C4 is a shape library.
- Shapes (J41): "Add shape" in the toolbar opens the shape libraries, one tab each: "Basic" (a
  plain Box), "Flowchart", "C4", "Code", "Network" (J75) and one per cloud (J76). Every shape goes on every diagram; a shape added inside a box is a part
  of that box and stands in its frame. The tab last used is kept in the browser. The quick menu
  offers the last six shapes picked there or in "Add shape" (kept in the browser), the plain
  Box before any. Dragged onto the canvas, "Add shape" and "Sticky note" put a plain Box or a
  note where they are let go, the form floating there (`useToolDrag`, `CanvasToolDrop`); a note
  let go on a card sticks on it. Added from "Add shape" (or by an agent without a place), a card
  lands in sight and under no panel (J124, `newCardPlace` in `canvas/cardPlace.ts`):
  the first in the middle of the canvas, the next 100 px right of the selected or last added
  card, a row kept even past the canvas's edge (the view goes there); a box's first part where its
  empty frame stands. A right-click on a card opens the quick menu's ring with Open, Edit, Icons,
  Connect to… and Delete (J34; what it offers is `session/quickMenu.ts`, which the core answers alike for
  the iPad and iPhone app). Mermaid has no plain box: its export writes one as a software system;
  D2 writes it as is.
- Several views of one box (J51): a box, and the Overview, has a first view ("Structure") and
  any number of added ones with a name ("Deployment", a flow), on tabs beside the diagram's
  title, on its row. More tabs than that room (a tablet beside a lesson) scroll sideways: a swipe,
  or "Earlier views" and "More views" at the strip's ends, which show only then, move it a strip's
  width and bring the tab cut there whole; the side with more fades out, and the open tab is
  always all in sight (`ViewTabs.vue`, #59). Each view has its own cards, places and sizes; an added view starts with the cards of
  the view it is made from or empty, gets nothing by itself afterwards, and is renamed and
  deleted in its tab (at once, no question: the change chip says so, with its Undo, J151; on a
  touch screen the bin is in the tab's menu, "Actions of the view …"). The
  breadcrumb's last level stays in ink whichever of its views is open (J51). Opening a box from an added view opens the box's view of the same name
  when it has one (J74), so a layer is followed down; else, and from a first view, its first view.
  Delete takes a card off an added view only (`removeCards`, the event
  `cardsRemoved`): the object is deleted on the first view of its box, or with its last card on
  the views of its box. Inside a box, a card from outside its frame is neither deleted nor
  taken off; Delete there offers to leave it off that view instead (J94).
- Left off this view (J94, 2026-12-01, C4 book ch. 12): a card the diagram brings by itself (a
  neighbour around the frame of a box, on any of its views; a box of the Overview's first view),
  and since 2026-12-05 a part of the opened box on an added view of it (#51; the first view keeps
  every part and its Delete), can be left off a view: "Leave off this view" in the card's "More actions", or Delete on a card outside the
  frame, which asks first. The view keeps the list (`View.leftOff`, events `cardsLeftOff` and
  `cardShownAgain`), `syncView` never brings it back, none of its connections is drawn there,
  and no hint is given about it. A note beside the key ("Left off this view: Logging"; renamed from
  the book's phrase on 2026-12-05) names them; a name pressed there shows it again. The SVG and
  PNG carry the note. Gaps: [C4](../docs/agents/c4.md#open-gaps). On one card of several selected,
  "Leave off this view" leaves all of the selection that can be off as one change and names how
  many (2026-12-05, #57; `leavingWith` in `canvas/selectionFocus.ts`, `leaveCount` of the canvas actions).
- Moving a box (J121, 2026-12-05, #51): "Move into…" in a card's "More actions" (`MoveIntoDialog.vue`)
  moves a box into another box of the model or out to the top, keeping its id, parts and
  connections (`moveInto`, `canMoveInto`, `moveTargets` in `workspace.ts`; the event
  `objectMovedInto`). The first view of the box it leaves drops its card, the first view of the
  box it goes into places it among the parts, cards a view may no longer show go. Only a box into
  itself or into a box inside it is refused. An agent: `move_box_into`. Not built: dropping a
  card onto a box to move it there.
- Changing a box's kind (J122, 2026-12-05, #58): "Change kind…" in a card's "More actions"
  (`ChangeKindDialog.vue`; the libraries offered by `kindLibraries`, what a box is now by
  `isKindOf` in `canvas/kinds.ts`, its words by `session/shapeMenus.ts`) makes a box another kind as one change, keeping its id, name,
  description, tags, decisions, parts and connections (`changeKind`, `kindChangeProblem`,
  `droppedByKindChange` in `workspace.ts`; the event `objectKindChanged`, which carries a
  `BoxKind`: kind, outline, UML metaclass and pseudostate, a code shape's technology, a cloud's
  icon). What the new kind cannot carry goes and the history names it. A course's solution uses
  `ensureKind` (`tutorial/solve.ts`) or `kindChangedEvent`. An agent: `change_box_kind` (its `icon` a cloud's).
- A device shape (2026-12-05, #51): hardware with software of its own (a smart lock), drawn by us
  (`shapes.ts`: a casing with a chip on its top band), in the Basic library as a box and in C4 as
  a container; the key lists it as any shape ("Container, Device shape").
- Colour vision (J54, 2026-12-05, #51): "Display" in the menu "More" (J178) previews the canvas in greyscale or as a
  reader with protanopia, deuteranopia or tritanopia sees it (`useColourPreview.ts`,
  `data-colour-preview` on `<html>`, a CSS filter of `.display-canvas`, the SVG colour matrices of
  `ColourVisionFilters.vue`). A setting of this browser (`drillgram.colourPreview`), never a change
  of the workspace nor of the export.
- Tags and perspectives (J12, 2026-12-01): boxes carry tags in groups (`Workspace.tags`,
  `ModelObject.tags`, `packages/model/src/diagram/tags.ts`), at most one tag of a group per box
  (a perspective shows one value of its group). "Tags" on a card opens `TagForm.vue`; the
  panel "Tags and perspectives" (`TagsPanel.vue`, an entry of "Model views" with the controls of the view)
  renames and deletes tags and groups, all events (`objectTagged`, `objectUntagged`,
  `tagRenamed`, `tagRemoved`, `tagGroupRenamed`, `tagGroupRemoved`). Focus on a tag, hide a
  tag and the perspective (a badge with the box's tag of the group on every card, the rest
  faded, explained in the key and drawn in the export) are the reader's settings
  (`useTagLens.ts`, in this browser per workspace, on every view), no change of the workspace.
- System Context views (J95, 2026-12-01): "Open System Context view" in "More actions" (J177) on the card of a box that stands on
  the Overview makes C4's System Context diagram of it the first time and opens it after: an
  added view of the Overview focused on that box (`View.context`, the event `contextViewAdded`),
  one per box, with a sign on its tab, which says "<box>: System Context" and is not renamed;
  it starts in the notation C4, so its title is "System Context View: <box>" (J93). It fills
  itself and stays in sync (`syncView`): the box, and the box on the Overview for every other end
  of a connection of it or its parts; a card it brought goes when nothing brings it any more.
  A neighbour can be left off it (J94): Delete offers it, `withContext`
  skips what `View.leftOff` lists. Exported as a context diagram. An agent: `create_view` with `context_of`.
- The box around (J96, 2026-12-01): on the view inside a box that stands in another (a
  container in a software system), that box is a dashed boundary around the frame and the cards
  of its other parts (`enclosingOf`), by default for C4's shapes, switched per view under
  "Notation" ("Draw Ride Platform around it", `View.enclosing`, the event `viewEnclosingSet`;
  an agent: `set_enclosing_boundary`). Drag, resize, new cards, "Add existing object" and
  "Arrange" keep it whole and other cards out (`enclosingStaysClear`, `clearOfEnclosing`,
  `arrangeAroundEnclosure`); the key, the SVG, Mermaid and D2 (nested boundaries, read back too)
  have it. A change that makes it or the frame of the opened box larger (a part added, placed or
  moved in) moves each card it came over out, to the row above or under it, into no other frame
  (`keptClearOfFrames`, run by `applyEvent` after every change but those that load saved views,
  2026-12-05, #57); so does a frame of a group that is made, joined or left (J52, J79). A card
  that stood in a frame before the change stays, and so does one the change moved itself. A card
  of another frame is not moved, as it would take its frame along: a card of the new frame that
  stands apart from the others goes beside them first (`gathered`).
- Flows (J13, 2026-11-30): C4's dynamic diagram as a view of its own (`View.flow`), added with
  "New flow" beside the tabs of the Overview or of any box; its tab has a sign of its own. Each
  step goes along a connection of the model (`FlowStep`: connection, text, technology, reverse
  for a reply), so the model stays one and the connection keeps its label; the step's ends come
  onto the flow as cards. Only the steps are drawn, numbered, one line per pair of cards and way
  round (`flowLines`); the key says "Step, numbered in order". The list in the top right corner
  (`FlowSteps.vue`) adds a step along a connection picked from a list or drawn from card to card
  on the canvas; the list (`flowAtHand`) holds only the connections drawn on the diagrams of the
  flow's box and those between its cards, and is searched by a word, which also finds the rest
  of the model under "Elsewhere in the model"; changes its text, technology and way round, moves and deletes it; "Play flow"
  goes through the steps (a status "Flow step", the arrow keys, Escape), the step's line and its
  two cards in focus. Every change is an event (`flowAdded`, `flowStepAdded`, `flowStepEdited`,
  `flowStepMoved`, `flowStepRemoved`), so undo, the history and sharing know it. A deleted
  step takes off the cards it alone brought: its ends no other step goes through
  (`stepOnlyEnds`, 2026-12-05, #57: a flow shows only what takes part); the history names them. A deleted
  connection or object, or a card taken off the flow, takes its steps along, and the history
  says so. The SVG and PNG are the flow as drawn; Mermaid and D2 write a sequence diagram
  (`sequence.ts`). A saved step along a connection that is not there is left out on load. An
  agent creates flows and their steps (J7). Gaps: [C4](../docs/agents/c4.md#open-gaps).
- A flow as a sequence diagram (J97, 2026-12-01; the book, ch. 7: two styles, the same
  information): "Flow style" beside a flow's tabs switches between "Collaboration" (J13) and
  "Sequence". The style is the flow's (`Flow.style`, absent for collaboration; the event
  `flowStyleSet`), so it is kept, undone, shared, exported and seen by the viewer and agents,
  not a setting of one reader: a flow is drawn the way its author tells it. As a sequence the
  canvas puts the flow's cards (as they look) side by side at the top, in the order they first
  take part, those inside the flow's box next to each other, a dashed lifeline down from each, and
  each step a horizontal arrow from lifeline to lifeline with its numbered label over it, a reply
  dashed (`scene/sequenceLayout.ts`, pure; the columns widen for the longest label between
  them). The flow's box is a boundary around the participants inside it, lifelines included;
  none on a flow of the Overview. The cards cannot be dragged and Arrange is off: the sequence
  lays itself out; the places of the collaboration style are kept. Playing marks the step's
  arrow and fades the others; the key adds "Reply" and "Lifeline". SVG and PNG draw it from the
  same layout (`Scene.lifelines`); Mermaid and D2 write the sequence diagram as before. Agents:
  `set_flow_style`, and `read_diagram` says `style`.
- Shapes (J53): a box can have one of 77 outlines instead of the rectangle (or be a table, J56) (`BOX_SHAPES`):
  `shape` on an object of the model, for every kind but person and code. The list covers what a
  Mermaid flowchart and D2 can draw, as far as a name fits inside, and every shape of Miro's
  Basic, Flowchart and Callouts libraries (J67; a junction is `look: 'solid'`, filled). The geometry is our own
  (`canvas/shapes.ts`: paths for a box of any size, used by the canvas and the SVG export);
  nothing is taken from a shape library. Chosen in the
  Basic, Flowchart or Network library of "Add shape" or in a box's form.
- Network shapes (J75): routers, switches, firewalls, servers, load balancers, storage, access
  points, antennas and the devices people use (`NETWORK_SHAPES`), drawn by us like the others,
  so they are Apache-2.0 and need no licence of anybody's. A device with a sign (arrows, bricks,
  waves) has it in a band on its top, `signBand`, and the name below it. The library's
  "Internet" is the Basic cloud. D2 and Mermaid have no such shapes: they write a plain box.
- Clouds' icons (J76): after Network, "Add shape" has a library per cloud the icon library has
  (AWS, Azure, Google Cloud, Kubernetes, Cloudflare; `iconLibraries` in `canvas/kinds.ts`),
  made from the icon library once it has loaded, never kept twice. A shape from them is a box
  with the shape `icon` that starts with that icon (`ObjectDetails.icons`, only when added): the
  card shows its first icon large over its name (`iconNodeSize`), unchanged, and no outline
  until selected; the export draws it the same. AWS's group icons are left out of the library:
  they are for frames. Any box can take the shape Icon; until it has an icon a dashed square
  stands where it goes. The licences are those of the icon library (`docs/icon-licences.md`). D2 writes and reads the ones D2
  has (a folder is its `package`); the flowchart import keeps a node's shape, written with
  brackets or by name (`a@{ shape: cyl }`, every name and alias of Mermaid 12.3); the Mermaid C4
  export does not write them yet. A connector's route ends at the card's rectangle; its end
  pieces then run on, the way they came, to the outline itself (`toOutlines` in
  `canvas/outlineEnds.ts`, on the canvas and in the image export), so the arrow sits on a
  diamond's side or a bubble's round edge. A way on that misses the outline keeps the end.
- Resize a card (J68): a selected card has a handle on each corner and can be pulled at each
  side (`canvas/sizeInHand.ts`). The sides that moved land on the
  grid; one change, `cardResized`, kept per view in `View.sizes`. A size that reaches into
  another card, or takes the frame over one outside, is refused and said on a card. A card is
  never made smaller than its text (`cardFits` in `canvas/cardRoom.ts`, the same probe the
  height is measured with): a step that would cut text off is not taken; nor smaller than 100 by 60, or than it is where it
  is smaller already, as a sign is (`canvas/cardResize.ts`). A width or height
  being changed that equals a card's nearby is marked green (`sizesFor` in `canvas/alignment.ts`).
  Editing the text still sets the size the text needs.
- Sticky notes (J69): a box with the shape `stickyNote` ("Sticky note", a toolbar button of its
  own beside "Add shape", in no shape library; 160 px square, `STICKY_NOTE`) is yellow paper
  with its Markdown alone, no title, no "Open" and no icons; its name is its first line (`noteTitle`),
  set from the text when it is added or changed. Let go over another card (not a note), it is
  stuck on it, right there, over the card: `View.attached` (note id to card id, per view),
  events `noteAttached` and `noteDetached`. A stuck note lies over the cards, has a red pin that takes it off when pressed, a dashed line to its card where it
  lies off it, and goes along when the card moves (`moveObject`, the same way). It may lie over
  anything and is in nobody's way: the model's checks of gaps (`isFree`, `arrangeView`, frames
  of groups), the snapping and the connectors' routes leave it out. Moved by itself it stays
  stuck; taken off (pin, its card deleted, no longer a note) it goes to the free place nearest.
  "Hide sticky notes" in the toolbar hides notes and lines, kept in the browser
  (`drillgram.notesHidden`, `useNotesHidden`); a hidden loose note still takes its place.
  Arrange and import lay the cards out without the notes; a stuck note then goes along with its
  card, a loose one is made clear of the cards and loose notes (`clearOfCards` in
  `canvas/notes.ts`). The SVG and PNG export draw paper, pin and line. From Miro's API
  (`readMiroBoard`) and from a copy (`_position.offsetPx` and `size`) a sticky note lying on an
  item is stuck on the one it covers most (`DiagramElement.attachedTo`), over its top right
  corner; the PDF brings notes loose. A shape that wholly covers other items holds them like a
  frame (`holdShapes` in `miro.ts`); one covering only notes is no holder. All of a Miro note's text is its Markdown.
- Colours of cards (J70): "Colour" on a card's corner fills it with one of nine light colours
  (`FILL_COLOURS`, `fill` on an object of the model, event `objectFilled`; `FILL_COLOUR_HEX`
  for the canvas and the export) or none; the ink of a filled card is dark in every theme. A
  sticky note is yellow paper without one and takes no icons. From Miro's API a sticky note's
  `fillColor` comes as its colour (`NOTE_COLOURS` in `miro.ts`); shapes' colours do not yet.
- Tables (J56): a box with the shape `table` has `columns` (name, type, key: primary, foreign,
  unique), in their order. The card is a card of its own make (`.object-card.is-table`), not an
  outline: the name over a line, a row per column; `cardRoom` measures it with the same classes.
  The form's column editor is `ColumnsField.vue`; `columnsFromText` (`canvas/columns.ts`) turns
  pasted lines, a CREATE TABLE too, into columns, `columnsPasted` (`session/columnMenu.ts`) puts them among the rows;
  the core answers both for the native apps (`session_editor`). D2 writes `sql_table`. Not yet: connections
  between columns.
- Neighbours of a frame (J42): "Arrange" lays the cards inside out, then the frame as one card
  among its neighbours, then moves each neighbour to the side nearest to the cards it connects
  to (`canvas/besideFrame.ts`), as far off the frame as the longest label of its lines into it
  takes (`offFrame`). An empty frame keeps its place.
- Names of frames (J42, J79): the routing takes the name on every frame as a card without
  connections (`canvas/frameNames.ts`), so lines and labels go around it; the frame itself is
  crossed. A label stands inside or outside a frame, not across its line, unless the frame holds
  both ends of its line (`keepOff` of `routeWithClearLabels`). The canvas, the export and the viewer draw the same routes (`routes` in
  `DiagramEditor.vue`).
- The form of a connection (`canvas/LineForm.vue`) asks for the label and technology first;
  colour, line style, UML kind and constraint wait under "Style" (J2), open while the tab
  remembers it so (`sessionStorage`), when the line has one of them already, or on a view in a UML
  notation, where the kind of relationship comes first (2026-12-05, #57; not remembered).
  It stands beside the line, past its cards, and under none of the panels over the canvas or
  the toolbar (`canvas/formPlace.ts`), and off every card where it can (cards lie over it): else
  on the line's other side, or the nearest free place.
- The form of a card ("Edit", J37) floats by the card's corner in the room between the top of the
  canvas and the toolbar under it (`cardFormRoom` in `canvas/formPlace.ts`; the whole canvas
  where the room above the toolbar is lower than 240 px). A spacer over it gives way first, so
  it comes up as far as it needs to; higher than the room, its fields scroll
  (`AddObjectForm.vue`) under Save and Cancel, which stay in sight (#80: at 1280x650 Save was
  below the screen and the form lay over the toolbar's Delete).
- On a phone (below 640 px) every panel beside the canvas (`side-panel` in `DiagramEditor.vue`:
  the history, the comments, the hints, the tags, where used, the decisions, a flow's steps)
  opens below the view's title row and on paper of its own (`.side-panel` in
  `assets/main.css`, the row's end measured into `--title-below`, one row or two; #81: the
  row printed through the history's 90% and ran into its heading).
- Connection colours (J55): a connection can have one of eight colours (`LINE_COLOURS`,
  `colour` on a connection), set in its form and stored as a name; each theme draws the name in
  its own tone (`--line-<name>` in `assets/main.css`). `LINE_COLOUR_HEX` has the value for files
  (SVG export, D2 `style.stroke`); `nearestLineColour` turns a file's value into a name, which is
  how a flowchart's `linkStyle` strokes come in. Not yet: colours on the derived line one level
  up, dashes, the Mermaid C4 export.
- Shape search (J41): "Add shape" has a search over all its libraries (`searchShapes` in
  `canvas/kinds.ts`); a code shape is found by a construct of its language and starts as that.
- draw.io's shape libraries are not taken in (decision of 2026-11-25): their terms give no clear
  licence to reuse them and forbid use with Atlassian products.
- Frames that hold cards (J52): on any view the selected cards go in a frame with a name and
  what it is ("Group", Ctrl or Cmd with G), as the nodes of a deployment diagram; "Ungroup" is in
  the form of "Group" where a selected card stands in a frame. Kept per view
  (`View.groups`), drawn around the cards where they are. Inside a box only its own cards are
  grouped. "Arrange" lays out the cards of each frame first and then the frames as blocks
  (`arrangeWithGroups`); the engine then pushes them together, so connected frames stand only
  as far apart as their widest label needs (`push_together`, layout-engine.md). No drag or resize takes a frame over a card that is not in it, nor a
  card into a frame it is not in (`groupFramesStayClear` in `@drillgram/model`, used by
  `landingPlace` and `landed` of apps/web's `session/landing.ts` and by `resizedCard`); a card that stood in a frame before may
  stay. The SVG and PNG export draw the frames (`groups` of the `Scene`) and "Group" in the
  key. The Mermaid export of an activity writes them as subgraphs; D2 draws the frames of a view
  in a UML notation as containers and reads them back as frames (#44, 2026-12-04); a C4 view's
  frames are left out of both. A frame's × (it deletes the frame, its cards stay) shows only
  while the frame is pointed at (by its name too, which can stand above it), has the focus, or
  was chosen by its name and its cards stay selected; 24 px of the screen at any zoom, 44 for a
  finger (#90). Its delete answers with the change chip.
- Frames as a cloud draws them (J77): a group can have a style (`ViewGroup.style`, one of
  `GROUP_STYLES` in `@drillgram/model`): AWS's VPC, subnets, region, zone and the like, Google
  Cloud's project, region, zone, VPC network and subnet, Azure's subscription, resource group,
  region, virtual network and subnet, Kubernetes' cluster, namespace and node. How each looks
  (colour, solid or dashed, a tint, the cloud's icon for it) is the app's, in
  `canvas/groupStyles.ts`; the icons are those of the icon library, unchanged. A title left
  empty is the style's name. The key lists each style on the view, and the SVG and PNG export
  draw the frame and its key the same (the icon as a picture in the file). A `groupEdited` event
  without a style (as all before 2026-11-29) keeps the one the frame has.
- Frames inside frames (J79): a group can stand in another group of its view (`ViewGroup.parent`);
  it then may hold no card of its own. Its frame is around its cards and the frames in it
  (`frameBoxes`, used by the canvas, the export and `groupFramesStayClear`), and no card comes
  into a frame it does not stand in at any depth (`cardsWithin`). A new group made of cards that
  are whole frames takes those frames in whole; any other card leaves its frame, as before. A
  frame's name selects every card in it, Shift adds; its form has "Inside" to move it (never into
  itself, `framesWithin`). A frame left with nothing goes, and so may those around it (`pruned`);
  a deleted frame leaves its cards and frames to the one around it. "Arrange" lays out the
  innermost frames first, each a block in the one around it. Agents' group tools do not nest yet.
- A frame's colour and opacity (J86): `ViewGroup.colour` (one of `LINE_COLOURS`, over its style's)
  and `ViewGroup.opacity` (whole number 0 to 100), set in the group's form, carried by
  `cardsGrouped` and `groupEdited` (left out, both stay). A frame's fill is painted
  under the connectors and the cards. A coloured frame without an opacity is filled at 10. Agents
  set both (J7). The key lists each coloured look once ("Group, blue", `frameKey` in
  `DiagramEditor.vue`, `groupColours` in the export's key).
- Hints (J87, 2026-12-01): where a diagram breaks the rules of the notation its shapes come
  from, said and never enforced: no refused edit, no error card. A rule set belongs to a shape
  library (C4 today, `C4_RULES`; UML and OCL later register into the same engine, `hints.ts`),
  checks only its own boxes and the lines between two of them, and is on while the workspace
  uses its shapes, so plain boxes never get a hint. C4's own only where they stand on a view drawn
  in C4 (its notation or one taken on; J128, 2026-12-05). C4's seven rules: a relationship without a
  label; between containers without a technology; a container or component without a
  technology; an element without a description; an infrastructure or deployment node on a view
  that is no deployment view (a first view or a flow; added views and views inside a node are
  deployment views); a container in no software system, a component in no container; a person
  or software system on a Container or Component diagram connected to nothing there. A marker
  on the card or line, a count in the header ("3 hints", "Hints off"; at none its icon alone, named
  "No hints"), the panel
  "Hints" with one line each (a press opens the view and selects the card, or opens the line's
  label), "Ignore here" per element (and view), a switch per rule set. Both are events
  (`hintIgnored`, `hintsSwitched`) kept in `Workspace.hints`: undone, kept, shared; what the panel says and
  changes is `session/hintMenu.ts`, which the core answers alike for the iPad and iPhone app. Worked out in
  a worker a moment after an edit. A new hint waits until its card's or line's form has closed
  and 2 s have passed (`lib/holdHints.ts`, J128); one shown stays. An agent asks `check_diagram`, and has `ignore_hint` and
  `switch_hints` for the panel's two events; each answers with what is left. UML's rules (`UML_RULES`),
  OCL's and SysML's (`SYSML_RULES`, docs/agents/sysml.md) register into the same engine; the hints of each UML diagram are in `docs/agents/uml.md`.
- Error cards (J50): what went wrong (a refused connection, "Arrange" without a layout, an
  export without a file) is a card in the top right corner, which goes by itself after 8 seconds,
  on "Close" or with the next change (`composables/useErrors.ts`, `ErrorCards.vue` in `App.vue`).
  One that says that work is lost, or not saved yet, stays until it is closed or no longer so.
  The import dialog keeps its message at its field.
- No connection outside the frame (J49): inside a box, cards connect inside the frame and across
  it; a drag between two cards that both stand outside it draws nothing and a note says where
  such a line is drawn (`connectable` in `@drillgram/model`), also on a SysML view that shows none
  of its box's parts and so draws no frame.
- Add any existing object (J48): "Add existing object" offers every object of the model that is
  not on the diagram yet, from any depth (a part of a box on the Overview, a part of a part in
  the outer box), under where it is from: "Overview" or "Inside <box> › <box>". Only the box the
  diagram is inside, and what that stands inside, cannot be put on it. Its connections to the
  cards there come with it.
- Copy a shape (J47): "Copy" on a card's corner, or Ctrl or Cmd with D for the selection, makes
  one more object like it beside it ("<name> copy": kind, text, icon, card size; not its parts or
  connections), all copies in one change (`objectsCopied`).
- Code elements (J46): a sixth kind of box, "Code", for C4's code level
  (c4model.com/diagrams/code), in its own shape library with a shape per language (Go, Python,
  Rust, C++, C, Java, Kotlin, TypeScript, JavaScript, C#, Swift, SQL, Other). The form asks what
  the code is, in the words of its language (`canvas/codeLanguages.ts`: Go has structs and no
  classes, Rust has traits); both together are the object's technology ("Go struct"). The card
  is a class box, as on that page: square corners, the technology in guillemets over the name,
  beside the name a round badge with the letter of what it is and the language's icon (by itself
  where one may be passed on: not Rust's, Ruby's, PHP's or Zig's), the name slanted for an
  interface, trait or protocol, and under a line its members: fixed-width, from the left, a
  `---` line between fields and methods. The SVG and PNG export draw the same. D2 keeps it;
  Mermaid writes a component.
- C4 titles only in the notation C4 (J93, 2026-12-03): opening a box is no C4 level. A view in no
  notation is titled with its name ("Smart home"); the notation "C4 diagram" (`c4`, beside the UML
  ones) titles it "Container View: Smart home" and is taken on by the views inside its boxes that
  have none of their own. The export writes the inherited `c4` too, so the view it lands on is
  titled the same. The Bookshop example (and so the tour) is drawn in C4, every edition; the cloud
  examples in none.
- UML class diagram (J89, 2026-12-01; the first of the UML slices, [uml](../docs/agents/uml.md)):
  UML is a typed layer on the boxes, not a model of its own. A box or a connection may carry
  `uml` data (a classifier with its attributes, operations and literals; a relationship with its
  ends), whatever its kind: a C4 container can be a class, a piece of code becomes one in its
  form. `validateWorkspace` checks only the form of the data; UML's rules will be hints. A view
  may have a notation ("UML class diagram", the button beside its tabs): "Add shape" opens on
  the library "UML" (Class, Interface, Enumeration, Data Type), and the Mermaid export writes a
  `classDiagram`, which the import reads back (the view it lands on takes the notation). The
  form has a row per feature as UML writes it (`+place(items: Item [*]): Order`); the card is a
  classifier box with its keywords, its name (slanted when abstract) and a compartment each. A
  form saved with nothing typed changes nothing: what it has no field for (a package's visibility,
  the flows of a SysML connection of three ends) and the box's outline stay until another kind is
  picked. A
  connection's form has "UML relationship" (association, aggregation, composition,
  generalization, realization, dependency) and, for an association, a multiplicity and a role at
  each end (the form's UML fields only where UML is in use, J117, below); the line is drawn with UML's ends (`canvas/umlEnds.ts`), and the key lists them. An
  agent does all of it (`uml` on the box and relationship tools, `set_view_notation`). XMI 2.5.1
  writes any view but a flow as a UML model, C4's kinds as stereotypes (J108, issue #36). Not yet:
  the SVG and PNG draw a classifier as a plain card and the line with no ends; D2 and PlantUML
  write no class diagram; Mermaid has no role names.
- SysML general view (J140, 2026-12-12; SysML 1/10, [sysml](../docs/agents/sysml.md)): SysML v2,
  based on OMG SysML 2.0, is a typed layer of its own beside UML: a box or a connection may carry
  `sysml` data, whatever its kind and its `uml`; `validateWorkspace` checks only its form. The
  notation "SysML general view" (under "SysML…" in the picker, unfolded once the workspace uses
  SysML) opens "Add shape" on the library "SysML": part def, part, port def, port, attribute def,
  item def, item, package. A definition has square corners, a usage rounded ones, each its keyword
  in guillemets («part def»); a usage's title says its type (`engine : Engine`); attributes and
  ports are rows of the form and compartments of the card, as SysML writes a feature. A part is a
  box inside its owner; a port usage inside it is a small square on its border on every view. A
  line's form has "SysML relationship": specialization (a hollow triangle), feature typing (with two
  dots), subsetting, redefinition (with a bar), dependency (dashed, an open arrow) and composite
  membership (a filled diamond at the owner); the key lists them. On a plain C4 view neither UML's
  nor SysML's library is a tab of "Add shape". An agent does all of it (`sysml` on the box and
  relationship tools, `set_view_notation` `sysmlGeneral`). "Change kind…" offers SysML's
  metaclasses, keeping the SysML parts the new one has too (`change_box_kind` `sysml`). The SVG and
  PNG draw what the canvas draws; Mermaid, D2 and PlantUML write a SysML box as a plain box with its
  «keyword» and name, and XMI leaves SysML out (`sysml/plain.ts`); SysML v2's own text is J142's.
- SysML v2 text imported (J141, 2026-12-12; SysML 2/10, [sysml](../docs/agents/sysml.md)): File,
  Import, "SysML v2" reads a `.sysml` file (or pasted text, also into another format's dialog) off
  the main thread and brings it onto the open view as one change, which becomes a SysML general
  view: each package a folder with its members on the view inside it, part, port, attribute and
  item definitions and usages boxes nested in their owners (a port on its owner's border, a simple
  attribute a row of its owner's compartment), specializations, subsettings, redefinitions and
  dependencies between them lines. What the general view does not draw (actions, states, imports,
  comments) is kept as its text on its owner, and the whole text on the workspace, for the export
  (SysML 3/10). The layout annotation places the boxes; the rest of each view is arranged. A file
  that does not read keeps the dialog and its text: the error stands at the field with its line
  and column, the caret on that line, and nothing comes in (J153, `ImportMenu.vue`; a file of over 50,000
  characters is named there without its text, J197). A header's
  name that finds nothing though the file has a box so named draws no line, and the dialog
  "Imported from SysML v2" says so, a line each, unless the name may come from outside the file
  (#119). An agent imports with `import_sysml`.
- A folder of SysML v2 files imported (J150, 2026-12-12, [sysml](../docs/agents/sysml.md)): in the
  same dialog, "Open a folder" (or "Open files", several picked together) lists the folder's
  `.sysml` files, its folders' too, and reads them as one model, so a name of one file is found in
  another; a file that does not read is named in the dialog's error with its own line and column. The
  workspace keeps them as one text with where each file starts; the export writes that text, the
  files one after the other. `import_sysml` takes `files`.
- SysML v2 official examples check (2026-12-12; SysML 10/10, [sysml](../docs/agents/sysml.md)):
  `deploy/sysml-check/check <image>`, outside `bin/ci-check`, reads every file of the SysML v2
  Release 2026-10 with our parser (byte for byte back, imported) and has the pilot implementation of
  that release read our own models, with the layout annotation, and the Release's examples
  rewritten by our text editor. All pass; the layout annotation is accepted as written.
- SysML v2 text exported (J142, 2026-12-12; SysML 3/10, [sysml](../docs/agents/sysml.md)): File,
  Export, "SysML v2" (where the workspace uses SysML) writes the open view's boxes and all that
  stands in them as a `.sysml` file, in a worker: a drawn model fresh and idiomatic, an imported
  text from that text, changed only where the workspace differs from what the text says (a rename
  with every name that points to it, a type, a row, a box added, moved or deleted, a line); an
  unedited import comes back byte for byte. The names of the text follow a box that moved or got
  another short name (the shortest name that finds it, a qualified one qualified, an inherited
  member that hides a name looked for), every step of a chain too (on through the features of the
  step before, else anew at the box), and so do the names of a header written anew. One package
  `DiagramLayouts` at the end keeps where each view draws its boxes, and what the diagram draws
  beyond SysML (C4's kinds and the boundary around the boundary, plain lines, the colour, shape and
  icons of a box, a package without its folder, the colour and line of a line, the ports of the
  compartment "ports", a view's switch "Draw … around it"); the import reads it back. `sysmlFormat` is a `DiagramFormat` of its own; an agent exports with
  `export_diagram` `sysml`.
- SysML requirements (J144, 2026-12-12; SysML 5/10, [sysml](../docs/agents/sysml.md)): requirement
  and constraint definitions and usages are boxes of the library "SysML": a requirement with its id
  before its name (`<R1> massLimit`), its text (doc), subject, attributes and require and assume
  constraints in compartments, nested requirements boxes in boxes; a constraint with its expression.
  Satisfy, verify, derivation and refinement are dashed lines with their keyword («satisfy»); a trace
  is a dependency. The import reads them (a satisfy statement, a verify in a box, the Requirement
  Derivation library's connection, a `#refinement` dependency), the export writes them back, an
  unedited text byte for byte. "Requirements" under Model views (where SysML is in use) is a grid of
  every requirement with what satisfies and verifies it; an agent reads it with `read_requirements`.
  The hint `sysml.requirement-end` says when a satisfy or verify ends at no requirement.
- SysML behaviour (J145, 2026-12-12; SysML 6/10, [sysml](../docs/agents/sysml.md)): action defs,
  actions, performs, sends, accepts, state defs and states are SysML boxes; the start, done, fork,
  join, decide and merge are drawn as UML's signs; an action's parameters are pins on its border, a
  state lists its entry, do and exit. Successions and transitions are lines that say their trigger,
  guard and effect. An action opens onto a "SysML action flow view", a state onto a "SysML state
  transition view", with the libraries "SysML action" and "SysML state". The import reads them as
  boxes and lines instead of kept text, the export writes them back (unedited byte for byte; a new
  transition a statement at the end of its owner). An agent draws them (`sysml` parts on the box and
  relationship tools).
- SysML cases and sequences (J146, 2026-12-12; SysML 7/10, [sysml](../docs/agents/sysml.md)): use
  case, analysis and verification case definitions and usages are boxes of the library "SysML" with
  their subject and objective in compartments; an actor is a stick figure inside its case; an include
  is a dashed line with «include»; a verify from a verification case is its objective's `verify`.
  Occurrence defs and usages are boxes too. "New SysML sequence view…" (notation picker, "SysML…";
  MCP `create_interaction` with `notation: 'sysmlSequence'`) is an interaction drawn as UML's sequence
  diagram, its messages `message start of StartCmd from a to b;` in SysML v2 text, in their order. The
  import reads all of these (messages per owner into sequence views), the export writes them back, an
  unedited text byte for byte. Hints `sysml.include-end` and `sysml.actor-owner`.
- SysML allocations and views (J147, 2026-12-12; SysML 8/10, [sysml](../docs/agents/sysml.md)):
  allocations and allocation defs are dashed lines with «allocate» or «allocation def» between any
  boxes, read and written as SysML v2 text (`allocate a to b;`, nested ones, chains past a box). A
  SysML `view` (or `view def`) is a view of the box that owns it, with the boxes it exposes as its
  cards, its notation by its rendering or standard view def (`View.sysml`); a view inside a view is
  a view of its own. Its filters (in brackets after an `expose`, its own `filter`s, its view def's)
  decide its cards: metadata tests, `istype`/`hastype`, casts and their features, `and`/`or`/`not`,
  comparisons; what the app cannot evaluate keeps its cards with the hint `sysml.filter-undecided`.
  Its filters and viewpoints are edited in its form under "Notation" (or `create_view` with
  `view_id`), worked out in the SysML worker and applied to its cards; it moves to another box
  there too ("A view of"; `inside_box_id`), its text with it. A view added in a SysML notation, or by
  an agent with `create_view` and `sysml`, is written as a `view` with an `expose` per card.
  Unedited, the text comes back byte for byte; a card added is a new `expose`. An allocation's
  type is on its line (`«allocate» torque : LogicalToPhysical`); an allocation def's end with no
  name is written `end : L;`.
- SysML hints (J148, 2026-12-12; SysML 9/10, [sysml](../docs/agents/sysml.md)): the rule set
  "SysML" (`SYSML_RULES`, `sysml/hints.ts`) on the engine of hints, for the boxes with `sysml` data:
  a type that names nothing in the workspace ("not found"; a name of the standard library, known by
  its package names only, a quiet "from the standard library, not checked"), a usage typed by a
  usage or a definition of the wrong kind, a multiplicity that does not parse or makes no sense, a
  redefinition of a feature the owner does not inherit, a cycle of specializations. Shown, never
  refused; `check_diagram` has them. Later slices add theirs (`sysmlEndRule` for a satisfy's or a
  verify's ends; SysML 4/10 the ends of a connection or a flow, `sysml.connection-end`; SysML 3/10
  a connection's chain that no longer leads to a box that moved, `sysml.connection-chain`).
- SysML interconnection view (J143, 2026-12-12; SysML 4/10, [sysml](../docs/agents/sysml.md)): the
  notation "SysML interconnection view" (the views inside its SysML boxes take it on) and, in the
  library "SysML", connection, interface and flow defs. Lines between parts and ports: connection,
  interface («interface»), binding ("="), flow ("of Fuel", an arrow the way it flows), succession
  flow (dashed); a port shows its direction as an arrow in its square. A line's end may name a
  nested feature (`powertrain.engine.inlet`): it runs to the innermost box, the chain kept
  (`sourceChain`, `targetChain`), and the export writes it as it came in (byte for byte unedited),
  a drawn line in its context, the part nearest above both ends. The hint `sysml.connection-end`
  says an end that is no feature of its context, `sysml.flow-item` a flow's item or flow def that
  names nothing or an item that fits no item of its ports. A connection of more than two ends is a small
  diamond, its junction (a `ConnectionUsage` or `InterfaceUsage` box), with a line
  (`EndFeatureMembership`) to each end, its name and multiplicity on it; the flows it carries
  between named ends are drawn on their lines. The flows and messages in a connection's body are the
  line's (`flows`): said on it, a small arrow each the way it runs, edited in its form (a row
  each) and written back only where they changed. Where an interconnection view
  shows a part and a part of it, the owner is a container around it (`sysml/nesting.ts`, run after
  every change); "Arrange" lays its parts out inside it (`lib/arrangeNested.ts`). Code in `sysml/interconnection.ts`,
  `interconnectionHints.ts`, `sysml/text/importInterconnection.ts`, `exportInterconnection.ts`,
  `canvas/sysmlInterconnection.ts`; MCP: `sysml` on the relationship tools takes the chains, the
  type and the item.
- UML state machine diagram (J105, 2026-12-02; UML 4/15, [uml](../docs/agents/uml.md)): the
  notation "UML state machine diagram" opens "Add shape" on the library "UML state": State,
  the pseudostates (Initial, Choice, Fork, Join, Shallow and Deep history, Entry and Exit
  point, Terminate) and Final state. A pseudostate and a final state are their sign alone, on a
  small card (40 by 40, a fork or join bar 120 by 20) with the name read out but not shown; the
  initial one is the filled circle and a choice the diamond of other libraries. A transition is
  a UML relationship with a trigger, a guard and an effect, each a field of the line's form; its
  label is what they say (`trigger [guard] / effect`). A card can be connected with itself (a
  self-transition): drag its handle out of the card and back onto it; the engine loops the line
  out of a free corner. A state opens onto a view drawn as a state machine; its frames are its
  regions (`add_region` for agents). Mermaid writes and reads a `stateDiagram-v2` with the
  states inside their composite states; PlantUML writes the state diagram. Not yet: hints of
  the state machine's rules; Mermaid has no words for regions' names and for the history,
  entry, exit and terminate pseudostates (they come back as states).
- UML activity diagram (J106, 2026-12-02; UML 5/15, issue #30): the notation "UML activity
  diagram" opens "Add shape" on the library "UML activity": actions (rounded cards), call
  behavior actions (UML's rake; each opens, as any box, into an activity diagram of its own),
  object nodes (square) and the control nodes (initial, activity final, flow final, decision,
  merge, fork, join), each its sign alone in a small card. A line's form has "Control flow" and
  "Object flow" (dashed), a guard drawn in brackets where the flow leaves, and "Interrupting"
  (a lightning). Partitions and interruptible regions are frame styles ("Partition",
  "Interruptible region", category UML); "Arrange" lays out each lane on its own and puts the
  lanes side by side. The key lists the nodes and flows. PlantUML writes an activity diagram
  (lanes, `if`, `fork`, `stop`, `end`; what it cannot structure as a comment), Mermaid a
  flowchart. Agents do all of it with the same tools (`uml`, `guard`, `interrupting`,
  `group_boxes` styles). Not yet: pins (a later issue); lanes of equal height; D2 writes the
  nodes as plain boxes.
- UML component and composite structure diagrams (J109, 2026-12-02; UML 8/15, issue #33): the
  notations "UML component diagram" and "UML composite structure diagram" open "Add shape" on the
  library "UML component": a component (a classifier with «component» and UML's icon; a C4
  container can be one too), an interface and a part (`name : Type [multiplicity]`). "Add port"
  in a card's "More actions" adds a port: a box inside that box, a small square stuck on its
  border on the view, which goes along when the box moves and back onto the border when it is
  dragged or the box resized. A box or a port says the interfaces it provides (lollipops) and
  requires (sockets). A line's form has "Connector", "Assembly connector" (a ball and socket on
  the line) and "Delegation connector" (an arrow, «delegate»). A component opens onto its
  composite structure: its parts with their ports, its own ports on the border of the frame
  (2026-12-03, issue #42); the frame's "More actions", top right, adds one more ("Add port",
  2026-12-03, issue #43). A port is on every view its box is on: put on another view, a box
  brings its ports where they are on its border elsewhere; Delete on a port deletes it. The key,
  the SVG and the PNG show all of it. PlantUML writes a component diagram (ports in their boxes,
  lollipops, `-0)-`); XMI writes a connector between ports as a UML connector (a part's port with
  `partWithPort`; between the ports of two boxes in a class of the file's own whose parts the two
  are, and a part of no type typed by a class of its own that owns its ports, #43) and keeps the
  new parts in Drillgram's extension; an XMI
  import puts ports back on their boxes. Agents do all of it (`add_port`, also on the opened box's
  frame, `uml` with `type`, `multiplicity`, `provided`, `required`, a connector's `kind`;
  `read_diagram` lists `on_frame`). Hints (#42) say when a port is on what owns no ports, an
  interface is named by a box that is no interface, a connector joins what is no part or port, an
  assembly joins other interfaces or a delegation crosses no border. Not yet: "Add port" on the
  frame itself in the editor (add it on the component's card, or through MCP).
- UML deployment, package and object diagrams (J110, 2026-12-02; UML 9/15, issue #34): three
  notations more. A UML node and an execution environment are C4's deployment node with `uml`
  data (J83, J91), drawn as UML's 3D box (the shape `cube`); an artifact is a classifier with
  «artifact» and its sign, deployed in a node by being put on the view inside it, as a container
  is. The library "UML deployment" has the three; "UML" has Package (a folder, which opens onto
  a package diagram) and Object after Use Case. An object is an instance specification: its
  class by name and its slots (`total = 42`), titled `order1 : Order` underlined; its form gives
  a slot for each attribute of the class. A line's form has "Manifestation", "Deployment",
  "Communication path", "Package import", "Package access", "Package merge" and "Link" (with
  the name of its association). PlantUML writes each. Agents do all of it (`uml` with
  `classifier`, `slots`, `visibility`, `association`). Hints (#42) say when an object's class, a
  slot's attribute or a link's association is not there, a value is not of its attribute's type,
  or «device» stands on what is no node (a node is a device with «device» in its field
  "Stereotypes"). Not yet: a node's technology and `«device»` in PlantUML, a mapping of its
  own in XMI for a node, an artifact, an object and an import (kept in Drillgram's extension); a
  package is a `uml:Package` in XMI, with the profile applications of its «apply» lines.
- UML profile diagram (J111, 2026-12-02; UML 15/15, issue #40): the library "UML profile" has a
  profile (a folder; it opens onto its profile diagram), a stereotype (a classifier whose
  attributes are its tags) and a metaclass (a box named as UML names it); an "Extension" line
  joins a stereotype to a metaclass, a filled triangle at the metaclass. A new profile is applied
  to the workspace; a "Profile application" line («apply») applies it to a box and what stands
  in it. The form of a box offers the stereotypes that extend its metaclass ("Apply «Entity»") and
  a field for each tag; the card shows the tagged values in a compartment. Hints say when a
  stereotype is applied to a metaclass it does not extend (the metaclasses of every UML slice are
  known, with their generals), a value does not fit its tag, a profile is not applied there. XMI
  writes each profile as a `uml:Profile` with its stereotypes and extensions, and a box with a
  stereotype as an instance of it with its tagged values. Agents: `define_stereotype`,
  `apply_stereotype`, the profiles in `read_workspace`. Not yet: a stereotype's icon. A
  stereotype's OCL constraints are checked on each box it is applied to (J113).
- OCL constraints (J113, 2026-12-02; UML 10/15, issue #35): "Add constraint" in a card's "More
  actions" puts an OCL constraint on the box, a note stuck on its card, `{inv: self.age >= 0}`;
  its form says where the text does not parse while it is typed. It is called by its OCL until it is
  given a title, which then stays whatever the OCL becomes. On a class it is checked against
  the objects of the object diagrams (their slots, their links), on a metaclass box (or `context
  Component`) against each box of that metaclass ("every component provides an interface"), on a
  stereotype against each box with it; a derivation against the slots that give the attribute.
  What breaks one is a hint on that element (the rule set "OCL"), what cannot be decided a piece
  of information with the reason, one that does not parse a hint on its note; nothing is refused.
  Worked out in the worker of the hints, once per model. Our own parser on Chevrotain and our own
  evaluator (the spike of `@stekoe/ocl.js` fell short: docs/agents/uml.md). XMI writes each as a
  `uml:Constraint`, its class's `ownedRule`, its OCL an opaque expression; D2 a page with a dashed
  line to its box, where it is stuck kept in comments (#43). Agents:
  `add_constraint`, `edit_constraint`, `delete_constraint`, `check_constraints`.
- OCL constraints, the gaps of #42 (2026-12-03): pre- and postconditions (and a body) are checked
  at each call of their operation in a sequence diagram on an object of an object diagram: the
  object as the state before, the message's arguments as the parameters, the reply's value as
  `result`; what reads the state after the call cannot be decided and says so, and a note whose
  operation nothing calls says it is not checked. A constraint on a connection: "Add constraint"
  in a line's form (`add_constraint` with `relationship_id`), a note tied to the middle of the line
  by a dashed line, checked against the relationship (an association's member ends), gone with
  it. The SVG and PNG say a constraint in braces; PlantUML writes it as a note (`note on link` for
  a line). XMI writes each clause as a `uml:Constraint` whose body is the expression alone, a pre-
  or postcondition its operation's `precondition` or `postcondition`, one on an association its
  rule; read back so, from other tools too.
- OCL constraints, #43 (2026-12-03): the calls of a sequence diagram run in order, each on the
  state the earlier ones left: after a call its receiver's attributes are what its postconditions
  determine (`post: balance = balance@pre - amount`), the rest is not known and says why (a
  precondition that does not hold, a combined fragment, an interaction use: docs/agents/uml.md has
  the rule). An initial value (`init:`) is checked where a create message makes an object, against
  its slot. A definition (`def:`) gives the objects of its class an attribute or an operation every
  other constraint of the class reads; one that takes the name of a feature is a hint on its note.
  `check_constraints` says what a postcondition `determines`, an initial value's outcome, and the
  `conflicts`.
- OCL constraints, #44 (2026-12-04): after each call the invariants are checked again on the state
  it left, where they read what the call changed, and their hint says after which call. A
  postcondition that sets an association end (`owner = to`, `accounts = accounts@pre->including(a)`)
  is carried to the next call; an argument of a class's type names an object; the objects at the
  other end of a link the call changes do not know that end after it. A `ref` is walked into on the
  same state, its calls saying through which ref (`via`). A `def` on a stereotype is read by the
  stereotype's constraints on each box it is applied to. An object with no link at an end of its
  class has that end null or empty.
- A ref read from a file, #45 (2026-12-04): D2 and Mermaid say a ref's text only. Imported, it
  names the workspace's interaction of the name its text gives (its sequence diagram's name, its
  arguments left aside), when exactly one other than its own has it, and OCL walks into it; else
  it names none, and the list of fragments, `read_diagram` (`no_interaction`) and OCL's hint say
  why. XMI's refs the file links to none are named so too.
- A ref's gates, #45 (2026-12-07): a message of XMI on a gate (UML's actual gate of an interaction
  use, formal gate of the interaction it is in) keeps it (`Message.gate`), its end there the
  lifeline it reaches through the gate on the other side, so it draws as any message; one whose gate
  binds to nothing is skipped and said in the report. The export writes the gates back. The list
  of fragments says a ref's gates ("Gates: pay (in from Shop)"), the list of messages a message's;
  `read_diagram` gives `gate` and `gates`. OCL runs a call into a ref through a bound gate once,
  inside, with the outside message's arguments (`call.gate` in `check_constraints`). No editor UI
  makes a gate.
- UML communication diagram (J112, 2026-12-02; UML 7/15, issue #32): an interaction is the
  workspace's (`Workspace.interactions`), and a view names it; "New communication diagram" beside
  a sequence diagram draws the same interaction again: its lifelines are cards, placed as any,
  one link per pair of lifelines (a plain line: a call and its reply share it, #42) lists the
  messages numbered by nesting (1, 1.1, 1.2), each with an arrow towards its receiver as the
  cards stand. A message added, changed or deleted in either view is in both. A workspace saved
  before loads with the interaction moved off its view. PlantUML writes boxes and numbered links;
  D2 and a Mermaid flowchart a line each way a link carries messages, labelled with them (#43),
  and in a comment neither draws what the lines cannot say (kinds, operations, order, fragments):
  imported, either is the interaction again, a communication diagram of its own or into the one
  that is open (#44, 2026-12-04).
  Agents: `create_view` with an `interaction_id`; `read_diagram` gives each message's
  `nested_number`. Another tool's sequence diagram (Mermaid's, or XMI of an interaction alone)
  imported on a view that is no sequence diagram is a sequence diagram of its own, named after
  its title, which opens (#42); `import_diagram` answers with that view.
- UML timing diagram (J115, 2026-12-02; UML 13/15, issue #38): "New timing diagram" beside a
  sequence or communication diagram draws the same interaction as bands along a time axis, each
  card at the left of its band, in the order of the columns. A lifeline is a state line (a level
  per state) or a value lifeline (its value between crossings); state changes happen at times,
  duration and time constraints are written as `{t..t+3}`, a message is sent at a time (else at its
  row). All of it is the interaction's, so every view of it keeps it. On the canvas a state change
  or a message is dragged to another time (mouse or finger) and deleted with Delete, a card dragged
  to another band. The picture and the key draw it; PlantUML writes its timing diagram. Mermaid
  and D2 have none: their export says so on a card and names PlantUML (issue #38). Agents:
  `create_view` with `notation: umlTiming`, `add_state_change`, `edit_state_change`,
  `delete_state_change`, `add_time_constraint`, `delete_time_constraint`, `set_timeline`, `at` on
  `add_message`.
- UML in D2 (J109, 2026-12-03; issue #42): D2 keeps the UML data of every box and line. It draws
  what it can as the canvas does (keywords and stereotypes over a name, a port's type, an object's
  classifier and slots, a constraint's text, a line's keyword and a flow's guard, the arrowheads
  and dashes of every relationship, a node in 3D) and keeps the rest in comments D2 does not draw
  (`# UML <metaclass>`, `# UML {…}`, `# UML port of <box>`), so the file reads back as the view.
  What it keeps and what not: [uml](../docs/agents/uml.md#d2-issue-42).
- UML interaction overview diagram (J116, 2026-12-02; UML 14/15, issue #39): an activity whose
  nodes are interaction uses ("ref") and inline interactions ("sd", their messages a line each),
  in the library "UML interaction overview" with the activity's control nodes. A node names an
  interaction by its id (picked by its sequence diagram's name) and opens onto that sequence
  diagram; one that names none gets a new interaction and sequence diagram the first time it is
  opened. A `ref` fragment of a sequence diagram names and opens an interaction the same way.
  PlantUML writes an activity with `:ref Checkout;` steps, an inline interaction's lines in its
  step; the SVG draws them in its frame (#42). Agents: `uml.interaction` on the box
  tools, `open_view` on a node, `interaction_id` on the fragment tools. Hints (#42): a node that
  names no interaction yet or one not there, a flow into an initial or out of a final node, more
  than one into a fork or out of a join or merge, a decision with unguarded flows out.
- UML only where it is in use (J117, 2026-12-05): the app is for C4 and free drawing first.
  A box's "UML" field, a line's "UML relationship" and "Add constraint", a card's "Add port" and
  "Add constraint" and the frame's "Add port" show on a view whose notation (or the one it takes
  on, `effectiveNotation`) is UML's, or on a box or line that has `uml` data (a line also when
  an end has it); "New sequence
  diagram" in "Model views" and "XMI" in Export where the workspace uses UML (`lib/umlInUse.ts`).
  "Notation" offers "Any shapes" and "C4 diagram", then
  "UML…", folded while the workspace uses no UML, with "New sequence diagram…" last, which
  reaches the first one; a box's "UML" field waits under its form's "Style" with the shape (J127); "Add shape" lists UML's libraries after the
  clouds; Import has XMI last; the tour has no UML step. Agents' tools are unchanged.
- UML in XMI, both ways (J108, J114, 2026-12-02; UML 11/15 and 12/15, issues #36 and #37): each
  diagram's boxes and lines are written as UML has them (an actor, a use case with its subject, a
  state machine, an activity with its lanes, a sequence diagram's interaction, a component with its
  ports, parts and connectors, nodes, artifacts, objects with their slots and links, what stands in
  a package nested in it); what UML has no place for is kept in Drillgram's extension. "Import",
  "XMI" reads a file back: Drillgram's own comes back equal (exported again it is the same file),
  another tool's (Enterprise Architect's XMI 2.1, MagicDraw/Cameo's and Papyrus's XMI 2.5) as far
  as Drillgram has the same, laid out as in the file when it has a layout (UMLDI, Enterprise
  Architect's diagrams), and a dialog says what was read and what skipped ("1 InformationFlow
  skipped: not supported"). The later slices go both ways too: an OCL constraint (J113; another
  tool's OCL constraint of a box comes in as one), an interaction overview's nodes as actions that
  call their interactions (J116), each interaction a node or a ref names written whole (#42), a
  timing diagram as state invariants and time and duration constraints (J115, #42). Another
  tool's timing diagram comes in as a timing diagram, its interaction overview as one with a
  sequence diagram for each interaction it calls (#42). Agents: `import_diagram` with `xmi`,
  answered with the report. The export writes the view's layout too, as UMLDI (positions and
  sizes; no timing diagram), and Drillgram's own file comes back placed as it was drawn (#42).
  Since #43 (2026-12-03): another tool's connector between ports of parts (`partWithPort`) comes
  between ports on those parts, a sequence diagram whose ref refers to another interaction of the
  file brings that one in too as a sequence diagram the ref opens, and a card comes as large as
  the file has it (Drillgram's own and other tools', never smaller than its text). An independent
  reader, Eclipse UML2 5.5.3 with OMG's UMLDI, DI and DC, reads every slice's file and finds it
  valid (`deploy/xmi-check/check`; what it found and what it does not check in
  [uml.md](../docs/agents/uml.md)).
- Open a box (J3): opening a box leads to the diagram inside it, where it is the frame around
  its parts; back with the breadcrumb, which lists the boxes on the way down; each diagram has
  its own address (`/view/inside-<id>`). The start diagram is the "Overview": the boxes that
  stand inside no other. Opened or left (Enter, Alt+↑, the magnifier, the breadcrumb), the
  keyboard goes on from the first part (the frame while empty) or the box it came out of, and a
  polite live region says the level (`arriving` and `whereYouAre` in `DiagramEditor.vue`).
- Connections show one level up (J18): a connection of a part of a box is drawn inside that box,
  with its other end outside the frame (who points in above it, what is pointed at below it, each
  row wrapped at the frame's width, three a row at the least, `withNeighbours`, #66), and also on every diagram above, between the cards that
  hold its ends: one line per pair of cards and direction, made by the first such connection,
  saying that connection (label and technology) or "n connections" for several, and not to be
  changed there. Not where that diagram has a connection of its
  own between the same two cards the same way round (no doubled line). It is drawn dash-dot
  (`LIFTED_DASHES` in `canvas/lineStyles.ts`, no line style a person picks), and so is its
  sample in the key and the SVG export (`lifted` on the edge's data, the scene's connector and
  the key's line sign).
- A part of another box stands as that box (J81): on the diagram inside a box, the other end of
  a connection stands as the box that holds it beside the opened box (C4: another software
  system as the system on a Container diagram, a sibling container as itself on a Component
  diagram). A card already there for it, from an earlier version or put there by hand, stays.
- Infrastructure nodes (J82): C4's element for DNS services, load balancers and firewalls, in
  the "C4" tab, with a technology and any outline (the Network library's too), never external.
  It belongs on deployment diagrams (an added view such as "Deployment", with frames for the
  deployment nodes and the containers placed on it): it stands only on the views it was added
  to or placed on. Not on the Overview by itself, not as a card around a frame, no box because
  of it, and its connections are drawn only where it stands. Delete takes its card off a view
  and deletes it on the last view it stands on. Mermaid's export writes it as a container, D2's
  as an "Infrastructure Node"; an agent adds one with `add_box` (kind `infrastructureNode`).
- Deployment nodes (J83): C4's element for where containers run (a server, a virtual machine, a
  Docker container), in the "C4" tab with a technology. A box that opens like any other, one
  level at a time: inside it its own nodes and infrastructure nodes, and the containers and
  software systems deployed in it, placed on its first view ("Add existing object", an agent's
  `place_box`): the containers themselves, which stay parts of their systems, written down on
  that view (`View.deployed`; a neighbour around the frame is not deployed; workspaces saved
  before take every container and system on it but the cards the view put around its frame, `withDeployments`, so a node that deploys only in the nodes inside it keeps its neighbours outside its frame when it is read again; `deployedIn`, `holdsCard`). A connection between containers runs, one level up, between the nodes they are
  deployed in (`liftedConnections`). Nothing of a node comes onto the Overview or around a
  structure diagram's frame by itself; its own diagram has neighbours like any box's, each as
  where it runs: the node it is deployed in, or itself (`chainsFor`); a software system made of
  containers brings none for its own connections. A card around the frame can be deployed:
  "Add existing object" offers it (`placeableObjects`) and puts it into the frame. The cards the
  view put around a frame by itself (`View.around`) go again when no connection brings them any
  more, on every diagram inside a box; a card put there by hand stays. The breadcrumb leads back
  through the view each level was opened from: its first view when that shows the box, else an
  added one that does ("Overview: Deployment"). A node's first view is called "Deployment" and
  titled "Deployment: <node>". Delete takes a deployed container's card off
  the node. Mermaid's export writes a node as a container on a structure diagram, D2's as a
  "Deployment Node"; an agent adds one with `add_box` (kind `deploymentNode`). Its card shows
  what runs inside it, one level, a small box each as C4 draws a node nested (the first four and
  how many more: `inside` of its card's data, `rebuildNodes` in
  `DiagramEditor.vue`, drawn by `scene/drawing.ts`; 2026-12-05, #57). Zoomed far out
  (below 0.9) the list is drawn at 10 px of the screen or more, the size of a line's label drawn
  larger (`scene/farCard.ts`, never larger than a name), and shows what the
  card has room for under its name and clear of its "Has parts" badge: the first names that fit
  whole and how many more ("+6 more"), else how many there are ("7 inside"), else nothing
  (the name grows with the zoom, so the room is another at each step). A screen reader hears the list as near; the bar over the selected card names them all
  ("Inside: …"); 2026-12-07, #66. The SVG export draws the list as the card does at full size
  (#63).
- Environments (J91, 2026-12-01; C4 chapter 8: one deployment diagram per environment): the same
  container or software system is put in nodes of several environments, or of one (two regions);
  each placement on a node's first view is an instance (`deploymentsOf`), and delete takes off only
  that one. A node's environment is the view its outermost node stands on ("Overview:
  Development", "Overview: Live"; the first added one in the order of the views, `environmentOf`).
  Every diagram draws a connection between the cards holding its ends' instances of that
  environment, one line per pair (`endCards`, `liftedConnections`), and a node's diagram gets
  around its frame only neighbours of its environment (`chainsFor`); a container deployed in no
  node of it brings none. "Where used" and the agent's `read_diagram`/`read_workspace`
  (`deployed_in`) list every node. Mermaid's export of a deployment view is a `C4Deployment`
  (`deploymentDiagramOfView`): nodes nested as `Deployment_Node`, the instance count at the end
  of the description ("[x1..10]"), instances as `Container`/`System`, relationships between
  instances of one environment; read back, its containers and systems are instances of the
  workspace's boxes of the same kind and name (`deploymentInstance`); all else comes in as from any
  other diagram: a boundary as a box around its members, UML (PlantUML), the view's notation. D2 writes the view's cards.
  An agent deploys once more with `place_box` and takes one instance off with
  `remove_boxes_from_view` on the node's first view.
- Instance counts (J84): a deployment node's `instances` ("1..10", at most 20 characters, one
  line, no bracket: `tidyInstances`), in its form beside the technology, drawn "x1..10" at the
  bottom right of its card and after the kind on the frame of its diagram; the key's sign is the
  count, as wide as it is. D2 writes it after the
  bracket of the kind ("[Deployment Node: Docker] x1..10") and reads it back; Mermaid leaves it
  out. Agents set it with the detail `instances` of `add_box` and `edit_box`.
- Line styles (J85): a connection's `line`, `dashed` or `dotted` (solid without), chosen in its
  form under the colours (event `connectionLined`), drawn with `LINE_DASHES`
  (`canvas/lineStyles.ts`) on the canvas and in the SVG export; the key lists "Relationship,
  dashed" or "dotted" for a style in use. D2 writes `style.stroke-dash` (5 dashed, 2 dotted) and
  reads up to 3 as dotted. The line one level up has its own (J18). Not in the Mermaid exports. Agents use
  `set_relationship_line`.
- A landscape gathered from the workspaces of its teams (J99, 2026-12-01; C4's maturity level 5):
  "From other workspaces" in the Import menu on the Overview brings the people and software systems of other
  workspaces the user can open, and what connects them, in as linked boxes ("from Payments team"
  on the card), as one change. The same box of two teams (same kind and name, or already linked)
  is one; its name and description are its owner's and read-only here. "Update from sources"
  brings renames, new and removed boxes in. Read through the API as ever: nothing new on the
  server, in `browserServer.ts` or the Worker. See [c4](../docs/agents/c4.md).
- Docker Compose (J100, 2026-12-01): Import reads a Compose file, a container per service with
  its image as technology and `depends_on` as "Depends on"; "Compare with Docker Compose" (in "More actions") on a
  software system lists what differs and adds or updates one container at a time. It finds a
  container by its service's name loosely (`ride-api` is "Ride API", 2026-12-05), and sets a built
  service's folder only against a container that says a build too. Not yet: a
  deployment view from the file.
- Where used (J88, 2026-12-01; MagicDraw's "Used by / Depends on"): "Where used" in "More actions" on every card (the card's menu of what more there is to do with it: tags J12, leaving it off J94, Compare with Docker Compose J100, System Context J95; as buttons they took a second row over the card's name)
  (also locked) opens a panel in the top right corner (`UsagesPanel.vue`) from `findUsages` in
  `packages/model/src/diagram/usages.ts`: the views the box stands on (itself, around a frame,
  deployed, or through the box that holds it where one of its connections is drawn one level up),
  its connections and its parts' with one end outside it, the flows whose steps go through it, the
  nodes it is deployed in. An entry opens its view with the card selected. "Dependency matrix"
  in "Model views" with the zoom in the bottom right corner (beside the view tabs it covered the labels of
  connectors near the top once the notation's button was there too; the header has no room on a
  tablet) opens the read-only matrix of the open box's parts, or of the Overview
  (`dependencyMatrix`, `DependencyMatrix.vue`): a cell counts the connections from row to column,
  parts' included, counted at the first box of the matrix that holds an end (`cardsFor`, as the
  lines one level up); empty rows and columns can be hidden. A delete that takes a box off another
  view or deletes flow steps asks first and says what goes ("Deletes 2 connections and 1 flow
  step, and takes it off 2 views."); a box with parts, inner diagrams or flows names all of it
  ("Deletes Web Shop, its 6 containers and 4 components, 2 diagrams, the flow "Checkout" (5 steps)
  and 14 connections", #90), counted from `removeCards` itself (`deletionImpact`, `impactText`;
  a property test holds it to what the delete removes, for any model); any other delete goes at
  once, as before. Agents: `find_usages`,
  `read_dependency_matrix`.
- Other views of the model (J98, 2026-12-01; the book, ch. 12: alternative visualisations):
  "Model graph" and "Model tree" beside "Dependency matrix" in "Model views", read-only, also locked
  and in the viewer. The graph (`ModelGraph.vue`) is the whole model (`modelGraph` in
  `packages/model/src/diagram/graph.ts`: every box but sticky notes, every connection, each part
  to its box, what is deployed to its node) laid out by a small force simulation of our own
  (`forceLayout.ts`, seeded, so the same model gives the same places; d3-force's way, as
  Obsidian's graph view: a repulsion that falls off with distance, links measured between box
  edges, no two boxes nearer than 24 px; it refines a first drawing by classical MDS of the hop
  distances, each linked part on its own, and keeps the best of three tries by fewest
  crossings) in a web worker
  (`workers/graph.worker.ts`, `lib/graphLayout.ts`; what each box and edge says, the sizes and the
  key are `session/modelGraph.ts`, and the core gives the native apps the same graph, the same
  places and the same files, `modelGraph`, `graph_layout` and `graphFile`); a press puts a node and its neighbours in
  focus, a double-click or "Open on its diagram" opens the view the box stands on as itself
  (`findUsages`) with it selected; wheel and drag zoom and pan. It saves an SVG or PNG
  (`export/graphSvg.ts`) and the model as JSON nodes and edges for a graph database (`graphFile` in
  `session/modelGraph.ts`). The tree
  (`ModelTree.vue`, `modelTree`) nests the boxes as `boxesIn` (the rows of the dependency
  matrix) has them, so under a deployment node also what is deployed in it, with a filter and
  the description as a tooltip. What the menu, the tree, the matrix and SysML's grid of requirements
  offer and say, and where a box pressed in them opens, is `session/modelViews.ts`; the core says the same
  to the native apps (`session/model_views.rs`). Agents: `read_model_graph`; the tree is `read_workspace`.
  The matrix, graph, tree, tags, decisions and, where UML is in use (J117), "New sequence
  diagram" are one menu, "Model
  views" (`ModelViewsMenu.vue`; its name in words from lg up, an icon below), each entry its
  icon and its name: as a row of icons they were named only in tooltips, which a finger never
  sees. Tags and decisions are checkbox entries, checked while their panel is open. The menu's
  button and, on a tablet, the count of hints stand in a bar of their own above the zoom
  (`CanvasControls.vue`): in one bar with the zoom the toolbar of the canvas, which grew while a
  card was selected then, ran over them (J98 checks it on a desktop and a tablet, J65 on a phone).
- The toolbar of the canvas keeps its width (#71): "Group" and "Delete" are always in it, disabled
  with a title that says why while they have nothing to do, and "Ungroup" is in the form of
  "Group", so no button moves under the pointer when a card is selected or let go (J2 checks it
  on every project). It stands in the middle by its width, left of it only to keep clear of the
  zoom buttons (`toolbarStyle` in `DiagramEditor.vue`; a desktop at 1024 px); on a phone "Add
  shape" shows its sign alone, as there is no room for its words beside the two.
- At the frame (J40): a connector that runs only to the frame of the opened box (the box is
  connected, none of its parts yet) is dashed ink with an open arrowhead, not red (red is for
  errors), on the canvas, in the key ("Relationship of the box, not yet of a part") and in the SVG
  and PNG export.
- Look: Tailwind CSS with shadcn-vue components, six themes (Light, Dark, Solarized Light and Dark, Catppuccin Latte and Mocha), a floating toolbar, cards
  with one colour per C4 kind, the font shipped with the app.
- Keyboard focus on the chrome (#94, J4): one unlayered `:focus-visible` rule in `main.css`
  draws 2 px of `--ring` (each theme's ink) 2 px off every control and turns off the components'
  `focus-visible:ring-*`; menu items and view tabs have it inside their edge. `--input` strokes
  fields, outline buttons and selects at 3:1 in every theme; `--border` stays the quiet hairline.
  `src/__tests__/focus-contrast.spec.ts` reads the six themes' tokens and checks both.
- Canvas (J9; the same one in the editor and the viewer, #119): pan, zoom, fit to screen, drag a card to move it (saved). A fit
  (the button, a diagram that opens with a card out of sight, a new card out of sight) leaves
  room around the cards for what stands over the canvas: the title, the toolbar, air at the
  sides, the frame of an opened box, and the minimap when a card would lie under it and the
  diagram cannot be shown whole without that room (else the minimap hides; `canvas/fit.ts`, J21, J45),
  the key bottom left and the controls bottom right ("Model views", the zoom), clear of them only
  where a card would land under them: the largest zoom at which a place clear of them is found
  (#62, #78). The name of a frame at the top, which goes up past its frame far out (J136), is kept clear of
  the title too (`names`), but no card goes unseen for it where all of them fit only just. A fit never goes further out than where a card's name is 12 px of the screen
  (`READABLE_ZOOM`, 0.353): where the whole does not fit there it shows the part that reads (the
  most people and boxes with parts, then the most cards, a canvas's edge cutting no card, up to
  1.3 times nearer where that is what it takes; `readablePart`) and says the rest is a drag away. That status is wider than the zoom under it:
  its room (`SAID`) is known to the fit before it shows, so the next fit, with it there, shows the
  same part (the view of a large diagram jumped once its lines were laid, #105).
  While not all of the diagram is on the canvas, a selected card's labels far out are placed in
  the part that is (`part`). On a phone the part also keeps clear of "Model views", and uses the
  free height (#82, 2026-12-09): a card wholly in the bottom 130 px, the toolbar and the row over
  it (`coveredStrip`), is covered there, not cut by the canvas's edge, and right after the most
  people and boxes with parts the part leaves no more than 40 px empty under the title while cards
  lie below it (it stood 158 px low over the example). A phone shows no minimap (`max-sm:hidden`),
  so its corner is no room a fit keeps clear of there (it kept the people down). Beside a lesson
  the course's diagram is still shown whole, as small as it takes (an owner's question, #78). An opened box's frame is fitted where it is drawn, as a
  group's, not as room on the screen around every card; the lines' labels only where they show at
  the zoom a fit gives: where they wait there (below 0.7, 0.4 under a finger, unless all are drawn
  larger), the fit shows the cards and frames as large as they fit while the labels still wait
  (#66). A line under a pointer that has not moved since a fit moved the view (the press that
  loaded the example) is not pointed at: its label keeps waiting (`is-resting`, #78). A search that opens another diagram brings its card to the middle, and the fit of that
  diagram does not move it off again. A diagram shown smaller than full size with room to spare
  above and under it stands in the middle of the room above the key and the controls, not low on
  the canvas. The canvas grown smaller under a diagram that was all in sight (a lesson's sheet
  or column coming, for a size it keeps two frames) shows it whole again. It shows the frames around cards and the labels of the lines whole
  too, which can reach past the cards (J13, J79). Zoomed out below 0.9 a card says its name
  alone (`scene/farCard.ts`), at least 12 px of the screen and as large as its widest word
  fits the card. A word here is also a piece of a name written as one ("PerMinute" / "Tariff",
  `PIECE` in `canvas/nameBreaks.ts`, #62); a word wider than the card at 12 px is
  broken 3 letters or more from either end (`nameBreaks`), never leaving 1 or 2 on a line. A list in the top right corner (a flow's steps,
  an interaction's messages) is measured before an opened diagram is checked for a card out of
  sight (`cameraView` in `DiagramEditor.vue`, unset on a reload onto such a diagram until then, so
  that a reload gives the camera opening it from another diagram gives, #44; the canvas does not
  fit such a diagram as the app opens, only once it is named, so the camera moves once, #45), and when it grows over a card that was in sight the
  diagram is fitted beside it. A UML sequence diagram, which grows downwards, is fitted at the top
  of the canvas, not in the middle (J107 on a tablet, issue #43).
- C4 as on c4model.com (J20): every diagram has a title and a key; elements carry a description,
  a technology (containers, components) and an external mark; relationships a label and a
  technology; the title of a diagram is the name of the box it is inside. Open gaps are listed in
  `docs/agents/c4.md`.
- Example (J21): an empty workspace offers "Add your first box" (the main action: "Add shape"
  with its search), then "Open the bookshop example", a made-up bookshop with 22 people
  and software systems, 10 containers, 4 components, an infrastructure node and 38 relationships
  (`packages/model/src/diagram/examples.ts`, built with the model's own editing functions). Inside
  "Shop API" a flow, "Checkout" (J13: five steps, one a reply); on the Overview a view
  "Deployment" with the Web Shop's containers in nested frames for C4's deployment nodes (J52,
  J77, J79) and the infrastructure node "Load Balancer" (J82). The example has editions
  (`EXAMPLE_EDITION`, 2 since 2026-12-01, which added the flow and the deployment view):
  `exampleLoaded` says which one it loaded, and one without, as logged before, replays the
  first. The changes after it name views and connections by the ids the example gave out
  (`view-1`, `c38`), so an edition only adds, at the end, and an old log keeps its own.
- Catalogue of examples (J90): "Examples" in the Import menu, at any time, opens `ExampleCatalogue.vue`: the examples of
  `packages/model/src/diagram/catalogue.ts` (`EXAMPLES`) by group, C4 (the bookshop), AWS
  (three-tier web app, serverless API, data lake) and Google Cloud (Cloud Run, GKE, analytics
  pipeline). The cloud ones (`cloudExamples.ts`) are boxes with the shape Icon and the cloud's
  own icons, in that cloud's frames nested on the Overview, placed by hand, plus a flow of the
  Overview each. An example fills an empty workspace as one change (`exampleLoaded` with
  `example`, its id, and its `edition`; without `example` it is the bookshop, as logged before
  the catalogue); into a workspace that has something it comes onto the open view as one change
  (`exampleAdded` with `view`, `example` and `edition`; `addExample` in `addExample.ts`):
  its boxes and connections join the model, taking a number on their ids when taken, the cards
  and frames of its Overview stand to the right of the view's cards (a frame's name numbered when
  the view has it), its other views come along (views of its Overview named apart). Opened inside
  a box, its boxes become that box's parts and its Overview's views that box's; a System Context
  view of it is then left out. Not on a flow or a System Context view: an error card. Until
  2026-12-02 it went into a workspace of its own (owner's call to change). An agent names it in
  `load_example`, which does the same. Every example is checked in `catalogue.spec.ts`: valid, no card
  on another or in a frame it is not in, no frame across another, icons on the allow list
  (`tech-icons.spec.ts`).
- Focus (J22): clicking a card keeps it, its connectors and the cards at their other ends clear
  and fades the rest; its connectors show which way they run, dots flowing from source to
  target (still with reduced motion). Clicking the empty canvas ends it.
- Layout engine: `packages/layout`, a Rust port of TALA compiled to WebAssembly (389 KB, 126 KB compressed). Ported:
  the nearest free place for a card that keeps its gaps, TALA's connector router
  with its label placement (`RouteEdges`: all six slices), one move of a card as TALA's
  placement makes it (the price of a card at a place, the cheapest free place around a point),
  and TALA's node placement for a group of connected cards, from nothing to a place for every
  card, with Go's random numbers (not used by the editor yet).
  What was ported and how it was checked: `packages/layout/docs/router-port.md` and
  `packages/layout/docs/placement-port.md`.
- Connectors (J25): every connector runs around the cards, along the route the engine lays for
  it, with rounded bends, spread evenly over the room between cards. Every piece is upright or
  level, never slanted (J30). The ends of the connectors on one side of a card split that side
  into equal parts (J78), so they do not bunch in its middle. While a
  card is dragged, the connectors are already laid for the place it will land on (7 ms for the
  bookshop landscape).
- Labels (J28): if the engine puts a label on a card, the editor looks farther away from the
  connector for space. The canvas and image export use the same label position.
- Grid and guides (J26, J27): a dragged card moves in steps of the 20 px grid; a guide line
  shows when it is in the same column or row as another card, and gaps of the same width beside
  it are marked.
- Snap (J23, J24, J29): a dragged card shows a preview of where it will land and snaps there on
  release; cards never overlap or come closer than 20 px (60 px when connected, more where a
  label needs the room). A free place is always taken as it is. A card dropped on a taken place
  goes to the nearest free one, at most 2,000 px off: with none there the preview is where it
  stood, and let go it goes back there and an error card says why. When it has
  connections it looks 40 px further and takes the place TALA prices lowest, so a card dropped a
  little out of line with its connection lands in line (0.14 ms per drop on the bookshop
  landscape).
- History (J4, J31): every change is an event in a change log, with its time. Undo and redo
  (buttons in the top bar, Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y; Cmd on a Mac) step through it. The
  History button opens the timeline and the log: drag the slider, turn the wheel over it or click
  a change to see the diagram as it was; the diagram follows to where the change was made. That
  is viewing the past (J149, #88): a bar over the canvas says "Viewing change 2 of 4", with "Back
  to now" and "Restore this version", and the canvas is read-only meanwhile, its edit controls
  disabled with the reason; restoring asks first and drops the later changes from the log (a
  `restored` entry). At the start of the history the canvas says so instead of offering a fresh
  start. A new change after an undo drops the undone ones; an agent's changes are refused while the
  person views the past, and its own `move_history` begins no viewing. Log and position survive a reload and are the
  same in every browser of the user: they are the workspace's log on the server (J60). The
  editor works on the last 1000 changes. With a server, each change names the account that made
  it, as the server has it (J139): an agent's change names the person whose tab it worked in.
- Markdown on cards (J44): the description of a card is Markdown (CommonMark with tables,
  strikethrough, links found in plain text and task lists; `lib/markdown.ts`, markdown-it, MIT).
  HTML written in the text is shown as text. A card is as tall as its text needs, up to 480 px
  (`canvas/cardRoom.ts` measures it when the card is added or edited; the size goes with that
  change, `objectAdded.size` and `objectEdited.card`), and moves to the nearest free place where
  it would otherwise reach into another card. The core (an agent's change without the page, the
  iPad and iPhone app) gives a card in emoji the same height; in Chinese, Japanese and Korean now and
  then, in Thai, Khmer, Lao and Burmese more often, one up to four steps of 20 px off: the browsers break those
  four by a dictionary, which the core has not. Longer text scrolls inside the selected card. A
  double-click on a card (not on its name, which renames) opens the text in place, in a field
  with buttons for the usual marks (`MarkdownField.vue`, GitHub's markdown-toolbar-element,
  MIT; the buttons show while the field has the cursor, J127), at the same size on screen at any
  zoom; the form's description is the same field. A box's form asks in C4's order: title,
  description, technology, "External", each named over its field; the shape and the UML kind
  wait under "Style" (J127). The new box's form grows the toolbar upwards; where it would lie over
  cards, the view moves up at once until they are clear, and back when it closes
  (`CanvasControls.vue` `cover`, `canvas/clearOfForm.ts`). The
  picture export draws the text as plain lines; D2 keeps the Markdown, Mermaid writes it on one
  line.
- Minimap (J45): the whole diagram small, in the top right corner of the canvas, with the part
  on screen marked and, inside a box, its frame; dragging in it moves the view, the wheel over it zooms. Shown only
  while some card or frame is out of sight (`CanvasControls.vue` emits `fits`, computed without
  the minimap's room so it never shows and hides by turns), or while the diagram has camera marks.
  Not on an empty diagram or a phone, and it makes room for the history. A card that would lie
  under it counts as out of sight, so the view fits itself.
- Camera marks (J73): hold M and press 1 to 9 to keep the view (its middle and zoom) as a mark;
  M alone lights the marks up as numbers on the minimap, then a number glides the view there
  (`canvas/CanvasMarks.vue`, keys and storage in `canvas/cameraMarks.ts`, drawn by
  `MinimapMarks.vue`). Kept in the browser per workspace and diagram, no change to the
  workspace, also when locked.
- Clear the workspace (J43): "Clear workspace", apart at the end of the File menu, asks first, then deletes
  everything in the workspace and its change log, on the server. It cannot be undone. The
  workspace stays, with its name; a new one is begun in the workspace menu (J58).
- Rename and delete (J4): double-click a card to rename it (a box with parts opens instead, J123:
  its form renames it); far out such a box has a badge of 24 px of the screen that opens it, on
  its bottom edge, lower where the name reaches down there, so it never
  covers a letter of the name (#74).
  A card's tools float on a chip over its top edge, 24 px each at any zoom. Delete, Backspace or the Delete
  button removes the selected cards from the model, with what is inside them and their
  connections; on a view that is not the object's first one, only from that view (J51). When
  that takes it off other views or deletes flow steps, it asks first (J88). With no card
  selected, Delete (key or toolbar) deletes the chosen line; the toolbar's Delete names what it
  deletes in its title (#90).
- Edit what is there (J37): "Edit" on a selected card opens its form (name, description,
  technology, external) as one change; a double-click on a connector opens its label to change
  it or to delete the connector. Tab reaches a connector of the diagram (a `button` named by its
  ends and label) after the cards: the lines stand before them, so a line is `tabindex="-1"`, a stop after the cards
  hands Tab on to them (`canvas/lineFocus.ts`). Enter opens its form, Delete deletes it.
- The keyboard on the canvas (J174, F8 of the critique of 2026-12-14; `canvas/useCanvasKeys.ts`,
  `canvas/cardFocus.ts`): the cards are one stop of Tab (a roving tabindex: only the card the
  keyboard was on last is 0, the others and what stands on them -1, set on the page after each
  change; only the cards something came or went on are
  looked into, and those that give Tab away or take it, not a thousand for each drop), the lines one more. The arrow keys go to the
  nearest card that way (`nearestThatWay`) and along the lines. Shift and an arrow key move the card
  a step of the grid through the drag's own end (`moveByKey`). Tab from a selected card goes into
  the bar over it far out, one stop with the arrow keys along its buttons in the order drawn; Tab
  from there on to the lines.
  Where a card went is said in the live region, once as Shift is let go however many steps it took,
  and once as a hand lets go (J193): which way, and beside which card it stands now, or that it stayed
  (`sayMoved` in `DiagramEditor.vue`, `canvas/movedWords.ts`). Not that where an error card says why:
  that one is read already.
- The P2 findings of the critique of 2026-12-14 (J175 to J179):
  - Undo and imports (J175): Home's example is where the workspace's history starts
    (`exampleLoaded.start`, `undoFloor` in `history.ts`): Undo is off there and Ctrl+Z keeps it.
    The header's hints button keeps its room once it has shown in a workspace (`hintsRoom`), so
    the buttons beside it stay put. A SysML import says what it brought with Undo
    (`importSysml`); a paste that is no SysML gets plain words.
  - SysML forms (J176): the kind is a select of its own under the title, in groups
    (`SYSML_FORM_GROUPS`), every SysML field has a visible label, a kind is asked only for the
    parts it keeps (`SYSML_ELEMENT_PARTS`), a SysML line's label is its "Name" with no
    technology, Delete stands apart. A box with parts has a square in a square, Open the
    magnifier; the «keyword» stays 10 px of the screen or more.
  - Words (J177): "Open System Context view"; Compose only on a system with containers
    (`NodeData.containers`); "Start the 3-minute course"; on a phone 376 px wide or more each tool
    and control has a word under its sign (`.tool-word`, hidden from screen readers), the header's
    buttons are 44 px wide, the unfolded key folds at a touch of the diagram, the bar says
    "2 labels".
  - Menus (J178): the themes and the colour preview are "Display", a submenu of "More" that says
    the theme in use (`AppHeader.vue`). A workspace file is saved and opened in the workspace
    menu alone; the File menu no longer lists it (`useWorkspaceMenu` asks for new and export only).
  - The map (J179): the key's line samples are 32 px long, the words of the key start in one
    column (`signRoom`). Far out a word wider than its card breaks at even places with a soft
    hyphen (`evenly` in `scene/cardName.ts`). A SysML port's name outside its box wraps at its
    spaces within the room its owner keeps for it.
  - Left open: the bookshop's Overview (F20) keeps its hand layout; a search of the grid for fewer
    crossings gave nothing clearly better. The robot's supply line still loops round the top (see
    the decision log): the engine's visibility graph has no point in the gap, an engine change.
- The File menu (`FileMenu.vue`) holds Import, Export, Share, Sync with git (J199) and Clear; each part keeps its
  dialogs (`ImportMenu`, `ExportMenu`, `ShareMenu`, `ClearWorkspace`) and gives the menu its
  entries (`MenuEntry`), as a menu's entries are gone once it closes.
- Export (J5): "Export" in the File menu saves the open diagram as SVG or PNG: the whole
  diagram, wherever the view is panned to, with its title and its key, always in the light theme.
  A picture and XMI, which say how the lines run, wait until a large diagram's lines are laid
  (`linesLaid`; an agent's export too): made before that, they had lines straight through cards.
  They show the diagram as it is then, cards and lines of one state. An ask for lines that fails or
  is given up ends the waiting (`useLaying`, `routerThrough`): the picture has the lines there are.
  An agent's export stops waiting once its call is given up, as its next calls wait for this one.
  `src/scene/drawing.ts` draws it again from the editor's data with plain shapes and text, as a
  display list (#113), and `src/export/svg.ts` writes that as SVG (no HTML inside), with the faces of Geist and Geist Mono its texts use (the static instances the page draws with, #118) and the card icons put inside the file as `data:` URLs; the PNG is
  that SVG painted on a canvas at twice its size (less for very large diagrams, so every browser
  can paint it), which asks for each face it carries before its first text (`facesFirst`): Chromium
  says an SVG is ready as an image before a face is there that only the second part of a text asks
  for ("Łódź"), and left out most texts of such a diagram (found 2026-12-30). Mermaid (`.mmd`, a C4 diagram) and D2 (`.d2`) write the diagram as text
  (`diagramOfView` in `@drillgram/model`): its title, the opened object as a boundary around its parts,
  and the connections drawn on it, those shown from inside its boxes too. Mermaid cannot draw a relationship to a
  boundary nor write a double quote, so its file leaves those relationships out and has single
  quotes instead. D2 draws everything; the C4 level rides in `vars`.
- Flowchart import (J15): a Mermaid flowchart is read as boxes (`flowchartFormat` in
  `@drillgram/model`, read only): subgraphs are boxes with their nodes inside, at any depth. The
  exchange format carries that as `DiagramElement.inside`; `importDiagram` gives every such box
  its diagram, its cards on a grid ("Arrange" lays them out).
- Import (J15): "Import" in the File menu takes a Mermaid C4 diagram (also inside a Markdown
  ```mermaid block) or D2 as the export writes it, pasted or from a file, onto the open diagram as
  one change (`diagramImported`, `importDiagram` in `@drillgram/model`). Every element becomes a new
  object named as in the file; the layout engine lays the file out and the block goes right of the
  cards that are there. People and systems go on the open diagram; containers and components live
  in the system or container the file frames them in (a new object with its own diagram, or the
  open diagram's object if it is of that kind), else in the open diagram's object; if nothing
  fits, the dialog says why. A line the app cannot read is named with its number.
- Miro boards (J67, 2026-11-26): "Import", then "Miro". Miro has no open file export
  (pictures, a CSV of text, a backup only Miro reads); Confluence reads the vector PDF and
  loses connectors and frames. Three ways in:
  items copied on a board and pasted (`miroPastedDiagram`, read by `miroDiagram`: the `text/html` of the copy holds
  `(miro-data-v1)…`, base64 of JSON with every byte moved up by 59; undocumented, found in
  copies of real boards, so it can break when Miro changes it); the board's vector PDF
  export (`lib/pdfDrawing.ts` reads the page's paths and texts with pdf.js, Apache-2.0, loaded
  only for it; `miroPdfDiagram` finds the boxes: a closed outline is a box, inside the
  smallest around it, an open line between two boxes a connection towards its arrowhead, a
  text beside it the caption; frames lose their titles, which the PDF leaves out); or a whole board through
  Miro's REST API with a link and an access token (`readMiroBoard`, from the browser: Miro
  answers any origin; no server, Worker or stored token; making the token needs a Miro app,
  which not every team allows). Frames are boxes with their items inside; sticky notes,
  shapes, texts and cards are boxes (first line the name, the rest the description, a shape's
  outline where we have it); connectors are connections with their captions and colour;
  images, documents and embeds without a place only where a connector ends at them (with one,
  kept as drawn: see below). Every shape of Miro's
  panel comes as one of ours (`SHAPES` in `miro.ts`: the API's names and the libraries'
  element names, read off a board holding them all through Miro's MCP server). From the PDF by
  its outline: corners after simplifying the outline, matched against corner lists of each
  shape (`OUTLINES` in `miroPdf.ts`), and what is drawn on it (bars, rims, rings, dots);
  checked on an export of every shape, all but the Callouts bracket, which the PDF leaves out.
  Basic shapes in a paste come by number (`SHAPE_CODES`, all 23 of the panel). Since
  2026-12-16 a paste and a board come at Miro's places and sizes (`Diagram.layout`, as an
  Excalidraw drawing does; what stands in a frame on the view inside it, as it stands there),
  and a shape keeps its fill as the nearest of our papers (`nearestFillColour`; a copy's fill is
  read from `bc` in its style, found by reading the format, not yet checked on a real copy). The
  PDF is still laid out by the engine. Not over MCP.
- Excalidraw drawings (J180, 2026-12-16): "Import", then "Excalidraw", or a drawing pasted
  where another format was chosen, or `import_diagram` with `excalidraw`. Reads a `.excalidraw`
  file, a copy from Excalidraw (`excalidraw/clipboard`) and Excalidraw for Obsidian's
  `.excalidraw.md`, packed or not: the plugin packs its JSON with LZ-String by default, which
  `lzBase64Text` unpacks (our own reading of the format, no package). `excalidraw.ts` in the
  model, run in a worker (`workers/excalidraw.worker.ts`, `lib/excalidrawImport.ts`, through the
  model's entry `@drillgram/model/excalidraw`); a dialog "Imported from Excalidraw" then says what
  came and what was left out (`excalidrawReportText`), and so does the agent's answer. The drawing
  comes in as drawn. Rectangles, ellipses (`circle`) and diamonds are boxes named by their bound
  text, or by a text that lies on them; Excalidraw's sticky note is ours, all its text shown, stuck
  on the shape it lies on most; a text on its own is a text box; each keeps its place and size
  (`Diagram.layout`) and its fill as the nearest paper. An Excalidraw frame, and a shape drawn
  round others, is a frame of the view round their cards (not a box with parts: the drawing shows
  them side by side), with its colour where the shape had one. Arrows and lines from shape to
  shape, bound or ending on or within 16 px of one, are connections with their label, nearest
  line colour and dashes; an arrow pointing back only is turned round. Names follow the texts in
  reading order, top to bottom; a sign before the first word (an emoji) is no part of the name.
  A text on its own is a shape's when the shape holds it but for a rim (a tenth of the text's
  smaller side, 24 px at most), its blank lines at start and end not counted. What a text says
  becomes Markdown that shows it as written (`markdownOfPlainText` in `plainText.ts`, also for
  draw.io and Miro): "1.", "#", "-", "*" and the like escaped; a run of blank lines is one gap
  between paragraphs. A stack of rectangles of one size, each up to 30 px further along both
  axes (a shadow, a pile), is one box of the shape "processes" round them all, named by the one
  with text; a pile with two texts is no stack. A drawing's places are kept as they are, with
  cards on each other (since 2026-12-17): the editor sends `asDrawn` with `diagramImported` when
  the diagram has a layout and nothing else asks for places (`importDiagram`'s last argument), and
  marks every card stuck for `laidOut`, so nothing is moved off another or spread up to four
  times. Text from a drawing is marked (`drawnText` on the element and object, set by the
  Excalidraw, draw.io and Miro readers, kept in our own files only): far out its card shows it
  small, as the drawing does, instead of waiting for the room to be read (J98); the card has the
  class `has-drawn-text`. An element's `angle` is drawn: points and corners turned round the element's middle, a
  turned ellipse as two arcs.
  Checked on Excalidraw's own banner scene and the plugin's test drawings (2026-12-16).
- Kept as drawn (J181, 2026-12-17): what has no shape of ours comes in as a box whose card shows
  its figures as SVG, outlined red and dashed, with "Convert to Drillgram shape" under it, which
  opens the list of "Change kind…" (J122); picked, the box is that shape and its drawing goes
  (`changedKind`); undo brings it back. Such a box carries `svg` (`SvgDrawing` in
  `svgDrawing.ts`: paths, ellipses, texts, images, in the box's own pixels), never markup: the
  card draws each figure with an element of its own, `svgDrawingProblem` checks each for its form
  (no script, no address but an image's own `data:` one, no CSS in a colour) wherever a diagram
  is read or a workspace loaded, and black is the theme's text (`currentColor`). From Excalidraw:
  the figures a group holds as one (two figures at least, at most one text that says something;
  else the group is a part of the drawing grouped, and its groups within are tried: a database of
  ellipses and lines, a load balancer, a stick figure), named by all their caption says, a text
  lying on them included; arrows bound to any figure of it join its box. A free drawing, an
  image with its own file, and a line or arrow that joins no two shapes are such a box each. A
  drawn box keeps its size, lies where drawn over other cards too and moves none (`asDrawn` in
  `placeEach`, the stuck ones of `laidOut`); a text on its own grows round its middle, so an
  underline stays under it. Tried on a public system-design drawing of 162 elements (a file
  store: 73 boxes and 37 connections with three lines doubled before, 41 and 20 after, 21 of the
  boxes drawn; since the stacks and kept places, 34 and 19, 22 drawn, laid out as the drawing
  is, each notes panel with all its text). Left out still: elements of a kind not read, empty
  frames, an image without its file, a line of no length; since 2026-12-18 also outline and text
  colours, dashed outlines, a card's or frame's rotation (a figure kept as drawn is drawn turned)
  and arrows to a frame, counted. A frame no element names in its `frameId` holds what lies inside
  it; lines before a label's name with no letter or digit go to its description, before the rest.
  Not drawn yet: Excalidraw's hand-drawn roughness, its fonts and a text's alignment (ours is
  centred); the app's SVG export draws a drawn box as a plain one.
- draw.io diagrams (J182, 2026-12-17): "Import", then "draw.io" (beside Excalidraw under "From
  other tools"), or one pasted where another format was chosen, MCP `import_diagram` format
  `drawio`. Reads a `.drawio` file (`<mxfile>`, its pages written out or packed: base64 of raw
  DEFLATE of the URI-escaped XML, unpacked by our own `inflate.ts`) or an `<mxGraphModel>` as
  draw.io copies it; only the first page, the others named in the report. The light part
  (`drawio.ts`: `isDrawioText`, the report) is in the model's index; the reader (`drawioRead.ts`,
  on `parseXml` of the XMI import) is the entry `@drillgram/model/drawio`, run in
  `workers/drawio.worker.ts`. A shape we have (rectangle, ellipse, rhombus, cylinder, cloud,
  document, the flowchart library, ...; `umlActor` a person) is a box where it lies, as large, its
  HTML label as text (first line its name, the rest its description) and its fill the nearest
  paper; a swimlane or `container=1` a frame round what it holds, a group nothing; an edge
  between two boxes a connection (label, its edge labels, nearest colour, dashes, way round). Kept
  as drawn (J181): a stencil of a library we have no shape for (AWS, Azure, Cisco: a plain outline
  in its colours with its label, never draw.io's own stencil, per the decision on its libraries
  above), an image (its `data:` picture only; one it links to is an outline and never fetched),
  an edge that joins no two boxes. Left out: hidden cells, edges with nothing to draw.
  Since 2026-12-18, after a probe of every file of jgraph/drawio-diagrams and
  SAP/architecture-center: a container holding nothing is a box of its shape (org-chart nodes,
  lifelines; an empty lane a plain box, as a view's frame is built round cards); a container
  without children holds the shapes of its parent that lie inside it, the smallest one wins; a
  UML class or ER table drawn as a stack of rows (`stackLayout`, `tableLayout`) is one box, a
  class with its attributes and operations or a table with its columns and keys, and an edge to
  a row ends on it; an edge to a frame is kept as drawn and counted. Labels: our own table of
  HTML's named characters (`diagram/htmlEntities.ts`, no DOM in a worker), `<br>` with
  attributes and block tags as breaks, placeholders (`%name%`) from the cell's data, its
  parents' and the file's, a group's label a text where draw.io puts it. The first page that has
  something is read; a `.drawio.svg` from its `content` attribute; a `.drawio.png` from its bytes
  (`drawioOfPng` in `diagram/drawioPng.ts`: `tEXt mxfile`, or `zTXt mxGraphModel` packed; told
  a PNG by its first bytes in `drawioFileText`), its diagram to the draw.io worker, a PNG without
  one refused at the field; the agent's `import_diagram` takes text only. A dash no longer than 1.5 line widths is dotted. Counted: pictures
  given by address, lines without an arrowhead, outline and text colours, dashed outlines,
  rotations, gradients.
- Kept as drawn from Miro (J67, J181, 2026-12-17): where a paste or the token says where an
  item lies, a shape or stencil whose name we have no shape for (not a plain rectangle) and an
  image, document, embed or link preview, joined or not, come in as an outline of their size in
  their fill with their text (Miro gives no figure of theirs; an image's address is never
  fetched). Such a box holds nothing and takes no sticky note.
- Imports true to their input (J185, 2026-12-18): every import keeps what its file says where
  Drillgram has a place for it, and says, counted, what it does not keep: never dropped without a
  word. A text's reader gives a `TextRead` (`diagram/importReport.ts`: the diagram and `left`, each
  thing left out in words, "2 click actions"); `textReportText` makes the report "3 boxes and 2
  connections came in, laid out by Drillgram. Left out: …", which the dialog "Imported from …"
  (`ImportMenu.vue`, as for a drawing) and the answer of `import_diagram` give alike
  (`readDiagramText` in `lib/pastedKind.ts` picks the reader and names the language read). A
  Docker Compose file says nothing. Colours a file names (CSS names, `rgb()`) are read through
  `colourAsHex` (`diagram/cssColours.ts`) by `nearestFillColour` and `nearestLineColour`; a fill
  of little strength is grey, as for a drawing, unless it is a pale tint (HSL saturation at
  least 0.5, `max - min` at least 0.04): sky-100 is blue, slate-200 grey, near-white none.
  - Mermaid flowchart (`readFlowchart`): fills from `style`, classes and `classDef default`;
    `-.->` dotted, a `linkStyle` with `stroke-dasharray` dashed; the front matter's title
    (`mermaidFrontMatter.ts`). Subgraphs stay boxes with their nodes inside (J15). Left out,
    counted: other directions, thick arrows, ends other than one arrowhead, arrows to the node
    they leave or drawn again (a dashed or coloured second one is a second connection), links and
    subgraphs that only lay out, styles of outlines and text, icons, pictures, animations and
    curves, click actions, the accessible title and description, front matter settings.
  - Mermaid class diagram (`readMermaidClass`): a namespace is a frame of the view round its
    classes, a note on its own a sticky note (`note for X` stays X's description, as the export
    writes it), fills from `style`, `classDef`, `cssClass`, `:::`. State diagram
    (`readMermaidState`): a note is a sticky note stuck on its state, in its state and region;
    fills as for classes. Sequence diagram (`readMermaidSequence`): notes, boxes, `rect`,
    `autonumber`, activations of its own and menus are counted, Drillgram's interaction has no
    place for them.
  - Since a probe of some 2,000 real Mermaid texts (mermaid's docs and e2e files, projects'
    architecture docs), Mermaid is read as Mermaid reads it (`diagram/mermaidText.ts`, shared by
    its readers): directives `%%{…}%%` on one line or several are taken out and counted ("1
    setting of Mermaid's"); a label loses its HTML tags, Markdown and entity codes (`#quot;`,
    `#9829;`), a `<br>` is a new line (a space in a transition's label, which holds no line
    break). Flowchart: `;` ends a statement; quoted labels, `@{…}` and chains may span lines; an
    arrow ends an id (`a-b-->c`); a node stands in the first subgraph that closes and mentions it
    (Mermaid's `makeUniq`); `flowchart-elk`, curves of `linkStyle … interpolate`, Font Awesome
    icons and unknown `@{ shape }` names are counted. Class: names in backticks, with dashes or
    any letters; lollipops and the other end of a two-headed arrow are counted; every note kept.
    State: ids with digits or dashes, `[[choice]]`, a description on a `state` line, a brace on the
    next line; clicks counted. Sequence: `<<->>`, crosses, open and dotted asynchronous arrows
    counted; participant types give our shapes (database, queue, collections) or are counted. The
    paste tells a text's kind after its fence, front matter and directives (`mermaidKind`); kinds
    not read yet (pie, journey, gitGraph, …) are refused in words, an empty text as empty. The
    report separates what was left out with semicolons when an item holds a comma (`listed`).
    A state diagram's statements may be split by `;` (`mermaidStatements`: not in quotes or an
    entity code; a style, class, click and direction run to their line's end); a class diagram
    may have a `%%` comment after a statement; a sequence diagram's central connections
    (`A()->>B`) read as plain messages, each `()` counted, and an alias in quotes is the name
    without them. In Mermaid C4, `\"` in a quoted text is a quote; the export writes a trailing
    `\` as `#92;` so its round trip holds.
  - Mermaid C4 (`readMermaidC4`, `diagram/mermaidC4Read.ts`): as anyone writes it, every element
    macro (Db a cylinder, Queue a queue, `_Ext`), named arguments, every `Rel` variant (`Rel_Back`
    reversed, `RelIndex` numbered in its label), `C4Dynamic` read as the diagram of its parts. The
    first System_ or Container_Boundary standing on the diagram itself, holding no other boundary
    or one such (J96), is the boundary; every other boundary a frame of the view. Styles and tags
    give fills, the octagon, line colours and dashes. It decodes only what Mermaid's C4 renderer
    does (`<br>`, entity codes; Markdown and tags stay), and the C4 export escapes a `#` or `&`
    that would start an entity code and the `<` of a `<br>`, so what it writes reads back as it
    was. `mermaidFormat.parse` stays the strict reader
    of the export's round trip; what the export writes reads the same through both. A deployment
    diagram's boundaries are counted: they stand in nodes too, where the import draws no frames.
  - D2 (`readD2`, entry `@drillgram/model/d2-read`, loaded at the first import of D2 by
    `loadD2Reader` in `lib/pastedKind.ts`, as it is some 64 KB): a file whose `vars` say the C4
    level (our export) goes through `d2Format.parse` and comes back exactly; anything else, or one
    of ours edited by hand, through our own parser of D2's language (`diagram/d2Read.ts`, no
    dependency): keys, maps, paths, connections and references to them, `null`, `vars`, D2's
    classes, globs and block strings. Nested keys are boxes `inside` their container; D2's shapes
    map to ours, `sql_table` a table with columns, `class` a UML class; fills, line colours and
    dashes (1–2 dotted, 3 or more dashed) are kept, a border colour never becomes a fill. A
    `sequence_diagram` that is the whole file is an interaction, elsewhere boxes and connections.
    Only the root board is read; the rest is counted.
    Since a probe of 509 real files checked against D2's compiler (v0.11.0 and master 272597b):
    master's syntax too: `layout` (`sequence` a sequence diagram, others counted; a box where it
    names no layout, as in v0.11), `shape: sequence-diagram`, the hyphenated `sql-table`,
    `stored-data`, `primary-key`, `foreign-key`, keywords in any case. Views made with `suspend`
    and `unsuspend` (d2lang.com's C4 pages) show what D2 shows; glob filters read `src`, `dst`,
    `level`, `connected`, `leaf`, a class among a box's classes and plain keys. A glob reaches
    later boxes only while its block is read, as in D2; `**` at a connection's end reaches only
    boxes with nothing inside; `***` is read as `**`. Grid-map names are boxes; a class can be
    built over a dotted path or given by a glob; a map variable alone as a value is a spread;
    vars go into block strings; escapes in unquoted text are decoded; a markdown box is named by
    its first heading. Counted: annotations, other layouts, ELK layer constraints. D2 master's
    connections whose end is a connection (`(a -> b)[0] -> c`) are read and counted
    ("connections to connections"), as Drillgram has none; the box at the other end is kept, and,
    as in D2, the connection named is found once the whole board is read. A label or arrowhead as
    an end is refused, as D2 refuses it. All 509 files of the probe now read.
  - Miro PDF, since three real exports were tried (2026-12-18; drawn by Chrome, Skia/PDF): a fill
    of dashes is one dashed line, an open V an arrowhead, a dash judged by its line's own width;
    text items are ends of lines, so mind maps and text connectors come in as connections (one
    export: 0 connections before, 125 after). Still kept as drawn: lines between texts inside a
    box (they are its description). Fills are read without their transparency.
  - Miro PDF (`miroPdfRead`): each box where the page draws it and as large (`Diagram.layout`, the
    pages one under the other), a shape of ours with its fill, a connection with its colour and
    dashes (`DrawnPath.dash`, read by `lib/pdfDrawing.ts`; a dash no longer than 1.5 line widths is
    dotted). Kept as drawn (J181): an outline none of ours matches, a line joining no two boxes, a
    scribble on a plain box, a small figure in no box, each in the frame it lies in. Counted: lines
    of no length, outlines of frames we have no shape for. Checked on real exports since: see above.
  - XMI of another tool (`readXmiLooks` in `uml/xmiReadLayout.ts`): Enterprise Architect's fills
    (`BCol` on the diagram, else the element's `BackColor`; a decimal number, red lowest, -1 its
    default) and line colours (the link's `Color`, else the connector's `linecolor`); a comment a
    diagram shows (EA, UMLDI) is a sticky note there, stuck on what it annotates. Border and text
    colours, line widths, UMLDI's fonts and comments on no diagram are counted in the report.
    MagicDraw's own looks are not read (undocumented). EA's link `Color` is known from a forum
    post only.
    Since a probe of real files (Eclipse UML2 and Papyrus, EA, Visual Paradigm, StarUML, fUML's
    copy of OMG's UML.xmi): a child without `xmi:type` takes its property's metaclass
    (`PROPERTY_TYPES` in `xmiDom.ts`); EA's and Visual Paradigm's messages are found through
    `sendEvent`/`receiveEvent`, whatever the occurrence is called, and the report says how many
    messages came; UML 2.0's `ownedMember`, `structuredNode` and `ownedReception` are read; EA's
    `<provided>`/`<required>` fill the component's interfaces; an id given twice is made unique and
    counted; boxes inside a package come in where the file draws them (`XmiRead.inside`,
    `placesInside` in `lib/drawnPlaces.ts`, shared with draw.io). Counted: a profile's contents
    besides stereotypes, receptions, structured nodes, EA's found and lost message ends. XMI 1.x
    is refused in plain words. Reading time grows with the file, not its square (4,000 classes
    and 8,000 relationships: 11 s to 0.2 s). A file that is a `uml:Profile` (OMG's SysML.xmi,
    Eclipse's profiles) is read as its model: a Profile box with its packages and stereotypes, a
    Metaclass box for each metaclass extended, an Extension line each; the rest counted. XMI 1.x
    inside a project file (ArgoUML) is named as XMI 1.x. `parseXml` reads the entities a file
    declares in its DOCTYPE and refuses self-reference, markup, outside entities and more than
    10M characters (a billion laughs); a web page given in place of the file is said to be one
    (the "char '&'" of OMG's files was omg.org's challenge page, not the file). OCL named with its
    version (`OCL2.0`) is OCL. EA's `BCol`, `LCol`, `BackColor`, `linecolor` and link `Color`
    (decimal BGR, -1 its default) were checked against 26 real exports.
  - PlantUML (J187, `readPlantUml`, entry `@drillgram/model/plantuml`, read in
    `workers/plantuml.worker.ts` through `lib/plantumlImport.ts`): UML of any tool, the kind told
    as PlantUML tells it, by trying each in its order and taking the first that reads every line
    (sequence, class with objects and packages, state, use case/component/deployment, activity in
    its new syntax, timing); one reader per kind in `uml/plantumlRead<Kind>.ts`, what they share in
    `uml/plantumlReadLines.ts` (comments, the preprocessor, skinparams and styles, counted).
    `#colour` fills (nearest), coloured, dashed and dotted lines, notes as sticky notes, packages
    as boxes holding what is in them, an activity's lanes and partitions as frames. A sequence
    diagram is an interaction of its own, as for Mermaid. Refused in words: C4-PlantUML (its
    `!include` or macros), the old activity syntax, diagrams that are no UML (`@startmindmap`).
    Text starting `@startuml` is read as PlantUML whatever format was chosen (`isPlantUmlText`);
    `readDiagramText` refuses it so nothing reads it as another language.
    Since a probe of 872 real inputs (GitHub projects, real-world-plantuml.com, plantuml.com):
    elements are known by alias or declared name, by shown name only when that name is unique;
    class names are scoped by package; nothing is nested in itself (kept where it stood first,
    counted). Creole and HTML markup is taken out of every text in one helper (`plainText` in
    `uml/plantumlReadParts.ts`); sprites, icons and web links counted. The preprocessor expands
    macros with arguments and `!procedure`s (up to 20,000 called lines), joins lines ending in
    `\`, skips `<style>` blocks, `$tags` and text before `@startuml`; further `@startuml`
    diagrams of a file are counted. Arrows are read before declarations, so a thing named like a
    keyword is joined. The report counts only what is left out or drawn differently. Refused
    too: the standard library's other macros (Archimate, AWS), in their own words; where every
    kind stops on one line the error names none. Activity: a `goto` back to a `label` set above it is
    a control flow to the step after the label; one to a label further down or never set draws
    nothing, as in PlantUML's picture: the flow goes on, the goto counted (a goto to no step too); `- Action` and `* Action` lines are actions in a row, a `*` list's deeper
    levels counted. State: composites scope names as PlantUML does (`Oven.Cold` is Oven's own; a
    bare name resolves in its own composite first; declared again elsewhere it is the state
    already made). Sequence: `return` with no activation open turns back the last message; with
    nothing before it, refused ("Nowhere to return to").
- Large imports (2026-12-16): what lies in what, and what an arrow's end is near, is found by
  cells of the plane (`Grid` in `excalidraw.ts`), the cards an import places are placed in one
  pass (`placeEach`, `PlacedCards` in `workspace.ts`), the spread of a file's places is checked
  by a sweep (`lib/laidOut.ts`) and the cards' texts are measured 50 at a time with the page let
  go between (`sizedByFile`). Measured in Node on a drawing of 20,000 elements (6,000 boxes, 5,900
  arrows, 700 frames): reading 6.9 s to 0.12 s, `importDiagram` 10.5 s to 0.14 s. Each is
  checked against the pair-by-pair way it replaced (property tests). In Chromium the import's
  own work is 0.1 to 0.2 s on the page's thread even for 770 boxes. Laying the lines took far
  longer (2.3 s for 620 boxes and 20 lines in 7 frames, 43 s for 770 boxes and 230 lines in 190
  frames) and held the page until it went to a worker (below).
- The lines of a big diagram are laid in a worker (2026-12-16): `lineWork` and `frameLineWork`
  in `DiagramEditor.vue` work out on the page what the lines are laid for (cards, names of
  frames, and the frames whose lines the labels keep off: each frame once, with per line the few
  that hold both its ends, `framesOff`; written out per line they were 12 MB at 1,000 cards in 53
  frames and 320 MB at 5,000, and handing them to the worker held the page 0.2 and 6.7 s). Where cards (names counted) times connections is at most
  `ON_PAGE` (1,000, about 40 ms; `lib/lineRouter.ts`) they are laid there at once, as before, in
  step with a dragged card. A bigger diagram goes to `routeInBackground` (in
  `useLayoutEngine.ts`, beside `arrangeInBackground`), which sends it to
  `workers/route.worker.ts` (`routeWithClearLabels` on an engine of its own, started from a
  copy of the file the page fetched, `layoutEngineBytes`, so it fetches none). One stream of asks per
  kind ('lines', 'frame'), one ask out at a time; of those waiting only the newest is sent, and
  a worker still busy after 300 ms while a newer ask waits is stopped and a new one started.
  Every change of the workspace works out anew what the lines are laid for, yet most (a name, a
  description) change nothing in it: an ask equal to one of the last two answered has its answer
  at once, one equal to the ask in work waits for it (`routerThrough`, `sameData`). What waits
  for the lines is `composables/useLaying.ts`. A font that comes and changes no label's width
  works nothing out again (`components/canvas/labelSize.ts`): the lines were laid twice as a
  diagram opened.
  Meanwhile the canvas says the lines are being laid (`aria-busy`, J25; not on each line: Vue
  Flow draws a change of an edge a tick later, by when a fast answer has come), and of the
  routes the worker laid only those that still join their cards where they stand count
  (`routing`): an old one, or one of another diagram, moves no fit and no frame (J3). A line
  without one runs with one bend (`elbow`). The core lays the same lines for a client with no engine
  of its own (`linesAsked`, `lines_laid`, and the SVG of a session opened with `lines`; docs/agents/core.md); the iPad's
  app does not ask it yet, and has one bend at most. The bar over a selected card takes its first place
  only once they are laid: it keeps clear of the labels of the card's lines, which move when
  they come (the tour's example has 22 cards and 30 lines: its card moved once shown, J63).
  While the lines of a large diagram are in work, those in sight are laid ahead (2026-12-23,
  `composables/useLinesInSight.ts`, `lib/linesInSight.ts`): the cards in sight and 400 px around it
  and the lines between two of them, in a worker of their own ('sight'), so the whole does not wait;
  one such ask at a time, for what is in sight as it is made. Only where cards times connections
  are more than 60,000 (`WHOLE_AT_ONCE`: to there all are laid within 0.2 s) and the part is at
  most half of that. They are only drawn (`drawnRoutes`): a fit, the frames and an export go by
  `routes`, which has them once all are laid, and `aria-busy` stays until then. A line drawn from
  an earlier answer, or laid ahead, stays as it is until the whole is there. Then some move, as the
  lines from out of sight have their say: by more than 25 px of the screen 0 to 2 of 100 on it where
  most lines join neighbours, 2 to 10 where many cross the diagram, and up to 21 of 100 a little.
  Before, 9 to 20 of the latter moved, from straight through the cards. A label moves with its line
  and now and then alone: 0 to 4 of 100 by more than 25 px where most join neighbours, 3 to 16
  where many cross (measured on 800 to 1,000 cards, 2026-12-23).
  Still on the page: the lines inside a frame that "Arrange" lays once (`linesInsideAt`).
  Measured in Chromium on imported drawings, the longest the page was held: 770 boxes, 230 lines
  in 190 frames 44 s to 2.5 s; 620 boxes 4.7 s to 2.0 s; 1,500 boxes and 1,460 lines 7.5 s to
  5.4 s, on the canvas of that time, Vue Flow, which had to take in the cards; the rest was the focus going back when a
  dialog closes. The fit to the view did too (`readablePart`: 1.4 s for 1,000 cards, 5.9 s for
  5,000, twice at a fit with labels): since 2026-12-23 it passes over the views that cannot be
  the best and looks for the part that reads once (0.1 and 0.2 s, on a busy machine as before).
- How an import keeps the original's look (2026-12-16): a reader that knows where its boxes
  lie puts them in `Diagram.layout` (Excalidraw, Miro); `bringDiagram` then places the cards
  there (`lib/drawnPlaces.ts`), unless the caller places them itself (XMI, SysML); a sticky note
  the file places goes there too. A card keeps
  the file's size wherever its text shows whole in it (`cardFits`), else grows to what its text
  needs: XMI's small boxes too. Mermaid and D2 say no places: they are still arranged; a fill
  they say (`style … fill`, `style.fill`) is not read yet.
- Server (`apps/server`, 2026-11-26): Go with Fiber and PostgreSQL. Users (made by an admin, the
  first start makes the admin), sign-in four ways (password, single sign-on through OpenID
  Connect, the header of a proxy, a signed token in a header: the last two as Grafana does it),
  several workspaces for a user, each with members (owner, editor, viewer) and a change log
  that is the truth about it. See `architecture.md` ("Server") and `operations.md`
  ("The server").
- With a server the app needs a signed-in user (owner's call, 2026-11-26). Sign in and out (J57): a page for it, with the password form, a button for
  single sign-on where the server has it, and the reason when a sign-in was refused; an address
  asked for while signed out is where the browser is after the sign-in. The account menu in the
  top bar names the user, changes their password and signs them out.
- Workspaces (J58): the top bar names the open workspace and leads to the others, to a new one,
  to a star (a favourite, J132) and for its owner to another name or to deleting it, which leads
  to Home. The address names the workspace (`/w/<id>`, a view of it `/w/<id>/view/<view>`). "Share"
  in the File menu is the workspace's members (J134).
- Home (J132, owner's call 2026-12-09, #84): the app's own address is a page with a sidebar
  (`pages/HomePage.vue`, `components/home/`): the app's name, "New workspace", the sections Home
  (`/`), Favourites (`/favourites`), Browse (`/browse`) and Search (`/search`), at its foot the
  account or, without a server, "About this site"; on a phone (below 640 px) it folds to "Menu".
  Home has a search field, "Start something new" (a blank workspace, "Untitled", made at once
  without a question, and the examples of J90, each in a workspace of its own; a grid of tiles
  with pictures of the examples' diagrams, J160), "Courses" (`HomeCourses.vue`, each course with
  where the learner is and its progress, J159) and "Recent" (the
  12 opened last, those never opened after them, the newest first): name, when it was last
  opened in words ("Opened 5 minutes ago"), with a server its owner, and a star. Browse lists
  them all, sorted by last opened, name or when made, filtered by owner with a server, as a list
  or a grid (kept in the browser, `drillgram.home.layout`). Search finds any part of a name as
  one types, without case or accents. The lists are pure functions in `lib/homeLists.ts`. When
  each user last opened a workspace and whether they starred it is their own, on the server
  (`workspace_marks`, `POST /api/workspaces/<id>/opened`, `PUT …/starred`, both in the list of
  `GET /api/workspaces` with the time it was made and its owner), and without one in the
  browser's database (`browserServer.ts`) or the browser's notes of a folder (`folderServer.ts`,
  never the files), played alike from `testdata/home.json`. The editor's sign and name in the
  top bar lead back to Home ("Home"). A new user lands on Home with "My workspace" first under
  "Recent"; one press opens it, and the tour (J63) welcomes them there. With a server
  the sidebar lists the user's spaces too (J133).
- Spaces (J133, owner's call 2026-12-09, #85; with a server only, the app without one shows
  none): a team's workspaces under one name. A space has a name and members, each owner, editor
  or viewer; who makes it owns it. The sidebar of Home lists "Your spaces" (the first five by
  name, then "Show all", `/spaces`) with "New space" (`SidebarSpaces.vue`, `useSpaces.ts`). A
  space's page (`/spaces/<id>`, `components/spaces/SpaceSection.vue`) lists its workspaces as
  Browse does and its members (`MemberList.vue`, which "Share" uses too); an editor or owner of
  it makes a workspace there ("New workspace" on the page), its owner adds and takes out members,
  changes their role, renames the space and deletes it (its workspaces stay, in no space, and the
  dialog says so). A workspace is in one space or none: its owner moves it with "Move to space…"
  in the workspace menu or on a row of Browse (`MoveToSpaceDialog.vue`), into a space they are
  an editor or owner of. A member of a space opens each workspace in it with their role in the
  space, unless the workspace gives them more as a member of its own; the space never lowers a
  role, and leaving it ends that access at once, out of the open workspace too. Browse filters
  by space and has a column "Space"; "Share" says when the members of a space may open the
  workspace too. How it is built: `architecture.md` ("Server").
- Users (J59): an admin has a page for them (`/users`): make one, make one an admin, disable
  and enable. Nobody is deleted.
- The workspace is the server's log (J60): the editor reads it when a workspace opens and
  writes every change to it, also undo, redo and the place on the timeline. A change shows at
  once and is written after; what is not written yet waits in the browser and survives a
  reload. A change made in a browser that has not seen what another one did is not kept: the
  workspace is shown as the server has it and a card names each such change (`lib/unsent.ts`). Who else has the workspace open
  sees each change as it is made (J134).
- What a browser kept before (J61): the one workspace the app used to keep in the browser can
  be brought into an empty workspace of the server, with its change log, once.
- Without a server (J62; owner's call, 2026-11-26, which takes back "no mode without a
  server" of the same day): `build:browser` builds the same app to run in the browser alone,
  as files for a static host. Nobody signs in; where the account menu is, "About this site" says that
  the diagrams are kept in this browser and leads to the imprint and the privacy policy
  (`apps/web/imprint.html`, `privacy.html`: of who runs the site, in this build alone; the
  postal address and the e-mail address are still to be filled in, and the pages say so). Workspaces and their change logs are in the browser's
  IndexedDB, behind the same API the server answers (`lib/browserServer.ts`), so the editor,
  several workspaces, the history and the two-tabs rule of J60 work as with a server. Not
  there: users, the same diagrams on a second device by themselves (a workspace goes there as
  a file, J64, or is kept on GitHub or GitLab, below). `mise run cloudflare` puts the build on
  Cloudflare (Workers static assets, the free plan; `operations.md`, "Without a server").
- An agent without an open tab, on a server (J201; the owner's call, December 2026): a person makes an access token under "Account",
  with an end, and gives it to an MCP client. The agent finds a workspace by its name or a pasted link and reads its diagrams with
  that person's rights, whoever has it open. With a token made for it, it changes them too: in the history as the person's, by an agent, live in open tabs, and
  undone by the person as any change, by the agent only where it is its own. It exports them as SVG and as PNG too, which the server paints. An agent, with a tab or without, can
  look at a part of a diagram close up: around boxes it names, or an area in the pixels `read_diagram` says the boxes' places and sizes in. People an MCP portal names without such a token still need a tab
  ([server](../docs/agents/server.md), "An agent without a tab"). The Cloudflare build keeps the tab.
- Kept on GitHub or GitLab without a server (J200; the owner's call, 2026-12-28: straight from the browser, no relay): a
  workspace and one file of a repository are kept the same through the hosts' REST APIs, with a token that stays in the
  browser. Changes go out half a minute after the last one, what others commit comes in every five minutes and shows in
  the open workspace, and what does not fit is told once, on a card, with the workspace as it was. "Sync with git…"
  in the File menu asks for the address and the token in one step ([git](../docs/agents/git.md), "Without a server").
- A tour on the first visit (J63, 2026-11-26; five steps since #92, 2026-12-12): on a workspace
  nothing was ever done in, in a browser the tour was never shown to, a card welcomes and offers a
  tour (a new user lands on Home first, J132, and meets it in the workspace they open from there);
  "Take the tour" on an empty workspace and in "More" offers it again, on any workspace. "Start the
  tour" makes a workspace "Bookshop example" (`useWorkspaces().create`, an ordinary workspace of the
  user's, with a server and without one), opens it and loads the example there: the user's own
  workspace is never changed. Five steps follow, each with a frame of light around the part of the
  editor it is about (`TourGuide.vue` in `DiagramEditor.vue`) and at most about 40 words: open
  "Web Shop", what is inside it, back by the breadcrumb, add a shape, connect "Customer" to "Web
  Shop". The page under it stays the app: four steps ask for something, and the tour goes on when
  it was done, or with "Next". The first step lights the box and the bar over it together, so the
  card stands clear of both; on a screen wider than a phone it brings "Web Shop" near with the
  cards around it (`near.wide`, at most zoom 0.85, under the 0.9 where the bar says "Open"), not
  the whole landscape of 22 cards (J157). The step on connecting brings both cards near on every screen
  (`near.everywhere`), selects "Customer" and grows its handle to 16 px of the screen at the least
  (`handle`: the class `tour-handle` on the page, `main.css`). Where the canvas is worked on, the
  card goes to the far corner (`away`). The last card offers "Start your own diagram", which opens
  the workspace the tour began in and takes the example's away, "Keep the example", which ends the
  tour there, and "Take a course" (the courses of "Courses"). The editor is made anew for each workspace, so what the tour is at (its
  step, the workspace it began in, the example's) is kept for the tab (`tour/run.ts`,
  `sessionStorage`): the tour goes on in the example's workspace, and after a reload, and only
  there. The steps, what each points at (CSS selectors, mostly a button's `aria-label`) and how it
  knows that it was answered are `src/tour/steps.ts`; `useSpotlight`
  (`composables/useSpotlight.ts`, `spotlight/place.ts`), which a lesson's "Show me" shares, draws
  the light and puts the card beside its target. A part of the target laid out but hidden is on its
  way to its place (the bar over the selected card, its first frames): the light leaves it out and
  the card waits for it, so the card never moves once it shows (`onItsWay`, #92; a quick "Next"
  landed in the card's text as it moved). That the tour was begun or skipped is kept in the
  browser (`drillgram.tour`, `tour/seen.ts`). A guest in somebody else's workspace and the viewer
  are offered no tour: it needs a workspace of one's own. What the tour had before (views, flows,
  the history, Arrange, the File menu, themes, working together, agents) is left to where it is
  used: a new feature gets no step.
- Tutorials (J118, J119, 2026-12-05; Tutorial 2/11): courses taken in the editor itself.
  "Courses" (More beside the tour since J168, the empty canvas, the tour's last card; the workspace menu from J162 to J168, "Learn" before) opens the catalogue
  (`components/tutorial/TutorialCatalogue.vue`, `tutorials/catalogue.ts`): each course with
  Start or Resume and its About card. A course opens in a new workspace named after it
  (`withLog`, its first entry the course's first checkpoint), so the learner's diagrams are
  never touched and the tour stays away. Its lesson (`components/tutorial/LessonPanel.vue`,
  what it says in `session/lessonShown.ts`, logic in `composables/useLesson.ts`, the parts of a course in workspaces of their own in `session/lessonParts.ts`) is a column beside the canvas, 352px, not over it: the
  canvas gives it room and its key, bar, zoom and "Fit" keep to its edge; it folds to a rail
  ("4/8 · 2/4"). Below 640px (`useNarrow`, a phone) it is a sheet under the canvas, resting at
  the step's line and checks, pulled up for the whole step over the canvas (a negative top margin
  as high as it grew: the canvas keeps its size, its cards and controls stay where they were,
  #62; "Show me" lets it rest first), resting again when a panel opens in
  the canvas's corner (`panelOpen`; #57: the floating toolbar lay over the hints; the hints panel
  has a "Close" of its own, as it covers its count there); tablets, in either orientation, have
  the column. A step: its text (Markdown, the touch text on a touch screen); a block of code in it
  has a button "Copy" in its corner (`lib/copyCode.ts`, `components/CodeCopy.vue`; #57, for the
  Compose file to paste into "Compare with Docker Compose"), a live checklist
  run 150 ms after a change (an open check says why; a passed one is an ink tick, no hue),
  hints one at a time, "Show me" (the registry `SHOW_ME` in `tutorials/anchors.ts`), "Do it
  for me" (one `changesApplied`, one undo), Back and Next. The gate is soft: Next asks while a
  check is open. A module ends with "What to remember". Quizzes (`LessonQuiz.vue`, `session/quizShown.ts`): choose,
  sort (dragged with the pointer, or a tap on the card and one on its group), order (move
  up and down), and pick on the canvas (a pick mode in the editor: the card under the pointer
  outlined, a press answers, Escape stops). The header opens the outline, with a jump to any
  module (`checkpointLoaded`, asked first, one undo). Progress is in this browser only
  (`tutorials/bookmark.ts`, `drillgram.tutorials`): the step, the steps finished, the faults of
  fix steps put in place, the quiz answers, the module jumped to last (`loaded`); a reload opens
  the course at the first step not done from the module jumped to last on (`resumeAt` in the
  model; the bookmark says which module that is, as a jump that changed nothing is not in the
  log, else the log: `loadedIn`), or from the module Back went to before it. So a reload keeps a
  jump, the learner's or an agent's, and Back and the outline still reach the modules before it.
  Leaving the course's workspace leaves the lesson behind; "Courses" offers Resume. The checks get `nav` (the view, the breadcrumb, the panel open
  beside the canvas, the perspective, the colour-vision preview of the menu "More") and the key's entries of the canvas; "Do it for me" may open a view or a panel, or set the preview.
  A module can be done in a workspace of its own (`fresh`; the C4 course's last, the learner's
  own system; Tutorial 10/11): "Next" into it or a jump to it makes a new workspace with the
  module's start and moves the lesson there, and the course's workspace keeps its diagram. The
  lesson resumes in the part of the course its workspace is for; Back from its start goes, said
  first, to the module before in the course's workspace.
  An agent paired with the workspace (J7; Tutorial 3/11, `lib/agentTutorials.ts`) works on the
  same lesson: `list_tutorials`, `start_tutorial` (in an empty workspace only: a course's own
  workspace would end the pairing), `tutorial_status` (the step, its text and hints, each check
  with why it fails; of a quiz the question and options, never the answer), `check_tutorial_step`,
  `solve_tutorial_step` ("Do it for me", one change) and `load_tutorial_checkpoint` (the jump).
  What it does ticks in the lesson, and the bookmark is one. Answering a quiz is no tool.
  "Next" into a new module closes the panel open beside the canvas and drops the perspective
  (`closePanel` of `useLesson`, the editor's `lessonFreshModule`): a module begins with none, as
  the course is played (`walkCourse`), so the decisions a step of the module before opened, or
  its owner perspective, do not stay on.
  After the learner's play-through (#57, 2026-12-05): a step whose checks all passed stays done
  and ticked (undoing a one-time action as the text asks does not un-tick it; an undo back
  before that moment does); a fix step's faults are put in place however the step is reached,
  and their view opens and the diagram is fitted; progress (the outline, `tutorial_status`) is
  the same whichever workspace of the course is open: steps of another part count by what the
  bookmark kept (`stepDoneIn`, `keptPart` when a part's workspace is left). The bookmark knows
  each part's workspace (`parts`): a jump from "The C4 model: your system" to an earlier module goes to the
  course's workspace (`jump` in the bookmark, loaded when the lesson opens there), a jump to the
  learner's own module opens their workspace again as it is, and starting or entering a part
  takes up a workspace of that name the course made before (in another browser) instead of a
  second one. A jump forgets the quiz answers of the steps to be done again (`forgetFrom`).
  "Finish" shows "Course done" (steps done of all, Review the course, Close). While every step
  is done the catalogue then says "Course done" and offers "Review", which opens the lesson with
  its outline; once a jump back made steps to do again (or the course was finished with steps
  left) it says "Finished" and offers "Resume" at the first step not done, with "Review" beside
  it (#64; the bookmark's `done` is finished once, `complete` every step done as the lesson saw
  it last). A quiz answered right counts as done from another part's workspace too, where the
  boxes a pick chose are not (`keptPart` keeps it as finished). Back on the first step of a part
  done in a workspace of its own says first that it opens the course's workspace, then opens it
  as it was left, at the last step of the module before (#62). The panel a step works in (the
  one its "Do it for me" opens, the decisions say) closes on the next step unless that step
  works in it too (#62). A wrong answer to a choice with one right answer says "Choose another
  answer.". On a
  phone a new step lets the sheet rest again, and a read step or a quiz shows its text and
  question at rest; a question to choose from (not one picked on the canvas) rests over the
  canvas as high as it needs, scrolled to its question, every option in sight (#62); a text without a `touch` one taps instead of pressing (`forTouch`). The
  header keeps the step's count whole. A choice says "Choose one." or "Choose every answer that
  fits.", a wrong one how many right answers are missing, a pick of several "1 of 2 found".
  For a coaching agent `tutorial_status` adds `answers` (one or several), `misplaced` (cards of
  a sort in a wrong group, never their group) and a pick's `found` of `of`; a check names every
  fault it finds; `load_tutorial_checkpoint` in a workspace of the learner's own diagram is
  refused without `overwrite: true`.
- The C4 course (J120, 2026-12-05; Tutorial 6/11 to 11/11): "Courses" offers it, loaded only when
  it starts (`tutorials/c4/`, `c4Tutorial`). 17 modules, 0 to 16 (the panel counts from 1),
  about 120 steps and three hours, on Bike Share, a made-up city bike-sharing company with
  no name, and its Ride Platform: why diagrams confuse, the vocabulary, system context, boxes
  and arrows, containers, what makes one container, components, code, a flow, deployment, the
  landscape, teams and queues, notation, working at scale, a review of "Scooter Share", and
  the learner's own system in a workspace of its own ("The C4 model: your system"). Modules 0 to 4 turn a
  plain sketch into C4 without drawing it again (Change kind, Move into). Every module ends at
  a stored checkpoint (`checkpoints.json`, written by the integrity test), so a jump and "Do it
  for me" agree. The opened Cloud Region's nodes stand in three columns: shown whole beside the
  lesson it fits at about 0.39 on a 1280×720 laptop and 0.4 on a tablet upright with the key
  folded, where its cards' names are 12 px (#60, #66); with the key unfolded on the tablet 0.3.
  The About card says the course adapts c4model.com (Simon Brown, CC BY 4.0),
  with the changes made, and names every other source a lesson credits; the text, the faults
  and the examples are ours, checked with `bin/overlap-check` against reference texts kept off
  the repository.
- Working together by account (J134, #86, 2026-12-09; with a server): opening a workspace puts
  one in it with everybody else who has it open, at once, by the names of their accounts: no
  link, no name to type, no host. "Share" in the File menu is the workspace's members: its owner
  finds a user by name or address (`/api/people`), gives a role (owner, editor, viewer), changes
  it or takes them out; the others see the list. A viewer sees everything live and moves a
  pointer, and changes nothing: the editor is locked for good ("View only"), the server refuses
  their writes (403) and the others ignore a change from a seat the server named viewer. The
  server's room of the workspace (`/api/workspaces/<id>/live`) lets in its members only (else
  404), says who each one is (user, name, role, colour) and passes on the handshake of two
  browsers saying from whom; the browsers then talk directly (WebRTC), 7 each at most: who
  comes into a room of 8 or more, and two browsers without a direct way within 3 s (8 with a
  STUN server), talk through the room, plain over the server's TLS. Each browser writes its own
  changes to the log as its own user and sends them to the others at once; the room passes on
  what the log kept, so nobody misses one, and the log has the last word (a change it did not
  keep is dropped). Anybody may leave; the others go on. The page says once, on the first live
  session, that the others see one's name and can see one's IP address. An old `/s/<room>`
  address leads to the start. How it is built: `architecture.md` ("Working together"). A member
  of the workspace's space is in its room too, with their role there (J133). What the others
  have selected is marked on the cards, in their colour and with their name ("Selected by Ben:
  Web Shop"), on the diagram they have open; a viewer's too, as selecting changes nothing. It is
  each reader's own state: no log entry, no undo, no agent tool. Not in a session by a link (J19).
- Kept in a git repository as well (J199, 2026-12-28; with a server that has `DRILLGRAM_GIT_SECRET`): "Sync with
  git…" in the File menu. An owner gives the repository's SSH address, a branch and a file, lets the workspace's own
  key in at the host, compares the host's fingerprint and connects. From then on the whole log is a file there
  (`<name>.drillgram.json`): a change goes out as a commit some 30 seconds after the last one, at the latest after 5
  minutes, and what others commit to the file comes in, live, with "by git repository" in the history. What was changed
  on both sides is brought together; what does not fit is left out and told on a card, with the other side's copy to
  open as a workspace of its own. The card stays until it is closed in this browser, and the dialog lists the last
  ten. A failure is said in the dialog and at its entry ("Not synced", "Needs an owner"); a host that shows another
  key gets nothing until an owner accepts it. The workspace's name goes into the file, a name changed there does not
  come in. Members who are no owners see how it stands; a guest by a view link sees nothing of it. The repository
  gets the comments with their authors' names, which the dialog says before "Connect". Not an agent's tool. An app
  without a server shows the same dialog with a token in place of the key, once its browser answers for it
  ([git](../docs/agents/git.md)).
- Working together (J19, 2026-11-26; in the app without a server since #86): "Share" in the File menu
  shares the open workspace under a link (`/s/<room>`). Whoever opens it says their name and
  is then in the workspace with the one who shares: each sees the others' changes as they are
  made, who is there, and where their pointers are. The browser that shares is the server of
  its change log for the others, over a direct connection between the browsers (WebRTC), so
  the log stays the one truth and nothing of a diagram passes a server. The browsers find
  each other through a meeting point of the site: a Cloudflare Worker with a Durable Object
  per session (`worker/signalRoom.ts`), `signal.vite.ts` in the dev server, and the server
  itself, which keeps the same rooms (`/signal/<room>`, `internal/rooms`) though its own app now
  works together by account (J134). It
  hands out the servers a connection goes through: the Worker Cloudflare's STUN, TURN when it
  has a key (`operations.md`, "On Cloudflare"); the server none unless `DRILLGRAM_STUN_URL`
  names one (since 2026-12-01: nothing of a self-hosted deployment goes outside it), and no
  TURN. Two browsers that find no direct way
  within 8 seconds (3 without a STUN server; a strict firewall, WebRTC switched off), or whose direct way
  opened and brings no answer within 3 seconds, talk through that meeting point
  instead, which passes on what they encrypted with a key that only the link has, after its
  "#" (`src/collab/relay.ts`): free, where TURN needs a payment method. How it is built:
  `architecture.md` ("Working together"). The session lasts while the one who shares has the workspace open.
  What a guest did as the connection broke waits on their page, and "Try again" passes it on; what
  could not be kept is named.
  Not yet: two changes at the same moment (the later one is not kept), undo of one's own
  changes only, a session that outlives the tab of who shares (or, with a server, a restart
  of it: its rooms are in its memory).
- A workspace as a file (J64, 2026-11-26): "Export workspace" in the workspace menu saves
  the open workspace as `<name>.drillgram.json`, its name and its change log
  (`writeWorkspaceFile` in `@drillgram/model`, an entry a line; what a "cleared" wiped is
  left out): the server's log and after it the changes still on their way there
  (`WorkspaceLog.unwritten`, `fileOf` in `useWorkspaces.ts`), so a file asked for right after
  a change has it (a slow write once left an undo out, 2026-12-07). "Import workspace" makes a workspace of its own from such a file, beside those
  that are there, and opens it: as it was left, with its history (`fromFile` in
  `useWorkspaces.ts`: a new workspace, the entries appended in pieces the server takes, with
  ids of their own; nothing stays when the server does not take all). With and without a
  server alike, through the same API, so a workspace also goes from the one to the other. A file of
  version 2 opens as well (2026-12-28): the whole log of a workspace kept in step with others, in which a
  `leftOut` says that a change was left out. An export of such a log says version 2 too.
- On a phone (J65, 2026-11-26; project `phone` in Playwright): the top bar takes two rows
  ("Connect agent" in the first, beside "More": `AppHeader.vue`'s slot `status`); below a
  wide screen (a tablet) the name "Drillgram" gives its room to the breadcrumb, and the page's
  buttons stand close together as one group, so every way back in the breadcrumb stays free to
  press (J3). The breadcrumb names the open box whole (#70, 2026-12-07): `useBreadcrumbRoom`
  measures what it needs (the open level whole, the levels above at their least) and
  `AppHeader`'s `room` keeps that much, the workspace's name shortening for it, down to its least;
  below 1280 wide, beside a breadcrumb, "Drillgram" is for screen readers only and the search field
  is narrower. Where even that is too little (`tight`), the open level is cut (on a phone it gives
  its room back to the levels above) and the view's title over the canvas, on a phone otherwise
  for screen readers only, says the box in a row of its own over the tabs; the zoom buttons and the key stand above the canvas toolbar and the key folds away
  (at every width, J169; below 1024 px it starts folded, `drillgram.key` keeps how it was left; J8); the view
  fits itself when it opens with no card in sight and centres a new card that a fit cannot
  show; a fit (the example coming in, "Fit to screen") goes no further out than where a card's
  name is 12 px of the screen and shows the part with the people and the boxes with parts, and
  says the rest is a drag away (#78); the label form of a connection keeps its size and stays on the screen at any zoom;
  "Select several" (touch screens only) holds the multi-select key down. Two taps on a card are
  its double-click (WebKit sends none) when the second comes within 500 ms and 24 px and is the
  next click on the page; a tap's time is its touchstart, and the 500 ms count from when the page
  answered the first tap (a slow tablet, `Tap.answered`): a press between them ends the pair, however quick (`canvas/doubleTap.ts`,
  `clickCounter` counts clicks as they go down, a stopped one too; J8). Zoomed far out the bar
  over a selected card ("Selected card") lists, under a folded row ("6 line labels"), the labels
  of the card's lines that have no room on the canvas: each one shown is placed at 11 px of the
  screen clear of the names and of the others (`litLabels` in `canvas/farLabels.ts`; J123, #69).
  Far out every line's label says its words without the technology at 10 px of the screen where
  it has room beside its line, at most 4 px off it (`farLabels`, J130, #77, #79); the rest wait.
  A tap on a line chooses it and shows its whole label, as a mouse over it does
  (`pointedLabel`, placed clear of the names); a finger leaves no pointing behind. A label waits
  rather than stays a few pixels high, those of the lines to the opened box's frame as well, and
  the frame's name grows to 12 px of the screen or waits (#72, #76). The names of the frames
  around cards (groups) grow too below 0.9, up to 34 px of the diagram, with what each is: about
  the frame's top left, then up past its line, each to the largest step that lies on no card,
  name, frame's line, line or label (`groupNameAt` in `canvas/frameNames.ts`, J136). Far labels go within the
  cards' and frames' bounds and the air a fit leaves, so a fit does not depend on them (#66);
  where a fit shows only a part of the diagram, inside that part (CanvasControls.vue `part`), and
  always clear of the panels over the canvas, which CanvasControls.vue gives in px of the diagram
  as the view moves by steps of 40 px (`panels`, #78).
  It has "More actions" too, the card's own list
  (`canvas/cardMenu.ts`, `CardMenu.vue`); under a finger the bar's buttons and the menu's entries
  are 40 px, so Move into… and Change kind… are a finger away (J8, #57); the bar waits while a
  line's form is open, or the card's own form (it lay over it, #80), and keeps clear of every card and every control a finger presses or drags
  on the canvas (`FINGER_TARGETS`: buttons and the like, a frame's name, a message; J77, J107),
  not of one kind at a time, and of the panels open in the canvas's corner
  (`side-panel`: the decisions, the hints; `floatingPanels` in `canvas/formPlace.ts`, which the
  forms of lines use too; #62). It stands beside the card, at most 24 px off (`placeBeside` in
  `canvas/barPlace.ts`): over a line where need be (a line is no control), over a line's label
  only where no place clear of the labels is that near, never over the card's own tools; a control that is hidden (the tools of the other cards until
  the pointer is on them, `checkVisibility`) takes no room. Where
  nothing is that near it stands further off, clear of the labels too (`placeForm`), and its
  first line names the card, the line that says what it is behind the name (one line for both,
  `data-bar-line`); where even then it has no free place (the whole of a box on a phone), it
  stands over a panel rather than over a card, never over another card's name, above the
  toolbar (`z-[25]`) (#73, 2026-12-07; before it stood up to 210 px off). Where it has no place
  clear of the cards at all (a dense part of a diagram), it docks where it lies
  on no other card's name (the lines of `[data-card-name]`), nor on the card or its tools, over
  the least area of the rest, a px² there weighing as a px further from the card (`placeDocked`
  in `canvas/barPlace.ts`, at most 4000 places tried; #82, 2026-12-09: it lay over the names of
  the cards under the Shop API). It is looked after frame by frame only while something moves
  (`canvas/barFollow.ts`, J98): half a second after the last change no frame is asked for any more, until
  something is another in or over the canvas (a `MutationObserver` on what holds the canvas) or one of
  the few things that show in no element wakes it (`wakeBar` in `DiagramEditor.vue`). What it comes to be
  placed by later and shows in no element there must wake it too. The light of `useSpotlight` asks for
  frames only while there is one. On a phone (a screen and a canvas narrower than 640 px; not a canvas
  as narrow beside a lesson on a tablet, whose steps press "Add shape" with a card still selected,
  J120) it takes the toolbar's row instead (`selectionBarInRow`, #83,
  2026-12-09): the toolbar's own box, so it covers nothing the toolbar left in sight (wider, up
  to 16 px from the canvas's sides, only where the card's whole name and the buttons need it); one
  line with the card's name, what it is (which gives way first), the count of its waiting line
  labels and the buttons' signs, 36 px wide there (with a mouse too): Open, Edit, More (with
  "Icons" first, and "Connect to…" as ever), Delete (`removeSelected`, as the quick menu's, J34)
  and "Done with <card>" (`letGoOfCard`), the toolbar's own Delete and a way back to it while it
  gives way, its opened line
  labels above that line; the toolbar is `invisible` meanwhile (`toolsGiveWay`), so it keeps its
  place and comes back there when the card is let go, and not while the toolbar holds a new box's
  form. Since #82 a phone's fit left no room near a card, and docked the bar lay over the key and
  the status. With a mouse its
  buttons keep their words however low the screen and say their signs alone only where that
  narrower bar has a place beside the card and the bar with words has none (#75: the bar measures
  both widths, a hidden word by its `scrollWidth`); on a touch screen the screen's size decides
  as before (below 1024 px wide or 700 px high, signs). The journeys' `cardAction` takes a finger's path: the card's own button
  while it is large enough, else the bar's. The tour speaks of
  taps on touch screens (`touch` of a step), brings the cards a step asks to work on near on a
  phone (`near`; the two to connect on every screen), and a reload in the middle of it goes on at
  the same step (the tab's `sessionStorage`, `tour/run.ts`). Touch drags of cards need `@xyflow/vue` 2.0.3 or later: 2.0.2 bound a new
  drag to the card at the first move, which lost the finger (mouse drags were not hit).
- Run as a stack (2026-11-26): `docker compose up --build` builds one image with the server and
  the web app and runs it with a PostgreSQL (`Dockerfile`, `compose.yaml`; `operations.md`,
  "The stack").
- Kubernetes: the [Helm chart](../deploy/helm/drillgram/README.md) runs the hosted app with
  bundled PostgreSQL or connects to an external PostgreSQL database, with agent sharing and
  shared sessions (WebSockets, one replica: `operations.md`, "On Kubernetes").
- Agent sharing (J7; the Cloudflare build, and the app with a server since 2026-12-01): an
  MCP client can be paired with the open workspace. The relay is the Worker or the server
  (`/mcp`), with the same answers (`architecture.md`, "Server").
  The client can read the workspace, switch views, edit the diagram, arrange cards, import and
  export, and move through history. Its frames take a cloud's style and stand in frames (J77, J79); it adds infrastructure nodes (J82) and tells flows (J13: `create_flow`, `add_flow_step`, `edit_flow_step`, `move_flow_step`, `delete_flow_step`; `read_diagram` and `read_workspace` give the steps and say which views are flows). It colours boxes (`set_box_color`) and frames (`group_boxes`, `edit_group`: `color`, `opacity`), resizes cards (`resize_box`), sticks notes (`attach_note`, `detach_note`), takes cards off added views (`remove_boxes_from_view`) and reads, writes and resolves comments as "Agent" (`read_comments`, `add_comment`, `reply_to_comment`, `resolve_comment`, `delete_comment`). It finds where a box is used and reads the dependency matrix (J88: `find_usages`, `read_dependency_matrix`), and the grid of SysML requirements (J144: `read_requirements`); it draws a SysML sequence view with `create_interaction`'s `notation` (J146). It records architecture decisions (J101: `list_decisions`, `read_decision`, `add_decision`, `edit_decision`, `link_decision`, `unlink_decision`, `supersede_decision`, `delete_decision`; `read_diagram` and `read_workspace` give a box's `decisions`). It gathers a landscape from other workspaces and updates it (J99: `gather_workspaces`, `update_from_sources`; `read_workspace` lists the sources), imports Docker Compose (`import_diagram` with `compose`) and compares a box with a Compose file (J100: `compare_with_compose`). It tags boxes (J12: `tag_box`, `untag_box`, `rename_tag`, `delete_tag`, `rename_tag_group`, `delete_tag_group`; `read_workspace` gives `tag_groups`) and leaves cards off a view (J94: `leave_off_view`, `show_on_view_again`; `read_diagram` gives `left_off`). Rule (owner, 2026-12-01): every feature that changes or reads a diagram is a tool too; UI-only settings (theme, lock, camera marks) are not. The sharing dialog gives setup instructions for Claude, Codex
  and Claude Code. Changes go into the workspace's change log. See [operations](operations.md#connect-an-mcp-client).
  While sharing, a neutral chip over the canvas says "Sharing · waiting for an agent" until the
  first tool call reaches the tab (the relay's socket opens long before any client: #89), then
  "Agent connected" ("· working" while a tool call runs; `AgentPresence.vue` in `App.vue`,
  `agentCalled` and `agentSharingEnds` in `lib/agentSharing.ts`); its title says the minutes
  sharing has left, so it takes the pointer, though no click. The tab keeps the hour itself
  (`connectAgent`): when it is up sharing ends at once, without waiting for the relay to answer
  the close, and a card says so (`sharingEndedNotice`), unless "Let agents in" starts it again.
  The dialog's URL, token and setup blocks each have a Copy button (`CodeCopy.vue`, `label` for
  its name); the token is a masked field until "Show token". What a tool call changed is ringed
  a moment (`lib/agentTouched.ts`) and logged with `by: 'agent'` ("Agent: …" in the history,
  `changeEntry` in the model). The router asks before the workspace is left while sharing, an
  agent called or not, which ends the connection (`lib/agentSharing.ts`: a guard for every way
  out but a deleted workspace).
- Comments (J17, 2026-11-27): "Comment" in the toolbar (or C), then a click on the canvas or
  a card places a pin there, a speech bubble with the first letter of its author's name in a
  colour of that name (`components/comments/`). One on a card goes where the card goes
  (`threadPlace`). A pin opens its card: the comments with author and time, a reply, "Resolve"
  (off the canvas, into "Comments" in the top bar under "Resolved", where it is reopened) and
  "Delete". The author is the name somebody shares or joined with in a shared session, the
  signed-in user with a server, else the name the browser keeps (`drillgram.name`, the one
  "Share" starts with), asked for with the first comment; never the address of the account, which a live
  room says of somebody without a name (`commentAuthor`, 2026-12-28; the comments of before keep theirs). Comments are `comment` entries of the
  workspace's log (`CommentEvent`, `History.comments`): kept and shared like changes, in a
  workspace file too, but no change of the diagram: undo, redo and the timeline leave them alone,
  the history does not list them, and a locked workspace still takes them. Not yet: editing a
  comment, comments in the exports, an agent's tools for them, J17's kinds (question,
  inaccuracy, idea) of the first sketch.
- Decisions (J101, 2026-12-01): architecture decision records in Nygard's format next to the
  boxes, because a diagram shows the outcome of decisions, not the why (C4, chapter 12;
  `docs/agents/c4.md`). `Workspace.decisions` (`diagram/decisions.ts`): a number (ADR-001,
  the next after the highest ever given, `Workspace.lastDecision`, `nextDecisionNumber`: never
  one a deleted decision had), title, status (proposed, accepted, deprecated, superseded
  with `supersededBy`), a day, Markdown sections Context, Decision and Consequences, and the ids
  of the boxes and connections it is about. Part of the model: `decisionAdded`,
  `decisionEdited`, `decisionStatusSet`, `decisionLinked`, `decisionUnlinked`,
  `decisionRemoved` are `WorkspaceEvent`s (history, undo, reload, shared sessions, the
  workspace file); `keptDecisions` carries them over every other change, as `keptHintSettings`
  does the hints, and lets go of a box or connection that is deleted. The viewer's file carries
  them. "Decisions" in "Model views" with the zoom (`ModelViewsMenu.vue`) opens
  `components/decisions/DecisionsPanel.vue` in the top right corner: the list (filter by status),
  one opened (sections through `lib/markdown.ts`, its boxes open where they stand, selected), the
  form. A card whose box has decisions has a badge above its top edge ("2 decisions",
  `CANVAS_DECISIONS`), explained in the key, that opens the panel with that box's decisions.
  "Export as Markdown" in the panel saves `decisions.md` (`decisionsMarkdown`): one document, no
  zip, so no new dependency. Locked and in the viewer it only reads. Not yet: a decision's
  connections cannot be opened from it, a badge on a connection.
- The top bar (J129, 2026-12-05): "More" holds the lock, the six themes and, without a server,
  "About this site" (`AppHeader.vue`, the page's entries in its slot `more`); "Arrange" says its
  name from 1280 px, the workspace's name stays (shortened) at any width, and "Decisions" stands
  beside History and Comments, in "More" below 1024 px. N or / opens "Add shape" (J41); the
  empty workspace's main action is "Add your first box" (J21).
- Arrange for short lines (J131, 2026-12-09): a tick in the top bar's "More", kept in the browser for
  every workspace (`useShortLines`). With it, Arrange asks the engine for `shortPaths` on every
  call of the press (groups, frames, enclosures): the drawing with the shortest lines, of TALA's
  and five without its levels and rows (docs/agents/layout-engine.md). Some three times the
  work. `arrange_diagram`'s `short_paths` overrides the tick for an agent. Import keeps TALA's.
- Stop arranging (J32, 2026-12-24): the engine takes minutes for a large diagram, so an Arrange has a
  way out: a second press on the button or Escape. The engine works a task in one go and hears
  nothing meanwhile, so `arrangeThrough` (`useLayoutEngine.ts`) gives a worker one at a time, ends
  those that work for a request once its `signal` is aborted and starts a new one with the next;
  what else waits (an import) goes on. One that breaks ends them all, and the next request starts
  anew. From 25 cards on the engine's three drawings (eight with short lines) are made side by side
  by up to three workers, `draw` for each and `pick` for the best, to the same places as in one go;
  the additional ones are let go once nothing waits. The page keeps a core of its own
  (`arrangersOn`): with two cores, or where the browser says that there are less than 4 GB of memory,
  one worker makes them one after the other. Each is given the page's copy of the
  engine's file, as `route.worker.ts` is, and fetches none: a request made before the page has the
  engine (an import of SysML) waits for it, and is refused where it did not load
  (`arrangeInBackground`). The signal goes through every stage (`ArrangeContext.signal`), so a stage
  given up is not taken for one the engine failed at. Leaving the workspace ends it too, and so does
  an agent's call or import that is given up: before, the tab answered none of the agent's next
  calls until the engine was done.
- Lock (J66, 2026-11-26): "Lock" in the top bar's "More" makes the editor look-only for that workspace,
  kept in the browser (`drillgram.locked.<workspace or room>`, `useLock`). The controls that
  change anything are disabled or gone, and the editor's own `dispatch` does nothing while
  locked; agents write to the store directly and are not held back.
- Viewer (J80, 2026-11-30): "Export", then "Viewer" saves the diagrams as they are now
  (`writeDiagramFile` in `@drillgram/model`: format `drillgram-diagram`, the workspace's name,
  the open view, the workspace with its decisions (J101); no log, no comments). `build:viewer` builds `viewer.html` and
  `embed.js`, files for any static host under any path (relative addresses, the open view after
  "#"): `viewer.html?src=<file>` shows the file read-only in the editor, locked for good, the whole
  diagram in the middle when it first opens, and only the keys that change nothing in its legend; "Full screen"
  (`FullScreenButton.vue`) where the browser lets a page do that. In a page, `embed.js` turns `<div data-drillgram="<file>">` into an iframe of the
  viewer. The npm package `drillgram-viewer` (`packages/viewer`, released by itself after a green CI on main, with a `viewer-v` tag) carries the
  build and a CLI that copies it into a site. Not yet: only part of a workspace, comments.
- Drillgram's own diagram (J198, 2026-12-27): `docs/diagram` holds its C4 context, containers, components and
  code, and a deployment view of each way to run it (iPad and iPhone, Cloudflare, Helm). The README shows them in the theme of its reader, and each picture opens that view in the viewer on GitHub Pages. How to
  change it: [operations](operations.md), "The diagram of Drillgram". The app's export stays light: the dark theme is
  only asked for by `pnpm diagram`.
- LLM export (J135, 2026-12-11): "Export", then "LLM", in the app and the viewer alike, saves the
  whole workspace as Markdown named after it (`workspaceAsMarkdown` in `@drillgram/model`, from the
  viewer's `DiagramFile`): boxes nested by parent with kind, id, description, tags; relationships;
  views with their boxes and flows; tag groups; decisions. No positions. Agents: `export_diagram`
  as `markdown`. Not in it yet: the messages of sequence diagrams, comments.
- Journeys J1 to J5, J7 to J13, J15, J17 to J102, J104 to J117, J125 and J126 are real tests; J6 is
  played by J62. J14 and J16 are still `test.fixme`; J103 is unused (no catalogue entry, no test).
- Event sourcing (owner's call, 2026-11-22; begun 2026-11-26): the events are the truth and the
  workspace is what they add up to: the server keeps the log, the editor makes the workspace
  from it. Still to come for real multi-user behaviour (several people on one diagram): changes
  that reach the other browsers as they are made, and bringing together what two people did at
  the same time instead of dropping the later one.
- Arrange (J32): the Arrange button lays the open diagram out as TALA does: the layout engine
  (`api::arrange` in `packages/layout`) runs TALA's whole pipeline with seeds 1, 2 and 3 and
  keeps the best drawing by TALA's score, among those that keep every two cards 20 px apart,
  then finishes it card by card: a card moves where its own lines are shorter, TALA's reward
  for symmetry included, kept only where the routes then read better.
  The cards move there in one change (`viewArranged`, one undo step); the arrangement keeps
  its top-left corner where the cards' was. A card with many connections may come back taller
  (from five on one side also wider): only that card grows, and the view stores its size
  (`View.sizes`). If no seed keeps the cards apart, nothing moves and the editor says so. The
  engine moves cards by whole pixels, so it is given sizes with other fractions than a half (cards
  of an imported drawing) up to the next half pixel, else it refuses about one in four such
  diagrams; the cards keep their own size (`onHalfPixels`, session/arrange.ts). People
  are laid out as every other box, next to what they use (J126; a row of people on top, from
  2026-12-05, gave their lines the longest ways and was dropped on 2026-12-11). Shift+A arranges too; A alone does not (WCAG 2.1.4). Undo,
  redo and Arrange say what they changed in a note under Undo and Redo, in the history's
  sentence (`role="status"`, 5 s; Arrange's with its own "Undo", J125). Every delete answers in
  the same chip with its "Undo" (J151, #90): a card, a line, a frame, a view, several at once, from
  the toolbar, a key, a menu or an agent: 'Deleted "Payments" and 1 line' (`deletedText` in
  `events.ts`, said by `sayDeleted` after each change the editor or an agent dispatches). The
  With two or more cards selected (Ctrl, Cmd or Shift with a click, or a frame drawn with Shift
  held; J33) only those are arranged, by the connections among them; they move aside as one
  group when a card that stays is in the way (`canvas/blockPlace.ts`). The
  engine works in a web worker, so the page stays live: the button spins, the cards shuffle
  and then glide to their places (design rule "nothing ever just sticks"). The
  engine matches TALA's final drawing, score and pick of seed on 137,000 probe diagrams of
  plain cards, trees, hierarchies and clusters. The port, in slices, is
  `packages/layout/docs/placement-port.md` and `router-port.md`.
- Labels (J28): a connector's label sits beside the line where there is room, clear of cards,
  other connectors and other labels; the engine picks the place that covers the least.
- A design critique worked off (J153 to J157, 2026-12-13): a SysML frame says its keyword
  («package», «part def», `frameTag` in `canvas/frameNames.ts`), never "[Box]"; ports are no parts;
  the key explains `^`; an import is shown whole below the title row. A selected card has one bar
  (the chip waits while the bar shows, J169; the bar's More has "Colour…" and "Duplicate" in the
  groups "This card", "The model", "The record", `cardMenu.ts`). History, Comments and Decisions
  are the group "Record". Delete is red only while it can act. A skip link leads past the canvas to
  the diagram tools, and the editor's middle is `main`. On a phone the note "not all in sight"
  goes once the user moves the canvas (per view; Fit brings it back) and the title row is solid.
  "Short lines first" is "Arrange for short lines", "Gather from workspaces" is "From other
  workspaces", Ctrl+D is "Duplicate".
- The audit of 2026-12-13 worked off (J158): the server sends the app compressed (gzip, Brotli or
  zstd, in memory, `web.go`: a first visit 1.1 MB instead of 3.6 MB). At 320 px the tool bar keeps
  to the screen (no gaps below 360 px); the folded key's head is a 32 px target; the minimap waits
  below 500 px of height. The components' styles keep to the shadow and radius scales and take no
  hue of Tailwind's palette (the alignment guides are `--line-green`), checked in
  `shadow-scale.spec.ts`.
- The critique of Home and the courses of 2026-12-13 worked off (J159 to J163). The fixture course
  is "How courses work" (it was "Try the tutorials"), and "Learn" is "Courses" everywhere, the
  agent's tool texts too. The bookmark keeps where the learner is (`at`: module and step of all),
  which Home's courses and the rows of course workspaces say (`session/courseCards.ts`,
  `courseOfWorkspace`, `progressOf`); `openCourse` resumes when the course's workspace is known,
  else starts it. Pictures of diagrams (`lib/previews.ts`, `components/home/DiagramPreview.vue`) are
  kept in the browser (`drillgram.previews`, the last 60 workspaces, at most 60 boxes each),
  written by the editor as the diagram changes (debounced) and as it closes; the examples' pictures
  are made from the examples themselves. A row of Home has a "More" menu (Rename, Duplicate,
  Delete; `duplicate` in `useWorkspaces.ts`, "Name (copy)"); deleting a course's workspace says
  the learner's place goes with it (`courseOfWorkspace`). A browser that never saw the tour is
  welcomed on Home (`HomeWelcome.vue`; `drillgram.home.welcome` = `away` after "Not now"). The
  lesson: header "Module X of Y · title · Step n of m" with a progress bar, "Clue" (not "Hint"),
  "What to remember" after the work, "Stay" the primary button of the gate, a note with "Reopen"
  after Close (`closed`, 8 s), and an end that offers the steps still open (`openStep`), the next
  course (`courseAfter`) and Home. Import is grouped (`group` in `menuEntry.ts`): Text, Examples
  and workspaces, From other tools.
- Home and the courses, after the second critique (J164 to J168, 2026-12-13): Home puts one's own
  work first once a workspace was opened ("Recent", then "Start something new" folded to Blank,
  three examples and "All examples", then the courses); a first visit keeps the tiles first. The
  arrows move by rows; an example's tile has a short line (`brief` in the model's catalogue). The
  workspace the app makes for a new user says "Ready for your first diagram". The sidebar's "New
  workspace" makes "Untitled" at once, as "Blank workspace" does (`useBlankWorkspace.ts`). A copy
  takes the picture of the one it copies and is said on a note ("Copied as …", `useNotice.ts`,
  `NoticeCard.vue`); a delete from a row is undone with "Undo" while its note stands
  (`removeSoon` in `useWorkspaces.ts`: off the list at once, deleted on the server after 8 s or as
  the page is left). "Not now" on the welcome keeps the tour away too, and the welcome offers the
  short course. Home's course card is the catalogue's (`CourseCard.vue`), saying "2 of 7 steps
  done" (`placeSaid`). In the lesson a quiz not answered right asks before Next as a step with
  checks open does, and one answered right counts as a step done; "Stay" is the main button of
  Back's question too; the help is dimmed once the checks pass; the rail says "Step 1 of 2 · 2 of 2
  checks"; a course may keep notation hints quiet until the step that teaches them (`hintsFrom` on
  the model's `Tutorial`; the fixture course from "Mend the line"); the end has one main button and
  stays the end when the lesson is closed and opened again (`end` in the bookmark). "Resume lesson"
  in the editor's top bar stays while a course's lesson is closed; "Courses" is in More. On a phone
  a clue shows with the sheet at rest, the handle says "Show less" when pulled up, the card "Do it
  for me" adds is brought into sight (`reveal`), and the touch targets of Home are 44 px. The key
  stands above the toolbar on any canvas under 1280 px wide.

## Main parts

- The editor's re-critique worked off (J169 to J173, 2026-12-14): far out a selected card has one
  set of actions, the bar: the card's chip waits while it shows, the pointer on the card or not,
  on a touch screen too (main.css `.has-card-bar`), and the bar keeps clear of the labels of the
  card's own lines (`own` in `placeBeside`). "More actions" ends "This card" with Delete, in red
  (`cardMenu.ts`, `CanvasActions.remove`). The key folds at every width, open on a wide screen
  until it is folded. The theme is put on the page before its first page draws (`applyTheme` in
  `main.ts`): Home has no header to do it. The form of what a part has from its definition
  (`inheritedFrom`) is read-only, says so and offers "Open <definition>", where it said Save and
  the change was refused. The engine keeps a line's ends where they are on a side too short to
  spread them on (`spread_ends`): two lines on a port's half panicked there, and every line of the
  view was drawn straight. A phone's fit puts the band under the title before the cuts where the
  view that cuts no card opens with over a quarter of its room empty under the title (`readablePart`). On a phone "Model views",
  the hints and the zoom are one bar, the unfolded key stands over it and its status
  (`--controls-room`, as high as `--key-room` leaves under the title; CanvasControls.vue sets both); on a touch screen the
  controls are 44 px each way, the tools and the header's buttons 44 px high (main.css). Where the
  whole does not fit, the fit keeps a frame that fits across whole as it keeps a card
  (`FitRoom.frames`): the one-row bar moved J65's opened "Web Shop" half off the phone. A panel
  beside a phone's canvas ends above the taller toolbar (main.css `.side-panel`).
- **`apps/web`** (`@drillgram/web`): the Vue 3 + Vite + TypeScript app, Vitest unit tests, Playwright e2e
  journeys in `e2e/`.
- **`packages/model`** (`@drillgram/model`): shared domain types, no Vue imports. `C4Level`, and in
  `src/issues/` the `IssueProvider` interface, a contract test and the three tracker adapters.
- **`apps/server`**: the server, Go with Fiber and PostgreSQL; Go tests through HTTP on a real
  database (`bin/with-postgres`).
- **`packages/core`** (`@drillgram/core`): the core in Rust, compiled to WebAssembly; the
  workspace and the ported families of events, checked against `packages/model`, not used by the
  app yet ([core](../docs/agents/core.md)).
- **`packages/git`**: the git client in Rust, one file of a repository over SSH, natively and in
  WebAssembly; used by the module below ([git](../docs/agents/git.md)).
- **`packages/sync`**: that client and the core's rule for two logs in one WebAssembly module, compiled into the
  server, whose `internal/gitsync` runs it, for the API and by itself for what is due ([git](../docs/agents/git.md)).
- **`packages/paint`**: paints a diagram's SVG for the PNG of an agent without a tab, a WebAssembly module of the server's,
  whose `internal/paint` runs it ([server](../docs/agents/server.md), "A PNG of the server's").
- **`apps/apple`**: the app for iPad and iPhone in Swift, on the core linked in natively, its
  canvas in Core Graphics tiles ([apple](../docs/agents/apple.md)).
- **`deploy/licences`** (`@drillgram/licences`): the licence gate and the check of every file's licence.
- **`deploy/overlap-check`** (`@drillgram/overlap-check`): `bin/overlap-check`, the check of course text against reference texts ([tutorials](../docs/agents/tutorials.md)).
- **`deploy/changed-parts`** (`@drillgram/changed-parts`): which parts of the check a change can turn red, for `bin/ci-check` before a push.
- **`bin/ci-check`**: the check, in CI all of it, before a push the parts the change can turn red.

## More

- [architecture](architecture.md), [operations](operations.md).
- Agent rules (index): [AGENTS.md](../AGENTS.md), [testing](../docs/agents/testing.md),
  [stack](../docs/agents/stack.md), [server](../docs/agents/server.md), [workflow](../docs/agents/workflow.md), [C4](../docs/agents/c4.md),
  [layout engine](../docs/agents/layout-engine.md), [design rules](../docs/agents/design.md),
  [verification](../docs/agents/verification.md), [tutorials](../docs/agents/tutorials.md).
- [User journeys](../docs/journeys.md).
