# Tutorials: how a course is written

A tutorial is a course taken inside the real editor: a panel beside the canvas teaches one small
step at a time, and checks run against the learner's workspace. The first course teaches the C4
model. These rules hold for every course and for everybody who writes one, person or agent.

## Where a course lives

- The engine (steps, checks, solutions, the integrity harness) is in `packages/model/src/tutorial/`.
- A course is in `apps/web/src/tutorials/<course>/`: per module a `.md` file with the text of its
  steps, one `##` section per step headed by the step's id, and a `.ts` file with the steps,
  checks, quizzes and solutions. A file with no `##` section, such as the About card
  (`c4/about.md`), is one card.
- "Show me" names a control from `SHOW_ME` (`apps/web/src/tutorials/anchors.ts`), the one
  registry: a step's `showMe`, or a link in its text: `[Add shape](#show:add-shape)`. A control
  that is not there yet gets an entry at the end, with its selectors; J118 finds every one of
  them on the page of a course, and those of the selected card (`open`) once a card that opens
  is selected.
- A course is offered by "Courses" once it has an entry in `COURSES`
  (`apps/web/src/tutorials/catalogue.ts`), with a `load` that imports it: course content is
  loaded only when it is started, so the main bundle stays as it is.
- A step can have a text for touch screens (`touch`: "tap", not "click"), as the tour has, and
  `hints`, shown one at a time. Without one, the lesson reads its text and hints for a finger
  (`tutorials/touch.ts`, `forTouch`): "press" and "click" become "tap", "double-click"
  "double-tap"; "press" before a key (Delete, Escape) stays. Write a `touch` text where that is
  not enough (a drag, a key). A module's `remember` is its "What to remember" card, shown on
  its last step.
- A module done on a diagram of the learner's own (the C4 course's last, "Your turn") says
  `fresh: { name, start }`: its checkpoint is that start, not where the module before ended, and
  "Next" into it or a jump to it opens a workspace of that name (the one it made before, or one
  of that name the course made in another browser; else a new one), so the course's workspace
  keeps its diagram (J118). The bookmark knows the workspace of each part (`parts`): a jump from
  there to an earlier module goes to the course's workspace, and never replaces the learner's
  own diagram; an agent's jump stays where it is paired and is refused there without
  `overwrite` (J7). Its checks look at the shape of the diagram only, and its solutions
  draw a made-up example to compare with.

## The C4 course's files

The C4 course (`apps/web/src/tutorials/c4/`) has a file per module, so its modules are written
side by side without touching each other's files:

- `course.ts`: the course, its start and its 17 modules in order. Nobody but its owner edits it.
- `modules/mNN.ts` (and `mNN.md` for its text): one module, `00` to `16`. A module's writer fills
  its `steps` and nothing else.
- `bikeShare.ts`: the example, Bike Share, as data: every box (`BOXES`: kind, name, words, the
  box it stands in, the place of its card) and every line (`LINES`). A solution takes its boxes and
  lines from here (`ensureBox`, `ensureLine`, `show`, `deploy`, `frame`), so a box has one name in
  every module and its card stands at one place in every checkpoint. They find a box by kind and
  loose name in the box it belongs in, and make only what is missing.
- `parts.ts`: what each module adds to the model, its answer (`MODEL_BY_MODULE`), as solutions a
  module's steps split up as they need. `modelBefore(m)` plays them from the start.
- `seeds.ts`: the course's `START` and the faults of the fix steps (`sketchSeed` for module 1,
  `pollingSeed` 5, `fleetFeaturesSeed` 6, `messageBusSeed` 12, `scooterSeed` 15, with
  `SCOOTER_FAULTS`). A fix step's `seed` is one of them, or a fault that only its own module uses,
  kept in that module's file (`machinesSeed` of module 5, `protocolsSeed` 7, `dumpSeed` 8).
- `compose.yaml` (`compose.ts`): the development setup's Compose file, for module 14.
- `checkpoints.json`: written by `__tests__/c4Course.spec.ts`, never by hand.
- `lesson.ts`: what the modules share. `stepTexts(markdown)` gives each step its `text` from the
  `## <step id>` section of the module's `.md` (imported as `./mNN.md?raw`), and throws for a
  section that is missing; `part`, `inTurn` and `role` write solutions and matches the same way in
  every module.

