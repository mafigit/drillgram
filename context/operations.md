# Operations

## Setup

```sh
git submodule update --init   # packages/layout, the layout engine (github.com/mafigit/tidy-layout)
mise install          # Node, pnpm, Rust and Go from mise.toml
pnpm install          # `mise run dev` does this, and the first line where the engine is missing
pnpm --filter @drillgram/web exec playwright install   # browsers, once
```

## Develop and test

| Command | What |
| --- | --- |
| `mise run dev` | Work on the app, in one go: the server with its database (`bin/dev`) and the app's dev server, side by side, on `http://localhost:5173`. Fetches the packages first where they are missing or old. Ctrl-C stops both; the database's container stays. `mise run server` and `mise run web` start one of them, `mise run stack` the compose stack; `mise tasks` lists them (`mise.toml`). |
| `docker compose up --build` | The whole app as it runs for real: one image with the server and the built web app (`Dockerfile`), and a PostgreSQL, on `http://localhost:8080`. See "The stack" below. Needs Docker only. |
| `bin/dev` | The server for work on the app, on `:8080`, with a PostgreSQL that keeps its data between runs (a container and a volume, both `drillgram-dev-db`; `--forget` throws them away). The first start makes the admin `admin@example.org` with the password `drillgram-dev`. Needs Docker. |
| `pnpm --filter @drillgram/web dev` | The app's dev server. It sends `/api` to the server on `localhost:8080` (`DRILLGRAM_API` for another address): start `bin/dev` beside it. |
| `mise run browser` | The app without a server (`dev:browser`), on `http://localhost:5174`: the browser keeps the workspaces. See "Without a server" below. |
| `pnpm --filter @drillgram/web dev:viewer` | The viewer (J80) in the dev server: `/viewer.html?src=<file>` with a file exported for the viewer in `apps/web/public/`. |
| `pnpm test` | All unit tests, headless, one run. |
| `pnpm typecheck` | vue-tsc for `apps/web`, tsc for `packages/*`. |
| `pnpm test:e2e` | Every journey on all Playwright projects, headless, against the server with the built app (`apps/web/e2e/serve`: builds both and starts a PostgreSQL that goes with it), and the project `browser-only` against the app built without a server (`apps/web/e2e/serve-browser`, port 4174). J80, J192 and some more ask the viewer too (`apps/web/e2e/serve-viewer`: `build:viewer` and `vite preview`, port 4175). Needs Docker and Go. |
| `pnpm test:e2e:ui` | Playwright UI for local debugging. |
| `pnpm build` | Build every package. |
| `pnpm --filter @drillgram/web generate-pwa-assets` | Regenerate icons after changing `apps/web/public/logo.svg`; commit the PNGs. |
| `bin/with-postgres go test ./...` (in `apps/server`) | The server's tests, on a PostgreSQL that goes with the command (a container; needs Docker). |
| `bin/ci-check` | The check before a push: of the full check the parts that what changed since `origin/main` can turn red, WebKit's and the tablet's journeys only where one changed (`deploy/changed-parts`; `bin/ci-check changed <base>` for another commit). CI runs every part on every push. `bin/ci-check all` is the full check: the server's format, `go vet` and tests, unit tests, typecheck, the licence gate (`pnpm licences`) and journeys in the pinned Playwright image without network, then the licence of every file (`deploy/licences/reuse`). Needs Docker, and Node and git to tell what changed. `bin/ci-check <part>` runs one part alone (`image`, `image-key` and `image-layers` for GitHub's job before the others, `unit`, `core`, `chromium`, `webkit`, `tablet`, `phone`, `browser-only`; `unit` is without the tests of the core, which are `core`; a share of a project's journeys or of the core's tests with `bin/ci-check tablet 1/2`), as CI runs them side by side; with `DRILLGRAM_CI_IMAGE` set the parts share the image that `image` built. |
| `bin/public-check` | Fails when a file names an address of a private network, a local host or a Docker daemon's open port. First step of `bin/ci-check`. |
| `bin/pre-push` | The check before a push to GitHub, as git's pre-push hook: only the public history, only the address of the repository, nothing `bin/public-check` refuses. Link it once in a clone; see `docs/agents/publishing.md`. |
| `bin/docker-build` | `docker build` that says nothing unless it fails; then the whole build log, and a hint when the Docker host's disk is full. The checks build with it. |
| `pnpm diagram [<exported file>]` | Writes `docs/diagram`, the diagram of Drillgram the README shows, from the one file there that is edited. See "The diagram of Drillgram" below. |
| `pnpm licences` | The licence gate alone: npm packages, the engine's crates and the server's Go modules against `deploy/licences/licences.allow.json`, and whether the texts of the crates in our programs are those of what is linked (see `docs/agents/licences.md`). |
| `pnpm licences:crates` | Writes those texts anew, after a crate or Rust itself was taken in another version. Needs cargo. |
| `deploy/licences/reuse` | `reuse lint` alone: every file against `REUSE.toml`. Needs Docker. |
| `bin/overlap-check <reference.txt…> [--denylist file] -- <files…>` | Every run of 8 or more words a file shares with a reference text, and every denylisted phrase, by file and line; exits 1 on a hit. Run over course content before it is merged (`docs/agents/tutorials.md`); its references stay off the repository, so it is not in `bin/ci-check`. Needs Node. |
| `DRILLGRAM_WRITE_TUTORIAL_CHECKPOINTS=1 pnpm --filter @drillgram/web exec vitest run src/tutorials/__tests__/<course>.spec.ts` | Writes a course's stored checkpoints anew (Tutorial 1/11), after a change to its start, seeds or solutions: the course's integrity test fails while one is stale. Each course's spec says the file it writes (the fixture's: `apps/web/src/tutorials/fixture/checkpoints.json`; the C4 course's, `c4Course.spec.ts`: `apps/web/src/tutorials/c4/checkpoints.json`). |
| `pnpm --filter @drillgram/core courses:write` | Writes the courses' plain data (texts, quizzes, checkpoints, the example) from their TypeScript to `packages/core/pkg/courses.json`, the file an app without JavaScript bundles and gives the core once. Generated, never committed. |
| `packages/core/bin/check-logs <folder or file> …` | Opens saved workspaces on the core in Rust and on the model and says whether they come to the same, every state of each history and the words for each change. It takes workspaces' files ("Export workspace", or the folder the app keeps them in), diagrams saved for the viewer, and rows of the server's log, one JSON object a line: `psql -At -c 'SELECT row_to_json(e) FROM workspace_log e'`, into a file or straight into it as `/dev/stdin` (the README has the commands for compose and the Helm chart). It only reads and sends nothing; it prints counts, and of a file that differs its name and the kind of thing that differs, nothing of what is in it. Ends with 1 when anything differs. Needs Node and `packages/core/bin/build small`. |
| `deploy/xmi-check/check --samples <image>` | The XMI export read by another implementation of UML: Eclipse UML2 5.5.3 with OMG's UMLDI, DI and DC, in a container thrown away; `<image>` is the check's image (`apps/web/e2e/Dockerfile`), which writes every slice's sample. `deploy/xmi-check/check <file.xmi>…` reads given files. Needs Docker and, to build, the network. Not in `bin/ci-check`: run it when the XMI export changes ([uml.md](../docs/agents/uml.md), "An independent reader"). |
| `deploy/sysml-check/check <image>` | The official examples check of SysML v2 (SysML 10/10): every `.sysml` and `.kerml` file of the SysML v2 Release 2026-10 read by our parser, printed back byte for byte and imported; our own models and the Release's examples rewritten by our text editor, with the layout annotation, read without an error by the pilot implementation of that release (0.64.0). `<image>` is the check's image (`DRILLGRAM_CI_IMAGE=<image> bin/ci-check image`). Prints a table, fails on anything not in `deploy/sysml-check/gaps.tsv`. Needs Docker and, to build, the network. Not in `bin/ci-check`: run it before pushing a change to SysML's parser, import or export ([sysml.md](../docs/agents/sysml.md), "The official examples check"). |

