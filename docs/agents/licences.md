# Licences

The repository is Apache-2.0 (`LICENSE`). `NOTICE` lists the parts under other terms. Three
checks keep that true; `bin/ci-check` runs them all.

| What | Check | Its list |
| --- | --- | --- |
| Every file of the repository | `deploy/licences/reuse` (`reuse lint`, [reuse.software](https://reuse.software)) | `REUSE.toml`, texts in `LICENSES/` |
| npm packages, the crates of the engine, of the core, of the git client and of the server's module, and the server's Go modules | `pnpm licences` (`deploy/licences`) | `deploy/licences/licences.allow.json` |
| Icons a card can carry | tests in `apps/web/src/__tests__/tech-icons.spec.ts`; the iPad's copy in `IconTests` (`apps/apple/bin/check`) | [icon-licences.md](../icon-licences.md) |

## A new file

- A file in a folder of ours (see the first table of `REUSE.toml`) is ours, Apache-2.0: nothing
  to do.
- A **new folder** at the top or directly under `apps/web` is in no table: the check fails until
  `REUSE.toml` says whose its files are. That is on purpose.
- A file **from somewhere else** (a copied component, a picture, a font) gets a table of its own
  in `REUSE.toml` with its holder and its licence, the licence's text in `LICENSES/`
  (`docker run --rm -v "$PWD":/data fsfe/reuse:6.3.0 download <SPDX id>`), and a line in `NOTICE`.
  Check first that its licence lets it be passed on; when unsure, ask the owner.

## A new package

`pnpm licences` fails when a package (also one that another package brings along) is under a
licence that is not on the list of `licences.allow.json`.

- A permissive licence that is only missing from the list (no duty beyond keeping its text): add
  its SPDX id to `licences`.
- Anything else (copyleft, share-alike, a licence with duties, none stated): do not add it to the
  list. Either take another package, or except this one **by name**, with the reason in `why`:
  what it is for and whether any of it is in the app that ships. An exception is for the licence
  it names; when the package changes its licence the check fails again.
- An exception that no package needs any more fails the check too: take it out.

The licences come from the package managers: `pnpm licenses list` and `cargo metadata` (in the
check's image from the lists written while they were built, `DRILLGRAM_CRATES`,
`DRILLGRAM_CORE_CRATES`, `DRILLGRAM_GIT_CRATES`, `DRILLGRAM_SYNC_CRATES` and `DRILLGRAM_PAINT_CRATES`). A Go module
states no licence in a manifest: `go-licenses` reads each module's licence file and names it
(`DRILLGRAM_GO_MODULES` in the check's image). Only modules that are in the server count, not
those its tests alone use.

**The crates' texts.** A compiled module names none of the crates in it, and their licences ask for
their texts with every copy. `pnpm licences:crates` (needs cargo) collects them, with those of
Rust's standard library, into `apps/web/engine-crates.txt`, which every build of the web app
carries in `THIRD-PARTY-NOTICES.txt`, and `packages/core/crates.txt`, for the Apple app and every
build of the web app that holds the core (`coreNotices` in `apps/web/licences.vite.ts`), and
`packages/sync/crates.txt` and `packages/paint/crates.txt`, for the server's image, with what is linked for WebAssembly alone. `pnpm
licences:crates sync` (or `paint`) writes that one only. russh and russh-cryptovec come without a licence file: theirs is taken
from `packages/git/russh-util`, of the same repository (`ELSEWHERE` in `crates-write.ts`). Run it when
a crate or Rust itself is taken in another version: `pnpm licences` compares the names and versions
in the four files with what is linked and fails when they differ. On Apple's systems Rust's standard
library also links addr2line, adler2, miniz_oxide and object (a crash's addresses), which Rust's
page of notices leaves out: for `packages/core/crates.txt` the command takes their texts from their
sources, in the versions the library's own lock file takes (`ON_APPLE`, `onApple`), so it needs
`rustup component add rust-src` for the pinned Rust and the four in cargo's sources (a `cargo
fetch` of them by those versions, `=0.27.1` and so on). `apps/apple/bin/check` holds the wrapper
of the core (`apps/apple/core/Cargo.lock`) to the crates and versions that file names
(`deploy/licences/src/apple.ts`).

## The layout engine in the core

The core (Apache-2.0) has the layout engine (MPL-2.0) linked in. The MPL is per file: the engine's
files stay under it wherever they are built into, and ours stay under ours, as long as no code
moves from one to the other ([layout-engine.md](layout-engine.md)). What it asks of whoever gives
a build of the core to others, in WebAssembly or in an app:

- The engine's source is public: <https://github.com/mafigit/tidy-layout>, at the commit
  `packages/layout` points at in the commit that was built. So that commit is pushed there first.
- The one who gets the build is told so. In this repository `NOTICE` does. A web build says it in
  `THIRD-PARTY-NOTICES.txt` through the npm package `tidy-layout`
  (`apps/web/licences.vite.ts`), which goes when the page asks the core instead of the engine: its
  notice must then be added by hand, as the fonts' is. The iPad app's "Notices" shows the icons'
  notice and `packages/core/crates.txt`, bundled from its place, which names the engine among the
  crates, with that address.

## Files that must not come in

- **SysML v2's pilot implementation and Release repository** (EPL-2.0): no code ported from the
  pilot's Xtext or Java, and no grammar (`*.kebnf`, `*.kgbnf`), library or example file copied in.
  Reading them as a reference is fine; SysML v2 is our own code from the OMG specification
  ([sysml.md](sysml.md)).
  The official examples check (`deploy/sysml-check`, SysML 10/10) fetches the Release and the
  pilot's Jupyter kernel into its own image while it is built, each by its checksum, and only that
  check uses them: nothing of them is committed or shipped, so nothing is added to `NOTICE`.

## What the checks do not know

- Whether a picture may be shipped at all: that is read and decided by a person
  ([icon-licences.md](../icon-licences.md)).
- Whether a package states its licence truthfully.
- Trademarks. No file licence grants a name or a logo.