A module's checks must fail at the start of its step whatever the modules before it left behind,
so they ask for what is new in it, never for what an earlier module may have built already. Each
module's spec plays it from the model `parts.ts` gives the modules before it, too
(`__tests__/c4Modules5to9.spec.ts`), so a module holds together before the ones in front of it are
written. What holds for every module of the C4 course, how many steps, a text for each, nothing drawn on
another, is one loop over all of them (`__tests__/c4EveryModule.spec.ts`): a new module is in it by
itself, and an exception is named there.
- A module's `.ts` takes each step's text from its `.md` (`import markdown from './m10.md?raw'` and `stepTexts` of `c4/lesson.ts`), so the prose is in one place. Hints, quizzes and what to remember stay in the `.ts`.
- A check of the key reads the key of the open view; the integrity test hands it the one the workspace says (`tutorialKey`, `keyOf`). A check of a setting of the browser reads `nav`: the colour-vision preview is `nav.preview` (module 13), which "Do it for me" can set; the lesson turns a preview it set off
again when it goes to another step, so the rest of the course is not grey.
- A step works in a panel beside the canvas (the hints, the decisions, the tags) when its `nav` names it. The lesson closes that panel when it goes to a step whose `nav` does not name it too, so it covers nothing of the steps after it (#62). A step whose text reads a panel the step before opened says so in its own `nav` (module 0's `course-describe`, the hints).
- The key's meanings belong to the workspace, not to a view: the view of a second company in the course's workspace (Scooter Share, in "Review like a reader") shows Bike Share's meanings in its key. So a meaning the course writes ("Do it for me", or the example in a text that asks for one) names no system: "Somebody who uses the software on the view", not "who uses Ride Platform". A step there asks for no meaning in the key; a colour nothing explains is drawn plain.
- "Leave off this view" in a card's More actions leaves that one card off. A step that leaves several off ("Working at scale") asks for them one at a time, and its check names a neighbour that only a part left off reached, which then reaches just the frame (`hangingOn` in `parts.ts`).

A solution that adds parts to a box ends with `clearOfFrames`: the cards a view put around the
frame of a box stay where they were when its parts grow the frame over them. The frame they keep
clear of is the one the editor draws (`labelledFrame`): around the parts and around the labels of
the lines between them, which the layout engine puts beside their line; then the cards that are
no other part of the box around out of its boundary (J96), which goes around that frame. Every
checkpoint is drawn with no card on another: `layoutProblems` (`__tests__/arranged.ts`) says
where one is, view by view, the boundary around included, and the course's tests call it. A
learner adds boxes where the editor puts them and tidies nothing: `c4Layout.spec.ts` plays every
module so (no place for a new card, no move) and holds it to what the editor keeps by itself
(`layoutProblems(ws, { byHand: true })`, `keptClearOfFrames` in the model). Look at the views of a
new checkpoint as pictures too before handing it over: the viewer (J80) shows any workspace written
with `writeDiagramFile`, a view by its address.

Shown whole on a 1280×720 laptop beside the lesson and the key, a view's names read only where it
fits at a zoom of about 0.35 or more: zoomed far out a card's name is 12 px of the screen only down
to there (34 px of the diagram fill a card's three lines, `FAR_NAME_MOST`), and no rule of the app
can make it larger in a card that small. Place the cards of a view close, in the grid's next
columns and rows, not on every other one: the opened Cloud Region, spread so, fitted at 0.22 with
names of 7.6 px (#60, J120). A view is tall by its rows plus what the editor puts around its frame
(rows above, rows below, wrapped at the frame's width, three cards a row at the least), and wide
by its widest row (320 px a card). A tablet upright beside the lesson has a canvas some 480 px
wide: 12 px names there need a view no wider than about 1200 px of the diagram, three columns of
the grid with the frame. So the opened Cloud Region stands in three columns (in two rows of four,
1320 px wide, the tablet showed it at 0.29); with the key unfolded on the tablet it is too tall
for the room above the key (0.3, 10.3 px), folded it fits at 0.4 (#66). A label far beside its
line no longer holds a fit back where labels wait at the zoom the fit gives (CanvasControls.vue).

Modules 0 to 4 carry Bike Share's first sketch (`sketchSeed`) through to the model the later
modules start from, without drawing it again: its boxes keep their ids. Module 1 mends it in the
order the city's question in its opening leads through it: a label on every line, each box's kind
(`ensureKind`, checked box by box, and the Database shape of the store), the technology, then a
name from the domain; a check that finds several faults names the first and says how many more. Module 2 moves the parts into Ride Platform
(`objectMovedInto`) and puts each card at its place in `bikeShare.ts`, module 3 makes the System
Context and module 4 gives the containers their words. A box of the sketch is found by its name
then or now, whatever its kind (`sketchKey` in `modules/m01.ts`). Module 4 ends with what
`parts.ts` says modules 0 to 4 build and no line between the containers that says its protocol,
so module 5's checks still ask for something (`__tests__/c4Modules0to4.spec.ts`). The line on
which the locks ask the Ride API for their commands stays from the sketch: it is module 5's fault.

Modules 5 to 9 check a few things a learner was seen to miss. Module 5 flags a container drawn a
second time in Ride Platform, and asks every line to another system for its protocol, not just
one of them. Module 6 says when the line between the Fleet API and its store points the wrong
way. Module 7 flags a technology on a call between two components as soon as it is drawn. Module
8 starts from what a tool drew of Pricing (`dumpSeed`: twenty types as a UML class diagram, one
of each tariff, no Realization line) and keeps Tariff and both tariffs through the trim. Module 9
wants the unlock's steps in the order its text gives, and passes no check on a flow without steps.

Modules 10 to 13 carry a few things a reader of their code needs to know. Module 10's lock
simulator is an infrastructure node in Development's Docker, talking to the broker: no release of
Ride Platform ships it, and its check says so of a container drawn in its place; its text says
that the decision's reasons go in Context and the choice in Decision, as the check asks. Module 11
opens Ride Platform before it draws the landscape, by selecting it and pressing Open, which its
"Show me" lights (`open`: the magnifier of the selected card, or the bar over it zoomed out). No
text tells a learner to open a box with a double-click: on a card that renames it or writes its
description. Module 11 adds a Tax Adviser of an outside firm, marked
external, to the vendors' frame: a frame holds people too, and only the Rider stands outside
every frame. Module 12 follows one reading from the lock: its topic `bike-telemetry` is made
inside Ride Platform, where the seed's telemetry parts stand, gets its owner there, and moves
into Bike Telemetry with them, the topic first, so it takes the place `bikeShare.ts` gives it.
Module 13's check of the key asks no meaning of the entries the editor adds for marks of its own
("Relationship of the box, not yet of a part").

## Originality

A course teaches ideas, in our own words. Nothing in it is copied.

- **Our own words.** Write from the ideas, not from a text open beside you. Do not follow the
  sentences of a book or a site and change a word here and there: a close paraphrase is a copy
  too.
- **Our own examples.** Every example, name, label, description and storyline is made up for
  Drillgram. No example, figure or sentence comes from a book or a site, also not one that is
  well known. The C4 course's example is Bike Share, an unnamed city bike-sharing company, and
  its Ride Platform; a course that needs a second company makes one up. A real company's name is
  not an example (look it up before you use a name).
- **No pictures from elsewhere.** Every picture in a course is a live Drillgram diagram of our own
  example.
- **Our own shape.** The shape of a lesson (below), the order of the course and the review
  checklist are ours. Do not mirror the chapters, headings or rubric of a source.
- **Credit, not quotes.** The C4 course's About card (`apps/web/src/tutorials/c4/about.md`)
  says the course adapts *The C4 model for visualising software architecture* by Simon Brown,
  with a link to [c4model.com](https://c4model.com) and to its licence, CC BY 4.0, and the
  changes made; it recommends his book *The C4 Model* for further reading. A lesson names
  c4model.com only where it uses its words for the model itself (what the five abstractions
  are, in One vocabulary; what a container is, in Is it one container?), and does not cite it
  page by page.
- **Other people's ideas are named and paraphrased**, in the lesson that uses them and on the
  About card: Booch (architecture as the decisions that are costly to change), Evans (bounded
  contexts), Conway's law, WCAG 1.4.1 (never colour alone), Rozanski and Woods (perspectives)
  and Nygard (decision records). An idea a new lesson takes from somebody else is added to
  both; `courseText.spec.ts` checks that the card and the lessons name the same people.
- **Quotations** are at most six words, and rare: a term in quotation marks, not a sentence.

## The shape of a lesson

Every lesson goes in this order:

1. **What question it answers**: why a reader would want this diagram or idea.
2. **What goes on it**: the elements, in our words.
3. **Build it**: Do steps on the learner's diagram.
4. **Check yourself**: a quiz or a Fix step.
5. **When to skip it**: when the diagram or idea is not worth its cost.

A module ends with a **"What to remember"** card: a few lines, nothing new.

## Steps

- A step's text is at most 120 words. Split a longer one into two steps.
- Every option of a quiz has an explanation: why it is right, or why it is wrong.
- A Do or Fix step has checks, a solution, and hints that come one at a time.

## Checks

- Checks match by **role and loose name**, never letter for letter: a box's kind, its parent,
  its technology by pattern; a name with any case, spaces and a few synonyms. A learner who
  calls the system "ride platform" or "Rides" has still built it.
- A check says in words why it is not done yet, the way a hint does.
- A **judgement call** is a soft check that warns and never blocks: a technology on context
  lines, the number of components on a view, the length of a description.
- Checks call the C4 rules directly, not through the hints, so a hint the learner switched off
  cannot pass a check. Plain boxes need checks of their own: the C4 rules see only C4 shapes.
- **No vacuous tick** (#57): a check of every one of something fails while there is none
  (`everyOf`, with its `none` words), and a check about a box that is not there fails
  (`noHint` with `about`). A check names every fault it finds, not only the first (`everyOf`,
  `noHint`: up to five, then how many more): a coach, a person or an agent, sees them all.
- **A step done stays done** (#57): once all its checks passed it is finished, and its checks
  stay ticked when the learner then undoes a one-time action as the text asks (closes the
  hints again, goes back to full colour); an action check that passed stays passed on that
  visit. Only an undo back before the moment it all passed ("Do it for me", then Undo) takes
  the tick away. A check needs no latch of its own for this.

## The same course in Rust

The core answers the agent's tools of the tutorials for every client, and the Apple apps run no
JavaScript, so **every function of a step is written twice**: in the module's `.ts`, which decides,
and in `packages/core/src/tutorial/<course>/` ([core.md](core.md), slice 5). In the same change:

- A changed text, hint, title, quiz, checkpoint, or box and line of `bikeShare.ts`: nothing. The
  core reads them from the course file, which is generated from the TypeScript.
- A new or changed check, solution, seed, `nav`, or a pick's `right` and `why`: the same in
  `c4/mNN.rs`, its words letter for letter. Checks stand in the order of the `.ts`.
- A new step or check, or one with another id or kind: its entry in `steps()` of `mNN.rs`. A course
  whose file and code are apart is left out whole by the core.
- A new table a function reads: exported from the `.ts`, named in `packages/core/js/courses.ts` and
  in `c4/example.rs`.
- A new course: a folder or file beside `fixture.rs`, named in `code_of` (`course.rs`), and in
  `COURSES` of `courses.spec.ts`.

`packages/core/js/__tests__/courses.spec.ts` tells: it names the step and the check where the two
differ, a step that is missing on one side, and words of a check that no case makes it say (add one
to `BY_HAND`). Other names a box may go by, and the regular expressions of technologies, it reads
from the `.ts` and tries by itself, so write them as plain lists and alternatives.
`tutorials.spec.ts` plays the whole course on both.

## Tests

- **The integrity harness** (the engine's): for every Do and Fix step, its checks fail before
  it and pass after its solution, the solution finishes a half-done step, and every stored
  checkpoint equals the one before plus the module's solutions.
- **Journeys**: each course feature has its journey ([journeys.md](../journeys.md)).
- **The text lint** (`apps/web/src/tutorials/__tests__/courseText.spec.ts`), over every course
  `.md` file and over the texts in every course's steps in `COURSES` (a step's text and its text
  for touch, its hints, a quiz's question, options and explanations, what to remember), in
  `pnpm test`:
  - a step has at most 120 words (link addresses and code do not count);
  - every Show me anchor, in a text or in a step's `showMe`, is in `SHOW_ME_ANCHORS`;
  - no address but c4model.com (the About card may also link the licence);
  - no quotation of more than 6 words, in any quotation marks or as a block quote.
- **The overlap check**, `bin/overlap-check` (`deploy/overlap-check`, plain Node):

  ```sh
  bin/overlap-check <reference.txt…> [--denylist file] -- <files…>
  ```

  It lists every run of 8 or more words that a file shares with a reference text, after case
  and punctuation are set aside, and every phrase of a denylist (one phrase a line, `#` for a
  comment), by file and line. It exits 1 on a hit. Run it over a course's `.md` and `.ts`
  files before every merge of course content; the threshold is no hit at all. A hit against a
  site under an open licence is reviewed too. The reference texts and the denylist are not in
  the repository, so the check runs on the owner's machine, never in CI. Its own tests use
  made-up texts only.
- Before the last merge of a course, somebody who did not write it reads the whole course for
  close paraphrase: the same sentence shape, the same example, the same order. Each case is
  rewritten.
