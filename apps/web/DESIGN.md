---
name: Drillgram
description: Architecture diagrams you can drill into.
colors:
  chart-ink: "oklch(0.145 0 0)"
  chart-ink-strong: "oklch(0.205 0 0)"
  survey-paper: "oklch(1 0 0)"
  table-ground: "oklch(0.985 0 0)"
  grid-dot: "oklch(0.87 0 0)"
  fold-grey: "oklch(0.97 0 0)"
  pencil-grey: "oklch(0.53 0 0)"
  rule-line: "oklch(0.922 0 0)"
  input-stroke: "oklch(0.62 0 0)"
  survey-red: "oklch(0.577 0.245 27.325)"
  kind-person: "oklch(0.62 0.17 240)"
  kind-software-system: "oklch(0.55 0.22 275)"
  kind-container: "oklch(0.6 0.12 185)"
  kind-component: "oklch(0.68 0.16 60)"
  kind-code: "oklch(0.55 0.02 260)"
  kind-infrastructure-node: "oklch(0.58 0.14 150)"
  kind-deployment-node: "oklch(0.55 0.09 45)"
  note-paper: "oklch(0.924 0.12 95.746)"
  note-ink: "oklch(0.268 0.007 34.298)"
typography:
  headline:
    fontFamily: "Geist Static, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Geist Static, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.25
  body:
    fontFamily: "Geist Static, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  label:
    fontFamily: "Geist Static, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.33
  card-text:
    fontFamily: "Geist Static, sans-serif"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.375
  kind-tag:
    fontFamily: "Geist Mono Static, ui-monospace, monospace"
    fontSize: "10px"
    fontWeight: 400
    lineHeight: 1.25
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "14px"
  2xl: "18px"
  full: "9999px"
spacing:
  hair: "2px"
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  grid: "24px"
components:
  button-primary:
    backgroundColor: "{colors.chart-ink-strong}"
    textColor: "{colors.table-ground}"
    rounded: "{rounded.lg}"
    padding: "0 10px"
    height: "32px"
    typography: "{typography.body}"
  button-outline:
    backgroundColor: "{colors.survey-paper}"
    textColor: "{colors.chart-ink}"
    rounded: "{rounded.lg}"
    padding: "0 10px"
    height: "32px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.chart-ink}"
    rounded: "{rounded.lg}"
    size: "32px"
  button-ghost-hover:
    backgroundColor: "{colors.fold-grey}"
  button-destructive:
    backgroundColor: "color-mix(in oklch, oklch(0.577 0.245 27.325) 10%, transparent)"
    textColor: "{colors.survey-red}"
    rounded: "{rounded.lg}"
    height: "32px"
  input:
    backgroundColor: "transparent"
    textColor: "{colors.chart-ink}"
    rounded: "{rounded.lg}"
    padding: "4px 10px"
    height: "32px"
  object-card:
    backgroundColor: "{colors.survey-paper}"
    textColor: "{colors.chart-ink}"
    rounded: "{rounded.xl}"
    padding: "16px 12px 8px"
  floating-panel:
    backgroundColor: "{colors.survey-paper}"
    textColor: "{colors.chart-ink}"
    rounded: "{rounded.2xl}"
    padding: "12px"
  kind-chip:
    textColor: "{colors.kind-software-system}"
    rounded: "{rounded.md}"
  badge:
    rounded: "{rounded.full}"
    padding: "0 6px"
    height: "20px"
    typography: "{typography.kind-tag}"
---

# Design System: Drillgram

## Overview

**Creative North Star: "The Map Room"**

Drillgram is a room of maps at different scales. The canvas is the table: a pale ground with a
fine grid of dots (24px apart). The maps are the diagrams, and each region on one opens into a
more detailed map of its own. Everything around the table (the header, the breadcrumb, the
panels, the key) is the room's furniture: grey, quiet, exact, and never louder than the map.

Colour belongs to the map. The app's own chrome is neutral grey in every theme; hue appears
only where it says something about the diagram: what kind of thing a card is, the colour a
person gave a line, a hint that a rule of the notation is broken. A key in the corner says what
each mark means, as a map's legend does. Frames are dashed borders around regions, quieter than
the cards inside them.