Failed e2e runs leave traces, screenshots and videos in `test-results/` and the HTML report in
`playwright-report/` (both gitignored).

At startup, `bin/dev` prints the server address and admin email. It passes the admin password
to the server through `DRILLGRAM_ADMIN_PASSWORD`.

## The stack

`compose.yaml` runs the app's image and a PostgreSQL. `docker compose up --build` builds the
image first (a few minutes the first time: the layout engine, the web app, the server);
`docker compose down` stops it and keeps the database (the volume `drillgram_db`), `down -v`
throws it away.

- The first start makes the admin `admin@example.org` with the password `drillgram-dev`.
- It listens on this machine alone (`127.0.0.1:8080`). For anybody else, put a proxy with TLS
  in front and set `DRILLGRAM_PUBLIC_URL`.
- Settings go in a file `.env` beside `compose.yaml` (in `.gitignore`: it holds passwords).
  `POSTGRES_PASSWORD`, `DRILLGRAM_ADMIN_EMAIL`, `DRILLGRAM_ADMIN_PASSWORD` and `DRILLGRAM_PORT`
  are read by `compose.yaml`; every `DRILLGRAM_*` variable in it reaches the server (the table
  below), single sign-on and the proxy's header among them.
- A proxy in front that signs people in by its own cookie (Envoy's OAuth2 filter with an SSO,
  oauth2-proxy) sends a request whose sign-in ran out on to the SSO. That needs nothing set
  (J138): the service worker asks the site for every page first and answers from its copy only
  without a network, so a link or a reload passes the proxy and signs in again. A request of the
  app that the proxy sends to its sign-in is not followed: the app says "Your sign-in has run
  out", keeps unwritten changes in the browser, and loading the page signs in again. Up to
  2026-12-11 the copy answered every page, the proxy saw none of them, and the app said "The
  server does not answer" until Ctrl+Shift+R.
- A proxy in front must take a request of 16 MiB at `/api/workspaces/<id>/log` (J197): one change
  can carry a drawing's images. nginx takes 1 MB unless told (`client_max_body_size 16m;`). One
  that takes less refuses the change, and the app takes it back and says so; the changes after it
  are kept.
- A new database password after the first start does not change the one the database has: the
  volume keeps it.
- The image runs as a user who owns nothing and has no shell. Its health check is the program
  itself: `drillgram health`. The licence texts of what is in it are under `/licences`.
