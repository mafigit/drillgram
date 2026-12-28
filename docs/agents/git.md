# The git client

`packages/git` (`drillgram-git`, Rust, Apache-2.0): one file of a git repository over SSH. It reads the
file with the commit it is of, writes it as one commit and pushes that. For a workspace kept in a
repository: natively for the Apple apps, as a WebAssembly module for the browser and for the server (Go,
through wazero, with the core's rule in a module of its own: "The server's module" below). The server's
`internal/gitsync` calls it, its API that, and the web app the API ("The dialog and the notices" below).

## What it does

| Function | What |
| --- | --- |
| `Session::connect(stream, user, key, accepted)` | SSH over a stream the caller gives (a socket, a WebSocket). The caller signs (`Key`): the private key is never in here. |
| `tip(session, place)` | Where the branch is, nothing fetched. None in an empty repository. |
| `fetch(session, place, held, limits)` | The branch's newest commit and the file in it, one commit deep. With what is `held` from before only what is new comes; where that is more than `Limits::all`, all is fetched anew. `held` is gone where it fails. |
| `push(session, held, change)` | One commit with the file on top of the one held. `Done`, `Same` (the file is so already, no commit), `MovedOn` (somebody was there first: fetch, bring together, push again) or `Refused` (the server's rules, in its words). |

- A `Place` is a repository's path, **one** branch and one file, its names checked before anything is sent.
- It never forces: the server moves the branch only from the commit held. Other branches are neither
  fetched nor touched. Another file, or a program's right to run, stays as it is.
- After a refusal or a lost answer it asks once more where the branch is, since servers refuse in words of
  their own. If that cannot be told either it is `Fail::Unsure` with the commit's name: connect again and
  ask `tip`.
- **`MovedOn` may follow when our own push arrived**: its answer was lost, and somebody pushed on top before
  it asked again. The commit `now` then has ours below it. Fetching and bringing together is right there too:
  what we changed is on both sides.
- **A push without an answer may still arrive later**, also one whose future was dropped. `Held` keeps that in
  mind until a push from the same commit got through: the same file is then not `Same` before the server
  said that the branch is still at the commit held. **A new module or a new `Held` knows nothing of it**: after
  `unsure`, or a module given up on during a push, the host fetches in the new one and goes by what came. As
  long as the commit without an answer is not in the branch, it asks `tip` before it takes `same` for an answer.
- **It has no clock for giving up.** The end of the connection or of the command ends every wait. But a server
  that stays and says nothing, talks for ever or takes nothing is waited for: whoever calls it drops the
  future, or the module, when it takes too long, and the `Session` too, since of a command given up on the
  server still sends all it has. `when` in a commit is the caller's too.

## What it refuses

| | Fail |
| --- | --- |
| A host key other than the accepted one, or none accepted yet. Before anything is signed; the key's fingerprint is told, for a person to compare. One that changes when the keys are exchanged again ends the connection | `HostKey` |
| A branch's name that means more than one, or a force (`a*`, `a:b`, `+a`), as `git check-ref-format --branch` and stricter | `Name` |
| A path out of the repository or into `.git`, also by the names a Mac or Windows takes for it (`.git::$INDEX_ALLOCATION`) | `Name` |
| A repository with a submodule anywhere in the commit: as in git, whatever is no file, folder or link by its mode, read as a number (old programs wrote `040000`) | `Submodule` |
| A folder, a link or a submodule where the file should be, or a way through one | `NotAFile` |
| The file above `Limits::file` (32 MB), all files together above `Limits::all` (256 MB), unpacked. Counted before the memory is taken, 256 bytes more for each object | `TooLarge` |
| A repository that names its objects by SHA-256; packs that are damaged | `Git` |

A server whose only host key is RSA cannot be reached: russh's `rsa` feature would bring in more crates.

All files of the commit come over the wire and are in memory while they are read, the pack and what is in it:
about twice `Limits::all` at the most.
After that only the file, the commit and its trees are kept. `filter=blob:none` would spare that, but then
the file needs a second fetch by its name, which not every server allows.

## The module

`bin/build` makes `pkg/drillgram_git.wasm`: 683 kB, 219 kB with Brotli. It needs `clang` and `llvm-ar`,
for the C in `ring`; the stage `git` of the check's image has them. No wasm-bindgen: `src/wasm.rs` says
which five functions the host gives (`send`, `sign`, `answer`, `now`, `random`) and which it calls. One
connection to a module, one question at a time.

A question and an answer are words, each its length (4 bytes, the lowest first) and its bytes. Numbers are
written in decimals. Nothing stands for "none".

| Question | Answer |
| --- | --- |
| `connect` user, public key (32 bytes), accepted fingerprint | `connected` |
| `tip` repository, branch, file | `tip` commit |
| `fetch` repository, branch, file, limit of the file, limit of all (nothing: the usual ones) | `fetched` commit, `file` or `none`, the file |
| `push` file, author's name, author's address, message, seconds since 1970 | `done` commit; `same`; `movedOn` commit; `refused` why, words |
| `close` | `closed` |

What failed is a word in place of these: `hostKey` seen; `notLetIn` words; `sign` why; `connection` why; `ended`
words, exit; `noBranch` name; `notAFile` path; `submodule` path; `tooLarge` what, limit; `name` what, name;
`git` why; `unsure` commit; `misuse` why (the host's own mistake).

- **`crate-type`**: with a library for Rust beside the module, cargo leaves link-time optimisation out
  without a word (785 kB). So `bin/build` asks for `--crate-type cdylib`. For the core's small build the
  same gives 11 % less, but 3 % more with Brotli (2026-12-28): not done there.
- **`russh-util/`** stands in for the crate of that name (`[patch.crates-io]`): the original needs
  wasm-bindgen for its clock and its tasks. A patch holds only for the manifest that is built, so a crate
  that links this one for WebAssembly names it too. Natively the original does as well. When russh is taken
  in another version, compare the two.

## The server's module

`packages/sync` (`drillgram-sync`) links this crate and the core's rule for two logs
([core.md](core.md), "Two logs that went apart") into one module, `pkg/drillgram_sync.wasm`: 2.3 MB, 856 kB
with gzip. One, as the two share their memory and Rust's library. `bin/build` makes it and puts it into
`apps/server/internal/gitsync/module`, where the server is compiled with it in (`gitsync.Module`). A server
that was compiled without it has none, and keeps no workspace in git. Without `clang`:
`docker build -f apps/web/e2e/Dockerfile --target sync -o apps/server/internal/gitsync/module .`

- The git client's functions are those above. The rule's are `bring_together`, `brought_notice` and
  `log_file`: JSON at a place `room` gave, which they free, and an answer in JSON whose place is in the upper
  and whose length is in the lower 32 bits. The host reads it and gives it back with `free`.
- **Nothing else of the core is in it**: the core is linked with its feature `together` alone. Without
  `wasm-exports` its own functions (`src/boundary.rs`) are not exported from this module too, which would keep all
  they reach in it. `tests/module.rs` names the module's functions one by one.
- **Its lock file has the versions of the two others.** Take a crate in another version in all of them.
- Its crates' texts are in `packages/sync/crates.txt` (`pnpm licences:crates sync`), which the server's image
  has in `/licences`.

## The server's side

`apps/server/internal/gitsync`: `Syncer.Sync` for one workspace now, `Syncer.Run` for all that are due. `run.go`
runs the module, `sync.go` is one sync, `address.go` the address, `words.go` what a person reads.

- **A sync**: ask where the branch is; where nothing is new, that is all. Else fetch, bring the file together
  with the log (the log is `first`), write into the log what it lacks, push what the file lacks. Where somebody else
  was faster, here or there, it begins again. What each side lacks the rule says (`write`), which compares what the logs
  say: the order of fields is another one in `jsonb` and in files others wrote, and makes no commit.
- **The other side's file is refused as a whole** where it cannot be read or holds U+0000, which `jsonb` does not take,
  before anything of it is written. It is tried again, and goes on once the file is mended.
- **Only our name for the workspace goes into the file**, and only when it changed here since the last sync. A name
  changed in the file is left alone and does not come in: two servers with one file would else write it in turns.
- **A file that is gone is not written anew**, as somebody took it away.
- **The address that is dialled is checked** (`onlyAllowed`), not the name: private ones only as
  `DRILLGRAM_GIT_PRIVATE_ADDRESSES` says.
- **What the other side says is made fit to show** (`fit`): one line, no signs that steer a screen, 500 characters. It
  is text, never HTML. Our own word for what failed is the `Code`, its sentence is `Say`.
- **One sync at a time in a server**, as one may take 1 GiB for a moment, and one server at a time for a workspace
  (a lease in its row). It is given up after 5 minutes: a file could be made to take hours. The module ends with
  its context for that, which makes the rule take some four times as long.
- **What a person waits for that takes little has a slot of its own** (`Place` and `HostKey`, "Next"): only syncs, and
  the file they fetch, wait for syncs.
- **A sync that did not begin is noted too** (`notBegun`): the file is another workspace's here (`taken`), or others
  were being synced all the time (`crowded`). Its answer may have gone out before, so the dialog's next look has it.
- **The module's answers are checked before they are taken apart** (`answered`): a panic would end the server.

- **A notice is kept short**: every page that opens the workspace gets it, and others decide how much was left out. It
  names 100 at most, its title counts all.

What the dialog asks for (`apps/server/internal/api/git.go`), under `/api/workspaces/:id/git`:

| Request | What |
| --- | --- |
| `GET` | `{"available": false}` where there is nothing to know, else `"with": "key"` and `git`: how it stands, or null. Neither files nor notices are read for it. |
| `PUT` repository, branch, file | "Next": the key to let in and the host's fingerprint. What is wrong with a field is 400 with `field`. |
| `POST …/sync` | "Connect" and "Sync now". **A sync that failed is no failed request**: 200, with `git.error`. The answer waits 25 s; after that `syncing` says that it goes on. |
| `POST …/host-key` `accept` | The fingerprint the owner saw. The host shows another one by now: 409. |
| `DELETE` | "Disconnect": the key, the notices and their files go, the file in the repository stays. |
| `POST …/file` | The file as it is in the repository now, where it is another workspace's: to open as one of its own. |
| `GET …/notices`, `GET …/notices/:notice/file` | The last notices, and the other side's file of one. |

- **Members see it, owners change it, and a guest by a view link gets no word of it** (`store.IsMember`): the
  repository's address is private. A guest is answered as on a server without the setting. What an owner has not
  connected yet no other member sees.
- **A file that another workspace of the server is kept in is refused without a word of which or whose**, as `git.error` with the code `taken`.

## The dialog and the notices

`SyncGitDialog.vue`, opened from the File menu, over `composables/useGitSync.ts`; the cards are `BroughtNotices.vue`
over `composables/useBroughtNotices.ts`.

- **The page has the dialog's frame only**: the menu's entry, how it stands, and a dialog that is open at the press. What is
  in it (`SyncGitForms.vue`, and `composables/useGitDialog.ts` with what a press does) is a part of its own, `lib/gitDialog.ts`,
  which comes as the File menu is opened (J195 holds the page to its size). One that does not come is said in the dialog.
- **It asks `with` once, for its first form, and nothing else asks where it runs.** `key` is the server: the place, then
  the key to let in and the host's fingerprint. `token` is an app without a server, where the browser answers in the
  server's place (`lib/browserServer.ts`): one step, whose `PUT` has the place and a `token`, and whose `git` has
  `hasToken` in place of `publicKey` and `hostKey`. A new token while it is connected is the same `PUT` with the same
  place. The token is emptied from the page as it is sent. Whatever answers there has the same requests, codes and
  words as above, and entries of the log that came from git have `git: true`; after a sync that nobody pressed it calls `loadNotices`.
- **The dialog says its own errors**, as it lies over the cards; a press whose dialog was closed meanwhile is answered on
  a card. An answer with `syncing` is followed until the sync ends, and the button is busy as long.
- **What the other side wrote is text, in a frame that says so**: the host's words, the names in a notice.
- **A notice is closed for this browser alone** (its id in `localStorage`); the dialog lists the last ones still. Three
  cards at most stand at once. Its copy comes from the database: the git host is not asked for it.
- **"By git repository" in the history** is the server's word, `FROM_GIT` in `lib/workspaceLog.ts`: a sign no account's
  name can have, shown with an icon that no name has.
- No tool of an agent's does any of this: the repository gets what everybody wrote, which an owner decides.

## Tests

`cargo test` in `packages/git`: `tests/sync.rs` and the `tests.rs` beside the sources, against a git
server inside the test (`tests/support/mod.rs`): russh's server on a stream in memory, and behind it the machine's `git` on
repositories in a folder of the test's own. It can cut the connection after so many bytes or stop in the
middle of a push; `src/counted.rs` counts the memory a piece of work takes. No socket and no
network; `git` has to be there. What a push made git judges: `fsck --strict`, and the trees are those `git add` makes of the same files.

`bin/build test` runs them, builds the module and runs `tests/module.rs`, which plays its host in an
interpreter (`wasmi`). The check does that while its image is built (`apps/web/e2e/Dockerfile`, stage `git`).

## Before something ships it

- `LICENSE` and `NOTICE` lie in the crate and in `russh-util/`, so that `cargo package` takes them in. Whoever
  gives the module alone to others adds them.
- This is for the client by itself; the server's module has its texts. Its crates' licences are in the gate
  (`DRILLGRAM_GIT_CRATES`), but the texts are in no notices yet: add it to `NOTICES` in `deploy/licences/src/crates-files.ts` ([licences.md](licences.md)). `ring` has its own in
  three files.
- **What connects a workspace to a repository says before "Connect" that the repository gets the
  comments with their authors' names**, as the web app's dialog does. The file of a log leaves out who made an entry,
  but the author of a comment is part of what the comment says ([core.md](core.md), Two logs that went apart).