The density is that of a working tool: 32px controls, 12–14px text, small tags in mono. It
must never turn into a whiteboard toy (no hand-drawn wobble, no sticky-note chaos as the
default look), nor into an enterprise modeller (no ribbons, dense toolbars or grey property
grids), and it carries no decorative gradients, glows or neon.

**Key Characteristics:**
- Neutral chrome, coloured map: hue only where it carries meaning on the canvas.
- One fixed key for C4 kinds, kept in every theme.
- Flat cards on the table; only tools that float over the table lift.
- Six themes (Light, Dark, Solarized Light and Dark, Catppuccin Latte and Mocha) on the same
  tokens.
- Motion says what work is doing (thinking, gliding, flowing), never decorates.

## Colors

A neutral grey ladder for everything the app owns, and a fixed set of kind hues for what the
diagram holds. Values above are the Light theme; every theme redefines the same tokens in
`src/assets/main.css` (`.dark`, `.solarized`, `.catppuccin`).

### Primary
- **Chart Ink Strong**: the primary button, the line being drawn, the selected state. It is
  near-black in light themes and near-white in dark ones: the "accent" of the chrome is ink,
  not a hue.

### Neutral
- **Chart Ink**: text and headings on every surface.
- **Survey Paper**: cards, popovers, the page background.
- **Table Ground**: the canvas under the cards, one step off white, so cards read as sheets
  laid on it.
- **Grid Dot**: the dot grid of the canvas.
- **Fold Grey**: hover and pressed fills, secondary buttons, muted panels.
- **Pencil Grey**: secondary text (descriptions, kind tags, labels), connector strokes, the
  plain box kind. Every theme keeps it at 4.5:1 or more on the page, cards, Fold Grey, popovers
  and the canvas (J54 measures it).
- **Rule Line**: hairlines that only divide: cards, panels, the header's edge (in dark themes
  a 10–15% white line instead).
- **Input Stroke**: the stroke of text fields, outline buttons and selects (`--input`), at 3:1 or
  more on the page, cards and popovers in every theme, each theme with a grey of its own
  palette. A field is found before it has the focus.
- **Focus**: the keyboard's focus is Chart Ink everywhere (`--ring` is each theme's ink): a 2px
  ring 2px off a control of the chrome, and 2px of the screen at any zoom around a card or a
  line. The grey ring at half strength had 1.5:1; WCAG 1.4.11 wants 3:1. The canvas is few stops
  of Tab, as a map is read: the cards one, the arrow keys between them, the bar over a selected
  card one, the lines one (J174).
- **Survey Red**: destructive actions and error cards. The line of a relationship that is not
  yet a part's ("Relationship of the box, not yet of a part") is not red: not done is nothing
  wrong, so it is dashed ink with an open head.

### Tertiary: the kind key
- **Kind Person** (sky blue), **Kind Software System** (indigo-violet), **Kind Container**
  (teal), **Kind Component** (amber), **Kind Infrastructure Node** (leaf green), **Kind
  Deployment Node** (rust), **Kind Code** (slate). Each marks a card's kind chip, its glow while
  Arrange works, and its entry in the key.
- **Line colours**: red, orange, yellow, green, teal, blue, purple, pink (`--line-*`), the
  colours a person can give a connection, toned per theme.
- **Note Paper / Note Ink**: a sticky note is the same yellow paper with dark ink in every
  theme, with a Survey Red pin.

### Named Rules
**The Colour Belongs to the Map Rule.** The app's own buttons, bars, tabs and panels carry no
hue. If a colour appears on chrome, it must be a mark that mirrors the canvas (a kind chip in
a list, a line swatch in a form).

**The Fixed Key Rule.** A C4 kind keeps its hue family in every theme: Person is always blue,
Container always teal. A theme may change tone and lightness, never the family.

**The Tint, Not Fill Rule.** A kind colour on a surface is a tint of 14% (`.kind-chip`), with
the full colour for the glyph. Cards themselves stay Survey Paper.

## Typography