- Nothing in the repository sets a content security policy. A proxy in front that does must allow
  `script-src 'wasm-unsafe-eval'`, for the core and for the layout engine: without it no workspace
  opens, and a card says "This browser does not run a part of Drillgram (WebAssembly)". Before the core it
  was needed for "Arrange" alone (#119).
- `bin/ci-check` does not build this image: after a change to the build of the app or the
  server, run `docker compose up --build` once.

## On Kubernetes

The [Helm chart](../deploy/helm/drillgram/README.md) installs the hosted image and an optional
PostgreSQL StatefulSet. The bundled database uses a volume claim that survives Helm uninstall.
Before each upgrade and rollback a Job of the chart dumps the database (`pg_dump`) to the volume
claim `<release>-backups` and keeps `backup.keep` dumps; the upgrade stops when it fails. It is on
with the bundled database and off with an external one unless `backup.enabled` says so. The
server migrates at its start (`docs/agents/server.md`), while the old pod still serves.
Any release may be upgraded to any later one directly, without the ones between (`docs/agents/server.md`,
"Every jump"). On 2026-12-28 each of the 217 releases from 0.1.0 to 0.155.1 was started from its published image,
filled over HTTP and upgraded to the server with migration 0006: every row was as before. The chart's names, selectors, volume claims
and PostgreSQL's major version (17) have been the same in all of them; another major version does not start on
the old data by itself.
The external mode takes a PostgreSQL connection URL from a Kubernetes Secret. The app it runs
has everything the server has: agent sharing over MCP (`/mcp`, "Connect an MCP client" below)
and shared sessions (`/signal/<room>`), both WebSockets the server keeps in memory. So the chart
runs one replica, and a new release (a new pod) ends the sessions that were open. Its Ingress
gives WebSockets an hour with ingress-nginx's annotations (the defaults of
`ingress.annotations`); another controller needs its own (the chart's README). `stunUrl` is
`DRILLGRAM_STUN_URL`. For a platform that expects a fixed Service, `nameOverride` and `service.port`
rename the label and the Service port; the pod keeps 8080. `git.existingSecret` switches on workspaces kept in
git (J199; `git.authorEmail`, `git.privateAddresses`), with an `emptyDir` for the compiled git client, as the
container's root is read only; `networkPolicy.enabled` adds a NetworkPolicy, off by default. Memory for a sync,
and how the secret is changed: the chart's README.

On its end (SIGTERM) the server closes its listener at once and finishes the requests that are open, for up to 10 s.
The cluster takes the ending pod out of the Service at the same moment but not in the same instant: for 0.1 to 0.2 s new
connections still went to it and were refused, and one sent as the pod was gone hung until its client gave up (the node
goes on sending its packets to the address of the dead pod, and those of a later connection from the same port). So on Kubernetes 1.30 or later the chart lets the pod serve on for 5 s
first (`lifecycle.preStop.sleep`; the image has no shell for a command, and earlier clusters refuse the setting).
It is not a value: 5 s and the 10 s fit into the pod's 30 s, and nobody has a reason to change it.

The chart's tests are [Chainsaw](https://kyverno.github.io/chainsaw) tests in
`deploy/helm/tests`, a folder each, each in a namespace of its own: `rendering` (lint, the
settings the chart refuses, an HTTPS setup the cluster takes, the Ingress's timeouts, one
replica, `stunUrl`, `nameOverride` and `service.port`, how an ending pod serves on, the backup Job before an upgrade, the settings for git, the
NetworkPolicy), `bundled` (the admin signs in; the app's files, `/sw.js` asked for anew
each time and no app page for a missing `/assets/` file; a WebSocket to the agent's socket and
to a room; `/mcp` refuses who has no token (`app-check.sh`); a workspace survives a restart of
the PostgreSQL pod) and `external` (a PostgreSQL in another namespace; no StatefulSet or volume
claim of the chart's, the app's users are in that database) and `upgrade` (the last release
from GitHub Releases, with its own image from GitHub's registry, keeps a workspace with a view
and an invite link; after the upgrade to this chart and image the workspace, its log and the
links are there and open it for somebody new (`kept.sh`), and the backup the upgrade took
restores into a database of its own (`backups.sh`); a second upgrade keeps `backup.keep` dumps; then a workspace is kept in a git repository on a host
in the cluster, and still is after an upgrade that changes the secret (`git-host.sh`)).
`rolling` replaces the pod three times while a pod in the cluster asks the Service without a pause: every request is answered.
`upgrade` needs the network, and a release to start from (`PREVIOUS_CHART`, default the latest
one). The Helm workflow runs on a pull
request that changes the chart, the image's build, the server or the web app. `bin/helm-check [chart] [image]` runs them against the cluster kubectl points at,
which has the image loaded; the Helm workflow makes that cluster with kind and tests the
packaged chart there, before every release. Locally the tools are those of the workflow's
`env` (mise installs them; Chainsaw as `aqua:kyverno/chainsaw`). Where Docker runs in an LXC
container (Proxmox), kind's kubelet may not open `/dev/kmsg`; a kind config with
`extraMounts` of `/dev/console` as `/dev/kmsg` on the node lets it start (found 2026-11-27).

Releases come by themselves (since 2026-11-27; before, a tag was pushed by hand and only 0.1.0
was ever released): after the check of a commit on main is green, CI's job `release` calls the
Helm workflow, which works out the next version from the commit messages since the last
`helm-v` tag (`deploy/release`: `feat` minor, `fix` and `perf` patch, a breaking change major,
before 1.0 minor; `test`, `docs`, `ci`, `chore` and the like none). With one, it tests the chart
on kind, publishes the hosted image to GitHub Container Registry and the chart to GitHub
Releases (also as `drillgram.tgz`, which `releases/latest/download/` finds), and tags the
commit. One release runs at a time. The commit messages decide: a change users notice needs
`feat` or `fix`. A `helm-v<version>` tag pushed by hand still releases that version. A commit
that main overtook with a change under `.github/workflows` is not released, and its run says so:
GitHub refuses the workflow's token a tag there (403, 2026-12-23). The newer commit's run releases
both.

The image is for amd64 and arm64, built without emulation: the Dockerfile's build stages run on
the runner's platform for both, and Go cross-compiles the server (emulated, arm64 took 15 of the
release's 16 minutes, 2026-11-27). The test of the chart puts its image's layers in GitHub's
cache (scope `image`), and the release takes them from there.

### Back to the release before

When a release is wrong and cannot be mended at once, the one before it is put back. No build can be told to
do without the core in Rust, nor with another canvas (#119; both could up to 0.136.0).

- **On Kubernetes** `helm rollback`, or an upgrade to the chart of that version. **As an image** its tag. **On
  Cloudflare** the build of its tag, `helm-v<version>`, put there by `mise run cloudflare`.
- The browsers get it at the next page they load: the app's files are asked for anew by what is in them, not by
  their date (`architecture.md`).
- **The workspaces need nothing.** A workspace's log is the same text whichever version wrote it, also one whose
  log is still kept by the model in TypeScript, so each opens what the other wrote, undo and history with it, and
  what waited in a browser's outbox is sent. `packages/core/js/__tests__/goingBack.spec.ts` holds that over every
  kind of change, and `workspaceLog.spec.ts` with pages of both on one workspace. Only a change of a kind the older
  version does not know is not read by it: a card says that this workspace needs a newer Drillgram, and nothing is
  written (J191).
- **A file exported while a release without the git sync (0.155.1 or older) is back** has no note of what a sync left
  out (`leftOut`): brought into a workspace later, it can bring that back.

## The Apple apps

- On a Mac with Xcode and the repo's Rust (`mise install`): `apps/apple/bin/build-core` builds the
  core for iPad, its simulator and the Mac (about a minute the first time), then open
  `apps/apple/Drillgram.xcodeproj` and run the scheme `Drillgram`.
- `apps/apple/bin/check` is the check before a patch that touches `apps/apple`: `bin/ci-check`
  runs on Linux and does not build it. About 22 minutes whole; `bin/check <Journey> …` runs the
  journeys named alone, for while working.
- `.github/workflows/apple.yml` runs it on GitHub's Macs (`macos-26`) on a push to main that
  touches `apps/apple`, `packages/core`, `packages/layout` or the workflow, and by hand
  (`workflow_dispatch`): a job builds (`bin/check build`, the crates and the wrapper's builds in
  GitHub's cache), four run the journeys in shares (`bin/check share K/N`, `bin/shares`). A red
  share keeps its result bundle as an artifact for a week. One run at a time; of several that
  wait, the newest. Where GitHub has no Mac free it cancels a job after
  some 15 minutes: `.github/workflows/apple-again.yml` starts such a run again, up to six tries in
  all, and never one in which something failed (`deploy/changed-parts/src/again.ts`).
- On a device: set your team under Signing in Xcode; none is committed.
- **Without a Mac**: the workflow's job `build` also builds the app for a device, unsigned
  (`deploy/release/build-app.sh`), and `publish` puts it up (`publish-app.sh`), on main only: version
  `0.1.<run>`, the newest three, all in the one release `app` with `apps.json`, a source in
  AltStore's format. `publish-app.sh` puts the same `apps.json` on the branch `app-source`, which was made
  once by hand and must stay: Sidelight takes no source from github.com itself. Sidelight, SideStore or
  AltStore take `https://raw.githubusercontent.com/mafigit/drillgram/app-source/apps.json`,
  sign the app with one's own Apple account and keep it up to date. `publish` waits for `build` (the wrapper's and the Kit's
  tests), not for the journeys. The release `app` must never become the latest one: the Helm
  chart's address is `releases/latest/download/drillgram.tgz`.

## The viewer

- `pnpm --filter @drillgram/web build:viewer` writes `apps/web/dist-viewer`: `viewer.html`,
  `embed.js` and their files (about 6,100, most of them card icons). Every address is relative,
  so the folder works anywhere on a static host; nothing answers for a missing file.
- It is on the same canvas as the editor (#119), which paints a view's picture by the page's own code there,
  without the core.
- The scripts that measure the canvas, all in `apps/web/scripts`; run one alone, as anything beside it
  changes the figures. Each measures the build that is there and, with `BEFORE=<folder>`, another one beside
  it; `canvases.mjs` (the viewer) and `editors.mjs` (the editor) say how to build them.
  - `canvas-frames.mjs [cards,…] [browser]`: the frames of a pan and a zoom in the viewer.
  - `canvas-drag.mjs [cards,…] [browser]`: those of a drag and a pan in the editor, with what the core was
    asked meanwhile.
  - `canvas-steps.mjs [cards,…] [browser]` goes through what a person does with a large diagram (open it,
    pan, zoom, select one card, twenty, all, drag, drop, open a box and come back, "Arrange") and prints a
    table: the longest piece the page is held in each step, the usual frame of a move, how long until all is
    quiet, and the tab's memory after opening.
  - `history-steps.mjs [cards,…]`: how long undo, redo, a look at the past and a restore hold the page.
- `pnpm --filter drillgram-viewer build:package` (or `npm pack` in `packages/viewer`) puts that
  into the npm package. Use in a site: `packages/viewer/README.md`.
- A release goes to npm by itself from `.github/workflows/viewer.yml`, after every green run of
  CI on main: `deploy/release` works out the next version from the commits since the last
  `viewer-v` tag that change what the viewer is built from (`VIEWER_PATHS` in the workflow:
  `apps/web` but its journeys, `packages/model`, `packages/layout`, `packages/viewer`, the
  lockfile; `feat` minor, `fix` and `perf` patch, nothing for tests, docs or chores). The
  workflow sets that version, stages the package and pushes the tag. A tag `viewer-v<version>`
  pushed by hand still releases that version. The `version` in `packages/viewer/package.json`
  is for checks only (0.0.0). Releasing it by hand once let 0.1.1 fall 856 commits behind the
  editor (2026-12-10).
- npm takes it from that workflow without a token (trusted publishing) and records where it was
  built (provenance, recorded in Sigstore's transparency log). `deploy/release/stage-viewer.sh`
  stages it and tries again, three times a minute apart, when that log refuses the record
  (`TLOG_CREATE_ENTRY_ERROR`, a 500: it did on three of four runs on 2026-12-11); if all three
  fail, re-run the failed job in GitHub once status.sigstore.dev is green. It is staged: approve it on npmjs.com (or `npm stage list drillgram-viewer`, then
  `npm stage approve <id>`), with 2FA; only then is it live. One staged version may wait: a run
  fails while the release before the newest tag is not live, and says so. Approving the newest is
  enough.
- Once, before the first release: publish `0.1.0` by hand (`npm login`, then `npm publish` in
  `packages/viewer`; npm sets up trusted publishing only for a package it has), then on
  npmjs.com, the package's settings, "Trusted publisher": GitHub, `mafigit/drillgram`, `viewer.yml`,
  no environment, "Allowed actions" left unticked (staged publishing only).

## The diagram of Drillgram

The README shows Drillgram's own architecture, drawn in Drillgram; the same diagram is interactive on
https://mafigit.github.io/drillgram/ (J198). All of it comes from one file, `docs/diagram/drillgram.drillgram.json`.

To change it:

1. In the app: "Import workspace", choose that file, edit, "Export workspace".
2. `pnpm diagram <the exported file>`. It keeps of the export what the diagram is now, not its history nor
   who made it, and writes everything in `docs/diagram` anew: that file, `viewer.json` and the pictures.
   Without a file it writes them from the one that is there. Commit all of it.
3. A diagram that is new, gone or has other boxes: change the README too, its pictures, links and the words
   for who does not see them (`alt`). The unit tests (`ownDiagram.spec.ts`) say what is missing.

What the diagram keeps to, beside C4:

- **Code** (level 4): one component in each container opens into its code, at most three members to a box,
  those that tell what it is for, inherited ones too. A box of
  code carries a tag of the group "Source", whose name is the path of the file it is in, and its technology says how it is
  declared there ("TypeScript interface", "SQL table"). The unit test looks up each name and member in that
  file: move or rename the code and the test says so.
- **Setups**: "On iPad and iPhone", "On Cloudflare" and "Self-hosted with Helm" are added views of the Overview,
  so the viewer has them as tabs beside the context it opens on. Their nodes hold the containers of the model
  (`View.deployed`), never a copy. The app draws a line between two nodes wherever their containers
  talk, and no view can leave one off: so in the Helm view the browser and the agent's client are nodes without a
  container, and the Pod holds the server and the web app, which are one image. They follow `apps/apple`, `apps/web/wrangler.jsonc` and
  `deploy/helm/drillgram`, by hand: no test compares them.
- **What opens**: a box that opens into a picture has the shape "Processes", a stack of sheets, and the key
  says what it means. Not a colour: the SVG in the dark theme draws the theme's light ink on a card's light paper.
- **Places**: rows and columns, nine boxes at most, wider than high. The test holds a picture to that.

`pnpm diagram` builds the layout engine and the core first, which reads the export's log, so it needs cargo, and
Playwright's Chromium (`pnpm --filter @drillgram/web exec playwright install chromium`). On a machine that cannot
run that, in the image of the journeys, after `pnpm install`, `pnpm --filter tidy-layout build:engine` and
`pnpm --filter @drillgram/core build:core`:

```sh
docker run --rm --init --ipc=host --network none --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:/w" -w /w/apps/web mcr.microsoft.com/playwright:v1.65.2-noble node scripts/own-diagram.mjs
```

One file gives the same pictures, byte for byte, in that image and on a Mac.

The tests compare what holds on every machine: the boxes and their places, all words, which boxes a line joins,
the two themes. They do not see a label that lies on another line or on a frame's edge: look at
the pictures. Nor that the app draws or lays lines otherwise since: run `pnpm diagram` after such a change to have
them as the app draws now. They are 90 to 150 KB each, most of it the fonts inside.

`.github/workflows/pages.yml` publishes the site on a push to `main` that changes the diagram, `deploy/pages` or what
the viewer is built from, and by "Run workflow". It does not wait for CI. Once, by hand: Settings, Pages, "Source: GitHub
Actions". Until then the job `build` is green, `deploy` fails with "Ensure GitHub Pages has been enabled", and
the links of the README lead to a page that is not there. To see the site before: `pnpm --filter @drillgram/web build:viewer`,
`node deploy/pages/site.mjs <folder>`, and any static server on that folder.

## Without a server

`pnpm --filter @drillgram/web build:browser` builds the app to run in the browser alone and
writes it to `apps/web/dist-browser` (about 6,100 files, 30 MB, most of them card icons). Any
host of static files can give it out, if it answers an address that is no file (`/w/<id>`)
with `index.html`.

- The diagrams are in the browser that drew them (IndexedDB, database `drillgram`), per
  address of the app: another browser, another device or another address starts empty, and
  clearing the site's data deletes them. The app asks the browser once to keep its storage
  when the disk runs full (`navigator.storage.persist`); a browser may say no.
- The build holds the core in Rust, on which workspaces open (#119):
  `assets/drillgram_small-<hash>.wasm`, 1.65 MB as it is, and needs cargo. A host answers 404
  for one of an earlier build (the app's page in its place is understood too) and should pack it: 470 kB
  in Brotli, 543 in gzip. Cloudflare packs
  `application/wasm` by itself and has the browser ask whether a file is still the same before each
  use, one round trip where the offline copy does not answer yet.
- It holds `assets/drillgram_canvas-<hash>.wasm`
  too (#119), about 4.4 MB, 1.4 with gzip: a page fetches it after it has drawn a diagram, the open workspace's
  log goes on in it, and it moves what a hand has on the canvas. Until it is there, and where it does not come, a
  diagram is looked at, and a press that would move something says why it does not. It is in the offline copy
  (13.5 MB in all, 4.3 with gzip).
- `assets/drillgram_together-<hash>.wasm` (1.7 MB, 563 kB with gzip) and `assets/gitSync.worker-<hash>.js` (21 kB, 8) are
  fetched when a workspace that is kept on GitHub or GitLab is synced (J200), and `assets/gitStart-<hash>.js` (13 kB, 5) once
  one is connected or about to be. The first two are not in the offline copy. The first load holds 1 kB of it (with gzip).
- **A site with a Content-Security-Policy** has to let the page connect to `https://api.github.com` and to each GitLab
  that is used (`connect-src`). Ours sends none. The host has to let pages of other sites ask its API: GitHub and gitlab.com do.
- The token somebody gives for a repository is in their browser's database `drillgram-git` and goes to that host alone. Nothing of it
  reaches this site or Cloudflare. Clearing the site's data deletes it; the host's settings end it.
- What a first visit fetches, and when: `node apps/web/scripts/first-visit.mjs <folder of a build>…`.
- A static host sees requests for files. The Cloudflare build also supports optional agent
  sharing, and shared sessions (J19): the browsers of a session meet at `/signal/<room>` of the
  site and talk to each other directly from there on.
- A new version reaches a browser as with a server: the service worker fetches it and the app
  asks before it reloads.
- The build carries an imprint and a privacy policy (`apps/web/imprint.html`, `privacy.html`),
  linked under "About this site". They are of who runs the site, not of the app: they name the
  owner and Cloudflare as the host. Who gives the app to others under another address, or
  from another host, writes their own into these two files first. A site for everybody must
  name who runs it (in Germany § 5 DDG, § 18 MStV, Art. 13 GDPR). The owner's postal address
  and e-mail address are not in yet: the pages say "to be filled in" where they belong. The build with a server has
  neither page.

### On Cloudflare

The workflow deploys every commit on `main` that passed its check ("CI" below); by hand it
is the same command. `mise run cloudflare` builds and then runs `wrangler deploy` in `apps/web`
(`wrangler.jsonc`). The Worker named `drillgram` serves the static assets, the optional MCP
relay and the meeting point of shared sessions ("Shared sessions" below) at
`drillgram.<your subdomain>.workers.dev`. The free plan includes all of it. Static file
requests do not count toward the Worker request limit.

- It reads `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` from the environment. The token
  needs the permissions of Cloudflare's template "Edit Cloudflare Workers"; with less, the
  deploy stops with "No access to the specified resource". Without the two variables wrangler
  uses the account of `wrangler login` on this machine: check with `wrangler whoami` that it
  is the one you mean.
- An address of your own is set for the Worker in Cloudflare's dashboard (Settings, Domains
  & Routes), not in `wrangler.jsonc`.
- The name of the Worker is in `wrangler.jsonc`; another name is another Worker with its own
  address, and so with its own, empty storage in every browser.
- Which request reaches the Worker, Cloudflare's router of the static assets decides, by
  `wrangler.jsonc` (`src/lib/__tests__/cloudflareRouting.spec.ts` asks it, in wrangler's local
  runtime): a file that is there goes out without the Worker; for what is not a file, a
  navigation gets the app's page (`single-page-application`) and any other request the Worker.
  So no `run_worker_first`: with that list, the app's page answers every request for what is
  not a file, the Worker's addresses must be listed, and a file of `assets/` that is not there
  could reach the Worker only if all of `/assets/*` did. Up to 2026-12-03 it did, and each
  file of the app was a request of the Worker: on Cloudflare one more against the limit, in
  wrangler's local runtime 13 ms instead of 1 and seconds on a busy machine, where the journeys
  of `browser-only` found the page still white after 5 s (issue #42).
- A file of `assets/` that is not there is answered 404 by the Worker, never with the app's
  page: Cloudflare's `single-page-application` handling would give `index.html`, and Chrome
  then refuses it as a script (J72). The page then drops the browser's copy (the service worker)
  and loads anew; it waits only for a copy that answers pages, not for one still being filled,
  which Chromium drops only once its precache is done.
- A browser that opens `/mcp`, `/signal/<room>` or `/api/agent/socket` as a page gets the app's
  page, not the Worker's answer: MCP clients and sockets are no navigation.
- The variable `AGENT_HELP` (none by default) is the server's `DRILLGRAM_AGENT_HELP`: how agents
  reach this site, in your own words, shown in **Connect agent** in place of its own steps
  ("Behind a proxy that signs people in" below). The Worker gives it out at `/api/agent/help`.

#### Connect an MCP client

The same with a server (the image, the chart, `mise run dev`): there the relay is the server
itself, at `/mcp` of its address, and the tab that shares is signed in. Behind a proxy, let
WebSockets through to `/api/agent/socket`.

1. Open a workspace in the app with a server or the Cloudflare build. Select **Connect agent**,
   then **Start sharing**.
2. Copy the **MCP URL** and the **Bearer token**. Keep the Drillgram tab open.
3. In **How to connect**, select the tab for your client. The same steps are below.

To test the connection, ask the client to read the open Drillgram diagram. It can use
`read_diagram` for the active view and `read_workspace` to find IDs across the workspace.
The tools let it:

- Open a view or drill into a box. Add, copy, rename and delete custom views.
- Add, edit, duplicate, place, move and delete boxes. Edit table columns and choose icons.
- Import icons of its own straight into the workspace (`import_icons`: SVG texts or an Iconify
  set, cleaned, 256 KB a call), find them and the libraries' (`search_icons`), put them on boxes and take a set out
  again (`remove_icon_set`).
- Add, label, color and delete relationships. Create, edit and remove group frames.
- Arrange the diagram or specific boxes. Load an example of the catalogue (J90) into an empty workspace.
- Import Mermaid C4, Mermaid flowcharts and D2. Export Mermaid, D2, SVG and PNG.
- Read the change history, undo, redo or jump to a history position.
- Find where a box is used (`find_usages`) and read the dependency matrix of a box or of the
  Overview (`read_dependency_matrix`).
- Read the grid of SysML requirements, with what satisfies and verifies each (`read_requirements`).
- Draw a SysML sequence view: `create_interaction` with `notation: 'sysmlSequence'`, then boxes and `add_message` as on a UML sequence diagram.
- Draw a flow as a collaboration or a sequence diagram (`set_flow_style`), and read the whole
  model as nodes and edges (`read_model_graph`).

Select **Stop sharing** in Drillgram to end access.

##### Without an open tab, on your own server

With the server (not the Cloudflare build) an agent can work in your workspaces while nobody has Drillgram open (J201).

1. Open **Account**, then **Access tokens**. Give the token a name, choose whether its agent may **only read** or **read and change**, and the days it is
   good for (90 are filled in, 365 at most), and select **Make token**.
2. Copy the **MCP URL** and the **Bearer token**, which is shown this once, and set your client up with them as below.
3. Ask for a diagram by the name of its workspace, or paste its link.

The agent sees every workspace you can open. One that may change edits those you can edit: its changes are in the history as yours, by an
agent, show at once wherever the workspace is open, and are undone like any other. It can undo its own changes, and nobody else's.
It finds the app's icons and, if you are a member of the workspace's space, those of that space's library; a library that only your browser has it does not see.
It gathers a landscape from the workspaces you can open, and updates it (J99): up to 50 at once whose histories are 32 MiB together.
For most questions a token that only reads is enough. **Revoke** ends a token at once. A new password of
your own does not end your tokens; one that an admin sets you does. What it cannot do by itself (an SVG with signs the server has no
font for, such as → or 注, a course, a very large workspace or arranging a very large diagram), it says, and a shared tab can.
A card it writes with such signs may be one step (20 px; in Burmese two) too tall or too short for its text until it is resized or its description is changed.
Arranging in the app places the cards anew, but does not fit them to their text. An SVG it makes by itself has the diagram's icons, as the app's
export has, and its lines run round the cards as there. It carries no fonts, and on a very large diagram (about 90 lines between 40 cards, or 120 between a few)
the lines are drawn with one bend at most and may cross a card: the agent is told so. Export it in the app where that matters.
A PNG it paints by itself is as large as a model can see (2,576 pixels a side at most), or with `size` "full" as large as the app's. It has the arrows and the usual signs; in the place
of any other the server has no font for (emoji, 注) stands a frame, and the agent is told which signs those are.
Of a large diagram it can ask for a part close up, by the names of boxes or an area, which is quicker for the server too. With a tab the same works.

A proxy that signs people in must let `/mcp` through to the server with its `Authorization` header as it came.

The first call after a start takes some 3 seconds longer, and the server needs about 0.15 GB of memory more from then on. A
call may take some 350 MB on top for a workspace with a very long history (20 to 30 MB), two at a time; a usual one takes far less. The whole server took 0.9 GB at most,
so a memory limit of 1 GiB holds; one that also syncs workspaces with git needs more (the chart's README).
Two at a time also keep up to two processor cores busy. An SVG with very many lines takes some 4 to 5 seconds of a core on a desktop machine, and a
call is stopped after 20 seconds. So on a machine with a single slow core, or a container held to less than half a core, such an SVG may be refused as too long, and others who
ask meanwhile are told after 10 seconds that the server is busy. Smaller diagrams are not affected. Give the server a whole core, better two, if agents make many pictures.
PNGs take 64 MiB together at most, however many are asked for at once, and up to half the processor cores while they are painted. Who has no turn within 30 seconds is told so.
Nobody holds all of that with pictures they do not fetch: with 16 MiB of those, a person's next one waits.

##### Behind a proxy that signs people in (an MCP portal)

When the proxy in front (`AUTH_PROXY_*`) also stands in front of `/mcp` and names the user, as
an organisation's MCP portal does, the agent needs no token: `/mcp` sends its calls to the
newest tab of that user that shares. Without one it still answers (the portal stays
connected), and a tool call says to open Drillgram. Tick **Let agents in whenever Drillgram is
open here** in **Connect agent**: the browser remembers it, and every workspace it opens shares
at once, and again when the hour is up. A session cookie alone is no way into `/mcp`.

The steps of **Connect agent** (the MCP URL of this server, a token) are wrong there. Say in
`DRILLGRAM_AGENT_HELP` how your agents connect, in Markdown, and the dialog shows that in their
place, for example:

```sh
DRILLGRAM_AGENT_HELP='Your agent reaches Drillgram through the [MCP portal](https://portal.example.org). Tick the box below and keep this tab open.'
```

With the Helm chart, put it in a ConfigMap or Secret named in `envFrom`. On Cloudflare it is the
Worker's variable `AGENT_HELP` (`wrangler.jsonc` under `vars`, or the dashboard).

##### Claude web and desktop

Use the deployed HTTPS URL. Claude's custom connector needs access to **Request headers**,
which Anthropic is rolling out. If the option is missing, use Claude Code below.

1. Open **Customize → Connectors**. Select **Add → Add custom connector**.
2. Enter **Drillgram** as the name. Paste the **MCP URL**, including `/mcp`, and select **Continue**.
3. Under **Authentication**, choose **No sign-in**. Open **Request headers** under **Advanced** if needed.
4. Add an `Authorization` header. Enter `Bearer ` followed by the token, including the space.
5. Save the connector. In a chat, open **+ → Connectors** and turn on **Drillgram**.

Use a personal connector for a personal workspace. A fixed header on an organization connector
shares its token with everyone who can use that connector.
[Claude custom connector setup](https://claude.com/docs/connectors/custom/add-unlisted#authenticate-with-request-headers)

##### Terminal setup for Codex and Claude Code

In Bash or Zsh, run these lines. Paste the **Bearer token** when asked.

```sh
printf 'Drillgram bearer token: '
IFS= read -rs DRILLGRAM_MCP_TOKEN
printf '\n'
export DRILLGRAM_MCP_TOKEN
```

##### Codex

Replace the example URL with the **MCP URL**. Add the server once, then start Codex in the
same terminal so it can read the token. Type `/mcp` in Codex to check the connection.

```sh
codex mcp add drillgram --url 'https://example.com/mcp' \
  --bearer-token-env-var DRILLGRAM_MCP_TOKEN
codex
```

The Codex IDE extension and desktop app can use the same server configuration on the same
host. Start the client with `DRILLGRAM_MCP_TOKEN` in its environment and restart any open session.
[Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli#connect-codex-to-an-mcp-server)

##### Claude Code CLI

Replace the example URL with the **MCP URL**. Run the command once from the directory where
you use Claude Code. Keep the single quotes so Claude Code reads the token at connection time.

```sh
claude mcp add-json --scope local drillgram \
  '{"type":"http","url":"https://example.com/mcp","headers":{"Authorization":"Bearer ${DRILLGRAM_MCP_TOKEN}"}}'
claude mcp get drillgram
```

Start `claude` in the same terminal. Type `/mcp` to check the connection.
[Claude Code MCP setup](https://code.claude.com/docs/en/mcp#environment-variable-expansion-in-mcp-json)

##### Reconnect after sharing ends

The token expires after one hour. It also stops working if the tab closes or disconnects.
Start sharing again to get a new token. In Claude web or desktop, remove the connector and
add it again with the new token. For either CLI, repeat the terminal setup and restart the client.
The saved CLI server configuration can stay in place if the URL is the same.

For local testing, run `apps/web/e2e/serve-browser 4174` from the repository root. It builds
the Cloudflare variant and starts the relay in Wrangler. Use `http://127.0.0.1:4174`. With a
server, `mise run dev` is enough: the app's dev server passes `/mcp`, `/api` and `/signal` on to
the server, WebSockets too.

#### Shared sessions

Working together (J19) needs one thing that is no file: a place where the browsers of a
session find each other. That is a part of the Worker (`apps/web/worker/signalRoom.ts`), beside
the MCP relay: under `/signal/<room>` it takes WebSockets into a Durable Object per session
(`SignalRoom`, bound as `ROOMS`; its entry in the `migrations` of `wrangler.jsonc` makes the
class with the first deployment that has it). Only the handshake of two browsers passes it;
what they say to each other afterwards goes directly between them.

- All of it is in the free plan: Durable Objects with SQLite storage (the only kind the free
  plan has; the room stores nothing), 100,000 requests a day for the Worker. A request here is
  a browser that connects to a room, and messages of a handshake count 20 to 1. A room sleeps
  between two messages. When the day's requests are used up, sharing stops until midnight UTC;
  the site itself (files) goes on.
- STUN is Cloudflare's (`stun.cloudflare.com`, the variable `STUN_URL` in `wrangler.jsonc`),
  free and without a key: it tells a browser under which address it can be reached.
- Two browsers that find no direct way to each other (strict firewalls, some mobile
  networks) talk through the room itself: the Worker passes on what they encrypted
  (`src/collab/relay.ts`). That is in the free plan too, and counts: 20 messages passed on
  are a request, so a pair that works for an hour this way uses a few hundred to a few
  thousand of the day's 100,000.
- TURN does the same job outside the Worker, and is off: Cloudflare gives a TURN key only to
  an account with a payment method (seen in the dashboard, 2026-11-26), and bills what goes
  beyond the free amount, without a cap. With a key as two secrets of the Worker, browsers
  would use it before they fall back to the room. To turn it on, once:
  1. In Cloudflare's dashboard: Realtime, TURN Server, "Create". It shows a Turn Token ID and
     an API token.
  2. In `apps/web`, with the account the site is on (`wrangler whoami`):
     `pnpm exec wrangler secret put TURN_KEY_ID` and
     `pnpm exec wrangler secret put TURN_KEY_API_TOKEN`; each asks for its value.
  The first 1,000 GB a month are free, then $0.05 per GB. Changes of a diagram are small; the
  Worker gives TURN credentials only to who takes a seat in a session, good for a day.
- The Worker takes WebSockets only from pages of its own address (`Origin`).
- Not tried against Cloudflare itself yet (2026-11-26): the first deployment with this
  Durable Object, and the answer of the TURN API. Both were written from Cloudflare's
  documentation; the journeys run the Worker itself in wrangler's local runtime
  (`e2e/serve-browser`), with no STUN server (`--var STUN_URL:`), so they ask nothing outside
  the machine.
- The dev server (`mise run browser`) has no Worker: there the meeting point is
  `apps/web/signal.vite.ts`, with the same rooms (`src/collab/rooms.ts`). It names no STUN
  and no TURN server: browsers of one machine or one network find each other without.

## The server

```sh
cd apps/server
go build -o drillgram ./cmd/drillgram
DRILLGRAM_DATABASE_URL=postgres://user:password@host:5432/drillgram \
DRILLGRAM_ADMIN_EMAIL=you@example.org DRILLGRAM_ADMIN_PASSWORD='at least ten characters' \
./drillgram
```

It makes its tables itself when it starts, and the admin when there is no user yet. It listens
on `:8080`; `GET /api/health` says whether it and its database are up, and so does the program
itself: `drillgram health` asks the server that runs with the same settings (exit status 0: up). A PostgreSQL to try it
with: `docker run --rm -e POSTGRES_PASSWORD=drillgram -p 5432:5432 postgres:17.2-bookworm`.

Everything it is told is an environment variable, each beginning with `DRILLGRAM_`. A setting
that cannot work stops the start with the reason.

| Variable | Default | What |
| --- | --- | --- |
| `DATABASE_URL` | none, needed | The PostgreSQL. |
| `LISTEN` | `:8080` | The address it listens on. |
| `PUBLIC_URL` | none | Where people reach it, behind whatever proxies it. With an `https` address the session cookie is for HTTPS only. Single sign-on needs it. |
| `WEB_DIR` | none | The folder of the built web app (`apps/web/dist`); without it the server is the API alone. Its files go out in gzip, Brotli or zstd to a browser that reads them, compressed in memory: the folder may be read-only (`web.go`; the layout engine is 1 MB as it is, 326 kB in gzip; the core 1.65 MB and 470 kB in Brotli). |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | none | The first user, an admin, made when there is no user yet. Of no effect later. |
| `SESSION_LIFE` | `720h` | How long a sign-in holds. |
| `LOGIN_TRIES_PER_MINUTE` | `10` | Wrong passwords for one address within a minute before sign-in is refused; `0` for no limit. |
| `AGENT_HELP` | none | How agents reach this deployment, in your own words (Markdown: links, lists, code). **Connect agent** shows it in place of its intro and its client tabs; the MCP URL, the bearer token and the warning stay. For a deployment where agents do not go straight to `/mcp` (an MCP portal in front, "Behind a proxy that signs people in" above). Given only to somebody signed in (`/api/agent/help`). |
| `STUN_URL` | none | The STUN server the browsers of a workspace that several people have open (J134) ask under which address they can be reached, e.g. `stun:stun.cloudflare.com:3478`. Without one, nothing goes outside the deployment: browsers of one network find each other without (within 3 s), the others talk through the server. |
| `AUTH_PASSWORD_ENABLED` | `true` | Sign-in with e-mail and password. |
| `AUTH_OIDC_ISSUER`, `_CLIENT_ID`, `_CLIENT_SECRET` | none | Single sign-on through an OpenID Connect provider; on when the issuer is set. The provider must allow the address `<PUBLIC_URL>/api/auth/oidc/callback`. |
| `AUTH_OIDC_SCOPES` | `openid email profile` | What is asked of the provider. |
| `AUTH_OIDC_NAME` | `Single sign-on` | What the sign-in page calls the provider. |
| `AUTH_OIDC_AUTO_SIGN_UP` | `true` | Make a user for somebody the provider knows and the server does not. |
| `AUTH_OIDC_TRUST_EMAIL` | `false` | Take the provider's word for an address also where it does not say `email_verified`. Only for a provider that gives nobody an address that is not theirs. |
| `AUTH_PROXY_ENABLED` | `false` | Believe the header of a proxy in front, as Grafana's `auth.proxy`. |
| `AUTH_PROXY_HEADER` | `X-WEBAUTH-USER` | The header with the user's e-mail address. |
| `AUTH_PROXY_NAME_HEADER` | none | A header with the user's name. |
| `AUTH_PROXY_TRUSTED` | none, needed with the switch | The proxy's addresses or ranges, with commas or spaces between. The header counts only from there. |
| `AUTH_PROXY_AUTO_SIGN_UP` | `true` | Make a user for somebody new. |
| `AUTH_JWT_ENABLED` | `false` | Believe a signed token (JWT) in a header, as Grafana's `auth.jwt`. |
| `AUTH_JWT_HEADER` | `X-JWT-Assertion` | The header with the token, with or without `Bearer `. |
| `AUTH_JWT_JWKS_URL` | none, needed with the switch | Where the keys that sign the tokens are published. |
| `AUTH_JWT_ISSUER`, `AUTH_JWT_AUDIENCE` | none | What the token's `iss` and `aud` must be, where set. |
| `AUTH_JWT_EMAIL_CLAIM`, `AUTH_JWT_NAME_CLAIM` | `email`, `name` | The claims that say who the user is. |
| `AUTH_JWT_AUTO_SIGN_UP` | `true` | Make a user for somebody new. |
| `GIT_SECRET` | none | Switches on workspaces kept in a git repository (J199): "Sync with git…" in the File menu is there with it alone. 32 bytes in base64, as `openssl rand -base64 32` writes them. It seals the private key each workspace has for its repository in the database: a copy of the database alone opens none, and without the secret none opens. |
| `GIT_SECRET_OLD` | none | While the secret is changed: the one before, which still opens what it sealed. |
| `GIT_PRIVATE_ADDRESSES` | none | The private addresses or ranges a git host may have, with commas or spaces between. Any other private address is refused, as whoever connects a workspace names the host. |
| `GIT_AUTHOR_EMAIL` | `drillgram@noreply.invalid` | The author's address in the commits. The default belongs to nobody: a repository may be public. |
| `GIT_CACHE_DIR` | none | A folder the server may write to, where the compiled git client stays for the next start. Without it the server compiles it anew, about a second, when it is first needed. One that cannot be made stops the start. |

Behind a proxy that signs people in: a header that names a user wins over a session cookie, and
the proxy must take away such a header when a request brings one from outside.
Whom the proxy or a token signs in finds no "Change password" and no "Sign out" in the account
menu (`signedInBy` of `/api/session`): those are the proxy's.

Besides `/api` and the app, the server answers an agent's MCP client at `/mcp` and takes
WebSockets at `/api/agent/socket` (a tab that shares with an agent, J7),
`/api/workspaces/<id>/live` (the room of a workspace: who has it open works in it with the
others, J134) and `/signal/<room>` (the rooms of shared sessions by a link, J19, as the
Cloudflare Worker has them for the app without a server; the server's own app does not use
them since #86). A proxy in front must let WebSockets through and keep a quiet one open: the
server pings each every 25 seconds. They are kept in the server's memory: run one server for a
database. A restart sends everybody out of the rooms; their browsers come back in by
themselves, a second or more later, and talk directly again. Past 8 people in one workspace,
and for browsers that find no direct way (a firewall), what they say to each other goes
through the server's socket: plain over its TLS, a few kilobytes for each change and five
pointer places a second at most for each pair. Who opens a socket must be signed in; `/mcp` takes
the bearer token of a tab that shares, or a person's access token (J201), and nothing else. See `architecture.md` ("Server").

## CI

`.github/workflows/ci.yml` only checks out and calls `bin/ci-check`, on every push to `main` and
every pull request. It runs on GitHub Actions and on any server that runs the same workflows.
Every part of the check runs, whatever changed, side by side, a job each (`unit`, `core`, `chromium`,
`webkit`, `tablet`, `phone`, `browser-only`), the slow ones as several jobs with a share in each
(`bin/ci-check webkit 1/6`, `bin/ci-check core 1/4`): Chromium's journeys three,
the core's tests four, WebKit's and the tablet's journeys six on each. On 2026-12-22 the core's tests, in `unit` with the others then,
were cut off, and Chromium's journeys in one job took 30 minutes. When a job takes more than some
22 minutes, give its part a share more in the workflow. The shares of journeys are cut by weights
(`weights` in `bin/ci-check`), so that each takes about as long: Playwright alone gives each as many journeys, and
the first ones have the longest. The weights are for one number of shares: with another, or when a share takes much
longer than the others, set them anew (a share's weight, times the mean of the minutes, by its own minutes). The
core's files are dealt by Vitest, and more shares help little there: with five the longest was 1 minute less
(2026-12-24). GitHub starts 20 jobs at a time, the others as one of them ends. One after the other the parts took 17 to 20
minutes on a runner of GitHub (2026-11-26). Each job builds the check's image in one step
(`bin/ci-check image`) and runs its part in the next (`bin/ci-check <part>`), so a run says
how long each took and which failed. A journeys' job starts only the server its browser
project is tested against. A job is cut off after 30 minutes; one that is cut off shows as
cancelled, has no result, and nothing is deployed.

The image is 8 to 11 minutes of compiling on a runner, which starts with nothing. Its layers are kept in GitHub's
cache (`type=gha`; `bin/docker-build` reads `DRILLGRAM_BUILD_CACHE_FROM` and `DRILLGRAM_BUILD_CACHE_TO`), and one job,
`image`, makes them before all others start, which then have their image of them in 1 to 2 minutes each:

- It names the layers by what they are made from (`bin/ci-check image-key`: the Dockerfile and all it copies in before
  the sources) and asks GitHub's cache for that name. Are they there, on `main` or for the same pull request, it is
  done, in seconds. Else it builds them (`bin/ci-check image-layers`) into the scope `check-<name>`.
- The job `unit` puts the layers of its image into the scope `check`, as before. New layers are built from those, so
  only what changed is compiled, and a layer GitHub dropped, or one whose base image has a new version, is there again
  after one run.
- When `image` fails, it is the only red job: the others show as skipped, and nothing is deployed or released. The
  crates' and the server's own tests run as the image is built, so it is most often one of those; the whole log of the
  build is in the step "Build the layers". "Re-run failed jobs" starts it again and the skipped ones with it.
- A cache that cannot be asked, reached or written fails no check: the layers are built, or each job compiles for
  itself, as all did before, and then takes some 10 minutes more. The shares leave room for that before the 30.

GitHub keeps 10 GB of cache for a repository, drops what was not used for a week, and what was not used for the longest
time when there is more. Other servers that run the workflow use their own build cache: `image` does nothing there.

After a green check of a commit on `main`, its job `deploy` puts the app without a server on
Cloudflare: `mise run cloudflare`, with the tools of `mise.toml` (see "On Cloudflare" above).
It reads the repository's secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (GitHub:
Settings, Secrets and variables, Actions). So what is pushed to `main` is live some twenty
minutes later, without anybody looking at it again. "Run workflow" on the workflow's page
checks and deploys `main` once more without a new commit. A pull request and a fork deploy
nothing.

On a runner that is not thrown away after the job, the Docker build cache grows with every build
until the disk is full; then every run fails within half a minute with `no space left on device`,
also in the job's own clean-up, and nothing in the repository can repair it (free the cache by
hand with `docker builder prune --all --force`, then start the run again). So the workflow frees
what no build used for 6 hours after every check and prints `docker system df`.

## Pitfalls

- Keep the image tag in `apps/web/e2e/Dockerfile` equal to the exactly pinned `@playwright/test`
  version when upgrading.
- PWA tests need the built app (no service worker in dev); they run in Chromium only.
- A journey run that is killed, not stopped, can leave its database behind: a container named
  `drillgram-test-db-…`. `docker rm -f` it.
- The server refuses a request that changes something when the page's origin is not its own.
  Behind a proxy that gives it another host, set `DRILLGRAM_PUBLIC_URL`, or let the proxy pass
  the host on (`X-Forwarded-Host`).
- A build from before custom icon sets (#104, 2026-12-17) does not read a workspace that holds
  any: its change log has the events `iconsImported` and `iconSetRemoved`, and its boxes icon
  names `prefix:name`. Rolling the server back past it leaves such workspaces unreadable to the
  older web app until it is upgraded again; a workspace file of them is refused by an older
  import and viewer.

## What is not in the repository

`context/private/` is in `.gitignore`. It holds what the public repository must not say (see
`docs/agents/publishing.md`): how and where the owner runs things. It exists only where the
owner keeps it.
