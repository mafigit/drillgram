# Stack and layout

- **Stack:** Vue 3, Vite, TypeScript, Vitest, Playwright, pnpm workspace, Node
  `^22.22.2 || >=24.15.0`. vite-plugin-pwa with a Workbox service worker. The Apple apps (`apps/apple`: Swift, SwiftUI
  and UIKit) run the same core linked in natively ([apple.md](apple.md)); other platforms come
  later, native to each.
- **Server:** Go with Fiber 3 and PostgreSQL 17 (`pgx`), in `apps/server`, a Go module of its
  own (owner's call, 2026-11-26). Rules: [server.md](server.md).
- **UI:** Tailwind CSS 4 (`@tailwindcss/vite`) with shadcn-vue components on Reka UI, icons from
  `@lucide/vue`, Geist and Geist Mono as the static instances the core measures with
  (`src/assets/fonts/`, made by `packages/core/bin/fonts`, [core.md](core.md); every text of
  the app, menus and forms too). Components are copied into
  `apps/web/src/components/ui/` by the CLI (`components.json`): add one with
  `pnpm --filter @drillgram/web dlx shadcn-vue@latest add <name>`. The app uses rules from
  `apps/web/src/assets/shadcn-vue.css`. If the CLI adds a package import for its stylesheet,
  use the local stylesheet and copy any additional rules the component uses. Design tokens (colours, radius, light
  and dark, the canvas and the colour of each C4 kind) are CSS variables in
  `apps/web/src/assets/main.css`; `src/composables/useTheme.ts` switches the `dark` class.
- **Design skill:** Impeccable (`/impeccable`), checked in for Claude Code (`.claude/`),
  OpenCode (`.opencode/`) and the agents that read `.agents/` (Codex, Cursor, Gemini CLI and
  others); `apps/web/.impeccable/` is its project state. Update with
  `npx impeccable update --project --no-hooks`, then check `REUSE.toml` still covers what it wrote.
- **Canvas:** the editor's paints the picture of a view itself, as one SVG, and the core in Rust moves what a
  hand has (`apps/web/src/components/canvas/PaintedCanvas.vue`, #119; [core.md](core.md)). The viewer
  has the same one, without the core. Both have Vue Flow in a build with `VITE_DISPLAY_CANVAS=0`, for one release more.
  `canvas/whichCanvas.ts` is the canvas of a build, and `whichCanvas.flow.ts` stands in its place in one on Vue
  Flow: imported by any other name, the other canvas would come along (`src/lib/__tests__/whichCanvas.spec.ts` looks).
- **Vue Flow** (`@xyflow/vue` 2, MIT) there: pan, zoom, selection, dragging
  and connecting. Its parts of ours: `ObjectNode.vue` (the card),
  `ConnectionEdge.vue` (a connector along the engine's route, label typed on the line).
  On both: `CanvasControls.vue`, `CanvasQuickMenu.vue` (the round menu of a right-click), `geometry.ts`. The workspace stays the truth: nodes are rebuilt from it and
  a finished drag is written back as an `objectsMoved` event.
  d3-zoom, which moves and zooms its canvas, is installed with one line changed
  (`patches/d3-zoom@3.0.1.patch`, `patchedDependencies` in `pnpm-workspace.yaml`): two fingers in
  exactly one point leave the zoom as it is, where d3 divides 0 by 0. A new version of d3-zoom
  needs the patch made again (`pnpm patch`, `pnpm patch-commit`), or left out if d3 mends it.
- **Markdown on cards:** `apps/web/src/lib/markdown.ts` (markdown-it, HTML off) renders a card's
  description; `canvas/cardRoom.ts` measures the room it needs with the card's own classes (keep
  it in step with `ObjectNode.vue`). Never put text on the page with `v-html` any other way.
- **Icons on cards:** `apps/web/tech-icons.vite.ts` serves the allowed icons of `@thesvg/static`
  under `/tech-icons/` and their list as `virtual:tech-icons` (`useTechIcons`). Rules:
  [icon-licences.md](../icon-licences.md).
- **Layout engine:** `packages/layout` (`tidy-layout`), Rust compiled to WebAssembly, a port of
  TALA under MPL-2.0. Rules: [layout-engine.md](layout-engine.md).
  "Arrange" runs in web workers (`apps/web/src/workers/arrange.worker.ts`), a large diagram's three
  drawings side by side, so the page stays live and an Arrange can be stopped; the quick calls (`snap`, `route`) stay on the main thread.
- **Core:** `packages/core` (`@drillgram/core`), the workspace and its change log in Rust,
  compiled to WebAssembly, checked against `packages/model`; the app opens workspaces on it. Rules:
  [core.md](core.md).
- **Layout:** `apps/web` (`@drillgram/web`, the Vue app), `packages/model` (`@drillgram/model`, shared domain
  types; `src/issues/` holds the provider-neutral issue model and `IssueProvider` interface;
  `src/diagram/` holds the editor's `Workspace` (model plus views), the format-neutral C4 `Diagram`
  model and the `DiagramFormat` converters (Mermaid first); property tests use fast-check), `packages/viewer` (`drillgram-viewer`, the viewer of J80 as an npm package, built from `apps/web`), `deploy/licences` (`@drillgram/licences`, the licence checks, see
  [licences.md](licences.md)), `deploy/overlap-check` (`@drillgram/overlap-check`, `bin/overlap-check`, see [tutorials.md](tutorials.md)), `apps/server` (the server, Go), `apps/apple` (the app for iPad and iPhone, Swift, [apple.md](apple.md)), `apps/web/worker` (the Cloudflare MCP relay for the browser-only build).
- **PWA:** the manifest config lives in `apps/web/vite.config.ts` (`VitePWA`). Icons are generated
  from `apps/web/public/logo.svg` by `@vite-pwa/assets-generator` (`apps/web/pwa-assets.config.ts`,
  `minimal2023Preset`). Run `pnpm --filter @drillgram/web generate-pwa-assets` after changing the SVG, and
  commit the PNGs. A Workbox service worker (`registerType: 'prompt'`) precaches the app shell. A page is
  asked of the site first, the precached `index.html` answers it only without a network
  (`NetworkOnly` with `precacheFallback`, no `navigateFallback`, no `directoryIndex`; J138: a proxy
  in front that signs people in sees every page load); `src/components/ReloadPrompt.vue` registers it and asks before
  updating. `workbox-window` is a devDependency because `virtual:pwa-register/vue` imports it.
- **Local tools:** [mise](https://mise.jdx.dev) installs every local dependency (Node, pnpm, Rust, Go) from
  `mise.toml`: run `mise install` once in the repo root. Add new local tools there, never as a
  global install.
- **Commands** (from the repo root): `mise install`, `mise run dev` (the server and the app's
  dev server together; the tasks are in `mise.toml`), `pnpm install`, `pnpm test`, `pnpm test:e2e`, `pnpm test:e2e:ui`,
  `pnpm typecheck`, `pnpm build`, `mise run browser` and `pnpm --filter @drillgram/web build:browser`
  (the app without a server), `pnpm --filter @drillgram/web build:viewer` and `dev:viewer` (the
  viewer, J80), `pnpm --filter drillgram-viewer build:package` (its npm package), `bin/engine build|test`, `pnpm --filter @drillgram/web generate-pwa-assets`.
  Run the dev server with `pnpm --filter @drillgram/web dev`. The server's tests:
  `bin/with-postgres go test ./...` from `apps/server`.

## Rules

- Use explicit imports (no auto-import plugins).
- Write components with `<script setup lang="ts">`.
- Put tests in `src/**/__tests__/*.spec.ts`.
- Keep shared domain code in `packages/*` with no Vue imports.
- Ask the server through `src/lib/api.ts` only, never with `fetch` in a component. A button that
  asks it is busy until the answer is there (`useBusy`).
- The workspace is the server's log. Nothing of it is written to the browser's storage but
  what waits to be sent (`lib/outbox.ts`). The browser's storage is for what belongs to the
  browser: the theme, the tab last used, how Home shows Browse (a list or a grid). When a
  workspace was opened last and whether it is starred are the user's, on the server (J132).
- The build without a server (`build:browser`, J62) has the server in the browser:
  `lib/browserServer.ts` answers what `lib/api.ts` asks, from IndexedDB. Nothing else writes
  a workspace there, and no component asks whether there is a server but to show what only one
  of the two has (`browserOnly` in `lib/api.ts`). What the app newly asks of the server gets
  its answer there in the same change, or says in the journey that it needs a server.
- Change the workspace only with `dispatch(event)` from `useWorkspaceStore`: a new kind of change
  is a new `WorkspaceEvent` in `packages/model/src/diagram/events.ts` (reducer, description, tests).
  Anything else would miss the change log, undo and redo. `applyEvent` must stay deterministic.
- Never introduce a framework or language that no issue asks for.
- Style with Tailwind classes and the tokens in `main.css`; no hard-coded colours in components.
- No requests to other hosts at run time (fonts, icons, scripts): the app asks its own server
  and nobody else, and the e2e tests block the rest of the network. The one exception is a
  shared session (J19): its browsers connect to each other, and ask the STUN and TURN servers
  that the site's own signalling server names (the Worker: Cloudflare's; the server: none
  unless `DRILLGRAM_STUN_URL` names one; none on a developer's machine and in the journeys). The shadcn-vue CLI adds a Google Fonts import to `main.css`; remove
  it if it comes back.
- A shadcn-vue `CommandItem` must sit inside a `CommandGroup`, or the list stays empty.
- Buttons and fields inside a canvas card or edge label need the classes `nodrag nopan`.
- Keep edges not focusable: a focusable Vue Flow edge is a `group` named after its ends and would
  be found by the selectors that look for objects.
- The canvas and `body` use `overflow: clip`. With `hidden` the browser can still scroll them
  (focus, scrolling a half-visible card into view), which shifts Vue Flow's coordinates.
- Fit the view through `fit()` in `CanvasControls.vue`, which takes its padding from
  `canvas/fit.ts`. Since Vue Flow 2 a number as `padding` of `fitView` is pixels, not a share
  of the diagram: `padding: 0.15` is no padding at all, and the diagram ran to the very edge
  of the canvas until 2026-11-26.
- What the signalling server of shared sessions decides is `src/collab/rooms.ts`, a pure
  function that the Worker (`worker/signalRoom.ts`) and the dev server (`signal.vite.ts`) both
  call: change the rules there, with tests. A new class of Durable Objects is a new entry in
  the `migrations` of `wrangler.jsonc`, never a change to one that was deployed.
- In a build that has it, Vue Flow is credited by name in "About this site" and in the third-party notices, not by a link
  on the canvas (J92, 2026-12-04): `hideAttribution` stays. Its warning about it shows only in
  development.
- When an issue sets or changes the stack, the commands or the repo layout, record it here.
