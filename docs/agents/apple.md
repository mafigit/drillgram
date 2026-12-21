# The Apple apps

`apps/apple`: the app for iPad and iPhone in Swift, on the core in Rust linked in natively (#105).
The app draws, takes touches and owns its windows and accessibility; what decides anything is
the core's ([core.md](core.md)).

## Layout

| Path | What |
| --- | --- |
| `core/` | `drillgram-apple-core`: `packages/core` as a static library. One C function, `dg_ask(name, request)`, a function of the core by name with UTF-8 JSON in and out, the same functions as the web's (`packages/core/js/index.ts`), the scene's among them (`scene_of_view`, `lines_of_view`, `box_shape`, #116) text layout's (`text_layout`, `text_roles`, #116) and the display list's (`display_list`, `plain_lines`, #116); `dg_free` gives the answer back. The WebAssembly exports pack a pointer into 32 bits and are not used. |
| `bin/build-core` | Builds `build/DrillgramCore.xcframework` (iPad, its simulator, the Mac). Not committed. |
| `DrillgramKit/` | Swift package. `Core` asks the core (an event, a drill into a box, the breadcrumb, a workspace's file read and its log played); `Workspace` keeps the JSON as the core wrote it and reads some fields; `Scene` is what a view shows; `Renderer` draws it with Core Graphics; `CanvasView` shows it in tiles. |
| `Drillgram/`, `Drillgram.xcodeproj` | The app (SwiftUI around the canvas). The project is written by hand, its groups follow the folders; the shared scheme is `Drillgram`. |
| `Drillgram-Info.plist` | Merged into the generated Info.plist: JSON files (a `.drillgram.json` is one; a type cannot name a two-part extension) open in the app from Files. |
| `DrillgramUITests/` | Its journeys, XCUITest. |

## Memory

On 2026-12-21 a Mac with 48 GB lost its windows to memory: an iPad simulator left booted for a
day held about 11 GB beside the builds. So `bin/check` and `bin/build-core` take one heavy step
at a time (cargo, `swift build`, `swift test`, `xcodebuild`), each with 4 jobs
(`CARGO_BUILD_JOBS=4`, `swift build -j 4`, `swift test --no-parallel`, `xcodebuild -jobs 4
-parallel-testing-enabled NO -maximum-concurrent-test-simulator-destinations 1`), the core one
target after the other, and stop before a step when `memory_pressure` gives 40% free or less.
The check shuts every simulator down before the journeys and when it ends, failed or not. By
hand, keep to the same: nothing heavy beside another, one simulator, shut down after use.

## Rules

- A workspace goes back to the core exactly as the core wrote it (`Workspace.json`): the core
  compares the order of keys in places. Swift reads fields; it never writes a workspace. A
  workspace or a file's entries inside an answer are cut out of it as written (`RawJSON`), never
  decoded and encoded again.
- `Scene` is a stand-in until the core gives the display list: cards at their places and sizes,
  lines straight from border to border, the type line as `cardType` writes it. When the core
  has the display list, `Scene` reads it and decides nothing.
- Text is drawn in the system font until the core lays text out with the fonts it embeds
  (spike B, [core.md](core.md#text-layout-stage-2-decided-by-spike-b-105)); then the app draws
  in those fonts and measures only the runs they don't cover (emoji, CJK, …), one Core Text run
  per font. Text under 8 px of the screen is a bar.
- Drawing follows spike C (#105; tiles held 60 Hz at 5,000 cards in the simulator, the oldest
  iPad is not measured yet): Core Graphics into 512 px tiles of a `CATiledLayer`, drawn
  off the main thread; a pan or a pinch only moves the tiles. `draw(_:)` of the tiles is
  `nonisolated` and reads its state behind a lock: Swift 6 stops the app when a main-actor
  method runs on the tiles' threads.
- Motion is `Motion`'s (`DrillgramKit/Motion.swift`), tested there. A view switch drills: into the
  card of the box the new view looks into, out of the card the old one looked into, else a
  crossfade. The old view is a picture over the new; going in it has a hole where the card is,
  and the new view grows through it. The new view draws its first tiles before both move, and the
  zoom steps in equal factors about one point. The selection is on layers of its own over the
  tiles (a ring, dots flowing on its lines), so a tap redraws no tile. Reduce Motion: a crossfade,
  a ring that only fades, dots that stand. Tiles show without a fade of their own.
- A tap selects; a double tap on a card opens it, into the view the core says
  (`Core.drillDown`, which makes the view inside a box that has none, its neighbours around it).
  A double tap, because the first tap must keep selecting at once (design.md): neither
  recognizer waits for the other, so the card is selected before it opens. A long press stays
  free for a menu, and VoiceOver, which cannot double-tap a card, has "Open <name>" in the bar for
  the selected card. The breadcrumb leads back out (`Core.breadcrumb`), at the left of the bar,
  every crumb a button, `crumb: <label>`, the last one the view shown (selected).
- A workspace's file opens from Files ("Open in", `onOpenURL`) or "Open a file" in the bar (the
  picker): the core reads it (`Core.readWorkspaceFile`) and plays its entries into a history of
  its own (`Core.open`: `history_open`, a `replay`, the workspace of `history_view`), off the main
  thread. A file the reference refuses shows its words on the error card; what was open stays.
  The journeys hand a file over by its path in `DRILLGRAM_OPEN_FILE`, the way "Open in" does:
  Files' picker is not driven, only that it comes up.
- A new view gets new tiles (`Tiles`), fitted from the top left: a tiled layer shows its old
  tiles until it draws new ones, and the old scroll offset pushed the new view aside. "Fit" in the bar fits it so again
  (`CanvasView.fit`), moving there unless Reduce Motion is on.
- Each card is an element of accessibility, `card: <name>`, traits button and selected; each
  line after them, `line: <from> → <to>`, read as its label and its ends (`Scene.said`), its
  frame the line's box widened by a tap's slop. The journeys find cards and lines by them. A
  selected line is drawn over in the accent on a layer of its own, with a hole where its label
  is (`Renderer.labelBox`).
- Test first, as everywhere ([testing.md](testing.md)): the wrapper's Rust tests, `swift test`
  in `DrillgramKit` (on the Mac), the journeys in `DrillgramUITests`.
- `bin/ci-check` runs on Linux and has no Xcode. Before a push that touches `apps/apple`, run
  `apps/apple/bin/check` on a Mac (about 3 minutes with a built core): the wrapper's tests, that
  its crates are the core's (the licence check reads those), `swift test`, the journeys on an
  iPad simulator.
- The simulator builds arm64 only: the core is built for arm64 alone.
- The bundle id is `org.inagile.drillgram` (the owner's domain), its tests' `org.inagile.drillgram.uitests`.
  Fixed for good once uploaded to App Store Connect.
- On a device: set your team under Signing in Xcode. `DEVELOPMENT_TEAM` is not committed.
