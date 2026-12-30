# User journeys

Each journey proves the product works for a person in a real browser. Every journey has a test
file under `apps/web/e2e/`, named after its entry. A journey whose feature is not built yet is a
`test.fixme`: the feature issue turns it into a real, failing test first, then builds the feature
(see [testing.md](agents/testing.md)).

Projects: `chromium` (desktop), `webkit` (desktop, closest to iOS Safari) and `tablet` (iPad,
touch). Journeys run on all three unless the entry says otherwise. The project `phone` (iPhone,
touch) runs J2 (its steady tool bar), J65, J119, J123, J130, J132, J156, J158, J159, J160, J163,
J164, J167, J171 and J173 only.

The journeys run against the server (`apps/server`) with the built app, on a database of its
own. Every test starts signed in, as a user made for it with an empty workspace; "open the app"
means that, and to open it from Home (J132), the app's own address, where it is the first under
"Recent". J57 is about signing in itself. The browser of a test has seen the tour (J63),
which else starts over every empty workspace; J63 is about a browser that has not.

A fourth project, `browser-only`, runs against the app built to run without a server (J62), in
desktop Chromium: J62 itself and, of the journeys above it, those about what a workspace keeps
(J2, J4, J31, J43, J58, J90), the tour (J63), the courses of the tutorials (J118, J120), the two that need a place of the site that is no file
there, the Cloudflare Worker (an agent, J7; working together, J19), and a workspace as a file
(J64), how the core arrives, offline too (J189), and what becomes of one that breaks (J191). J71 is about this build alone. There "open the app" means a browser that never
ran it.

The editor and the viewer are on the same canvas, which paints its diagram itself (#119).

## J1 Open the app

Test: `apps/web/e2e/j1-open-the-app.spec.ts`

1. Open the app.

Expected: the empty editor loads, with no console errors. The app has no imprint and no
privacy notice of its own (`/imprint.html`, `/privacy.html`): who runs a server says theirs.

## J2 First diagram

Test: `apps/web/e2e/j2-first-diagram.spec.ts`, and `apps/web/e2e/j2-steady-toolbar.spec.ts` for
step 8 (on every project, the phone's too)

The app opens on the Overview: the boxes that stand inside no other box.

1. Open the app.
2. Add a person "Customer".
3. Add a software system "Online Shop".
4. Connect "Customer" to "Online Shop" and label the relationship "Places orders in".
5. Reload the page.
6. In a fresh app: pick a container, type "Node.js" as its technology, leave the title empty and
   press Add. Then type "Shop API" and press Enter.
7. In a fresh app: add "Customer" and "Online Shop" and draw a line from one to the other.
8. In a fresh app: add "Online Shop", click the empty canvas, then click "Online Shop"; click the
   canvas again, put "Online Shop" in a frame and select it once more. On a desktop at 1024x768,
   1280x720 and 1440x900, on a tablet held upright and sideways, and on a phone.
9. In a fresh app: add "Customer" and "Online Shop"; in "Customer"'s actions press "Connect to…",
   type "Online", press Enter, type "Places orders in" and press Enter.
10. In a fresh app: add "Customer" and "Online Shop"; point at "Customer", select "Online Shop",
    then drag from "Customer"'s handle.
11. In a fresh app: add "Customer", "Online Shop" and "Payments"; connect "Customer" to "Online
    Shop", type "Places orders in" and press Enter. Open its form, press "Style", close it; draw a
    line from "Online Shop" to "Payments"; reload and open the first form again. Press "Orange",
    then "Style", close the form and open it again.
12. In a fresh app at 1280x720: add "Customer" and "Online Shop", move both to the bottom of the
    canvas, "Online Shop" just right of the key, and draw a line from "Customer" to it. Press
    "Style".
13. In a fresh app on a line so slow that the fonts are still on their way: add "Online Shop" and
    open the File menu, or press Ctrl/⌘ K, before the card is drawn.
14. In a fresh app: add "Customer" and "Online Shop" and draw a line from one to the other; while the
    page is still busy with the drop, type "Places orders in" and press Enter.

Expected: both elements and the labelled relationship are still there. In step 6 the form stays
open with the technology kept, the title field is marked and says "Give it a name.", and the
cursor is in it; it asks nothing of UML: what a box is in UML is asked only where UML is in use
(J117); with the title typed the mark goes, and Enter adds "Shop API", which then has
the keyboard's focus. In step 7 the form for the new line's label stands beside the line, under
it or right of it, and past the cards at its ends: it covers neither the line nor a card. In step
8 the toolbar's buttons stay where they were (within half a pixel) on every screen, when the card
is selected, let go and selected in its frame: "Group" and "Delete" are always on its right, after
a divider, "Delete" in the destructive red; with nothing to do they cannot be pressed and their
titles say why ("Select the cards to delete first"). "Ungroup" is in the form of "Group". The
toolbar stands in the middle, or left of it to keep clear of the zoom buttons (a desktop at
1024 px); on a phone "Add shape" shows its sign alone (#71). In step 9 the line is drawn without a drag: "Connect to…" lists the other cards of the
view, found by typing, the cursor in its field; the one picked is connected as a drawn line is,
and the label is asked for at once: what is typed right after Enter goes into it, not back to
the button the picker came from. In step 10 a card's handle to connect is not shown at rest:
it shows on the card under the pointer, on the selected card and, while a line is drawn, on
every card. A touch screen has no pointer that hovers: there the handle is always shown.
In step 11 the form shows the label, the technology,
Delete and a button "Style" (`aria-expanded`); the colours and the line styles wait under
"Style" (what it is in UML and "Add constraint" too, where UML is in use: J117). Enter saves the label. "Style" opened stays open for the
next form, over a reload, while the browser is open; closed, it stays closed, but a line with a
colour, a line style or a UML kind of its own opens it by itself. In step 12 the form keeps
clear of what floats over the canvas (the key, the toolbar, the zoom buttons, the minimap and the
title): where its place beside the line is under one of them, it goes to the line's other side
or up, and every field of it is whole on the screen, those under "Style" too. In step 13 the
card is drawn once its fonts are there, and what was opened meanwhile stays open: the new card
takes the keyboard only from somebody who has pressed nothing since. In step 14 the label is
saved, however late the page's timers come: only the click the drag itself ends with presses nothing.

## J3 Open a box and go back

Test: `apps/web/e2e/j3-drill-down.spec.ts`

Everything is a box: a plain one or one of C4's shapes. Any box but a person can be opened, and
what is added inside it is a part of it. No kind says what may live in what, and there are no
diagram types.

1. Open the app and add a software system "Online Shop".
2. Open "Online Shop" and add a container "Web App".
3. Open "Web App", add a person "Operator" and a box "Runbook"; open "Runbook" and add a box
   "Checklist".
4. Go back to "Online Shop" with the breadcrumb, then to "Overview".
5. Give "Online Shop" the keyboard's focus, press Enter, then Alt+↑.
6. In a fresh app add the described software systems "Online Shop" and "Billing", give "Online
   Shop" the focus and press Tab; give it the focus again and press the arrow key towards "Billing".
7. In a fresh app load the example and open "Recommendations"; go back, give "Web Shop" the
   focus and press Enter.

Expected: opening a box leads straight to the diagram inside it, titled with the box's name; the
box is the frame there, not a card. Any kind goes inside any kind, as deep as wanted. A person
has no magnifier: it is someone, not a thing with parts (one that has parts already, from
before, still opens to them). The breadcrumb lists the boxes on the way down ("Overview",
"Online Shop", "Web App", "Runbook"),
each of them free to be pressed: no button of the top bar lies on it, on a tablet neither.
"Web App" is on the diagram inside "Online Shop" only; "Online Shop" is a card on the Overview.
Opened while empty, a box says "Nothing inside "Online Shop" yet. "Add shape" below gives it
parts.", inside its frame, also where boxes from outside stand around it (step 7). Every box opens fitted, an empty one with the boxes around it too (the example's
"Recommendations"), not in the corner the diagram before left the view in. A box's magnifier is grey while nothing is inside it and green once something is, with a dot
at its foot, so not by colour alone: the key has "Has parts" then. It is named "Open Online
Shop", "Open Online Shop, 1 part" once something is inside. The card with the keyboard's focus
has a ring in the page's ink, 2 px of the screen at any zoom; Enter opens it, Alt+↑ goes up a level.
Opened, the keyboard's focus is on the box's first part, or on its frame while it is empty, never
on a box from outside that stands around it ("Customer" around "Web Shop"); back
up, on the box it came out of, whether by Alt+↑ or the breadcrumb (WCAG 2.4.3). A screen reader
hears where it is: "Opened Online Shop, 1 part", "Opened Online Shop, nothing inside yet", "Back
on Overview". The cards are one stop of Tab (J174): its magnifier is none (Enter opens the card),
and Tab goes from "Online Shop" past "Billing", out of the cards; the arrow key goes to "Billing".

On a screen 1024 wide (a test of its own, #70): opened from the bookshop example, "Web Shop" and
then "Shop API" stand whole in the breadcrumb, marked as the page that is open
(`aria-current="page"`). Short of room, the levels above shorten first ("Ov…"), down to a way back
that can still be pressed (32 px, 48 for a finger), then the workspace's name; below 1280 wide the
name "Drillgram" beside the logo and the search field give room too. Where even that is too
little (three levels of long names, "Customer Notification Platform" and on), the open level is cut
and the title over the canvas says its name whole; nothing of the bar runs off the screen.

## J4 Edit safely

Test: `apps/web/e2e/j4-edit-safely.spec.ts`

1. Open the app and add a software system "Shop".
2. Rename it to "Online Shop", undo, redo.
3. Move it, undo, redo.
4. Delete it, undo, redo.
5. Add a software system "Shop" in a fresh app, undo with Ctrl+Z (Cmd+Z on a Mac), redo with
   Ctrl+Shift+Z.
6. In another test, in the light and then the dark theme, Tab to Search, History, the
   "Structure" tab and "Add shape".

Expected: the Undo and Redo buttons name the keys of the computer ("Undo (⌘+Z)" on a Mac,
"Undo (Ctrl+Z)" elsewhere). Each undo restores the state before the step, and each redo applies the step again.
In step 6 each control the keyboard reaches is ringed 2 px wide, in a colour of 3:1 or more
against the paper of the header or the toolbar it stands on (WCAG 2.2 AA, 1.4.11; #94).

## J5 Export

Test: `apps/web/e2e/j5-export.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/ShareJourney.swift`

1. Open the app and draw the J2 diagram, with a description and a PostgreSQL icon on "Online Shop".
2. Export it as SVG (File menu, "Export", then "SVG").
3. Export it as PNG, then as Mermaid, then as D2.
4. Import a workspace with a diagram of 240 cards, open it, export it as SVG while its lines are
   still being laid, and delete a card meanwhile. Export it again once they are laid.
5. In a new workspace add a person "Customer" and a software system "Łódź Дом 3", described as
   "Sells books in Łódź". Export it as SVG and as PNG.

Expected: the top bar has one File menu for what goes in and out: Import and Export, each a list
of its formats, Share, and apart at the end "Clear workspace". The File button shows it is
working (`aria-busy`) until the SVG is saved. Every file is named
after the diagram (`system-landscape-diagram.svg`, `.png`, `.mmd`, `.d2`). The SVG is valid, has
the title, names, description and label as text, and holds the icon and the font itself (no links
to the app). The PNG is twice the SVG's size and not blank. It has every text the SVG has, also where
the letters of one text are in several files of the font, as those of "Łódź Дом 3". The Mermaid file is the C4 diagram
with its title, elements and relationship; the D2 file has the same in D2's C4 notation. The
picture of the large diagram waits for its lines, the File button saying from the press on that it is
being made. It shows the diagram as it is once they are there, not as it was at the press: neither
the deleted card nor its lines, the same as the second export. Where the lines cannot be laid the
picture has those the canvas shows, and is made all the same. Where another diagram is opened
meanwhile, an error card says that no file was made.

## J6 Work offline

Test: `apps/web/e2e/j62-without-a-server.spec.ts`, "Without a connection the diagrams are there and
can be changed". It is a journey of the app without a server (J62), which keeps the diagrams in the
browser. With a server they are kept there: opened without a connection, the app says that the
server does not answer.

1. Open the app, add a person "Customer" and wait for the service worker.
2. Go offline.
3. Reload the page.
4. Add a software system "Billing" and reload again.

Expected: the app loads offline with "Customer", and the new element is shown and kept.

## J7 Agent changes the diagram

Test: `apps/web/e2e/j7-agent-changes-the-diagram.spec.ts`. With the server, and on `browser-only`
in the Cloudflare build: the relay is the server, or the Worker. An agent without an open tab is J201. The tablet plays what a person does
and sees there (the sharing dialog, the chip, the marks, sharing that ends); what the tools do and
answer, the tests named "J7 An agent …", is played in Chromium and the desktop's WebKit.

1. Open the app and start sharing the workspace with an agent.
2. Open the Claude, Codex and Claude Code instructions in the sharing dialog.
3. Connect an MCP client with the URL and bearer token. Add a software system "Payment Service".
4. Read the diagram through MCP. Stop sharing and try to use the same token again.
5. Reload the app.
6. Start a new sharing session. Edit boxes and relationships, move and group cards, drag a card
   and pull its corner as a person does (where it would land, then where it lands, on the grid),
   and arrange a selection. Create a view, rename it, and drill into a box.
7. Import a Mermaid diagram and export the active view. Undo and redo the import. Read the
   workspace and history, then reload.
8. In an empty workspace, load the example "Microservices on GKE" by its id (J90) and return to
   history position zero; load the example and return to history position zero. Add the box
   "Shop", load the example "Serverless API" beside it and undo. Attach an
   icon; import a custom icon "vault" (with a script in it) as the set "Acme symbols" under
   "acme", find it, put it on "Shop", and import one under the prefix "aws"; copy a box, place
   an existing box on a new view, and export SVG and PNG. Remove the view, a group, a
   relationship and a box.
9. Start sharing; hover the chip, wait twenty minutes and hover it again; add a box; connect an
   MCP client, then through it add the box "Billing"; open the history. Open the box.
   Make a workspace "Other" and press "Stay". Press
   "Other" in the workspace menu and press "Leave and stop sharing". Go back to the first
   workspace. Start sharing, press "Other" and press "Stay"; stop sharing. Start sharing and let
   its hour pass; close the card. Tick "Let agents in whenever Drillgram is open here" and let
   the hour pass again. In the sharing dialog, copy the MCP URL and the bearer token, show and
   hide the token, and copy each block of the Codex setup.
10. Through MCP, add the boxes "Web" and "API"; group "Web" as "Front" with the style
    "awsPublicSubnet" and "API" with the style "awsPrivateSubnet" and no name. Group both boxes
    as "Shop VPC" with the style "awsVpc". Move the private subnet out of the VPC, then back in
    with the style "awsSecurityGroup". Try to put the VPC in itself, in "Front" and in a frame
    that is not there. Take the VPC's style away.
11. Through MCP, add the software system "Shop" and a view "Deployment" of the Overview; on it
    add the infrastructure node "Load Balancer" (nginx, the shape "loadBalancer"), place "Shop"
    and connect the two. Read the diagram and the workspace, then open the Overview's first
    view and read it.
12. Through MCP, add the person "Customer" and the software system "Shop", connected ("Places
    orders in"). Try to add a flow step on the Overview. Create the flow "Place an order", add
    the steps "Submits the cart" (HTTPS), "Confirms the order" as a reply and "Opens the shop"
    at place 1; change the reply's text and technology, move "Opens the shop" to place 3 and
    delete it. Read the diagram and the workspace, export Mermaid, create the flow "Checkout"
    inside "Shop", then read the Overview.
13. Through MCP, add the software system "Shop" with the containers "API" and "Queue",
    connected ("Publishes to"), and a view "Deployment" of the Overview; on it add the
    deployment node "Cluster" (Kubernetes) with the instances "3". Open "Cluster", place "API"
    and "Queue" there, draw their connection dashed, then change the instances to "1..5". Read
    the diagram and the workspace. Create the view "Live" with the deployment node "Region" (AWS),
    open it and place "API" there too; read the diagram and the workspace; take "API" off
    "Region" again and read the workspace.
14. Through MCP, add "Web" and "API". Colour "Web" blue and take the colour off; make its card
    300 by 160, then try 3000 by 3000. Group "API" as "prod", blue at 40; then no colour at 100.
    Add the sticky note "Ask legal", stick it on "Web" and take it off. Try to take "Web" off
    the first view; create the view "Deployment" with the cards and take "Web" off it.
15. Comment "Is this cached?" on "Web" in the app. Through MCP, read the comments and reply.
    Comment "Rate limits?" on "API", resolve it, reopen it and delete it; reply to a thread
    that is not there.
16. Behind a proxy that names the user (an MCP portal), open the sharing dialog and tick "Let
    agents in whenever Drillgram is open here". An agent the proxy names, with no token, adds
    "Payment Service". Reload; the agent adds "Online Shop". Untick it, stop sharing and reload.
17. Through MCP, add the plain box "Note" and check the diagram. Add the software system "Shop"
    (described), open it and add the container "API" (described, no technology). Check the
    workspace, the view inside "Shop", the Overview and a view that is not there. Give "API"
    the technology "Go" and check again.
18. Through MCP, add the software system "Shop" with the containers "API" and "DB", connected
    ("Reads from", SQL); create the view "Runtime" with "API" on it and the flow "Checkout" with
    a step along "Reads from". Find where "API" is used, read the dependency matrix of "Shop"
    and of the Overview, and find a box that is not there.
19. Through MCP, draw the Overview as a UML class diagram; add the abstract class "Party" with
    the attribute `name: String`, the class "Customer" and the container "Order" (Go) as a class
    with the operation `place(items: Item [1..*]): Boolean`; try a box with the metaclass
    "Klass". Connect "Customer" to "Party" as a generalization and to "Order" as an association
    ("places", `1..*` at the target); then give that association `1` and a hollow diamond at the
    source and the role "orders" at the target. Give "Customer" the attribute `email: String`.
    Read the diagram, export Mermaid, PlantUML and XMI, then make "Order" and the generalization
    nothing in UML; draw the Overview in no notation and export PlantUML.
20. Through MCP, add the software systems "Online Shop" and "Logging", connected ("Logs to").
    Tag "Online Shop" "Team A" and "Logging" "Platform" in the group "Ownership"; read the
    workspace. Rename "Team A" to "Storefront" and look through the perspective "Ownership" in
    the app; take the tag off "Online Shop", delete "Platform", rename the group to "Team" and
    delete it. Open "Online Shop", leave "Logging" off its view, read the diagram, and show
    "Logging" again.
21. Make the workspace "Payments team" with the software system "Payment Service" and go back
    to the first. Through MCP, gather from "Payments team" and read the workspace; gather from a
    workspace that is not there; update from the sources. Import a Docker Compose file of "shop"
    with "api" and "db", then compare "shop" with a file that has a newer "api" and a "mailer";
    import a file that is no Compose file. Import an Excalidraw drawing (J180) of a green
    rectangle "Sketched API" with a dotted arrow to an ellipse with "Sketched DB" laid over it;
    import JSON that is no drawing. Import a drawing of two ellipses and the text "Sketched
    queue" that Excalidraw groups (J181), read the diagram, and change "Sketched queue" to a
    box of the shape `queue`. Import a draw.io diagram (J182) of a green rounded rectangle
    "Drawn API" with a dashed edge "Stores in" to a cylinder "Drawn DB"; import `<mxfile/>`.
22. Through MCP, add the software system "Shop" with the containers "API" and "DB", connected
    ("Reads from", SQL). Add the decision "Use PostgreSQL" about "DB" and the connection, with
    its context, decision and consequences; accept it; link "API" to it and unlink it again.
    Add the decision "Use a managed database" about "DB" and supersede the first by it. List the
    decisions, the superseded ones alone, read the first and read the diagram; read a decision
    that is not there and link a box that is not there.
23. Through MCP, add the person "Customer" as a UML actor and the software system "Shop"; open
    "Shop" and draw it as a UML use case diagram; add the use cases "Place order", "Pay" and
    "Apply voucher" (shape `circle`) and place "Customer" there. Connect "Customer" to "Place
    order" as an association, "Place order" to "Pay" as an include, "Apply voucher" to "Pay" as
    an extend, and give the extend the extension point "Discount". Read the diagram and export
    PlantUML.
24. Through MCP, add the person "Customer" and "Shop" as a class with the operation `placeOrder`;
    try a message on the Overview. Create the sequence diagram "Checkout" with both as lifelines,
    add the container "Order" to it, then the messages "placeOrder()" (a call of `placeOrder`),
    "new" (create), "confirmed" and "refused" (replies); try a call of an operation "Shop" does not
    have. Put an `alt` around the replies (`paid`, `else`), change its first guard, move "new" to
    row 1, change its text, delete "refused", read the diagram, export Mermaid and PlantUML, and
    delete the fragment. Then make a communication diagram "Checkout links" of its
    interaction (`create_view` with its `interaction_id`), add the asynchronous message "track()"
    there, read the diagram, export PlantUML, open the sequence diagram again; try an interaction
    that is not there. Import there a Mermaid sequence diagram "Sign in"; export the communication
    diagram's D2 and import it on "Sign in".
25. Through MCP, draw the Overview as a UML state machine diagram; add the initial pseudostate
    "Start", the states "Idle" and "Running" and the final state "Done"; connect them by
    transitions (trigger "start"; trigger "stop" with the effect "save()") and "Idle" to itself
    (trigger "tick", guard "ready"), then give that one the effect "count()". Open "Running", add
    the states "Fetching" and "Playing", put each in a region of its own ("Network", "Sound"),
    read the view inside "Running" and export the Overview as Mermaid and PlantUML.
26. Through MCP, draw the Overview as a UML activity diagram; add the initial node "Start", the
    call behavior action "Ship order", the object node "Invoice", the action "Refund" and the
    activity final node "Done"; connect them by control flows (one guarded "sent") and an object
    flow "Invoice"; put "Ship order" and "Invoice" in the interruptible region "While shipping"
    and give the flow from "Ship order" to "Refund" the guard "cancelled" and make it
    interrupting; put "Refund" in the partition "Accounting". Read the diagram, export PlantUML
    and Mermaid, and open "Ship order".
27. Through MCP, draw the Overview as a UML deployment diagram: the node "App server" (kind
    `deploymentNode`), the artifact "shop.jar" and the component "Orders"; "shop.jar" manifests
    "Orders" and is deployed on "App server". Open "App server", add the execution environment
    "JVM" and place "shop.jar" there; read the diagram. Back on the Overview, export PlantUML. Add
    the view "Packages" as a UML package diagram with the packages "Sales" and "Billing", "Sales"
    importing "Billing" and "Billing" importing "Sales" privately; export PlantUML. Open "Sales",
    draw it as a UML object diagram: the classes "Order" (total: Integer, paid: Boolean) and
    "Customer" (name: String) with the association "places", the objects "order1 : Order" (total
    42, paid true) and "ann : Customer", a link "places" from "ann" to "order1"; set "order1"'s
    total to -1, read the diagram and export PlantUML.
28. Through MCP, define the stereotype "Entity" of the profile "Persistence", extending
    Class, with the tags `table: String` and `rows: Integer = 0`; read the history and open the
    profile's diagram. Add the class "Order" and apply "Entity" to it with `table` "orders" and
    `rows` "many", then `rows` "12"; try it on a box that is no UML element; read the workspace
    and export XMI.
29. Through MCP, draw the Overview as a UML component diagram: the components "Checkout" and
    "Order Service" (a container providing "IHealth"); add the port "orders" to "Checkout",
    requiring "IOrders", and the port "api" of the type "OrdersApi" to "Order Service", providing
    it; try a port on a port; join "orders" to "api" by an assembly connector "IOrders"; read the
    diagram, move "Checkout" and export PlantUML. Open "Checkout": add the part "engine : Engine
    [1]" with the port "shaft", place "orders" there and delegate it to "shaft"; export PlantUML.
30. Through MCP, create the sequence diagram "Checkout" and the view "Order process", draw it as a
    UML interaction overview diagram: the initial node "Start", the decision "Paid?", the
    interaction use "Checkout" naming the interaction of "Checkout" by its id, the interaction use
    "Refund" naming none; try one naming an interaction that is not there; connect them; read the
    diagram, export PlantUML. Open "Checkout", then "Refund"; in "Checkout" add a `ref` fragment
    naming the new interaction by its id; read both diagrams.
31. Through MCP, add "Customer" and "Shop", try a state change with no interaction open, create the
    interaction "Order" of both and its timing diagram "Order timing" (`create_view` with
    `notation: umlTiming`); add the state changes "Idle" and "Waiting" of "Customer" and "Closed" of
    "Shop", draw "Shop" as a value lifeline, add the constraint `{t..t+3}` and the message
    "order()" at 3; read the diagram; move "Waiting" to 4, try it onto 0 and a constraint that ends
    before it starts; export PlantUML; delete a state change and the constraint; open "Order".
32. Through MCP, add the class "Person" with `age: Integer` and the objects "p1" (`age = -1`) and
    "p2" (`age = 5`); add the constraint `inv: self.age >= 0` to "Person"; check the constraints
    and the diagram; edit the constraint to `inv: self.age >=` and back; delete it; try to delete
    "p1" as a constraint.
33. Through MCP, import as XMI the made-up file of Enterprise Architect of J114 into an empty
    workspace (`import_diagram`, format `xmi`); read the diagram; import `<nothing/>` as XMI.
34. Through MCP, import as XMI the made-up interaction overview of MagicDraw of J116 (#42); read
    the diagram and export it as XMI; import the made-up timing diagram of Papyrus of J115; read the
    diagram and export it as XMI.
35. Through MCP, list the tutorials and ask for the status in a workspace of no course. Add a box
    and try to start "How courses work" (`start_tutorial`); delete the box, try "The C4 model" and
    a course that is not there, then start "How courses work". Read the status, add "Ride
    Platform", check the step, solve it twice, undo and solve it again. Press Next in the lesson
    and read the status of the quiz; try to solve it; the learner answers it. Try module 7, then load module 1
    (`load_tutorial_checkpoint`), read the status and solve its step; read the status again. Reload.
    The learner sorts both cards into "Person" and checks; read the status; they sort "Ride Platform"
    into "Software system"; read it again. Load module 1 again, then module 2 (the learner's own);
    add "Book Club" and try to load module 0; load it with `overwrite`.
36. Through MCP, import as XMI the made-up file of MagicDraw with gates of J114 (`CAMEO_GATE_XMI`,
    #45); read the diagram; open its ref "Pay" and read it again.
37. Through MCP, add "Shop" and "Billing". In the app, open the history and pick change 1 (J149).
    Through MCP, add "Bank"; read the history; go to position 2, then to 1 and to 2 again; add
    "Bank".
38. With a layout engine that works without an end (J32), arrange the diagram through MCP and press
    "Stop arranging" in the app; arrange it through MCP again and stop sharing.

Expected: changes appear in the editor as the calls succeed and the current diagram survives
reload. In step 37, while the person views the past, `add_box` is refused in words that say so and
name `move_history`, and the log is as it was; `go_to` the last position ends viewing; the
agent's own `go_to` does not enter it, and "Bank" is added then. A box added without a place lands as one a person adds (J124): "Payment Service", the
first, in the middle of the canvas, under no title. In step 16 the tab shares as soon as the box is ticked and again by itself after the
reload; the agent reaches it through the proxy alone. Unticked, the next visit shares nothing. An overlapping move leaves all cards in place. The custom icon comes in cleaned and is named
"acme:vault"; search finds it in the workspace with its set, licence and author, and it is drawn
on "Shop"; the prefix "aws" and an icon nobody has are refused. The PNG is returned as an MCP
image.
After you stop sharing, the relay refuses the token. An agent's frames are drawn as a cloud draws
them (J77) and stand in frames (J79) as a person's do: a frame without a name takes its style's,
boxes that make up whole frames put those frames in the new one, and a frame is never put in
itself, in a frame inside it or in one the view does not have. An agent's infrastructure node
(J82) is a person's: it stands on the view it was added to, of the kind `infrastructureNode`,
and neither it nor its connection is on the Overview's first view. An agent's deployment node
(J83, J84) is a person's: opened, the containers it places there are deployed in it, inside its
frame, and its instance count is read back as it was set; a line it draws dashed (J85) is read
back as `dashed`. An agent's flow (J13) is a
person's: a step is refused on a view that is no flow; on the flow each step is numbered in its
order and drawn ("1. Submits the cart [HTTPS]"); the diagram it reads has the steps with their
ends, the workspace's views say which are flows, and Mermaid writes a sequence diagram. The
Overview's own diagram keeps the label of the connection and says nothing of the steps.
Everything a person does to a diagram an agent can do too: colour a card (J70), resize it
(J68), refused where it reaches another card, colour and fill a frame (J86), stick a note on a
card and take it off (J69, the diagram it reads says which note is stuck on what), and take a
card off an added view (J51), never off a first view. It reads the comments (J17), each on its
box, answers them, comments on a box itself, resolves, reopens and deletes a thread, all as
"Agent"; a thread that is not there is an error. It checks the diagrams as the editor does
(`check_diagram`, J87): with plain boxes alone no rule set is in use and nothing is said; then
C4's rule set, on, and the hint that "API" has no technology, with its rule, its severity and the
box it is about, for the workspace and for the view it stands on, none for the Overview; a view
that is not there is an error. `ignore_hint` takes the hint away as "Ignore here" does, its mark on the
canvas with it, a second time is an error, and an undo brings it back; `switch_hints` switches "C4 rules" off
("Hints off") and on again, and is an error for a rule set the workspace does not use. Both say what is left. With the technology the hint is gone, in its answer and on the
canvas. UML's rules answer too: a composite end of `1..*` on an association between two classes
is UML's hint about that relationship, gone when the end is shared. It finds where a box is used (J88) as the panel says it: the views it stands on, its
relationships in and out with the box at each end, the flows with the numbers of their steps,
the nodes it is deployed in; reading leaves the view open as it was. It reads the dependency
matrix of a box, or of the Overview, as rows: per box a count for each column and the
relationships behind each count. A box that is not there is an error. An agent's UML (J89) is
a person's: `uml` on `add_box`, `edit_box`, `add_relationship` and `edit_relationship` (`null`
takes it off), `set_view_notation` for the view's notation; an unknown metaclass is refused, the
cards and lines are drawn as UML draws them, the diagram it reads has the `uml` data and the
notation, and its Mermaid is a class diagram; `export_diagram` writes PlantUML (`plantuml`, issue #41)
for a view in a UML notation, the roles Mermaid has no place for too, and refuses it, in words, for
a view in none. Its XMI (`xmi`, issue #36) is valid and holds the layout (#42): a UMLDI class
diagram, each box a shape at the place `read_diagram` gives it, each line an edge. Its use case
diagram (J104) is a person's too: `Actor` and `UseCase` metaclasses, `Include` and `Extend` relationships with an `extensionPoint`, the notation `umlUseCase`; the lines
say «include» and «extend» (Discount), and PlantUML writes the use case diagram. Its activity (J106)
is a person's too: the metaclasses of an activity's
nodes and flows in `uml`, a flow's `guard` and `interrupting`, `group_boxes` with the styles
`umlPartition` and `umlInterruptibleRegion`; the interrupting flow has its lightning, the object
flow is dashed, PlantUML and Mermaid write an activity diagram and a flowchart, and `open_view`
inside a call behavior action opens an activity diagram. An agent's component diagram (J109) is a
person's too: `add_port` puts a port on a box's border, with its type and the interfaces it
provides and requires (refused on a port), `uml` on the box tools makes a `Component` or a
`Property`, a `Connector` on `add_relationship` has its `kind` (an assembly's ball and socket, a
delegation's arrow); `read_diagram` says which box each port is stuck on (`attached`), a port
moves with its box, PlantUML writes the component diagram, and `open_view` inside a component
opens its composite structure, where its own port is on the frame already (`read_diagram` lists
it in `on_frame`), `add_port` with the component's ID puts one more there, and the own port
delegates to a part's port: in XMI a `uml:Connector` whose end at the part's port has the part as
its `partWithPort`. An agent's
interaction overview (J116) is a person's: `uml.interaction` on `add_box` names a node's
interaction (one that is not there is refused, with the ones there are), `read_diagram` gives it
back, PlantUML writes `:ref Checkout;` in the decision's branch; `open_view` inside "Checkout"
opens the sequence diagram "Checkout", inside "Refund" a new sequence diagram "Refund" whose
interaction the node then names; `add_fragment` takes the `interaction_id` of a `ref` (not one
that is not there), and `read_diagram` says it. An agent's tags (J12) are a person's: `tag_box`
makes the group and the tag by their names and answers with the box's tags, `read_workspace`
lists `tag_groups` with their tags' IDs and each box its `tags`, `untag_box`, `rename_tag`,
`delete_tag`, `rename_tag_group` and `delete_tag_group` change them, and the badges of a
perspective follow at once. Focus, hiding and the perspective are the reader's and no tool. It
leaves a card the diagram brings by itself off a view, or a part on an added view inside its box
(J94, `leave_off_view`; a part on the first view of the opened box is refused), `read_diagram` lists `left_off`, and `show_on_view_again` brings it
back. It moves a box into another box, or out to the top without `into_box_id` (J121,
`move_box_into`): the box keeps its ID, `read_workspace` gives its new `parent`, and a move into
itself, into a box inside it or where it stands already is refused in words. It makes the System Context view of a box on the Overview (J95)
with `create_view` and `context_of`: once, a second call gives the same view, a box inside another
or neither a name nor a box is refused; the view opens, filled by itself, and the diagram it reads
says `level: context`, its title and `kind: context` with the box. Inside a container the
diagram it reads has the `enclosing` boundary of its system (J96) with the sibling containers,
which `set_enclosing_boundary` switches off and on for that view; on the Overview that is an
error. An agent gathers a landscape (J99) as a person does: by the
names or ids of the workspaces, the answer listing the sources and the boxes that came; a
workspace that is not there is an error, and the card says where its box came from.
`read_workspace` lists the sources, and each gathered box its links. An update with nothing new
changes nothing. `import_diagram` reads Docker Compose (J100), and `compare_with_compose` returns
what differs between a box and a file, as the panel lists it; a file that is no Compose file is an
error. Figures of an Excalidraw drawing that are no shape of ours come in as a box kept as drawn
(J181): the diagram read gives its drawing (`svg`), and `change_box_kind` makes it a box of ours,
without it. A draw.io diagram (`import_diagram`, format `drawio`, J182) comes in as drawn and is
answered with what came and what was left out; a file that is no draw.io diagram is an error. An agent's decisions (J101) are a person's: numbered
1, 2 (ADR-001, ADR-002) in the order they are added, dated the day they are added, proposed until
their status is set; the boxes and relationships they are about are listed by their IDs, and the
card of "DB" says "2 decisions". Superseding sets the first decision's status to "superseded"
with the number of the one that supersedes it. The diagram it reads names the decisions of each
box (`decisions` on a box: their numbers). A decision or a box that is not there is an error.
An agent's sequence diagram (J107) is a person's: a message on a view that is no sequence
diagram is refused, naming `create_interaction`; a box added there is a lifeline; each message
is numbered in its row, with the operation it calls, and one that names an operation its
receiver has not got is refused with the ones it has; `add_fragment` answers with each operand's
guard and messages, `edit_fragment` changes the guards, `move_message` answers with the new
number, `delete_fragment` leaves the messages where they were. The diagram it reads says `kind:
interaction`, `notation: umlSequence` and the `interaction`: lifelines, messages (each with the
fragment and operand it is in) and fragments. Mermaid writes a `sequenceDiagram`, PlantUML a
sequence diagram. `create_interaction` answers with the `interaction_id`; `create_view` with it makes a
communication diagram (J112) of the same interaction (`notation: umlCommunication`, the same
`interaction_id`), its lines numbered by nesting ("2: placeOrder()", "2.1: confirmed"); the message
added there answers with its row and `nested_number` (4 and "3") and is the sequence diagram's
fourth message; the diagram read there gives the interaction with its id and each message's
`nested_number`; one link between "Customer" and "Shop" says "2: placeOrder() → / 2.1: confirmed
← / 3: track() →", which PlantUML writes as `Customer -- Shop : …`. An
interaction that is not there is an error. `import_diagram` of a Mermaid sequence diagram on a view
that is no sequence diagram (here the communication diagram) makes the sequence diagram "Sign in",
which opens, and answers with its `view_id` (#42); `read_diagram` there gives its lifelines
("Customer" the box there was) and messages; the communication diagram draws what it drew. Its
D2 imported on "Sign in" is a communication diagram of its own (#44): `read_diagram` there gives
`notation: umlCommunication` and the same messages, numbers and operation ("2: placeOrder()" a
call of `placeOrder`), and its D2 is the D2 it was read from. A Mermaid sequence diagram "Visit"
imported on the communication diagram with `ref Sign in(bob)` and `ref Bonus` (#45): its first ref
names the interaction of "Sign in" (`interaction_id`), its arguments left aside; the second names
none, and `read_diagram` says why: `no_interaction: no interaction is called "Bonus"`.

An agent's timing diagram (J115) is a person's: `add_state_change` on a view of no interaction is
refused, naming `create_interaction`; `create_view` with the `interaction_id` and `notation:
umlTiming` makes a timing diagram of it (`kind: interaction`), two bands. `add_state_change`
answers with the state change (its id, `lifeline_id`, `at`, `state`), `set_timeline` draws "Shop"
as a value lifeline, `add_time_constraint` answers with `{t..t+3}` from 0 to 3, `add_message`
with `at: 3` answers with its row and its time. The diagram it reads gives the `timelines`, the
`state_changes` in the order of time, the `time_constraints`, each message's `at`, and the key's
three entries of a timing diagram. `edit_state_change` moves "Waiting" to 4; onto the time of
another change of its lifeline it is refused, and so is a constraint that ends before it starts.
PlantUML writes `robust "Customer" as Customer`, `concise "Shop" as Shop`, `@4` with `Customer is
Waiting`, the message and the constraint. `delete_state_change` and `delete_time_constraint` take
them off; the sequence diagram shows "order()". `export_diagram` as `mermaid` or `d2` is refused:
"Mermaid has no timing diagram: export it as PlantUML", the same for D2 (issue #38).

An agent's profile (UML 15/15) is a person's: `define_stereotype` makes in one change (one
entry in the history) the profile on the Overview, drawn as a folder and applied to the
workspace, and on its profile diagram the stereotype with its tags, the metaclass and the
extension; it answers with the profile (its `view_id`) and the stereotype. `apply_stereotype`
answers with the box's stereotypes, tagged values and the profile's hints about it (`rows = many`
is no Integer); the card shows `table = orders` and `rows = 12`; a box that is no UML element is
refused. `read_workspace` lists the profiles; the XMI is valid, "Order" an instance of "Entity"
with both values.

An agent's OCL constraints (UML 10/15) are a person's: `add_constraint` puts `inv: self.age >= 0`
on the class "Person" as a note stuck on it and answers with its id, its name and that it parses; a
box that is not there is an error. `check_constraints` answers per constraint with its context and
level (`instances` for a class) and what each object says: "p1" with `age = -1` breaks it, "p2" with
`age = 5` holds it; `check_diagram` has the hint of the rule set `ocl` on "p1". `edit_constraint` to
`inv: self.age >=` answers with where it does not parse (line 1, column 17), which
`check_constraints` says too, and "p1" has no hint then; edited back, the hint is there again.
`delete_constraint` takes the note away, and with it the hint.

`check_constraints` says what #43 adds as the hints do: on "Account" the constraints `def:
overdrawn : Boolean = balance < 0`, `def: balance : Integer = 1`, `inv solvent: not overdrawn`; the
initial value `context Account::balance : Integer init: 0`; and `withdraw` with `pre enough: amount
<= balance` and `post: balance = balance@pre - amount`. A sequence diagram creates "acc" (`balance
= 100`) with `new`, then calls `withdraw(30)` and `withdraw(80)`. The first constraint has
`conflicts` (it defines balance, which the class has) and "acc" holds `solvent`; the initial value
is `clause_kind: init` at `new` and breaks (`said: 100`, `initial_value: 0`); at `withdraw(30)` the
precondition holds and the postcondition holds with `determines: {balance: 70}`, at `withdraw(80)`
the precondition breaks and the postcondition is undecided, with the reason; `solvent` is checked
again after each call (#44, with its `call`): it holds after `withdraw(30)` and is undecided after
`withdraw(80)`, the balance not known. `check_diagram` has `ocl.definition` on the note, `ocl.init`
and `ocl.precondition` on "acc".

`check_constraints` says what #44 adds: "Customer" (`vip`) and "Account" are associated as `owns`
(an account's `owner`, one; a customer's `accounts`, many), "acc" owned by "ann" (no VIP), "bob" a
VIP; on "Account" `context Account::transfer(to : Customer) post: owner = to` and `context
Account::upgrade() pre premium: owner.vip`, on "Customer" `inv few: accounts->size() <= 1`. The
sequence diagram "Move" calls `transfer(bob)`; "Month" uses it (`ref Move`) and then calls
`upgrade()`. The postcondition holds with `determines: {owner: 'bob'}`, on its own and walked into
from "Month", where its `call` has `via` the ref (its interaction, fragment and text); the
precondition of `upgrade()` holds, on the owner "Move" left. `few` holds on "ann" and "bob" in the
object diagram and is undecided after `transfer(bob)` (each time) and after `upgrade()`: which
accounts they have is not known, the reason says why. Then the profile "Persistence" gets «Entity»
(`table: String`) and on it `def: named : Boolean = table <> null` and `inv stored: named`;
"Customer" has «Entity» with a table, "Account" without: `check_constraints` says it holds on
"Customer" and breaks on "Account", and `check_diagram` has `uml.stereotype-constraint` on "Account".

An agent's import of XMI (J114, issue #37) is a person's: the classes and use cases come in where
the file's diagram had them, the diagram it reads is a UML class diagram with "Customer" a class
«entity», and the answer's `report` says "6 elements and 3 relationships read, laid out as in the
file. 1 InformationFlow skipped: not supported." What is no XMI is refused in words ("no UML
model"). Another tool's interaction overview (#42) comes onto the visible view, which the answer
names (`view_id`), with "4 elements and 3 relationships read, laid out as in the file.": the
diagram is an interaction overview whose node "Checkout" is an interaction use naming an
interaction `referred` calls "Checkout"; exported, that interaction is written whole, valid, with
the lifelines "Cart" and "Payments" and the messages "pay()" and "paid". Another tool's timing
diagram is a timing diagram of its own, which opens and which the answer names: its state changes
"Idle" and "Closed" at 0, "Waiting" and "Open" at 3, its constraints `{t..t+3}` and `{t <= 5}`;
exported, four state invariants.

While the workspace is shared and no agent has called yet, a neutral chip over the canvas says
"Sharing · waiting for an agent", also once a client has connected but called no tool; from the
agent's first tool call on it says "Agent connected" (with "working" while a tool call runs; no
gradient). It is a status for who cannot see it, and its title says how long sharing has
left ("Sharing ends in 60 minutes", 40 after twenty). When the hour is up, sharing ends: the chip
goes, the button is "Connect agent" again, the relay refuses the token, and a card says "Agent
sharing ended after an hour. Start sharing again to let the agent back in." With "Let agents in"
ticked no card comes: sharing starts again by itself, with a new token. In the dialog the MCP URL,
the bearer token and each block of a client's setup have a "Copy" button that says "Copied" once
it has put the whole text on the clipboard; the token is masked until "Show token". A card or line the agent changes is ringed in ink for a moment, and its change is
"Agent: …" in the history, also after a reload. On the way out of that workspace (another workspace
from the menu, a new one) a dialog asks first: leaving ends the agent's connection. "Stay"
changes nothing: the workspace, the chip and the token are as before. "Leave and stop
sharing" opens the other workspace, the chip is gone and the relay refuses the token.
Another diagram of the same workspace is no leaving, and without sharing nobody is asked; while
sharing, the question is asked whether or not an agent has called yet.
The MCP URL is `/mcp` of the app's own address, and the sharing dialog says what the agent
goes through: this server, or Cloudflare.

An agent takes a tutorial (Tutorial 3/11) with the learner, on the lesson beside the canvas: one
course, one step and one bookmark for both. `list_tutorials` gives each course with whether it can
be taken (`available`: both courses now), was started in this browser and is the open
workspace's (`here`). Where there is no course, `tutorial_status` says to use `start_tutorial`.
`start_tutorial` works only in an empty workspace: a course started from the app opens a
workspace of its own, which would end the pairing, so in a workspace with boxes it is refused,
saying so, and no lesson opens; a course not there is refused too (and one still being written, when there is one). Started, the
course's first checkpoint fills the workspace, the lesson opens at "Add the platform" and the
agent stays paired. `tutorial_status` gives the module (`index` from 0), every module with
`done`, the step (kind, number of its module's steps, text, hints, `done`), each check with
`pass` and, while it fails, `why`, and how many of the 6 steps are done. After the agent adds
"Ride Platform", `check_tutorial_step` passes the first check and says the platform has no
description, and the lesson ticks the same. `solve_tutorial_step` is "Do it for me": one change,
the lesson's checks done; a second call changes nothing; one undo takes it back. On the quiz,
the status gives its question and its options' ids and texts, never which is right or why, and
solving it is refused: the quiz is the learner's. Module 7 is refused; module 1 loads as the
lesson's jump does, at "Mend the line" with the line "uses" in place, whose check says "uses"
tells nothing; solving it labels the line "Finds and rents bikes with", and the status says the
lesson is still at that step, done. After the reload the agent's jump holds: the lesson opens at
the first step not done from module 1 on, "Sort the boxes" ("Module 2 of 3 · Who uses it · Step 2 of
4"), not at the quiz the learner left in module 0 before it. A sort answered wrong says which cards are misplaced
(`misplaced`: Ride Platform), never the group they belong in; a choice says whether it takes one
answer or several (`answers`). A jump to module 1 forgets the answers of its steps: 2 steps done,
those of module 0. In the learner's own module, with a box drawn, a jump to module 0 is refused,
saying to ask the user and to call again with `overwrite`; with it, Bike Share's start replaces the
diagram (#57).

An agent changes a box's kind with `change_box_kind` (J122): the plain box "Staff" becomes a
person and the container "Backend" (Go) a software system, each with its ID, its name and the line
between them, as `read_workspace` shows; the answer gives the new kind and `dropped`, what the new
kind could not carry, in words (`its technology "Go"`). With `shape` it takes that outline (a
container drawn as a cylinder), with `uml` a metaclass (a UML class), with `sysml` a SysML
metaclass (a part def, «part def» on its card; its UML goes), with the shape `icon` and an `icon`
a shape of a cloud's library (AWS Lambda, J76), as `add_box` adds one with `icons`.
An icon set of its own the agent brought in goes again with `remove_icon_set`, as with "Remove from the
workspace" in the picker (J183): "Shop" shows the placeholder, and undo brings the icon back. A box at the top made a
port is refused in words: a port stands on the border of a box.

An agent's import of MagicDraw's gates (#45) answers with the report "… 1 message skipped: on a
gate that binds to no message."; "Checkout" opens, and `read_diagram` gives "pay(30)" from "Shop"
to "Bank" its `gate` (`end: to`, `name: pay`, `ref_id` the ref) and "paid" from "Bank" its own
(`end: from`, `name: paid`); the ref lists its `gates`, "pay" `in` and "paid" `out`, each with its
`message_id`. In "Pay" the same messages are on its formal gates ("pay" `from`, "paid" `to`, no
`ref_id`).

Where agents reach Drillgram another way (an MCP portal in front), the deployment says how in
its own words: Markdown in `DRILLGRAM_AGENT_HELP` on the server, `AGENT_HELP` on the Worker,
given out at `/api/agent/help`. "Connect agent" then shows those words in place of its intro
and of the client tabs ("How to connect"): a list, "the portal" a link that opens in another
tab. It still says that the agent can delete boxes and move through the undo history, and once
sharing starts it still gives the MCP URL and the bearer token. Without them it shows its own
steps, also when nobody answers as asked (within 3 s). The app asks only when somebody goes for
"Connect agent": a page nobody shares from asks nothing (J62).

In step 38 the agent hears "Arranging was stopped at the diagram. Nothing was changed." and its next
call is answered. A call that is given up, as with the end of sharing or after the 30 s an agent's
call is waited for, ends the engine's work too, and "Arrange" is free again.

## J8 Tablet

Test: `apps/web/e2e/j8-tablet.spec.ts`. Tablet project only (touch).

1. Open the app.
2. Tap to add a person "Customer" and a software system "Online Shop".
3. Drag from "Customer" to "Online Shop" to connect them, and label the relationship
   "Places orders in".
4. Pinch to zoom in.
5. Reload the page.
6. In a fresh app, load the example and tap "Web Shop"; press "Edit" in the bar over it, then
   Escape. Tap "Analytics" twice, one tap right after the other. In a fresh app add the software
   system "Shop"; tap it, its "More actions", Escape, and "Shop" again, as quickly.
7. In a fresh browser load the example, tap "Key" and reload.

Expected: the pinch zooms the canvas in; after the reload both elements and the labelled
relationship are still there. A tap on a card selects it, and nothing else: the card shows its
buttons and, zoomed far out, its text under the finger once selected, and the tap is still the
card's, not that of a button that came there (it opened the box, or the card's form). Its
actions are its buttons and, below zoom 0.7, the bar over it ("Selected card"), whose "Edit"
opens the form. A double tap writes on the card, as a double-click does; two taps with another
press between them are no double tap, however quick: "Shop" stays selected and nothing is
written on it (J113's taps on a card, its "More actions", the menu and the card again opened the
box on a fast machine). On a slow tablet, where the first tap keeps the page busy for 600 ms, a
double tap still writes on the card: the half second counts from when the page has answered the
first tap, and each tap's time is when the finger touched the card, not when its click came
(CI's tablet stretched the two taps of a test past 500 ms). Below 1024 px (a tablet
in portrait) the key starts folded into its name, "Key", and covers no diagram; tapped, it opens,
and stays open after the reload (the browser keeps how it was left).

A third test: in the bar over the card ("Selected card"), zoomed far out, "More actions" is a
finger's size (40 px at least), as the bar's other buttons are, and has what the card's own "More
actions" has, the same list (`cardMenu.ts`): "Move into…" and "Change kind…" are a finger away,
each entry 40 px high at least, and each opens its dialog ("Move "Web Shop" into", "Change the
kind of "Web Shop""). A learner on a tablet found the card's own button a few px wide far out
(#57).

A fourth test: "Connect to…" in the bar over a selected card, zoomed far out, draws a line to the
card picked; while the line's form is open the bar waits, so it lies over no part of the form (it
covered the form's styles, #57). A finger reaches a card's actions in the journeys as it would
(`cardAction`): the card's own "More actions" while it is large enough, else the bar's.

## J9 Pan and zoom

Test: `apps/web/e2e/j9-pan-and-zoom.spec.ts`

1. Open the app and add a software system "Online Shop".
2. Zoom in (Ctrl + wheel on desktop, pinch on the tablet).
3. Pan by dragging the empty canvas.
4. Choose "Fit to screen".

5. Zoom out three steps, then in again; then out one step.
   In a fresh app: add "Online Shop" ("Sells books") and "Warehouse" with a description of a long
   sentence, "Fit to screen", zoom out three steps, select "Warehouse", zoom back in.
6. In a fresh app: load the example; then "Fit to screen". Reload.
7. Select "Web Shop".
8. In a fresh app: load the example, add a software system "Customer Relationship Management
   Integration Platform", "Fit to screen", point at its name; then select "Web Shop".
9. On a 1440×900 screen: load the example and "Fit to screen".
10. In a fresh app: add the software systems "Online Shop" and "Warehouse", move "Warehouse" well
    away (to the right; on a tablet, down), connect them ("Sends orders to") and zoom out step by
    step until below 0.4.
11. On a touch screen: put two fingers on exactly one point and move them together, then pinch.

Expected: zooming makes the element larger, panning moves it (two fingers in one point too, which
leave the zoom as it is), and after "Fit to screen" the whole
element is inside the canvas. Zoomed out below 0.9 a card says its name larger: at
least 12 px of the screen, down to the zoom where 34 px of the diagram (three lines in a card) is
the most it takes. Its description (11 px of the diagram, under 10 px of the screen there) is
drawn larger too, at 10 px of the screen or more, never larger than the name, and shows only
where it fits the card whole under the name, what else the card shows and the badge of a box
with parts: "Sells books" stays three steps out and one step out (0.83); the long sentence of
"Warehouse" waits, never cut short, selected too, and is back once zoomed in. The name takes the card's width: on a laptop
(1440×900) "Recommendations" stays on one line; a word longer than that goes on in the next
line, never cut off; a name written as one word ends a line where one of its words begins
("PerMinute" / "Tariff", #62); a name longer than three lines ends in "…" and says itself whole where it
is pointed at (its title). The kind stays: its chip at 12 px of the screen or more, in the kind's
colour (a person's is not a system's), and the card's top edge in that colour, an external
system's in grey. The chip stands where a box without parts opens: the magnifier does not peek out
from under it; a box with parts has its badge instead (J123). A long word is not broken where
it would leave fewer than 3 letters on a line ("Managemen/t"): it is broken only where it does
not fit at its smallest, and then at a letter 3 or more from either end; on 1280×720, 1024×768
and 1440×900 no name of the example has a line of 1 or 2 letters. Further out, below 0.7, a
line's label says its words without the technology ("Places orders in" of "Places orders in
[HTTPS/JSON]"), drawn larger, wherever it has room (J130, #77): at 10 px of the screen or more,
never larger than a card's name (34 px of the diagram, so down to about 0.3; further out they
wait), where the engine put it or beside its own line, at most 4 px of the screen off it and
never on it (#79), on no card, no other label and no frame's line, inside what a fit shows (or
the air it leaves), with the ends of its line in sight, crossing no other line where it can
(`canvas/farLabels.ts`). One without room waits, where a pointer can show it. Pointed at with a
mouse, chosen (pressed, or tapped), or with a card at one end selected, a label says all it says,
at 11 px of the screen or more, placed anew where it has room (step 10: "Sends orders to" grows
from 10 to 11 px as "Online Shop" is selected); a finger's tap leaves no pointing behind. A
flow's steps and a communication's messages stay at their own size;
a sticky note
keeps its words. The selected card keeps its far look too (a description that does not fit
waits): the bar over it (J98) says its kind and description in a line, cut short with "…" and
whole in its title. In step 6 no
card lies under the key or the title, as the diagram opens and after the fit: the fit keeps
clear of the key only where a card would land under it, and uses the free height (#78). A fit
never goes further out than where a card's name is 12 px of the screen (0.353): where the whole
does not fit there (the example on an upright tablet), it shows the part that reads, no card cut
by the canvas's edge, and says "The whole diagram does not fit this screen: drag to see the
rest."; beside a lesson the course's diagram is still shown whole, as small as it takes. After a
reload the diagram is shown so again, not the top left corner of it at full size. The title has a faint ground of
the canvas, so a card panned under it does not print through.

## J10 Reuse an object on a second diagram

Test: `apps/web/e2e/j10-reuse-an-object.spec.ts`

1. Open the app and add a software system "Online Shop".
2. Add a view "Payments" of the Overview, without the cards of the first one ("Structure").
3. Add the existing object "Online Shop" to it.
4. Rename it to "Web Shop" there and go to "Structure".
5. Undo there and go to "Payments".
6. Redo there, reload the page and go to "Structure".

Expected: both diagrams show the same object of the model, one card on each. "Structure" shows
"Web Shop" and no "Online Shop"; one undo gives the old name back on both, one redo the new one, and
it is kept over a reload.

## J11 Find anything with the search

Test: `apps/web/e2e/j11-command-palette.spec.ts`

1. Open the app, add a software system "Online Shop", open it and add a container "Web App".
2. Go back to the Overview.
3. Press Ctrl+K (Cmd+K on macOS), type "Web" and press Enter.
4. Add a container "Database", click the empty canvas, search for "web a", press Enter, then
   Delete.
5. In a fresh app with the software systems "Online Shop" and "Billing": click the search field
   in the header, type "bill", then something no object is called, then press Escape.

Expected: after step 3 the diagram inside "Online Shop" is open and shows "Web App". In
step 4 the search selects "Web App" on the open diagram: Delete removes it and leaves "Database".
Both times
the found card comes to the middle of the canvas, at the zoom the diagram has. In step 5 the field has the cursor at once and lists both objects; "bill" leaves "Billing" (a
part of the name is enough, capitals do not matter); a text that fits nothing says "No object
found."; Escape closes the search.

## J12 Tags and perspectives

Test: `apps/web/e2e/j12-tags-and-perspectives.spec.ts`

1. Open the app and add the software systems "Online Shop" and "Payment Service", connected.
2. Tag "Payment Service" with a new tag "PCI" in a new group "Compliance" ("Tags" in "More actions" on its card).
3. Focus on the tag "PCI", then leave the focus.
4. Hide the tag "PCI"; reload; show it again.
5. In another workspace, add "Warehouse" too; tag "Online Shop" "Team A" and "Payment Service"
   "Team B", both in the group "Ownership", and "Payment Service" "PCI" in "Compliance". Tag
   "Online Shop" "Team B"; undo.
6. Pick the perspective "Ownership"; export the SVG; reload.
7. Rename "Team A" to "Storefront" and delete the group "Compliance" in the panel; undo. Switch
   the perspective off.

Expected: tags are model data (C4 book, ch. 12: perspectives, after Woods and Rozanski). A tag
stands in a group; a box has at most one tag of a group, as a perspective shows one value of its
group on a card ("Ownership: Team A"): another tag of the group takes the place of the one it had.
The card's "Tags" opens its form ("Tags of Payment Service"): the tags it has, each to take off,
and "Tag group" and "Tag name", which offer those there are and make new ones. Tagging, taking a
tag off, renaming and deleting a tag or a group are changes of the workspace: in the history
("Tagged "Payment Service" PCI (Compliance)"), undone like any, kept over a reload and seen by
whoever shares it. The panel "Tags and perspectives" (an entry of "Model views" with the controls of the
view) lists the groups with their tags and how many boxes have each. "Focus PCI" shows only the
boxes with that tag, "Hide PCI" hides them; a line to a box that is not shown goes with it.
"Perspective Ownership" puts on every card its tag of the group as a badge, with the tooltip
"Perspective: Ownership - Team A", fades the cards without one, and the key says "Perspective:
Ownership", each tag with its colour and "No tag of Ownership". Focus, hide and the perspective
are the reader's settings, kept in this browser for the workspace like the lock (J66): no change
of the workspace, on every view until switched off. Without a perspective the cards show no tags.
The SVG and PNG draw what is shown, badges and key included. An agent tags and untags boxes and
renames and deletes tags and groups (J7); `read_workspace` lists the groups with their tags and
each box its tags.

## J13 Tell a flow

Test: `apps/web/e2e/j13-flow.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/FlowJourney.swift`, `apps/apple/DrillgramUITests/FlowChangeJourney.swift`

1. Open the app and draw the J2 diagram ("Customer" places orders in "Online Shop").
2. Press "New flow" beside the views' tabs and add the flow "Place an order".
3. Add three steps along "Places orders in": "Submits the cart" (HTTPS), "Confirms the order" as
   a reply, "Pays". Draw a connection from "Online Shop" to "Customer" on the flow.
4. Change the text of step 3 to "Pays by card", move it up, delete step 2 and undo.
5. Press "Play flow", go to the next step with the button and with the arrow key, back with
   the other arrow key, and stop with Escape.
6. Open the history; reload the page.
7. Export the flow as SVG, Mermaid and D2.
8. Go to the Overview's "Structure", open "Online Shop", go back, and delete the connection
   "Places orders in"; go to the flow and undo.

Expected: a flow is C4's dynamic diagram (c4model.com: how elements of the static model work
together at run time for one feature or use case, as numbered interactions). It is a view of its
own, with a tab beside the box's views and the title "Dynamic View: Overview - Place an order" (J93), and starts
empty. Each step goes along a connection of the model, in its direction or back (a reply), with a
text and technology of its own; the ends of a step come onto the flow as cards. Only the steps
are drawn, never the connections of the model: one line per pair of cards and way round, which
lists its steps by their numbers ("1. Submits the cart [HTTPS] / 3. Pays"), and the key says
"Step, numbered in order". The list "Along" offers only the connections drawn on the diagrams
of the flow's box and those between its cards, and finds one by a word typed into it (third
test: "charg" leaves "Charges through"); picking one puts the cursor in the step's text. One deep
inside a box shows only for a word, under "Elsewhere in the model" ("calls" finds "Web App to
API: Calls"); once a step goes along it, its ends are on the flow and it is in the list. A connection drawn on the flow picks it for the next step (here as a
reply) and puts the cursor in the step's text. The list of steps is changed in place: text,
order, delete, and one undo brings a step back. Playing says "Step 1 of 3" and the step's text
in a status, marks the step in the list and its line on the canvas, and goes on with "Next
step", the arrow keys and stops with Escape. The history names each change ("Added step 1
"Submits the cart" to the flow "Place an order""), and the flow is there after the reload. The
SVG is the flow as drawn, with its key; Mermaid (`.mmd`) and D2 write a sequence diagram: the
cards as participants, the steps as messages in their order, a reply dashed. The step texts are
said nowhere else: the connection keeps its label on the Overview, and the diagram inside
"Online Shop" says nothing of them. A deleted connection takes its steps along, and the history
says so ("…, and 3 steps of the flow "Place an order""); undo brings them back. After Arrange,
"Fit to screen" shows every card and every label of the steps whole, beside the list of steps and
not under it (second test: four cards, long step texts).

A deleted step takes off the flow the cards it alone brought: its ends that no other step goes
through (fourth test: "Payments", reached only by step 2, goes with it; "Online Shop" stays for
step 1). A flow shows only what takes part. Cards that were no end of the step stay, the box stays
in the model and on its other views, the history names it ("Deleted step 2 "Charges the card" of
the flow "Place an order", and its card "Payments""), and one undo brings step and card back. An
agent's `delete_flow_step` does the same (J7).

## J14 Free-form flowchart

Test: `apps/web/e2e/j14-free-form-flowchart.spec.ts`. Wanted, not built: a `test.fixme`.

1. Open the app, pick "C4 diagram" under "Notation" and add the software system "Online Shop".
2. Add a view "Checkout" without its cards, and make it a free-form diagram: "Any shapes" under
   "Notation".
3. From the Basic shapes add a pill "Start", a box "Validate cart" and a decision "In stock?".
4. Connect "Start" to "Validate cart" and "Validate cart" to "In stock?".
5. Drag "Validate cart" down, then back until it is almost level with "Start".
6. Reload the page.

Expected: "Checkout" is no C4 diagram, though the Overview is one: its title is "Overview:
Checkout". "Validate cart" snaps level with "Start"; after the reload all three shapes, both
connectors and the title are still there.

Not yet: step 2. A view that is added takes on the notation of the Overview (J93), and "Notation"
offers "As around it: C4 diagram" there, not "Any shapes"; the title says "System Landscape View:
Overview - Checkout". The rest works, and all of it in a workspace drawn in no notation. Whether a
person says "free-form" there or as they add the view is for who builds it.

## J15 Diagram as code

Test: `apps/web/e2e/j15-diagram-as-code.spec.ts`

1. Open the app and import a Mermaid C4 diagram (File menu, "Import", then "Mermaid", paste,
   "Import diagram") with a person "Customer", a software system "Online Shop" and the
   relationship "Places orders in".
2. Rename "Online Shop" to "Web Shop".
3. Export the diagram as Mermaid.
4. On a diagram with "Billing", import a D2 file (as the D2 export writes it) with "Online Shop"
   framed around the containers "Web App" and "API".
5. Import a Mermaid file with a line the app does not read.

Expected: the import dialog of a format opens with the cursor in its text area, and it stays there
as the menu closes: what is pasted at once goes in (every journey that imports pastes so). After
the import both elements and the relationship are shown; the export downloads a
`.mmd` file that names "Web Shop". The D2 import puts "Customer" and "Online Shop" beside
"Billing", with a line from "Customer" to "Online Shop" that says "Shops in" (it was made
inside and shows one level up), and the diagram inside "Online Shop" holds "Web App" and "API" with "Calls [HTTPS]", and
"Customer" outside the frame with "Shops in"; one undo takes the whole import back. A text
longer than the window scrolls inside its box, so the button to import it stays on screen. A
text that is plainly another kind of diagram (a Mermaid sequence diagram) is said to be that,
instead of a complaint about its first line: a Mermaid sequence diagram comes in as a sequence
diagram of its own (J107, #42).

A Mermaid flowchart (`flowchart` or `graph`) is read, whichever format was chosen: every node is
a box named by its label, every subgraph a box with its nodes inside (a subgraph inside a
subgraph too), every arrow a connection with its text. The outermost boxes come onto the open
diagram; the diagram above shows a line where two boxes are connected by what is inside them.
A node's shape is kept (J53), and since J185 its fill and its arrows' dots and dashes. The import lays the boxes out with the lines the diagram will draw:
one per pair of boxes and way round, with its text or how many it stands for, so two boxes side
by side have the room for that text between them (fifth test). What else says how the flowchart looks is left out and said in the report (J185): directions,
links that are not drawn (`~~~`) and subgraphs without a name, whose nodes stand in the box
around them. One undo takes the import back. The unreadable
file is refused with its line number ("Line 3") and nothing is added.

## J16 Draft a future state

Test: `apps/web/e2e/j16-draft-and-versions.spec.ts`

1. Open the app, add a software system "Online Shop" and save a version "Shop only".
2. Start a draft "Add payments" and add a software system "Payment Service" in it.
3. Leave the draft.
4. Merge the draft.
5. Revert to the version "Shop only".

Expected: outside the draft "Payment Service" is not shown until the merge; after the merge it is
shown; after the revert it is gone again.

## J17 Comment on the diagram

Test: `apps/web/e2e/j17-comments.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/CommentJourney.swift`

1. Without a server: add a software system "Online Shop". Press "Comment" in the toolbar and
   click "Online Shop". Give your name, "Ada", write "Who owns this?" and post it.
2. Move "Online Shop", reload, open the comment and reply "The shop team.". Undo, and open the
   history.
3. Comment on the empty canvas beside the card: "Is payment missing?".
4. Resolve "Who owns this?". Open "Comments" in the top bar and reopen it. Delete "Is payment
   missing?".
5. With a server: comment as the user who is signed in; lock the workspace and comment again. The same as
   somebody whose account has no name, and once more with the account's address for a name.
6. Share the workspace as "Ada"; Ben joins and comments on "Online Shop"; Ada replies.

Expected: a comment is a pin on the canvas, a speech bubble with the first letter of its
author's name, in a colour that goes with that name; one placed on a card goes where the card
goes. Without a server the app asks for a name with the first comment only and keeps it in the
browser: the name "Share" starts with too. Opened, a pin shows its comments, each with its
author, time and text, and takes a reply. Comments are no change of the diagram: undo, redo
and the timeline leave them alone and the history does not list them, but they are in the
workspace's log all the same: they survive a reload, go along in a workspace file and reach
the others in a shared session at once. A resolved comment leaves the canvas and is in
"Comments" under "Resolved" only, where it can be reopened; a deleted one is gone. With a
server the author is the user who is signed in, and in a shared session the name somebody
shares or joins with: nobody is asked. The address of the account is never the author: who has no
other name there goes by the one the browser keeps, or is asked for one like without a server.
Comments written before stay as they are. A locked workspace still takes comments. Escape lets go
of the comment being placed or read and of nothing else: "Comments" beside it stays open, and
the next Escape closes it.

## J18 A connection made inside a box shows one level up

Test: `apps/web/e2e/j18-connections-one-level-up.spec.ts`

1. Open the app and add the software systems "Online Shop" and "Payment Service".
2. Open "Online Shop" and add the containers "Web App" and "API".
3. Add the existing object "Payment Service" to this diagram.
4. Connect "Web App" to "Payment Service" ("Starts payment") and go back to the Overview.
5. Inside "Online Shop" connect "API" to "Payment Service" ("Confirms payment"); go back.
6. Delete "Starts payment" inside "Online Shop", go back; delete "Confirms payment", go back.
7. On a new workspace: connect "Online Shop" to "Payment Service" on the Overview first, then
   open "Online Shop", add "Web App" and connect it to "Payment Service".

Expected: after step 4 one line runs from "Online Shop" to "Payment Service" on the Overview,
with the label of the one connection it stands for, "Starts payment" (C4 labels every
relationship). The second connection adds no line above: the line says "2 connections". The
line stays while one of the two is left, saying that one, and goes with the last. In step 7 the Overview keeps the one line that was drawn there, with its label: a part
that takes a connection of its box makes no second line between the boxes. Such a line is
drawn with a stroke of its own, a long dash and a short one, which none of the line styles a
person picks (J85) has: the key's entry "Relationship of their parts, one level down" draws its
sample so, and so does the SVG export, line and key.

## J19 Work together on one diagram

Test: `apps/web/e2e/j19-work-together.spec.ts`. The steps below, by a link and a typed name, are
the app's without a server (`browser-only`). With a server working together is by account
(#86, J134), and the same file has that build's variants of them (see the end of this entry).

1. Ada opens the app, adds a software system "Online Shop", presses "Share" in the File menu, enters her name
   and presses "Start sharing". She gives the share link to Ben.
2. Ben opens the link in his own browser, enters his name and presses "Join".
3. Ben adds a person "Customer". Ada renames "Online Shop" to "Web Shop".
4. Ben moves his mouse over "Customer". Then he opens "Web Shop", moves his mouse and adds a
   container "Web App". Ada opens "Web Shop".
5. Ada presses "Stop sharing" under File, "Share", and reloads. Ben presses "Try again".

Also: Ben presses "Leave" under File, "Share", opens the link again and joins; Cleo joins too and
adds "Customer"; Ada goes to another workspace. Also: open a link nobody shares. Also: Ben's
browser connects to no other one directly (WebRTC is switched off in it); he joins, changes,
points, opens a box and reloads; Dana, whose browser is the same, opens the link without what
is after its "#". Also: Ben's browser and Ada's connect directly, and the first thing hers says never arrives;
he joins and adds "Customer", and she renames "Online Shop". Also: the connection between Ben and Ada breaks; Ada adds "Billing", and Ben presses
"Try again". Also: Ben adds cards while nothing reaches Ada any more, before his browser notices. Then
he presses "Try again": at once; after Ada added a card; under another name; after she stopped sharing.
Also: what shares a workspace has not come when Ada presses "Start sharing"; she adds "Customer" while it is on its
way, it does not come, and she presses "Try again". The same for Ben, who presses "Join".

Expected: the link is an address of the app, `/s/<a name of 22 letters>#<a key of 22
letters>`. It leads to a page
that asks who is there before it shows anything; the name is asked once and kept in the
browser. Then Ben has Ada's workspace before him. Without a reload each sees what the other
does, and each sees who is there: a dot for everybody in the top bar, in a colour of their
own. A change of one made after the other's is no conflict: nobody is told that something was
not kept. Ada sees Ben's pointer with his name where he points, on the same card whatever
part of the diagram she has on screen, and only while he is on the diagram she has open and
has his mouse on its canvas; nobody sees a pointer of their own. Ben's address stays the
session's when he opens a box (`/s/<name>/view/<view>`). Only Ada can empty the workspace.
When Ada stops sharing, or leaves the workspace, the guests are told that the session is over;
the workspace stays in her browser with everything that was done together, and the link leads
to nobody ("Nobody is sharing here right now"), as a link nobody ever shared. A guest who
leaves is back at his own diagrams (Home, J132), and is gone for the others with his pointer. What one
guest does, the other guests see too.

When the connection breaks, Ben is told that it did, and not that Ada stopped; for Ada he is gone.
What he did before is in her workspace and she goes on sharing, so "Try again" takes him back in by
the same link, to all that both did.

What Ben did as it broke may not have reached her: the page says how many of his changes did not, as
far as his browser knows, and what each was. They wait on that page alone, nothing is stored in his
browser. "Try again" under his name passes all of them on, in their order, and none twice. Where Ada
went on meanwhile her workspace counts, and a card names each change that was not kept; it stays until
he closes it. Under another name nothing is passed on, and a card says what was not. When Ada stopped
sharing there is no way back: the page says so, and to make the changes again under a new link.

Two browsers that find no direct way to each other work together all the same, through the
site: everything is as with a direct way, and of what passes the site nothing can be read
there (no name of a card, no kind of a shape). Every address inside the session keeps the
key after its "#", so a reload joins again. Without the key such a browser is told that
there is no way to the other one. So do two whose direct way opened and then says nothing for 3 seconds: Ben
is in the workspace, and is one person there, in the colour he came with; the console of his browser says
which way was given up.

Not yet: two changes made in the same moment (the later one is not kept, and its maker is
told), undo of one's own changes only, and a session that outlives the tab of who shares.

With a server (since #86): Ada makes Ben, a user of his own, an editor of her workspace under
"Share" and he opens its address; nobody types a name. They see each other by the names of their
accounts, each other's changes and pointers as above, Ben's address is the workspace's
(`/w/<id>/view/<view>`) when he opens a box, and only Ada, the owner, can empty it. When Ben
closes his tab Ada sees him and his pointer go, and goes on. Also: Ben's browser connects to no
other one directly; everything works the same through the server's room. Also: an old address
`/s/<room>` leads Home (J132), with nothing asked.

## J20 A diagram that explains itself

What c4model.com asks of every diagram: a title, a key, and elements and relationships that say
what they are (see [agents/c4.md](agents/c4.md)).

Test: `apps/web/e2e/j20-diagram-explains-itself.spec.ts`

1. Open the app and add a software system "Online Shop" with the description "Sells books to
   customers".
2. Add an external software system "Payment Provider".
3. Open "Online Shop" and add a container "Web App" with the technology "Vue 3".
4. Add the existing object "Payment Provider" and connect "Web App" to it with the label "Starts
   payments with" and the technology "HTTPS".

Expected: the first diagram is titled "System Landscape View: Overview" (J93), "Online Shop" shows its
description and "Payment Provider" is marked as external. The diagram inside "Online Shop" is titled
"Container View: Online Shop", "Web App" shows "Vue 3", the relationship shows its label and "HTTPS",
and the key names every kind of object on the diagram.

## J21 Start from an example

Test: `apps/web/e2e/j21-start-from-an-example.spec.ts`

1. Open the app.
2. Choose "Open the bookshop example".
3. Open "Web Shop", then "Shop API", and its view "Checkout".
4. Go back to the Overview and open its view "Deployment", then "Structure" again.

Expected: the Overview shows a made-up bookshop with its people, its own software systems
and external ones such as "Card Processor", all on screen: every card whole, with air to the
edge of the canvas, and none under the toolbar, the minimap or the title. Where all of it does not
fit at a zoom whose names are 12 px of the screen (an upright tablet), the part that does, no card
cut by the edge, and the status says the rest is a drag away (#78). The diagram inside
"Web Shop" shows "Shop API", its frame whole on the screen too. The example is drawn in the
notation C4 (J93): that diagram is titled "Container View: Web Shop". Once something is on the Overview, the example is no longer offered.
"Shop API" has a flow (J13), "Checkout": five numbered steps along its connections, one of
them a reply ("3. Starts the payment [HTTPS/JSON]"). The Overview has a second view,
"Deployment" (J51), where the shop runs: the containers "Shop API" and "Product Database" in
frames for C4's deployment nodes, typed ("Deployment Node: …"), drawn as AWS and Kubernetes
draw them (J77) and standing inside each other (J79), with the infrastructure node "Load
Balancer" (J82) in front of the API, all on screen. The Overview's "Structure" has no load
balancer: it stands on "Deployment" only.
A change log written on the example before it had the flow and the deployment view keeps the
example as it was then (its first edition), so the changes after it name the same views and
connections.

Also: open the app and press "Add your first box". The empty workspace offers one main action,
"Add your first box" (the ink button), then "Open the bookshop example", then "Take the tour";
the catalogue of examples (J90) is in File, Import. "Add your first box" opens "Add shape"
with its search taking what is typed.

Also (#90): open the bookshop example, select "Web Shop" and press Delete; press "Delete" in the
question; search for its containers and components; undo. The question says all that goes, counted
by the delete itself: "Deletes Web Shop, its 6 containers and 4 components, 2 diagrams, the flow
"Checkout" (5 steps) and 14 connections, and takes them off 1 view." (the view "Deployment"). The
change chip says "Deleted "Web Shop"", Search finds none of the ten, and one undo brings all of
it back.

## J22 Focus on one object

Test: `apps/web/e2e/j22-focus-on-one-object.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/FocusJourney.swift`

1. Open the app and add a person "Customer" and the software systems "Online Shop", "Mail Server"
   and "Billing".
2. Connect "Customer" to "Online Shop" ("Buys in") and "Mail Server" to "Billing" ("Sends invoices
   for"). Add the software system "Archive", connected to nothing.
3. Click "Online Shop".
4. Click the empty canvas, then "Archive".

Expected: after the click on "Online Shop", it and "Customer" and the relationship between them
stay clear; "Mail Server", "Billing", "Archive" and the other relationship fade, to 0.55: stepped
back, still readable. The relationship of the
selected card shows which way it runs: dashes flow along it from "Customer" to "Online Shop",
also with "Customer" selected (with reduced motion they stand still). They cost the page nothing once they run (`j193-a-hand-on-a-large-diagram.spec.ts`), and
stand still too where many lines show them (`MANY` in `canvas/runningDots.ts`). After the click on the
canvas everything is clear again and nothing flows. "Archive" is connected to nothing, so with it
selected nothing fades.

## J23 Cards snap to a free place

Test: `apps/web/e2e/j23-snap-to-a-free-place.spec.ts`

1. Open the app and add the software systems "Online Shop" and "Billing".
2. Start dragging "Billing" and hold it on top of "Online Shop".
3. Release it.
4. Reload the page.

Expected: while "Billing" is held, a preview shows where it will land, and that place is clear of
"Online Shop". On release "Billing" sits exactly where the preview was, at least 20 px from "Online
Shop" and on the 20 px grid, and it is still there after the reload. Two cards never overlap.

On a very large card, or in the middle of a dense diagram, there may be no free place near: none
within 2,000 px to each side. Held there, the preview is where the card stood. Let go, it goes back
there and an error card says why: "There is no free place near there, so the card stays where it
was." Of several cards dragged together none moves when one of them finds no place.

## J24 Room for the label

Test: `apps/web/e2e/j24-room-for-the-label.spec.ts`

1. Open the app and add the software systems "Online Shop" and "Billing".
2. Connect "Online Shop" to "Billing" with the label "Sends every paid order with its invoice
   lines to".
3. "Billing" sits too close for the label. Drag it a little to the right and release it.

Expected: wherever "Billing" lands, the whole label is clear of both cards. (Level with "Online
Shop" that takes the label's width between them; on a diagonal the cards may be closer. Which of
the free places is the best one is not decided yet: the nearest wins.)

## J25 Connectors go around cards

Test: `apps/web/e2e/j25-connectors-go-around-cards.spec.ts`

1. Open the app and add the software systems "Online Shop", "Billing" and "Warehouse". They land
   side by side, "Billing" in the middle.
2. Connect "Online Shop" to "Warehouse" with the label "Sends parcels to".
3. Drag "Billing" far down, out of the way.
4. Drag "Billing" back up to where it was and hold it there.
5. Release it.
6. Drag "Warehouse" onto "Billing" and hold it there.
7. Import an Excalidraw drawing of the same three, "Online Shop" connected to "Warehouse", with
   forty more cards in a row below, each connected to the next. Give "Billing" a
   description; rename it, change the description, undo both; then delete it.

Expected: the connector never runs through a card that lies still. After step 2 it goes around
"Billing". After step 3 it is one straight line. In step 4, while "Billing" is still held, the
connector already bends around the place where "Billing" will land. After step 5 it goes around
"Billing". In step 6 "Warehouse" cannot land on "Billing": an outline shows where it will land,
and the connector runs to that outline, not to the card under the pointer. The ways of the
lines are worked out off the page's thread, which on a big diagram takes seconds while the page
goes on: in step 7, a diagram too big to lay its lines at once, the canvas says its lines are
being laid (`aria-busy`) until the connector runs its new way, one straight line. The
description makes the card higher, and they are laid anew; a new name, other words as long and
undoing them change no card's size or place: no line is laid, and the canvas does not say so.
It says so too while the engine itself is still loading, 5 s at the most (J63). The page loads
the engine once: what lays the lines is given it. A small diagram's lines are laid at once, in
step with a dragged card.

## J26 Cards snap to the grid and line up

Test: `apps/web/e2e/j26-cards-snap-and-line-up.spec.ts`

1. Open the app and add the software systems "Online Shop", "Billing" and "Warehouse".
2. Drag "Online Shop" to below "Billing", a few pixels beside its column, and hold it there.
3. Release it.
4. Drag "Online Shop" 70 px to the right and hold it there.
5. Release it.

Expected: a dragged card moves in steps of the 20 px grid, not smoothly. In step 2 "Online Shop"
sits exactly in the column of "Billing", and a guide line through both cards shows that they are
in line. After step 3 the guide is gone and the card is still in the column. In step 4 the card
is on the grid but in line with no other card, and no guide shows. After step 5 it stays where
it was held: lining up is offered, never forced.

A group of selected cards dragged together shows the guides as well: one for every card of the
group that comes in line with a card that stays (second test of the file).

## J27 Equal distances show while dragging

Test: `apps/web/e2e/j27-equal-distances.spec.ts`

1. Open the app and add the software systems "Online Shop", "Billing" and "Warehouse". They land
   in a row, the same distance apart, "Billing" in the middle.
2. Drag "Billing" down, out of the row, and release it.
3. Drag "Billing" back up to its place between the other two and hold it there.
4. Move it 20 px to the right, still holding.
5. Release it.

Expected: in step 3 both gaps, left and right of "Billing", are marked: they are equally wide. In
step 4 the gaps differ and no mark shows. After step 5 no mark shows and "Billing" stays where it
was held.

## J28 Labels sit beside their connector

Test: `apps/web/e2e/j28-labels-beside-connectors.spec.ts`

1. Open the app and add the software systems "Online Shop", "Billing" and "Warehouse".
2. Connect "Online Shop" to "Billing" with the label "Pays".
3. Connect "Online Shop" to "Warehouse" with the label "Ships parcels with".

Expected: both labels can be read in full. Neither lies on a card, on a connector's line (its own
included: the label sits beside the line, which stays visible from end to end) or on the other
label.

In a fresh diagram, add "Online Shop" and "Billing" and connect them with the label
"Sends every paid order with its invoice lines to". The label is fully visible at the existing
card positions, even though it is wider than the gap.

## J29 A dropped card lands in line with its connection

Test: `apps/web/e2e/j29-dropped-card-lands-in-line.spec.ts`

1. Open the app and add the software systems "Online Shop" and "Billing".
2. Connect "Online Shop" to "Billing" with the label "Pays".
3. Start dragging "Billing" and hold it on top of "Online Shop": 40 px to the right of and 40 px
   below where "Online Shop" lies.
4. Release it.

Expected: while "Billing" is held, the preview shows it straight below "Online Shop": in the same
column, with the gap connected cards keep. That is not the nearest free place, which lies 40 px
out of line. On release "Billing" sits exactly where the preview was, and the connector between
the two is one straight, upright line.

## J30 Connectors run at right angles

Test: `apps/web/e2e/j30-connectors-run-at-right-angles.spec.ts`

1. Open the app and add the software systems "Online Shop" and "Billing".
2. Connect "Billing" to "Online Shop" with the label "Charges for".
3. Start dragging "Billing" and hold it below "Online Shop", 60 px out of line to the left, with
   100 px between the two.
4. Release it.

Expected: every piece of the connector is upright or level, while "Billing" is held and after it
is released. The connector has bends: the two cards are not in line. It is never one slanted line
from card to card.

## J31 Go back along the timeline

Test: `apps/web/e2e/j31-timeline.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/HistoryJourney.swift`

1. Open the app, add the software systems "Online Shop" and "Billing" and connect "Online Shop"
   to "Billing" with the label "Pays".
2. Open the history.
3. Drag the timeline back to the first change and hold it there.
4. Let go.
5. Redo twice.
6. Undo twice and add a software system "Warehouse".
7. In a fresh app: draw step 1, undo once, reload the page and open the history.
8. In a fresh app, on a desktop: draw step 1, open the history and turn the wheel over the
   timeline, one notch up and one down.

Expected: in step 2 the change log lists the three changes in order, each with what changed and
when. In step 3 the diagram shows only "Online Shop", and still does after step 4, viewing the past
(J149): "Viewing change 1 of 3". After step 5 "Billing" and the connector are back and the bar
is gone: Redo reached now. In step 6 the history says "A change now drops the 2 later changes."
after the two undos, and after the change the change log has two changes: the two that were
undone are dropped. In step 7 the change log still has its three changes after the reload,
the connector is still undone, and redo brings it back. In step 8 the wheel takes the connector
away and brings it back.

## J32 Arrange lays the diagram out

Test: `apps/web/e2e/j32-arrange.spec.ts`

1. Open the app and add the software systems "Online Shop", "Billing", "Warehouse" and
   "Mail Service".
2. Connect "Online Shop" to "Billing" with the labels "Pays" and "Asks for refunds", and
   "Billing" to "Online Shop" with "Confirms payments". Connect "Online Shop" to "Warehouse"
   with "Ships with" and "Warehouse" to "Mail Service" with "Notifies through".
3. Press "Arrange".
4. Undo, then redo.
5. Have the system ask for less motion, and undo.
6. Press a card while it is on its way to its place.
7. With a layout engine that works without an end: press "Arrange", then "Stop arranging"; press
   Shift+A, then Escape; press "Arrange" twice as a double click, then "Stop arranging". Have the
   engine answer and press "Arrange".
8. With such an engine again, press "Arrange" and make another workspace.
9. Import a draw.io file with three boxes whose widths and heights are parts of a pixel, and press
   "Arrange".
10. On a diagram of 25 cards, in a browser with four processor cores: press "Arrange", then "Stop
    arranging"; have the engine answer and press "Arrange". Undo, and arrange it with two cores.
11. Pull a card of two that are not connected 40 px taller, and press "Arrange". Then give it a description.

Expected: the press in step 3 shows at once: the button and the diagram are busy while the
engine works, and at rest again when the cards are in place. While the engine works the cards
shuffle on the spot, then they glide; the lines step back until the cards stand. After step 3 the cards stand where the layout engine puts them (TALA's layout, the
best of its three seeds, then finished card by card: a card moves where its own lines are
shorter). "Online Shop" and "Billing", which share three connections, are 160
high; "Warehouse" and "Mail Service" keep their size. No two cards are closer than 20 px, and
every connector runs at right angles. Undo puts every card back where it was, at its old size;
redo arranges it again; both times the cards glide and the diagram is busy meanwhile.
For who asked for less motion no card shuffles or glides: it is in its place at once. A press in
step 6 is for the card that was under the pointer: it is selected, and every card is in its place
at once.
While the engine works, "Arrange" is "Stop arranging": a square in the spinner, "Stop" where the bar
has room for the word, and the buttons beside it stay where they are. In step 7 each stop frees the
button at once, ends the engine's work, leaves every card where it was and says "Arranging stopped.
The diagram is as it was.", which a screen reader reads out, as it does "Arranging the diagram.
Escape stops it." before. The second click of a double click stops nothing. The next Arrange is done
as ever. In step 8 the work ends with the workspace that is left. In step 9 the three cards are
arranged as any other, none on another and each as large as the drawing has it. In step 10 the
engine's three drawings are made side by side and the stop ends all three; the cards then stand where
they do with two cores, where the drawings are made one after the other.
In step 11 the card stays as tall as it was pulled: arranging fits no card to its text. Its new description does.
Arranging is one change in the history. Cards stand no further apart than they need: two
cards with four labelled connections are as far apart as their widest label is wide, or 60
px, though TALA leaves 440 px where that label is a little wider than a card.

A large diagram (`apps/web/e2e/j32-a-step-back-on-a-large-diagram.spec.ts`, 120 cards) answers a step
back as fast: undo and redo of one moved card are work for that card and its lines alone, and where
every card changes, by a step or by a look at the past (J149), they come in pieces, 30 with each
frame, those in sight first. No line is taken out of the page for it and no label measured. With more
than 300 cards nothing glides: each stands in its place at once. With 324 cards
60 cards and lines at most are painted with each frame, also while the core for the canvas is still on
its way and the page makes the picture itself.

## J33 Select several cards and arrange only them

Test: `apps/web/e2e/j33-arrange-the-selection.spec.ts`

1. Open the app and add the software systems "Online Shop", "Billing", "Warehouse" and
   "Mail Service".
2. Connect "Online Shop" to "Billing" with the labels "Pays" and "Asks for refunds", and
   "Billing" to "Online Shop" with "Confirms payments". Connect "Warehouse" to "Mail Service"
   with "Notifies through".
3. Click "Online Shop", then click "Billing" with Ctrl held (Cmd on a Mac).
4. Press "Arrange".
5. Open the history, then undo.
6. With Shift held, draw a frame around "Warehouse" and "Mail Service" on the canvas.
7. Press Delete.

Expected: after step 3 both cards are selected and the Arrange button says "Arrange the 2
selected cards". After step 4 only those two are arranged (they are 160 high); "Warehouse" and
"Mail Service" stand where they stood, and no two cards are closer than 20 px: the arranged
group moves aside as one when a card that stays is in its way. In step 5 the change log says
"Arranged 2 objects", and undo puts both cards back. After step 6 the two cards in the frame
are selected; after step 7 they are gone and the other two are still there. With fewer than two
cards selected, "Arrange" lays out the whole diagram (J32).
A click with Shift held adds a card too, as Ctrl or Cmd does (a learner tried Shift first, #57); a
frame drawn with Shift held still selects only the cards inside it.

## J34 Quick menu on the canvas

Test: `apps/web/e2e/j34-quick-menu.spec.ts`; iPad and iPhone (a long press for the right click: steps 3, 5's shape picked in "Add shape" offered first, 6's "Delete"; the shape is put as "+" puts it, beside the card selected, not on the point pressed, until the core takes that point): `apps/apple/DrillgramUITests/QuickMenuJourney.swift`

1. Open the app and right-click the empty canvas.
2. Press Escape, then right-click the same point again.
3. Pick "Add Box", type "Online Shop" and press Enter.
4. In a fresh app: add the software systems "Online Shop" and "Billing" with "Add shape", then
   press Delete.
5. In a fresh app: pick Person, Software System, Container, Component, Database, Queue and Cloud
   in "Add shape", pressing Escape after each, and right-click the canvas. Pick "Add Database"
   there, add "Orders DB", then right-click again, and once more after a reload. Search "trait" in
   "Add shape", pick "Rust trait", press Escape, right-click again and pick "Add Rust trait" there.
6. In a fresh app: add "Online Shop" and "Billing"; right-click "Online Shop", press Escape; pick
   "Edit", then "Connect to…" from its ring; "Delete" from the ring of "Billing", "Open" from the
   ring of "Online Shop".
7. In a fresh app: add "Online Shop", drag it aside and press Undo; while it glides back, right-click it
   and pick "Open", by a click and by Enter.

Expected: the form of step 3 floats where the ring was, not in the toolbar. In step 1 a round
menu opens around the pointer with "Add Box" and "Add existing object" (not available while the
model has no object to add): no shape was picked yet. Escape closes it and adds nothing. After
step 3 "Online Shop" lies on the point that was clicked (its middle there, on the grid, moved to
the nearest free place if a card is in the way); a shape that is larger, or has much to say, by its own
middle too, and so does a box of the model picked with "Add existing object", a sticky note as well as a
container. In step 4 Delete removes "Billing" only: a card
that was just added is the selected one. In step 5 the ring offers the last six shapes picked,
the latest first: Cloud, Queue, Database, Component, Container, Software System. "Add Database"
starts a box as a cylinder and moves Database to the front, and the reload keeps the order.
A shape found by a thing of its language is offered as that thing: "Add Rust trait" comes first and
starts a box as a trait of Rust. A shape no library has any more takes none of the six places.
A right-click on a card selects it and opens the same ring with what the bar over a selected
card offers: "Open" (on a box that opens), "Edit", "Icons" (not on a sticky note), "Connect to…"
and "Delete", each doing what its button does. Locked, the ring of a card has "Open" alone. In step 7 the box opens: what
is picked in the ring is the ring's, though the card was pressed on its way.

## J35 Keyboard shortcuts

Test: `apps/web/e2e/j35-keyboard-shortcuts.spec.ts`; iPad (N, ⌘D, ⌥↑ by the core's `key`; not ⌘G, nor the Delete key): `apps/apple/DrillgramUITests/ShortcutsJourney.swift`

1. Open the app, add the software systems "Online Shop" and "Billing" and connect them.
2. Press "Keyboard shortcuts" in the panel at the bottom right, then Escape.
3. Click the empty canvas and press A, then Shift+A.
4. Add a software system and type "aa" as its name.

Expected: in step 2 a legend lists what the keys do (on a touch screen the button is there once
a key was pressed outside a field, a keyboard at hand; without one it would list nothing of use): Arrange (Shift A), Undo, Redo, Delete the
selection, Add to the selection, Select with a frame, Quick menu, Open the card with the focus
(Enter), Up a level (Alt ↑), Edit the line with the focus (Enter), Delete the line with the focus
(Delete), Go to the next card that way (the arrow keys) and Move the card with the focus (Shift and
an arrow key, J174). Escape closes it. In step 3
A alone does nothing: a single letter that changes the whole diagram is pressed by mistake, or
by speech input (WCAG 2.1.4). Shift+A arranges the diagram, as the Arrange button does (busy,
then at rest), and says so (J125). In step 4 the letters go into the name and nothing is
arranged.

## J36 An icon on a card

Test: `apps/web/e2e/j36-icons-on-cards.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/IconJourney.swift`

1. Open the app and add the software system "Orders".
2. Select the card and press "Icons" on it.
3. Type "postgres", point at "PostgreSQL" and press it; press Escape.
4. Open the icons again, type "api gateway" and press "Amazon API Gateway"; press Escape.
5. Undo. Open the icons again and press "PostgreSQL".
6. On another card choose the set "Cloudflare", type "r2" and press "Cloudflare R2"; look for
   "d1", "durable", "kv" and "queues".

Expected: the picker finds icons by a part of their name in every set (brands and tools, AWS,
Azure, Google Cloud, Kubernetes, Cloudflare) and says where the icons come from and that names
and logos are trademarks of their owners. Cloudflare's products have a set of their own, from
Cloudflare's documentation under CC BY 4.0 (`docs/icon-licences.md`); with a set chosen the
name under an icon leaves the set's name out ("R2"). Every icon has its name under it; under the pointer its whole
name, its set and its licence are spelled out. After step 3 the card shows the icon inside it,
left of its name. A card carries one icon: after step 4 "Amazon API Gateway" stands in the
place of "PostgreSQL". Each press is one change: undo brings "PostgreSQL" back, and pressing
the attached icon in the picker takes it off. The icon is on the object, so every diagram that
shows it shows it.

## J37 Edit what is there

Test: `apps/web/e2e/j37-edit-what-is-there.spec.ts`

1. Open the app, add the software systems "Online Shop" and "Billing" and connect them with
   "Pays".
2. Select "Online Shop" and press "Edit" in its top right corner. Change the name to "Web Shop", the
   description to "Sells books to customers", tick "External" and press "Save".
3. Undo, then redo.
4. Double-click the connector's label "Pays", type "Charges" and the technology "HTTPS", press
   Enter.
5. Double-click the label again and press "Delete relationship". Undo.
6. From the keyboard: Shift+Tab from "Web Shop"; Tab from "Billing" to the line, Shift+Tab, Tab,
   Enter, Escape, Delete. Undo.
7. On a laptop's screen of 1280x560, 1280x650, 1280x720 and 1024x768, and on a tablet held
   sideways (1194x834): open the bookshop example, open "Web Shop", zoom out until far, select
   "Shop API" and press "Edit" in the bar over it. Unfold "Style". Press "Cancel".

Expected: the form of step 2 opens at the card with what the card says now, and saving is one
change: the card shows the new name, the description and "External"; undo brings the old card
back whole. After step 4 the connector says "Charges [HTTPS]". Step 5 deletes the connector and
leaves both cards; undo brings it back. In step 6 the keyboard reaches the cards first and
then every line, just after the last card (Shift+Tab from the first card leaves the canvas;
Shift+Tab from the first line goes back to the last card; Tab from the last line leaves the
canvas), each named by its ends and its label ("Web Shop to Billing: Charges [HTTPS]") and ringed
while it has the focus (WCAG 2.1.1); Enter opens its form as the double-click does, Escape gives
the focus back to the line, and Delete deletes it, as "Delete relationship" does. A connector that stands for connections inside its
cards (a thick one) is changed on the diagram those are on. In step 7 the form lies inside the
canvas and over no toolbar, "Save" and "Cancel" in sight and taking a press; with "Style"
unfolded its fields scroll under them (its last field is reached) and it still lies over no
toolbar. The bar "Selected card" waits while the form is open (it lay over the form) and comes
back beside the card, or naming it, when the form closes (#80).

## J38 How a card is laid out

Test: `apps/web/e2e/j38-card-layout.spec.ts`

1. Open the app and add the software system "Online Shop" with the description "Sells books to
   customers".
2. Attach the icon "PostgreSQL" to it.
3. Add the external software system "Payment Provider" and the person "Customer".
4. In a fresh app: open "Online Shop" and add the container "Web App"
   with the technology "Vue 3".

Expected: the name of a card is in the middle, the
description under it, and the last line says the type: "Software system", "External system",
"Person", "Container: Vue 3". The kind is not written a second time at the top. The button that
opens the next diagram is in the top left corner. An icon stands left of the name, on its line,
inside the card. A person has a figure on the top border of the card; other kinds have none.

## J39 The opened object is a frame around what is inside it

Test: `apps/web/e2e/j39-boundary-of-the-opened-object.spec.ts`

1. Open the app, add the software system "Online Shop" and open it.
2. Add the containers "Web App" and "Database" and connect "Database" to "Web App" with a
   long label.
3. Drag "Database" to below "Web App".
4. Open "Web App".

Expected: the Overview shows "Online Shop" as a card and has no
frame. On the diagram inside it the system is a frame with its name and "[Software System]" on
it, there before anything is inside (C4's boundary). Both containers stand inside it, and the
frame goes with them when one is moved; the connector between them and its label, which then
lies beside the line and further out than the cards, are inside the frame too. The frame is
quiet: a shade of the canvas with a grey dashed border. Inside "Web App" the frame is "Web App",
"[Container]". A card of another object that was added to the diagram is not what the frame
goes around. Far out (the bookshop example's "Web Shop" fitted to the screen), the frame's name is
12 px of the screen or more and its kind 10 or more, grown about its chip; where the frame is too
narrow for both, the name alone; where it has no room for that either (wider than the frame, or
higher than the room above its cards), it waits and the view's title says it (#76).

## J40 What an object is connected to stands at its frame

Test: `apps/web/e2e/j40-neighbours-at-the-frame.spec.ts`

1. Open the app. Add the person "Customer" and the software systems "Online Shop" and
   "Payments". Connect "Customer" to "Online Shop" with "Buys from" and "Online Shop" to
   "Payments" with "Charges through".
2. Open "Online Shop" and add the container "Web App".
3. Go back to the Overview and open "Online Shop" again.
4. Connect "Customer" to "Web App" with "Shops in".
5. Connect "Web App" to "Payments" with "Pays with".

Expected: the diagram inside "Online Shop" also shows "Customer" and "Payments", as cards outside the
frame: who points at the system above its cards, what it points at below. A row of them wraps
at the frame's width, three a row at the least, into rows further out (#66). Their connections,
made a level up, are the system's own: each runs between the card and the frame, with its
label, dashed in ink with an open arrowhead: not done yet, nothing wrong (red is for errors). The
key says "Relationship of the box, not yet of a part", its line drawn so there too. After step 3 the whole diagram is on screen, the cards above the frame too. After step 4
the connection of "Customer" is said for a card inside, so the connector from "Customer" to
the frame is gone; the one to "Payments" stays until step 5, after which no line runs to the
frame and the key drops the line. A neighbour that is a part of another
box stands there as the box that holds it beside the opened one (J81). "Arrange" on such a diagram lays out the cards
inside the frame and leaves the neighbours around it. Far out (the bookshop example's "Web Shop"
fitted to the screen, at 1280x720, 1024x768 and 1440x900 and on a touch screen), the labels of
the lines to the frame follow the rule of the others (J28, #60, #72): drawn at 10 px of the screen
or more, their words without the technology, where each has room, else they wait (#77); a line
pointed at, or tapped, shows its whole label at 11 px of the screen or more, and a selected card
outside shows those of its lines clear of the names and the other labels, or lists them in its
bar ("To Web Shop: …").

## J41 Add a shape from a library

Test: `apps/web/e2e/j41-add-a-shape.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/AddJourney.swift`

1. Open the app and press "Add shape" in the toolbar.
2. Look at the tabs, press "More libraries", pick "Kubernetes"; open "Add shape" again and look
   at the tabs, then at the "C4" tab.
3. From "Basic", add a "Box" "Idea" with the description "Something to try".
4. From "C4", add a software system "Online Shop" and connect "Idea" to it ("Shapes").
5. Open "Online Shop" and look at the "C4" tab there.
6. Add a "Box" "Notes" there, then go back to the Overview.
7. Drag "Add shape" onto the canvas, let go, name it "Idea"; drag it once more and let go back on
   the toolbar.
8. In a fresh app (1440 x 900 on a desktop) load the example and add the software systems "Gift
   Cards", "Loyalty Points" and "Returns" from "Add shape".

Expected: the start diagram is titled "Overview". A few libraries are on tabs: "Basic" and "C4",
the one of the view's notation (J89), the one open and the three picked from last; "More
libraries" (`aria-expanded`) shows them all, and pressed again takes them away: "Basic", "Flowchart", "C4", "Code" (J46), "Network"
(J75), a library per cloud (J76), then the UML ones (J117). After "Kubernetes" was picked the tabs are "Basic", "C4"
and "Kubernetes". C4 offers
"Add Person", "Add Software System", "Add Container", "Add Component", "Add Infrastructure
Node" (J82), "Add Deployment Node" (J83) and "Add Device" (#51: a container drawn as a device, the
shape our own; Basic has it too, as a box), on every diagram alike. The box shows its name and description and no kind line; it has an "Open" button like
every box, and the key lists "Box". The software system says "Software system" on its last line; the connector is
drawn. "Notes" belongs to "Online Shop": it stands inside the frame, and not on the Overview.

The picker has a search over every library: a part of a shape's name, of what it is for or of
its library finds it, names first ("contain" finds "Container"); a language is found by what it
has, as that ("trait" finds "Rust trait", and the form opens for a Rust trait). Enter takes the
first shape found; "No shape found." says so; the search emptied, the tabs are back. N or /
on the canvas opens "Add shape" with the search taking what is typed; the legend of the keys
(J35) lists it.

Dragged onto the canvas, "Add shape" opens no library: an outline of a card follows the pointer,
and let go, the title of a plain Box is asked right there; the box lands with its middle where
it was let go (the free place nearest). Let go back on the toolbar, nothing is added.

Added from "Add shape" on a full diagram, a card lands where it is seen (J124): in step 8 each of
the three is wholly on the screen and under none of what floats over the canvas (the key, the
toolbar, the zoom's buttons, the minimap, the title), beside the one added before it. Where no place in sight is free, the view goes to the card, and
it is marked for a moment.

## J42 Around its frame, the opened object is a card of its own

Test: `apps/web/e2e/j42-the-frame-is-a-card.spec.ts`

1. On the Overview add "Customer", "Online Shop", "Payments" and "Mail Service", with
   "Customer" to "Online Shop" ("Buys from"), "Online Shop" to "Payments" ("Charges through")
   and to "Mail Service" ("Sends e-mail with").
2. Open "Online Shop" and add "Web App" and "API", connected
   ("Calls").
3. Press Arrange.
4. Drag "Customer" onto the middle of the frame.

Expected: the connectors to the frame are laid by the layout engine as for cards: at right
angles, through no card, each label beside the lines and on no card. Arrange lays out the cards
inside first, then the frame, as one card with them in it, among its neighbours: no neighbour
lies on the frame, "Web App" and "API" stay inside it, and the connectors stay as above. The
dropped "Customer" lands beside the frame, not on it. The other way round too (second test of
the file): a card inside the frame cannot be dragged so near a card outside that the frame,
which reaches further than its cards, would lie on that card; it lands at the nearest place
where the frame keeps the gap. A frame that holds nothing yet (third test: six neighbours, no
part) stays where its first card will stand, and Arrange lays the neighbours around it, none on
it; the first part then lands in the frame. A card outside that connects to a card inside
(fourth test) is put at the side of the frame nearest to that card, level with it, so its
connector is short; cards that want the same place stand beside each other in the order of
their cards. A card that connects to the frame only keeps the side the engine gave it.
The frame is drawn around the lines and labels between its cards too (fifth test: four parts in
a column with long labels, as a CI pipeline): Arrange keeps the cards outside clear of the frame
as drawn, not only of its cards. A line from a card outside to a card inside (sixth test) runs
around the frame's name, and its label lies on no name: a frame's name is in the way of lines as a
card is, while the frame itself is crossed. Its label lies inside the frame or outside it, never
across the frame's line: Arrange puts a card beside the frame as far off it as the longest label
of its lines to the frame and the cards inside takes (seventh test), so that label fits between
them.

## J43 Clear the workspace

Test: `apps/web/e2e/j43-clear-the-workspace.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/WorkspaceJourney.swift`, `apps/apple/DrillgramUITests/SaveJourney.swift`

1. Open the app, add the software systems "Online Shop" and "Billing", connect them and open
   "Online Shop".
2. Press "Clear workspace" in the File menu, then "Cancel".
3. Press "Clear workspace" again, then "Clear everything".
4. Reload the page and add the software system "Fresh Start".

Expected: "Clear workspace" stands apart at the end of the File menu, after Import, Export and
Share. With nothing in the workspace it is not available. In step 2 the app asks
first and says that every diagram, object and connection of the workspace goes, the change
log too, and that this cannot be undone; "Export workspace" there saves it as a file first (J64); "Cancel" changes nothing. After step 3 the workspace is
as on the first day: on its first diagram, empty, with "Open the bookshop example" offered and nothing to
undo. It stays empty after a reload, and works on: a new card can be added. The workspace
itself stays, with its name; a new one is begun in the workspace menu (J58).

## J44 Markdown on a card

Test: `apps/web/e2e/j44-markdown-on-cards.spec.ts`

1. Open the app and add a box "Plain" with the description "Just a sentence.".
2. Add a box "Notes" whose description is Markdown: a heading, bold and slanted words, a task
   list with one task done, a piece of code, a link and a table.
3. Double-click the text of "Plain". Select it, press "Bold" and "List" above the field, then
   type another text and press Ctrl or Cmd with Enter. Double-click it again, type, press Escape.
4. Double-click the name of "Plain"; press Escape. Add a box "Bare", zoom out twice, double-click
   "Bare" below its name and write a list.
5. Add a box "Unsafe" whose description is HTML with a script in it.
6. Edit "Notes": make the description one short line. Then undo.

Expected: the card of "Notes" shows the Markdown rendered: the heading, the bold and the slanted
word, two tasks with their boxes (one ticked), the code in a fixed-width font, the link (it opens
in another tab) and the table; none of the marks (`#`, `**`) show. The card is as tall as the
text needs, with all of it inside, down to the table; "Plain" keeps the usual size, and the two
keep their gap. A double-click on a card's text, or anywhere on the card but its name, opens
the text right there as it was written, in a field with buttons for the usual marks (bold,
italic, strikethrough, heading, the three lists, quote, code, link): a button puts its marks
around the selection and leaves the cursor in the field. Ctrl or Cmd with Enter, or leaving the
field, saves; Escape does not. The field is as large on the screen however far the diagram is
zoomed out. A double-click on the name still renames. "Unsafe" shows its HTML as text and runs
nothing. After the edit "Notes" is as
small as the others again; undo brings the text and the size back together. The description
field takes several lines; Ctrl or Cmd with Enter saves.

## J45 Minimap

Test: `apps/web/e2e/j45-minimap.spec.ts`

1. Open the app and add the software systems "Online Shop" and "Billing".
2. Drag the canvas until "Online Shop" is out of sight, then drag inside the minimap.
3. Press "Fit to screen".
4. Connect "Online Shop" to "Billing", open "Online Shop" and add the containers "Web App" and
   "API", dragging the canvas each time until a card is out of sight.
5. Open the history, then close it.

Expected: an empty diagram has no minimap, and neither has one that is in sight whole: the
minimap shows only while some card or frame is out of sight, so it never covers a diagram that
fits. Then it stands in the top right corner of the canvas and shows the whole diagram small,
the part on screen marked. Dragging in it moves the view: the cards go to another place on the
screen. "Fit to screen" shows the whole diagram and the minimap goes; the fit keeps no room for
it then, only where even the smallest zoom cannot show the diagram whole and the minimap stays.
Inside a box the minimap also shows its frame:
around the cards that are its parts ("Web App"), not around a neighbour ("Billing"), and wider
when a second part stands beside the first. While the history is open, which
takes the same corner, the minimap is away; it is back when the history closes. A card never
lies under the minimap after it was added: the view fits itself instead. A diagram with camera
marks (J73) keeps its minimap, which carries them.

## J46 Code elements

Test: `apps/web/e2e/j46-code-elements.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/AddJourney.swift`

1. Open the app, press "Add shape" and look at the "Code" tab.
2. Pick "Go". Choose "struct", name it "Order" and write two fields, a line `---` and two methods.
3. Add a "Rust" shape, choose "trait" and name it "Repository".
4. Edit "Order": language "C++", "template". Edit "Repository": language "Other", "Zig comptime
   fn".
5. Open "Order".

Expected: the Code library has a shape per language (Go, Python, Rust, C++, TypeScript, Java,
SQL and more, and "Other"). The form offers what that language has (Go: struct, interface, func,
package; no class) and another list when the language is changed. The card says both on its last
line ("Go struct"), shows the language's icon by itself (Rust's logo has no open licence, so
none there), and its text reads like a class box: fixed-width, from the left, with a line where
`---` stands. The card looks like one too, as the class boxes on c4model.com/diagrams/code:
square corners; over the name what it is, in guillemets («Go struct»); beside the name a round
badge with its letter ("S" for a struct, "T" for a trait); the name of what only says what others
have to do (interface, trait, protocol) is slanted; under a line the members. Other cards keep
their round corners. "Other" takes any words. The key lists "Code". A code element is a box like the
others: it opens, and code goes inside code.

## J47 Copy a shape

Test: `apps/web/e2e/j47-copy-a-shape.spec.ts`

1. Open the app and add the container "API" with the technology "Go" and a description.
2. Select "API" and press "Copy" on its corner. Rename the copy.
3. On another diagram, add "Online Shop" and "Customer", select both and press Ctrl or Cmd with D.
4. Press Delete, then undo twice.

Expected: the copy is a card of its own beside the first, on a free place, called "API copy",
with the same kind, technology, text, icon and size; it is another object, so renaming it leaves
"API" alone. The change log says `Copied "API"`. The box alone is copied: not its parts, its
connections or the diagram inside it. Ctrl or Cmd with D copies every selected card in one change
(one undo takes all copies back) and the copies are the selection afterwards.

## J48 Add any existing object

Test: `apps/web/e2e/j48-add-any-existing-object.spec.ts`

1. Open the app and add the software systems "Online Shop" and "Payments". Inside "Online Shop"
   add the container "Web App", inside "Web App" the component "Cart".
2. On the Overview press "Add existing object" and pick "Cart".
3. Open "Payments" and press "Add existing object".
4. Open "Online Shop", press "Add existing object" and pick "Cart". Rename it to "Basket".
5. Go back to the Overview and reload the page.

Expected: the list offers every object that is not on the diagram yet, from any depth, each under
where it is from: "Overview", "Inside Online Shop", "Inside Online Shop › Web App", the Overview
first. On the Overview that is "Web App" and "Cart"; inside "Payments" also "Online Shop"; inside
"Online Shop" it is "Payments" and "Cart", never "Online Shop" itself. A picked object is a card
on that diagram, the same object as everywhere else: renamed here, it is renamed on the Overview.
After a reload every diagram is as it was.

## J49 No connection between two cards outside the frame

Test: `apps/web/e2e/j49-no-connection-outside-the-frame.spec.ts`

1. Open the app and add "Online Shop", the person "Customer" and "Payments".
2. Open "Online Shop", add the containers "Web App" and "API" and the existing objects
   "Customer" and "Payments".
3. Drag from the handle of "Customer" to "Payments".
4. Connect "Web App" to "API", "Customer" to "Web App" and "API" to "Payments".
5. Go back to the Overview and connect "Customer" to "Payments".

Expected: step 3 draws no line and asks for no label; an error card (J50) says "Cards outside
the frame are connected on a diagram they are on, not here." and goes with the next change. Inside the frame
and across it, either way round, cards connect as ever. On the Overview the two connect.

## J50 What went wrong is said on a card

Test: `apps/web/e2e/j50-error-cards.spec.ts`

1. Open the app, build the diagram of J49 and drag from "Customer" to "Payments" inside
   "Online Shop": a connection the editor refuses.
2. Do the same again.
3. Press "Close" on the card.
4. Drag again, then connect "Customer" to "Web App".
5. Drag again and wait.

Expected: the refusal is said on a card in the top right corner, under the bar, over the page.
The same again is no second card. "Close" takes the card away; so does the next change to the
diagram; and left alone it goes by itself after 8 seconds. One that says that work is lost, or not saved
yet, stays (J19, J60, J62). Every error of the editor is shown
this way: "Arrange" that found no layout, an export that made no file.

## J51 Several views of one box

Test: `apps/web/e2e/j51-several-views.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/ViewJourney.swift`

1. Open the app, add "Online Shop", open it and add the containers "Web App" and "API",
   connected with "Calls".
2. Press "New view" beside the title, name it "Deployment" and add it.
3. On "Deployment" add the container "Queue" and move "Web App". Go to "Structure" and back.
4. Add a view "Flow" without the cards of this view. Rename it to "Checkout flow" with a
   double-click on its tab. Press the button in its tab; undo.
7. Add two views to a box and go from tab to tab.
5. Go to the Overview, open "Online Shop", reload the page.
6. On the Overview add a view "Team map" without cards, add the existing "Online Shop" to it;
   add a person on the first view.
8. In a fresh app: "Customer" to "Online Shop" ("Buys from"); open "Online Shop", add "Web App"
   and "API" and press Delete on "Customer", then "Cancel". Add the view "Deployment" with the
   cards of this view, delete "API" there and press Delete on "Customer", then "Leave off"; add
   "Queue" and delete it. On
   "Structure" delete "Web App", press "Delete" where it asks, and undo.
9. In a fresh app: open "Online Shop" and add eight views, each without cards; go to "Structure"
   and back to the last by the strip's buttons, as a finger does.

Expected: every box, and the Overview, starts with one view, "Structure". An added view has a
name, a tab and an address of its own (`/view/view-1`); its title is "Container View: Online Shop - Deployment" (J93).
Started with the cards of the view it was made from, it shows them where they stood, with their
connections and the frame. Each view keeps its own cards and places: "Queue" is a part of
"Online Shop" but stands on "Deployment" only (the other views are offered it as an existing
object), and "Web App" moved there stays where it was on "Structure". Nothing comes onto an added
view by itself, on the Overview either. An added view is renamed and deleted; the first view is
neither. The button in the tab deletes the view without asking, and a note beside the tabs
says so ("Deleted the view "Checkout flow". Undo brings it back."). A deleted view leaves for
the first view and one undo brings it back, opened and fitted. The breadcrumb's last level
("Online Shop") is in ink on "Deployment" as on "Structure": there the page itself, here the way
to the first view. Opening a box
from a first view leads to its first view (from an added view: J74). The views are kept over a reload. Going from tab to tab moves no tab
and no button: the title beside them names the box only, and every added tab has its own delete
button: a bin, not a × that reads as "close", 24 px at least and not faded. It shows on the
open tab; another tab's waits unseen in its place until the tab is pointed at or has the focus
(where nothing points, a touch screen, it shows).
Delete deletes an object on the first view of the box it is a part of (the Overview for one in
no box), from every view; as it stands on another view too, it asks first (J88): "Takes it off
1 view." On any other view it takes the card off that view only: in step 8
"API" stays on "Structure" and "Deployment" is offered it again; "Queue", which stood on no
other view of its box, is deleted with its card. A card outside the frame is never deleted
there: Delete asks "Leave "Customer" off this view?" (J94); "Cancel" keeps it, "Leave off" takes it
off that view only ("Deployment"), and "Structure" keeps it.
In step 9 the tabs keep to the canvas, beside the title: wider than that room, the strip scrolls
sideways and says so (#59): it fades out on the side where there are more, and "Earlier views"
or "More views" at that end, there only then, moves it a strip's width and brings the tab cut
there whole. The open tab is always all in sight; every tab is reached by them or by a swipe.

## J52 Frames that hold cards

Test: `apps/web/e2e/j52-groups.spec.ts`

1. Open the app, add "Netbank", open it, add three containers and a view "Deployment".
2. Select "Netbank BE", press "Group", name the frame and say what it is.
3. Group two other cards as "prod-data"; move one of them.
4. Select "Netbank BE", press "Group" and choose "prod-data"; then press "Group" and in its form
   "Ungroup".
5. Press the name of a frame; double-click it, rename it, reload, delete the group, undo.
6. Group "Shop" and "Stock", with "Mail" beside them. Drag "Stock" under "Mail"; drag "Mail"
   into the room the frame has under "Shop"; make "Stock" larger towards "Mail".
7. Group "Shop" as "prod-web", what it is "Deployment Node"; export the diagram as SVG and as PNG.

Expected: the selected cards stand in a dashed frame with its name and, in brackets, what it
is ("[Deployment Node: Azure App Service]"). The frame is around its cards only and goes with a
card that is moved. Frames belong to the view: the other views of the box have none. A card
stands in one frame at most, a sticky note in none (J69); a frame goes with its last card. A press on a frame's name selects
its cards; a double-click changes the name, what it is, or deletes the frame (the cards stay),
and the × on the frame deletes it at once. Inside a box only its own cards are grouped: a card
from outside its frame is left out, and alone it cannot be grouped (Ctrl or Cmd with G says why,
and so does the title of "Group", which cannot be pressed then).
The key lists "Group". "Arrange" keeps a frame whole: its cards are laid out among themselves,
then the frame is one block among the other cards and frames, so that afterwards every frame
holds its own cards only and no two frames overlap; a long label between two cards of a frame
lies on no other frame (sixth test). A frame never comes to run over a card that
is not in it: a card of the frame dragged out lands where its frame stays clear, a card dragged
into a frame lands outside it, a card is not made so large that its frame reaches another, and
cards dragged together that would take a frame over another card stay where they were (an error
card says why). A frame that is made, joined or left never stays over a card it does not hold: that
card goes out of it, above or below, where no other frame is (`keptClearOfFrames`, 2026-12-05). A
card that stood in a frame before may stay there. The SVG and the PNG draw each
frame as the canvas does: dashed, around its cards, with its name and what it is. Not yet: the
Mermaid and D2 files know nothing of frames.

## J53 A box with a shape

Test: `apps/web/e2e/j53-box-shapes.spec.ts`

1. Open the app, press "Add shape", search for "database" and pick "Database". Name it
   "Orders DB".
2. Add the container "Events", open its form and choose the shape "Queue".
3. Open the form of "Orders DB" and choose "Rectangle".
4. Start adding a person.
5. Connect the two, copy "Events", reload.
6. Look at the Flowchart library; add "Documents" by search and "Text" from Basic; change the
   text to "Comment" in its form; reload.
7. Import a flowchart that names shapes (`a@{ shape: lin-cyl }`, `c[/Priority\]`).
8. Add a "Speech bubble", a box below it and a "Triangle" to its right; connect the box and the
   triangle to the bubble.

Expected: the Basic library offers the plain box and the shapes that say what a box is:
Database (a cylinder), Queue (a lying cylinder), Document, Hexagon, Decision (a diamond), Circle,
Pill, Input or output (a slanted box), Cloud, Subroutine, D2's Page, Folder, Step, Callout,
Stored data and Text, the Table (J56), the Icon (J76), and the basic shapes of Miro's panel (J67): Star,
Pentagon, Octagon, Cross, three block arrows and Tag. The Flowchart library has the thirty-nine
others a Mermaid flowchart and Miro's Flowchart and Callouts libraries know (trapezoids, piles of
documents and boxes, a disk, a display, comments beside a brace or a bracket, a browser window, a
data store, a circle with a plus or a cross, a filled circle, an off-page link, an hourglass, a
lightning bolt, a magnetic tape, a speech bubble). The search finds them all, and a box's form
lists them in groups: Basic, Flowchart, and the Network shapes of J75.
A text has no outline until it is selected, a comment has a brace only, a data store a line
above and below. A flowchart's shapes come along on import, written with brackets or by any of
Mermaid's names (an hourglass, a bolt, a filled or crossed circle too); a fork or join bar and a
name nobody knows give a plain box, a `person` a person. The card is drawn
as that outline, without a border or ground of its own, and its text keeps clear of the outline.
Any box says its shape in its form, a C4 container too, and stays what it is ("Container");
"Rectangle" gives the plain card back. A person and a piece of code have no shape to choose. A
box with a shape connects, is copied and is kept like any other. A connector reaches the outline itself,
not the rectangle around it: the arrow from below ends on the bubble's round side, the line
from the triangle starts on its slanted side, and both stay upright or level. The SVG and PNG export draw the
outline; D2 writes it where D2 has the shape; a Mermaid flowchart's node shapes are kept on
import (`[(orders DB)]` is a cylinder).

## J54 Choose a theme

Test: `apps/web/e2e/j54-themes.spec.ts`

1. Open the app, add a box, press "More" in the top bar, then "Display" (J178).
2. Choose "Solarized Dark", reload the page.
3. Choose "Solarized Light", "Catppuccin Mocha", "Catppuccin Latte", then "Dark", then "Light".
4. In each of the six themes, measure the muted text against the grounds it stands on.
5. In another test, add "Online Shop" and "Customer", and in the same menu under "Colour vision"
   choose "Greyscale", then each of "Red-blind (protanopia)", "Green-blind (deuteranopia)" and
   "Blue-blind (tritanopia)"; reload; open the history; choose "Full colour".

Expected: the menu lists Light, Dark, Solarized Light, Solarized Dark, Catppuccin Latte and
Catppuccin Mocha, each with a swatch, the one in use ticked. A theme applies at once, to the top
bar, the canvas and the cards (Solarized Dark: base03 under the app, cards on base02; Solarized
Light: base3; Catppuccin Mocha: base under the app, cards on surface0; Catppuccin Latte: base),
and is kept over a reload. Solarized Dark and Catppuccin Mocha are dark themes for everything
that follows the dark theme. In every theme the muted text (descriptions, kinds, hints, the
search's key) keeps 4.5:1 on the page, a card, the muted ground, the ground of an external card,
a popover and the canvas (WCAG 2.2 AA). In Dark an external card's grey stands apart from a card
of ours (1.35:1 or more), not near-black on near-black.

The same menu previews the canvas as a reader without full colour vision sees it (#51, the C4
course's check that colour is not the only signal): under "Colour vision" "Full colour", "Greyscale"
and the three common deficiencies, each with a sample of a red and a green as it shows them. The
canvas alone, with its cards, lines and key, is drawn so (a CSS filter: `grayscale(1)`, or an SVG
colour matrix per deficiency, after Machado and others, 2009); the top bar keeps its look, and a
dot on "More" (its title says which preview) says one is on, and "Display" names it. A setting of this browser, like the
theme: kept over a reload, no change in the history, not in the export.

## J55 A connection with a colour

Test: `apps/web/e2e/j55-connection-colours.spec.ts`

1. Open the app, add "Shop" and "Billing", connect them with "Calls".
2. Double-click the label, press "Orange" among the colours, then "Blue". Close the form.
3. Undo, redo, give the connection another label, reload.
4. Open the form again and press "No colour".
5. Import a flowchart whose arrows have a `linkStyle` with a stroke. Press one of them, zoom out a
   step, press the empty canvas; the same with an arrow without a colour.

Expected: the form of a connection has a row of colours under "Style" (J2): none and eight
(red, orange, yellow, green, teal, blue, purple, pink), the one in use marked. A press colours
the line and its arrowhead at once and the form stays open; each press is one change. The colour
is a name, drawn in the theme's own tone of it; the label keeps its usual colour. It is kept
over a reload and through a new label; "No colour" gives the usual grey back. The SVG and PNG
export draw it; D2 writes it as the line's stroke and reads any stroke as the nearest colour. A
flowchart's arrows come with the colour their `linkStyle` gives them, as the nearest of the
eight (a grey is none); the same arrow drawn twice in two colours is two connections. A line that is
chosen is drawn twice as wide for as long as it is, whatever has the focus: a coloured one in its colour,
any other in ink, each with its arrowhead or its signs of UML and SysML. Not yet:
the line one level up (it has no colour), widths, the Mermaid C4 export. Dashes: J85.

## J56 A database table with its columns

Test: `apps/web/e2e/j56-database-table.spec.ts`; iPad and iPhone (steps 1 and 2: a table found under "More libraries", a column with its type and key, Return to the next row, kept; the paste of step 3 by the Kit's ColumnsTests): `apps/apple/DrillgramUITests/TableJourney.swift`

1. Open the app, press "Add shape", search for "table" and pick "Table". Name it "orders".
2. In its form write the column "id", type "uuid", key "PK"; press Enter and type the next,
   "customer_id", "uuid", "FK"; press "Add column" and type "total". Add the table.
3. Double-click its columns, remove "total", add a row and paste four lines of a CREATE TABLE
   into its name. Save.
4. Connect another box to the table, copy the table, reload, undo.
5. Add a table without columns; then give it the shape "Database" in its form.

Expected: a table is a box with the shape "Table". Its form has its columns, a row each: key
(none, PK, FK, UQ), name, type (the usual ones are offered, any can be typed) and a button to
remove it; a row is there to start with, Enter in a row makes the next and puts the cursor
there, Backspace in an empty row takes it away, and every field stays inside the form. Lines
pasted into a name become columns, one per line: the first word the name, what follows the type
up to NOT NULL, DEFAULT and the like, the key from PRIMARY KEY, REFERENCES or UNIQUE; lines that
are no column (CREATE TABLE, a constraint) are left out. The card shows the name over a line and
a row per column: its key, its name (a primary key in bold) and at the right its type; it is as
tall as its rows need. A double-click on the rows opens the form. A table without columns says
how to add them. A table connects, is copied with its columns and is kept; saving its form is
one change. Another shape has no columns: they go with the shape. The SVG and PNG export draw
the rows; D2 writes an `sql_table` with the columns and their constraints. Not yet: a
connection from one column to another, and columns on a code element ("SQL table").


## J57 Sign in and out

Test: `apps/web/e2e/j57-sign-in.spec.ts`

The app is of no use to somebody who is not signed in: the tests of the other journeys start
signed in, each as a user of its own (`e2e/fixtures.ts`). These start signed out.

1. Open the app.
2. Type the e-mail address and a wrong password, and press "Sign in".
3. Type the right password and press Enter.
4. Reload the page.
5. Open "Account" in the top bar and press "Sign out".
6. Open the app again.

Also: open the address of a diagram inside a box while signed out, and sign in. And: open the
sign-in page as single sign-on leaves it when it let nobody in (`/login?error=…`). And: sign
in, choose "Change password" in the account menu, give a wrong current password, then a new one
that is too short, then a good one; sign out and sign in with the old and with the new one.
And: open the app behind a proxy that signs people in (its header names the user), and open
"Account": the menu names the user and offers neither "Change password" nor "Sign out", which
the proxy owns.

Expected: step 1 leads to the sign-in page (`/login`), with no editor. Step 2 says beside the
form that the address or the password is wrong, and keeps what was typed. Step 3 leads to Home
(J132), where the user's workspace, "My workspace", opens in the editor; step 4 leaves it there. The account menu names
the user and their address. After step 5 the sign-in page is back, and step 6 leads to it again.
Somebody who signs in after asking for an address of the app gets to that address. The sign-in
page shows the reason single sign-on gave, and no button for single sign-on on a server that has
none. A wrong current password and a new one that is too short are said at the form, which
stays; after the change the browser is still signed in, the old password is refused and the new
one lets the user in.

## J58 Several workspaces

Test: `apps/web/e2e/j58-workspaces.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/WorkspaceJourney.swift`

1. Open the app and add a software system "Online Shop".
2. Open the workspace menu in the top bar, press "New workspace", name it "Bookshop".
3. Add a person "Reader" and reload the page.
4. Choose "My workspace" in the menu.
5. Open the app's own address, Home (J132), and open "My workspace" there.
6. Rename the workspace to "Shop landscape".

Also: make a workspace, delete it ("Cancel" first), open the one left from Home, then delete
the last one too and make one with "Blank workspace" on Home. And: open the address of somebody
else's workspace.

Expected: the menu's button names the open workspace. A new workspace is empty and open at
once; its address names it, so a reload opens the same one with "Reader". "My workspace" still
has "Online Shop" and no "Reader". On Home the workspace that was open last comes first under
"Recent". The new name is on the button and in the menu. Deleting asks first, names the
workspace and says that this cannot be undone; afterwards Home lists the workspaces left, and
after the last one says that there are none and offers to start one. The address of a workspace
that is not shared with the user leads to Home, with their own, and a card says that there is no
such workspace. "Blank workspace" asks nothing: it opens a new, empty "Untitled" at once (J161).

## J59 An admin manages the users

Test: `apps/web/e2e/j59-users.spec.ts`

1. Sign in as the admin and open "Users" in the account menu.
2. Fill "New user" with an address, the name "Grace Hopper" and the password "short"; press
   "Create user". Then give a password of ten characters or more and press it again.
3. In another browser, sign in as Grace. Open the account menu, then the address `/users`.
4. As the admin, press "Disable" in Grace's row. As Grace, reload and try to sign in.
5. As the admin, press "Enable". As Grace, sign in.
6. As the admin, press "Disable" in the admin's own row.

Expected: the page lists the users with their roles. A password that is too short is said at
the form; then the user is in the list and the form is empty again. Grace lands on Home
(J132) with her own "My workspace"; her account menu has no "Users", and the address of the
users leads her to Home. Disabled, she is out at her next step and the sign-in page refuses her with the same
words as a wrong password; enabled, she is in again. The last admin cannot be disabled: a card
says that the server needs one.

## J60 The same workspace in two browsers

Test: `apps/web/e2e/j60-two-browsers.spec.ts`

A workspace is kept on the server, with its change log.

1. Add "Customer" and "Online Shop", connect them, and undo the connection.
2. Open the app in a second browser as the same user, and redo.
3. Reload the first browser.

Also: with the workspace open in two browsers, add "Billing" in the second, then "Mail" in the
first, then "Mail" in the first again. With a server the first browser's connection to the
workspace's room is down meanwhile (else it would see "Billing" at once, J134).

Also: add "Online Shop"; add "Billing" and reload while it is on its way, so that the server
gets it only after the reloaded page read the log, and then once more from that page; add
"Mail" and reload.

Also: add "Online Shop"; add "Billing", and "Mail" while "Billing" is on its way, and reload,
so that the server gets "Billing" only after the reloaded page read the log, and then both
from that page; add "Payments" and reload.

Also: the server does not answer; add "Billing", a minute later "Mail". Then it answers again. Also: it does
not answer one browser, which adds "Mail" and "Customer" while the other adds "Billing"; then it does. The
same once more, with a reload in between.

Expected: the second browser shows the two cards without the connection, and can redo it: the
change log and the place in it came along. The first browser has the connection after its
reload. A change made in a browser that has not seen what another one did is not kept: the
workspace is shown as it is on the server (with "Billing", without "Mail"), and a card says
that it was changed somewhere else and names each change that was not kept, after a reload too; it stays until
it is closed. The next change works as ever. A change sent again after a
reload, which the server has already, is taken without a word, and so are the changes that
waited behind it: each box is there once, and nothing is in the console. While the server does not
answer, a card says that the change, or the changes, are kept in this browser; it stays until they are written. With a server, two
browsers that both have the workspace open see each other's changes without a reload (J134).

## J61 Bring the diagrams of this browser

Test: `apps/web/e2e/j61-bring-the-browsers-diagrams.spec.ts`

Before the app had a server it kept one workspace in the browser. A browser that ran it then
still has it, also under the app's earlier names (`ped.`, `drillplan.`).

1. Open the app in a browser that kept a workspace with the card "Online Shop".
2. Press "Bring the diagrams of this browser" on the empty diagram.
3. Open the history, undo and redo.
4. Open the app in a second browser as the same user.
5. Delete the card and reload.
6. Do steps 1 and 2 in a browser that kept a workspace of an early version: the Overview under its old
   name, a level on each view, three icons on the card.
7. Open a workspace whose log says that such a workspace was brought, with a sequence diagram held by
   its view as it was then.

Expected: a browser that kept nothing is not offered anything. After step 2 the card is there,
with the change that made it in the change log, which undoes and redoes. The second browser
has the card: it is on the server. The offer is made once: after step 5 the empty workspace
offers the example only. What the browser kept stays in it, under the app's name of today. In step 6
the card comes with one icon and what is inside it, and is there after a reload; in step 7 the
workspace opens and the diagram has its messages.

## J62 The app without a server

Test: `apps/web/e2e/j62-without-a-server.spec.ts`. Project `browser-only` only.

The app can be built to run without a server (`pnpm --filter @drillgram/web build:browser`): the
browser keeps the workspaces and their change logs itself, and the app is files alone.

1. Open the app in a browser that never ran it.
2. Press "About this site" in the top bar's menu "More".
3. Add "Customer" and "Online Shop", connect them, and undo the connection. Reload, then redo.
4. Open the addresses `/login` and `/users`.

Also: press "Imprint" under "About this site", go on to the privacy policy and back to the
app; then open both pages without a connection.

Also: go offline, reload, add "Billing" and reload again. And with the workspace open in two
tabs, add "Billing" in the second, then "Mail" in the first, then "Mail" in the first again.

Also: with "Customer" saved, the browser has no room left for what the site keeps; add "Online Shop",
reload, and connect the two. Then there is room again.

Expected: the editor opens on "My workspace" and nobody signs in; there is no account menu.
Where it was, a note says that the diagrams are kept in this browser alone and to export what
is worth keeping. The cards, the change log and the place in it survive the reload. Both
addresses lead to the diagrams: Home (J132). The app asks nothing of `/api`. Offline everything is there
and can be changed. A change made in a tab that has not seen what another one did is not kept,
as between two browsers of a server (J60); the next change works as ever. Without room a card says
that the browser could not write the last change, or changes, and that it is tried again; it stays, through further
changes too, until that is no longer so. All stays on screen and is there after the reload, and it is
saved, with nothing pressed, once there is room. The imprint
("Imprint / Impressum") names who runs the site, the privacy policy says in English and in
German what happens to data; each leads to the other and back to the app, Home (J132), from
where the diagram still is, and both are there offline. "About this site" also credits the libraries the app is
built on, in "Third-party notices" (`THIRD-PARTY-NOTICES.txt`): what a build has, and nothing it has not.

## J63 A tour on the first visit

Test: `apps/web/e2e/j63-tour.spec.ts`. Also on the project `browser-only`.

1. Open the app in a browser the tour was never shown to, on a workspace nothing was done in
   (from Home, J132, where a new user lands: the tour waits for the workspace).
2. Press "Start the tour".
3. Do what the steps ask for: open "Web Shop" ("Open" over it), go back with the breadcrumb, add
   a shape, connect "Customer" to "Web Shop" and type the label.
4. Press "Start your own diagram", then reload.

Also: go to the end with "Next", adding a shape on the way, and press "Keep the example"; open
"My workspace". Also: skip the tour, add a card, and take the tour from "More"; go to the end with
"Next" and press "Start your own diagram". Also: reload in the middle of the tour, then press
"End the tour" and reload. Also: reload at the welcome, then press Escape, add a card and reload;
delete the card and press "Take the tour". Also: go through the steps with "Next" and "Back"
without doing what they ask for, then press "End the tour". Also: open a workspace that has a
card in a browser the tour was never shown to. Also: start the tour while the layout engine's file
is still on its way, does not load, or never comes.

Expected: a card in the middle of the screen welcomes and says the tour is five short steps, in
a workspace of its own; the page behind it waits. The welcome is a modal dialog: "Start the
tour" has the keyboard, Tab and Shift+Tab stay in the card, and Escape skips the tour as "Skip
the tour" does. "Start the tour" makes a workspace "Bookshop example" with the example in it and
opens it; the user's own is not changed. Five steps follow ("Step 1 of 5"): open a box, what is
inside it, back by the breadcrumb, add a shape, connect two cards. Each says in about 40 words at
most what a part of the app is for, with a frame of light around that part and the card beside
it, never on it. A step's card stands still from the frame it shows in: it waits for what it
points at to be in its place (a "Next" pressed at once was missed as the card moved, #92), and
the bar over "Web Shop" waits for the lines, whose labels it keeps clear of. Where the layout
engine comes late, on a slow line, the box is lit and the canvas says that it is at work
(`aria-busy`) until the lines are laid; then the bar and the card show, once and in their places,
also where a frame falls between the lines being known and being drawn.
Where the engine does not load they show at once, and nobody waits longer than 5 s for it. The
first step selects "Web Shop" and lights it and the bar over it together
(the magnifier on the card is too small to see with the whole diagram on the screen). Inside,
the step says that a dashed line with an open head is a connection of the box that no part of it
has yet, as the key says. The step on connecting brings "Customer" and "Web Shop" near on every
screen, both clear of the tour's card, with "Customer" selected and its round handle shown, at
least 16 px of the screen. No step is about UML (J117). The page under the tour is the app: a
step that asks for something is done on the real thing and the tour goes on by itself, after the
label of a new connection was typed; "Next" goes on without, and opens the diagram the next step
is about. "Back" goes to the step before, on its diagram. The last card, again a modal dialog,
offers "Start your own diagram" (with the keyboard), which goes back to the workspace the tour
began in, as it was, and takes the example's workspace away; and "Keep the example", which ends
the tour in the example's workspace, kept beside the user's own with what was done in it; and
"Take a course", the courses (J118). "End the tour" ends it at any step, in the example's workspace.
It starts by itself once in a browser, and only on a workspace nothing was ever done in: not
again after it was begun or skipped (it is there again after a reload at the welcome), and not
on a workspace that has something. A reload in the middle of the tour goes on at the step it was
at, on its diagram, in the example's workspace; after "End the tour" a reload brings no tour. An
empty workspace offers it with "Take the tour", and "More" in the top bar offers it on any
workspace.

## J64 A workspace as a file

Test: `apps/web/e2e/j64-workspace-file.spec.ts`. Also on the project `browser-only`.

1. Add "Customer" and "Online Shop", connect them, open "Online Shop", add "Web App" and undo.
2. Open the workspace menu and press "Export workspace".
3. In another browser, open the workspace menu, press "Import workspace" and choose the file.
4. Open "Online Shop", redo, open the history. Reload.

Also: choose a file that is no workspace, twice; choose a workspace file of a later version. Choose one of
version 2, the whole log of a workspace that is kept in step with others, where a change was left out.
And: while the server is slow to take a new card and its undo, press "Export workspace" (not on
`browser-only`, which has no server to be slow).

Expected: the browser saves a file named after the workspace (`my-workspace.drillgram.json`):
JSON that says it is a workspace of Drillgram, with the name and the change log, an entry a
line. In the other browser the file becomes a workspace of its own, beside those that are
there, and opens at once as the first one was left: the cards, the connection, the inside of
the box, and the undone change still there to redo, with the whole history. It has the name
of the workspace it came from, or that name with "(imported)" where a workspace has it
already. It stays over a reload. A file that is no workspace is refused on a card ("This
file is not a workspace of Drillgram"), the same file again too, and one of a later version
with the advice to reload the app; nothing is made of them. One of version 2 opens as a workspace of its
own, without the change that was left out. The workspace menu is the file's one
place: the File menu does not list it a second time (J178).
A change still on its way to the server is in the file all the same, as the editor shows it.

## J65 On a phone

Test: `apps/web/e2e/j65-phone.spec.ts`. Phone project only (an iPhone: narrow, touch).

1. Open the app and press "Open the bookshop example". Open "Web Shop" and go back with the breadcrumb.
2. Unfold the key.
3. Add a person "Customer" and drag it down with a finger. Reload.
4. Reload with the example, press "Fit to screen", then add a software system "Gift Cards".
5. Connect "Support Agent" to "Web Shop" and type the label.
6. Press "Add shape" and pick a person.
7. Add two cards, press "Select several" and tap both, then one of them again.
8. In a browser the tour was never shown to, start the tour and go through it.
9. With the example, tap "Web Shop", press "Edit" in the bar over it; double tap "Analytics".
10. With the example zoomed out past where a fit stops (below 0.14), tap "Web Shop", then the
   empty canvas, then the line "Places orders in".
11. With the example, open "History", then the hints, then "Tags and perspectives".

Expected: every button of the top bar is on the screen and takes a press, in two rows, "File",
"More" and "Connect agent" too, the workspace's name readable (J129), where the app has it (with a server it has both); the page is no
wider than the screen. The row of the views wraps rather than run off the screen: "New view",
"New flow" and the notation's button are all on it. The breadcrumb's "Overview" is there to be pressed, and in
"Web Shop" the open level says "Web Shop" whole (#70), the workspace's name shortening for it. Where
the first row has no room for the open level ("Order Management"; "Shop API" two levels down), the
breadcrumb ends in a separator after the levels above, and the title of the view says the box in a
row of its own over the tabs, which keep their room. The zoom
buttons, "Model views" beside them (each entry of its menu on the screen), and the key stand above the
toolbar of the canvas, not under it. Without a keyboard there is no "Keyboard shortcuts". A
button there with an icon alone opens what says its name at once: the menu "Model views", the
panel "Hints"; the key folds into
its name. The card follows the finger and lands where it was let go, on the grid. After a
reload the diagram is in sight as a fit shows it, not the empty corner of it. The title of the
view and its tabs take one row over the canvas: the title says the box, which the breadcrumb
says there too. The example as it comes in, after a reload and after "Fit to screen" is shown no
smaller than can be read (a card's name 12 px of the screen, #78): the part with the most of the
people (C4's persons) and the boxes with parts, "Customer" and "Web Shop" among them, no card cut
by the canvas's edge but in the bottom 130 px, the toolbar and the row over it, where it is covered,
the first card no more than 40 px under the title (#82) (a little nearer than 0.353 where that is
what it takes), and the status
says "The whole diagram does not fit this screen: drag to see the rest." where that cannot show it
all (the example; a card taken far beyond the others), until the view is zoomed or panned; a card that is added comes
into sight even where the whole diagram cannot be shown. The form for the label of a
connection is as big as any form and on the screen, however small the diagram is shown. The
list of shapes stays clear of the edges of the screen, its search waits for a tap (the
keyboard would cover the shapes), and its field is called "Title", with `autocomplete="off"`:
iOS Safari offers a contact for any field called "Name", whatever its `autocomplete` says. So
is every field that names a thing (a view, a group, a workspace, a column); a field for a
person (sharing, users) keeps "Name", where a contact is what fits.
"Select several" stays pressed: each tap adds a card to the selection or takes it out, and the
toolbar with "Group" and "Delete" keeps to the screen, each of its buttons too: with a card
selected "Add shape" shows its sign alone (its name is still its name). The tour brings "Web Shop" near enough
to press its magnifier, clear of the tour's card; its light is never beyond the screen in any of its five steps, and it
speaks of taps and fingers, not of clicks, keys or scrolling; at the step on connecting, "Customer" and "Web Shop"
are both clear of the tour's card, and the handle on "Customer" is shown, at least 16 px of the screen. A tap on a card selects it and offers its actions (the bar "Selected card"
far out, with "Edit"), as on the tablet (J8); a double tap writes on it. Far out, where a line's
label would be a few pixels high, it waits: shown for a selected card at one end of the line, at
least 11 px of the screen, where it has room clear of the names and the other labels, else said
in the bar over the card ("N line labels", J123, #69); hidden again with a tap on the empty canvas.
A tap on the line itself, clear of the cards, chooses the line and shows its whole label at 11 px
of the screen or more, as a pointer over it does on a desktop (#72); before, at the phone's fit,
it says its words at most (#77). On a touch screen too a label never
stays at its own few pixels far out. The form "Edit" opens lies over no toolbar, its "Save" on
the screen, and the bar waits while it is open (#80). In step 11 each panel opens below the
view's title row, over none of its tabs and buttons, on paper of its own (no canvas shows
through it), so its heading reads on its own (#81).

## J66 Lock a workspace to look at it

Test: `apps/web/e2e/j66-lock.spec.ts`. Also in the project `browser-only`.

1. Add "Online Shop" and "Billing", connect them with "Pays", and press "Lock" in the top bar's
   menu "More".
2. Try to change the diagram: drag "Billing", double-click its name, its text and the label
   "Pays", select it and press Delete, Ctrl or Cmd with Z and with D, right-click the canvas.
3. Open "Online Shop", go back with the breadcrumb, and open the File menu.
4. Reload. Press "Unlock" and add a person "Customer".

Expected: "Lock" stays ticked and the toolbar of the canvas says the workspace is locked, with
a button to unlock it instead of the shapes. Undo, Redo, Arrange and History are disabled, and
in the File menu Import and "Clear workspace"; a card has no buttons to edit, add icons or copy, and no handle to
connect; there is no button for a new view. Nothing of step 2 changes the diagram, opens a field
or a menu, or says that something went wrong. Opening a box, the breadcrumb, panning, zooming,
the search and the export work as ever. The lock is kept in the browser for this workspace, so
it is still on after the reload. Once unlocked the editor works as before, and the change log
has the three changes of step 1 and nothing from the time it was locked. The lock is this
browser's: an agent (J7) and the others in a shared session (J19) still change the workspace.

## J67 Import a Miro board

Test: `apps/web/e2e/j67-miro-board.spec.ts`

Miro has no open file export. Three ways in: items copied on a board and pasted (what Miro puts
on the clipboard, undocumented); the board exported as a vector PDF (Board, Export, "Export as
image", "Vector PDF"), read back from its drawing as Confluence's whiteboards do; or a whole
board read through Miro's REST API with an access token the user makes in Miro (an app of
their own with the scope `boards:read`, installed to their team; not everybody may make one).
The token is used for the one import and not kept.

1. Open the app, press "File", "Import", then "Miro".
2. On a Miro board, copy a frame with two sticky notes and a connector between them; paste
   into "Miro items" and press "Import from Miro". Open "Checkout".
3. Again, "Or open a board exported as a vector PDF": choose the PDF, press "Import from
   Miro". Open "Frame".
4. Again, "Or read a whole board, with an access token": paste the board's link and the token,
   press "Import from Miro". Open "Checkout". Go back and undo.
5. Copy a rounded box "Plain", an icon "Resize" of Miro's AWS library and a screenshot beside
   them; paste and import. Convert "Resize" to a "Box (Basic)".

Also: paste what is no copy from Miro; open a file that is no PDF; a token Miro refuses; a link
that is no board's.

Expected: the dialog opens with the cursor in "Miro items", so a paste goes in at once; opening
"Or read a whole board, with an access token" puts it in "Board link". The field says what the
paste or the PDF holds ("3 boxes and 1 connection from Miro", "… from board.pdf"). From the PDF, a frame is called "Frame" (Miro leaves its title
out), a box is a closed outline, a connection an open line from box to box, towards its
arrowhead, and a text beside such a line its caption; a text in no box is a box of its own.
Every shape of Miro's Basic, Flowchart and Callouts libraries comes as one of ours, by its name
from a paste or a token; from a PDF by its outline and what is drawn on it (the bars of a
subroutine, the rim of a database), all but the Callouts bracket, which the PDF leaves out. The
board comes onto the open diagram as one change: from a paste or a token each card where it
stands on the board and as large (larger only where its text needs it), a shape with its fill as
the nearest of our colours; from a PDF each box where the page draws it, its fill the nearest of
ours, a connection with its colour and dashes, and a dialog "Imported from Miro" says what came
and what was left out (J185). A frame is a
box with what stands in it inside, and so is a shape drawn round other items (from a paste or a
token: what it wholly covers is inside it, sticky notes alone stay stuck on it); a sticky note, a shape, a text and a card are boxes named
by their first line, the rest of their text is the description; a shape keeps its outline
where we have it (a can is a cylinder, a rhombus a diamond); a connector is a connection with
its captions as the label and its colour. What has no shape of ours comes in kept as drawn
(J181) where the paste or the token says where it lies: a shape of a library we have none for
("Resize") an outline of its size in its fill with its text, an image, a document or an embed an
outline named by its title (its picture is never asked for); each red with "Convert to Drillgram
shape", "Plain" not. From a PDF an outline none of ours matches, a line joining no two boxes and
a scribble come in kept as drawn too; from a paste or a token without a place such a shape is a
plain box, and an image, a document or an embed comes only where a connector ends at it. A
connector with a loose end does not come. One
undo takes it back. What is no copy from Miro, a file that is no PDF, a refused token or a link that is no board is
said at the field, and nothing comes in.

## J68 Resize a card

Test: `apps/web/e2e/j68-resize-a-card.spec.ts`

1. Open the app and add a box "Notes" and a database "Orders DB".
2. Select "Notes" and drag its bottom right corner down and right; then its top left corner up
   and left. Make "Orders DB" taller.
3. Undo, then reload the page.
4. On another workspace add "Notes" and "Neighbour" beside it, and drag the right corner of
   "Notes" into "Neighbour".
5. Lock the workspace and select a card.
6. Add "Notes" with a few lines of text and "Customer Accounts Service"; pull each in, far.
7. Add "Notes" and "Neighbour"; pull the corner of "Notes" out and back, still holding, first
   sideways, then down.
8. Add the initial state "Start" of a state machine and pull its corner out a little, then in.
9. Pull "Notes" larger and press Escape, still holding. Pull before the
   core's part for a canvas has come, and once more where that has failed to load.

Expected: a selected card has a handle on each corner and can be pulled at each side; an
unselected one shows none. The card follows the pointer and lands on the grid, the side across
from the one pulled staying where it was; a shape's outline is drawn at the new size. Each
resize is one change ("Resized "Notes"") that one undo takes back, and the size stays after a
reload. A card made to reach into another goes back to its size, and a card says
"Notes" would reach into another card. A locked workspace offers no resizing. A card stops
where its text would no longer show whole: no line of the text, no part of the name cut off
(a sticky note's text scrolls, so it has no such limit). A sign smaller than any card grows with
the first step, and is pulled no smaller than it was. While a card is resized, a width or
height being changed that is the same as that of a card nearby is marked in green across both,
as equal gaps are while dragging; letting go takes the marks away.
Escape puts the card back as it was, without a change; the handles are there from the start, and
without the core's part a pull says why nothing is resized.

## J69 Stick a note on a shape

Test: `apps/web/e2e/j69-sticky-notes.spec.ts`

1. Open the app, add a box "Checkout" and, with "Sticky note" beside "Add shape", a sticky note
   with the text "Ask legal".
2. Move "Checkout"; then drag "Ask legal" over "Checkout" and let it go.
3. Move "Checkout" again, open the history, reload the page.
4. Drag "Ask legal" away from "Checkout", move "Checkout", press the pin, move "Checkout", undo
   twice.
5. With "Stock" between "Checkout" and "Payment" and a connector from one to the other, stick
   a note on "Checkout".
6. Press "Hide sticky notes", reload, press "Show sticky notes".
7. Add "Payment" connected to "Checkout", arrange, add a loose note, move "Payment", arrange
   again.
8. Import a Miro board through its access token, with a sticky note lying over a shape's corner
   and one lying by itself.
9. Drag "Sticky note" onto the empty canvas and let go; drag it onto "Checkout" and let go.
10. Open a software system "Shop" with "Checkout" and "Stock" inside, stick a note on "Checkout"
    and move it far off, add a loose note, group "Stock" with the loose note.
11. With "Ask legal" stuck on "Checkout", add a box named "constructor" and drop it on "Checkout".
12. Zoom out below 0.35.

Expected: a sticky note is a square of yellow paper with its text alone, Markdown, no title,
no "Open" and no "Icons"; "Colour" gives it other paper (J70). A double-click opens its text in
place, with no handle of the card over the field. Its first line names it in lists and the history: "Added a sticky note "Ask legal"". Loose, it is a card as any other
and stays where it is when "Checkout" moves. While it is dragged over a card, that card is
outlined: let go, the note sticks on it, right there, lying over the card ("Stuck "Ask legal"
on "Checkout"", one change), with a red pin ("Stuck on Checkout"). It goes where the card goes,
the same way, also while the card is dragged. Moved by itself it stays stuck, over anything; a
dashed line runs to the card where it lies off it. A press on the pin takes it off ("Took "Ask
legal" off "Checkout""): it then keeps its gap as any card, off the card it lay on; undo sticks
it back. A note on a card is no card for the connectors: the line around "Stock" stays as it
was. Focus on either keeps both clear. Hidden, no note and no line is drawn, also after a reload
(kept in the browser); shown, they are back. "Arrange" lays the cards out as if there were no
notes ("Payment" lies where it did without them); a stuck note goes along with its card, a loose
one is moved clear of the cards and loose notes. From Miro every sticky note is one of ours,
all its text the note's, and one that lies on a shape (not a frame, not a shape drawn round
other items, not another note) comes in stuck on the shape it covers most, over its top right
corner; from a paste or a token, not from a PDF. A sticky note is stuck per view:
on another view the same note may be loose. Dragged from the toolbar, a note's text is asked where it is
let go and the note lands with its middle there: on the empty canvas loose, on "Checkout" right
there, stuck on it. A note makes no frame larger, stuck or loose: the frame of the opened box
stays around its other cards, and a note stands in no group (grouped with "Stock", the frame is
around "Stock" alone). A box may have any name, those every object of JavaScript has too: dropped
on "Checkout", "constructor" goes to a free place beside it, as any card does. Far out a note still
shows its words, as small as they are there, where a card's text waits: a note is nothing but them.

## J70 Colour a card

Test: `apps/web/e2e/j70-colour-a-card.spec.ts`

1. Open the app, add a box "Checkout" and a database "Orders DB".
2. Select "Checkout", press "Colour" on its corner, pick "Blue". Give "Orders DB" "Green".
3. Reload, give "Checkout" "No colour", open the history.
4. Lock the workspace and select a card.

Expected: every card has "Colour" on its corner, with nine light colours and "No colour" (a
sticky note has no "No colour": it is yellow paper without one). The card, or a shape's
outline, is filled with the colour, its ink dark in every theme; the SVG and PNG export draw
it so. Each colour is one change ("Coloured "Checkout" blue", "Took the colour off
"Checkout""), kept after a reload. A locked workspace offers no colours.

## J71 Keep the workspaces in a folder

Test: `apps/web/e2e/j71-folder.spec.ts`. Project `browser-only` only.

Without a server, Chrome and Edge can keep the workspaces in a folder of the device instead of
the browser's own storage: the folder is then the truth, and what changes there (a `git pull`,
a sync tool, another machine) is what the app shows.

1. Add "Customer". Open "About this site", press "Keep in a folder" and choose the folder
   "diagrams".
2. Add "Online Shop" and reload.
3. Put a workspace file "billing.drillgram.json" into the folder from outside the app, and
   open the workspace menu.
4. Change "my-workspace.drillgram.json" from outside: add a card "Mail" to its log; then
   write it again with the first change alone.
5. Open the app in a browser that has to be asked again for the folder, and press "Open the
   folder".
6. Open "About this site" and press "Keep in this browser instead".

Also: a file of a later version, or one that cannot be read, in the folder; a browser that cannot open folders
(Safari, Firefox).

Expected: the folder holds a file a workspace, in the format of J64
(`my-workspace.drillgram.json`), with every change in its log as soon as it is made; what the
browser kept before is copied in. "About this site" says "Kept in the folder diagrams". A
file put into the folder is a workspace in the menu and opens with its cards. A change made
to a file from outside shows within seconds, without a reload; a file written anew (shorter,
or with other changes) is the workspace from then on, as after "Start over". One of version 2, a
whole log somebody keeps in a repository, stays whole when the app writes to it. Where the
browser asks again, the app says that the diagrams are in "diagrams" and opens them after
"Open the folder". "Keep in this browser instead" brings back what the browser kept, as it
was; the folder's files stay. A file the app cannot read stays as it is and is no workspace in the menu: a card
names it and says why, once, until it can be read. A browser that cannot open folders offers no "Keep in a
folder".

## J72 The app opens after an update

Test: `apps/web/e2e/j72-opens-after-an-update.spec.ts`. The service worker's steps in Chromium only.

The browser keeps a copy of the app (the service worker). After a deploy that copy can ask for
files the site no longer has: they went with the earlier build.

1. Ask the site for a file of an earlier build (`/assets/index-gone.js`), and for a page of
   the app (`/w/some-workspace`).
2. Open the app, then reload it with a kept page whose files are all gone.
3. Open the app where the part it loads later (the workspace page) is gone the first time: open
   the workspace from Home (J132).
4. The same while the browser still fills its copy of the app: one file of it comes only once
   the app has loaded anew.
5. Leave the editor for another page while a file of it fails, as a browser stopping the loads
   of a page being left reports them. Then the same on a page that stays after all (a `mailto:`
   link is about to leave it too).

Expected: the file is not found (404, no page of the app in its place); the page of the app
is. Where the kept copy or a part of it is gone, the app throws away the copy, loads anew from
the site once and opens on the workspace, never on an empty white page; loaded anew on the way
from one page to another, it opens where it was going (the workspace pressed on Home), not where
it was. It does not wait for a copy still being filled, which answers no page yet. A page being
left goes where it was going and does not load itself anew; one that stays loads anew a moment
later. The console says which file made the page load anew.

## J73 Jump to a camera mark

Test: `apps/web/e2e/j73-camera-marks.spec.ts`. Desktop only: it needs a keyboard.

1. Open the app, add the boxes "Checkout" and "Payment".
2. Pan the view, hold M and press 1. Pan and zoom elsewhere, hold M and press 2.
3. Pan away, press M, then 1. Press M, then 2.
4. Reload, press M, then 1.
5. Press M, then 5. Press M, then Escape.
6. Lock the workspace, press M, then 2. Open "Checkout" and press M.

Expected: holding M and pressing a number from 1 to 9 keeps the view as it is (where it looks
and how near) as that mark, says so ("Mark 1 set") and puts its number on the minimap. M
alone lights up the marks of this diagram on the minimap and says which numbers there are;
then a number brings the view back to that mark, gliding there: the cards stand on the screen
where they stood when it was set, at the same size. Marks are kept in the browser, per
diagram, also after a reload; they are no change to the workspace (nothing in the history)
and work on a locked one too. A number without a mark says so on a card. Escape, a click or
another key puts the marks back to small. Inside "Checkout" there are no marks yet: M says how
to set one. The keyboard shortcuts list both keys.

## J74 Open a box on the view you are on

Test: `apps/web/e2e/j74-open-on-the-same-view.spec.ts`

1. Open the app, add "Online Shop", open it and add the container "Web App".
2. On the Overview add a view "Deployment" with the cards of the first view, and open
   "Online Shop" from there.
3. Add a view "Deployment" to "Online Shop", without cards, and add the container "Queue" on it.
4. Go to the Overview, to its tab "Deployment", and open "Online Shop".
5. Go to the Overview's tab "Structure" and open "Online Shop".
6. Add a view "Flow" to the Overview with its cards, and open "Online Shop" from it.

Expected: a box opens on its view with the same name as the view it is opened from, so a
layer (deployment, data flow) can be followed down from box to box. In step 2 "Online Shop" has
no "Deployment" view yet and opens on its first view, "Structure". In step 4 it opens on its
"Deployment" view, with "Queue" and the title "Online Shop - Deployment" after its type (J93); the breadcrumb leads
back up through "Online Shop". From the Overview's first view, and from "Flow", which
"Online Shop" has no view of, it opens on "Structure". The name must be written the same.

## J75 Draw a network

Test: `apps/web/e2e/j75-network-shapes.spec.ts`

1. Open the app, press "Add shape" and look at the "Network" tab.
2. From there add a "Firewall" "Perimeter", a "Router" "Edge router" and a "Switch" "Core
   switch"; search "wifi" and add the access point "Office AP".
3. Connect "Perimeter" to "Edge router" and "Edge router" to "Core switch".
4. Open the form of "Core switch" and choose "Layer 3 switch"; reload.
5. Export the diagram as SVG.

Expected: the Network library has the shapes a network drawing is made of, as outlines of our
own like the other shapes: Router (a flat cylinder with arrows on its top), Switch (a flat box
with arrows on its top), Layer 3 switch, Firewall (a brick wall), Server, Load balancer,
Network storage, Wi-Fi access point, Antenna, Workstation (a screen on a stand), Laptop,
Mobile device, Printer and the Internet (a cloud). A shape with a sign on its top (arrows,
bricks, waves) keeps its name below the sign. They connect, colour, resize, copy and are kept
like any other shape; a connector reaches their outline. The form lists them as a group of
their own, "Network". The SVG export draws them.

## J76 Draw with a cloud's own icons

Test: `apps/web/e2e/j76-cloud-icons.spec.ts`

1. Open the app, press "Add shape" and look at the tabs; open "AWS".
2. Search "lambda" and add "AWS Lambda" as "Resize images".
3. From "Google Cloud" add "Cloud Run" as "API"; connect "API" to "Resize images".
4. Reload, then export the diagram as SVG.
5. Add a plain box "Orders DB", choose the shape "Icon" in its form, then give it the icon
   "PostgreSQL".

Expected: after Network come a library for each cloud whose icons the app has (J36): "AWS",
"Azure", "Google Cloud", "Kubernetes" and "Cloudflare", each with its icons by name, shown as
they are. AWS's group icons are not among them: they belong on frames. Found by the search, a
cloud's shape says its library ("Add Table (Azure)"), as the clouds share names with each other
and with the Basic shapes. A shape from one of them is a box with the shape "Icon":
the icon stands large above the name, with no outline around them until the card is
selected; the icon's name is said under the pointer. It connects, is kept and exported like any
box: the export draws the icon above the name. Any box can take the shape "Icon" (Basic) and
then shows its icon large; until it has one, a dashed square stands where it will go.

## J77 Frames as a cloud draws them

Test: `apps/web/e2e/j77-cloud-frames.spec.ts`

1. Open the app and add the boxes "Web", "Worker" and "Mail".
2. Select "Web" and "Worker", press "Group", choose the style "Public subnet" of AWS and leave
   the title empty.
3. Double-click the frame's name, choose "Private subnet", save; undo, redo; reload; export
   the diagram as SVG.
4. Group "Mail" as "jobs" with the style "Namespace" of Kubernetes.

Expected: the group's form offers the frames of each cloud beside the plain one: AWS (AWS
Cloud, AWS account, Region, Availability Zone, VPC, Public subnet, Private subnet, Security
group, Auto Scaling group, Corporate data center), Google Cloud (Project, Region, Zone, VPC
network, Subnet), Azure (Subscription, Resource group, Region, Virtual network, Subnet) and
Kubernetes (Cluster, Namespace, Node). A frame with a style is drawn in that cloud's colour for
it, with a solid or a dashed line as the cloud draws it, some with a tint inside; where the
cloud has an icon for it, the icon stands at the frame's top left, unchanged, before the name.
A title left empty is the style's name ("Public subnet"). The key lists each style on the
diagram with its colour. The style is kept, and a change of it is undone like any other. The
SVG export draws the frame the same, its icon too. Frames stand inside frames in J79.

A second test, on a tablet zoomed far out: the bar over a card in a frame ("Selected card") lies
over none of the frame's buttons, and a double tap on the frame's name opens its form. The bar
keeps clear of every control on the canvas a finger presses or drags, as of the cards (#57).

A third test, zoomed far out: "Mail" is selected, its bar over it, and grouped as "jobs". In no
frame of the screen does the bar lie over the new frame's buttons: it is placed anew with what
comes to stand on the canvas, not some frames later, when the second press of a double click on
the name went to the bar's "Open".

A fourth test, zoomed far out: "Mail" was grouped as "jobs" beside another frame and that undone;
"Mail" is selected and the frame brought back with "Redo". No form closes and no panel changes,
only the frame is new: in no frame of the screen does the bar lie over its buttons either.

## J78 Connectors spread over the side of a card

Test: `apps/web/e2e/j78-connectors-spread-over-a-side.spec.ts`

1. Open the app and add the software systems "Online Shop", "Billing", "Shipping" and "Stock".
   They land side by side.
2. Connect "Online Shop" to "Billing" ("Charges with"), to "Shipping" ("Ships with") and to
   "Stock" ("Reserves in").
3. Drag "Billing", "Shipping" and "Stock" below "Online Shop" and to its right, each further
   down: "Stock" first, then "Billing", "Shipping" last.

Expected: all three connectors leave "Online Shop" at the bottom, and their ends split that side
into four equal parts, not bunched in its middle. No two of them cross and none runs through a
card. Where a connector would run through a card, onto another connector or under a label if
its end moved, that end stays, and the others share the room beside it. A connector straight from
card to card stays where it is.

## J79 Frames inside frames

Test: `apps/web/e2e/j79-nested-frames.spec.ts`

1. Open the app, add the boxes "Web", "API", "DB" and "Mail"; put "Web" in a frame "Public
   subnet" and "API" in a frame "Private subnet" (J77).
2. Press the name of "Public subnet", then that of "Private subnet" with Shift; press "Group"
   and choose the style "VPC".
3. Press the name of the VPC and group it as a "Region".
4. Move "Web" down; Arrange; fit the diagram to the screen.
5. Double-click the name of "Private subnet", choose "Inside: No frame" and save; reload.
6. Delete the VPC frame with its ×; export the diagram as SVG.

Expected: pressing a frame's name selects every card in it, at any depth, and Shift adds a
frame's cards to what is selected. Grouping cards that make up whole frames puts those frames,
whole, in the new frame, instead of taking the cards out of them; a card that is not a whole
frame leaves its frame for the new one, as before. A frame is drawn around its cards and the
frames in it, with room above them for its name, and under the frames in it. Moving a card moves
every frame around it, and no card outside a frame may come into it at any depth. "Fit to
screen" shows the frames whole, names and all. Arrange keeps
each frame whole, the frames in it too. Its form says which frame it stands in ("Inside") and
moves it out or into another, never into itself or a frame in it. Deleted, a frame leaves its
cards and the frames in it to the frame around it. The export draws the frames the same, an
outer one under those in it. A line from a card in a frame to a card in a frame inside it
(second test) runs around the names of the frames, and its label lies on none of them.

## J80 Diagrams in a page of your own, read-only

Test: `apps/web/e2e/j80-viewer.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/ShareJourney.swift`

1. Open the app, add a person "Customer" and the software systems "Online Shop" and "Billing",
   connect "Customer" to "Online Shop" with "Places orders in"; open "Online Shop" and add the
   containers "Web App" and "Database".
2. Export it for the viewer (File menu, "Export", then "Viewer").
3. Put the file beside the viewer (`build:viewer`, files for any static host) and open
   `viewer.html?src=<the file>`.
4. Try to change the diagram: double-click "Web App", select it and press Delete, Ctrl or Cmd
   with Z, right-click the canvas.
5. Search for "Billing" (Ctrl or Cmd with K) and press Enter; open "Online Shop" again with its
   magnifier; reload.
6. Open a page of your own that has the viewer's `embed.js` and
   `<div data-drillgram="<the file>">`; press "Full screen", then again.

Expected: the file is named after the diagram (`online-shop.json`), says it is a diagram for
the viewer and holds the diagrams as they are now, not their history nor the comments. The viewer
opens on the diagram that was open when it was exported, with the workspace's name as the
page's title, and shows all of it in the middle of the screen, whatever its size. It has no button that changes anything (Lock, Arrange, Undo, Redo, History, Import,
Clear workspace, new view, the shapes) and its toolbar says it is read-only, with no way to
unlock; its list of keyboard shortcuts names only those that work there (the search, camera marks,
selecting). Nothing of step 4 changes the diagram, opens a field or a menu, or says that something
went wrong. The search, opening a box, the breadcrumb, focus, the minimap and the export work as
in the app; the address names the open diagram, so a reload stays on it. The page of step 6
shows the same diagram in a frame of the div's size, fitted to it, so every card is in sight; the
viewer's styles do not reach the page. "Full screen" in the viewer's top bar opens the frame to
the whole screen, and pressed again goes back; a browser that lets no page do that (an iPhone)
has no such button.
A file that is not there, or no diagram for the viewer, says so on the page.
The libraries the viewer is built on are named in `THIRD-PARTY-NOTICES.txt` beside it.

## J81 Inside a box, a part of another box stands there as that box

Test: `apps/web/e2e/j81-another-box-stands-as-itself.spec.ts`

1. Open the app and add the software systems "Online Shop" and "Payments". Inside "Online Shop"
   add the container "Web App", inside "Web App" the component "Checkout".
2. Open "Payments", add the container "Card API" and the existing objects "Web App" and
   "Checkout". Connect "Web App" to "Card API" ("Charges cards with", HTTPS) and "Checkout" to
   "Card API" ("Pays with", JSON/HTTPS).
3. Go back to the Overview, open "Online Shop", then "Web App".
4. Export the diagram as SVG, Mermaid and D2; reload the page.

Expected: on the Overview one line runs from "Online Shop" to "Payments" and says "2
connections". Inside "Online Shop" (C4's Container diagram) the other system stands as the
system, "Payments", never as its container: what is outside the opened box stands as the box
that holds it beside the opened box (any box: a sibling container of the same system stands as
itself, another system as that system). The line from "Web App" to "Payments" says "2
connections". Inside "Web App" the line from "Checkout" to "Payments" stands for one connection
and says it: "Pays with [JSON/HTTPS]". The container's own connection to "Card API" is said by
that line: no line runs to the frame, and the key has no "Relationship of the box, not yet of a part". The export
shows the same cards and the same labelled line, without "Card API", and so does the page after
the reload.

## J82 Infrastructure nodes stand on deployment views only

Test: `apps/web/e2e/j82-infrastructure-nodes.spec.ts`

1. Open the app, add the software system "Online Shop", open it and add the container "API"
   (Go). Go back to the Overview.
2. Add a view "Deployment" to the Overview, without cards. Add the existing "API" to it, and
   from the "C4" tab of "Add shape" the "Infrastructure Node" "Load Balancer" (nginx), with the
   shape "Load balancer". Connect "Load Balancer" to "API" ("Forwards requests to", HTTPS).
3. Go to the Overview's "Structure", open "Online Shop" there; go back up.
4. On "Deployment", export the diagram as SVG, Mermaid and D2; reload the page.
5. Add a view "Network" to the Overview, without cards, and add the existing "Load Balancer"
   to it; delete it there. Go to "Deployment" and delete "Load Balancer" there; undo.

Expected: C4's infrastructure node (c4model.com: DNS services, load balancers, firewalls) is in
the "C4" tab beside Person, Software System, Container and Component. Its card says
"Infrastructure node: nginx" and takes an outline like any box, the Network library's too; the
key lists "Infrastructure Node" on a diagram that has one, and only there. It never comes onto a
diagram by itself: not on the Overview's "Structure", although it stands in no box, and not
inside "Online Shop" as a card around the frame, although it is connected to "API"; nor does any
box come there because of it. Where it is not, none of its connections is drawn: neither
"Structure" has a line. On "Deployment" it is connected to "API" as drawn. The SVG shows it; the
Mermaid export writes it as a container (Mermaid's C4 diagrams have no infrastructure node), the
D2 export as an "Infrastructure Node". After the reload it is where it was, and nowhere else.
Delete takes its card off a view; on the last view it stands on it deletes it, with its
connections, and undo brings it back. Other kinds are deleted as before (J51).

## J83 A deployment node opens like any box, one level at a time

Test: `apps/web/e2e/j83-deployment-nodes.spec.ts`

1. Open the app, add the software system "Online Shop", open it and add the containers "API"
   (Go) and "Database" (PostgreSQL). Connect "API" to "Database" ("Reads from and writes to",
   SQL). Go back to the Overview, add the software system "Mail", add it to "Online Shop" and
   connect "API" to it ("Sends mail through").
2. Add a view "Deployment" to the Overview, without cards. Add from the "C4" tab of "Add shape"
   the "Deployment Node" "Data centre" (Hetzner).
3. Open "Data centre" and add the deployment nodes "web-01" (Ubuntu) and "db-01" (Ubuntu).
4. Open "web-01" and add the existing "API" to it. Go back to "Data centre", open "db-01" and add
   the existing "Database". Go back to "Data centre", open "web-01" again, add the existing
   "Mail" there and go back.
5. Go to the Overview's "Structure", open "Online Shop" there; go back up.
6. Reload the page. Open "Data centre", then "web-01", and delete "API" there; undo.

Expected: C4's deployment node (c4model.com: a server, a virtual machine, a Docker container, an
execution environment) is in the "C4" tab beside the Infrastructure Node. Its card says
"Deployment node: Hetzner" and has an "Open" button like any box; the key lists "Deployment
Node" on a diagram that has one. Its card shows what runs inside it, a small box each, as C4
draws a node nested: "Data centre" holds "web-01" and "db-01", "web-01" "API" and "Mail", "db-01"
"Database" (the first four, then how many more; zoomed far out, at 10 px of the screen or more, as
many as the card has room for, then how many more, or only how many: J120). The SVG and PNG export draw
the list so too (#63; `export/__tests__/svg.spec.ts`). Opened, it is the frame
around what stands in it, one level deeper each time: inside "Data centre" the cards "web-01" and "db-01"; inside "web-01" the
container "API" itself, in the frame: deployed there, not copied. Around the frame stands what
is connected to what stands in it, as any box's diagram has it, each as where it runs: inside
"web-01" the card "db-01" outside the frame, "API to db-01: Reads from and writes to [SQL]"; on a
structure diagram no deployment node comes so, and on a node's diagram no software system made
of containers comes for its own connections (its containers stand where they run). "Mail" stands
around the frame of "web-01" until it is added there: then it is deployed there, in the frame.
A card that a diagram put around its frame by itself goes again when nothing brings it any more. The breadcrumb leads back through the view each
node was opened from: inside "Data centre" its first entry is "Overview: Deployment". A node's
diagram is a deployment diagram and says so: its view is called "Deployment" (not "Structure")
and its title is "Deployment View: Data centre" (J93). On "Data centre" the
connection made between the containers runs between the nodes they are deployed in: "web-01 to
db-01: Reads from and writes to [SQL]". "Deployment" shows "Data centre" as one card and no line.
A deployment node never comes onto a diagram by itself: not on the Overview's "Structure",
although it stands in no box, and nothing of it inside "Online Shop", where "API" and "Database"
are connected as before. After the reload everything is where it was. Delete takes the card of
"API" off "web-01" and leaves the container in "Online Shop"; undo puts it back in the frame.

## J84 A deployment node says how many instances it runs

Test: `apps/web/e2e/j84-deployment-node-instances.spec.ts`

1. Open the app, add a view "Deployment" to the Overview, without cards, and add the
   "Deployment Node" "Backend container" (Docker) with the instances "1..10".
2. Open its form, change the instances to "3" and save; export the diagram as D2 and SVG.
3. Reload; open its form, clear the instances and save; undo.

Expected: the form of a deployment node has a field "Instances" beside its technology; no other
kind has one. Its card says "x1..10" in its bottom right corner (C4: an instance count, as Fig 8-9
of the book draws "x1..10"), then "x3"; without a count nothing. The key's "Number of instances"
has the count as its sign, as wide as the count, beside its words, not over them. The opened node says it on its
frame's name too. D2 writes it after the bracket of the kind ("[Deployment Node: Docker] x3") and
reads it back; the SVG shows it. It is kept over a reload; clearing it is one change, undone by
one undo.

## J85 A connection is drawn solid, dashed or dotted

Test: `apps/web/e2e/j85-line-styles.spec.ts`

1. Open the app, add "Shop" and "Billing", connect them with "Sends events to".
2. Double-click the label, press "Dashed" among the lines, then "Dotted". Close the form.
3. Undo, reload; export the diagram as SVG and D2.
4. Open the form again and press "Solid".

Expected: the form of a connection has a row "Line" under its colours, under "Style" (J2): solid, dashed and dotted,
the one in use marked (C4: solid for synchronous, dashed for asynchronous, as the key says). The
label lies under the row of the views' tabs at the top of the canvas, and nothing of that row
covers its middle (the matrix and "New sequence diagram" stand in "Model views" with the controls of the view). A
press draws the line so at once and the form stays open; each press is one change. The key lists
"Relationship, dashed" or "Relationship, dotted" for a line drawn so, and only then. It is kept
over a reload. The SVG export draws the dashes; D2 writes them as the line's `stroke-dash` and
reads a short dash as dotted, a longer one as dashed. "Solid" gives the usual line back. The
line one level up has a stroke of its own (J18), none of these three. Not yet: the Mermaid
exports.

## J86 A frame with a colour and an opacity

Test: `apps/web/e2e/j86-frame-colours.spec.ts`

1. Open the app, add the boxes "Web", "API" and "Mail"; group "Web" and "API" as "prod".
2. Double-click the frame's name, press "Blue" among the colours, set "Opacity" to 40 and save.
3. Undo, redo, reload; export the diagram as SVG.
4. Group "Mail" with the style "VPC" of AWS, the colour "Orange" and the opacity 100.
5. Open the form of "prod" again, press "No colour" and save.

Expected: the form of a frame, new or changed, has a row "Colour" under its style: none and the
eight colours of a connection (J55), the one in use marked, and a slider "Opacity" from 0 to 100
in fives, its number beside it. The frame's line and name take the colour, in the theme's tone of
it; the inside is filled with it as strongly as the opacity says (0 none, 100 solid), over the
frames it stands in and under its cards. From half on, the name stands on the canvas's colour,
so that it stays readable. A cloud's frame (J77) keeps its line and its icon and takes the
colour. Each save is one change, kept over a reload; the SVG export draws the colour and the
fill. "No colour" gives the frame its own colour back (grey, or its cloud's) and keeps its
opacity. An agent sets both too (J7). The key, on the canvas and in the export, lists a
coloured frame by its look and colour, drawn so ("Group, blue", "VPC (AWS), orange"), instead
of its plain or cloud entry, which stays only while a frame without a colour has that look.

## J87 Hints when a diagram breaks the rules of its notation

Test: `apps/web/e2e/j87-notation-hints.spec.ts`; iPad and iPhone (steps 1–3, "Ignore here" and an undo of step 4, the switch of step 5, without the reloads): `apps/apple/DrillgramUITests/HintsJourney.swift`

1. Open the app, pick "C4 diagram" under "Notation", add the software system "Shop" (described).
   Open it and add the container "API" (described, no technology).
2. Press the count of hints in the header. Go back to the Overview and press the hint.
3. Press Escape, open the hints again and press the hint's pencil ("Open its form"). Give "API"
   the technology "Go" in the form.
4. In another workspace in C4: "Shop" with the containers "Web" and "API" (described, with their
   technology), connected without a label. Open the hints, press the pencil of the hint about
   the label, then Escape; press the hint about the label and type "Calls". Press "Ignore here" on the hint about the technology, reload, then undo.
5. In another in C4: the plain boxes "Web" and "API", connected without a label; then the container
   "Queue", with nothing said. Open the hints, switch "C4 rules" off, reload, and on again.
6. In another: the UML classes "Party" and "Customer", "Customer" a generalization of "Party".
   Then "Party" a generalization of "Customer" too, labelled "loops back"; open the hints, then
   delete "loops back".
7. In another: the notation "UML use case diagram", the actors "Clerk" and "Manager" and the use
   case "Pay"; "Clerk" associated with "Manager", and an include from "Clerk" to "Pay". Then
   delete the include and open the hints.
8. In another: a component diagram, the components "Checkout" and "Billing", the interface
   "IOrders" and the actor "Clerk"; the port "out" on "Checkout", requiring "IOrders", "api" on
   "Billing", providing "Checkout", and "plug" on "IOrders". An assembly from "out" to "api", a
   delegation from "plug" to "out" labelled "hands on", a connector from "out" to "Clerk"; open
   the hints, then delete "hands on".
9. In another: an object diagram, the class "Order" (`+total: Integer`), its object "order1" with
   `total = 4.5`, the object "ann" of "Customer" and a link from "ann" to "order1"; then the class
   "Customer". A view "Hardware" drawn as a deployment diagram, with the node "Till" and the
   execution environment "JVM", both with the stereotype `device`; open the hints.
10. In another: the Overview as an interaction overview, the initial node "Start", the decision
   "Paid", the interaction uses "Checkout" and "Refund" naming no interaction; control flows from
   "Start" to "Paid", from "Paid" to both uses, and from "Refund" back to "Start" ("again"). Open
   the hints, open "Checkout", go back and delete "again".
11. In another in C4: the system "Shop" (described) and "Payments" (not). Press the count and,
   before letting go, undo.

Expected: soft, like MagicDraw's model validation but light. A rule set belongs to a shape
library (C4, UML; OCL constraints register into the same engine later), checks only the
boxes of its own library and the lines between two of them, and is on only while the workspace
uses its shapes: plain boxes and flowchart shapes never get a hint, and without a C4 shape or a
box with UML data the header has no count. C4's rules check only what stands on a view drawn in
C4 (its own notation or one taken on from around it, J93): C4's shapes in a view of "Any shapes"
or of a UML notation get none of C4's hints (J128). A hint never refuses an edit and never shows an error
card: it is a small
marker on the card (top left, beside "Open": a double-click anywhere on the card still reaches
the card), which takes a press 24 px round its middle at full size (WCAG 2.5.8) or the line ("Hint: …", one marker for several, "2 hints: …"), listed in the key, and
the count in the header ("1 hint", "3 hints", "Hints off"; at none its icon alone, as wide as
"0 hints" so nothing beside it moves, named "No hints"; on a tablet or a phone
the marker and the number, with the controls of the view: the header has no room there). The count opens
the panel "Hints", though it changes as it is pressed (WebKit took no such press, #46): one line per hint saying what is wrong and why ("Container 'API' has no
technology: C4 asks for one on every container"); pressing it opens the view and selects the
card, or opens the line's label to be typed. Each hint has a pencil too, "Open its form"
(not when locked): its view opens with the card and its form beside it, or with the line's form. Escape closes the
panel, as it closes every panel of the top right corner. The technology clears the hint at once, in the
marker, the count and the list. C4's rules (docs/agents/c4.md): a relationship without a label;
one between containers without a technology; a container or component without a technology;
an element without a description; an infrastructure or deployment node on a view that is no
deployment view; a container in no software system, a component in no container; a person or
software system on a Container or Component diagram connected to nothing on it. UML's rules
(UML 2/15, docs/agents/uml.md) check the boxes with UML data only, so a workspace of C4's shapes
alone has no "UML rules" in its panel, and one of classes alone no "C4 rules": a cycle of
generalizations ("Class 'Party' is its own ancestor, through 'Customer': UML allows no cycle of
generalizations", on each class in it), a multiplicity that does not parse or makes no sense
(`5..2`), an abstract operation in a class that is not abstract, an attribute of an interface
neither static nor read-only, two attributes of one name or two operations of one name and the
same parameters, a composite end of more than 1. Deleting a line of the cycle clears its hints.
UML's rules of the later diagrams (issue #42; each in `docs/agents/uml.md`) speak the same way,
on the line or card they are about: an association of an actor with another actor ("Association
'Clerk' to 'Manager' joins Actor 'Clerk' to Actor 'Manager': UML associates an actor with use
cases, components and classes only"), an include that starts at an actor (gone with the include); a port on an
interface, an interface provided by the name of a component, an assembly of interfaces with no
name in common, a delegation that crosses no border (gone with it), a connector to an actor; a
slot's value that is no literal of its attribute's type ("Object 'order1' has 'total = 4.5',
which is no Integer, the type of 'total'"), an object of a class the workspace does not have
(gone when the class is added), a link that names no association, «device» on an execution
environment but not on a node; in an interaction overview, a node that names no interaction yet
(gone once opening it has made one), a decision with two flows out and no guard, a flow back into
the initial node (gone with it). "Ignore here"
takes a hint away for that element (and that view, for a hint about a place); the panel's switch
turns a rule set off and on for the workspace. Both are changes of the workspace: in the history,
undone like any, kept over a reload and seen by whoever shares it. Hints are worked out after an
edit, off the page's thread. An agent checks the same (J7).

## J88 Where a box is used, and what depends on it

Test: `apps/web/e2e/j88-where-used.spec.ts`; iPad and iPhone (the dependency matrix and what a cell lists): `apps/apple/DrillgramUITests/ModelViewsJourney.swift`

1. Open the app, add the software system "Online Shop", open it and add the containers "API" and
   "Database"; connect "API" to "Database" ("Reads from", SQL). Open "API", add the component
   "Orders" and connect it to "Database" ("Writes to"). Go back to "Online Shop".
2. Add the view "Runtime" without cards and add the existing "API" there. Add the flow
   "Checkout" with a step along "Reads from". Go to the first view, "Structure".
3. Select "API" and press "Where used" in "More actions" on its card. Press "Online Shop: Runtime", then
   "Online Shop: Checkout", then the connection "Writes to". Close the panel.
4. Add the container "Cache". Press "Dependency matrix" in "Model views"; press the cell from "API" to
   "Database"; check "Hide empty rows and columns". Close it with Escape. Go to the Overview,
   add the person "Customer", connect it to "Online Shop" ("Buys from") and open the matrix.
5. On the first view of "Online Shop", delete "API"; press "Cancel". Delete it again and press
   "Delete"; look at "Runtime"; undo. Add "Cache" and delete it.

Expected: "Where used" (MagicDraw's "Used by / Depends on") is in the menu "More actions" on the
card of every box (with tags, leaving a card off, Docker Compose and System Context, so that the
card's buttons keep one row), whatever
its kind, also when the workspace is locked. Opened on a card under the pointer, not selected, the
menu stays where it opened while the pointer leaves the card for it. It opens a panel in the top right corner, "Where
used: API", with four lists. **Views**: every view the box stands on, as itself, as a card around
another box's frame, deployed in a node, or through the box that holds it where one of its
connections is drawn one level up; flows are not among them: "Online Shop" and "Online Shop:
Runtime". **Connections**: those coming in and going out, its own and those of its parts (not
those between two of its parts), each with the box at the other end, its label and technology,
and the part it is made at: "Database: Reads from [SQL]" and "Database: Writes to", from
"Orders". **Flows**: every flow whose steps go through the box or its parts, with the numbers of
those steps: "Online Shop: Checkout", step 1. **Deployment**: the nodes it is deployed in; here
"Deployed nowhere". A press on an entry opens that view with the box selected (on a view where it
is not, the card that holds it); a connection opens a view where it is drawn at the box. The
panel stays open until it is closed.

"Dependency matrix", in "Model views" with the zoom in the bottom right corner, opens, read-only, the matrix of the
box that is open, or of the Overview: rows and columns are its boxes (the Overview's are those
that stand in no other; a deployment node's also what is deployed in it), and a cell says how many
connections go from the row to the column, its parts' connections included; an empty cell says
nothing. A cell's tooltip lists those connections, and a press lists them under the matrix: "API
to Database: Reads from [SQL]", "Orders to Database: Writes to". "Hide empty rows and columns"
leaves out a row that has no connection going out and a column with none coming in. Nothing in it
can be changed. On the Overview, "Customer" has 1 connection to "Online Shop".

Deleting a box that is used elsewhere (on another view, or in a flow) asks first and says what
goes with it, from the same lookup as the delete: "Deletes API, its 1 component, 1 diagram, 2
connections and 1 flow step, and takes them off 2 views." "Cancel" leaves everything as it was; "Delete" deletes it, also from
"Runtime"; one undo brings it back. A box used nowhere else, as "Cache", goes at once.

## J89 A UML class diagram

Test: `apps/web/e2e/j89-uml-class-diagram.spec.ts`

1. Open the app, press "Notation" beside the tabs and pick "UML class diagram". Open "Add shape".
2. From the library "UML" add the class "Order" with the attributes `-id: UUID` and
   `+total: Money [0..1]` and the operation `+place(): Boolean`; the abstract class "Party" with
   `+name: String`; the class "Customer" with `-email: String`.
3. Connect "Customer" to "Party" and pick "Generalization" in the form of the line. Connect
   "Customer" to "Order", pick "Association", type the multiplicity "1" at the source, "1..*" and
   the role "orders" at the target, and press Enter.
4. Add the Go struct "Invoice" from the library "Code"; in its form pick "Class" under "UML" and
   give it the attribute `+number: String`.
5. Reload, export the diagram as Mermaid, add the empty view "Read back" and import the file.
6. On an empty view add a class of four attributes called "Order in Classes", then "PAYMENT of my HOUSE",
   then "Payments of a whole day"; the same with tables, and on a third view a table
   without columns.

Expected: a view's notation is a hint (`View.notation`): it opens "Add shape" on its library,
also in the views inside its boxes that have none of their own (J93), and makes the Mermaid export a class diagram; it refuses nothing, and any shape still goes
anywhere. The UML library has Class, Interface, Enumeration and Data Type, each a box with
`uml` data, whatever its kind. Its form has a row per attribute and per operation (and per
literal of an enumeration), written as UML writes them; Enter makes the next row. The card is
drawn as UML draws a classifier: square corners, its keywords in guillemets over its name
(«interface»), an abstract one's name slanted, then a compartment each under a line, a static
feature underlined. A connection's form has "UML relationship": a generalization has a hollow
triangle at the general class, a realization the same, dashed, a dependency an open arrow,
dashed, an aggregation a hollow and a composition a filled diamond at the whole (the source);
an association has its multiplicity and role beside each end. The key lists "Class: attributes,
then operations", "Abstract: its name slanted" and each kind of relationship there is
("Association, with a multiplicity at each end"). A piece of code becomes a UML class in its
form and stays code ("Go struct"). All is kept over a reload. The Mermaid export is a
`classDiagram` (`Customer --|> Party`, `Customer "1" -- "1..*" Order`, the members Mermaid's
way); imported, it gives the same classes, compartments and ends, and the view it lands on
takes the notation. Mermaid has no role names: they are not written. The other exports of a class
diagram (PlantUML, D2, SVG, PNG) and the navigability of an end are J102's.

A name is in the middle of its card as long as it is clear of the sign in the corner that opens
it. A longer one goes beside the sign, as far as there is room on its right. It never takes a line
more for it: no card is taller and no row is lost.

## J90 Start from an example of the catalogue

Test: `apps/web/e2e/j90-example-catalogue.spec.ts`. Also on the project `browser-only`. iPad and iPhone (steps 1 to 3, and a flow refused; no reload): `apps/apple/DrillgramUITests/ExamplesJourney.swift`

1. Open the app; in the File menu press "Import", then "Examples".
2. Look at the catalogue; press "Add" on "Three-tier web app" (AWS).
3. Look at the Overview, then its view "Page request". Go back to "Structure" and undo.
4. Add a software system "Online Shop". In the File menu press "Import", then "Examples", and add "Web app on
   Cloud Run" (Google Cloud). Reload.
5. Add "Web app on Cloud Run" once more from File, "Import", then undo twice.
6. Add "Serverless API" to an empty workspace, open its flow "Place an order" and add "Data lake"
   there. In another workspace with a software system, add the sequence diagram "Checkout" and add
   "Data lake" there.
7. Add every example of the catalogue to an empty workspace, one after the other, undoing each.

Expected: the catalogue ("Examples") has a section for each kind of drawing, "C4", "AWS" and
"Google Cloud", and in it the examples: "Bookshop" (the example of J21, every diagram of C4);
"Three-tier web app", "Serverless API" and "Data lake"; "Web app on Cloud Run", "Microservices
on GKE" and "Analytics pipeline". Each says in a sentence what it shows and names its views. An
example is a whole set to build on: the AWS and Google Cloud ones are drawn with the cloud's own
icons (J76), in that cloud's frames inside each other (J77, J79): an AWS Cloud, a Region, a VPC,
Availability Zones and subnets; a project, a region, a VPC network, a subnet and, for GKE, a
cluster with namespaces. Each has a flow (J13) of what happens along its connections.
Into an empty workspace the example comes as one change, all of it on the screen as in J21 (or,
where its names would be under 12 px, the part that reads, #78);
undo takes it out and the empty workspace is offered again. Into a workspace that has something, the
example comes onto the view that is open, in the same workspace, as one change: its cards to
the right of what is there, which stays as it was, all of it on the screen; its other views
come along (its flow, the diagrams inside its boxes; opened inside a box, its boxes are that
box's parts and its views that box's). The same example once more stands beside the first,
its frames and views named apart ("shop-vpc 2", "Page request 2"); undo takes each back. On a
flow, a System Context view or a drawing of an interaction (a sequence, communication or timing
diagram, whose cards are its lifelines) an error card says that an example goes onto a diagram of
boxes, and nothing changes. Every example opens with every card and frame on the screen, no
connection left to a frame, and nothing said wrong. An agent loads any of them by its id
(`load_example`, J7): into the visible diagram when the workspace has something.

## J91 One deployment diagram per environment

Test: `apps/web/e2e/j91-deployment-environments.spec.ts`, in six tests: "Development" drawn by hand (steps 1, 2 and
4) and "Live" beside it (steps 3 and 4), each kept over a reload; one instance deleted (step 5); export and import (step 6);
a boundary imported (step 7); an import onto a flow (step 8).
But for the first, each starts from a workspace's file that holds what the steps before it draw.

1. Open the app, add the software system "Ride Platform" and the external software
   system "Fleet Registry". Open "Ride Platform", add the containers "Backend"
   (Java) and "Database" (MySQL), connect "Backend" to "Database" ("Reads from and writes to",
   SQL), add the existing "Fleet Registry" and connect "Backend" to it ("Makes API requests
   to", XML/HTTPS).
2. Add the view "Development" to the Overview, without cards, with the deployment nodes
   "Developer Laptop" (macOS) and "registry-dev" (Ubuntu). In "Developer Laptop" add the node
   "Docker" and the existing "Backend"; in "Docker" the existing "Database"; in "registry-dev"
   the existing "Fleet Registry".
3. Add the view "Live" the same way, with "Amazon Web Services" (AWS) and "registry-live"
   (Ubuntu). In "Amazon Web Services" add the nodes "Fargate" and "RDS"; in "Fargate" the
   existing "Backend", in "RDS" the existing "Database"; in "registry-live" the existing
   "Fleet Registry".
4. Look at "Live" and "Amazon Web Services", then at "Development" and "Developer Laptop". Open
   "Where used" of "Backend" in "Ride Platform".
5. Open "Fargate" and delete "Backend" there; look at "Amazon Web Services" and "Developer
   Laptop"; undo. Reload.
6. On "Live" export Mermaid and D2. Add the view "Read back", without cards, and import the
   Mermaid there; open "Amazon Web Services", then "Fargate".
7. On the Overview with "Development" add the view "From a file", without cards, and import as XMI
   a deployment diagram with a boundary: the software system "Cloud" around the node "Fargate",
   which runs "Backend", and outside it the node "Gateway", which forwards to "Cloud". Reload; open
   "Cloud", then "Fargate".
8. On the Overview make the flow "Rollout" and import there as Mermaid a deployment diagram: the node
   "Cluster", which runs "Backend", and the node "Edge". Open "Cluster".

Expected: C4 draws one deployment diagram per environment, and the same containers are deployed
in each: a container placed on the diagram inside a node is an instance of it, in as many nodes
as it is placed in. An environment is the view its outermost node was drawn on ("Development",
"Live"). Each diagram draws the connections between the instances of its own environment: on
"Live" "Amazon Web Services to registry-live: Makes API requests to [XML/HTTPS]", inside
"Amazon Web Services" "Fargate to RDS: Reads from and writes to [SQL]" and "Fargate to
registry-live", with nothing of "Development" around the frame; inside "Developer Laptop"
"Backend to Docker" and "Backend to registry-dev", with nothing of "Live". "Where used" lists
both nodes "Backend" is deployed in. Delete takes the one instance off "Fargate": "Amazon Web
Services" then has no line, "Developer Laptop" keeps its own; undo puts it back, and all is kept
over the reload. The Mermaid export is a `C4Deployment`, titled "Overview: Live" as the workspace is drawn in no notation (J93): each node a `Deployment_Node` with its
technology, nested as they are, the instances inside them as `Container` and `System_Ext`, the
relationships between the instances of that environment (none of "registry-dev"). D2 writes
the cards of the view, as before. Imported onto "Read back", the Mermaid gives new nodes with the
same names, and in "Fargate" the same "Backend", deployed there once more: "Where used" lists
three nodes. A boundary comes in as in every other diagram: "Cloud" is a box beside "Gateway", with
the line "Forwards to" between them and "Fargate" inside it, and all is there after the reload;
"Backend" is deployed in "Fargate" as well as in "Developer Laptop". A flow gets the boxes of a
deployment diagram as of any other: "Cluster" and "Edge" stand on "Rollout", "Backend" in "Cluster".

## J92 The key explains every colour, shape, icon and line

Test: `apps/web/e2e/j92-key-explains-everything.spec.ts`

1. Open the app, add the software system "Online Shop" and the external one "Payments", and open
   "Online Shop". Add the container "Web App" and the container "Orders DB" with the shape
   "Database", and give "Orders DB" the icon "PostgreSQL".
2. Colour "Web App" blue, connect it to "Orders DB" ("Reads from", "SQL"), colour that line
   orange, and add the sticky note "Check the backups".
3. Press "Card, blue" in the key, type "Changes in this release" and press Enter; the same for
   "Relationship, orange" ("Reads at every page view") and "PostgreSQL" (a long sentence). Undo,
   redo.
4. Go back to the Overview and colour "Online Shop" blue. Place "Payments" inside "Online Shop",
   connect "Web App" to it, and go back to the Overview.
5. Reload, export as SVG, take the meaning off "Relationship, orange" with an empty field, and
   open the diagram in the viewer (J80).
6. On a view "Deployment" of the Overview add a deployment node with 3 instances and say what its
   count means; lock the workspace.

Expected: C4 asks for a key that explains every colour, shape, icon, border and line ("every
visual variation is a claim"). The key lists each of these that is on the diagram, once, drawn as
it looks: the kinds, each as the card's chip shows it (the kind's glyph in its colour on a 14%
tint of it, the same on the card before its type); a kind's entry says what C4 means by it
before the workspace's own words (its tooltip, and the field's placeholder when pressed: "An
application or data store of a system; opens into its components"); each shape a kind is drawn in ("Container, Database shape", its outline);
each icon by its name ("PostgreSQL", the icon itself); each colour of a card ("Card, blue",
filled with it); each colour and style of a line ("Relationship, orange", "Relationship,
dashed"); a line one level up that stands for its parts' connections ("Relationship of their
parts, one level down"); a deployment node's count ("x3", "Number of instances"); sticky notes;
external, frames, steps and UML as before. A sticky note is no "Box" there. Every entry can say
what it means, in words of the workspace's own: a press on it opens a field, Enter keeps the
words, an empty field takes them off, Escape leaves it as it was. That it can be pressed shows:
a pencil after its words, on hover and on keyboard focus. A meaning belongs to the
workspace, by the entry's ID (`kind:container`, `fill:blue`, `line-colour:orange`,
`icon:postgresql`, `shape:container:cylinder`, `lifted`, `instances`, …): it holds on every view
the entry is on, stands under the entry's words on the canvas and in the SVG and PNG, wraps when
long (the key stays narrow; on a phone it still folds), is one change in the history ('Said "Card,
blue" means "Changes in this release"'), undone and done again, kept over a reload and shared
with whoever works on the workspace. A locked workspace and the viewer show the meanings and
change none: the entries are no buttons there. An agent reads the key with `read_diagram` and
says what an entry means with `set_key_meaning` (J7).

## J93 A diagram's title says its type and scope

Test: `apps/web/e2e/j93-title-says-type-and-scope.spec.ts`

1. Open the app, add the software system "Online Shop" and the box "Ideas". Open "Online Shop"
   and go back; press "Notation" beside the tabs and pick "C4 diagram".
2. Open "Online Shop", add the container "Web App" and open it; add the component "Orders" and
   open it.
3. Go back to "Online Shop", add the view "Runtime", then the flow "Place an order".
4. Open "Ideas". On the Overview press "System Context" in "More actions" on "Online Shop".
5. On the Overview add the empty view "Live" and the deployment node "Data centre" on it, and
   open it.
6. Export "Online Shop" as SVG, Mermaid and D2.

Expected: opening a box is no C4 level. In no notation a view is titled with its name alone:
"Overview", "Online Shop". A view drawn in the notation C4 (`View.notation`, as J89's) is titled as
C4 titles a diagram, with its type and its scope; the views inside its boxes that have no notation
of their own take it on, the nearest notation up the boxes decides. "Add shape" opens there on the
library of the notation taken on (C4), and "Notation" says it, as taken on from around it; the
view keeps no notation of its own: "Notation" says a notation taken on muted, one the view
picked itself in ink. The type over the scope is 12 px, the least the chrome has. The C4 example (J21, J90)
is drawn in C4; the AWS and Google Cloud ones in none. The model keeps no diagram
types (docs/agents/c4.md): the type is read off what a view shows (`viewType`). The Overview is a
"System Landscape View: Overview"; inside a software system a "Container View: Online Shop",
inside a container a "Component View: Online Shop - Web App" (its system first, as the book
names "Ride Platform - Ride API"), inside a component a "Code View: Orders"; a flow
is a "Dynamic View: Online Shop - Place an order"; the System Context view of a box (J95) a
"System Context View: Online Shop", its box alone, its tab "Online Shop: System Context" (a System Context view starts in C4, whatever is around it); a view whose cards are deployment nodes, one whose
deployment nodes are frames around its cards (the example's "Deployment"), and the view inside a
deployment node, a "Deployment View: Overview - Live" and "Deployment View:
Data centre". An added view is of its box's type, its name after a dash: "Container View: Online
Shop - Runtime", "System Landscape View: Overview - Live" while it has no node yet. Inside a plain
box (or another kind C4 has no diagram for) the title is the box's name alone: "Ideas". The
heading over the canvas says it so; the breadcrumb and the tabs keep their short names. The SVG
and PNG, Mermaid's `title` and D2's title say the same. An agent reads the type and the title
with `read_diagram` (J7).

## J94 Leave a card off a diagram

Test: `apps/web/e2e/j94-left-off-this-view.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/ViewJourney.swift`

1. Open the app, add the person "Customer" and the software systems "Online Shop", "Logging" and
   "Auditing"; connect "Customer" to "Online Shop" ("Buys from"), "Online Shop" to "Logging" ("Logs
   to") and to "Auditing" ("Audits with"). Open "Online Shop", add the containers "Web App" and
   "API" and connect "API" to "Auditing" ("Writes audit records to").
2. Delete "Logging", which stands around the frame by itself, and press "Leave off". Delete "Web
   App" (a part); undo.
3. Reload, go to the Overview and open "Online Shop" again.
4. Press "Leave off this view" in "More actions" on "Auditing". Export the SVG.
5. Press "Logging" in the note; undo.
6. In another workspace, on the Overview, leave "Logging" off, open "Online Shop", go back and show
   "Logging" again.
7. In a third, open the software system "Online Shop" and add the containers "Web App", "API" and
   "Logging", both connected to "Logging" ("Logs to"). Open "More actions" on "Logging". Add the
   view "Runtime" and leave "Logging" off it; go to "Structure" and back to "Runtime"; press
   "Logging" in the note.

Expected: as the C4 book asks (ch. 12), a diagram says what it leaves out. A card a diagram brings
by itself (what stands around the frame of a box, J40, J81; a box of the Overview's first view) can
be left off a view: "Leave off this view" in "More actions" on its card, and Delete on a card
outside the frame asks "Leave "Logging" off this view?" instead of the error card it gave before.
On a view added inside a box a part can be left off too, such as a cross-cutting "Logging" (#51:
"Leave off this view" in its "More actions"; Delete still deletes or takes off a part). On the
first view inside a box a part keeps its delete (J51, J88): its "More actions" offers no "Leave
off this view". The view remembers what it leaves off (`View.leftOff`): it never brings it back,
draws none of its connections there (not to the frame either, so no "Relationship of the box, not yet of a part"), and
gives no hint about it (J87). The box itself stays in the model and on its other views (a part
left off "Runtime" stays on "Structure" with its lines). A note on the canvas, beside the key,
says "Left off this view: Logging, Auditing" (our words, not the book's); a name pressed there
shows it again where the diagram puts it ("Show Logging again"), or at a free place on an added
view. Leaving off and showing again are changes of the workspace ("Left "Auditing" off "Online
Shop"", "Showed "Logging" again on "Online Shop""): undone like any, kept over a reload, seen by
whoever shares it. "Add existing object" puts a card that was left off back by hand. The SVG and
PNG carry the note. An agent leaves cards off a view and shows them again (J7); `read_diagram`
lists what the view leaves off.

A fourth test: "Leave off this view" in "More actions" on one card of a selection of several leaves
every selected card off that can be, as one change ("Left 2 objects off "Overview""), and says how
many beside its name ("2 cards"); one undo brings them all back. On a card alone, or a card that is
not among the selected, it acts on that card only and names no count.

## J95 A System Context diagram of one software system

Test: `apps/web/e2e/j95-system-context.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/ViewJourney.swift`

1. Open the app and add the person "Customer" and the software systems "Ride Platform",
   "Fleet Registry", "Email Service", "Docking Station" and "Fraud Check". Connect "Customer" to "Ride Platform"
   ("Books rides using"), "Ride Platform" to "Fleet Registry" ("Gets bikes from") and
   "Docking Station" to "Fleet Registry" ("Reports docked bikes to").
2. Open "Ride Platform", add the container "API", place the existing "Email Service" and
   connect "API" to it ("Sends email using"). Go back to the Overview.
3. Select the card "Ride Platform" and press "System Context" in its "More actions".
4. Go back to the Overview, connect "Ride Platform" to "Fraud Check" ("Checks payments
   with") and open the context view's tab again. Then delete that connection on the Overview and
   open the tab again.
5. On the Overview press "System Context" on "Ride Platform" a second time.
6. Delete "Fleet Registry" there and press "Leave off"; go to the Overview and back; press "Fleet
   Registry" in the note.
7. Export the context view as SVG, Mermaid and D2; reload the page.

Expected: the System Context view is an added view of the Overview, focused on one box (any box
that stands on the Overview), and fills itself: the box, and every person and box at the other
end of its connections and its parts' connections, each as the box that stands on the Overview
for it, nothing else (no "Docking Station"). The connection of a part is drawn one level up, between the
cards that hold its ends ("Ride Platform to Email Service: Sends email using"). Its tab says
"Ride Platform: System Context", its title "System Context View: Ride Platform" (J93);
its name cannot be changed. A new connection
elsewhere brings its new neighbour ("Fraud Check"); once deleted, the card that nothing brings
any more goes again. A box has one context view: a second press opens it, no new tab comes.
A neighbour can be left off it (J94): Delete asks first, the card and its
line go, the note says "Left off this view: Fleet Registry", and it does not come back while the
connection still brings it, until its name in the note is pressed. The box itself is not left off.
The export writes it as C4's context diagram of that system (Mermaid `C4Context` with its
typed title, D2 with it too), without "Docking Station"; all is kept over a reload.

## J96 Inside a container, its software system is a boundary around its siblings

Test: `apps/web/e2e/j96-system-boundary.spec.ts`

1. Open the app and add the software systems "Ride Platform" and "Fleet Registry". Open
   "Ride Platform" and add the containers "Web App", "Backend" and "Database". Connect "Web
   App" to "Backend" ("Makes API calls to") and "Backend" to "Database" ("Reads from").
2. Open "Backend" (C4's Component diagram), add the components "Sign-in API" and "Security",
   connect "Sign-in API" to "Security" ("Validates with"), place the existing "Fleet Registry" and
   connect "Security" to it ("Gets bikes from").
3. Drag "Fleet Registry" into the dashed boundary of "Ride Platform"; drag "Web App" away from
   it; press "Arrange".
4. Press "Notation" beside the tabs and untick "Draw Ride Platform around it"; tick it again.
5. Export the diagram as SVG, Mermaid and D2; reload the page.

Expected: inside a box that stands in another box, that box is drawn as a dashed boundary
(C4's software system boundary, the book's Fig 5-4) with its name and kind ("Ride Platform
[Software System]") around the frame of the opened box and the cards of its other parts ("Web
App", "Database"), and everything else stands outside it ("Fleet Registry"). It is there by
default when the box around is one of C4's shapes and is switched per view (an event: undo
knows it). Dragging, snapping and "Arrange" keep it whole: a card that is not in it lands
outside it, a sibling dragged away takes the boundary along unless it would then run over a card
outside. The key lists "Software System boundary". The SVG draws it, Mermaid writes the
`Container_Boundary` of "Backend" inside the `System_Boundary` of "Ride Platform" with the
sibling containers, D2 nests "Backend" in "Ride Platform". All is kept over a reload.

## J97 A flow drawn as a sequence diagram

Test: `apps/web/e2e/j97-flow-as-sequence.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/FlowJourney.swift`

1. Open the app, add the person "Customer" and the software system "Online Shop", connect them;
   open "Online Shop", add the containers "Web App" (Vue) and "API" (Go), connect "Web App" to
   "API" ("Calls", JSON/HTTPS) and "Customer" to "Web App" ("Uses").
2. Add the flow "Checkout" with four steps: "Submits the cart" (HTTPS) along "Uses", "Places the
   order" (JSON) along "Calls", "Returns the order id" back along "Calls" and "Shows the
   confirmation" back along "Uses".
3. Press "Sequence" in "Flow style" beside the tabs.
4. Play the flow, go to the next step, stop. Edit step 2, move step 4 up.
5. Open the history; reload; Fit to screen. Export SVG, PNG and Mermaid.
6. Press "Collaboration", undo; lock the workspace.
7. Second test: a flow of the Overview as a sequence; add a step in that style.

Expected: a flow is drawn in one of C4's two styles of a dynamic diagram (the book, ch. 7), which
carry the same information: collaboration (J13, numbered lines between the cards) or sequence.
The style is the flow's, kept in the workspace and shared (`flowStyleSet`), and says
"Collaboration" until it is changed. As a sequence, the cards of the flow stand side by side at
the top, as they look (name, kind and technology, icon), in the order they first take part, those
inside the flow's box next to each other; a dashed lifeline runs down from each; the steps run
top to bottom, each a horizontal arrow from lifeline to lifeline with its number, text and
technology over it ("1. Submits the cart [HTTPS]"), a reply dashed. No line of the collaboration
style is drawn. The flow's box ("Online Shop") is a boundary around the participants inside it,
not around "Customer"; a flow of the Overview has none. Cards are not dragged: the sequence lays
itself out. The key says "Step, numbered in order", "Reply" and "Lifeline". Playing marks the
step's arrow (`data-current`) and fades the others; an edited, moved or added step shows at
once. The history says "Drew the flow "Checkout" as a sequence diagram"; the style is there
after the reload, and Fit shows every label whole. SVG and PNG draw the style shown (lifelines,
the boundary, the key); Mermaid and D2 write the sequence diagram as before. "Collaboration"
draws the lines again; undo brings the sequence back. Locked, the switch cannot be pressed.

## J98 See the model as a graph and as a tree

Test: `apps/web/e2e/j98-model-graph-and-tree.spec.ts`; iPad and iPhone (the graph, a box opened on its diagram, its export as SVG, PNG and JSON): `apps/apple/DrillgramUITests/ModelGraphJourney.swift`; the tree, filtered, a box opened from it: `apps/apple/DrillgramUITests/ModelViewsJourney.swift`

1. Open the app, add "Customer", "Online Shop" and the external system "Payments"; inside "Online
   Shop" the containers "Web App" (Vue), "API" (Go, "Takes the orders") and "Database"
   (PostgreSQL), connected ("Calls", "Reads from" [SQL], "Charges through"). On the Overview's
   view "Deployment" the deployment node "Server" (Ubuntu), with "API" deployed in it.
2. Open "Model views" with the zoom, bottom right, and press "Model graph". Press "API"; zoom with the wheel, drag, press
   "Fit". Export the
   graph as SVG, PNG and JSON. Double-click "Database". Open the graph again, press "Customer" and
   "Open on its diagram".
3. Lock the workspace. Press "Model tree"; filter for "postgres", clear the filter, press
   "Database". Open the graph.
4. Export for the viewer and open the graph and the tree there.
5. Open "Model views" and read its entries; press "Decisions", open the menu again, press it once
   more; the same with "Tags and perspectives"; lock the workspace and open the menu.
6. In a fresh app: load the example and select "Web Shop"; press "Edit" in the bar over it,
   Escape, then "Open". Back on the Overview select "Web Shop", zoom in to 0.75, fit, select
   "Customer".
7. In a fresh app: load the example, open "Decisions" and select, one by one, every card the
   panel leaves free.
8. In a fresh app: load the example and open "Model graph".
9. In a fresh app: load the example and select "Web Shop"; move the view, drag the card and press
   Undo, make the window smaller and press "Fit", open "Decisions", and let all rest after each.

Expected: two other views of the model, as the book's chapter 12 says (alternative
visualisations): read-only, also when the workspace is locked and in the viewer (J80). "Model
graph" opens the whole model as a force-directed graph: every box a node (its name, its kind and
technology, the kind's colour and icon; a sticky note is none), every connection an arrow from
source to target with its label and technology on hover, each part linked to the box it is in by
a thin dotted line and what is deployed in a node by a dashed one, all in the graph's key. The
graph is laid out off the main thread, in a web worker, and says so (`aria-busy`); the same model
gives the same places every time (a seeded simulation). Like the graph view of a note app, it is
spread out: what is linked together draws together, as clusters with room around them, a chain
of links unfolds without crossing itself, a part linked to nothing else stays near the rest, and
no box lies on another, also for the example's 37 boxes (step 8). A press on a node keeps it and its
neighbours (along connections, its box, its parts, its node) clear and fades the rest; the wheel
zooms (two fingers pinch) and a drag pans; "Fit" shows all of it again. A double-click, or "Open on its diagram", closes the graph and opens the
diagram the box stands on with it selected. "Export the graph as SVG" and "as PNG" save the
picture (`my-workspace-graph.svg`); "as JSON" saves the model as nodes (id, name, kind,
technology, description, external, parent) and edges (`connection` with id, label and
technology, `partOf`, `deployedIn`), for a graph database. "Model tree" lists the boxes nested
as they stand in each other, each line with its name and "[kind: technology]", the description
as its tooltip; under a deployment node also what is deployed in it, marked "deployed". The
filter keeps the lines whose name, kind or technology has the word, with the boxes they are in.
A press on a line opens its diagram with the box selected. An agent reads the graph with
`read_model_graph` (J7).

The other views of the model are one menu, "Model views", in a bar of its own above the zoom
(where the header has no room, the count of hints J87 stands beside it): its name in words from
a tablet (sm) up; on a phone an icon with that name, and the menu says it at its top. A finger never sees a tooltip, so each
entry says its name beside its icon: "Dependency matrix", "Model graph", "Model tree", "Tags and
perspectives" and "Decisions", and "New sequence diagram" where UML is in use (J117). An entry
does what its button did; "Tags and perspectives" and "Decisions" are checked while their panel
is open, and pressed again close it. Locked and in the viewer "New sequence diagram" is not
offered, the rest only look.
With a card selected, neither the menu's button nor the zoom's (nor "Keyboard shortcuts",
where a keyboard is at hand) lies under the toolbar of the canvas or under another, nor does an entry of the open menu, on a desktop and a tablet alike
(on a phone: J65).

Zoomed far out (below 0.9) a selected card's main actions stand in a bar of their own over it,
at full size whatever the zoom (the card's own buttons shrink with it below 24 px, WCAG 2.5.8):
"Open" (not for a person, which opens nothing), "Edit", "Icons" and "Connect to…". It follows
the card as the view moves, goes under it where there is no room above, beside it where neither
is free, and keeps clear of the toolbar, the buttons beside the zoom, the title and the key, on
a low screen (1280 x 600) too, for the cards beside the key and over the toolbar, and of a panel
open in the canvas's corner (step 7: it lay over the decisions and hid their words, #62); it covers
none of the cards. Under its buttons it says in a line, muted, what the far card does not: its
kind and description ("Software system · Lets customers browse and buy books."), cut short with
"…" and whole in its title. Nearer, the card's own buttons are big enough and there is no bar. In step 9 the
bar goes along with the view and with the card in the hand, and takes its place anew once that rests. While
nothing moves the page asks the browser for no frame, with a card selected and without: it costs nothing to leave it open.

## J99 A landscape gathered from the workspaces of its teams

Test: `apps/web/e2e/j99-gathered-landscape.spec.ts`. Also on the project `browser-only`. iPad and iPhone: `apps/apple/DrillgramUITests/GatherJourney.swift` (steps 1, 3 and 5: the sheet with none and with two teams, Gather, one undo; a rename and a new system brought by "Update from sources").

C4's maturity level 5: each team keeps its own workspace, and the organisation's landscape is
gathered from them, not drawn again.

1. Open the app and press File, "Import", "From other workspaces"; press "New workspace" there,
   then Escape. Make the workspace "Payments team" with the person "Customer", the software
   systems "Ride Platform" and "Fleet Registry" (external), "Customer" connected to
   "Ride Platform" ("Uses") and that to "Fleet Registry" ("Gets bikes from").
2. Make the workspace "Core team" with "Fleet Registry" ("Keeps the bikes") and the
   person "Back-office staff" connected to it ("Investigates problems in").
3. Make the workspace "Bike Share landscape". On its Overview press File, "Import", then "From other
   workspaces", tick "Payments team" and "Core team" and press "Gather".
4. Open the form of "Customer".
5. In "Payments team", rename "Ride Platform" to "Bike Rentals" and add "Docking Station". Back in "Bike
   Share landscape", press File, "Import", "From other workspaces", then "Update from sources". Open the history, undo,
   redo and reload.
6. Tick two workspaces, one of which is deleted before "Gather" is pressed.
7. Gather a system whose description is longer than its card shows.

Expected: with no other workspace yet the dialog says so and what a landscape needs (a workspace
per team, its people and systems on its Overview), and "New workspace" opens the workspace
menu's dialog for one. Otherwise the dialog lists the other workspaces the user can open, not the open one, with the
sources gathered before under "Sources". The button spins while the workspaces are read. The
people and software systems that stand on each Overview, and one relationship per pair of them
and direction for what connects them (their parts' relationships too, as the Overview draws them
one level up), come onto the Overview: four cards and the lines "Uses" and "Investigates problems
in". A box that two sources have (same kind and name, case and spaces aside, or linked to both)
is one box: "Fleet Registry" says "from Payments team and Core team" under its name, and the
key "From another workspace". Its description is its owner's (the source that does not hold it
as external); it is external only when every source holds it so. The form of a gathered box
shows its name and description read-only and says "From Payments team: change its name and
description there"; its place, size, colour and icons are this workspace's. The update brings
the rename (the same box, its id kept) and the new system in, and deletes what no source has any
more; the history says "Updated from 2 workspaces: 1 added, 1 changed", and one undo takes the
whole update back. All of it stays over a reload. A workspace that cannot be read any more is
said on a card and left as it was; the card stays beside what the others gave. On a card too small
for its text, "from Payments team" stays whole under the name: the text gives way. An agent
gathers and updates with a tab, and without one too (J201, step 11): from the workspaces its person may open at that moment, each read by itself.

## J100 Containers from a Docker Compose file, and what differs

Test: `apps/web/e2e/j100-docker-compose.spec.ts`; iPad and iPhone (step 3's comparison: a file opened into the field, a service not in the model added): `apps/apple/DrillgramUITests/ComposeJourney.swift`

1. Open the app and import a Docker Compose file (File menu, "Import", then "Docker Compose",
   paste, "Import diagram") of the project "shop" with the services "web" (built from `./web`),
   "api" (`ghcr.io/acme/shop-api:1.4@sha256:…`, described by a label), "db"
   (`docker.io/library/postgres:16`) and "cache" (`redis:latest`); "web" depends on "api", "api"
   on "db". Open "shop", go back, undo and redo.
2. Import a file whose service depends on one the file does not have.
3. On the card of "shop" press "Compare with Docker Compose" in "More actions", paste a later file (a newer "api",
   a new "mailer", no "cache") and press "Compare". Press "cache", "Update api", "Add mailer"; undo;
   close the panel.

Expected: on the Overview the file is a software system named after the project (`name:`, else
"Docker Compose"); in an open software system its services are that system's containers. A
service is a container named after it, with its image as technology, without registry and digest
and without the tag "latest" (`acme/shop-api:1.4`, `postgres:16`, `redis`), or `build: ./web`;
its description from the label `org.opencontainers.image.description` or
`com.drillgram.description`. A database's image is drawn as a cylinder. `depends_on` and `links`
are relationships "Depends on". Named volumes are left out: a volume is where a container keeps
its data, not a container. One undo takes the import back. A file that is no Compose file is
refused at its line ("Line 2: The service web depends on db, which the file does not have") and
nothing is added.

The comparison is a panel in the top right corner, "Compare with Docker Compose: shop", with
three lists: "Not in the model" (services the box has no container for, by name), "Different"
(containers whose technology is not the file's: "acme/shop-api:1.4 in the model,
acme/shop-api:1.5 in the file") and "Not in the file" (containers whose technology looks like an
image that the file has no service for; a container whose technology is "Vue 3" is no image and
is not listed). A press on an entry opens the box with its container selected. "Add" adds the
container with the file's technology and description, "Update" gives it the file's technology,
each one change that one undo takes back; the lists follow the model.

## J101 Record an architecture decision next to the boxes it is about

Test: `apps/web/e2e/j101-decisions.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/DecisionsJourney.swift`

1. Open the app, add the software system "Online Shop", open it and add the containers "API" and
   "Database"; connect "API" to "Database" ("Reads from", SQL).
2. Select "API" and "Database". Press "Decisions" in "Model views" with the zoom in the bottom right corner, then
   "New decision". Type the title "Use PostgreSQL for orders", the context "Orders need
   transactions.", the decision "We use **PostgreSQL**." and the consequences "We run a database
   server." and press "Add".
3. Set its status to "Accepted". Go back to all decisions and add "Use a managed database";
   pick "Database" under "Link a box". Open the first decision and set its status to
   "Superseded" by ADR-002; press "Superseded by ADR-002".
4. Close the panel. Press "2 decisions" on the card of "Database". Filter by "Superseded".
5. Go to the Overview, open ADR-001 and press "API" under "About".
6. Edit ADR-002: its title becomes "Use a managed PostgreSQL". Look at the history; undo; redo.
   Add the decision "Try a cache" and delete it; add "Try a queue" and delete it. Reload.
7. Press "Export" in the panel. Lock the workspace and look at the panel.
8. Export the diagrams for the viewer and open them there; open the decisions.

Expected: diagrams show the outcome of decisions, not the why (C4, chapter 12); the why is kept
beside them as architecture decision records in Nygard's format. They are part of the workspace's
model: each change to one is a change of the change log (history, undo, reload, shared sessions,
the workspace file of J64), and the viewer's file (J80) carries them. "Decisions" opens a panel in
the top right corner, where the history and the comments open: the list of decisions, each with
its number (ADR-001, given in the order they are added, never twice), its title and status; "Filter by status"
shows one status alone. A new decision is about the cards that were selected ("About: API,
Database"), proposed, and dated today (2026-01-01 in the test). Opened, a decision shows its
number and title, status and date, its Context, Decision and Consequences as Markdown (HTML
off), then the boxes and connections it is about ("About"), each a button. A status is Proposed,
Accepted, Deprecated or "Superseded by ADR-n"; "Superseded by ADR-002" opens ADR-002, which says
"Supersedes ADR-001". A card whose box has decisions shows a small badge above its top edge with
their number ("1 decision", "2 decisions"), explained in the key ("Decisions about the box");
pressed, it opens the panel with that box's decisions alone ("About Database", which can be
cleared). A box of a decision opens the view where it stands, with it selected (from the
Overview: "Online Shop", "API" selected). The history says "Added the decision ADR-001 "Use
PostgreSQL for orders"", "Linked ADR-002 to "Database"", "Marked ADR-001 superseded by
ADR-002", "Changed ADR-002"; undo takes the title back, redo brings it again. A deleted decision
is gone from the list and from the badges, and its number is never given again: after ADR-003 is
deleted the next is ADR-004. After the reload all is as it was. "Export" saves
`decisions.md`: one Markdown document with every decision as an ADR (number and title, status,
date, the boxes it is about, then its sections). Locked, and in the viewer, the panel and the
badges show and open everything, but nothing changes: no "New decision", no "Edit", no status,
no linking, no "Delete".

Also: "Record decision" in the card's "More actions" of "API", and in the bar over the selected
card zoomed far out ("Web Shop" of the example), opens the form of a new decision about that box.
"Decisions" in the header, beside History and Comments, opens all decisions (pressed) and closes
them again; on a narrow screen it is in the header's "More" menu.

## J102 A UML class diagram exported

Test: `apps/web/e2e/j102-uml-class-exports.spec.ts`

1. Open the app and import as Mermaid the class diagram of J89 with the interface "Payable",
   which "Order" realizes, the enumeration "Status", which "Order" is composed of, and a
   dependency of "Order" on "Party".
2. Double-click the label "places" of the association: type the role "orders" at the target,
   pick "Not navigable" under "Source navigability" and "Navigable" under "Target navigability",
   and press Enter.
3. Reload and open the form of "places" again; close it.
4. Export the diagram as Mermaid, PlantUML, D2, SVG and PNG.
5. Pick "Any shapes" under "Notation" and open File, "Export".

Expected: the end that is not navigable has a cross, the navigable one an open arrow, as UML
draws them; both are kept over a reload and the form shows them again. The navigability of each
end is "Unsaid", "Navigable" or "Not navigable" (`UmlEnd.navigable` absent, `true`, `false`),
and saved with the label, as the multiplicities are. Mermaid writes the navigable end as an
arrow (`Customer "1" --> "1..*" Order : places`); it has no cross. D2 has one: the end that is
not navigable has D2's `cross` arrowhead, the line written `<->` (#43). "PlantUML" is in the export
menu for a view drawn in a UML notation only (not after "Any shapes"), and writes it in that notation's dialect
(`@startuml` … `@enduml`, issue #41): each classifier with its keyword and its compartments
(`abstract class Party`, `interface Payable <<interface>>`, `enum Status <<enumeration>>`, the
features as UML writes them, `{static}` and `{abstract}` before them), each relationship with what
stands at its ends (`--|>`, `..|>`, `..>`, `*--`, `o--`, `>` navigable, `x` not) and the role over
the multiplicity of each end (`Customer "1" x--> "orders\n1..*" Order : places`). D2 writes each
classifier as a `shape: class`, its keywords and name as its label and its features as its fields
and methods, and each UML relationship as a block with its arrowheads (a hollow triangle, an
arrow, the diamonds) and the role and multiplicity of each end as their labels; D2 reads it back.
The SVG and PNG draw what the canvas shows: square corners, the keywords over the name (slanted
when abstract), a compartment each under a line, a static feature underlined and an abstract one
slanted, the triangles, diamonds, arrows and crosses at the ends with the multiplicities and
roles beside them, a realization and a dependency dashed, and the UML entries of the key.

## J104 A UML use case diagram

Test: `apps/web/e2e/j104-uml-use-case-diagram.spec.ts`

1. Open the app, add the software system "Shop", and from the library "UML" the actor
   "Customer".
2. Open "Shop", pick "UML use case diagram" under "Notation" and open "Add shape"; close it.
   From the library "UML" add the use cases "Place order", "Pay" and "Apply voucher"; put
   "Customer" there with "Add existing object".
3. Connect "Customer" to "Place order" as an association, "Place order" to "Pay" as an
   include, and "Apply voucher" to "Pay" as an extend with the extension point "Discount".
4. Reload, open the form of the extend; close it. Export the diagram as PlantUML.

Expected: the notation opens "Add shape" on the UML library, which has an Actor and a Use Case
after the classifiers of a class diagram. An actor is a box with the metaclass `Actor` and the
person's look (UML's stick figure, or the person look); a use case one with the metaclass
`UseCase` and the shape `circle`, an oval as wide as its card, with no compartments in its form
or on its card. The subject is the box the view is inside: the use cases are its parts, in its
frame; the actor stands outside it. An include and an extend are dashed, with an open arrow at
the target, and say their keyword as their label, the extend its extension point after it
("«extend» (Discount)"); the extension point is typed in the form of the line ("Extension
point", shown for an extend only) and saved with the label. The key lists "Actor", "Use case",
"Include" and "Extend". All is kept over a reload, and the form of the extend shows its
extension point again. PlantUML writes a use case diagram (UML 3/15): `left to right
direction`, each actor an `actor`, the subject a `rectangle` with its use cases (`usecase`) in
it, each relationship with its keyword (`Placeorder ..> Pay : <<include>>`,
`Applyvoucher ..> Pay : <<extend>> (Discount)`).

## J105 A UML state machine diagram

Test: `apps/web/e2e/j105-uml-state-machine.spec.ts`

1. Open the app, press "Notation" beside the tabs and pick "UML state machine diagram". Open
   "Add shape".
2. From the library "UML state" add the initial pseudostate "Start", the states "Idle" and
   "Running" and the final state "Done". Open the form of "Idle", pick "Pseudostate" under "UML",
   then "State" again, and cancel.
3. Connect "Start" to "Idle" and pick "Transition" under "UML relationship". Connect "Idle" to
   "Running" as a transition with the trigger "start", and "Running" to "Done" with the trigger
   "stop" and the effect "save()".
4. Drag the handle of "Idle" out of the card and back onto it: a transition with the trigger
   "tick" and the guard "ready". Double-click its label and change the guard to "ready && armed".
5. Open "Running", add the states "Fetching" and "Playing", and put each in a frame of its own:
   "Network" and "Sound". Go back to the Overview.
6. Reload, export the diagram as Mermaid and as PlantUML, add the empty view "Read back", import
   the Mermaid file and open the new "Running".

Expected: the notation opens "Add shape" on the library "UML state": State, Initial, Final
state, Choice, Fork, Join, Shallow history, Deep history, Entry point, Exit point and Terminate,
each a box with `uml` data (UML 4/15). A pseudostate is drawn as UML draws it, on a small card:
the initial one a filled circle, a choice a diamond, fork and join a bar, a final state a bull's
eye, a history an H (H\* when deep) in a circle, an entry point a small circle, an exit point one
with a cross, a terminate a cross. A box made a pseudostate in its form says "Initial" under
"Pseudostate kind" at once, which it is saved as unless another is picked. A transition's form has a field each for its trigger, its
guard and its effect, and its line says them as UML writes them (`tick [ready] / count()`), with
an open arrow at the state it leads to; one part changes without the others. A card connected
with itself (a self-transition) has a line that loops out of a free corner of the card and back
(the layout engine's `route`). The key lists "Initial state", "Final state" and "Transition:
trigger [guard] / effect". A composite state opens like any box onto a view drawn as a state
machine; its regions are the frames on that view. All is kept over a reload. Mermaid writes a
`stateDiagram-v2`: the initial and final states as `[*]` of their region, a composite state as
a block around its regions split by `--`, each transition with its label after a colon
(`Idle --> Idle : tick [ready && armed]`); PlantUML writes the same as its state diagram, the
pseudostates Mermaid has no words for with PlantUML's stereotypes. Imported, the Mermaid text
gives the same states, transitions and the self-transition, and two frames inside "Running"
(named "Region 1" and "Region 2": Mermaid has no names for regions). An agent does the same
through MCP (J7): `uml` on `add_box` and `add_relationship` with the vertices and the parts of
a transition, and `add_region`.

## J106 A UML activity diagram

Test: `apps/web/e2e/j106-uml-activity-diagram.spec.ts`

1. Open the app, press "Notation" beside the tabs and pick "UML activity diagram". Open "Add shape".
2. From the library "UML activity" add the initial node "Start", the decision node "Paid?", the
   flow final node "Cancelled", the fork node "Split", the actions "Pack items" and "Send
   invoice", the join node "Joined" and the activity final node "Done".
3. Connect them, picking "Control flow" in the form of each line: "Start" to "Paid?"; "Paid?"
   to "Split" with the guard "paid" and to "Cancelled" with the guard "else"; "Split" to "Pack
   items" and to "Send invoice", both to "Joined", and "Joined" to "Done".
4. Group "Send invoice" as "Accounting" and "Pack items" as "Warehouse", each with the style
   "Partition". Press "Arrange".
5. Reload, then export the diagram as PlantUML, as Mermaid and as D2. Add the empty view "Read
   back" and import the D2 there.

Expected: the library "UML activity" has Action, Call Behavior Action, Object Node and the
control nodes (Initial, Activity Final, Flow Final, Decision, Merge, Fork, Join Node), each a
box with `uml` data. An action is a card with round corners and its name; an object node has
square corners; a call behavior action has UML's rake (⋔) in its corner and opens, as any box,
into the view inside it, which is an activity diagram of its own (`OPENS_AS`). A control node is
its sign alone in a small card, its name not shown: a filled dot, a dot in a ring, a ring with a
cross, a diamond, a bar for a fork or a join. A flow has an open arrow at its target; its guard
stands in brackets where it leaves (`[paid]`, `[else]`); an object flow is dashed and its label
is the object it carries; a flow that interrupts has a lightning (J7). A partition is a frame
of its own style, solid with square corners; an interruptible region a dashed frame with round
corners (J7). "Arrange" lays out the cards of each lane on their own, then puts the lanes next
to each other, their tops in a line. The key lists each node, "Control flow", "Guard, in
brackets" and "Partition (UML)". All is kept over a reload. PlantUML writes an activity diagram:
its lanes named first, then the flow from `start`, the decision as `if (Paid?) then ([paid])` …
`else ([else])` … `endif`, the fork as `fork` … `fork again` … `end fork`, each action in its
lane (`|Warehouse|`), `stop` for the activity final and `end` for the flow final. Mermaid writes
a flowchart: each node in its shape (`f-circ`, `diam`, `fork`, `fr-circ`), each partition a
subgraph, the guards as the labels of the arrows (`Paid -->|"[paid]"| Split`). D2 (#44) draws
each partition as a container around its nodes: a block `"frame-g1": "Accounting"` whose first
line is `# UML frame umlPartition`, with "Send invoice" in it. Read back onto "Read back", the
partitions are frames of that view again, of their style, "Send invoice" inside "Accounting" and
"Pack items" inside "Warehouse".

## J107 A UML sequence diagram

Test: `apps/web/e2e/j107-uml-sequence-diagram.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/NotationJourney.swift` (adding one)

1. Open the app, press "Notation" beside the view tabs and pick "New sequence diagram…" under
   "UML" (J117; once UML is in use it is in "Model views" too); call it "Checkout".
2. Add the person "Customer", the software system "Shop" and the container "Order" to it.
3. Under "Add message" in the list beside the canvas, add a synchronous call "placeOrder()" from
   "Customer" to "Shop", a create message "new" from "Shop" to "Order", and the replies
   "confirmed" and "refused" from "Shop" to "Customer".
4. Under "Add fragment" pick "alt", give the first operand the guard "paid" and message 3, add an
   operand with the guard "else" and message 4, and press "Add fragment".
5. Drag "Customer" to the right of "Shop", undo. Drag the message "placeOrder()" onto the row of
   "new", undo. Press the message "refused", press Delete, undo. Press "refused",
   then the card "Order", press Delete, undo; press "refused", then the empty canvas, press
   Delete. Edit message 2: "new(customer)".
6. Open the history; reload. Export SVG, D2, PlantUML and Mermaid.
7. Press "New sequence diagram" again ("Checkout again") and import the Mermaid text.
8. Second test: on the Overview, with "Customer" on it and no sequence diagram open, import as
   Mermaid the sequence diagram "Sign in" (`title Sign in`, `Customer->>Auth: login()`,
   `Auth-->>Customer: token`). Draw it as the communication diagram "Sign in links" and import
   there a sequence diagram without a title (`Customer->>Auth: logout()`). Open "Sign in",
   reload, open the history.
9. Third test, tablet only: drag a message onto another row and a lifeline to another column with
   a finger.
10. Fourth test, tablet only: build "Checkout" as in steps 1 to 4 and press "Fit to screen"; open
   the Overview and "Checkout" again; open the Overview, move it, and open "Checkout" again.
11. Fifth test: build "Checkout" as in steps 1 to 4; open the Overview, reload, open "Checkout";
   reload.
12. Sixth test: drag "placeOrder()" to the row of "new" and to
   the right and press Escape; drag it there again and let go; undo; lock the diagram and drag it.

Expected: a sequence diagram is an added view (`View.interaction`) in UML's notation, its tab
marked with its sign. Each box added to it is a lifeline: its card is the head, side by side in
the order they came, a dashed lifeline down from each. The messages run top to bottom, one row
each, numbered in the list: a synchronous call with a filled head, an asynchronous message with an
open one, a reply dashed; a create message dashed to the head it makes, which stands at that row,
lower than the others; a destroy ends its lifeline in a cross. A call activates its receiver
until the receiver's reply: the activation is drawn, never placed by hand. The `alt` is a frame
around the two replies, its operator in the corner, `[paid]` and `[else]` over its operands,
which a dashed line parts. The key says "Lifeline", "Synchronous message", "Reply", "Create
message", "Activation" and "Combined fragment". A lifeline dragged past another takes its column
and its messages go along; a message dragged onto another row takes that row (moved down, after
the message there; up, before it) and joins the operand it lands in; the numbers follow. A
pressed message is selected (`aria-pressed`); Delete deletes it, undo brings it back. A card or the
empty canvas pressed after it lets it go: Delete deletes the card then, or nothing. Every change
is one entry in the history ("Added the alt fragment to the sequence diagram "Checkout"") and is
there after the reload. The SVG draws the lifelines, the messages, the fragment with its guards
and the activation; D2 writes a `sequence_diagram` with the fragment as a group; PlantUML a
sequence diagram (`create Order`, `alt paid`, `activate`); Mermaid a `sequenceDiagram`
(`create participant Order`, `alt paid` … `else else` … `end`), which the import reads back into
another sequence diagram as it was, its participants the boxes of the same names. A message in the hand
goes up and down only; Escape puts it back, unselected and with nothing in the history, let go it is one
change, and on a locked diagram it stays. On a tablet a
finger drags a message and a lifeline as the mouse does. On a tablet the list of messages covers
the right half of the canvas: when it grows over a lifeline's head that was in sight, the diagram
is shown whole beside it. A fit puts a sequence diagram at the top of the canvas, which it grows
down from: built, it stands as "Fit to screen" shows it. Opened again it is shown as it was when
all of it is in sight, and fitted beside the list when it is not, which is the same camera: the
canvas waits for the list to be measured before it decides. A reload onto it gives the camera
that opening it from the Overview gives: on a tablet fitted beside the list too, as the canvas is
told which diagram is open only once the list is measured (#44), and fitted then only: cards that
come before the list is measured are not shown whole first as if it were not there (J112's second
test, #45).

Another tool's sequence diagram imported on a view that is no sequence diagram (#42) is a
sequence diagram of its own beside it, which opens: "Sign in", named after its title, its
participants "Customer" (the box there was) and "Auth" (a new one), "login()" and the reply
"token". From the communication diagram one without a title is "Sequence diagram", and "Sign in"
keeps its two messages. Each import is one change in the history ("Imported the sequence diagram
"Sign in""), kept over the reload. J15's Mermaid sequence diagram, pasted under "D2", comes in
so too.

On a tablet, with a lifeline's head selected, the bar over it ("Selected card") lies over none of
the messages' labels, and a finger drags "placeOrder()" onto "new" while the head stays selected:
under the head the bar lay over the first message, and the drag started on the bar (#57).

## J108 A UML class diagram as XMI

Test: `apps/web/e2e/j108-uml-xmi-export.spec.ts`

1. Open the app and import as Mermaid the class diagram of J102.
2. Add a "Go" from the library "Code" named "Invoice", make it a UML class in its form and give it
   the attribute `+number: String`.
3. Export the diagram as XMI.
4. Pick "Any shapes" under "Notation" and open File, "Export".
5. Open the app afresh, import J102's class diagram, make "Order" larger by its bottom right
   corner and export it as XMI; make the workspace "From XMI", import that file there as XMI,
   close the report and export as XMI again.
6. Open the app afresh, pick "UML component diagram", add the component "Checkout" with the port
   "orders" and open it; add the part "engine" with no type, the port "shaft" on it, and a
   delegation connector from "orders" to "shaft". Export as XMI; make the workspace "Read back",
   import that file there as XMI, close the report and open "Checkout".

Expected: the file (`.xmi`) is XMI 2.5.1 of a UML 2.5.1 model, valid as the structural check of
the tests says (`packages/model/src/uml/testing/xmiSchema.ts`, issue #36: OMG's schema files may
not be passed on with the repository). Each classifier is a packaged element of its metaclass
(`uml:Class`, abstract for "Party", `uml:Interface`, `uml:Enumeration` with its literals), with
its attributes and operations, their visibility, `isStatic` and multiplicities as bounds
(`0..1`). The generalization is kept by "Customer", the association "places" has its two ends
typed by "Customer" and "Order" with `1` and `1..*`, "Order" realizes "Payable" as an
`interfaceRealization`, the composition's part end is `composite`, the dependency runs from
"Order" to "Party". "Invoice" is a `uml:Class` with its attribute, and its C4 kind a stereotype
`Code` of the profile C4 with its technology ("Go struct"). The file holds the layout too (#42),
as UML's diagram interchange (UMLDI, UML 2.5.1 Annex B), positions and sizes only: one
`umldi:UMLClassDiagram`, a `umldi:UMLShape` of each of the six classifiers whose `dc:Bounds` stand
to each other as the cards on the canvas do, a `umldi:UMLEdge` of each of the five relationships,
"places" from the shape of "Customer" to that of "Order" along two points or more. "XMI" is in the
export menu for a view in any notation, as the workspace uses UML (J117). Imported into the empty workspace, the report says "5
elements and 5 relationships read, laid out as in the file.", each shape of the file exported again
stands where it stood from the first, and the cards stand to each other as before, each as large as
it was: "Order" too (#43). The part of no type (#43): "shaft" is a `uml:Port` of a `uml:Class` of
the file's own named "engine", which types the part (in UML a port is a classifier's), and the
delegation a `uml:Connector` whose end at "shaft" names "engine" as its `partWithPort`; the file
is valid. Read back, "engine" has no type, "shaft" is on it and the connector runs between them.
Every port is composite; a connector between the ports of two components is owned by a class of
the file's own, "<diagram> context", whose parts the two are (J109; found by Eclipse UML2, see
[uml.md](agents/uml.md)).

## J109 A UML component diagram

Test: `apps/web/e2e/j109-uml-component-diagram.spec.ts`

1. Open the app, press "Notation" beside the tabs and pick "UML component diagram". Open "Add shape".
2. From the library "UML component" add the components "Checkout" and "Order Service".
3. On "Checkout" press "More actions", then "Add port": name it "orders", its required interfaces
   "IOrders". On "Order Service" add the port "api" of the type "OrdersApi" that provides "IOrders".
4. Connect "orders" to "api", picking "Assembly connector" in the form of the line, labelled "IOrders".
5. Move "Checkout" down. Reload, then export the diagram as PlantUML and as D2.
6. Add the empty view "Read back" and import that D2 onto it.
7. In another test: export the diagram as XMI. Open "Checkout"; from "UML component" add the part
   "engine" of the type "Engine", give it the port "shaft" and connect "orders" to "shaft" as a
   delegation connector. On the frame press "More actions", then "Add port": the port "audit" that
   provides "IAudit". Move "engine" down and right, drag "orders" into the frame, reload; export
   as XMI.
8. In a new workspace, import the first XMI file.
9. In another test: add the component "Checkout" with the port "orders" on the Overview, add the
   empty view "Payments" and put "Checkout" there with "Add existing object". Reload, delete
   "orders" there and go back to the Overview.
10. In another test: on the component "Checkout" press "Add port", under "Style" make it no UML and
    a sticky note, press "Add", type the title "orders" and add it.

Expected: the library "UML component" has Component, Interface and Part (a `Property`); the UML
library stays the class and use case diagrams'. A component is drawn as a classifier with
«component» and UML's icon of a component in its top right corner. "Add port" adds a box inside
the card's box with the metaclass `Port`: a small square on that box's border (`View.attached`),
at the middle of its right side, then the next step clockwise; its name and type (`api :
OrdersApi`) beside it on the inner side. A required interface is a socket out of the port, a
provided one a lollipop, the interface's name beside it; out of any other box provided ones come
out of its right side, required ones out of its left. An assembly connector has a ball and a
socket on its line, clear of its label; a delegation connector an open arrow and «delegate» (J7).
A moved component takes its ports along; a port dragged anywhere goes back onto the nearest point
of its box's border, and stays on it when its box is resized. The key lists the component, the
port, the provided and required interfaces and the assembly connector. All is kept over a reload.
PlantUML writes a component diagram: `component Checkout {` with `port orders` in it, `component
"Order Service" as OrderService {` with `port "api : OrdersApi" as api`, the lollipop `() IOrders`,
`orders --( IOrders`, `api -- IOrders` and the assembly as `api -0)- orders : IOrders`.
D2 (issue #42) writes "Checkout" as a `shape: class` with «component» over its name, the port as
`api : OrdersApi`, and keeps what it cannot draw in comments: `# UML Port`, the port's type and
provided interface as `# UML {"type":"OrdersApi","provided":["IOrders"]}`, `# UML port of
OrderService`, the assembly's `# UML {"kind":"assembly"}`. The interface "api" provides is drawn as a
lollipop beside it (#43): a small circle `"api-provides-1": "IOrders"` joined by a plain line, both
`# UML drawn only`. D2 has no half circle (#44): the socket "orders" requires is a picture of one,
`"orders-requires-1": "IOrders"` (`shape: image`, an SVG in the file), joined to "orders" from its
left by a plain line; the assembly runs through a picture of its ball in its socket,
`"orders-assembly-1"`, by two plain lines, all `# UML drawn only`, and its own line is kept but
not drawn (`style.opacity: 0`). Imported onto "Read back" it is the
same diagram: «component», `api : OrdersApi` with its lollipop, `orders` with its socket, the
assembly's ball and socket, and each port on its component's border.
A component opens onto its composite structure (the notation "UML composite structure diagram"):
its parts, `engine : Engine [1]`, with their ports on their borders, its own ports on the border
of its frame, as UML draws a composite structure: they come along by themselves, stay on the frame
when it grows around a moved part, and a port dragged into the frame goes back onto its border;
"Order Service" stands around the frame with its port "api", joined to "orders" by the assembly.
The frame has "More actions" too, top right, with what the card offers there: "Add port" puts one
more port of the component on the frame ("audit" with its lollipop), as `add_port` with the
component's ID does; a locked diagram, and a sequence, communication or timing diagram, have none.
A port needs a name whatever its form is made: without one the form stays open, marks the title,
which gets the cursor, and says "Give it a name." under it; with one it is a port on the border.
In XMI the assembly between the ports of two components is a `uml:Connector` (owned by
"Checkout", the box of its source, as no box holds both) whose `uml:ConnectorEnd`s have the ports
as their `role`, no `uml:Dependency`; the delegation is a connector of "Checkout" from its own
port to "shaft" with `partWithPort` "engine", and "shaft" is a `uml:Port` of the class "Engine",
the part's type; "audit", added on the frame, is a `uml:Port` of "Checkout". Read in, the ports stand on their components' borders again, joined by the
assembly. A component put on another view brings its ports, where they are on its border on the
view it came from, also after a reload. Deleted, a port is gone from its box on every view.

## J110 UML deployment, package and object diagrams

Test: `apps/web/e2e/j110-uml-deployment-package-object.spec.ts`

1. Open the app, press "Notation" beside the tabs and pick "UML deployment diagram". Open "Add
   shape"; close it.
2. From the library "UML deployment" add the nodes "App server" and "DB server" and the artifact
   "shop.jar"; from "C4" the component "Orders".
3. Connect "shop.jar" to "Orders" as a manifestation, "shop.jar" to "App server" as a deployment
   and "App server" to "DB server" as a communication path labelled "JDBC".
4. Open "App server", add the execution environment "JVM" from "UML deployment" and put
   "shop.jar" there with "Add existing object". Go back to the Overview.
5. Add the empty view "Packages", pick "UML package diagram", open "Add shape" and close it. From
   "UML" add the packages "Sales" and "Billing" and connect "Sales" to "Billing" as a package
   import.
6. Open "Sales"; add the class "Order" with `+total: Integer` and `+paid: Boolean`. Add the empty
   view "Objects", pick "UML object diagram" and add from "UML" the object "order1": type "Order"
   under "Instance of" and fill its slots "total" with 42 and "paid" with true.
7. Reload. Export PlantUML there, on "Packages" and on the Overview's first view.
8. Add a node with two long stereotypes.
9. In a class diagram with the classes "Order" and "OrderLine", which both have an `id`, add an
   object and type "OrderLine" under "Instance of", letter by letter; fill in its `id` and add it.
   Open it again, make it an "Order" and save.

Expected: the library "UML deployment" has Node, Execution Environment and Artifact. A UML node
is C4's deployment node (J83) with `uml` data, not a concept of its own: its card says
"Deployment node", it is drawn as UML's 3D box (the shape `cube`) and opens like a deployment
node, one level at a time; an execution environment is a node too, with «executionEnvironment»
in its box. An artifact is a classifier with «artifact» over its name and its sign, a sheet
with a folded corner; put on the view inside a node it is deployed there, as a container is,
one instance per node (J91), and stands in the node's frame. A manifestation and a deployment
are dashed with an open arrow at the target and say «manifest» and «deploy»; a communication
path is a plain line with no marks. The library "UML" has Package and Object after Use Case. A
package is a folder; a package import is dashed with an open arrow and says «import» (a private
one «access», a merge «merge», J7); a package opens onto a package diagram of what it holds. An
object is titled "order1 : Order", underlined, and lists its slots under a line, `total = 42`,
`paid = true`: typed the class's name, its form gives a slot for each of the class's attributes,
inherited ones too. Once the class is another, the slots the old one gave and nobody filled go
again, also those of a class whose name is typed on the way ("Order" of "OrderLine"); a slot with
a value stays, and so does one no class gave. The key says "Node: a 3D box", "Execution environment", "Artifact:
«artifact»", "Manifestation: «manifest»", "Deployment: «deploy»", "Communication path",
"Package: a folder", "Package import: «import»" and "Object: name : Class, its slots". All is
kept over a reload. PlantUML writes an object diagram (`object "order1 : Order" as order1 {`,
its slots in its body), a class diagram with packages (`package Sales {` … `}`,
`Sales ..> Billing : <<import>>`) and a deployment diagram (`node "App server" as Appserver`,
`artifact "shop.jar" as shopjar`, `component Orders`, `shopjar ..> Orders : <<manifest>>`,
`shopjar ..> Appserver : <<deploy>>`, `Appserver -- DBserver : JDBC`). An agent does all of it
through MCP (J7): `uml` on `add_box`, `edit_box` and `add_relationship`, an object's
`classifier` and `slots`, an import's `visibility`, a link's `association`. Keywords wider than their
card end in "…" inside it.

## J111 A UML profile

Test: `apps/web/e2e/j111-uml-profile.spec.ts`

1. Open the app and add a "Profile" from the library "UML profile" named "Persistence". Open its
   form, then cancel it.
2. Open "Persistence" and open "Add shape".
3. Add a "Stereotype" named "Entity" with the attribute `table: String`, a "Metaclass" named
   "Class", and connect "Entity" to "Class" as an "Extension".
4. Go back to the Overview, add a class "Order" with the attribute `-id: UUID` and open its form.
   Press "Apply «Entity»", fill in "table" under its tagged values with `orders` and save.
5. Reload the page.
6. Export the diagram as XMI.

Expected: the profile is drawn as a folder; its form says it is applied to the workspace, as a
new profile is. Its view is a UML profile diagram, and "Add shape" opens on the library "UML
profile": Profile, Stereotype, Metaclass. "Entity" says «stereotype» over its name and its tag
in its attributes, "Class" says «metaclass», the extension has a filled triangle at "Class" and
is in the key. The form of "Order" offers «Entity», which extends Class; applied, it shows the
tag "table" to fill in, with its type as a hint. "Order" then says «Entity» over its name and
`table = orders` in a compartment of tagged values, which the key names, also after the reload.
The XMI file is valid (as J108's): "Persistence" is a `uml:Profile` with the stereotype "Entity",
whose properties are `base_Class` and `table`, and "Order" is an instance of "Entity" in the
profile's namespace, with `base_Class` and `table="orders"`.

## J112 A UML communication diagram

Test: `apps/web/e2e/j112-uml-communication-diagram.spec.ts`

1. Build J107's sequence diagram "Checkout": "Customer", "Shop" and "Order", the call
   "placeOrder()", the create message "new", the replies "confirmed" and "refused" in an `alt`
   (`paid`, `else`).
2. Press "New communication diagram" in the list beside the canvas; call it "Checkout links".
3. Add there the asynchronous message "track()" from "Customer" to "Shop". Drag "Customer" under
   "Shop", undo.
4. Open the tab "Checkout"; delete message 2 there; open "Checkout links" again.
5. Reload; export SVG, PlantUML, Mermaid and D2.
6. Open "Structure" and import the D2 there; open "Structure" again and import the Mermaid there.
   Export each imported view in the format it came in.

Expected: the communication diagram is a view of its own beside the sequence diagram, its tab
marked with its sign (`data-communication`), and shows the same interaction
(`Workspace.interactions`, named by both views). Its lifelines are its three cards, placed as any
cards are: no lifeline runs down, no row. One link per pair of lifelines (#42; UML 2.5.1, 17.9),
a plain line with no arrowhead, lists the messages that travel along it, both ways, by their
numbers by nesting, each with an arrow towards its receiver: "1: placeOrder() → / 1.2: confirmed
← / 1.3: refused ←" between "Customer" and "Shop" (the call and its replies share it; each
operand of the `alt` starts inside the call), "1.1: new →" between "Shop" and "Order"; the list
beside the canvas says them so, with the operand they are in, and the key says "Link: its
messages, numbered by nesting". "track()", sent by "Customer", who handles no call, is 2, on the
same link: "… / 2: track() →". With "Customer" under "Shop" the arrows point up and down
("1: placeOrder() ↑ / 1.2: confirmed ↓ …"); undone, right and left again. The sequence diagram
shows "track()" as its fifth message, asynchronous. Deleting "new" there leaves the communication
diagram too: one link, "1: placeOrder() → / 1.1: confirmed ← / 1.2: refused ← / 2: track() →".
After the reload both views are as they were. The SVG draws the link as the canvas does; PlantUML
writes the diagram as boxes and numbered links, plain lines: `title sd Checkout links`, `actor
Customer`, `Customer -- Shop : 1: placeOrder() → / 1.1: confirmed ← / 1.2: refused ← / 2: track() →`.
Mermaid and D2 draw it as a graph (#43): a line each way the link carries messages, its arrow at
the receiver, a message a row: a Mermaid flowchart (`flowchart LR`, `Customer -->|"1:
placeOrder()<br>2: track()"| Shop`, `Shop -->|"1.1: confirmed<br>1.2: refused"| Customer`), D2's
connections (`"Customer" -> "Shop": "1: placeOrder()\n2: track()"`). Each also has, in a comment
neither tool draws, what the lines cannot say (#44): `# UML interaction {"lifelines":[…` in D2,
`%% UML interaction {…}` in Mermaid, with each message's kind and the `alt`. Each read back is the
interaction again: imported on "Structure", a communication diagram of its own named "Checkout
links" opens, with the one link "1: placeOrder() / 1.1: confirmed / 1.2: refused / 2: track()"
(each with its arrow) and in the list beside the canvas the same messages in the same `alt`
(`alt [paid]`, `alt [else]`); exported again, it is the file it was read from. Three views are then
called "Checkout links".

Second test (#45): build "Checkout" with "Customer", "Shop" and "Order", "placeOrder()" and "new",
and "Checkout links"; zoom out three times and drag "Order" up and to the right, out of sight
where the page starts; reload, while the list beside the canvas is measured only when the test
lets it (its size held back, as on a slow machine). The cards come first, and the camera stays
where the page starts until the list is measured; then it moves once, the diagram shown whole
beside the list, every card clear of it. Before, the canvas showed the diagram whole as the app
opened, as if the list were not there, and again beside the list: two cameras one after the
other. A flow and a timing diagram, whose lists stand in the same corner, are opened by the same
code.

## J113 OCL constraints

Test: `apps/web/e2e/j113-uml-ocl-constraints.spec.ts`

1. Open the app and add a class "Person" with the attribute `+age: Integer` from the library "UML".
2. In the menu "More actions" of "Person" press "Add constraint", then "Add" at once. Type `inv: self.age
   >=` under "Constraint", then `inv: self.age >= 0`, and add it.
3. Add from "UML" the object "p1", an instance of "Person", with `age = -1`. Open the hints.
4. Open the form of "p1", change its slot to `age = 30` and save.
5. Reload. Export XMI, SVG and D2.
6. Open the form of the constraint, change it to `inv: self.age >=`, save, and open the hints.
7. Make the workspace "From D2" and import the D2 there.

Expected: with nothing typed under "Constraint", "Add" leaves the form open, marks the field, says under it "Give it
its OCL." and puts the cursor in it, until something is typed. While `inv: self.age >=` is typed, the field is marked wrong and says under it "Does not
parse at line 1, column 17:" and that the text ended too soon; that goes when the text parses. The
constraint is a sticky note with the UML metaclass `Constraint`, its OCL in `uml.specification`,
called by its text as no title was typed: it says `{inv: self.age >= 0}` and is stuck on "Person",
its context. The key says "Constraint: {OCL} in a note". "p1" breaks it: the hint "Object 'p1' breaks an invariant of
Class 'Person': self.age >= 0" is on its card and in the hints, of the rule set "OCL", which is on;
nothing is refused and no error card shows. With `age = 30` there are no hints. All is kept over a
reload. The XMI is valid (J108's check): "Person" has an `ownedRule`, a `uml:Constraint` whose
specification is a `uml:OpaqueExpression` with the body `self.age >= 0` (the expression alone, as
other tools read it, #42) and the language `OCL`. The SVG says `{inv: self.age >= 0}` on the note,
not its name. D2 draws the constraint as a page (`shape: page`) with its braces, joined to "Person"
by a dashed line (`# UML drawn only`), and keeps the class it is stuck on, `# UML note on Person`
(#43); imported in "From D2" the note is stuck on "Person" again. A constraint that does not parse is kept as it was typed and says `{inv: self.age >=}`; its
hint, on its note, says "Constraint 'inv: self.age >=' does not parse at line 1, column 17:" and what
was expected. An agent does it all through MCP (J7): `add_constraint`, `edit_constraint`,
`delete_constraint` and `check_constraints`.

**The title of a constraint**, the second test:

1. Add the class "Person" with `+age: Integer`, and on it the constraint `inv: self.age >= 0`, its
   title left empty.
2. Open the form of the constraint, change it to `inv: self.age >= 16` and save.
3. Open its form again, type the title "Of age" and save. Open it and save with nothing typed. Open
   it, change the constraint to `inv: self.age >= 18` and save. Reload.
4. Open its form, empty the title and save.
5. Add on "Person" the constraint `inv: self.age < 150` with the title "Not too old".

Expected: without a title of its own the constraint is called by its OCL, and by the new one after
step 2. "Of age" stays its title whatever is saved after it, over a reload too, while the note says
the OCL in braces, `{inv: self.age >= 18}`. Emptied, the title is the OCL again, `inv: self.age >=
18`. The second constraint is called "Not too old" from the start. An agent's `edit_constraint`
keeps to the same: a new `specification` leaves a title of its own alone.

**A constraint on an association** (#42), the third test:

1. Add the classes "Person" and "Order", connect them as an association `places`, `1` to `1`.
2. Double-click the label `places`, press "Add constraint", type `inv:
   self.memberEnd->exists(upper > 1)` and add it.
3. Open the form of `places` again, make its target multiplicity `*`, save. Reload.
4. Export SVG, XMI and D2. Make the workspace "From XMI" and import that XMI there; then the
   workspace "From D2", and import the D2 there.

Expected: the constraint is a note beside the line, not stuck on a card (no pin), with a dashed
line from it to the middle of `places`. One to one breaks it: the hint "Association 'places'
breaks an invariant of Association 'places': self.memberEnd->exists(upper > 1)" is on the line;
with `*` there are none. All is kept over a reload. The SVG says the note in braces and has the
dashed line; in the XMI the association has an `ownedRule` that constrains it, its body
`self.memberEnd->exists(upper > 1)`. D2 joins no line to a line: the association's block says
`# UML constrained by <note>` (#43). Imported, from XMI and from D2, the note is on the line again. An agent does it with
`add_constraint` and `relationship_id` (J7); the constraint goes with its relationship.

**Pre- and postconditions at the calls of a sequence diagram, in order** (#42, #43), the fourth test:

1. Add the class "Account" with `+balance: Integer` and `+withdraw(amount: Integer): Integer`, and
   on it the constraint `context Account::withdraw(amount : Integer) : Integer`, `pre enough:
   amount <= balance`, `post: result = balance@pre - amount`, `post: balance = balance@pre -
   amount` (four lines).
2. Add the object "savings" of "Account" with `balance = 100`.
3. Make the sequence diagram "Withdraw": the class "Clerk", the existing "savings"; the call
   `withdraw(30)` from Clerk to savings and its reply `withdraw: 70`.
4. Add the call `withdraw(50)` and its reply `withdraw: 20`.
5. Add the call `withdraw(500)` and its reply `withdraw: 0`. Open the hints.

Expected: while nothing calls `withdraw`, the note has the hint "Constraint 'enough' is not
checked: no sequence diagram calls Account::withdraw". After step 3 there are no hints: the
precondition holds for savings as the object diagram has it with `amount = 30`, the postconditions
for the reply's value as `result` and the object as `@pre`. After step 4 there are none either:
the second call sees the balance the first left, 70, as the last postcondition determines it, not
the object diagram's 100. After step 5 the hints are "Object 'savings' breaks the precondition
enough of Account::withdraw at the call withdraw(500): amount <= balance", "Object 'savings' breaks
a postcondition of Account::withdraw at the call withdraw(500): result = balance@pre - amount" and
the information "Object 'savings' cannot be checked against a postcondition of Account::withdraw at
the call withdraw(500), balance = balance@pre - amount: balance after withdraw(500) is not known:
its precondition enough does not hold, and a postcondition holds only where the preconditions held
(UML 2.5.1, 9.6.3)", all on savings; nothing is refused.

**Definitions and initial values** (#43), the fifth test:

1. Add the class "Account" with `+balance: Integer`, on it the constraint `def: overdrawn : Boolean
   = balance < 0` and `inv solvent: not overdrawn` (two lines), and the object "fresh" of
   "Account" with `balance = -5`.
2. Add on "Account" the constraint `def: balance : Integer = 1`.
3. Add on "Account" the constraint `context Account::balance : Integer` and `init: 0`. Open the
   hints.
4. Make the sequence diagram "Open": the class "Clerk", the existing "fresh", and the create
   message `new` from Clerk to fresh. Open the hints.
5. Open the form of "fresh" and change its slot to `balance = 0`.

Expected: "fresh" breaks the invariant through the definition: "Object 'fresh' breaks the invariant
solvent of Class 'Account': not overdrawn". The definition of balance has, on its note, "Constraint
'balance' defines balance, which Class 'Account' has: a definition may not take the name of an
attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)". While nothing
creates an Account, the initial value's note says it is not checked: "no sequence diagram creates
an object of Account". At the create message it is checked against the slot the object diagram
gives "fresh": "Object 'fresh' has balance = -5 where new creates it, but Class 'Account' gives
balance the initial value 0: 0". With `balance = 0` only the hint on the definition of balance is
left. Nothing is refused, no error card shows.

**Invariants after each call, and a ref walked into** (#44), the sixth test:

1. Add the class "Account" with `+balance: Integer` and `+withdraw(amount: Integer): Integer`, and
   on it the constraints `context Account::withdraw(amount : Integer) : Integer`, `pre enough: amount
   <= balance`, `post: balance = balance@pre - amount` (three lines), and `inv covered: balance >=
   50`. Add the object "savings" of "Account" with `balance = 100`.
2. Make the sequence diagram "Fee": the class "Clerk", the existing "savings", the call
   `withdraw(30)`.
3. Make the sequence diagram "Month": the existing "Clerk" and "savings", the call `withdraw(30)`.
4. Add to "Month" the fragment `ref` of the interaction "Fee". Open the hints.

Expected: after steps 2 and 3 there are no hints (each leaves 70 on its own). After step 4 the
call of "Fee" runs on the 70 "Month" left and leaves 40: one hint, on "savings", "Object 'savings'
breaks the invariant covered of Class 'Account' after the call withdraw(30) in ref Fee: balance >=
50". Nothing is refused, no error card shows.

**A ref read from a file names the interaction of its name** (#45), the seventh test:

1. Build the fifth test's steps 1 and 2: "Account", its constraints, "savings" and the sequence
   diagram "Fee".
2. Open the Overview and import as Mermaid the sequence diagram "Month" of another tool: the call
   `withdraw(30)` from Clerk to savings, then `Note over Clerk,savings: ref Fee` and `Note over
   Clerk,savings: ref Bonus`.
3. Press the "Open" of the fragment "ref Fee".

Expected: "Month" opens as a sequence diagram of its own. Its ref Fee names the interaction "Fee"
(the name of its sequence diagram, which is the name the ref's text gives), so OCL walks into it as
into one picked by hand: the call of "Fee" runs on the 70 Month's withdraw(30) left, and the one
hint is the fifth test's, "Object 'savings' breaks the invariant covered of Class 'Account' after the
call withdraw(30) in ref Fee: balance >= 50". The ref Bonus names none, has no "Open", and the list
of fragments says why under it: "Names no interaction: no interaction is called "Bonus"". The
"Open" of ref Fee opens "Fee". No error card shows.

## J114 A UML model from XMI

Test: `apps/web/e2e/j114-uml-xmi-import.spec.ts`

1. Open the app and import as Mermaid a class diagram (J108's without "Invoice" and the
   dependency); export it as XMI.
2. Make the workspace "From XMI" in the workspace menu; in File, "Import", pick "XMI", paste the file and
   press "Import diagram"; close the report; export as XMI again.
3. Make the workspace "From EA"; import as XMI a made-up file of Enterprise Architect
   (`packages/model/src/uml/testing/xmiFlavours.ts`: XMI 2.1, its classes, an actor, use cases, a
   stereotype of its profile, an information flow, its diagrams with their geometry and a timing
   diagram that shows no interaction); close the report.
4. Import `<nothing/>` as XMI.
5. Open the app afresh and import as XMI a made-up file of MagicDraw (`CAMEO_PARTS_XMI`: a class
   "Car" of the parts "engine", "front" and "rear", the last two of one type, wired port to port
   through its parts with `partWithPort`, its shape 760 by 420); close the report and open "Car".
6. Open the app afresh and import as XMI a made-up file of MagicDraw (`CAMEO_REF_XMI`: the
   interactions "Pay" and, after it, "Checkout", whose `ref` refers to "Pay"); close the report
   and press the ref's "Open".
7. Open the app afresh and import as XMI a made-up file of MagicDraw with gates (`CAMEO_GATE_XMI`,
   #45: "Checkout"'s "Shop" sends `pay(30)` into its ref's gate "pay" and gets "paid" out of its
   gate "paid"; "Pay" has the formal gates of those names, and one, "audit", that no ref has);
   close the report and press the ref's "Open".
8. Open the app afresh and import as XMI a package "Sales" of the visibility `private` with a class in
   it and one beside it; export as XMI. Open the package's form ("Edit") and press "Save" with
   nothing typed; export as XMI again.

Expected: in the empty workspace the class diagram comes back as it was: its five classifiers
with their features, its four relationships, the notation "UML class diagram"; a dialog
"Imported from XMI" says "5 elements and 4 relationships read, laid out as in the file." (its
layout, #42). The XMI exported again is the same file, byte for byte, its layout too. Enterprise Architect's file is read as far as Drillgram has the same
(issue #37): its package around all is unwrapped, "Customer", "Order" and "Party" stand where its
diagram had them ("Order" right of "Customer", "Party" under it), "Customer" has `-email: String`,
and the report says "6 elements and 3 relationships read, laid out as in the file. 1
InformationFlow skipped: not supported." (its timing diagram is read as the interaction it shows,
none, #42). What is no XMI is said at the field ("no UML model") and nothing comes in.
MagicDraw's composite structure (#43): "15 elements and 3 relationships read, laid out as in the
file."; "Car" is as large as its shape (760 by 420, against "Engine" of a card's usual size). In
"Car" the three connectors run between ports on the parts they are reached through: "intake" and
"axle" on "engine", a "hub" on "front" and one on "rear". The file places none of these ports
(#44): each stands on the side of its part its connector goes to, "intake" left towards "pedal",
"axle" right towards the wheels, each "hub" left towards "axle"; on the Overview the ports of
"Engine", wired to nothing, stand on its border on two sides, none in a row under the cards.
MagicDraw's sequence diagram (#43): the
report skips nothing; "Checkout" opens as a sequence diagram with "buy()" and "done" and its ref;
"Pay" is a sequence diagram of its own beside it, which the ref opens, with "charge()" and
"charged".
MagicDraw's gates (#45): the report says "1 message skipped: on a gate that binds to no message."
(Pay's "log()" out through "audit"). "Checkout" shows "buy()", "pay(30)", "paid" and "done"; under
its ref the list of fragments says "Gates: pay (in from Shop), paid (out to Shop)", and the list of
messages "Shop to Bank, through the gate pay": a message on a gate goes to the lifeline it reaches
through it. The ref opens "Pay", with "pay(amount)" and "paid", "Bank to Shop, through the gate
paid".
The package's form has no field for its visibility, and saved unchanged takes nothing from it: the
two files are the same, `visibility="private"` in both.

## J115 A UML timing diagram

Test: `apps/web/e2e/j115-uml-timing-diagram.spec.ts`

1. Open the app, add a sequence diagram "Order" and on it a person "Customer" and a software
   system "Shop".
2. Press "New timing diagram" in the list beside the canvas; call it "Order timing".
3. Add the state changes "Idle" at 0 and "Waiting" at 3 to "Customer", "Closed" at 0 to "Shop";
   draw "Shop" as a value lifeline; add the constraint `{t..t+3}` over "Customer" from 0 to 3;
   add the asynchronous message "order()" from "Customer" to "Shop" at 3.
4. Fold the list away, press the state change "Waiting" and press Delete; then Undo.
5. Open the tab "Order", then "Order timing" again; reload; export PlantUML and SVG; then press
   "Mermaid" and "D2" under File, "Export".
6. On a tablet: drag the state change "Waiting" one unit of time to the right with a finger, and
   the card of "Customer" under the card of "Shop". With a mouse (a test of its own): drag "Waiting"
   less than half a unit, then one unit to the right, then onto "Idle" at 0, and "order()" one unit to
   the left.
7. A second test: in File, "Import", "XMI", import a made-up timing diagram as Papyrus writes it
   (`xmiFlavours.ts`, #42: state invariants, a time constraint fixing when "order()" is sent, a
   duration and a time constraint); close the report; export it as XMI; make the workspace "From
   XMI" and import that file.
8. Drag "Waiting" one unit to the right and down and press
   Escape; drag it there again and let go.

Expected: the timing diagram is a view of its own beside the sequence diagram, its tab marked with
its sign (`data-timing`), and shows the same interaction. Its lifelines are bands, one under the
other in the order of the columns, each card at the left of its band; no lifeline runs down, no
row. "Customer" is a state line with a level for "Idle" and one for "Waiting", named at the left
of the axis; "Shop" a value lifeline that says "Closed". The message stands at 3, where "Waiting"
starts, and the constraint runs from the change at 0 to the one at 3. The key says "State line:
the state it is in over time", "Value lifeline: its value between the crossings" and "Duration or
time constraint: {t..t+3}". The state change is selected when pressed, Delete takes it off and
Undo brings it back; the history says `Added the state "Waiting" of "Customer" at 3 to the timing
diagram "Order timing"`. The sequence diagram shows "order()" as its message, asynchronous. After
the reload the timing diagram is as it was. PlantUML writes `robust "Customer" as Customer`,
`concise "Shop" as Shop`, `@3` with `Customer is Waiting` and `Customer -> Shop : order()`, and
`@Customer` with `@0 <-> @3 : {t..t+3}`; the SVG draws the bands (`data-timeline`), the constraint
and the message. Neither Mermaid nor D2 has a timing diagram (issue #38): each press puts a card up,
"The Mermaid file could not be made. Mermaid has no timing diagram: export it as PlantUML.", and
the same for D2; no file is saved. On the tablet the state change then happens at 4, and the band
of "Shop" comes first. With the mouse "Waiting" stays at 3, unselected, then happens at 4; let go
onto "Idle" it stays there, and a card (J50) says "Customer already changes its state at 0."; "order()"
is sent at 2. In the hand it goes along the time axis only, whichever way the hand goes; Escape puts it
back, unselected and with nothing in the history, and let go it is one change. Papyrus's file says "2 elements and 0 relationships read." and nothing
skipped (#42); it is the timing diagram "Ordering" of its own, which opens (`data-timing`):
"Customer" with "Idle" and "Waiting", "Shop" with "Closed" and "Open", the constraints `{t..t+3}`
and `{t <= 5}`, two messages. Exported, the file is valid, with four state invariants and a
duration constraint and nothing of it only in Drillgram's extension; brought into the empty
workspace it is the same timing diagram again.

## J116 A UML interaction overview diagram

Test: `apps/web/e2e/j116-uml-interaction-overview.spec.ts`

1. Add the sequence diagram "Refund" with "Customer", "Shop" and the asynchronous message
   "refund()" from "Shop" to "Customer".
2. Open the tab "Structure" (the Overview) and add the empty view "Order process" and draw it as a UML interaction overview
   diagram; press "Add shape".
3. From the library "UML interaction overview" add the initial node "Start", the decision node
   "Paid?", the interaction use "Checkout" naming no interaction, the interaction use "Refund"
   naming the interaction "Refund", the merge node "Settled" and the activity final node "Done".
   Connect them with control flows: "Start" to "Paid?", "Paid?" to "Checkout" (`paid`) and to
   "Refund" (`else`), both to "Settled", "Settled" to "Done".
4. Open "Refund". Go back to "Order process" and open "Checkout"; add "Cart", "Payments" and the
   synchronous call "pay()" there.
5. Add a `ref` fragment naming the interaction "Refund"; press its "Open".
6. Go back to "Order process" and open "Checkout" again. Reload on "Order process", open
   "Checkout"; export PlantUML from "Order process".
7. A second test: draw "Refund" as the inline interaction "Refund inline" on an interaction
   overview; add the message "receipt()" to "Refund"; export SVG and PlantUML; open "Refund
   inline".
8. A third test: in File, "Import", "XMI", import a made-up interaction overview as MagicDraw writes it
   (`xmiFlavours.ts`, #42: an activity whose call behavior actions call "Checkout", packaged beside
   it, and "Refund", which the activity owns; each interaction with its lifelines and messages; a
   UMLDI diagram of the kind `overview`); close the report; export it as XMI; open "Checkout"; make
   the workspace "From XMI", import that file and open "Checkout".

Expected: "Add shape" opens on the library "UML interaction overview": the interaction use, the
inline interaction and the control nodes of an activity. An interaction use is a frame with "ref"
in its corner and its name in it; the key says "Interaction use: ref, opens into its sequence
diagram". Opening "Refund" opens the sequence diagram "Refund" that is there, no second one.
Opening "Checkout" the first time makes its interaction and a sequence diagram "Checkout" beside
the overview, as opening a box makes the view inside it; from then on it opens that one, with
"pay()". The `ref` fragment's "Open" opens "Refund". After the reload the overview is as it was.
PlantUML writes an activity whose steps are the interaction uses: `if (Paid?) then ([paid])`,
`:ref Checkout;`, `else ([else])`, `:ref Refund;`, `endif`, `stop`. An inline interaction is a
frame with "sd" in its corner and a line per message of its interaction ("Shop → Customer:
refund()"), which follows the interaction; the key says "Inline interaction: sd, its messages in
its frame"; the SVG draws its lines in its frame and PlantUML writes them as the lines of its
step (`:sd Refund inline\nShop → Customer: refund()\n…;`, #42); it opens into the sequence diagram
"Refund". MagicDraw's file says "4 elements and 3 relationships read, laid out as in the file." and
nothing skipped (#42): the view is a UML interaction overview diagram, "Checkout" an interaction
use, "Refund" an inline interaction showing "Shop → Customer: refund()", three control flows, and a
sequence diagram "Checkout" and one "Refund" beside it. Exported, the interactions are written
whole (valid): "Checkout" with the lifelines "Cart" and "Payments" and the messages "pay()" and
"paid", "Refund" with "refund()". "Checkout" opens onto its sequence diagram with "pay()" and
"paid"; brought into the empty workspace the file gives the same overview, flows and sequence
diagrams.

## J117 UML only where it is in use

Test: `apps/web/e2e/j117-uml-only-where-used.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/NotationJourney.swift`

1. Open the app and press "Notation" beside the view tabs; look at its choices, then press "UML…".
2. Pick "C4 diagram", add the person "Customer" and the software system "Shop", connect them
   "Uses". Open the form of "Customer", the form of the line with "Style", "More actions" of
   "Shop", "Model views" and File ▸ Export. Start a container from "Add shape".
3. Pick "Any shapes" and look at the same; open File ▸ Import.
4. Pick "UML class diagram" and look at the same.
5. Make "Customer" a class in its form, pick "C4 diagram" again and look at the same; lock the
   workspace and open "Model views".
6. A second test: in a new workspace with "Shop", open "Model views"; then pick "New sequence
   diagram…" in "Notation" and add "Checkout".

Expected: the app is for C4 and free drawing first; UML shows only where it is in use. "Notation"
says "Notation: C4, UML or any shapes" and offers "Any shapes" and "C4 diagram" as a choice of two, then "UML…", folded while the
workspace uses no UML; pressed, it shows the UML diagrams, "UML class diagram" first and "New
sequence diagram…" last. Its help is one line. Once the workspace uses UML the group is open. In a C4
view and in a view of no notation, a box's form has no "UML" field under "Style", a line's "Style" has its
colours and line styles but no "UML relationship" and no "Add constraint", the card's "More
actions" has no "Add port" nor "Add constraint", "Model views" has no "New sequence diagram" and
Export no "XMI". File ▸ Import still has "XMI", last. In a view in a UML notation all of them are
there. A box that is UML keeps its UML fields in any view, and so does a line from or to one (its
"UML relationship" and "Add constraint"); once the workspace uses UML (a view in
a UML notation, a box or a line with UML data), "New sequence diagram" and "XMI" stay, but not
while it is locked. "New sequence diagram…" in "Notation" opens the form of a new sequence diagram,
its title focused, and leaves the view's notation as it was; added, the sequence diagram opens as
a view of its own.

A third test: on a view in a UML notation the form of a new line opens with "Style" open, its "UML
relationship" at hand (a learner looked for Realization under the shut "Style", #57); that is not
remembered, and on a C4 view the form of a line opens with "Style" shut, as before.

## J118 Tutorial engine

Test: `apps/web/e2e/j118-tutorial-engine.spec.ts` (also in `browser-only`)

Played on the fixture course "How courses work" (`apps/web/src/tutorials/fixture/course.ts`).

1. Open the app and press "Courses" in the workspace menu; open "About this course" of "The C4
   model".
2. Press "Start How courses work". Look at the lesson and its checks; press "Show me", Escape,
   then the link "Add shape" in the step's text.
3. Add the software system "Ride Platform". Press "Clue", then "Another clue".
4. Press "Next", then "Stay". Press "Do it for me", then Undo.
5. Open the hints of the editor; Escape. Fold the lesson, then open it again.
6. Open the workspace you had before; press "Courses" and "Resume How courses work". Describe
   "Ride Platform" in its form, then empty the description again; reload, press "Back". Forget this
   browser's bookmark (another device), open the workspace you had, press "Courses" and "Resume How
   courses work".
7. A second test: start the course, press "Do it for me" and "Next". Answer the question wrong,
   then right; reload the page.
8. Press "Do it for me" and "Next"; drag the cards "Ride Platform" and "Rider" into the wrong
   groups, press "Check answer", drag them into the right ones and press it again.
9. Press "Next", then "Pick on the canvas", Escape; pick "Ride Platform", then "Rider".
10. Press the lesson's header; jump to "A first box", then Undo.
11. A third test: start the course, press "Do it for me". Press "Next" and answer the question right.
    Jump to "Who uses it" and reload;
    press "Back", then "Next". Press "Next" ("Continue anyway") to its last step, then "Next".
    Press "Back", then "Go back", then "Next". Press "Do it for me" and reload. Open the
    course's workspace, press "Courses" and "Resume How courses work". Open the outline; jump to "A
    first box", then to "A diagram of your own". Press "Finish", then "Close"; press "Courses" and
    "Review How courses work".
12. A fourth test (#65): start the course, press "Do it for me" and "Next", answer the question
    right. Tag "Rider" (group "Audience", tag "Public"), look through the perspective "Audience",
    press "Zoom in" until the diagram is no longer whole; press "Next".
13. A fifth test (#64): start the course and do every step ("Do it for me", the right answers, the
    cards sorted, "Rider" picked, the ride put in order with "Move … up"), then "Finish" and
    "Close". Press "Courses" and "Review How courses work"; jump to "Who uses it"; close the lesson.
    Press "Courses" and "Resume How courses work".
14. Start the course on a slow line, add a system meanwhile; the lesson does not come. Press "Try again".
15. Reload the course's workspace on a slow line and add "Ride Platform"; the lesson does not come. Close it,
    press "Resume lesson", then "Try again" in its column.

Expected: "Courses" opens "Courses": each course with how long it takes, Start or Resume, and its
About card, which credits Simon Brown and links c4model.com. A course opens at once in a new
workspace named after it, at its first step: the learner's own workspace is never touched, and
the tour does not start in the course's. The lesson is a column beside the canvas, not over it:
its header says "Module 1 of 3 · A first box · Step 1 of 2" over a bar of the course's progress, then the step's title, its text, and a
checklist in which each open check says why it is not done ("There is no software system "Ride
Platform" yet"). Back is off on the first step. "Show me", and a "Show me" link in the text,
light the control the step names (from the registry `SHOW_ME` in
`apps/web/src/tutorials/anchors.ts`, every one of which is on the page of a course; Open, the
selected card's, once a card that opens is selected) until
Escape or a press elsewhere. A check ticks as the learner works, a moment after the change: an
ink tick, no hue, and its line dims. Clues come one at a time ("Clue", "Another clue": the editor's own hints stay "Hints"). Next always works, but while a
check is open it asks "1 of 2 done: continue anyway?"; when every check passes, Next becomes the
primary button, and no step goes on by itself. "Do it for me" is busy until it is done and
finishes the step as one change, keeping what the learner did; one undo takes it back. The
editor's hints open in their corner beside the lesson. Folded, the lesson is a rail that says
"1/2 · 1/2" (the step of the module, the checks passed), and the canvas is wider by about the
column's width. In another workspace there is no lesson; "Courses" offers "Resume", which opens
the course's workspace again at its step. The last step of a module shows "What to remember" once its checks pass, or, on a quiz, once it
is answered right (J159): not before.
Every answer to a quiz says for each part whether it is right ("Right" or "Not right", with a
sign, never in colour alone) and why. A reload opens the course at the first step that is not
done, here the fix step "Mend the line" ("Module 2 of 3 · Who uses it · Step 1 of 4"), whose faults
(the line "uses") were put in place as it opened. Cards are sorted by dragging them into a
group. "Pick on the canvas" says so over the canvas and outlines the box under the pointer; a press on a box answers instead of
selecting or opening it, and ends the picking; Escape ends it too. The header opens the outline:
the modules, each with a done mark, and "Jump to …", which says first that it replaces the
diagram and that one undo brings it back; jumped, the diagram is the module's start and the
lesson its first step. A reload keeps a jump: the lesson opens at the first step not done from
the module jumped to on ("Module 2 of 3 · Who uses it · Step 1 of 4", its line "uses" in place), not at
the quiz left undone in the module before it; "Back" still goes there ("Module 1 of 3 · A first box ·
Step 2 of 2"). The module "A diagram of your own" is done in a workspace of its own
(`fresh`): "Next" from the module before, or a jump to it (which says first that it opens a new,
empty workspace and that this one keeps its diagram), makes a new workspace "How courses work: your diagram" with the
module's start, where the tour does not start, and the lesson moves there ("Module 3 of 3 · A diagram
of your own · Step 1 of 1"); a reload opens it there again. Back on its first step says first
that it opens the course's workspace "How courses work" and that "How courses work: your diagram" keeps the
learner's diagram ("Stay", "Go back"; #62); gone back, the course's workspace is as it was left
(the line "uses" still there) at "Module 2 of 3 · Who uses it · Step 4 of 4", and "Next" opens "How courses work: your
diagram" again, empty as before.
The course's workspace keeps its diagram and has no lesson any more; "Resume" opens the new one.
From there, the outline marks "A first box" done: what was done in the course's workspace counts in
every workspace of the course. A jump back to it says first that it opens the course's workspace
"How courses work" and that "How courses work: your diagram" keeps the learner's diagram, and does so: the module's
start there, the lesson at its first step. A jump to "A diagram of your own" from there says it
opens "How courses work: your diagram" again and does, with "Book Club" in it: there is one "How courses work: your diagram". "Finish" with steps
open shows "You reached the end" ("You went through …", the steps done of all, the first steps
still open, each with "Open …", the next course, "Home", "Review the course" and "Close"; J159);
with none open it shows "Course done" ("You finished …"). Finished
with steps left, the catalogue then says "Finished" and offers "Resume" and "Review", which opens
the lesson with the outline open (#64). A fix step reached by "Next" from the module before
(#65) has its faults in place (the line "uses"), the diagram whole on the canvas again and no
perspective on (no badge on "Rider"). With every step done, "Finish" says "7 of 7 steps done"
(the person picked in the course's workspace counts from "How courses work: your diagram" too) and the catalogue says
"Course done" and offers "Review" alone; after a jump back to "Who uses it" it says "Finished" and
offers "Review" and "Resume", which opens the course's workspace at the first step not done,
"Module 2 of 3 · Who uses it · Step 1 of 4".
A step done stays done (#57): the description emptied after the step was done leaves it ticked,
and a reload opens the course at the step after it, whose "Back" shows every check done; only an
undo back before it was done ("Do it for me", then Undo) takes the tick away. A browser that has no
bookmark of the course (another device) is offered "Resume" for the workspace named after it, and
no second one is made. No console errors.

## J119 Lessons on a tablet and a phone

Test: `apps/web/e2e/j119-lessons-on-a-tablet-and-a-phone.spec.ts` (`tablet` and `phone`; skipped
on the desktop projects)

1. Open the app and start "How courses work" from "Courses".
2. On a phone, press the handle at the top of the lesson.
3. Press "Do it for me" and "Next", answer the question, "Next". On a phone pull the sheet up; press
   "Clue", then "Do it for me" and "Next".
4. Tap the card "Rider", then "Put Rider in Person"; tap "Ride Platform", then "Put Ride Platform
   in Software system"; press "Check answer".
5. A second test, on a phone: start "The C4 model", "Next"; pull the sheet up and press "Show me",
   then the count of hints, "Next". Close the hints, tap the Rider, pull the sheet up, "Do it for
   me", "Next"; answer the question.

Expected: the step's text speaks of taps ("Tap Add shape"), not clicks. On a tablet the lesson is
the column beside the canvas, as on a desktop. On a phone it is a sheet under the canvas, which
gives it room, resting at the step's line, its title, the start of its text (two lines), its
checks, "Clue", "Do it for me" and the buttons Back and Next (J163); its handle, which says "Show
the whole step" in words and is 44 px high, pulls it up for the whole step, its text, clues and
buttons. "Clue" pulls it up too, to show the clue.
A tapped card is held (pressed) until a group is tapped; then it stands in that group. The answer
is right, with why. A new step lets the sheet rest again (#57), and a quiz shows its question and
options at rest: nothing to pull up to answer it. A clue without words of its own for touch taps
too ("double-tap its label"). On a phone, the canvas's hints opened while the sheet is pulled up
let it rest, and the floating toolbar lies over none of them (#57); the panel's own "Close" shuts
it, since there it lies over the count that opened it. Pulled up, the sheet comes over the canvas
(#62): the canvas keeps its size, and its cards, the key and the controls stay where they were,
nothing squeezed into the strip above it (the key lay over the tabs, the hints' button half under
the header); the learner lets it rest to reach them, and "Show me" does, lighting a button all
in sight. A card selected stays where it was on the next step, clear of the floating toolbar (it
lay under it: the canvas that shrank under it as the sheet came shows the diagram whole again).
A question to choose from rests as high as it needs over the canvas, its question and every
option in sight.

## J120 C4 course

Test: `apps/web/e2e/j120-c4-course.spec.ts` (also in `browser-only`)

The C4 course (`apps/web/src/tutorials/c4/`), 17 modules on Bike Share, a made-up city
bike-sharing company. The panel counts modules from 1, the course's files from 0.

1. Open the app and press "Courses"; look at "The C4 model" and press "Start The C4 model".
2. Press the lesson's header; jump to "System context". Press "Next".
3. Zoom in twice; make the System Context view of "Ride Platform" from its More actions. Press
   "Next".
4. Tick the Support Agent and the Fleet Technician; press "Check answer" and "Next".
5. Describe the Rider and the Fleet Technician in their forms. Go to the Overview, describe the
   Support Agent and connect them to "Ride Platform" ("Looks up rides and refunds them in").
   Press "Next".
6. Describe the Payment Provider and the Push & SMS Service and mark both external; add the
   external software systems "Map Service" and "Journey Planner", each with a description, and
   connect "Ride Platform" to the first ("Gets maps and routes from") and the second to "Ride
   Platform" ("Reads where bikes are free from"). Press "Next" to the module's end and once more.
7. A second test: start the course and jump to "Where it runs". On each of its steps press "Do
   it for me" where it is offered, then "Next". Open the view "Development", then "Live", by the
   strip's buttons where the tabs are wider than their room (a tablet). Open the decisions; Escape.
8. Jump to "Your turn". Press "Next", add the software system "Allotment Booking" with a
   description, press "Next"; then "Do it for me" and "Next" on each step to the last; press
   "Finish", then "Close". Open the course's workspace.
9. A fourth test: start the course and jump to "One vocabulary"; on to "Build the nesting" ("Do it
   for me" where offered). Move the Rider App, the Ops Console, the Ride API, the Ride Store and
   the Smart Lock into "Ride Platform" one by one with "Move into…", and open "Ride Platform".
   Jump to "System context", on to "Its title and its key", press "Show me". Jump to "Boxes and
   arrows that explain themselves", on to "What the key means", press "Do it for me".
10. A fifth test: start the course and jump to "Notation in depth". Press "Next", "Do it for
   me" and "Next"; on "Without colour" press "Do it for me" and look at the menu "More" (Greyscale).
   Press "Next" and look again (Full colour); press "Back": the step is still done.
11. A sixth test: start the course, jump to "The landscape", on to "A frame for each
   organisation", "Do it for me", "Fit to screen". Jump to "One vocabulary", on to "Build the
   nesting", "Fit to screen". Jump to "Code", on to "What the tool drew", "Fit to screen".
12. A seventh test, on a 1280×720 laptop with the lesson open beside the canvas: start the
   course; jump to "System context", on to "Its title and its key"; to "The landscape", on to
   "Who uses what"; to "Where it runs", on to "What goes on it?" ("Do it for me" where offered);
   "Fit to screen" on each.
13. An eighth test, on a 1280×720 laptop with the lesson open beside the canvas, and on a tablet
   upright (its canvas some 480 px wide beside the lesson): start the course; jump to "Where it
   runs", on to "What goes on it?" ("Do it for me" where offered). Open the view "Live", open
   "Cloud Region" (on the tablet, fold the key, as it starts there, J8) and press "Fit to screen";
   unfold the key, open "Kubernetes Cluster" and press "Fit to screen".
14. A ninth test, on a laptop and on a tablet with the lesson open beside the canvas: start the
   course; jump to "Where it runs", on to "What goes on it?" ("Do it for me" where offered). Open
   the view "Live" and press "Fit to screen"; open "Cloud Region" and press "Fit to screen". Select
   "Kubernetes Cluster".

Expected: "Courses" offers the course, "About 3 hours, over several sittings", with Start, no
longer "Being written"; its content loads only when it starts. It opens at "Module 1 of 17 · How this
course works · Step 1 of 5", the step's count whole beside the long title (#57); the outline lists
17 modules. A jump to "System context" puts its
start in place of the diagram, shown whole as when the course opens ("Module 4 of 17 · System context ·
Step 1 of 7"). Each check of a step
ticks as the learner does by hand what it asks, matched by role and loosely, never letter for
letter: the System Context view made and open; both people right in the quiz, each with why;
every person described and the three with a line to Ride Platform that says what they do; the
outside systems external and described, Map Service and Journey Planner there with their lines.
The last step of the module shows "What to remember", and "Next" goes on to module 5. A jump to
"Where it runs" ("Module 11 of 17 · Where it runs · Step 1 of 9") and "Do it for me" on each step leave
every check passed; the views "Development" and "Live" are there, each reached by its tab, on a
tablet too (#59), and one decision is recorded.
The decisions that "Do it for me" opened for the Lock Simulator close on the next step, which
works in no panel, so they cover nothing of the Live environment's steps (#62).
A module begins with no panel open beside the canvas, so the decisions the module before
opened are closed at "Module 12 of 17 · The landscape". "Your turn" opens a new, empty workspace "The C4
model: your system" ("Module 17 of 17 · Your turn · Step 1 of 6"), where the tour does not start; its checks look
at the shape of the diagram only: one software system in focus, whatever it is called, passes.
"Do it for me" draws the rest of a made-up example beside it; the last step has "Finish", which
shows "Course done" (#57); "Close" closes the lesson. The course's workspace keeps Bike Share. No console errors. A preview of colour vision that "Do it for me" turned on is
turned off when the lesson goes to another step; the step it was for stays done.

A third test: in the module "Working at scale", the step "Compare with what runs" shows the course's
Compose file as a block of code with a button "Copy" in its corner (`lib/copyCode.ts`, on any block
of code in a lesson's text): pressed, the file is on the clipboard, as written, and the button says
"Copied" for a moment; where the browser refuses, a card says to select it and copy it by hand.

A fourth test, done by hand, where the editor puts the boxes: the course's views still say what its
lessons say (#57): inside Ride Platform the Rider, the Fleet Technician, the Payment Provider and
the Push & SMS Service stand around its frame, none in it, however the parts came in
(`keptClearOfFrames`). "Show me" on the key lights the whole key, its name and "Has parts" too, not
only its list. On "Development" the card of "Dev Workstation" shows "Docker" inside it, at the zoom
that shows the whole view (J83). When the entries say what they mean and the key grows over a card,
the diagram is shown again clear of it, beside the key or above it. In "Your turn" the learner's
own system's people and neighbour stand around its frame after "Its containers". On a tablet the
key, unfolded in its corner beside the lesson, lies over no card of the teams module's container
view, and every card is on the canvas (the learner's replay). No console errors.

In the sixth test (#62), shown whole: on the landscape no card lies under "Model views" or the
zoom; the sketch, wider than the canvas is high, stands in the middle of the room the title above
and the key and the controls below leave, not low with the room above it empty; and of the twenty
class cards of the code a tool drew, no name is broken so that a line keeps fewer than 3 letters
of a word ("Mon" / "ey").

In the seventh test (#60, #77), each view, shown whole beside the lesson and the key (a zoom of
about 0.35 to 0.7), shows most of its lines' labels, their words, at 10 px of the screen or more
(J9); one with no room beside its line waits (#79). Views shown whole below about 0.3 keep their
labels waiting, where a label that large would be larger than the cards' names. No console errors.

In the eighth test (#60, #66), the opened Cloud Region, shown whole beside the lesson and the
key, says the name of every card at 12 px of the screen or more: on the laptop at about 0.39, on
the tablet at about 0.4. Its seven nodes stand in three columns, its neighbours around its frame,
those above it in two rows, wrapped at its width. Spread over the grid's every other column and
row, it was shown whole at 0.22, where a card is some 49 px wide on the screen and no name of
12 px fits in it; in two rows of four it was too wide for the tablet (0.29, 9.7 px). The opened
Kubernetes Cluster says them at 12 px or more too, with the key unfolded: on the laptop at about
0.5, on the tablet at about 0.4. Its ten neighbours stand three to a row, two rows above its
frame, two under it; in one row under it the six were 1820 px wide, and it was shown whole at
0.3 on the laptop (10.1 px), 0.2 on the tablet (6.8 px). No console errors.

In the ninth test (#66), the Live environment and its opened Cloud Region, shown whole beside the
lesson (about 0.7 and 0.42 on a laptop, 0.47 and 0.29 on a tablet), show what runs inside each node
at 10 px of the screen or more, no name cut short and no box off its card: as many of the first
names as the card has room for under its name ("DNS" "+6 more" on the region's card), else how many
("7 inside"), else nothing. It was 7.6 px and 6.3 px on a laptop, 6.1 px and 4.9 px on a tablet,
and one box lay off its card. Selected, the bar over "Kubernetes Cluster" says "Inside: Ride API
Pod, Lock Gateway Pod". No console errors.

## J121 Move a box into another, or out to the top

Test: `apps/web/e2e/j121-move-a-box-into-another.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/MoveIntoJourney.swift`

1. Open the app, add the person "Rider" and the software system "Ride Platform", connect "Rider"
   to it ("Books rides using"). Open "Ride Platform", add the containers "Ride API" and "Billing",
   connect "Ride API" to "Billing" ("Bills rides through"); open "Billing", add the component
   "Invoices" and go back to "Ride Platform".
2. Press "Move into…" in "More actions" on "Billing" and look at the list; press Escape.
3. Press "Move into…" again and pick "The top". Open the history.
4. Go to the Overview; open "Billing" and go back. Undo, redo.
5. On the Overview press "Move into…" on "Billing" and pick "Ride Platform". Reload and open
   "Ride Platform".

Expected: any box moves into any other box, or out to the top, and keeps its ID, its parts and its
connections (#51; the C4 course uses it when a team's service leaves a system to become a system
of its own). "Move into…" in "More actions" of a card (not a sticky note nor a port) opens a list
to type in, "Move "Billing" into": "The top: on the Overview" while it stands in a box, then every
box of the model it may go into, each with the boxes it stands in ("Ride API, in Ride Platform");
not itself, nothing inside it, not the box it stands in already. Moved out to the top, "Billing" is
no part of "Ride Platform" any more: it stands around the frame, where its connection from "Ride
API" brings it ("Ride API to Billing: Bills rides through"), and the history says "Moved
"Billing" out of "Ride Platform" to the top". On the Overview it is a box of its own, the line one
level up runs "Ride Platform to Billing", and "Invoices" is still inside it. Undo makes it a part
again, redo a box of the Overview. Moved into "Ride Platform" from the Overview it leaves the
Overview (one line is left, "Books rides using") and stands inside the frame of "Ride Platform"
as a part, with its line from "Ride API"; kept over a reload. The views follow as `syncView` says
(`moveInto`, the event `objectMovedInto`): the first view of the box it leaves loses its card,
the first view of the box it goes into (made when it was never opened) places it among the parts,
a view that may no longer show a card (`canShow`) drops it, frames hold only the parts of their
view's box, and an added view keeps what was put on it. Only a box into itself or into a box
inside it is refused (`canMoveInto`). An agent moves boxes with `move_box_into` (J7).

## J122 Change a box's kind, keeping its id, name and lines

Test: `apps/web/e2e/j122-change-a-box-kind.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/EditJourney.swift`

1. Open the app, add the plain boxes "Staff" and "Admin" and connect "Staff" to "Admin"
   ("Repairs bikes using").
2. Press "Change kind…" in "More actions" on "Admin" and look at the list; type "software" and
   press Enter.
3. Change "Staff" to a Person. Open the history. Undo, redo.
4. Open "Admin", add the container "Ride API" (Go), open it, add the component "Trips" and go
   back to "Admin". Change "Ride API" to a Software System. Open the history.
5. Go to the Overview and reload; open "Admin", then "Ride API".

Expected: a box becomes another kind and keeps its ID, name, description, tags, decisions, parts
and lines (#58; the C4 course turns its first sketch of plain boxes into C4 so, without drawing
them again). "Change kind…" in "More actions" of a card (not a sticky note nor a port) opens a list
to type in, "Change the kind of "Admin"": the kinds of Basic and C4, of the open view's notation
and of every library a box of the workspace is from, grouped by library as "Add shape" has them;
no UML here, where UML is not in use. What the box is now is marked ("Box (Basic), now") and
picks nothing. Typed, only "Software System" is left; Enter makes "Admin" one ("Software
system" on its card). "Staff" becomes a person, the line stays ("Staff to Admin: Repairs bikes
using"), and the history says "Changed "Staff" from a box to a person". Undo makes it a plain box
again, still on its line; redo a person. "Ride API" becomes a software system with its part
"Trips"; its technology goes, which a software system has none of, and the history says
"Changed "Ride API" from a container to a software system, without its technology "Go"". Kept
over a reload. What the new kind cannot carry goes: a technology, "external" (people and software
systems only), the instances of a deployment node, a table's columns, UML data its metaclass has
not; where the old kind had nothing the new one wants (a container's technology), it stays empty.
The outline is the kind's. The views follow as `syncView` says (`changeKind`, the event
`objectKindChanged`): a deployment node that is one no more deploys nothing, a container that is
none is deployed nowhere, and a box that is no infrastructure node comes onto the Overview.
Refused only where the model forbids it, with the reason on a card (`kindChangeProblem`): a box
gathered from another workspace, a sticky note or port that would hold parts, a port that stands
in no box. C4's hints may warn about the result; they never refuse it. An agent changes kinds with
`change_box_kind` (J7).

## J123 Far out, a box with parts says so and opens

Test: `apps/web/e2e/j123-far-boxes-open.spec.ts`

1. On a laptop (1440×900) load the example and "Fit to screen".
2. Point at "Analytics", then select it.
3. Double-click the name of "Web Shop", go back; double-click the name of "Recommendations",
   press Escape.
4. "Fit to screen" and press the badge of "Web Shop".
5. In a fresh app add the database "Orders DB", point at it and press "Edit" on it.
6. In a fresh app add "Notes", move it to the top of the canvas, under the title, and point at
   it.
7. On a laptop (1280×720, 1024×768, 1440×900), a tablet and a phone, load the example, "Fit to
   screen" (on a phone the example comes in so) and select "Web Shop"; open "1 line label" or
   "N line labels" in the bar over it, if it has the row.
8. Open "Web Shop" from the bar, fit, and select "Shop API".
9. On a laptop (1280×720, 1024×768), a tablet and a phone, load the example and "Fit to screen"
   (on a phone it comes in so); press the badge of "Web Shop".
10. Steps 7 and 8 on a low laptop (1280×650) too, and look where the bar over the selected card
    stands.
11. On that low laptop, with a mouse, select "Analytics" far out and read the bar's buttons.
12. At 1024×768, on a tablet and on a phone, load the example (with a mouse, a tap) and look at
    the line under the press; "Fit to screen"; open "Web Shop", look, "Fit to screen" (#78).
13. On a tablet and on a phone, load the example, open "Web Shop", "Fit to screen", drag
    "Shop API" into sight and select it (#82).
14. On a phone, load the example and select "Customer", then press Escape; open "Web Shop", "Fit to
    screen", drag "Shop API" into sight, select it, then tap the empty canvas (#83).
15. On a phone, load the example, select "Customer", press "Delete" in the bar and confirm, then
    Undo; select it again and press "Done with Customer" (#83).
16. On a laptop and a tablet, add the software systems "Shop" and
    "Bank" and the box "Plain", give "Bank" a container, and press just beside the corner of each card,
    near and far out.

Expected: zoomed out below 0.9 a box that has parts carries a badge on its bottom edge, near
its left corner: the magnifier in the green of "Has parts", with its dot, 24 px of the screen
down to zoom 0.3 (further out a third of the card, so it never hides the name), clear of the kind's chip, the name and the card's tools ("Open Web Shop, 4
parts"); pressed, it opens the box. A box without parts has none; it opens from its chip, the
bar over it or Enter. What opens it is pressed on its card and on the sign painted there, and no
further beside them, near and far out, and is 24 px of the screen across by itself down to zoom 0.3:
beside them is the canvas, where a view is moved and a frame drawn (step 16). A card's own tools (Edit, Colour, Icons, Copy, More actions) keep 24 px of
the screen out there too; selected, the card's tools wait while the bar over it holds them (J169). A double-click on a
box with parts opens it, wherever on the card; its name and text are written in its form
("Edit"). A double-click on a box without parts writes its name or text as ever. A card's
tools float on a chip of paper over its top edge, with a shadow, so the lines of a shape (a
cylinder's top) do not run through them: from right of its middle on, clear of a person's
figure, a note's pin and the badge of decisions; under the card where the title lies over that
place. Each is 24 px of the screen at the least, and they stay a moment after the pointer leaves
the card, so that it reaches them.
Far out (below 0.7) the labels of a selected card's lines show at 11 px of the screen or more, each
where it lies on no card's name and on no other label shown: where the engine put it, else
beside its own line, else its words without the technology ("Gets suggestions from"). One with
no room there waits, and the bar over the card says it under a folded row ("6 line labels"), the
card at the line's other end first ("To Order Management: Places orders in [HTTPS/JSON]"). No
label shown is cut by the canvas's edge: where a fit shows a part of the diagram (#78), each is
placed in that part.
No badge lies on a letter of its card's name, on any screen: where the name reaches down to the
bottom edge (two lines on a short card, "Order Management"), the badge stands lower, 2 px of the
screen under its last line, still 24 px (#74). So too under the last row of a compartment that
reaches down there (a SysML card's attributes, J141).

The bar over the selected card stands beside it, at most 24 px off: above it, else below, right or
left, as near the middle of that side as it can. It lies over no other card's name and no control
a finger presses; over a line it may lie, and over a line's label where no place clear of the
labels is that near. Where nothing is that near, it stands further off and its first line names
the card, then says what it is ("Shop API · Container: Node.js · …"), on a phone too; where it
has no free place on the canvas (the whole Web Shop on a phone), it stands over a panel (the
toolbar, the key, the zoom buttons) rather than over a card (#73). Where it has none clear of the
cards either (a dense part of a diagram), it docks where it lies on no other card's name, nor on
the card or its tools, over as little of the rest as it can, near the card (#82). On a phone (a
screen narrower than 640 px) it takes the toolbar's row instead, where the toolbar stood and as
large: one line with the card's name and what it is, the count of its waiting line labels
(a screen reader hears "3 line labels"; opened, they stand above that line) and the buttons' signs (Open, Edit, More, Delete and "Done with <card>"; "Icons" and "Connect
to…" in its "More"), each 36 px wide, on no button that shows (the key, the zoom, the status) and
on no card's name the toolbar left in sight. The toolbar gives way to it and comes back where it
stood when the card is let go (Escape, a tap on the empty canvas, "Done with <card>") or deleted;
the bar's Delete does what the quick menu's does (J34): where the card is used elsewhere it asks
first, and Undo brings it back (#83; docked, it lay over the
key and the status, for "Customer" some 260 px off the card). With a mouse its buttons say their words ("Open", "Edit", "Icons",
"Connect to…", "More") however low the screen, and their signs alone only where the bar with
words has no place beside the card but the bar without them has; on a touch screen below 1024 px
wide or 700 px high, their signs alone (#75).

A fit never shows a card's name under 12 px of the screen (#78): at 1024×768 the whole example at
0.36, keeping clear of the key only where a card would land under it and using the free height;
on an upright tablet and on a phone, where the whole does not fit at that zoom, the part that
reads, the people and the boxes with parts ("Customer" and "Web Shop" in view on a phone), no card
cut by the canvas's edge, and the status "The whole diagram does not fit this screen: drag to see
the rest."; inside "Web Shop" too, with its frame. The part keeps clear of the room that status
takes before it shows, so a fit after it shows the same part. On a phone that part uses the free height: where
cards lie below it, the first card stands no more than 40 px under the title, and a card wholly in
the bottom 130 px (the toolbar and the row over it) is covered there rather than cut (#82). The press that loaded the example points at no
line: a line under it says no more than far out a line says unpointed, its words where they have
room (J130), until the pointer moves or presses.

## J124 A new card lands in sight, beside the last one

Test: `apps/web/e2e/j124-new-card-in-sight.spec.ts`; iPad and iPhone (a sticky note beside the card selected, a shape of "+" near it): `apps/apple/DrillgramUITests/FramesJourney.swift`, `AddJourney.swift`

1. On a screen of 1280×720 open the app and add the person "Customer" from "Add shape".
2. Add the software system "Online Shop".
3. Click the empty canvas, select "Customer" and add "Payments".
4. In a fresh app add "Online Shop", open it and add the container "API".
5. In a fresh app add "Customer", move the view until it is far off the canvas, and add "Online Shop".

Expected: a card asked for nowhere in particular (from "Add shape", or by an agent that gives no
place, J7) lands wholly in sight and under none of what floats over the canvas: the title, the
key, the toolbar, the zoom's buttons, the minimap. The first card of a diagram stands in the
middle of the canvas; the next beside the card that is selected, else the one added last,
in its row on the right (320 px from card to card, as the diagram's own places) where that is
free, else at the free place in sight nearest to it. A row stays a row: where its next place is
free but past the edge of the canvas, the view goes to it and the card is ringed for a moment.
Inside a box its first part lands in sight too, the frame around it, and the frame keeps clear
of the boxes around it. Where no place in sight is free, the view goes to the card (J41).

## J125 Undo, redo and Arrange say what they changed

Test: `apps/web/e2e/j125-say-what-changed.spec.ts`

1. Open the app, add the person "Customer" and the software system "Online Shop", and connect
   "Customer" to "Online Shop" with "Shops in".
2. Press "Undo", then "Redo".
3. Press "Arrange", then "Undo" in the note that says so.
4. Let 6 seconds pass.
5. Press "Arrange", let 6 seconds pass, and press "Arrange" again.

Expected: a change that undo, redo or Arrange makes is said in words, not only seen: a note floats
over the canvas below Undo and Redo (`role="status"`, read out by a screen reader) in the
history's own sentence (J31). Step 2 says 'Undid: Connected "Customer" to "Online Shop": Shops
in', then 'Redid: Connected "Customer" to "Online Shop": Shops in'. Arrange says "Arranged 2 cards" and
offers "Undo", which takes the arrangement back and says "Undid: Arranged the diagram". The note
takes no focus: the keyboard stays on the button that was pressed. It is grey like any tool over
the canvas, and goes by itself after 5 seconds. In step 5 the second press moves no card, and
says "Already arranged: every card is in place", with nothing to undo.

## J126 Arrange lays out people like every other box

Test: `apps/web/e2e/j126-people-like-other-boxes.spec.ts`

1. Open the app and press "Load an example".
2. Press "Arrange".
3. Undo.

Expected: after step 2 the layout engine has placed the people as it places every other box
(J32), next to what they use, not in a row of their own: each person stands next to a box it is
connected to, no further from it than a card is high (the gap two connected boxes keep, or a
label above the other), or than the label of their line is wide where they stand side by side.
Step 3 puts every card back where it was: Arrange is one change.

## J127 The form of a new box asks in C4's order

Test: `apps/web/e2e/j127-box-form-order.spec.ts`

1. Open the app and pick a container from "Add shape". Type "API", press Tab, type "Serves the
   shop", press Tab, type "Go" and press Enter.
2. Pick a software system, type "Shop" and press Tab until the cursor has left the form; press
   Escape.
3. Pick a container again and type "Cache"; draw a line from "API" to "Shop".

Expected: the fields come as C4 writes a box: its title, what it does, then its technology (and
"External" where it applies), each with its name over it in small letters, not only in the
field while it is empty. The shape, and what it is in UML where UML is in use, wait under
"Style", as on a line's form, so a Tab from the title never lands in a list that takes the next
letters: "API" is a rectangle that says "Serves the shop" and "Go". The description's
formatting buttons show only while the cursor is in it. The title stays "Title": iOS Safari
offers a contact for any field called "Name". Escape closes the form wherever the cursor is,
unless a field that takes Escape itself has it. The form lies over no card: where it would, the
view moves up until the cards are clear of it, and back when the form closes. Drawing a line
closes the form of a new box (nothing was added): one form at a time. A line's form has its fields' names over them too,
and its "UML relationship" says "UML kind: none" for none.

## J128 Hints wait until a card is done, and C4's only in C4

Test: `apps/web/e2e/j128-hints-wait.spec.ts`

1. Open the app and add the software system "Shop" with no description.
2. Pick "C4 diagram" under "Notation"; add the software system "Payments" with no description and
   look at the count at once; wait a few seconds.
3. Give "Shop" the description "Sells books" in its form; then take it out again.
4. Connect "Shop" to "Payments" and look at the count while the line's form is open; press Escape.

Expected: in "Any shapes" C4's shapes get no hints and the header has no count: C4's rules run
only on views drawn in C4. Picking C4 brings Shop's hint, as it was there before. A new card's
hint waits until its form has closed and a few quiet seconds have passed (2 s): right after
"Add" the count still says one; then "2 hints". The description clears Shop's hint at once;
taken out, the hint comes back after the same wait. A line's hint waits while its form is open,
and the moment after. A hint already shown stays where it is.

## J129 The top bar names its buttons

Test: `apps/web/e2e/j129-top-bar.spec.ts`

1. Open the app, add a box and press "More" in the top bar. Press "Lock" there, then again.
2. On a screen 1440 px wide look at "Arrange"; then at 820 px wide (a tablet in portrait) look at
   the workspace's name and press "More", then "Decisions".

Expected: "More" holds what is used less: "Lock" (ticked while locked), "Display" with the six
themes (J178) and, without a server, "About this site"; the top bar has no buttons of their own for them. Locked
from there, the toolbar says so; unlocked from there, it no longer does. 1440 px wide, "Arrange"
says its name beside its sign. The workspace's name stays readable at any width, shortened
when long, never only a sign. "Decisions" stands beside History and Comments on a wide screen;
below 1024 px it is in "More", and opens the decisions from there.

## J130 Far out, the lines say what they mean

Test: `apps/web/e2e/j130-far-lines-say.spec.ts`

1. On a laptop (1440×900, 1024×768), a tablet and a phone, load the bookshop example and "Fit to
   screen" (on a phone it comes in whole); then open "Web Shop" from its badge and fit again.
2. On the laptop of 1440×900, fitted (at about 0.53), delete "Ad Network"; move the pointer off the
   canvas.
3. In a fresh app on that laptop, fitted, point at the line "Gets tax amounts from".
4. Export the example as a viewer's file and open it in the viewer at 1440×900, at 1024×768 and on a tablet;
   "Fit to screen", drag the view a little, press the label "Picks and packs orders with", then
   Escape; choose a line whose label waits with the keyboard; open "Web Shop" from its badge and fit again.

Expected: far out (between about 0.3 and 0.7) the lines say what they mean without being pointed
at one by one (#77): each label says its words without the technology, at 10 px of the screen or
more, wherever it has room beside its own line (J9's rule, `canvas/farLabels.ts`); more than a
third of the lines do (at 1440×900 all 27 of the overview, 10 of the Web Shop's 12; at 1280×720
21; at 1024×768, fitted at 0.36, 20 and the Web Shop's 9; on an upright tablet 19 in the part its
fit shows; on a phone 2). One without room waits as before. Every
label shown lies inside the canvas, on no card's name, no other label and no badge of a box with
parts, its ground at most 4 px of the screen off its line, and under no panel over the canvas (the
key, the zoom buttons, the status, the toolbar). Where a fit shows only a part of the diagram (an
upright tablet, a phone, #78), the labels go inside that part and some of them show; a label
beyond it waits, and shows once a drag brings its place into sight. Further out (zoomed out past
0.3) the labels wait: drawn at 10 px they would be larger than the cards' names; nothing shows
there that lies on a name, a tap on the example's button too (a browser keeps the pointer's hover
where a finger tapped).

The labels shown do not depend on one another as a whole (#79): after "Ad Network" is deleted the
same labels show as before, but its own, and each still at its line. A fit shows the cards and
frames whole, the far labels within the air it leaves round them: the fit does not change with
which labels have room.

Pointed at with a mouse, a line says its whole label, technology too ("Gets tax amounts from
[HTTPS/JSON]"), at 11 px of the screen or more, beside its line and clear of every card and name
(it lay under "Order Management", F11), on the other labels only where it has no other room.
Chosen, a line does the same. A selected card's labels come first (#69, J123): a label of another
line in their way waits while the card is selected; the others stay where they are.

In step 4 the viewer says of it what the editor does: every card's name 12 px of the screen or more, the labels
by the same rules. The canvas places its labels once for each step of the zoom, for
all of the diagram: dragging moves none of them, and one at the edge is cut there as a card is, until the
next fit. A label is pressed where it is painted and selects its line; a line whose label waits says it, all of
it, once it is chosen.

## J131 Arrange can put short lines first

Test: `apps/web/e2e/j131-short-lines-first.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/ChangesJourney.swift`

1. Open the app and import a C4 context diagram: "Web App" uses "Catalog", "Orders", "Accounts",
   "Sign In" and "Reports"; "Catalog" uses "Search", "Orders" uses "Payments" and "Accounts" uses
   "Sign In".
2. Press "Arrange".
3. Tick "Arrange for short lines" in the menu "More" and press "Arrange" again.
4. Reload the page.

Expected: after step 2 the layout engine lays the diagram out as TALA does (J32): the systems in
levels, with long lines between them, which finishing the drawing card by card does not undo.
After step 3 it keeps the drawing with the shortest lines instead, of TALA's and five without
levels and rows of alike cards: all lines together are at most four fifths as long as after step 2, and
no two cards closer than 20 px. After step 4 "Arrange for short lines" is still ticked: the choice is
kept in this browser. An agent can ask for it too (`arrange_diagram` with `shortPaths`, J7);
without it, the agent's Arrange follows the tick.

## J132 A home for one's workspaces

Test: `apps/web/e2e/j132-home.spec.ts`. Also on the projects `phone` and `browser-only`. iPad and iPhone (steps 1 to 3, Home under More; Favourites a section of Home): `apps/apple/DrillgramUITests/HomeJourney.swift`

1. Open the app's own address: Home. Make two workspaces, "Harbour map" and "Tram network", with
   "New workspace" in the sidebar, each time back to Home from the editor's top bar.
2. Open "Harbour map" from "Recent" and go back to Home.
3. Star "Tram network" on its row, then open "Favourites".
4. Open "Browse", sort by name, then by when they were made; show them as a grid and reload.
5. Open "Search" and type "tram"; then "zzz". On Home type "harb" into its field and open what it
   found.

Also: star the open workspace in the editor's workspace menu ("Favourite"), see its star on Home,
and take it back on the row in "Favourites". With a server: a list that waits for the server;
another user, who sees only their own workspaces until one is shared with them; a new user in a
browser that never saw the tour.

Expected: `/` is Home, a page with a sidebar beside it: the app's name, "New workspace", then Home,
Favourites, Browse and Search, and at its foot the account (with a server) or "About this site"
(without one). On a phone the sidebar folds to a button "Menu". Home has a field "Search
workspaces", "Start something new" (a blank workspace and the examples of J90, as a grid of
tiles: J160), "Courses" (each course with its progress: J159) and "Recent": each workspace with its name, when it was last opened ("Opened
just now", "Not opened yet" for one never opened), with a server its owner ("Owner: You"), and a
star. The one opened last comes first; those never opened come after, the newest first. A new
workspace is open in the editor at once, and the editor's top bar leads back to Home ("Home").
A star is pressed at once and busy while it is kept; the starred workspaces are the
"Favourites", and an empty list there says how one gets there. "Browse" lists every workspace one
may open, sorted by when it was last opened, by name or by when it was made (the newest first),
filtered by owner with a server, as a list or a grid, which the browser keeps. "Search" has the
cursor in its field and finds workspaces by any part of their name as one types, in any case;
when none matches it says so. Opening a row opens the workspace (`/w/<id>`). With a server, when
and whether a workspace was opened or starred is the user's own, on the server: another user does
not see the first one's workspaces, and one shared with them shows who owns it and can be
filtered by owner. While the list loads, the page says so ("Loading your workspaces") and is busy.
A new user lands on Home, their first workspace offered under "Recent"; one press opens
it, and there the tour welcomes them (J63).

## J133 Spaces: a team's workspaces under one name

Test: `apps/web/e2e/j133-spaces.spec.ts`. With a server only (#85): the app without one has no
Spaces.

1. Ada presses "New space" in the sidebar and calls it "Platform". On its page she adds Ben as a
   viewer, and makes a workspace "Checkout" there with "New workspace".
2. Ben opens Home, then the space "Platform" from "Your spaces" in his sidebar, and opens
   "Checkout".
3. Ada makes Ben an editor of the space. Ben adds a card.
4. Ada moves her own "My workspace" into the space from a row of Browse, and filters Browse by
   space.
5. Ada takes Ben out of the space. Ben opens the address of "Checkout" again.

Expected: a space has a name and members, each an owner, an editor or a viewer; who makes it is its
owner. The sidebar lists "Your spaces" (the first five, then "Show all") with a button "New
space". The space's page lists its workspaces as Browse does, and its members, whom its owner adds
by name or address, gives another role or takes out. A workspace made on a space's page is in the
space. A member of the space may open each workspace in it with their role in the space, unless the
workspace gives them more as a member of its own; the space never lowers a role. So Ben, a viewer,
sees "Checkout" on Home and on the space's page and opens it read-only ("View only"); made an
editor, he may change it, at once. The owner of a workspace moves it into a space or out of one
("Move to space…" in the workspace menu and on a row of Browse). Browse has a filter "Space" and its
list a column "Space". Taken out of the space, Ben loses its workspaces at once (the open one shows
him out); the address of one says there is no such workspace (404), as for anybody who is neither a
member of it nor of its space. The owner of a space renames it and deletes it; its workspaces stay,
in no space, and the dialog says so.

## J134 Work together by account

Test: `apps/web/e2e/j134-live-by-account.spec.ts`. With a server only (#86): the app without one
shares by a link (J19).

1. Ada opens the app, presses "Share" in the File menu, adds Ben by his e-mail address as an
   editor and Cleo as a viewer.
2. Ben and Cleo, each in a browser of their own and signed in, open the address of the
   workspace.
3. Ada adds a software system "Online Shop". Ben renames it to "Web Shop".
4. Ada closes her tab. Ben adds a person "Customer".
5. Cleo looks for a way to change the diagram, and sends a change to the server by hand.

Also (the selection of the others): Ada adds "Web Shop" and "Billing"; Ben and Cleo open the
workspace. Ben selects "Web Shop", then "Billing", then nothing. Cleo selects "Web Shop". Ben
selects "Billing" and closes his tab.

Also (at the same moment): Ben adds "Billing" and Ada, who sees it at once, adds "Mail"; Ben's
request reaches the server just before hers, and the room's word on his comes to her only while
she reads the log.

Also (no longer an editor): Ada makes Ben a viewer; before he hears of it he adds "Mail", and the
network fails once as his browser takes it back.

Also (the room lost and found): Ada's connection to the room is closed, as when the server starts
anew; Ben adds "Billing" before it is open again. The same with Ben's connection, while Ada makes him a
viewer, and once more while she makes him an editor. And once while she takes him out of the workspace.

Expected: "Share" is the workspace's members, each with their role, and no link of a session
(its owner may give out a view or invite link, J137). Nobody is asked
a name and nobody starts anything: who has the workspace open is in it with the others, at once,
each by the name of their account in the top bar ("Ada (you)", "Ben", "Cleo"), whatever a
browser says of itself. The page says once that the others see one's name and can see one's IP
address. Each change shows in the other browsers without a reload. When Ada's tab is gone, Ben
and Cleo go on: two people each, Ben's change shows to Cleo, and it is in the server's log as
Ben's. Cleo's editor has no tools to change anything (it says she can only look), and the server
refuses what she writes (403). Behind it (`docs/agents`, `context/architecture.md`, "Working
together"): the server's room of the workspace lets in only its members, says who each one is,
and passes on the handshake of two browsers saying from whom; the browsers then talk directly,
at most 7 each, and through the server past that or when they find no direct way.

What another person has selected is marked on the card for everybody else, in that person's
colour (the one the server gave them, as their dot in the top bar) and with their name on it; a
screen reader hears "Selected by Ben: Web Shop". The mark moves with their selection, goes when
they select nothing or leave, and is only on the diagram they have open. Nobody sees their own
selection marked twice. A viewer's selection is shown too: selecting changes nothing. A selection
is no change of the workspace: no entry in the log, nothing to undo, no tool of an agent.

Of two changes made at the same moment both stay, once each, in both browsers and on the server,
and nobody is told of a conflict. Ben's change as a viewer goes from his diagram, a card names it and says
that it was taken back, and nothing waits to be written any more. "Billing" shows to Ada as soon as she is
in the room again, without a reload and without another change of anybody. Ben's editor is the one of his
new role as soon as he is, with no tools to change anything and then with them. Taken out, he is shown
out to Home as soon as his browser is at the door of the room, and told that he is no member any more.

## J135 The workspace as Markdown for an LLM

Test: `apps/web/e2e/j135-llm-export.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/ShareJourney.swift`

1. Open the app, add a person "Customer" and a software system "Online Shop" described "Sells
   books online", connect "Customer" to "Online Shop" with "Places orders in"; tag "Online Shop"
   with "Team A" of the group "Ownership"; open "Online Shop" and add the container "Web App".
2. Export it for an LLM (File menu, "Export", then "LLM").
3. Export it for the viewer, open it there and export it for an LLM again.

Expected: the file is Markdown named after the workspace (`my-workspace.md`), with the whole
workspace whatever diagram is open: each box once with its kind, id and description, a part
inside the box it is a part of ("Web App" under "Online Shop"), its tags; the relationships by
the names of their ends; each diagram with the boxes it shows; each tag group with what is
tagged. No positions or sizes. The viewer gives the same text. An agent gets it from
`export_diagram` as `markdown` (J7).

## J136 A frame's name far out

Test: `apps/web/e2e/j136-frame-names-far-out.spec.ts`

1. Open the app, add the software systems "Online Shop" and "Warehouse", move "Warehouse" well
   away (to the right; on a tablet, down) and connect them ("Sends orders to").
2. Group "Online Shop" as "web", what it is "VM"; group "Warehouse" as
   "vpc" in the style "VPC".
3. Zoom out one step at a time, below 0.4. Press the name "web".
4. Zoom in again, to 1 or more.

Expected: zoomed out, a frame's name grows with the zoom, as a card's name does (J9): 12 px of
the screen at the least, in steps of 2 px of the diagram, up to 34 (a card's name at its largest,
so down to about 0.35; further out it stays at 34). What the frame is ("[VM]")
grows with it, under it, and so does a cloud's icon. It grows about the frame's top left
while the room above the frame's cards holds it, then up past the frame's line, which runs
behind it; never onto a card of the frame. Grown, it lies on nothing: no card, no other frame's
name or line, no line or line's label (labels drawn larger keep off it, `canvas/farLabels.ts`),
and it stays inside the frame's width, clear of the ×. Where the next step up would lie on
something, it stops at the step before (`canvas/frameNames.ts` `groupNameAt`); where no step
fits, it stays at its own size. Grown, it is pressed as ever: a press selects the frame's cards.
Near in again, it is as it was.

## J137 Share by a link

Test: `apps/web/e2e/j137-share-by-link.spec.ts`. With a server only: the app without one shares
by the link of a session (J19).

1. Ada opens the app and adds a software system "Online Shop". Under File, "Share", she presses
   "Create view link", picks "Editor" as the invite role and presses "Create invite link".
2. Ben, signed in and no member, opens the view link. Cleo opens the invite link and adds a person
   "Customer".
3. Ada opens "Share" again, and turns the view link off. Ben opens the view link again.
4. Ada makes a new invite link. Dan opens the old one.

Also: Ben is signed out when he opens an invite link; he signs in and lands in the workspace.

Expected: "Share" shows its owner, under the members, a view link and an invite link, each with a
button to make it, then the link in a field with "Copy", "New" and "Turn off"; the invite link has
a role, editor or viewer (never owner), picked before it is made and changed later for who opens it
from then on. A link is `/join/<token>`; it opens the workspace for whoever is signed in (signed
out, the sign-in comes first and leads on to it). The view link lets Ben look ("View only"),
without making him a member: he is in no list of members, but the workspace is in his Home while
the link is on. The invite link makes Cleo a member with the link's role at once; a member who has
more keeps it. A link stays until its owner turns it off or makes a new one: then it leads Home,
with a card "This link does not work any more", and who came by the old view link is shown out of
the workspace at once. Who came by an invite link stays a member. Only an owner sees and changes
the links.

## J138 Signed in again at the front door

Test: `apps/web/e2e/j138-front-door.spec.ts`. With a server only, in Chromium (the browser's copy
of the app, its service worker, is in it): a site that signs people in before they reach Drillgram,
a proxy in front (Envoy with SSO, oauth2-proxy). Its sign-in runs out on its own, by the hour.

1. Open Drillgram through the front door: it sends the browser to the sign-in of its SSO, on
   another site, and back. Open the workspace. The browser keeps its copy of the app.
2. The front door's sign-in runs out. Open the link to the workspace again.
3. It runs out again while the workspace is open. Add a software system "Online Shop". Load the
   page again.
4. It runs out again. Go Home by the top bar. Press "Sign in again".

Also: with the workspace open the server does not answer; add "Online Shop" and "Billing". It answers again,
but the sign-in ran out meanwhile; the same once more. A minute later add "Mail"; then sign in in another tab. It runs out
again: add "Customer" and "Clerk", and a minute later press "Sign in again" on the card.

Expected: a page of the app is asked of the site first, its copy in the browser only answers when
there is no network: the link passes the front door, which signs in again, and the workspace opens
(never "The server does not answer", which only a load past the copy, Ctrl+Shift+R, mended). A
request of the app that the front door sends to its sign-in is a sign-in that ran out, not a server
that does not answer: in the editor a card says "Your sign-in has run out" and that the change is
kept in this browser; loading the page signs in again and writes it, "Online Shop" is there. The card
stays, through further changes too, until they are written, and "Sign in again" on it loads the page.
There is one card at a time, for what keeps the changes from being written now: the server, then the
sign-in, or the other way round. Signed in again in another tab, the page writes them by itself and the card goes. Home
says "Your sign-in has run out" with "Sign in again", which loads the page through the front door:
Home lists the workspaces again.

## J139 The history says who

Test: `apps/web/e2e/j139-history-says-who.spec.ts`. With a server only (#87): the app without one
has no accounts, and its history names nobody.

1. Ada opens the app and adds Ben as an editor of the workspace ("Share" in the File menu).
2. Ada adds a software system "Online Shop" and opens the history.
3. Ben opens the workspace in a browser of his own and adds a person "Customer"; he opens the
   history too.
4. Ada reloads the page and opens the history.

Expected: each change in the history has the name of the account that made it under it ("Ada",
"Ben"; a screen reader hears "by Ada"), the name of the account or, without one, its e-mail
address, as in the top bar (J134). Ada's own change names her at once, before the server has it;
Ben's names him in Ada's history as soon as it shows there. After the reload the names are the
server's: it keeps who wrote each entry of the log and names them as they are called now, whatever
an entry says of itself; a change whose user is gone names nobody. An agent's change (J7) is
"Agent: …" and names the person whose tab it worked in; `read_history` gives the name as `by`.

## J140 A SysML general view

Test: `apps/web/e2e/j140-sysml-general-view.spec.ts`

1. Open the app, press "Notation" beside the tabs: SysML's choice waits under "SysML…". Pick
   "SysML general view". Open "Add shape".
2. From the library "SysML" add the part def "Vehicle" with the attribute `mass : Real`, and the
   part def "Engine".
3. Open "Vehicle". Add the part "engine" typed by "Engine", and the port "fuel" typed by
   "FuelPort". Go back to the Overview.
4. Add the part def "SportsCar". Connect "SportsCar" to "Vehicle" and pick "Specialization" under
   "SysML relationship" in the form of the line.
5. Reload. Export the view as SVG and as PNG. Open "Vehicle" again, export it as SVG, and go back.
6. Press "Change kind…" in "More actions" on "Vehicle" and pick "Item def" of the library "SysML".
   Open the history.
7. Add the empty view "Context", pick "C4 diagram", open "Add shape"; add the person "Customer" and
   open its form.

Expected: SysML v2, based on OMG SysML 2.0, is a typed layer of its own beside UML
(docs/agents/sysml.md): a box with `sysml` data, a line with `sysml` data, whatever its kind. The
notation opens "Add shape" on the library "SysML" (part def, part, port def, port, attribute def,
item def, item, package; then, since J143, connection, interface and flow def; then the requirement
def, requirement, constraint def and constraint of J144); a box opened from it starts in the same
notation. A definition is drawn
with square corners, a usage with rounded ones, each with its keyword in guillemets over its name
(«part def», «part»); a usage's title says its type (`engine : Engine`). Attributes and ports are
rows of the form, as SysML writes them, listed on the card in the compartments "attributes" and
"ports". A package is a folder. A port usage inside its owner is a small square on the owner's
border, its name and type beside it, and comes onto every view its owner is on. A
specialization has a hollow triangle at the general end; a feature typing the same with two dots,
a redefinition with a bar, a subsetting a hollow triangle, a dependency is dashed with an open
arrow, and a part owned by a definition not drawn around it a filled diamond at its owner. The key
lists "Definition: square corners" and each kind of SysML relationship there is. All is kept over a
reload. The SVG draws what the canvas draws: "Vehicle" and "SportsCar" with square corners and
«part def» over their names, Vehicle's compartment "attributes" with `mass : Real`, the port
`fuel : FuelPort` a square on the border, the specialization's hollow triangle; inside "Vehicle"
the part `engine : Engine` rounded under «part»; the PNG is that drawing painted. "Change kind…"
lists the library "SysML", "Part def (SysML)" marked as what Vehicle is now; as an item def it is
«item def» and keeps its attribute, which an item def has too (a part def's ports would go), its
line stays, and the history says "Changed "Vehicle" from a SysML part definition to a SysML item
definition". Once the workspace uses SysML, its choice in the notation picker is unfolded. On a
plain C4 view neither "UML" nor "SysML" is a tab of "Add shape", and a box's form says nothing of
SysML.

## J141 SysML v2 text imported

Test: `apps/web/e2e/j141-sysml-import.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/SysmlImportJourney.swift`

1. Open the app. Under File, "Import", "SysML v2", open a `.sysml` file that does not read (line 3
   has no type after its colon) and press "Import diagram".
2. Do the same with a file of two packages, "Vehicles" and "Power": part defs with attributes, a
   part def "Vehicle" with the port `fuel : FuelPort` and the part `engine : Engine`, a part def
   "SportsCar" that specializes "Vehicle", a port def, and a calc def "Drive".
3. Open "Vehicles", then "Vehicle"; go back to the Overview and open "Power".
4. Go back to the Overview and press Undo.
5. Paste the same text into the import dialog of "Mermaid" and import it.
6. In a new workspace, import the file with a layout annotation (a package `DiagramLayouts` that
   places "Power" left of "Vehicles", and "Engine" above and left of "Vehicle").

Expected: SysML v2 text, based on OMG SysML 2.0 (docs/agents/sysml.md), is read off the main
thread. The broken file keeps the dialog open: its error stands at the field, with its line and
column ("Line 3, column 19"), the text stays as it was, and nothing comes in (no error card: J153).
Escape closes the dialog. The file comes onto the open view as one change, which
becomes a SysML general view: each package a folder, apart from each other; inside a package
(a SysML general view too) its definitions, arranged by the layout engine, none on another, with
their keywords («part def», «port def»), the attributes in the compartment "attributes", the port
`fuel : FuelPort` a small square on Vehicle's border, a hollow triangle at Vehicle for the
specialization; inside "Vehicle" the part `engine : Engine` in its frame. The calc def is no
box: what the general view does not draw is kept as its text on its owner, for the export. One
Undo takes all of it back. SysML v2 text pasted where another format was chosen is read as SysML
v2. With a layout annotation each box is where the file has it, and the layout's package is no box;
those it places nowhere are arranged beside them, on no other card.

In a fresh app, import a package "Office" with a part def "Laptop" of four attributes and five
ports, beside a part def "Desk" with one port, and open "Office". Expected: Laptop's ports stand
on its left and right sides, below its name; each port's name stands outside the card, clear of
the other names and of the other cards; every row of "attributes" is whole in the card, under
neither the open button nor a port.

In a fresh app on a line so slow that the layout engine's file is still on its way, import six part
defs, four of them specializing one another, before it is there; let the file come, then press
"Arrange". Expected: "Import model" spins until the engine is there, and nothing comes in before;
the cards are then laid out by the engine, in no grid, and "Arrange" says that every card is in
place already. Where the file does not come at all the cards come in as a grid.

In a fresh app, import a package "Hubs" with a part def "Hub" alone in it: six attributes, two
ports of long names and a part, and open "Hubs"; zoom out past 0.6 (a test of its own). Expected:
the package's frame goes round the names of Hub's ports, outside the card on both its sides; far
out the badge "has parts" stands under the last row of "attributes", on none of them.

In a fresh app, import a part "Vehicle" with a part "Engine" and in it "Front Wheel", beside a part
"wheel" `:> $::wheel::Power` with the part "Power" `:> Engine::'Front Wheel'`, a part "rim"
`:> Hubs::Hub, 'Front Wheel'` and a part "trailer" `: Lib::Trailer` with a part "axle"
`:> 'Front Wheel'`. Expected: the boxes come in, and "Imported from SysML v2" says in a line each
that wheel::Power refers to Engine::'Front Wheel' and rim to 'Front Wheel', which could not be
found, and that the line was left out. Of `Hubs::Hub`, which the file does not have, it says
nothing, nor of axle: Lib::Trailer may have a front wheel. Where every name finds its box no dialog
is left open.

## J142 SysML v2 text exported

Test: `apps/web/e2e/j142-sysml-export.spec.ts`

1. Open the app.
2. Pick "SysML general view" under "Notation". From the library "SysML" add the part def "Vehicle"
   with the attribute `mass : Real` and the part def "Engine"; open "Vehicle", add the part
   "engine" typed by "Engine" and go back to the Overview; add the part def "SportsCar" and connect
   it to "Vehicle" as a "Specialization".
3. Under File, "Export", pick "SysML v2".
4. In a new workspace, import that file (File, Import, SysML v2). Open "Vehicle" and go back. Export
   it as SysML v2 again.
5. In the form of "Vehicle", change the attribute to `weight : Real` and save. Export it as SysML v2.
6. In a new workspace, import a file of the packages "Vehicles" (the part def "Vehicle" with the part
   `engine : Engine`, the part def "Engine") and "Power" (the part def "Battery"). Open "Vehicles"
   and move "Engine" into "Power" ("Move into…").
7. Colour "Vehicle" blue; in its form give it the short name "V1" and the port `charge : ChargePort`
   in "ports", and save. Go back to the Overview and export it as SysML v2.
8. In a new workspace, import that file. Open "Vehicles", then "Power"; go back to the Overview and
   export it again.
9. In a new workspace, import a file of the package "Plant": the part defs "Vehicle", "Base",
   "Engine" (the port `fuelIn`), "Tank" (the port `fuelOut`), "Chassis", the package "Kinds", the
   part def "Car" (`:> Vehicle`, with the part `engine : Engine`) and the part def "Rig" (the parts
   `car : Car` and `tank : Tank`, `connect tank.fuelOut to car.engine.fuelIn;`, the attribute
   `load = car.engine`). Open "Plant", then "Car", move "engine" into "Chassis" and open the hints.
10. Back in "Plant", move "Vehicle" into "Kinds" and connect "Car" to "Base" as a "Specialization".
11. Open "Rig"; under "Notation" switch on "Draw Plant around it". Go back to the Overview and export
    it as SysML v2.
12. In a new workspace, import that file. Open "Plant", then "Rig"; go back to the Overview and export
    it again.

Expected: "Export" offers "SysML v2" where the workspace uses SysML (as J117 for UML; an empty
workspace has nothing to export). The file `overview.sysml` is SysML v2 text, based on OMG SysML 2.0 (docs/agents/sysml.md): `part def Vehicle`
with `attribute mass : Real;` and `part engine : Engine;` inside it, `part def SportsCar :> Vehicle;`,
and at its end one package `DiagramLayouts` that says where each view draws its boxes. Imported, the
same boxes come with the same line and the same places, `engine : Engine` inside "Vehicle". Exported
again unedited, the file is the same, byte for byte. After the rename only the attribute's line
differs: `attribute weight : Real;` for `attribute mass : Real;`.
The names of the text follow what moved: `part engine : Power::Engine;` finds Engine in "Power", where
it now stands at the end; `part def <V1> Vehicle` has its short name, `port charge : ChargePort;` is
a member of Vehicle, and the package `DiagramLayouts` keeps its colour and that the port is a row of
"ports". Imported again, Vehicle is blue, lists `charge : ChargePort` in "ports" with no port on its
border, Engine stands in "Power", and the file exported unedited is the same.
A hint on the connection says that `car.engine.fuelIn` no longer reaches "engine", which moved to
"Chassis", and that SysML v2 text cuts the end to `car`. Every name of the text still finds an
element, and the text stays valid SysML: the connection's end is `car`, where its line is drawn,
and so is `attribute load = car;`, the engine no longer a feature of the car; Car, which lost its
only member, is `part def Car :> Kinds::Vehicle, Base;` again, the header written anew. The layout of Rig's view keeps `enclosing = true;`; imported
again, Plant is drawn around Rig's view, its switch is on, and the file exported unedited is the same.

## J143 A SysML interconnection view

Test: `apps/web/e2e/j143-sysml-interconnection.spec.ts`

1. Open the app, press "Notation" beside the tabs and pick "SysML interconnection view" under
   "SysML…". Under File, "Import", "SysML v2", open a `.sysml` file of a vehicle: a part def
   "Vehicle" with the parts "tank" (port `out fuelOut : FuelPort`), "powertrain" (port
   `in fuelIn : ~FuelPort`, with the parts "engine" and "transmission" and their ports inside it)
   and "wheels"; an interface `interface : FuelLine connect tank.fuelOut to powertrain.fuelIn`, the
   powertrain's port bound to the engine's, the engine connected to the transmission, the
   transmission's output connected to the wheels two levels up
   (`connect powertrain.transmission.output to wheels.hub`), and fuel flowing from the tank to the
   engine (`flow of Fuel from tank.fuelOut to powertrain.engine.inlet`).
2. Open "VehicleModel", then "Vehicle", then "powertrain"; look at the lines and the key.
3. Go back to the Overview and export it as SysML v2.
4. Open "VehicleModel", connect "Vehicle" to "FuelLine" and pick "Connection" under "SysML
   relationship"; open the hints; undo.
5. Open "Vehicle", then "powertrain"; open the flow "of Fuel" (Tab to it, Enter), open "Style", type the item
   `Water`, press Enter; open the hints; undo.
6. Open the flow "of Fuel" again, open "Style", type the item
   `fuel : Fuel` and the target chain `powertrain.engine.inlet.fuel`, press Enter. Go back to the
   Overview and export it as SysML v2 again.

Expected: SysML v2's interconnection view, based on OMG SysML 2.0 (docs/agents/sysml.md): the views
inside the imported boxes are interconnection views too. The interface def is «interface def» with
its ends as ports on its border. Inside "Vehicle" its parts stand with their ports on their borders,
each port's direction an arrow in its square and its conjugated type `fuelIn : ~FuelPort`; the
interface runs from the tank's port to the powertrain's, "«interface» : FuelLine", and the lines
that run on into the powertrain come to its card. Inside "powertrain" the binding "=" runs from its
port on the frame to the engine's inlet, a connection from the engine's shaft to the
transmission's input; and, two levels down from where they are written, the transmission's output
is connected to the wheels' hub, and the flow "of Fuel" runs from the tank's port, around the frame,
to the engine's inlet with an arrow at the inlet. The key lists the interface, the binding, the flow
and the port's direction. Exported unedited, the file is the one imported, byte for byte: every
feature chain as it came in. A connection between two definitions is drawn, never refused, with a
hint on each end ("… starts at Part def 'Vehicle', which is no feature of its context"); undone,
no hint is left. An item the model does not have is drawn too, "of Water", with a hint on the line
("… carries 'Water', which is not found …"); undone, none is left. The flow's form shows its item "Fuel" and the chains of its ends as they came in
(`tank.fuelOut`, `powertrain.engine.inlet`); edited, the line says "of fuel : Fuel" at once, and the
export writes the flow anew in "Vehicle", `flow of fuel : Fuel from tank.fuelOut to
powertrain.engine.inlet.fuel;`, the chain going on into the port's type.

### A connection of three ends, and one that carries a flow

1. Under File, "Import", "SysML v2", open a `.sysml` file of a rig: a part def "Rig" with the
   parts "tank", "engine" and "cooler", each with a port, one connection of three ends,
   `connection circuit : Circuit connect (tank.fuelOut, engine.fuelIn, cooler.coolant)`, and a
   connection "feed" from the tank's port to the engine's whose body has `flow of Fuel from
   source.self to target.self;` and `message of Ping from target to source;` (its own ends, as
   SysML 2.0 names them).
2. Open "Plant", then "Rig"; look at the connection and the key.
3. Go back to the Overview and export it as SysML v2.
4. Open "Plant", then "Rig"; reach the line from "circuit" to "coolant" with Tab, press Enter and
   "Delete relationship".
5. Reach the line "feed" with Tab, press Enter and open "Style": under the flows it carries, type
   the item `Diesel` into flow 1, press "Remove flow 2", press "Add flow" and type `Oil`, press
   Enter. Export again.

Expected: the connection is a small diamond, "circuit : Circuit" below it, with nothing inside it
to open, and a line from it to each of the three ports; the key says "N-ary connection: a diamond,
a line to each of its ends". The line "feed" says "feed; flow of Fuel; message of Ping", with a
small arrow toward the engine and one back toward the tank; the key says "Flow on a connection: its
item on the line, a small arrow the way it flows". Exported unedited, the file is the one imported,
byte for byte. With
the cooler's end taken off, the export writes the connection anew in its place with the two ends
left: `connection circuit : Circuit connect (tank.fuelOut, engine.fuelIn);`. The form of "feed"
shows a row for each flow it carries, the fuel a flow "Fuel" from source to target, the ping a
message from target to source; a flow added takes the cursor in its item. Saved, the line says
"feed; flow of Diesel; flow of Oil" at once, with two small arrows, and the export writes only what
changed, where it stood: `flow of Diesel from source.self to target.self;` in the fuel's place, the
message gone, `flow of Oil from source.self to target.self;` after it, the line's header as it was.

### A connection of three named ends that carries fuel

1. Import a rig whose connection of three ends names two of them and counts one, `connection
   circuit[1] connect ([1] supply ::> tank.fuelOut, demand ::> engine.fuelIn, cooler.coolant)`,
   its body carrying `flow of Fuel from supply.self to demand.self;`.
2. Open "Plant", then "Rig"; look at the diamond and its lines. Export it as SysML v2.
3. Open the diamond's form ("Edit") and press "Save" with nothing typed. Export again.
4. Open the line to the tank's port (Tab, Enter), open "Style", type `0..1` as its end
   multiplicity, press Enter. Export again.

Expected: below the diamond "circuit[1]; flow of Fuel"; the line to the tank's port says "[1]
supply" with a small arrow toward the diamond, the line to the engine's "demand" with one away from
it, the cooler's none. Exported unedited, byte for byte. The diamond's form shows its "SysML kind"
as "Connection (n-ary)", which no other box's form offers; saved unchanged, the flow is still said
and the export is still the file, byte for byte. Edited, the line says "[0..1] supply" at once, and
the export is the file with `[0..1] supply` in its place, nothing else changed.

### A part inside its owner's card

1. Import the vehicle of the first part onto a SysML interconnection view; open "VehicleModel",
   then "Vehicle".
2. Press "Add existing object" and pick "engine", then again "transmission".
3. Press "Arrange"; once it is done, press it again.
4. Drag "powertrain" by its keyword to the right.
5. Go back to the Overview and export it as SysML v2.

Expected: the engine and the transmission stand inside the powertrain's card, as they stand inside
the powertrain, with their ports on their borders; the powertrain's card grows around them, and a
card it grew over goes below it. The flow from the tank now runs to the engine's inlet itself, the
shaft to the transmission's input. Arranged, the cards move ("Arranged 5 cards"): the engine and the transmission are laid out inside
the powertrain's card, which is laid out as one card among the tank and the wheels, clear of them;
arranged again, nothing moves ("Already arranged: every card is in place"). Dragged, the
powertrain takes the engine and the transmission along. The exported text is the one imported, the places of the cards in its layout's package.

A box that is no SysML element does the same: on an Overview in the notation "SysML
interconnection view" add the box "Trailer", in it the box "Axle", go back and add "Axle" to the
Overview. Expected: it stands inside the card of "Trailer", which says its name above it, not
behind it. Rename "Trailer" to "TRAILER WITH A CRANE AND A BED FOR LONG LOADS MADE OF WOOD AND
STEEL". Expected: the name, which takes all of its line now, starts beside the "has parts" sign in
the card's corner, not under it. Zoom out below 0.6. Expected: the sign is a badge at the card's
foot now, and the name has all of its line.

## J144 SysML requirements

Test: `apps/web/e2e/j144-sysml-requirements.spec.ts`; iPad and iPhone (the requirements of a model imported, one opened on its diagram): `apps/apple/DrillgramUITests/ModelViewsJourney.swift`

1. Open the app. Import a `.sysml` file (File, Import, SysML v2) with the part defs "Vehicle" and
   "Engine", the parts "vehicle" and "engine", the requirement "massLimit" (id `R1`, a doc, the
   subject `v : Vehicle`, the attribute `mass : Real`, a require constraint, `require power;`) with the requirement
   "fuelLimit" (id `R1.1`) nested in it, the requirement "power" (id `R2`, the stakeholder `owner :
   Owner`, `frame economy;`, `frame concern noise { … }` with a doc in its body), `satisfy massLimit
   by vehicle;` and `satisfy vehicle by engine;`.
2. Open the hints, close them. Open "massLimit" and go back to the Overview.
3. Under "Model views", open "Requirements"; close it.
4. Export as SysML v2. Connect "engine" to "power" and pick "Satisfy" under "SysML relationship".
   Open "Requirements" again; close it. Export as SysML v2 again.
5. Edit "power": under "stakeholders", press Enter on the row and type `neighbour : Person`; save.
   Export as SysML v2.
6. Add a "Constraint def" "Light" from the library "SysML"; edit it, type the expression
   `mass <= 2000 and` and, on a line of its own, `    mass > 0`; save. Export as SysML v2.
7. On its own: import a `.sysml` file with the concern def "Modularity" (the stakeholder `se :
   'Systems Engineer'`), the viewpoint def "StructureViewpoint" (the same stakeholder, `frame
   modularity;`) and the concern "modularity". Export as SysML v2. Edit "StructureViewpoint": under
   "frames", press Enter on the row and type `cost`; save. Export as SysML v2.
8. On its own: import a `.sysml` file with the requirement def "Swappable" (`require modular
   [0..*];`, `assume cheap;`, `assume #goal constraint quiet;`) and the requirements "modular" and
   "cheap". Export as SysML v2.

Expected: requirements and constraints of SysML v2, based on OMG SysML 2.0 (docs/agents/sysml.md,
"Requirements"), are boxes: "massLimit" is drawn with rounded corners under «requirement», its
title `<R1> massLimit`, with the compartments "doc" (its text), "subject" (`v : Vehicle`) and
"require constraints" (`{ v.mass <= 2000 }`). Each satisfy is a dashed line with an
open arrow at the requirement and «satisfy» on it; the one that ends at the part "vehicle" is kept,
and the one hint says "Satisfy 'engine' to 'vehicle' ends at Part 'vehicle', which is no
requirement: SysML's satisfy ends at a requirement". `require power;` is a dashed line from
"massLimit" to "power" with an open arrow and «require», no kept text. "fuelLimit" is a box inside "massLimit". The
grid "Requirements" lists every requirement of the workspace, an owner before what is nested in
it, with its id, name, text (its doc) and what satisfies and verifies it: "massLimit" satisfied by
"vehicle". Exported unedited, the file is the one imported, byte for byte. Once the satisfy is
drawn, the grid says "engine" satisfies "power", and the export differs from the first by one
line, `satisfy power by engine;`. "power" has the compartments "stakeholders" (`owner : Owner`) and "frames"
(`economy`, `concern noise { … }`); with a stakeholder added, both rows are in "stakeholders", and the
export writes `stakeholder neighbour : Person;` after the first, the frames where they stood, the one
with a body as it was written. The constraint's
expression is written in its body with its second line 4 spaces deeper than its first,
`mass <= 2000 and` then `mass > 0`. A concern def, a concern and a viewpoint def are boxes too
(«concern def», «concern», «viewpoint def»), their stakeholders and frames rows of their
compartments, not kept text; exported unedited, the file comes back byte for byte; with a frame
added in the form, the export differs by one line, `frame cost;` after `frame modularity;`.
"Swappable" has a dashed line «require» [0..*] to "modular" and «assume» to "cheap", and the row
`#goal constraint quiet` under "assume constraints"; exported, the file is the one imported.

## J145 SysML behaviour

Test: `apps/web/e2e/j145-sysml-behaviour.spec.ts`

1. Open the app. Import a `.sysml` file (File, Import, SysML v2) with the package "Vehicle": an
   action def "ProvidePower" with the parameters `in item fuel : Fuel` and `out item torque : Torque`
   that starts, forks into the actions "generateTorque" and "cool", joins them again and is done, with
   a flow of `Heat` from the parameter `hot` of "generateTorque" to the parameter `warm` of "cool"; and
   a state def "VehicleStates" that enters "Off", with the states "Off", "Starting" (its entry action
   `ignite`) and "On", and the transitions from "Off" to "Starting" on "StartSignal", from "Starting"
   to "On" if "fuelOk", and from "On" to "Off" on "OffSignal"; and an action def "CheckFuel" that
   starts, decides "enough" and is done if "fuelOk", else goes on to "refuel", then accepts `full`
   ("tanked") and sends a new `Torque` ("notify").
2. Open "Vehicle", then "ProvidePower"; go back to "Vehicle" and open "VehicleStates".
3. Go back to the Overview and export it as SysML v2 (File, Export, SysML v2).
4. Open "Vehicle", then "VehicleStates". Connect "Starting" to "Off", pick "Transition" under "SysML
   relationship" and type the trigger "Abort". Go back to the Overview and export it as SysML v2
   again.
5. Open "Vehicle", then "CheckFuel". Connect "refuel" to "enough" as a "Transition", and open the
   hints.

Expected: SysML v2's behaviour (docs/agents/sysml.md, "Behaviour") is boxes and lines of the typed
layer, not kept text. In the package the action def and the state def are boxes with «action def»
and «state def»; the action's parameters are pins on its border, each a small square of its own as
a port is, with its direction as the arrow in it and its name beside it (`fuel : Fuel`).
"ProvidePower" opens onto a "SysML action flow view": its parameters on the frame, the actions
rounded with «action», the start a filled circle, the fork and the join bars across the flow, the
done a bull's eye, and six successions, each an arrow to the next; the flow of heat runs from the pin
`hot` on "generateTorque" to the pin `warm` on "cool", with a filled arrow and `of Heat`. "VehicleStates" opens onto a "SysML state transition view": the states rounded with «state»,
"Starting" listing `entry action ignite` in its compartment "actions", a start with a succession to
"Off", and three transitions, each labelled with its trigger or its guard (`[fuelOk]`). Exported
unedited, the file is the one imported, byte for byte. The transition drawn says "Abort" on its line;
exported, only one line is new, `transition first Starting accept Abort then Off;`, the last member of
"VehicleStates". In "CheckFuel" the decision's `else refuel;` is a succession labelled `[else]`; the send "notify" is
drawn as a box pointed at its right and the accept "tanked" as a box with a notch at its left, as UML
draws a send-signal and an accept-event action, each with its keyword («send», «accept»), and the key
explains both. The
transition drawn from the action "refuel" to the decision "enough" is drawn, not refused, and the hints
say twice that it does not run between states: it starts at Action 'refuel' and ends at Decide 'enough',
"which is no state".

Pins from "Add shape" (a test of its own): on the view inside "ProvidePower", "Add shape", the
library "SysML action", "In pin" named "water" and "Out pin" named "power". Expected: "water" stands
on the left of the frame with an arrow in, "power" on the right; the form of "water" has "Parameter:
a pin on its action" checked, and with the type "Water" saved it is still a pin, titled
`water : Water`; the export writes `in item water : Water;` and `out item power;` in the action.

## J146 SysML cases and sequences

Test: `apps/web/e2e/j146-sysml-cases-and-sequences.spec.ts`

1. Open the app. Import a `.sysml` file (File, Import, SysML v2) with the part defs "Vehicle" and
   "Driver", the requirement "massLimit" (id `R1`, a doc), the use case def "Drive Vehicle" (the
   subject `vehicle : Vehicle`, the actor `driver : Driver`, an objective with a doc and
   `frame concern safety { … }` with a doc in its body, `include use
   case 'start engine' : 'Start Engine';`), the use case def "Start Engine" and the part def
   "Ignition" (the parts `holder : Driver` with the event occurrences "seated" and "turnKey" and `engine :
   Vehicle` with "fire", `message start of StartCmd from holder.turnKey to engine.fire;`, `then
   message running from engine to holder;`, `message check from holder to engine;` and `first check
   then start;`). Open "Drive Vehicle" and go back to the Overview.
   Export as SysML v2.
2. Open "Drive Vehicle", add an "Actor" "mechanic" of the type "massLimit" from the library
   "SysML", open the hints, undo, close the hints, go back to the Overview. Open "Ignition", then
   its sequence view "Ignition"; go back to the Overview.
3. Add a "Verification def" "Mass Test" from the library "SysML". Connect it to "massLimit" and
   pick "Verify" under "SysML relationship". Under "Model views", open "Requirements"; close it.
   Export as SysML v2.
4. In the notation picker, under "SysML…", pick "New SysML sequence view…" and name it "Start up".
   Add the parts "person" (type "Driver") and "car" (type "Vehicle"), an asynchronous message
   "start of StartCmd" from "person" to "car" and a reply "ready" from "car" to "person". Export as
   SysML v2.
5. On its own: import a `.sysml` file with the part def "Cruise": the part "driver" (`event
   setSpeed.sourceEvent;`, the part "hand" with the event occurrence "wave"), the part "vehicle"
   with the parts "controller" (`event setSpeed.targetEvent;`, the event occurrence "sensed") and
   "engine" (the event occurrence "fuelled"), `message setSpeed of SetSpeed;` and `then message fuel
   from vehicle.controller to vehicle.engine.fuelled;`. Open "Cruise", then its sequence view; go
   back to the Overview and export as SysML v2.

Expected: cases of SysML v2, based on OMG SysML 2.0 (docs/agents/sysml.md, "Cases and
sequences"), are boxes: "Drive Vehicle" under «use case def», with the compartments "objective"
(its doc) and "frames" (`concern safety { … }`), drawn inside the frame of its subject, which says `vehicle : Vehicle` in its top left
corner (no compartment "subject"; the key says "Subject: the frame around its case"); the include is a dashed line with an open arrow at
"Start Engine", «include» and its name "start engine" on it. Inside "Drive Vehicle" the actor
"driver" is a stick figure under «actor», titled `driver : Driver`. Exported unedited, the file is
the one imported, byte for byte. The actor typed by a requirement is drawn, never refused, with a
hint ("Actor 'mechanic' is typed by Requirement 'massLimit', a usage: SysML types an actor by a part
or item definition"); undone, no hint is left. The ignition's sequence view has the lifelines
"holder" and "engine" and the three messages in the order their successions give ("check",
"start of StartCmd", "running"); each event occurrence is a dot on its lifeline at the row
of the message that starts or ends at it, its name beside it, and "seated", which no message meets,
a dot on the holder's lifeline above "turnKey"; the key says "Event occurrence".
"Mass Test" is a card under «verification def», its verify a
dashed line with «verify»; the grid says "Mass Test" verifies "massLimit"; the export is the file
imported followed by `verification def 'Mass Test'` whose objective verifies `massLimit`. The
sequence view is a view of its own: two lifelines, the parts' cards drawn the SysML way, the
messages between them, the reply dashed with an open arrow; its export writes the two parts,
`message start of StartCmd from person to car;` and `message ready from car to person;`, and keeps
the reply's kind in the package at the end (`metadata DiagramMessage`, `place = 2`, `kind =
"reply"`): SysML 2.0 has no word for it. The cruise's sequence view (#103) has the lifelines
"driver", "controller" and "engine" (not "vehicle"), "setSpeed of SetSpeed" from "driver" to
"controller" (where its event occurrences say it starts and ends) and "fuel" from "controller" to
"engine"; dots for "fuelled" on the engine's lifeline, "sensed" on the controller's, and
"hand.wave" on the driver's (the hand is no lifeline). Exported, the file is the one imported.

## J147 SysML allocations and views

Test: `apps/web/e2e/j147-sysml-allocations-and-views.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/SysmlViewJourney.swift` (filters)

1. Open the app. Import a `.sysml` file (File, Import, SysML v2) with the package "Vehicle": a
   package "Logical" with the part def "LogicalElement" and the parts "torqueGenerator" and
   "electricalGenerator", a package "Physical" with the part def "PhysicalElement" and the parts
   "engine" and "alternator", the allocation def "LogicalToPhysical" between the two part defs, the
   allocation "torqueAllocation" of "torqueGenerator" to "engine", an allocation of
   "electricalGenerator" to "alternator", and two views: "logicalView", which exposes what "Logical"
   owns, and "allocationView", which exposes "torqueGenerator" and "engine" and renders as an
   interconnection diagram.
2. Open "Vehicle", go to the view "logicalView", then to "allocationView".
3. Go back to the Overview and export it as SysML v2 (File, Export, SysML v2).
4. Open "Vehicle", go to "allocationView" and add the existing box "alternator" to it. Go back to the
   Overview and export it as SysML v2 again.

Expected: SysML v2's views and allocations (docs/agents/sysml.md, "Allocations and views") are
drillgram's. Each `view` of the package is a view of "Vehicle", a tab beside its own: "logicalView"
in the SysML general view, with "LogicalElement", "torqueGenerator" and "electricalGenerator" and
nothing of "Physical"; "allocationView" with "torqueGenerator" and "engine" only, and the allocation
between them: a dashed line with an arrow at "engine", labelled «allocate» torqueAllocation. Exported
unedited, the file is the one imported, byte for byte. With "alternator" on "allocationView", the
view says `expose Physical::alternator;` after its other exposes, and the rest of the model is as it
was; where the view's cards stand comes in the layout's package at the end. The allocation's line
says its type after its name: «allocate» torqueAllocation : LogicalToPhysical.

Filters (a test of its own): a file "Car" with the metadata def "Hazard" (`critical`), the parts
"seat" (critical), "horn" (not critical) and "radio", and the views "hazards" (`expose
Car::*[@Hazard];`), "critical" (`filter @Hazard and (as Hazard).critical;`) and "measured" (a filter
with a call). Expected: "hazards" shows seat and horn, "critical" seat alone, "measured" all three,
each with a hint that its filter is not evaluated for it; unedited, the file comes back as it was.

Editing (a test of its own): on "hazards", "Notation" holds the form "SysML view". A filter that
does not read is said at its field and changes nothing. The filter `(as Hazard).critical` and a
viewpoint saved (the button busy, then done): the horn leaves the view, and the export writes both
after the view's expose. The filter taken off again: the horn comes back.

Doc, aliases and what it is (a test of its own): on "hazards", an alias that does not read is said
at its field; "Is a: view def" waits, disabled, saying that a view def exposes nothing in SysML 2.0;
the doc "What can hurt." and the alias `Loud for Car::horn` saved. Expected: the export writes the
doc and the alias first in the body of `view hazards`, the rest as it was.

Added by hand (a test of its own): on "critical", "Add existing object", "radio"; export, then
import that file into a new workspace and open "critical". Expected: the export moves the view's
own filter into its other expose, `expose Car::*[@Hazard and (as Hazard).critical];`, and gives the
radio `expose radio;`; imported again, "critical" shows the seat and the radio, not the horn.

Past a view def's filter (a test of its own): "hazards" typed by the view def "HazardView", whose
`filter @Hazard;` leaves the radio out; "Add existing object", "radio"; export, import into a new
workspace. Expected: the export gives the view an unnamed view inside it, `view { expose radio; }`,
which no filter of the view def applies to; imported again, "hazards" shows the seat and the radio,
and the unnamed view is no tab of its own.

Across files (a test of its own): import "lib.sysml" (the metadata defs "Hazard" and "Brake", which
specializes it), then "brakes.sysml", which imports the library: the parts "abs" (`@Brake`) and
"radio", and the view "hazards" (`filter @Hazard;`). Expected: "hazards" shows abs, not the radio:
the filter finds "Hazard" and what specializes it in the other file, through the file's import.

A view inside a view (a test of its own): "tables" with the views "engines" and "wheels" in it.
Expected: three tabs of "Car", "wheels" with "wheel" alone; unedited, the file as it was; "tables"
deleted, the other two stay, written in the package.

Moved (a test of its own): "allocationView" set to "A view of: Logical" in its form. Expected: it is
a view of "Logical", and the export writes it inside the package "Logical", the rest as it was.

Elsewhere (a test of its own): a package "Views" whose view "partsView" exposes the part defs of the
package "Parts"; open "Views", then "partsView". Expected: Wheel and Seat are on it, and no frame of
"Views", which holds none of them, stands empty over them. A line drawn from Wheel to Seat makes no
connection and says so, as between two cards outside a frame (J49).

## J148 SysML hints

Test: `apps/web/e2e/j148-sysml-hints.spec.ts`

1. Open the app. Import a `.sysml` file (File, Import, SysML v2) with the part defs "Vehicle",
   "Engine" and "Car", the part "engine" typed by "Engine" inside "Vehicle", and the part "motor"
   typed by "Moter" inside "Car", which redefines `Vehicle::engine`. Open "Car". Connect an agent;
   it checks the diagram.
2. Open the hints. Press the pencil of the hint about "motor", type "Engine" as its type and save.
3. Go back to the Overview. Connect "Car" to "Vehicle" and pick "Specialization" under "SysML
   relationship". Reload and open "Car".

Expected: nothing is refused: every box and line of the file is there, "motor" titled
`motor : Moter`. Two hints show, one on "motor", and `check_diagram` has the
same two under the rule set "SysML": "Part 'motor' is typed by 'Moter', which is not found: nothing
in the workspace has that name" and "Part 'motor' of Part def 'Car' redefines Part 'engine' of Part
def 'Vehicle', which Part def 'Car' does not inherit: SysML redefines a feature of what the owner
specializes". The switch "SysML rules" is on. With the type fixed in the form, the card says
`motor : Engine` and only the redefinition's hint is left; once "Car" specializes "Vehicle", none,
and none comes back after the reload. Each of SysML's hints is in docs/agents/sysml.md.

In a fresh app, import a package "Vehicles" that says `private import ISQBase::MassValue;` and
`private import ISQ::*;`, with a part def "Vehicle" whose attributes are typed `MassValue` and
`LengthValue`, and open "Vehicles". Expected: two quiet hints, each saying the type is from the
standard library (ISQBase, ISQ) and not checked; neither is "not found".

## J149 Looking back is safe

Test: `apps/web/e2e/j149-viewing-the-past.spec.ts` (#88). iPad and iPhone: `apps/apple/DrillgramUITests/HistoryJourney.swift`

1. Open the app and make four changes: add the software systems "Online Shop" and "Billing",
   connect them ("Pays") and add a person "Customer".
2. Open the history, pick change 2 and close the history with Escape.
3. Drag "Billing" 48 px. Select it and press Delete.
4. Press "Back to now".
5. Open the history, pick change 2 and press "Restore this version"; cancel, press it again and
   restore. Reload and open the history.
6. In a fresh app, make the four changes, open the history and drag the timeline to the start.
   Press "Back to now" on the canvas.
7. In a fresh app, make the four changes, undo twice and add a software system "Warehouse".

Expected: after step 2 a bar over the canvas says "Viewing change 2 of 4" with the time of the
change, "Back to now" and "Restore this version", with the history closed too. The canvas is
read-only while it shows: nothing of step 3 moves or deletes anything, Redo stays enabled, and
"Add shape", Delete and a card's Edit are there but disabled, titled "Viewing the past: Back to
now or Restore this version"; the toolbar keeps its width. After step 4 all four changes are
back and the editor edits. In step 5 the question names the "2 later changes" that go; cancelled,
nothing goes; restored, the log has two changes, Redo is disabled, and so it stays after the
reload. In step 6 the canvas says "Start of the history" with "Back to now" and offers neither
"Add your first box" nor the example; "Back to now" brings the four changes back. In step 7 no
bar shows: an undo is no look back, and the change drops the two undone ones (the log has three).
An agent (J7) is refused a change while the person views the past.

## J150 A folder of SysML v2 files imported

Test: `apps/web/e2e/j150-sysml-folder-import.spec.ts`; iPad and iPhone (the folder, the broken folder and step 4; not the export of step 2, which the app has not yet): `apps/apple/DrillgramUITests/SysmlImportJourney.swift`

1. Open the app. Under File, "Import", "SysML v2", press "Open a folder" and choose the folder
   "garage": `Vehicle.sysml` (a private import of `Ports::*` and the part def "Vehicle" with the
   port `fuel : FuelPort`), `cars/SportsCar.sysml` (the part def "SportsCar", which specializes
   "Vehicle"), `ports/Ports.sysml` (the package "Ports" with the port def "FuelPort") and a
   `README.md`. Press "Import diagram".
2. Export the view as SysML v2 (File, "Export", "SysML v2"), then press Undo.
3. Choose the folder "broken", whose `parts/Engine.sysml` does not read (line 2 has no type after
   its colon), and press "Import diagram".
4. In a new browser, pick the three `.sysml` files together with "Open files" and import them.

Expected: the dialog lists the files it will read, the `.sysml` files of the folder and of the
folders in it, by their paths in the order of their names: `garage/Vehicle.sysml`,
`garage/cars/SportsCar.sysml`, `garage/ports/Ports.sysml`; the README is not read. The files come in
as one model, one change, read off the main thread, onto the open view, which becomes a SysML
general view: a name of one file is found in another, as SysML's packages at the top of a file are
global: the port says `fuel : FuelPort` and the specialization of "Vehicle" is drawn, a hollow
triangle at "Vehicle". Exported unedited, the text is the files one after the other in that order,
byte for byte. One Undo takes all of it back. The broken folder keeps the dialog open, its error
there naming the file with its line and column ("broken/parts/Engine.sysml, line 2, column 19"),
and nothing comes in. Files picked together (where a folder cannot be picked, as on a tablet) come
in the same way.

## J151 Every delete answers with the change chip

Test: `apps/web/e2e/j151-every-delete-answers.spec.ts` (#90).

1. Open the app, add the software systems "Shop" and "Payments" and connect them ("Pays with").
2. Select "Payments" and press Delete; press "Undo" on the chip.
3. Press the line "Pays with" and press Delete in the toolbar; press "Undo" on the chip.
4. Put both cards in a frame "Cloud". Point at the frame (on a touch screen, tap its name) and
   press its ×; press "Undo" on the chip.
5. Add a view "Runtime" and delete it with the bin in its tab (on a touch screen, from the
   tab's menu, "Actions of the view Runtime"); press "Undo" on the chip.
6. In a fresh app, add the example "Three-tier web app" from File, Import, Examples. Point at
   the frame "shop-vpc" (on a touch screen, tap its name), then, with the mouse, take the
   pointer away and give its name the keyboard's focus. Press its ×.

Expected: every delete answers with the one change chip that Arrange uses (J125), in the same
place, with "Undo": 'Deleted "Payments" and 1 line', 'Deleted the line "Shop" to "Payments"',
'Deleted the group "Cloud"', 'Deleted the view "Runtime"'. Its Undo brings each back, and the chip
then says "Undid: …". The view's row has no note of its own. With a line chosen the toolbar's
Delete can be pressed and is titled 'Delete the line "Shop" to "Payments"'; with nothing chosen
it says "Select the cards to delete first, or a line". An agent's delete (J7) answers with the
chip too. In step 6 no frame shows its × at rest; pointed at, focused, or with its cards selected
its own shows, 24 px or more on the screen (44 for a finger), and deletes the frame with the chip.

## J152 A part usage shows what its definition says

Test: `apps/web/e2e/j152-sysml-inherited-features.spec.ts`

1. Open the app. Import a `.sysml` file of a package "Robots": the part defs "Sensor" (ports
   `dataOut`, `pwr`), "Controller" (ports `sensorIn`, `pwrIn`), "Sensing" (the parts
   `controller : Controller` and `sensor : Sensor`, connected `sensor.dataOut` to
   `controller.sensorIn`), "Supply" (port `pwrOut`) and "Robot" (the parts `sensing : Sensing` and
   `supply : Supply`, with `connect supply.pwrOut to sensing.controller.pwrIn` and
   `connect supply.pwrOut to sensing.sensor.pwr`). Open "Robots", then "Robot".
2. Go back to the Overview and export it as SysML v2.
3. Open "Robots", open "Controller" and add the port "debug" typed `DataPort` from the library
   "SysML". Go back to "Robots" and open "Robot". Undo. Reload, go back to "Robots" and open
   "Robot". Open the form of `^controller`, change its title and save, before the export.

Expected: the view inside "Robot" is a SysML interconnection view. The card `sensing : Sensing`
holds the cards `^controller : Controller` and `^sensor : Sensor` (the caret: features the part
has from its definition, kept in step with it, never written into the text), each with the ports
of its definition on its border; `supply : Supply` has its port `pwrOut`. The robot's connections
run from `pwrOut` to the ports `pwrIn` and `pwr` deep in the sensing part, and the sensing's own
connection runs from `dataOut` to `sensorIn` inside it; the names of the ports, outside their
cards, stand in the sensing part's card too, as the view opens and at full size: far out a name
grows to stay readable and wraps at its spaces to keep to that room (J179). No hints. The edit of `^controller` is refused on an
error card that says it is what the part has from its definition "Sensing", where it is changed;
its title stays. The export is the file byte for
byte. The port "debug" added to "Controller" is on the controller in the sensing part too; Undo
takes it away everywhere and shows "Controller", where it was added; after the reload the parts
and lines are as before.

A second test imports a package "Drones": the part def "FlightController" with six ports, "Imu"
(port `dataOut`, part `chip`), "FlightControlAndSensing" (the parts `flightController :
FlightController` and `imu : Imu`, connected), "Radio" (port `c2Out`) and "Drone" (the parts
`flightControl : FlightControlAndSensing` and `radio : Radio`, `radio.c2Out` connected to
`flightControl.flightController.rcIn`). It opens "Drones", then "Drone", renames
`flightControl` in its form to "MAIN COMMAND AND WARNING MODULE OF THE MAIN MAGNETOMETER ROOM"
and zooms out to 0.6 or less.

Expected: the six ports of `^flightController` stand on its left and right sides below its name,
where they stand on the card of "FlightController", none on its top or bottom: the card is as
large as that one. The title `flightControl : FlightControlAndSensing` stands on one line above
the cards it holds, none of them over it. In capitals, wider than its card is made for, it still
stands on one line, cut short with "…" and clear of the cards; pointed at, it says all of it.
Zoomed out, its "has parts" badge is clear of the badge of `^imu` it holds.

A third test imports a package "Satellites": the part defs "CameraPayload" (ports `control`,
`videoOut`, `pwr`), "Computer" (ports `camCtl`, `tmIn`, `pwrIn`), "PowerUnit" (port `busOut`),
"Bus" (the parts `obc : Computer` and `eps : PowerUnit`) and "Satellite" (the parts `camera :
CameraPayload` and `bus : Bus`, its ports connected `camCtl` to `control`, `videoOut` to `tmIn`,
`busOut` to `pwr` and to `pwrIn`, and `camera` to `eps`). It opens "Satellites", then "Satellite".

Expected: each line ends on the ports (or parts) it names and runs around the cards: it leaves a
port on the side away from the port's owner, and crosses neither `camera`, `^obc` nor `^eps`.

## J153 SysML reads as SysML

Test: `apps/web/e2e/j153-sysml-reads-as-sysml.spec.ts`

1. Open the app. Under File, "Import", "SysML v2", paste a package "Robots" whose third line has a
   part with no type after its colon (`part dataPort : ;`) and import it.
2. Mend the line and import again. Show the key.

Expected: the error stands at the field ("Line 3, column 21"), which is marked invalid with the
caret on line 3; the text stays and the dialog stays open; no error card. Mended, the package
comes in shown whole, below the title row and not under it. Its frame says «package», and inside it
a definition's frame says «part def»: SysML keywords, never a C4 kind such as "[Box]". "Sensor",
which has only ports, has no "has parts" badge; "Robot", which has parts, has one. The key names
every entry in full (no "…") and explains the caret `^` of what a part has from its definition.
Port names stay at least 10 px on the screen.

## J154 One bar and a labelled record

Test: `apps/web/e2e/j154-one-bar-and-a-labelled-record.spec.ts`

1. Open the app on a screen 1440 px wide with the Bookshop example. Look at the top bar and the
   tool bar; open the quick menu on the canvas.
2. Fit the view and select "Analytics" with the mouse away from it. Open "More actions" on the bar
   over it and choose "Colour…". Open "Keyboard shortcuts".
3. On a diagram of 54 cards and 66 lines, far out, select a card while the layout engine's file is
   still on its way. Then, on such a diagram whose lines are laid, select a card.

Expected: History, Comments and Decisions are one group "Record", each with its word beside its
icon at this width. The Arrange button's word keeps 4 px from its icon. The hints pill shows in
words what it says to a screen reader. Delete, with nothing selected, is as grey as Group and 8 px
or more from it; with a card selected it is red. The quick menu says "Add person", "Add software
system": a sentence, not Title Case. The "has parts" badge is in the ink of the text, not green.
A selected card has one bar of tools, the one over it: its own chip hides while the mouse is away.
That bar's More menu holds "Duplicate" and "Colour…" and three labelled groups, "This card", "The
model" and "The record" (with "Record decision"); "Colour…" opens the swatches, each 16 px or more.
The list of shortcuts says "Duplicate the selection" for Ctrl+D. Where the lines are still to come the
bar waits for them, and the canvas is busy (`aria-busy`), until every line is drawn as it was laid,
however many: it shows once and in its place. The lines of a selected card light up in the frame it is
selected in, however many others fade; the bar does not wait for those.

## J155 The keyboard reaches the tools

Test: `apps/web/e2e/j155-keyboard-reaches-the-tools.spec.ts`

1. Open the app. Tab from "Account" in the top bar; press Enter on what comes next.
2. Press Ctrl+K.

Expected: the page has a main landmark, and the heading reads "System Landscape View: Overview".
The first Tab after the top bar shows the link "Skip to the diagram tools" in sight; Enter puts the
focus in the diagram tools, past every card and line. Ctrl+K's search draws its focus ring around
the whole field, not cut inside it.

## J156 Room on a phone

Test: `apps/web/e2e/j156-phone-room.spec.ts` (on the phone only)

1. Open the app on a phone with the Bookshop example. Pan the canvas with a finger.
2. Open "Deployment" and go back to "Structure". Press Fit.

Expected: the note that not all of the diagram is in sight shows when the view opens and goes once
the user moves the canvas; back on a view they moved, it stays away. Pressing Fit, which shows it
all again, shows the note again. The title row is solid on a phone: cards do not show through it.

## J157 A first look that reads

Test: `apps/web/e2e/j157-a-first-look-that-reads.spec.ts`

1. Open Home on a screen 1024 px wide. Look at the tiles under "Start something new" and focus the
   first.
2. With a browser the tour was never shown to (not on a phone), start the tour and go through its
   steps.

Expected: the tiles are a grid (J160), its first tile under the heading, every tile wholly in
sight (no row that scrolls and fades out at its edge any more), and nothing around a tile cuts off
its 3 px focus ring. The list of workspaces is "Recent" (one never opened says "Not opened
yet"). The tour's first step shows "Web Shop" with the people and systems around it at a zoom
between 0.6 and 0.9, not the whole landscape ("Shipping Carrier" is out of sight), and points at
the box and the bar over it. Its last card offers "Take a course", not a bare "Learn".

## J158 Small screens keep their room

Test: `apps/web/e2e/j158-small-screens-keep-their-room.spec.ts`

1. Open the app on a screen 320 px wide with the Bookshop example. Select "Customer".
2. Open it on a screen 844 px wide and 390 px high (a phone held sideways, or 200 % zoom). Press
   the key's toggle. Make the screen 900 by 560 px.

Expected: at 320 px nothing scrolls sideways (WCAG 1.4.10). Every button of the tool bar is on the
screen, Delete too, each 24 px wide or more; the bar over the selected card keeps to the screen as
well. On the low screen the folded key's whole head takes the press, 24 px high or more (WCAG
2.5.8), and the press turns it over. The minimap waits below 500 px of height; at 560 px, where the
diagram still does not fit, it is back.

## J159 A course keeps your place

Test: `apps/web/e2e/j159-a-course-keeps-your-place.spec.ts`. Also on the projects `phone` and
`browser-only`.

1. Open Home. Under "Courses", start "How courses work".
2. Press "Clue", then "Another clue". Press "Next" with a check still open.
3. Do the step, press "Next" and answer the question right.
4. Go back to Home; press "Resume How courses work".
5. Close the lesson; press "Reopen" on the note that says so. Open the outline.
6. A second test: start the course, "Next" through to "A diagram of your own"; press "Finish",
   then "Continue anyway". Press "Open What kind of box?".

Expected: Home lists the courses, each with how long it takes ("About 3 minutes", "About 3
hours") and the button that fits: Start, Resume or Review. The lesson's header says "Module 1 of 3
· A first box · Step 1 of 2" over a bar of the course's progress, and the step's title is a
heading of its own. Each open check gives its reason once. Clues come under "Clue" and "Another
clue" ("Clues for this step"). The gate before going on makes "Stay" the primary button and
"Continue anyway" the quiet one. "What to remember" waits for the right answer. Back on Home the
course's card says how far the learner is ("2 of 7 steps done", J166) with a bar of its progress, and its
workspace under "Recent" says it is a course's. "Resume" opens the course's workspace at the first
step not done ("Module 2 of 3 · Who uses it · Step 1 of 4"), with its diagram. Closing the lesson
says "Lesson closed. Your place is kept." with "Reopen", which opens it again at the same step.
The outline marks the module the learner is in ("You are here"). Finishing with steps open says
"You reached the end", how many are still open ("6 steps are still open") with the first ones to
open ("Open What kind of box?"), the next course ("Start The C4 model") and a link "Home";
"Open …" opens that step in the course's workspace. No console errors.

## J160 Home shows diagrams

Test: `apps/web/e2e/j160-home-shows-diagrams.spec.ts`. Also on the project `phone`. iPad and iPhone (the tiles of "Start something new", folded, and the pictures; no keyboard): `apps/apple/DrillgramUITests/HomeJourney.swift`

1. Open Home. Look at the sidebar and the tiles under "Start something new".
2. Move between the tiles with the arrow keys; press Tab, then Shift+Tab.
3. Open "Bookshop" and go back to Home.
4. With a browser the tour was never shown to: open Home, press "Not now" and reload; again, press
   "Take the tour".

Expected: the sidebar says what the app is for under its name. The page's headings are 16 px.
Every tile is wholly in sight; an example's tile shows a picture of its diagram ("Bookshop: its
Overview") and a line about it. The arrow keys move between the tiles, Tab leaves the grid at once
and Shift+Tab comes back to the tile that was focused. Under "Recent", a workspace that was opened
shows a picture of its diagram; one with nothing in it ("My workspace") shows none. A browser that
never saw the tour is welcomed ("Welcome"): what to do first ("New here?", J166), "Take the tour",
"Start How courses work" and "Not now", which puts it away for good; "Take the tour" starts the
tour. With the tour seen there is no welcome. No console errors.

## J161 Workspaces from Home

Test: `apps/web/e2e/j161-workspaces-from-home.spec.ts`. Also on the project `browser-only`. iPad and iPhone:
`apps/apple/DrillgramUITests/WorkspaceJourney.swift`

1. Open Home and press "Blank workspace" twice, back to Home in between.
2. On a row of "Recent" open "More for …": rename it to "Harbour map", duplicate it, delete the
   copy.
3. In the editor, choose "New workspace" in the workspace menu.
4. Start "How courses work", then delete its workspace from the editor's workspace menu and from
   its row on Home, pressing "Cancel" each time.

Expected: "Blank workspace" asks nothing and opens "Untitled", then "Untitled 2". A row's menu
offers Rename (the dialog "Rename the workspace", a field "Name"), Duplicate ("Harbour map
(copy)") and Delete ("Delete the workspace?"), the first and last to its owner only. The field of
the editor's "New workspace" is labelled "Name" and has the cursor; Home's sidebar asks nothing
(J165). Deleting a course's workspace says that
the learner's place goes with it ('Your place in "How courses work" goes with it.'), in the editor
and on Home alike; deleting another workspace does not. No console errors.

## J162 Imports, examples and courses in the editor

Test: `apps/web/e2e/j162-imports-examples-and-courses-in-the-editor.spec.ts`

1. Open the app and open "Import" in the File menu.
2. Open "Examples" from there. Open "Courses" in More (J168) and the C4 course's "About this
   course".
3. A second test: start "How courses work", jump to "Who uses it" and on to its sort quiz; then
   jump to "A diagram of your own".

Expected: the imports come in three groups: "Text" (Mermaid, D2, Docker Compose), "Examples and
workspaces" (Examples first) and "From other tools" (Miro, Excalidraw, draw.io, XMI, SysML v2). Each example in the
catalogue shows a picture of its diagram. The workspace menu has neither "Learn" nor "Courses";
More's "Courses" opens the dialog "Courses"; the About card's lists are bulleted. The sort quiz says how to sort: "Drag
each card onto its group, or click a card and then its group" ("tap" on a touch screen). The
empty canvas of the course's own module offers only "Add your first box": the lesson leads, no
example and no tour beside it. No console errors.

## J163 Home and a lesson on a phone

Test: `apps/web/e2e/j163-home-and-a-lesson-on-a-phone.spec.ts` (on the phone only)

1. Open Home on a phone.
2. Start "How courses work"; press the handle "Show the whole step", then press it again.
3. Open the File menu and its "Import".

Expected: Home's heading is "Drillgram"; the tiles stand two side by side and nothing scrolls
sideways. At rest the lesson sheet shows the start of the step's text, "Clue" and "Do it for me".
The handle says "Show the whole step" in words, is 44 px high or more, and says whether the step
is open (`aria-expanded`). The Import menu stays on the screen. No console errors.

## J164 Home for coming back

Test: `apps/web/e2e/j164-home-for-coming-back.spec.ts`. Also on the project `phone`. iPad and iPhone (the tiles of "Start something new", folded, and the pictures; no keyboard): `apps/apple/DrillgramUITests/HomeJourney.swift`

1. Open Home in a new browser. Look at "Recent" and "Start something new"; focus the first tile and
   press the down arrow, then the up arrow.
2. Press "Blank workspace", go back to Home, and press "All examples".

Expected: on a first visit the tiles come first and "Recent" last; "My workspace", which the app
made, says "Ready for your first diagram". All seven examples are tiles, each with a short line
that is not cut off ("An online bookshop, in every C4 diagram"). The down arrow goes to the tile
below, the up arrow back. Once a workspace was opened "Recent" comes first, then "Start something
new" folded to one row (Blank, three examples and "All examples", "7 examples"), then the courses;
"All examples" shows all of them. No console errors.

## J165 Workspaces said and undone

Test: `apps/web/e2e/j165-workspaces-said-and-undone.spec.ts`; iPad and iPhone (steps 2 and 3, from a row's "More for …"; no reload): `apps/apple/DrillgramUITests/HomeJourney.swift`

1. Open Home and press "New workspace" in the sidebar. Add a person, go back to Home.
2. Duplicate "Untitled" from its row.
3. Delete the copy, press "Undo" on the note, and reload.
4. Delete it again and wait for the note to go; reload.

Expected: "New workspace" asks nothing and opens "Untitled", as "Blank workspace" does. The copy
is said ('Copied as "Untitled (copy)".', with "Open") and shows the picture of its diagram. The
delete asks first without saying it cannot be undone; the workspace is gone from "Recent" at once
and a note says 'Deleted "Untitled (copy)".' with "Undo", which brings it back, after a reload
too. Not undone, it is deleted for good when the note goes. No console errors.

## J166 A lesson keeps its word

Test: `apps/web/e2e/j166-a-lesson-keeps-its-word.spec.ts`

1. With a browser the tour was never shown to: open Home, press "Not now" on the welcome, then
   "Blank workspace".
2. Start "How courses work". Press "Do it for me"; fold the lesson and open it again.
3. Press "Next" on the quiz without answering, then "Stay"; answer it right and go on.
4. Go on past each step with "Continue anyway". On "Find the person" press "Pick on the canvas".
5. On the first step of "A diagram of your own" press "Back", then "Stay". Press "Finish" and
   "Continue anyway".
6. Close the lesson and press "Resume lesson" in the top bar. Open "Courses" in More; go Home.

Expected: the welcome does not repeat the sidebar's tagline and offers "Take the tour" and "Start
the 3-minute course" (J177); after "Not now" no tour comes over the empty workspace. The step's help (Clue,
Do it for me) is dimmed (disabled) once its checks are done. The folded rail says "Step 1 of 2 · 2 of 2 checks". A
quiz not answered right asks first ("not answered right yet: continue anyway?"), with "Stay" the
main button, as Back's question into the module before has it. No notation hint shows ("No hints")
until "Mend the line", the step that teaches them. Picking says "Escape stops picking." once. The
end has one main button, "Review the course" and no "Close" in the footer; closed and resumed it is
still the end. The catalogue's card and Home's say the same: "2 of 7 steps done", with a bar. No
console errors.

## J167 A lesson on a phone shows what it names

Test: `apps/web/e2e/j167-a-lesson-on-a-phone-shows-what-it-names.spec.ts` (on the phone only)

1. Open Home on a phone and start "How courses work" from its card.
2. Press "Clue"; pull the sheet up with its handle, then down.
3. Press "Do it for me".
4. Close the lesson; reload, and press "Resume lesson".

Expected: "Menu" and the course's "Start" are 44 px high or more. The clue shows where the sheet
rests ("Clues for this step"), and the bar at the foot of the canvas it names stays in sight above
the sheet. Pulled up, the handle says "Show less". The card "Do it for me" adds is wholly in sight
above the sheet. The note "Lesson closed. Your place is kept." does not cover the tabs; after a
reload "Resume lesson" in the top bar opens the lesson at the first step not done ("What kind of
box?"). No console errors.

## J168 The editor beside a lesson

Test: `apps/web/e2e/j168-the-editor-beside-a-lesson.spec.ts`

1. Open the app at 1280 by 800. Open "Courses" in More and start "How courses work". Press "Do it
   for me".
2. Close the lesson, reload, and press "Resume lesson" in the top bar.

Expected: "Courses" is in More, beside "Take the tour". With the lesson's column beside it the key
("Person" in sight) and the toolbar lie clear of each other. A closed lesson is one press away in the top bar for as long as it is
closed: "Resume lesson" opens it at the first step not done and is then gone. No console errors.

## J169 One set of actions for a selected card, and a key that folds on a desktop

Test: `apps/web/e2e/j169-one-set-of-actions-and-a-key-that-folds.spec.ts`

1. Open the bookshop example at 1440 by 900 and fit it to the screen (zoomed far out).
2. Select "Web Shop", leaving the pointer on it. Open "More actions" in the bar over it.
3. Press "Delete" there; undo.
4. Fold the key with its name, reload.

Expected: far out the bar over the selected card is its one set of actions: the card's own chip of
buttons waits with the pointer on the card too, on a touch screen as well. The bar lies over no
label of the card's own lines. Its "More actions" has "Delete", in red, last of "This card":
it deletes the card, after the question a box with parts asks, and undo brings it back. The key folds into its name at 1440 px as on a
phone, and stays folded after the reload. No console errors.

## J170 A theme kept on Home

Test: `apps/web/e2e/j170-a-theme-kept-on-home.spec.ts`

1. Open a workspace and choose "Dark" in More, Display.
2. Go Home and reload.

Expected: Home is drawn dark after the reload, as the workspace was: the theme is put on the page
before its first page draws, whichever it is. No console errors.

## J171 A phone opens on the diagram's people

Test: `apps/web/e2e/j171-a-phone-opens-on-the-people.spec.ts` (on the phone only)

1. Open the bookshop example on a phone 390 by 844.

Expected: the first card stands near the top of the canvas, under the title: the canvas does not
open on its top half empty. "Customer" and "Support Agent" are in sight. No console errors.

## J172 What a part has from its definition is shown, and opens there

Test: `apps/web/e2e/j172-an-inherited-part-opens-its-definition.spec.ts`

1. Import a robot in SysML whose parts are typed by part defs with ports; open the robot.
2. Open the form of "controller", a part the sensing part has from its definition "Sensing".
3. Press "Open Sensing".

Expected: the lines from the supply's port to the ports of the parts inside "sensing" leave their
ports on the side away from the port's card and cross no card. The form of "controller" says it is
what "sensing" has from its definition "Sensing", to be changed there: its fields cannot be typed
in, it has no Save. "Open Sensing" closes it and opens the view inside "Sensing". No console errors.

## J173 A phone's controls in one row, a finger's size

Test: `apps/web/e2e/j173-a-phones-controls-in-one-row.spec.ts` (on the phone only)

1. Open the bookshop example on a phone; unfold the key.

Expected: "Model views", the hints and the zoom are in one bar over the toolbar. Each of its
buttons and each of the diagram tools is 44 px high or more, the controls 44 px wide too, and the
header's buttons 44 px high; the toolbar keeps to the screen. The unfolded key stands over the
bar, clear of it. No console errors.

## J174 The keyboard moves on the canvas

Test: `apps/web/e2e/j174-the-keyboard-moves-on-the-canvas.spec.ts` (with a keyboard: not on a touch screen)

1. Open the bookshop example. From "Account" in the top bar, press Tab until "Add shape" has the
   focus.
2. Give "Customer" the focus; press ↓, ↑ and →. Press Tab until a line has the focus; press ↓ and
   ↑; Tab, Shift+Tab, Shift+Tab.
3. In a fresh app add "Online Shop", give it the focus and press Shift+→ and Shift+↓. Reload; undo
   twice.
4. With the bookshop fitted (far out), give "Web Shop" the focus and press Space. Press Tab, →,
   Tab, Shift+Tab, Shift+Tab; then Tab, ← and Enter.
5. Inside "Online Shop" with the container "Web App", put the existing "Bank" beside the frame, as near
   on its left as it lands. Select both and press Shift+→.
6. In a fresh app add "Online Shop" and "Bank" and give "Bank" the focus. With Shift held, press → three
   times and ↓ once; let Shift go. Hold it again and press ↓ and ↑. Select both and press Shift+↓.

Expected: the cards are one stop of Tab and the lines one more, where every card and every line
was one (45 stops before "Add shape", the critique of 2026-12-14): only the card the keyboard was
on last takes Tab, and what stands on the other cards (a magnifier, the marker of hints) takes
none. The arrow keys go to the nearest card that way (a step aside counts twice), moving no card;
the card they leave takes Tab no more. On a line the arrow keys go to the next line and the one
before; Tab from a line leaves the canvas, Shift+Tab comes back to that line and then to the card
left last. Shift and an arrow key move the card with the focus a step of the grid (and those
selected with it), as a drag does: it keeps the focus, the move is kept after a reload, and each
press is one change to undo. A part of the opened box and the card beside its frame go together:
the frame goes with its part and makes room. As Shift is let go a screen reader is told, once for all the
steps, which way the card went and beside which card it stands ('"Bank" moved right, right of "Online
Shop".'), or that it stayed where it was; of several, how many moved. Far out, Tab from a selected card goes into the bar over it, at its
first button in the order drawn ("Open"); the bar is one stop: the arrow keys, Home and End go
along it, Tab goes on to the lines, Shift+Tab back to where it was in the bar and then to the
card. Enter on the bar's "Open" opens "Web Shop". No console errors.

## J175 An import and an undo say what they did

Test: `apps/web/e2e/j175-an-import-and-an-undo-say-what-they-did.spec.ts`; iPad and iPhone (step 1 as far as Undo: `apps/apple/DrillgramUITests/HomeJourney.swift`; step 2: `ExamplesJourney.swift`; step 3: `SysmlImportJourney.swift`)

1. On Home, make a workspace from the "Bookshop" example. Press Undo, and Ctrl+Z on the canvas.
   Add a software system; undo.
2. In an empty workspace, open the bookshop example from the canvas. Undo, redo.
3. In an empty workspace, open File, Import, SysML v2. Paste "Hello world, this is my robot." and
   press "Import model". Paste a package with two definitions and import it; press "Undo" in the
   note that says what came in.

Expected: a workspace made from an example starts there: Undo is off and Ctrl+Z changes nothing
(one undo emptied the new "Bookshop", the critique of 2026-12-14); a change after it is undone as
ever. An example loaded into a workspace there was is still one change undo takes back. The
buttons of the header stand where they were while the count of hints comes and goes with C4's
shapes: its room stays, empty, where the workspace has no shapes with rules. The SysML dialog
speaks of a model ("Paste the model", "Import model"). Words that start no SysML are told so in
plain words ("does not read as SysML v2"), not as what the parser expected where; the text stays
and nothing comes in. A model that comes in says over the canvas how many elements and connections it
brought ("Imported … from SysML v2"), with an Undo that takes all of it back. No console errors.

## J176 A SysML form speaks SysML

Test: `apps/web/e2e/j176-a-sysml-form-speaks-sysml.spec.ts`

1. Add a SysML part "engine" typed by "Engine" and open its form.
2. Add a part "tank" and draw a line from it to "engine"; open "Style" in the line's form and pick
   "Connection".
3. Import a package of part defs and open it; zoom out once.
4. Make a part an action, a requirement and a start in turn; each time type into every field the form
   offers, save and open the form again.

Expected: the form is titled with what it is in SysML ("Edit part"), not "Edit box". Its "SysML
kind" comes first after the title, in groups (Structure, Interconnection, Requirements, Cases and
occurrences, Behaviour), not 43 kinds in one list under "Style", which a SysML box no longer has.
Each SysML field says its name over it ("Type", "Multiplicity", "Direction", "Short name", "Doc"),
not in a placeholder that typing takes away, and the direction reads whole ("None"). A kind is
asked only for what it keeps, so all that was typed is there when the form opens again: an action
and a requirement have no direction of their own, a start has its name alone. The line's form
asks for a name, as SysML names a connection, and no technology: C4's "What for?" and "How?" are
not asked. Its "SysML kind" and the chains of its ends say their names over them and read whole.
Delete stands in a row of no field, at the far end of the row of "Style". Zoomed out, a keyword
(«part def») stays 10 px of the screen or more, as a port's name does. A box with parts is marked
with a square in a square, in the key too (layers are "Model views"); the magnifier is "Open"
alone, 24 px of the screen or more. No console errors.

## J177 Words that say what they do

Test: `apps/web/e2e/j177-words-that-say-what-they-do.spec.ts` (its last test on the phone only)

1. Open the bookshop example. Open "More actions" of "Web Shop", then of "Card Processor"; press
   "Open System Context view".
2. On Home, as a first visit, look at the welcome.
3. On a phone, open the bookshop example. Unfold the key; tap "Customer".

Expected: a card's menu says its System Context as what it does, "Open System Context view", and
offers "Compare with Docker Compose" on a system with containers only ("Web Shop"), not on one
that has none to compare ("Card Processor"): it stood on every system of the landscape. The
welcome offers the short course by how long it takes, "Start the 3-minute course", not "Start How
courses work". On a phone each button of the tools and of the controls says what it does in a word
under its sign ("Shape", "Note", "Views", "Hints", "Fit") where it is 376 px wide or more, the
tools still keep to the screen, and the row of the header's buttons is 44 px wide as well as high
(the first row leaves its room to the open box's name). The selected card's bar says its labels
without an arrow, within the toolbar's row. The key unfolded covers cards: a touch of the
diagram folds it again. The bar of the selected card says how many of its line labels wait in
words, "2 labels", not a number and an arrow. No console errors.

## J178 Menus with a place for each thing

Test: `apps/web/e2e/j178-menus-with-a-place-for-each-thing.spec.ts`

1. Open the app, add a box and press "More" in the top bar; press Escape.
2. Open "More", then "Display"; press Escape.
3. Choose "Dark" in "Display", and open "More" again.
4. In another test, open the workspace menu; then the File menu's "Import", then its "Export".

Expected: "More" is a short list, seven entries at most: what the page does (the tour, the
courses, the lock, how Arrange lays out), "Display" and, without a server, the site. The themes
and the colour preview are not among them: they are in "Display", a list of their own with its
two groups, "Theme" (six) and "Colour vision" (five), the one in use ticked. "Display" says the
theme in use beside its name ("Light", then "Dark"). Escape closes the whole menu. A workspace
file has one place: the workspace menu ("Import workspace", "Export workspace"), where workspaces
are made, opened and removed. The File menu's Import and Export, about the diagrams of this
workspace, no longer list it a second time. No console errors.

## J179 A map that reads

Test: `apps/web/e2e/j179-a-map-that-reads.spec.ts` (its last test on the phone only)

1. Open the bookshop example and look at the key.
2. On a phone, open the bookshop example and look at "Recommendations".

Expected: the key draws a line's sample 28 px long or more, so that a relationship one level down
shows its long dash, its short one and the long one again, and does not read as a plain
relationship. The words of every entry, a line's or a card's, start in one place. On a phone, far
out, a name whose one word is wider than its card breaks into lines of about the same width,
with a hyphen where it breaks ("Recommen-" / "dations"), not "Recommendati" / "ons"; it never
leaves fewer than 3 letters on a line. A SysML port's name outside its box wraps far out rather than
reach past the room its box's owner keeps for it (J152). No console errors.

## J180 Import an Excalidraw drawing

Test: `apps/web/e2e/j180-excalidraw-import.spec.ts`

1. Open the app and add a software system "Already here". Press "File", "Import", then
   "Excalidraw".
2. Open a `.excalidraw` file: a frame "Checkout" round a blue rectangle "Cart" and an ellipse
   "Pay", a dashed red arrow "Goes to" bound from one to the other; under "Pay" a diamond with
   the text "Paid?" laid over it, which an arrow from "Pay" reaches without being bound; a text
   "Notes" on its own; Excalidraw's pink sticky note "Ask legal" right of the diamond; a
   scribble; a rectangle deleted in the drawing. Press "Import diagram", then "Close".
3. Undo.
4. Again, type something that is no drawing and press "Import diagram"; then paste elements
   copied in Excalidraw (`excalidraw/clipboard`) and press it again.
5. Open a drawing of Excalidraw for Obsidian (`.excalidraw.md`) as the plugin keeps it by
   default, packed (`compressed-json`), and import it.
6. Choose "Mermaid" in the import menu and paste the whole drawing.
7. Import a drawing whose shapes lie on each other: a yellow rectangle "Service" with two drawn
   under it, each 8 px further down and right, as a shadow is drawn; a rectangle "Notes" with a
   text of its own that starts in it and runs 40 px past its right edge; a rectangle "Far"
   1,000 px right of "Service".
8. Import a notes panel: a rectangle with a title "Requirements" and five lines written in it
   ("1. Users upload files" ... "# of Reads = # of Writes"), and a box "Far" 3,000 px to its
   right. Fit the diagram to the screen, far out; add a software system "Warehouse" with a long
   description and fit again.

Expected: the drawing is read off the page's thread; meanwhile "Import diagram" spins and says
it is busy. It comes in as it is drawn, as one change beside what is there, and a dialog
"Imported from Excalidraw" says what came and what was left out ("6 boxes, 2 connections and 1
frame came in, each where the drawing has it. 1 box is kept as drawn, marked red until it is
converted to a Drillgram shape. Nothing was left out."). "Cart", "Pay", "Paid?", "Notes" and "Ask
legal" are boxes, the scribble a box kept as drawn (J181); the deleted rectangle is none. "Pay"
is an ellipse, "Paid?" a diamond, "Notes" a text, "Ask legal" a sticky note of red paper (the
nearest of ours to its pink); "Cart" is filled blue, and "Pay", filled with nothing, has no colour.
"Checkout" is a frame round "Cart" and "Pay" (no box). "Goes to" is a connection, red and dashed;
"Pay" is connected to "Paid?". The cards stand as in the drawing: "Cart" left of "Pay" in one
row, "Paid?" under "Pay", "Notes" under "Cart" and left of "Paid?", "Ask legal" right of "Paid?"
and level with it; each as large as drawn where its text shows whole in it, so "Paid?" is taller
than "Cart". A sticky note lying on a shape is stuck on it. One undo takes it all back. What is
no drawing is said at the field and the dialog stays open; the copy and the packed drawing of
Obsidian come in as a drawing does. A drawing pasted where another format was chosen is read as
Excalidraw. An agent imports one with `import_diagram`, format `excalidraw`, and is answered with
the same words (J7). A drawing of 20,000 elements is read in about a tenth of a second. The
drawing with shapes on each other comes in as "4 boxes came in, each where the drawing has it.
Nothing was left out.": "Service" and its shadows are one box of the stacked shape ("processes")
round all three, and no box "Rectangle" comes; nothing is moved off another or spread apart, so
"Far" lies as many widths of "Service" to its right as drawn; the text over the edge of "Notes" is
a text box of its own, still over that edge. A text that runs past its box by a few pixels only,
or by blank lines at its end, is the box's text; what a text says shows as written, "1." and "#"
and gaps between paragraphs too, not as Markdown; an element turned in the drawing is turned.
Far out, the notes panel shows all five lines, small, under 10 px of the screen, as the drawing
does; "Warehouse"'s description, text of ours, waits there for the room to be read (J9, J98).

## J181 Figures of a drawing that are no shape of ours come in drawn, to convert

Test: `apps/web/e2e/j181-excalidraw-drawings.spec.ts`

1. Open the app. Press "File", "Import", then "Excalidraw", and open a `.excalidraw` file: a
   rectangle "API" with an arrow bound to a database drawn of its own figures, which Excalidraw
   groups (two ellipses and two lines, the text "Orders DB" in them); a scribble; an image (an
   SVG file of the drawing); the text "Notes" underlined by a line that joins nothing. Press
   "Import diagram", then "Close".
2. Press "Convert to Drillgram shape" on "Orders DB" and pick "Database (Basic)". Open the
   history.
3. Undo, redo, reload.
4. Import the drawing again; press "Convert to Drillgram shape" on the scribble ("Drawing") and
   pick "Box (Basic)".
5. Import a drawing of a tube of grouped figures round the text "Orders", "Kept", "Nightly", with
   one blank line after "Orders" and two after "Kept".

Expected: what a drawing has no shape of ours for comes in as it was drawn, rather than being left
out: the figures Excalidraw groups as one (a database of ellipses and lines, a load balancer, a
stick figure) are one box, named by the text among them; a free drawing ("Drawing"), an image
("Image") and a line or arrow that joins no two shapes ("Line", "Arrow", or its label) are a box
each. Such a box is a card that shows the figures as pure SVG (paths, ellipses, texts, the image),
where and as large as the drawing has them (a blank line in a text takes a line's room, as there),
outlined red and dashed, with the button "Convert to Drillgram shape". The report says so: "6 boxes
and 1 connection came in, each where the drawing has it. 4 boxes are kept as drawn, marked red until
they are converted to Drillgram shapes. Nothing was left out." An arrow bound to one figure of a
group joins its box ("API to Orders DB"). The line under "Notes" stays under it; a drawn card is no
reason to spread the cards. "Convert to Drillgram shape" opens the list of "Change kind…" (J122),
titled "Convert "Orders DB" to a Drillgram shape", where nothing is marked as what it is now (a
plain box can be picked too). Picked, the card is that shape, with its name, place and lines, and
red no more; the history says "Changed "Orders DB" from a drawing to a cylinder". One undo takes it
back to the drawing. Kept over a reload. An agent reads the drawing of such a box (`svg`) and
converts it with `change_box_kind` (J7).

## J182 Import a draw.io diagram

Test: `apps/web/e2e/j182-drawio-import.spec.ts`; iPad and iPhone: `apps/apple/DrillgramUITests/ImportJourney.swift`

1. Open the app and add a software system "Already here". Press "File", "Import", then
   "draw.io".
2. Open a `.drawio` file of two pages. The first: a swimlane "Backend" round a blue rounded
   rectangle "Web App" (its label HTML, "Web <b>App</b>") and a cylinder "Orders DB", a dashed
   edge "Reads from" between them; an AWS icon "Resize" of a library we have no shape for, with an
   edge from it that ends nowhere; an image draw.io holds; a text "Notes". The second, "Other",
   a box "Elsewhere". Press "Import diagram", then "Close".
3. Undo.
4. Again, type `<mxfile><nothing/></mxfile>` and press "Import diagram"; then paste the same
   file with its pages packed (draw.io's "Compressed"), and import it.
5. Choose "Mermaid" in the import menu and paste the whole file.

Expected: the diagram is read off the page's thread; meanwhile "Import diagram" spins and says it
is busy. Its first page comes in as it is drawn, as one change beside what is there, and a dialog
"Imported from draw.io" says what came and what was left out: "6 boxes, 1 connection and 1 frame
came in, each where the diagram has it. 3 boxes are kept as drawn, marked red until they are
converted to Drillgram shapes. Left out: 1 other page ("Other") and 1 outline colour." Shapes we have are ours, with
their outline, nearest fill and place: "Web App" a box filled blue, "Orders DB" a cylinder,
"Notes" a text; "Backend" a frame round them; "Reads from" a dashed connection from "Web App" to
"Orders DB", which stand side by side, level. What we have no shape for comes in kept as drawn
(J181), red with "Convert to Drillgram shape": "Resize" (an outline of its size and colours with
its label: the icon's figure is draw.io's, not the file's), the image ("Image", as the file holds
it; an image draw.io only links to is never asked for) and the edge that ends nowhere ("Arrow").
"Elsewhere" does not come. One undo takes it all back. What is no draw.io diagram is said at the
field and the dialog stays open; a packed file comes in as a plain one. A `.drawio.png` (exported
with "Include a copy of my diagram") comes in as the file it carries; a PNG that holds no diagram
is said at the field. A file pasted where another format was chosen is read as draw.io. An agent
imports one with `import_diagram`, format `drawio`, and is answered with the same words (J7).

## J183 Icons of your own

Test: `apps/web/e2e/j183-icons-of-your-own.spec.ts`; also in `browser-only`; iPad and iPhone: `apps/apple/DrillgramUITests/IconJourney.swift`

1. Open the app and add the software systems "Billing" and "Shipping". Open the icons of
   "Billing" and press "Import icons…".
2. Choose two SVG files as an editor saves them, `billing.svg` (with a script and an event
   handler in it) and `Shipping.svg`, and a file `readme.svg` that is no SVG. Name the set "Acme
   symbols", give it the prefix "acme", the licence "Own work" and the author "Acme Ltd"; press
   "Import".
3. Point at "acme:shipping", then press "acme:billing"; press Escape.
4. Reload.
5. Ben comes into the room: a member of the workspace with a server (J134), by the link without
   one (J19). He opens the icons of "Shipping", chooses "Acme symbols" and presses "acme:billing".
6. Export the diagram as SVG.
7. Open the icons of "Billing", choose "Acme symbols" and press "Remove from the workspace". Undo.
8. In another workspace, import a file that is no SVG; then a set under the prefix "aws"; then
   one under a prefix the library holds for another set, and under a prefix of its own.
9. Give a code element an icon of its own and remove its set from the workspace.

Expected: the files are read and cleaned off the page's thread: "2 icons are ready: billing,
shipping." and, left out, "readme.svg: This is no SVG."; the dialog says the icons are cleaned
and that the set goes to this browser's library (the space's, J184, for a workspace in one). The
prefix is made of the name ("acme-symbols") until it is typed. "Import" spins while it works. The
set is a tab of its own after the app's, chosen, with its two icons and, under them, "Acme
symbols · Own work · by Acme Ltd"; under the pointer an icon says its whole name, set, licence and
author. Pressed, the icon goes into the workspace and onto the card as one change; it is drawn,
and nothing of the file ran. After the reload it is there. Ben sees it on "Billing" and finds
"acme:billing" under "Acme symbols", but not "acme:shipping", which is only in Ada's browser;
what he picks Ada sees. The export draws the icon as a picture of its own and names its set,
licence and author in its `<metadata>`, and holds no script. Removed from the workspace, the
set goes, for Ben too: each card that carried one of its icons shows a dashed placeholder that
says the icon's name, as large as the icon was, also in the smaller row of a code element. Undo
brings it back. A file that is no SVG leaves nothing to import; the
prefix of one of the app's sets is refused at its field, and so is the prefix the library holds
for another set ("The library holds another set with the prefix "ours": Ours, Own work."),
which comes in under a prefix of its own. A refusal that only the press finds (the server's,
after somebody else's import) is said on an error card.

## J184 A space's icons

Test: `apps/web/e2e/j184-a-spaces-icons.spec.ts`; with a server only

1. Ada makes the space "Platform" with Ben as an editor, and the workspace "Checkout" in it. She
   adds "Storefront", opens its icons and presses "Import icons…".
2. She chooses a set in Iconify's JSON form (three icons, "Demo Icons" by "Demo Studio", MIT)
   and presses "Import"; then closes the picker.
3. Ben opens "Checkout", adds "Payments", opens its icons, chooses "Demo Icons", types "lea" and
   presses "demo:leaf".
4. Ada moves "Checkout" to no space from Browse and opens it again; she opens the icons of
   "Storefront" and chooses "Demo Icons".

Expected: in a workspace of a space the import fills the library of the space ("the library of
the space Platform"), and the set's name, prefix, licence and author come from the file. The set
is a tab with its three icons; nothing of it is in the workspace yet, so there is no "Remove from
the workspace", but "Remove from the space" for its owners and editors. Ben finds the set in the
workspace: it is the space's. His pick copies the icon into the workspace and both see it on
"Payments". Out of the space, the workspace keeps the icon, drawn as before; the space's library
is not offered any more, so "Demo Icons" holds only the icon the workspace has. An agent without a tab finds the space's icons too (J201,
step 10), where its person is a member of the space.

## J185 A Mermaid diagram comes in as it is written

Test: `apps/web/e2e/j185-mermaid-as-written.spec.ts`

1. Open the app. Press "File", "Import", then "Mermaid", and paste a flowchart with a front
   matter titled "Checkout", laid out left to right: "Cart" filled light green by its `style`,
   "Pay" a stadium filled light red by its class (`classDef warn`, `:::warn`), "Mail" a cylinder;
   "Cart" to "Pay" with the text "pays", "Pay" to "Mail" dotted (`-.->`), "Cart" to "Mail" dashed
   and blue by its `linkStyle`; a `click` on "Cart". Press "Import diagram", then "Close". Undo.
2. Import a class diagram: a namespace "Ordering" round "Basket" and "Item", "Basket" made of
   "Item", a note "Prices include VAT" on its own. Then a state diagram: "Shut" to "Ajar" on
   "push", a note "Beeps after a minute" right of "Ajar".

Expected: what the text says comes in where Drillgram has a place for it, as a drawing does (J180):
"Cart" filled green and "Pay" red (the nearest of our colours), "Pay" a stadium, "Mail" a cylinder
without a fill; "pays" on its line; "Pay" to "Mail" dotted; "Cart" to "Mail" dashed and blue. A
dialog "Imported from Mermaid" says what came and what was left out: "3 boxes and 3 connections
came in, laid out by Drillgram. Left out: the direction "LR" and 1 click action." One undo takes it
back. The namespace is a frame round its two classes and the note on its own a sticky note ("3
boxes, 1 connection and 1 frame came in, laid out by Drillgram. Nothing was left out."); the
state's note is a sticky note stuck on "Ajar". What has no place in Drillgram is never dropped
without a word: a direction other than top to bottom, thick arrows, ends other than one arrowhead,
an arrow to the node it leaves or drawn twice, links and subgraphs that only lay out, styles of
outlines and text, icons, pictures, animations, click actions and links, a sequence diagram's
notes, boxes, highlighted stretches, numbers, activations of its own and menus, the accessible
title and description, a front matter's settings; Mermaid C4 as anyone writes it (every element
and relationship macro, named arguments, styles and tags as fills, colours and dashes, more than
one boundary as frames) says, counted, all it read but did not keep. A text the D2 import reads
says the same, "Imported from D2"; a Docker Compose file brings its services and says nothing.
An agent's `import_diagram` answers with the same words (J7).

## J186 D2 written anywhere comes in as it is written

Test: `apps/web/e2e/j186-d2-from-anywhere.spec.ts`

1. Open the app. Press "File", "Import", then "D2", and paste D2 as its own examples write it:
   `direction: right`, a title as a text near the top, "Customers" a person, a container "Shop"
   round "Web App" (filled light blue) and "Orders" (a cylinder), "Web App" to "Orders" reading,
   its stroke red and dashed, "Customers" to "Web App" browsing, a tooltip on "Customers". Press
   "Import diagram", then "Close".
2. Open "Shop".
3. Open the app afresh and import Drillgram's own D2 of a UML class "Order store" drawn as a cylinder;
   open its form ("Edit") and press "Save" with nothing typed.

Expected: D2 of any tool is read, not only what Drillgram's export writes (which still comes back
exactly): "Customers" is a person, "Shop" a box with "Web App" and "Orders" inside, its line from
"Customers" shown one level up ("browses"); the title is the diagram's, no box. Inside "Shop",
"Web App" is filled blue, "Orders" a cylinder, "reads" red and dashed. A dialog "Imported from D2"
says "4 boxes and 2 connections came in, laid out by Drillgram. Left out: the direction "right" and
1 tooltip." Only the root board is read; layers, scenarios and steps, imports, icons, tooltips,
links, positions, sizes, other styles and arrowheads are counted in the report, never dropped
without a word. `sql_table` is a table with its columns, `class` a UML class, a whole
`sequence_diagram` a sequence diagram. The reader comes when it is first needed. An agent's
`import_diagram`, format `d2`, answers with the same words (J7).
"Order store" is a cylinder, and is one still after its form was saved.

## J187 Import PlantUML

Test: `apps/web/e2e/j187-plantuml-import.spec.ts`

1. Open the app and add a software system "Already here". Press "File", "Import", then
   "PlantUML", and open a file `shop.puml`: a class diagram titled "Shop", "Order" filled light
   blue with "+total : Money" and "+place()", "Order" realizing the interface "Payable", made of
   "Line", and an arrow "belongs to" to "Customer" written `-[#red,dashed]->`; a note "Checked
   nightly" right of "Order" and a `skinparam`. Press "Import diagram", then "Close". Undo.
2. Import PlantUML again and paste C4-PlantUML (`!include <C4/C4_Context>`, `Person(...)`). Press
   "Import diagram".
3. Paste instead a sequence diagram: "Alice" says "hello" to "Bob", "Bob" answers "hi". Press
   "Import diagram", then "Close".
4. Import "Mermaid" and paste the class diagram of step 1. Press "Import diagram".
5. In a new workspace import PlantUML and paste a port "Door" with a component "Shop" inside it,
   and after it the component "Shop" with the port "Door" on it. Press "Import diagram", then
   "Close". Reload the page.
6. In a new workspace import a package "Shop" with the components "Orders", which has the port
   "api", and "Stock". Open "Shop".
7. In a new workspace import a deployment diagram: the node "App server" with the node "JVM",
   the artifact "shop.war", deployed on that (`..>` `<<deploy>>`), and the component "Orders" with the port "api";
   the node "DB server", joined to "App server" ("JDBC", "1" to "*"); a note "Nightly" on it. Open
   "App server".

Expected: PlantUML of any tool is read, each of its UML diagrams in the notation of its kind,
which PlantUML tells by what the text says (class and object, use case, component and deployment,
state, activity in its new syntax, sequence, timing, interaction overview). The file is read off
the page's thread: "Import diagram" says it is busy until the diagram is in. "Order" is filled
blue with its attribute "+total: Money", "Checked nightly" a sticky note, "belongs to" red and
dashed; "Already here" stays. A dialog "Imported from PlantUML" says "5 boxes and 3 connections
came in, laid out by Drillgram. Left out: 1 skinparam." One undo takes it all back. C4-PlantUML is
refused in words ("C4-PlantUML is not read yet: import the diagram as Mermaid C4 or as D2
instead") and the text stays in the field; so is the old activity syntax and any diagram that is
no UML (`@startmindmap`). The sequence diagram is one of its own, which opens, with the messages
"hello" and "hi": "2 boxes and 2 messages came in, laid out by Drillgram. Nothing was left out."
PlantUML pasted under another format is read as PlantUML. A box or a port the text puts in or on
something that stands in or on it stays where it stood first: "Door" comes in at once with "Shop"
inside, the report says "Left out: 1 port on a box it holds, kept where it stood first.", and
"Door" is there after the reload. A port stands on its component wherever that is: "api" on the
border of "Orders" inside "Shop", not on the package. A deployment diagram is in UML's notation:
its nodes 3D boxes, "JDBC" a communication path, "shop.war" «artifact» with its line «deploy»,
"api" on the border of "Orders" inside "App server". What has no place in Drillgram
(skinparams, styles of outlines and text, hidden links, ends Drillgram does not draw, ...) is
counted in the report, never dropped without a word. An agent's `import_diagram`, format
`plantuml`, answers with the same words (J7).

## J188 The page draws text with the fonts the core measures with

Test: `apps/web/e2e/j188-static-fonts.spec.ts`

1. Open the app and add a container "Shop" with the text "Takes the orders" and the
   technology "Go".
2. Add a piece of code (J46): "Add shape", "Code", "Add Go", the text "Total Money", a line `---`
   and "Place() error", the title "Order".
3. Export the diagram as SVG.
4. Open a diagram whose fonts do not come.

Expected: every text of the page is drawn in the static instances of Geist and Geist Mono that
the core measures text with (#118), never in the variable font, which the page no longer
declares, nor in the system's monospaced font: "Shop" and its text in 'Geist Static', its type
line and the members of "Order" in 'Geist Mono Static'. The page declares each subset at each
weight the core has (Geist at 400, 500 and 600, Geist Mono at 400 and 600) under its
`unicode-range`, and the faces the cards use have loaded. In Chromium and WebKit a text is as
wide in the page as the core says, in every role at every weight (within 0.15 px:
`packages/core/js/__tests__/textBrowser.spec.ts`). The SVG names the same families and carries
the faces its texts use, as woff2 inside the file: Latin alone for a diagram written in Latin. Opened
in a browser, each text in it is as wide as its letters are, to a tenth of a pixel. Without
its fonts the diagram is drawn in one of the machine's, with no error of the page.

## J189 The core arrives with the app

Test: `apps/web/e2e/j189-the-core-arrives.spec.ts`. The copy the browser keeps in Chromium only, and
in the app without a server, whose workspaces open without a network.

A workspace opens on the core in Rust, once that has loaded
([core.md](agents/core.md#loading-it-in-the-web-app-119)).

1. Open a workspace while the core is still on its way; then it comes. The same while the page of
   the editor is on its way too, from Home and by its address.
2. Open one where the core does not come, or comes broken. Press "Try again" while that is still so,
   close the card, and when the core is there again press "Try again" on the page. Another time press
   it on the card.
3. The same where the file is gone (404), as after an update of the site; and in a browser without
   WebAssembly, which then gets it.
4. Leave the page while the core is on its way. Go back to Home while it is, and it fails; and while
   it is, and it comes.
5. Without a server: join a shared session (J19) in a browser whose core does not come, then
   "Try again".
6. Ask for the core's file, and for the notices.
7. Without a server: add a person and reload without a network. Break the core in the browser's copy
   and reload, then again without a network. Update the site, every file under a new name, and
   reload; then reload without a network.
8. A diagram is edited by a part of the core of its own, which comes once it is drawn: open a
   workspace with a card by its address, then from Home. Another time that part does not come. And
   once more: add a card while that part is on its way, another as it comes, a third after it, undo
   and redo; then break it, add a fourth, undo, redo, and reload.
9. While that part is on its way, in the bookshop example: press a card and pull at it, add a card, undo and
   redo, open "Web Shop" and begin to write another name for a part of it. Then it comes. Write on, undo, go
   back, undo, move a card and undo that.
10. Have it come while the hand moves the view, another time while it draws a frame around two cards; let go, and
    move one of the two. With a second person at the workspace: while the hand holds the view and that part waits
    for it, the other person moves a card and adds one, and another as the hand lets go. Then both add one; reload.

Expected: the page says at once "Opening the workspace. Drillgram is still loading.", with its
spinner, and opens the workspace when the core is there. A core that does not load is said on a card,
top right, with "Try again", which stays until it is pressed or closed: "A part of Drillgram did not
load. Check the connection, then try again.", "A part of Drillgram arrived broken. Try again to fetch
it anew.", "Drillgram was updated since this page was opened. Try again to load the page anew." (that
press loads the page) or that the browser does not run WebAssembly. The page says "The workspace did
not open" with "Try again" as well; nothing opens without the core. The press shows the spinner at
once. Leaving is no error: no card, nothing on the console, and who went elsewhere is not in the
workspace for the others. A guest without the core joins nobody. The file is fetched once a page,
packed, and kept for good by our server; `THIRD-PARTY-NOTICES.txt` names the crates in it. The
browser's copy holds the core and opens the workspace without a network; broken there, it is fetched
anew without a word and the copy is whole again. After an update new code asks for its own core, and
the copy answers whole: old page, old code, old core. The part for a canvas is asked for once, after
the card is drawn, and not on Home; it is in the copy too. Where it does not come nothing is said, and
the diagram is drawn and changed as before. Where it comes, the changes are made in it from then on, and
in the first core again once it breaks, without a word: every card is there once, after the reload too.
Until it comes all but moving, resizing and drawing a line is done at once, and a pull says why nothing moves.
As it comes nothing on the screen jumps, the name being written keeps its words and the keyboard, and what was
done before is undone after, step by step. It waits for a hand that holds the view or a frame, and takes over once
that lets go: the view stands where the hand left it, and the cards in the frame are selected and go together. What
somebody else changes meanwhile is seen at once, and is there for both, once, at the same places.

## J190 One kind of thing is selected at a time

Test: `apps/web/e2e/j190-one-kind-of-thing-selected.spec.ts`

1. Open the app, add "Shop", "Payments" and "Stock" and connect "Shop" with "Payments" ("Pays
   with"). Press the line, then "Stock" with Ctrl held; the same with Shift.
2. Press "Stock", then the line with Ctrl held, then Delete. Undo.
3. Draw a rubber band (Shift held) around "Shop" alone, then one around "Shop" and "Payments". Press
   the line and draw one that takes no card.
4. Add a card, select it, undo and redo. Press the line, undo until it is gone, redo, press
   Delete. Delete the line with its key and undo.
5. On a sequence diagram press a message, then a lifeline with Shift held; press the message and
   draw a rubber band; press it, undo until it is gone, redo.

Expected: cards are selected, or one line is chosen, or one item of a sequence or a timing diagram:
never two of these, so Delete deletes what was selected last and nothing besides. Cards added with
Ctrl or Shift or taken with a rubber band let the line or the item go; a line pressed lets the cards
go, with Ctrl or Shift held too. A rubber band takes the cards and not the lines between them, and
one that takes no card lets go of everything, as a press on the empty canvas does. What a step in
the history takes away is let go: it is not selected when it comes back, a line and a message as
little as a card, and "Delete" is grey.

## J191 What the core cannot do

Test: `apps/web/e2e/j191-what-the-core-cannot-do.spec.ts`. What reads or writes the log through the
API only with a server, the guest only without one.

Workspaces are open on the core in Rust (J189). The test makes
the core break, as a mistake in it would, and refuse a change; and it writes a change to the log that
only a later version knows.

1. Open a workspace whose log holds such a change; press "Try again".
2. In an open workspace add a person; before that is written, such a change reaches the server.
3. With a server, let nothing be written; add a person, then rename a box so that the core breaks.
   Press "Try again", rename the box to something else and reload.
4. Without a server: as the guest of a shared session (J19), rename a box so that the core breaks,
   with Enter; then "Try again".
   Do the same with a box about to be added, whose place the core is asked for first, and
   with a box about to be opened.
5. Rename a box so that the core refuses it; add one that it refuses; add a person and reload.
6. In an empty workspace, press "Bring the diagrams of this browser" (J61), of which the core refuses
   the second change; reload.
7. Gather a landscape (J99) from two workspaces, one of which holds a change of step 1.

Expected: a log the core cannot read is never opened, half shown or written to: a card, top right, says
"This workspace holds a change that this version of Drillgram cannot read. Nothing of it was
touched." and the page says "This workspace needs a newer Drillgram"; its "Try again" loads the page.
Arriving in an open workspace, it closes the editor with the same words, and what was not written yet
stays in the browser. A core that breaks closes the editor too: "Something in Drillgram broke, so it
stopped here. What you did is kept, perhaps without your last change.", on the page "Drillgram had to
stop". "Try again" opens the workspace on a new core, with no page load; what waited is there, once,
and is written. A guest has left the session for the others, joins with one press, and the Enter that
broke it joins nobody. A change that the core refuses is said ("Drillgram could not make this change.
Everything is as it was."), all is as it was, and the editor goes on; a card that says that earlier changes
wait to be written stays beside it. Of a workspace brought from the
browser that it refuses nothing comes in, and it is offered still. A workspace that the core cannot
read gives a landscape nothing, the others do, and a card says "Core team holds a change that this
version of Drillgram cannot read. What came from it stays as it was."; where the core breaks over it, the
card says instead that something in Drillgram broke over it.

## J192 Looking around a diagram

Test: `apps/web/e2e/j192-looking-around-a-diagram.spec.ts`

Played in the viewer (J80), and in a locked workspace of the editor but for step 6: the editor leaves the view of a diagram that is in sight where it is.

1. Open a file with a person, a system, a system with a colour and an icon of its own in a frame,
   and two lines, one with a label.
2. Drag the empty canvas, then a card. Turn the wheel; turn it with Ctrl over a card. On a touch
   screen drag with one finger and pinch with two.
3. Press "Zoom out", "Zoom in" and "Fit to screen".
4. Open a file with 240 cards. Zoom out as far as it goes, then in as far. Search the last card.
   Open one as large, some joined to the next card but one, and move on while its lines are laid.
5. Look at the first file in a dark theme.
6. Open a box whose parts are joined by a line that runs round the part between them, the engine
   that lays it coming late.
7. Open a file whose card has an icon the app does not have.
8. Open a file with a person, a system with two parts and a link in its text, another system, a
   frame around the systems and two lines. Read it with a screen reader.
9. With the keyboard: Tab to the cards, the arrow keys to the next one, Tab to its link and to the
   lines, the arrow keys along them, Tab out and Shift+Tab back. Select a card with Space, let it go
   with Escape; open the system with Enter and go back up with Alt and the up arrow. Turn the
   wheel until all cards are out of sight and press an arrow key, for each of them.
10. Press a card, another, one more with Ctrl, then the empty canvas; press the link; press the
    system's magnifier, go back, and double-click it (two taps on a touch screen).
11. Drag the canvas until a card is out of sight. Drag in the minimap, turn the wheel over it, select
    a card, set a camera mark, open the box. Fold the key.
12. Open a sequence diagram with an alternative in it, and a timing diagram with a constraint: press a
    message, the fragment, a card, a change of state, the constraint, the empty canvas; do it with Tab
    and Enter.
13. Open a flow drawn as a sequence and play it.
14. Open a box whose own connection runs to its frame; select its part, then press that line.
15. Open a file with a sticky note stuck on a system, a figure kept as it was drawn (J181) and a
    command in a text wider than its card. Press the link on the note; Tab to the command and press
    the right arrow.
16. Open a file with a system that has a decision, a state machine's start and a decision of an activity.
    Select each.
17. On a phone, open a file with ten cards in two columns, the first row in a frame that says what it is, and
    one with 18 cards.

Expected: the whole diagram is shown, every name on the screen. The view goes with the hand to the
pixel, whether it starts on the canvas or on a card; the wheel moves it half as far as it turns, and
with Ctrl it grows about the pointer: what is under it stays there. "Fit to screen" shows it all as
it opened. A large diagram is read near, and the search brings a card to the middle. Its
lines in sight go round the cards before all the others are laid, those that come in sight too, and
stay as they are once all are. The canvas that
paints the diagram has only what is on the screen in the page, and from afar a bar where the
small print stands, with every name as text; it takes the colours of the theme, but a card of a
colour of its own stays light with dark ink. The console says nothing. However late the lines are
laid, the diagram opens as "Fit to screen" shows it. The missing icon is a dashed square that says its name, on the card and in the key.
A screen reader finds each card by its name, with what it is, its text said once and whole, its link
and its button "Open Online Shop, 2 parts", each line as "Customer to Online Shop: Places orders in"
and the frame's name; what is painted says nothing beside it. The cards are one stop of Tab and the
lines the next, the focus is seen, and a card out of sight comes to the middle with it. Enter opens a
box with the keyboard on its first part; back up it is on the box again. A press selects a card
alone, with Ctrl one more, on the empty canvas none; the link opens in a page of its own, which is
not told where from.
The minimap comes, top right, once a card is out of sight, and has every card where it stands, the
selected one in a colour of its own, the marks, the frame of an opened box, and a veil over what is not
on the screen. What is on the screen goes with a drag in it, with a finger too, and the wheel zooms about the middle. The
key names what is on the diagram, and folds to its head.
A message, a fragment, a change of state and a constraint are buttons by what they are ("Customer to
Shop: order()", "Fragment alt", "State Waiting of Customer at 3"), one of them or the cards selected
at a time, and it is seen; one out of sight comes to the
middle with the focus. Inside a fragment a press goes through to what it stands around. The step of
a flow that is on stands out, the others step back. A line to the frame lets the cards go when it is
pressed, as another line does, and like it is drawn twice as wide while it is chosen. The note is read with its link and says what it is stuck on; the
figure has "Convert to Drillgram shape" under it, which is off where nothing can be changed. The badge
of a decision, a card's tools and the marks on it stand near it. The
command scrolls with the arrow keys, and is seen as it scrolls (in Chromium, the one browser that
brings the keyboard to what scrolls); left, it begins at its start again.
Far out a frame's name goes up past its frame (J136): that of a frame at the top stands clear of the title,
where all is shown and where a part is.

## J193 Moving cards on a diagram

Test: `apps/web/e2e/j193-moving-cards-on-a-diagram.spec.ts`, and
`apps/web/e2e/j193-a-hand-on-a-large-diagram.spec.ts` for step 10

1. Open the bookshop example. Press a card, another one, one more with Ctrl; a line; a card; the empty
   canvas. Hold Shift and draw a frame around two cards.
2. Hold "Customer" and move it to the right, let it go; undo, redo, reload.
3. Draw a frame around two cards and move one of them; undo. Select one card and move another one. Hold
   Ctrl (Cmd on a Mac) and move the first one.
4. Open "Web Shop", hold the part furthest to the left and move it further left; let it go.
5. With a second person at the workspace, who has it open in a browser of theirs, move a card up.
6. Lock the workspace and drag a card.
7. Press Escape with a card in the hand. Before the core's part for a
   canvas has come, look at the diagram, near and far out, draw a frame around two cards and move a card.
8. In a workspace of three cards, two of them joined, move the third down and let it go with the hand on the
   toolbar; move it up again. Move the view with the hand over the toolbar.
9. In a workspace of two cards, move the second under the first and let go. Take it, move it out and back, and
   let go.
10. With 140 cards, near and far out: press a card; drag it and let it
    go; press the empty canvas and turn the wheel. With 600 cards: zoom from far out to near, and from near
    to far out. With 480 cards: fit the diagram to the screen; open a card and go back.

Expected: one card is selected, then several; a line lets the cards go and a card the line; the frame
selects the cards wholly in it and no line. A card goes with the hand on the grid, its lines with it,
an outline where it will land and a guide through the cards it is in line with; let go it stays
there, in one step to undo, and after a reload too. Selected cards go together, each to its own
place on the grid, without an outline; one that is not selected goes alone and is selected then, and with
Ctrl held it goes with those that are. The
frame of the opened box reaches as far as the card in the hand. The move is one change of the
history, is saved, and the other person sees the card where it was let go. A locked diagram moves as a
whole. Escape puts the card back and nothing has happened. Before the core's part is there a frame selects its
cards as always; a card says that it cannot be moved yet and stays under the hand's place, and as that
part comes it does not jump, nor does any word on the diagram, each drawn as wide as it was measured. No
words of the panels are selected by a hand that goes over them.
A screen reader is told where a card was let go ('"Bank" moved down and left, below "Shop".'), or that it
stayed where it was; not where an error card says why it stayed (J23).
On the large diagram each of these is work for a few cards, not for all: what the browser styles, paints,
measures and takes away is counted, not timed. At rest it does nothing. A zoom has the browser style some
1,200 elements with each frame, what is nearest to the middle first, and at one of its steps the button of
each card with them. The cards that are left go in one go, those that come back come in pieces, what is in
sight first.

## J194 Drawing a line

Test: `apps/web/e2e/j194-drawing-a-line.spec.ts`; iPad and iPhone (steps 1 and 2 without the reload, the self-line and the press): `apps/apple/DrillgramUITests/LineJourney.swift`

What the form of a new line asks for is J2's, a line
that is refused J49's, a line from a state to itself J105's.

1. Open the bookshop example. Take hold of the handle on the right side of "Customer" and move to
   "Support Agent"; let go; undo, redo, reload.
2. Let a line go on the empty canvas; take one a little out of "Customer" and back onto it; press the handle and
   let go.
3. Take a line to the edge of the canvas and wait.
4. Press Escape with a line in the hand. Draw a line before the
   core's part for a canvas has come, and one after it failed to load.

Expected: a line goes from the card to the hand, and the card that
would take it has a ring. Let go it joins the two cards, in one change of the history and one step to undo,
and is there after a reload. Step 2 makes no line and says nothing. At the edge the view goes along until
the line is let go. Escape calls the line off. The handles are there from the start, so that none comes under a
finger on its way to a line; while the core's part is loading, and where it did not load, a line says why
there is none.

## J195 Other formats come when they are asked for

Test: `apps/web/e2e/j195-other-formats-come-when-asked-for.spec.ts`

What reads and writes the formats of other tools is no part of the page a workspace opens with. What an
import brings in is J15's and those of its format, what an export writes J5's.

1. Open a workspace, add a system. Open the File menu, import a Mermaid flowchart, export one.
2. Do the import on a slow line, before that part has come.
3. Do an import, an export and "Compare with Docker Compose" while the part does not come, then let it come and
   press "Try again". Do the same with the file a PlantUML import works in.
4. Do an export after the app was updated, where the site has the page's file no more.
5. On the first visit, once the page has been still for a moment, take the network away; import and export. Reload,
   take it away again, and do the same with other formats.

Expected: the diagram is there before the part is, which comes once: as the File menu opens, or by itself behind
all that the diagram needs. While an import waits for it its button says so at once and is not pressed twice. Where
it does not come, a card says so and has "Try again"; an import says it in its dialog, at the text, which stays.
"Try again" does what was asked, on the same page. After an update it says that, and loads the page anew. Without
a network all of it works as with one.

## J196 Writing Markdown with the pad (iPad and iPhone)

Test: `apps/apple/DrillgramUITests/MarkdownPadJourney.swift`

The app for iPad and iPhone (#105, #122). A card's text is Markdown; the fields that take it (a box's
"Description", a sticky note's "Text") have a pad in the keyboard's place.

1. Open the example, press Edit and select "Ad Network". In "Description", press "+ lines" over the
   keyboard; select all with the pad and delete it. Swipe to the first page; press "Aa" to have the
   keyboard back.
2. Type "Prices"; on the pad press H2. Type a new line and "Fast", press Bold; Undo and Redo in the bar.
3. Type " delivery", a new line and "one"; press the bulleted list. With the keyboard, Return, "two",
   Return twice and "Our site"; press Link and type an address. Press the round button that ends the
   typing.
4. Add a sticky note and press Bold on its text, selected as it comes.
5. At the largest text in the dark, and lying on its side, look at both pages.

Expected: each key writes the Markdown its name says around the selection or the word (`## Prices`,
`**Fast**`, `- one`, `[site](https://example.org)`); the key of the cursor's line kind and the marks
it stands in are shown as on; Return in a list item starts the next one, twice it ends the list with
a blank line; an undo takes back one press. The card reads "Prices, Fast delivery, one, two, Our site",
its marks gone. The note reads "**Sticky note**". Every key is at least 44 points and in the window,
at any text size and turned; the table is dimmed (the core here does not size a card with a table).

## J197 A large change

Test: `apps/web/e2e/j197-a-large-change.spec.ts`. Also on the project `browser-only`.

1. Import an Excalidraw drawing (J181) that has one image as large as a drawing may have: 8 million
   characters, some 6 MB of a file. Add a person. Open the workspace in another browser.
2. Import a drawing of three images of 6 million characters each. Then one with a small image, in the
   same dialog, and add a person.
3. A proxy in front of the server takes a megabyte at most and is slow. Import a drawing of 2 million
   characters; while it is on its way rename its box, add a person and rename a box from before.
4. A browser of an earlier release waits with such a drawing and a person made since, which the server did
   not take. Load the page again; and once more, with the proxy in front.
5. Import a workspace file that holds a change of 18 MB, from before there was a limit.
6. Type something into the dialog of "Excalidraw", open the drawing of step 2 there and press "Import diagram" at
   once. Then press "Paste text instead". The same with the text of that drawing pasted over what was typed.

Expected: 1. The other browser has the image, whole, and the person. Nobody is told that the server
does not answer. 2. The dialog says that this is too large for one change, which may be 16 MB at most, that nothing was
changed, and to use smaller images; the small one comes in, and it and the person are kept. 3. The drawing goes, and the
new name of its box with it; a card says that this server does not take a change as large, that it was taken back
with what needs it, each named, and that the rest is kept: the person and the other new name are there, an undo takes back the
last of them, and another browser has both; the card stays until it is closed. 4. What waited is written, in the other browser too; behind the
proxy the drawing is taken back with a card and the person is written. 5. Without a server it opens whole, is changed, undone
and exported with all its images; a server does not take it, says so on a card, and no half of it is left.
6. The dialog names the file and its size ("plan.excalidraw", "18 MB") where the field was, as the text of a file goes into the field
only up to 50,000 characters, in every format; the press is answered at once, and the file stays named under what is said of it, which
says file and line ("robots.sysml, line 3, column 19: …") where it does not read, as there is no text for the cursor to stand in.
"Paste text instead" takes it out: the field has what was typed before. A text pasted is named alike ("Pasted text", "18 MB") where the field
is empty or all of it is selected; put into other text it goes where the cursor is, however long.

## J198 Drillgram drawn in Drillgram

Test: `apps/web/e2e/j198-drillgrams-own-diagram.spec.ts`. That the pictures and the README are of the
diagram file, and that what it draws of the code is in the source, is a unit test:
`apps/web/src/own-diagram/__tests__/ownDiagram.spec.ts`.

1. Open the site of Drillgram's own diagram (`deploy/pages/site.mjs` puts it together, as the workflow
   `pages.yml` does), on a static host that has it under `/drillgram/`.
2. Open "Drillgram", then "Server", then "Store".
3. Open the site again and go to the view "On iPad and iPhone"; open "Installed App", then "Apple App". The
   same with "On Cloudflare", "Worker" and "Edge Worker", and with "Self-hosted with Helm", "App Pod" and
   "Server".
4. Press each picture of the README.

Expected: 1. The System Context view of Drillgram is there at once, read-only, without a sign-in. 2. Its
containers, then the components of the server, then the tables its store keeps: C4's four levels. A box that
opens into a diagram is drawn as a stack of sheets, and the key says so. Nothing is asked for outside `/drillgram/`. 3. The three
ways to run Drillgram are tabs beside the context, a deployment view each; in a node stands the container
itself, which opens into its components from there too. 4. Each opens the diagram it shows: the same title and
the same boxes.

## J199 A workspace kept in a git repository

Test: `apps/web/e2e/j199-sync-with-git.spec.ts`, with a server only. The git host is OpenSSH's server and
git on the same machine, one for each test (`apps/web/e2e/support/gitServer.ts`).

1. Draw two boxes. Open "Sync with git…" in the File menu, give the repository's SSH address and press "Next".
   Press "Connect" before the key is let in, then let it in and press again. Add a box and press "Sync now", twice.
2. Somebody without an account commits a new box to the file and pushes. Press "Sync now".
3. The same person renames a box in the file, while it is deleted in the app. Press "Sync now". Load the page
   again, press "Open as a workspace" on the notice, go back and close the notice.
4. The git host shows another key than the one accepted. Add a box and press "Sync now"; an editor of the
   workspace opens "Sync with git…"; then the owner presses "Accept the new key", and "Disconnect".
5. Give an address of the web (`https://…`), and one in a private network. Then connect the workspace, disconnect
   it, and connect a second workspace to the file the first one left in the repository.
6. Open "Sync with git…" while its part of the app does not come, then press "Try again" on a slow line.
7. Press "Disconnect" while a sync that is under way leaves one more change out. Close the dialog, delete a box that
   somebody renames in the file, and press "Disconnect" as the notice of that appears in the question. Press it again.

Expected: 1. The dialog shows the key to let in, which is the workspace's own, and the fingerprint the host
shows, and says that the repository gets the comments with their authors' names. Nothing is sent before
"Connect", and nothing where the key is not let in, which the dialog says. Then the whole log is the first
commit, the new box the second, and a sync with nothing new makes none. 2. The box is there in the open page,
and the history says "by git repository", with a sign no person's name has. 3. The box stays deleted. A notice says that one change was left out, which and
why; it is there after the page was loaded again, too. The copy of the other side opens as a workspace of its
own and has the new name. The closed notice stays closed, and the dialog still lists it. 4. Nothing is sent. The dialog shows both fingerprints;
the editor reads that an owner has to accept the new one, and has no button. Accepted, the box is sent.
Disconnected, the file stays in the repository. 5. Both are refused at the field, in words. The file of
the first workspace is left as it is, and the dialog offers to open it as a workspace of its own. 6. The part is
not asked for before the File menu is opened. The dialog is open at once: it says that a part did not load, then
that it is looking, and shows the form once it is there, with the cursor in it. 7. It stays connected: the dialog
says that something was left out that nobody saw yet, and shows it. So it does for the notice that had only just
appeared. The last press disconnects.

## J200 A workspace kept on GitHub or GitLab without a server

Test: `apps/web/e2e/j200-sync-without-a-server.spec.ts`, without a server only. The two hosts are stand-ins on the
same machine, one for each test (`apps/web/e2e/support/gitHosts.ts`). One test goes through "Sync with git…"; the others
ask the app what the dialog asks.

1. Draw two boxes. Give a repository's address (`https://github.com/…`, then the same with a GitLab), a branch, a file
   and a token the host does not know; then one it knows, and connect.
2. Add a box and wait half a minute.
3. Somebody commits a new box to the file. Wait five minutes.
4. The same person deletes a box in the file, while it gets another name in the app. Wait half a minute, load the page
   again, and add a box.
5. Disconnect without having seen the notice, then having seen it, and add a box.
6. Close the page while a change is on its way to the host, and open it again.
7. Have the workspace open in two tabs while somebody commits.
8. Look for the token in all the browser keeps, in the exported workspace, in what an agent reads and in what a guest of
   a shared session gets.
9. Open the browser's workspaces the way an app of before this journey does, before and after one is connected. Delete the
   workspace that way, and load the page again.
10. Do it all in "Sync with git…": connect with a wrong token, then with a right one. Have the host take it no more, press
   "Sync now", close the dialog, open the File menu, and replace the token. Disconnect.

Expected: 1. The unknown token is refused at its field, and nothing is sent. Nothing of git was loaded before. Then the whole log is the first
commit, by "Drillgram". 2. The box is the next commit. 3. It is there in the open page. 4. The box stays deleted. A
card says that one change was left out, which and why, though nobody pressed anything, and has the workspace as it was. The new box goes
out. 5. The first is refused, and the notice stays. Then nothing more is sent, the file stays, and the token is gone from the browser. 6. Nothing is lost, and the change is one commit.
7. One tab asks the host, and both show the box. 8. It is in one store of the browser's databases, and nowhere else.
9. It opens both times, with nothing new in it. The token and all else of the repository go with the workspace.
10. It is one step, which says beside the token which right it needs. The wrong token is refused at its field. The dialog says that the
host does not take the token any more, and the File menu that it needs a new one; with that it syncs again.

## J201 An agent works without an open tab

Test: `apps/web/e2e/j201-an-agent-without-a-tab.spec.ts`, with a server only: without one no server has the
workspaces. What each tool answers, who may read what and what a call is held to are the server's own tests
(`apps/server/internal/api/tokens_test.go`, `agent_workspaces_test.go`, `agent_reads_test.go`, `agent_changes_test.go`,
`agent_icons_test.go`, `agent_gathers_test.go`, `agent_pictures_test.go`).

1. Draw "Online Shop", open it, draw "Checkout API" in it and copy the address. Make the workspaces "Payments team" and
   "Payments archive". Under "Account", open "Access tokens" and make one named "Laptop".
2. Leave Drillgram. Connect an MCP client with the URL and the token, and have it open "Payments".
3. Have it open the copied address, and read the diagram.
4. Open Drillgram and "Access tokens" again. Revoke "Laptop", and use the token once more.
5. On a phone's width, make a token with a long name. On Home, make one, and make the window narrow and wide again.
6. Draw "Online Shop" and open it. Make the token "Reader", and "Laptop", which may "Read and change". Open the history. Through MCP, have "Reader" add the
   software system "Payments" to the Overview, then "Laptop".
7. Go up to the Overview. Add the person "Customer" while "Laptop" adds "Mailer".
8. Have "Laptop" add "Ledger", and undo. Add the person "Clerk", and have "Laptop" undo. Have it add "Archive" and undo. Have it
   add "Bank" with the description "Orders → bank, ≤ 3 days ✓ 🚀 注文を受け付けて発送します。", read the diagram, and undo. Reload.
9. Draw "Online Shop", "Ledger" and "Bank". Connect "Online Shop" to "Bank" with "Pays with" and to "Ledger" with "Books in", give "Ledger" the icon
   "PostgreSQL" and export the diagram as SVG and as PNG. Have the agent export it as both too. Have it add "Audit" with the description "Orders → bank 🚀" and export
   the PNG again.
10. In the space "Platform", whose library has the set "Demo Icons" with "leaf", make the workspace "Checkout" with "Ledger" and "Garden". Have the
    agent search for "postgresql" and for "demo:", put the first on "Ledger" and the second on "Garden", put "Ledger" into a frame "Cloud" of AWS, export the diagram, and undo twice.
11. Make the workspaces "Payments team" ("Customer" connected to "Ride Platform") and "Core team" ("Fleet Registry"), and an empty "Landscape". Ben,
    who shares nothing, has "Acquisition". In "Landscape", have the agent gather from "Payments team" and "Acquisition", then from "Payments team" and "Core
    team". Rename "Fleet Registry" to "Bikes" in its team, have the agent update "Landscape" from its sources, and undo.
12. Draw "Online Shop", "Ledger" and "Bank" beside each other, with lines as in step 9. Have an agent with the token read the diagram, and export as PNG
    "Ledger" by its name, both "Ledger" and "Bank", and the place and size of "Bank" as an area. Pair an agent with the open tab ("Connect agent") and have it
    ask for the same. Have both ask for "Mailer", for a box and an area at once, and for an area far away from everything.

Expected: 1. The cursor is in the name, and 90 days are filled in. The URL and the masked token are there to copy; the
list has "Laptop", never used. 2. It is asked back which of the two is meant. 3. It reads "Checkout API", in the view the address
names. 4. The list says when the token was last used, and the token itself is not shown again. Revoking asks once more; then the
client is refused. 5. Nothing is wider than the dialog, and "Revoke" is in sight. The new token stays in the open dialog.
6. "Only read" is chosen until one asks for more, and the list says which token does what. "Reader" is refused in words. "Payments" is in the history as "Agent: Added …", by
the person, whose view stays where it is. 7. "Payments" is there, and so are both new ones. 8. "Ledger" goes. "Clerk" is not the agent's: it is refused and "Clerk" stays; "Archive" goes. "Bank" shows its description,
and the agent reads it as it wrote it; it goes too. After
the reload all of it is as it was. 9. Both files are the same, but for the fonts the app's carries: the icon is on its card and in the key, with its title, and the lines run round the cards in their way, with their labels in the same places. The PNGs are as large as each
other and show the same; the letters' edges alone differ. With "Audit" the PNG has the arrow and a frame in the place of the rocket, and the agent is told which sign that is. 10. It
finds "PostgreSQL" in the app and "leaf" in the space, each with its set and licence. Both show on their cards at once, each as one step of the
history. The files are the same again, and undone twice "leaf" is off. 11. "Acquisition" is answered as any name that is
none, among the names of the workspaces the person has. Then the three boxes come in as one change, each saying which team it is from (J99). The update
brings "Bikes", and the undo "Fleet Registry" back. 12. The reading says how large a box is. Each picture shows that part alone, twice its size and without the title and the
key: "Ledger" with a little around it, then all that is around the two, then "Bank" from edge to edge. It says which area it shows, in the numbers the
diagram is read in, and what the whole diagram takes. With the tab and without, the areas and sizes are the same. The rest is refused in words that say what to do.