**Body Font:** Geist, as the static instances at 400, 500 and 600 the core measures text with ('Geist Static', #118), shipped with the app, no font service.
**Label/Mono Font:** Geist Mono at 400 and 600 ('Geist Mono Static'), the same for code, types and badges on every platform.

**Character:** one neutral grotesque for everything a person reads, and mono only for what is
technical: kind tags ("Container: Vue 3"), code text, counts.

### Hierarchy
- **Headline** (600, 16px, 1.25, −0.025em): the view's title, dialog titles, Home's section
  headings and a lesson's step title. Nothing in the app is larger.
- **Title** (600, 15px, 1.25): a card's name, at most two lines.
- **Body** (400, 14px): menus, panels, dialogs, inputs (16px on phones, so iOS does not zoom).
- **Label** (500, 12px): toolbar labels, the key, connector labels, form hints. The most used
  size in the app.
- **Card Text** (400, 11px, 1.375): a card's description, in Pencil Grey.
- **Kind Tag** (400, 10px, mono): the kind and technology under a card, badges, counts.

**On the canvas, sizes are the diagram's, not the screen's** (they shrink with the zoom), and two
families keep their own steps outside the ramp: Markdown on a card and a sticky note (headings
14, 13 and 12px over Card Text, a note's text 13px), and a card's name when zoomed out below 0.9
(where Card Text would be under 10px on the screen): 22 to 34px of the diagram, at least 12px on
the screen down to zoom 0.35, which is as far out as a fit goes (#78), a long word wrapped at any letter, its description hidden on the
selected card too (the "Selected card" bar says it); its kind then is the chip, as large as the
name, on the card's top left corner and a top edge in the kind's colour (grey for an external
one). Below 0.7 a line's label says its words without the technology, at 10px of the screen or
more and never larger than a card's name (34px of the diagram), beside its own line and at most
4px of the screen off it, wherever it has room clear of the names, the other labels and the
panels over the canvas, inside the part of the diagram a fit shows (#77, #78,
#79, `canvas/farLabels.ts`); one without room waits for a pointer, a tap on its line or a
selected card, on a touch screen too, and so does that of a line to the opened box's frame (#72).
Pointed at, chosen, or on a selected card's line, a label says all it says, at 11px of the screen
or more, placed so, clear of every name; a selected card's come first, and a label of another
line in their way waits meanwhile; one without room waits, and the "Selected card" bar lists it
under a folded row ("6 line labels", `litLabels`). What runs inside a
deployment node, its small boxes under the name, takes the same size there (10px of the screen or
more, never larger than a name) and shows what the card has room for whole: the first names and
"+N more", else "N inside", else nothing, and the "Selected card" bar names them (`canvas/insideList.ts`).
The opened box's name on its frame grows far out as a card's does, 12px of the screen or more,
about its chip; the name alone where the frame is too narrow for its kind too, else it waits
and the view's title says it (`boundaryNameAt` in `canvas/frameNames.ts`, #76).
Nothing on the canvas is ever drawn smaller than it can be read: it grows, shortens or waits. The shapes of a
notation keep that notation's corners (a UML classifier, port, fragment or timing band 2 to 4px,
a table's key 8.5px): they are drawn as UML and C4 draw them, not as the app's chrome.

### Named Rules
**The No Display Rule.** There is no display size. The diagram is the hero; the chrome tops
out at 16px.

**The Mono Means Technical Rule.** Mono marks machine words (kinds, technologies, code,
counts). It is never used for emphasis or decoration.

## Layout

The app is one full-height screen: a 48px header with the breadcrumb (it wraps onto two rows
below 640px), the view's title and tabs over the canvas, and the canvas filling the rest.
Tools float over the canvas at its edges: the minimap top right, the key bottom left, zoom
controls bottom right, the add bar bottom centre. Error cards stack in the top right. The
smallest screens keep that order by giving room back, not by squeezing the map: below 360px wide
the add bar drops its gaps (each button keeps its size), below 500px high the minimap waits, and a
folded panel's whole head takes the press (J158). The key folds at every width (J169). On a phone
"Model views", the hints and the zoom are one bar, and the unfolded key stands over it (J173). On a
touch screen the canvas's controls are 44px each way, the add bar's buttons and the header's 44px
high: a phone has no room for them as wide.

The page itself never scrolls (`overflow: clip`). Spacing steps by 2, 4, 6, 8 and 12px inside
controls and panels; the canvas grid is 24px. Cards are laid out by the layout engine and keep
the room their text needs (`canvas/cardRoom.ts`).

**The Room for the Map Rule.** Nothing docks permanently over the canvas. A panel opens over it
when asked and goes when done.

## Elevation & Depth

Flat on the table, lifted above it. Cards lie almost flat on the canvas with a faint shadow
that deepens on hover. Everything that floats over the canvas (panels, popovers, the minimap,
the add bar, the tour card) is lifted: a large soft shadow, Survey Paper at 90% with a
backdrop blur, a 1px Rule Line border.

### Shadow Vocabulary
- **Resting card** (`shadow-xs`): a card on the canvas.
- **Hovered card** (`shadow-md`): the card under the pointer.
- **Floating tool** (`shadow-lg` + `backdrop-blur`): panels, menus, minimap, the add bar.
- **Guide** (`shadow-xl`): the tour card, the one thing above the floating tools.
- **Only the scale:** a grey shadow that lifts a thing is one of `shadow-xs` to `shadow-xl`, in
  `main.css` too (`@apply shadow-lg`, `var(--shadow-xl)`); rings and the working glow are drawn
  there, never a grey drop of their own (`src/__tests__/shadow-scale.spec.ts`).
- **Working glow**: while Arrange thinks, a card gets a 2px ring and a soft drop in its kind
  colour (45% and 55% mixes). It is a working signal and goes when the work is done.
- **Agent's touch**: a card an agent just changed (J7) gets a 2px ring in Chart Ink that fades
  in 1.6s; a line it changed is drawn in ink as long. While an agent is connected a floating
  chip over the canvas says "Sharing · waiting for an agent" until the agent's first call, then
"Agent connected" ("· working" during a tool call), no hue.

### Named Rules
**The Flat Table Rule.** Shadows say "this floats over the map". A card never gets more than
`shadow-md`, and a frame never gets one at all.

## Shapes

Gently rounded, from small to large by role: inputs, buttons and menu items (10px), cards
(14px), floating panels (18px), chips, badges and swatches fully round. Smaller chrome (a group's icon tile, inline code
in a note) takes the scale's `--radius-sm` (6px), never a 3 or 4px of its own; only a notation's
shapes keep theirs. The components' own styles keep to the same scales: a token (or a token's
multiple, as a ring that stands off a card at a zoom), fully round, or none; no grey drop shadow
of their own (a class of the shadow scale instead), and no hue of Tailwind's palette (the
alignment guides are `--line-green`), all checked by `src/__tests__/shadow-scale.spec.ts`. Frames (the opened box,
groups) are dashed 1px borders, the opened box's frame filled with a shade of the canvas. Shaped
boxes (the 46 flowchart outlines, C4's person and database forms) draw their outline in SVG and
drop the card's own border.

**The Dashed Region Rule.** A region of the map (an opened box, a group, the box around the
opened one) is a dashed line. A solid border means a thing, a dashed one means a region.

## Components

### Buttons
Quiet and precise: small, grey, exact.
- **Shape:** gently rounded (10px), 32px high (24px and 28px for small tools).
- **Primary:** Chart Ink Strong with Survey Paper text, 10px side padding, 14px medium text. Used
  once per dialog, for the action that finishes it.
- **Outline / Ghost:** the toolbar is ghost buttons, icon only (32px square), Fold Grey on hover
  and while their menu is open. Where several icons only differ by what they record, they are one
  labelled group with their words beside them where the bar has room: History, Comments and
  Decisions are "Record", worded from 1360px of width (J154).
- **Destructive:** Survey Red text on a 10% red tint, never a solid red block. Red only while it
  can act: a disabled Delete is as grey as its neighbours, and stands 8px or more off them (J154).
- **Press:** moves down 1px; with work behind it, it shows a spinner at once, sets `aria-busy`,
  and stays disabled until the work is done.
- **Focus:** a 2px ring of Chart Ink 2px off the button, the ring a card with the focus has
  (`--ring`, one `:focus-visible` rule in `main.css` for every control of the chrome). An item
  among others (a menu's, a view tab) has it inside its edge. 3:1 or far more on the page, a card
  and a popover in every theme (WCAG 1.4.11; the old half-strength grey had 1.5:1).

### Cards (the object card)
- **Corner Style:** 14px.
- **Background:** Survey Paper, 1px Rule Line border.
- **Content:** centred: the kind glyph above, the name (Title), the description (Card Text), the
  kind tag in mono at the foot.
- **Tools:** edit and icon buttons appear only when the card is selected or under the pointer,
  on a chip of paper (90%, `shadow-lg`) over the card's top edge, 24px of the screen each, their
  glyphs 12px of the screen or more. **One bar for a selected card:** where the "Selected card"
  bar stands over it (far out), the chip waits, the pointer on the card or not, on a touch screen
  too (it comes back with the focus in it, J169), and the bar's More holds what the chip did
  ("Colour…", "Duplicate") and Delete, in red, last of "This card", in labelled groups: "This
  card", "The model", "The record" (J154). The bar never covers a label of the card's own lines.
- **Badges:** decisions and perspectives sit on the card's edge as small round badges. Far out
  a box with parts has a round badge of 24px of the screen on its bottom edge, lowered under the
  name's last line where the name reaches down: a badge never covers a letter of a name. The badge
  is in the ink of the text on a faint ink tint, as its sign in the key: green would say a kind or
  a state, and it says neither (J154). A SysML definition with ports only has none: ports are not
  parts (J153).

### Floating Panels
- **Style:** 18px corners, Survey Paper at 90%, backdrop blur, `shadow-lg`, 12px padding, 14px
  text, 8–12px gaps.
- **Use:** history, tags, hints, flows, the key, the minimap frame.
- **On a phone:** the panels beside the canvas (history, tags, hints and the rest) are solid
  Survey Paper, no blur, and open below the view's title row, which takes the screen's width
  there: at 90% the row printed through and ran into the heading (#81).
- **A card's form:** floats by the card inside the canvas and over no toolbar; higher than the
  room it has, its fields scroll and Save and Cancel stay in sight (#80).

### Inputs / Fields
- **Style:** transparent ground, 1px stroke of `--input`, 10px corners, 32px high. The stroke
  has 3:1 on the page, a card and a popover in every theme (a mid grey; Solarized and Catppuccin
  a grey of their own palette), so a field is found before it has the focus; outline buttons and
  selects share it. Lines that only divide (cards, panels,
  the header's edge) keep the quiet Rule Line.
- **Focus:** the stroke turns Chart Ink, with the buttons' 2px ink ring 2px off it; a field of
  parts (a Markdown field with its buttons, a search with its icon) is ringed as one.
- **Error:** Survey Red stroke and ring; what is wrong stands at the field.

### Navigation
- **Breadcrumb:** the levels of the map from the Overview to the open box, in the header; the
  current level in Chart Ink, the ones above in Pencil Grey. The open box's name stays whole:
  the levels above shorten first, then the workspace's name; where even that leaves too little,
  the view's title over the canvas names the box (on a phone in a row of its own).
- **View tabs:** next to the view's title, a segmented control: a Fold Grey track (10px
  corners), the selected tab a Survey Paper chip with `shadow-xs`, the others in Pencil Grey.

### Home
- **Start tiles:** a grid (two columns on a phone, as many as fit from `sm` up), never a row that
  scrolls sideways: every tile is in sight. An example's tile shows a picture of its diagram
  (`DiagramPreview`: its boxes and lines in ink on the dotted ground, no hue) over a short line
  about it (`brief`, two lines at most, never cut). The arrow keys move between the tiles, up and
  down by a row; Tab leaves the grid (one tab stop). Blank's plus is outlined, not a fill of ink:
  the content has one main button.
- **Order:** on a first visit the tiles, the courses, then Recent. Once a workspace was opened,
  Recent comes first and the tiles fold to one row (Blank, three examples, "All examples").
- **Recent as a grid:** each workspace shows the picture of its diagram as it was last left
  (`lib/previews.ts`, kept in the browser); an empty one shows the dotted ground alone, and one
  never opened says "Ready for your first diagram". A course's workspace says so ("Course · 2 of 7
  steps done"). Rename, Duplicate and Delete are in a row's "More" menu, never on the row itself; a
  copy takes the picture of the one it copies.
- **Notes:** what a press on a row did is a note at the foot of the page (`NoticeCard`): "Copied
  as …" with Open, "Deleted …" with Undo. A delete is final only when its note goes. Errors stay
  cards in the corner.
- **Touch:** on a touch screen the small icon buttons (Menu, Not now, Star, More) and a course's
  button are 44px (`pointer-coarse:`); with a mouse they keep their size.
- **Courses:** a section of their own, each course on the same card as in the catalogue
  (`CourseCard`): how long it takes, or the steps done of all ("2 of 7 steps done") with a thin bar
  of its progress (ink on Fold Grey), and one button: Start, Resume or Review.
- **Welcome:** a browser that never saw the tour gets one quiet card: what to do first (not the
  sidebar's tagline again), "Take the tour", the short course, and "Not now", which is for good
  and keeps the tour away too.

### Lessons
- **Header:** "Module 2 of 3 · Who uses it · Step 1 of 4" over a 2px bar of the course's progress;
  the step's title is a Headline.
- **Clue, not Hint:** a lesson's help is a "Clue" (with its question-mark icon); "Hints" are the
  editor's notation warnings. The two words never mix.
- **Gates:** the button that keeps the learner where they are is the primary one ("Stay"), at
  Next's question and at Back's into the module before alike; going on is the ghost button. A quiz
  not answered right asks too, as a step with checks open does.
- **Help** (Clue, Show me, Do it for me) is dimmed (disabled) once every check of the step is
  done: nothing is left to help with, and "Do it for me" still shows its work ending.
- **Hints wait:** a course may keep the canvas's notation hints quiet until the step that teaches
  them (`hintsFrom`).
- **The rail** says its numbers in words: "Step 1 of 2 · 2 of 2 checks".
- **What to remember** comes after the work: once the checks pass, or the quiz is answered right.
- **The end** says what is still open and offers it ("Open …"), the next course (the one primary
  button), "Review the course" and Home; the footer has nothing more. Closed and opened again it is
  still the end. It never deletes the learner's diagram.
- **Closed** the lesson says so for a while ("Lesson closed. Your place is kept."), and "Resume
  lesson" in the top bar stays for as long as it is closed. Courses are in More, beside the tour.
- **On a phone** the sheet at rest keeps two lines of the step's text, "Clue" and "Do it for me" in
  sight; a clue shows there without pulling the sheet up. Its handle says "Show the whole step",
  pulled up "Show less", and is 44px high. A card "Do it for me" adds is brought into sight.
- **Beside the column** the canvas is narrower: the key stands above the toolbar on any canvas
  under 1280px wide (a container query, not the screen's width).

### Error Cards
Top right, over the page, `role="alert"`: one sentence saying what happened and what to do. They
go by themselves after 8 seconds and have a close button.

### The Key
Bottom left, a floating panel listing the kinds and line styles that are on the current map,
each with its glyph or line sample. It is the map's legend and uses the same marks as the
canvas.

## Do's and Don'ts

### Do:
- **Do** keep chrome neutral in every theme and let hue appear only on the canvas and its key.
- **Do** keep each C4 kind in its hue family in every theme (Person blue, Software System
  violet, Container teal, Component amber, Infrastructure green, Deployment rust, Code slate).
- **Do** use mono only for kinds, technologies, code and counts.
- **Do** float tools over the canvas with `shadow-lg`, 90% Survey Paper and a backdrop blur.
- **Do** answer every press at once (spinner, pressed state, `aria-busy`) and move results into
  place; with `prefers-reduced-motion`, keep the spinner and drop the movement.
- **Do** draw regions as dashed lines and things as solid cards.

### Don't:
- **Don't** put an accent or brand colour on the app's buttons, bars or tabs.
- **Don't** make the look a whiteboard toy: no hand-drawn wobble, no sticky-note chaos as the
  default.
- **Don't** make it an enterprise modeller: no ribbons, dense toolbars or grey property grids.
- **Don't** use decorative gradients, glows or neon; the Arrange glow is a working signal only.
- **Don't** set any text above 16px in the chrome.
- **Don't** change the icons a card carries (`docs/icon-licences.md`).
