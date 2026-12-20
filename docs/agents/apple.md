# The Apple apps

`apps/apple`: the app for iPad and iPhone in Swift, on the core in Rust linked in natively (#105).
The app draws, takes touches and owns its windows and accessibility; what decides anything is
the core's ([core.md](core.md)).

## Layout

| Path | What |
| --- | --- |
| `core/` | `drillgram-apple-core`: `packages/core` as a static library. One C function, `dg_ask(name, request)`, a function of the core by name with UTF-8 JSON in and out, the same functions as the web's (`packages/core/js/index.ts`); `dg_free` gives the answer back. The WebAssembly exports pack a pointer into 32 bits and are not used. |
| `bin/build-core` | Builds `build/DrillgramCore.xcframework` (iPad, its simulator, the Mac). Not committed. |
| `DrillgramKit/` | Swift package. `Core` asks the core; `Workspace` keeps the JSON as the core wrote it and reads some fields; `Scene` is what a view shows; `Renderer` draws it with Core Graphics; `CanvasView` shows it in tiles. |
| `Drillgram/`, `Drillgram.xcodeproj` | The app (SwiftUI around the canvas). The project is written by hand, its groups follow the folders; the shared scheme is `Drillgram`. |
| `DrillgramUITests/` | Its journeys, XCUITest. |

## Rules

- A workspace goes back to the core exactly as the core wrote it (`Workspace.json`): the core
  compares the order of keys in places. Swift reads fields; it never writes a workspace.
- `Scene` is a stand-in until the core gives the display list: cards at their places and sizes,
  lines straight from border to border, the type line as `cardType` writes it. When the core
  has the display list, `Scene` reads it and decides nothing.
- Text is drawn in the system font until the core measures text with the fonts it embeds
  (spike B, #105). Text under 8 px of the screen is a bar.
- Drawing follows spike C (#105): Core Graphics into 512 px tiles of a `CATiledLayer`, drawn
  off the main thread; a pan or a pinch only moves the tiles. `draw(_:)` of the tiles is
  `nonisolated` and reads its state behind a lock: Swift 6 stops the app when a main-actor
  method runs on the tiles' threads.
- Each card is an element of accessibility, `card: <name>`, traits button and selected. The
  journeys find cards by it.
- Test first, as everywhere ([testing.md](testing.md)): the wrapper's Rust tests, `swift test`
  in `DrillgramKit` (on the Mac), the journeys in `DrillgramUITests`.
- `bin/ci-check` runs on Linux and has no Xcode. Before a push that touches `apps/apple`, run
  `apps/apple/bin/check` on a Mac (about 3 minutes with a built core): the wrapper's tests, that
  its crates are the core's (the licence check reads those), `swift test`, the journeys on an
  iPad simulator.
- The simulator builds arm64 only: the core is built for arm64 alone.
- On a device: set your team under Signing in Xcode. `DEVELOPMENT_TEAM` is not committed.
