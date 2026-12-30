# Server

`apps/server`: Go with [Fiber](https://gofiber.io) 3, PostgreSQL through `pgx`. It keeps users,
sessions, workspaces and the change log of each workspace, and answers under `/api` in JSON.
What it is told at the start, and how to run it: [operations](../../context/operations.md).

## Layout

| Path | What |
| --- | --- |
| `cmd/drillgram` | The program: reads the configuration, migrates, listens. `drillgram health` asks a running one whether it is up (the image's health check). |
| `internal/config` | The configuration: environment variables `DRILLGRAM_*`, checked at the start. |
| `internal/store` | Every SQL statement, and `migrations/`. |
| `internal/auth` | Password hashes, tokens of a header, single sign-on. No HTTP, no SQL. |
| `internal/api` | Routes and handlers, and the tests of everything through HTTP (WebSockets on a port of its own: `listen` in `sockets_test.go`). |
| `internal/seal` | Seals a secret of a workspace for the database with `DRILLGRAM_GIT_SECRET`, bound to the workspace's id: moved to another row it does not open. |
| `internal/gitsync` | Keeps a workspace and its file in a git repository the same, with the module of `packages/sync` in wazero ([git.md](git.md), "The server's side"). A server built without the module does not start with `DRILLGRAM_GIT_SECRET`. |
| `internal/agent` | MCP (`Serve`), the relay of an agent's calls to the tab that shares (J7) with `tools.json`, the tools the Worker lists, and what the server offers by itself (J201): `server_tools.json` and those of `tools.json` that need no browser. No HTTP framework. |
| `internal/core` | Runs a tool of an agent on a workspace's log, with the full core (`packages/core`) as a WebAssembly module in wazero (J201). Without the module (`packages/core/bin/build server`) the server compiles and starts, and says so to who asks for a diagram. |
| `internal/paint` | Makes the PNG of a diagram for such an agent, with the painter (`packages/paint`) as a WebAssembly module in wazero: "A PNG of the server's" below. Without the module (`packages/paint/bin/build`) the server says so to who asks for one. |
| `internal/linear` | The memory of an instance of a module, outside of Go's own: both of the above take theirs from it. |
| `internal/rooms` | The rooms of shared sessions (J19): `rooms.ts` of the web app in Go, pure. |
| `internal/testdb` | A database of its own for each test, empty or as an earlier release left it (`Before`). |
| `internal/testgit` | A git host of its own for a test: an SSH server on 127.0.0.1 and this machine's `git` behind it. |

## Rules

- **Tests first, through HTTP, on a real PostgreSQL.** A test starts the server as `main` does
  (`start` in `internal/api/harness_test.go`) and talks to it as a browser would. No fake of the
  database. Run them with `bin/with-postgres go test ./...` from `apps/server`; the script
  starts a PostgreSQL that goes with the command.
- **The tests share that PostgreSQL**, each in a database of its own, and the packages' tests
  run side by side. What a test reads of the whole PostgreSQL (`pg_locks`, `pg_stat_activity`)
  it narrows to its own database: a count of every advisory lock also counted the migration of
  another package's test now and then, under load (2026-12-03).
- **A migration is never changed once it is on `main`.** A change to the tables is a new file
  in `internal/store/migrations/`, the next number first. They run in the order of their names
  when the server starts, all in one transaction that holds the lock against a second server:
  nothing that cannot run in a transaction (`CREATE INDEX CONCURRENTLY`), and no lock or setting
  of the session, which a pooler in transaction mode would keep on another connection.
  A new one sorts after every one on `main`. Both are checked: `bin/migrations-check` (run by
  `bin/pre-push` and by CI against the commit of `main` a change goes onto), and at every start
  `Migrate` keeps each migration's SHA-256 in `schema_migrations` and refuses to start, changing
  nothing, when one that ran was changed or a new one sorts before one that ran.
- **A migration adds first and takes away a release later.** An upgrade starts the new server,
  which migrates, while the old one still serves on the same database, and a rollback runs the
  old one on the new tables. So a release only adds: a table, a column that may be null or has a
  default, an index. What it stops reading (a column, a table) stays, and a later release drops
  it, once no release that still reads it can be running. A rename is a new column, filled from
  the old one in the same migration, written to both while the old one is read, and the old
  one dropped later. A migration that changes rows (a backfill) is tested on rows of the old
  shape, written by the migrations before it, not on an empty database.
- **Every jump from any release to any later one is supported, directly and without loss** (owner's call,
  2026-12-28). `upgrades_test.go` in `internal/store` and in `internal/api` holds it, from every number of
  migrations there has been to every larger one; a new migration is in it by itself, and fails there until
  `internal/testdb/before/<its name>.sql` has rows for the columns it made.
- **What people were given stays valid across an upgrade:** the tokens of view and invite links
  (`workspace_links`, J137) and the ids in addresses (`/w/<id>`). A migration never changes or
  drops them. The chart's `upgrade` test makes them with the last release and opens them after
  the upgrade (`deploy/helm/tests/kept.sh`). A shared session's link (`/s/<room>`) and an
  agent's token live in the server's memory and end with any restart, by design.
- **SQL lives in `internal/store` only**, with `$1` parameters, never a text put together from
  what a request sent.
- **The tests talk to the database as behind a pooler in transaction mode**
  (`default_query_exec_mode=exec`): no prepared statements, so a parameter's type is its Go
  type. JSON goes as a `string`; `[]byte` is `bytea`.
- **The server does not read a log entry**, but for its id. Where it has to know what a log adds up to, it asks
  the core, in a module of its own: `internal/gitsync` (J199) and `internal/core` (J201). It keeps what the editor sends and
  gives it back in order; what an entry means is `@drillgram/model`'s to say (`applyEvent`). The
  server's part is who may append, and that nobody appends after an entry they have not seen
  (`after`, 409). The id tells entries sent again (a reload while they were on their way) from
  new ones: the entries the log holds right after `after`, the same ids in the same order, are
  taken as the first time and answered with the head right after them, not added twice. When
  they are the first of the batch and the log holds nothing beyond them, the rest of it (what
  waited behind them) is appended, under the row lock of the workspace as any append.
- **The log answers as the browser's database and a folder do** (`browserServer.ts`,
  `folderServer.ts` in the web app): a change is a scenario in `internal/api/testdata/log.json`
  first, which the web app's tests play on both. So are the marks of Home (J132, opened and
  starred: `home.json`).
- **A request carries 4 MB at most, an append to a log 16 MiB** (`bodyLimit` and `appendLimit` in
  `internal/api/api.go`, J197). The app makes no change over 16,000,000 bytes and sends no more
  than that together (`LARGEST_CHANGE`, [core.md](core.md) "The log of a workspace"): the largest
  image a drawing may hold twice over. The server reads a body only when a handler asks for it
  (`StreamRequestBody`): the log's asks for up to 16 MiB once it knows that who sends it may write
  there, every other goes through `body` (or `c.Body()`) and `smallBody`. A route that is to take
  more says so with `largeBody` after it has checked who asks, and is registered before
  `smallBody`. Over the limit the answer is 413 in words, which the app takes for "too large" and
  not for "not well". The browser's database and a folder have no such limit: nothing goes over a
  wire there, and a log that holds a larger change from before must open and be copied.
- **For somebody who is no member, a workspace is not there** (404, not 403): no member of the
  workspace nor of its space (J133), and a space for anybody who is no member of it. An admin of
  the server manages users, not other people's workspaces or spaces.
- **Who may open a workspace is said in one place**, `access` in `internal/store/workspaces.go`
  (`store.Role`, one workspace, the list): a new way to a workspace goes there, never into a
  query of its own. A change of who may asks the open room again (`recheckLive`).
- **A setting that cannot work stops the start** (`Config.Check`): a proxy header without the
  proxy's addresses would let anybody name themselves.
- **A page that asks who is signed in gets an answer, not a refusal** (`/api/session`): a 401
  would be an error in the browser's console at every visit of somebody new.
- **A request that changes something must come from the app's own pages** (`sameSite`). A new
  way to reach the API from a browser must not get around it.
- **What only members may know asks `store.IsMember` too**: who opened a view link (J137) has the role viewer.
- **Who a request is from is decided in one place**, `identify` in `internal/api/auth.go`: a
  token in a header, then the proxy's header, then the session cookie.
- **An answer never carries a password hash**; `viewUser` is the only way a user leaves the API.
- A new module: `pnpm licences` judges it ([licences.md](licences.md)).
- **The relay and the rooms answer as the Worker does** (`apps/web/worker/`), so that one web
  app works with both: a change is a case in `internal/api/testdata/mcp.json` or a scenario in
  `rooms.json` first, which the web app's tests play on the Worker's code too.
- **A WebSocket is written to through `socket` only** (`internal/api/sockets.go`), never through
  its connection, and a new write there starts with `begin`. Once a WebSocket's handler returns,
  fasthttp takes the connection back and gives it to the next browser, while a room, the relay, a
  timer or the pings may still hold the socket. So a socket that is gone writes nothing, and its
  handler returns only when no write is under way (`end`). Every write has a deadline, and `mu`
  is never held during one.
- **A panic in any goroutine ends the server**, for everybody on it: only Go's own `net/http`
  catches one, and this server is not built on it. There is no `recover` on purpose, as it would
  hide the fault; a goroutine or timer that outlives its handler needs a test that ends the
  handler first. Run what concerns goroutines with `-race` too
  (`bin/with-postgres go test -race ./internal/api`). What is lost only at one moment is
  asked at many: `git_race_test.go` presses "Disconnect" over the length of a sync, 16 times, and as often as
  `DRILLGRAM_RACE_TRIES` says (200 take half a minute).
- `gofmt` and `go vet` must be clean; the check's image fails otherwise.

## An agent without a tab (J201)

`/mcp` has two ways in. `Authorization: Bearer drillgram_…` is an access token, answered by the server itself
(`mcpByToken` in `internal/api/tokens.go`, asked before `identify`: who brings a token is its person, whomever a proxy
names). Everything else is a tab's agent (J7), as before.

- **A token has its person's rights and no more.** Access is looked up at every call (`store.Workspace`), so what is
  taken away is gone at the next one, and a workspace of others is answered as one that is not there. It opens `/mcp`
  and nothing else. The database has its SHA-256, and the token is told once. It ends on its day (365 at most), when it is revoked, when its
  person is deleted, and when an admin sets them a new password, and lets nobody in while they are disabled; a new password of their own does not end it, which the dialog says.
- **A token only reads, unless it was made to change too** (`mayChange`, which stays as it was made). It is offered the reading tools alone, and
  a changing one it calls all the same is refused in words, as is a person who may only view. `ReadingTools` and `ChangingTools` in `server_tools.go`.
- **What a tool changes goes into the log as the app's own changes do**, all of it or nothing: as its person's, `by` the agent, with the
  token's id beside it (`access_token_id`, which no answer tells), and at once to who has the workspace open. `store.AppendWithToken` looks once more, under the
  lock of the workspace, whether the token is good and its person may edit: both may have been taken away while the tool ran.
- **Nobody's change is overwritten**: a tool runs on the log it read, and is written only right after that. Was somebody else first, it runs again on
  what is there now, five times at most, then says so in words (`runOnLog`).
- **An agent undoes its own changes and no others** (`move_history`): every change it would go over has to be made with the same token, else it
  is refused. A label typed right after a line is drawn joins the line's change in the history: `ownBy` sees to it that somebody else's
  label on the agent's line is not undone with it.
- **What needs a browser is refused before it begins** (`NeedsATab`): the courses.
- **What a tool wants of its client the server gives** (`give` in `agent_runs.go`): the core asks before it changes anything, and is asked again with
  what it wanted, six rounds at most (`given` in `core/runner.go`), all in the one turn and time of the call. Then it says in words what it was still without.
- **Custom icons are the workspace's and those of its space's library**, for who is a member of that space now, as `/api/spaces/<id>/icons` has it: who
  shares the workspace alone finds none of them and learns of none. A browser's library is never among them, which the server's description of
  `search_icons` says (`onTheServer`; `tools.json` is a tab's too).
- **Signs the core has no font for** (→, ✓, Greek, Japanese, emoji) have no width here, where no browser measures: the server
  opens its session with `guess`, and the core guesses them, a share of the font's size for each kind of sign
  (`packages/core/src/text/guess.rs` has the table and where it comes from). A card may be one step (20 px; in Burmese two) too tall or too short for its text until it is resized or its
  description is changed. Arranging in the app places the cards anew, but does not fit them to their text. `guessedWidths.spec.ts` in packages/core
  holds both to what Chromium measures. An SVG is refused where it has such signs, in words that name PNG, Mermaid and D2: who opens it draws it with fonts nobody here knows.
  A PNG is not: its painter says how wide it draws them ("A PNG of the server's").
- **Gathering reads what its person may open at that moment** (J99; `others` in `agent_runs.go`): asked for each workspace right before its log is read, and
  again for all of them when the call runs again. One they may not open is answered as one that is not there; the only names said are those of their
  own list, and of the sources as the diagram itself calls them. Each log goes through the core's `landscape_of` in an instance of its own, one after the
  other, so what breaks over one breaks nothing else. All or nothing: one that cannot be read is named, and nothing is gathered.
  A call has one instance at a time: the landscape's own is closed while the sources are read, and made again with what they said. The number of boxes
  costs more than the size of the logs (2026-12-30, on a desktop machine): 50 sources of 10 boxes 0.3 s, of 40 boxes 2.6 s, of 80 boxes 9.8 s; one of 2,000
  boxes 6.1 s; two with 29 MB of history together 6.2 s. Past the 20 seconds nothing is gathered, and the words say to gather fewer at once.
- **The app's icons are files of the web build** (`DRILLGRAM_WEB_DIR`), read from there and never from another site (`tech_icons.go`): beside the
  pictures lies `tech-icons/icons.json`, the same list the app has in its code (`tech-icons.vite.ts`; the app never fetches it, and the installed
  app does not keep it). An SVG has the pictures of its diagram's icons and no others: the core asks for the app's (`iconUrls`), and the
  workspace has its own. A server without the web app, or with a build from before that list, starts and says so once in its log: its SVGs
  leave the app's icons out, and a tool that is to find one is refused in words. A name that is none is refused with the nearest ones (`nearest` in the core's
  `icon_tools.rs`, for a server's session alone). Past 16 MB of them the SVG is refused in words.
- **An SVG of the server is the app's own** but for its fonts, which it does not carry. The core lays its lines (`"lines": true` at `session_open`,
  [core.md](core.md)) up to a size of the diagram; beyond that they have one bend at most, and the answer's `note` says so. J201 compares the two files.
- **No call knows of another.** `open_workspace` finds a workspace by its name, its id or a pasted link, and answers `diagram`
  (`/w/<id>/view/<view>`), which every other tool is given. Several that fit are named and asked back, never guessed.
- **A tool offered here** is every one of `tools.json` that is not in `NeedsATab` (`server_tools.go`): a new one is offered by itself. `diagram`
  is added to its arguments there and taken away again before the core is asked (`runOnLog`). `TestEveryReadingToolRunsOnTheServer`
  and `TestEveryChangingToolRunsOnTheServer` fail for one that is offered and not asked.
- **Who made a change is the server's word** (`vouched` in `agent_runs.go`), as the app has it.
- **A call is held to its size and time** (`config.AgentWork`, no settings): 32 MiB of log, 32 MiB of the logs it gathers from together, 16 MB of changes, 20 seconds, 256 MiB of memory; one call at a
  time for a person and two for everybody, and who waits 10 seconds for a turn is told to try again. Each has a fresh
  instance of the module, which goes with it, and its memory at once: it is the system's and not Go's (`internal/linear`), which copied it whole each
  time it grew and kept the copies for a while. The log goes into it an entry at a time and stands nowhere else as one text. With a log of 20 MB the
  process takes some 320 MB more while it runs (960 before, 2026-12-30), two at once 630, and near the 32 MiB both together 710. What has no room
  in the 256 MiB is refused in words (`ErrNoRoom`). A change takes what reading takes (500 boxes 0.2 s, 2,000 boxes 1.6 s); `arrange_diagram` grows much
  faster (60 boxes without connections 3.5 s, 100 more than the 20), and is then stopped with nothing changed. The lines of an SVG took 3.9 s at most
  just below their limit (2026-12-30, 111 lines among three of 12 boxes, on a desktop machine; 90 lines spread over 40 boxes 0.4 s), two such calls
  at once as long with a core each and 7.8 s on one core. The module is compiled once, at the first call: about 3 seconds.
- **What the core passes over, the server does**: a kind of change it does not know. A change it knows and cannot take
  refuses the whole log, in words.

### A PNG of the server's

`export_diagram` with `png` (`internal/api/agent_pictures.go`): the core writes the SVG as for `svg`, and `internal/paint` paints that with
`packages/paint`, which is made for what the core writes and for no other SVG.

- **The painting takes none of the core's two turns**, and holds none while it waits: the core's instance is gone by then. The SVG goes from the core's
  memory straight into the painter's (`Call.Text`, `Canvas.Take`) and stands nowhere else.
- **No whole picture is in memory.** The painter gives 64 rows at a time, the server packs them as they come (`png.go`), and what is kept is the
  finished file in base64, in pieces, which go out as they are (`Response.Parts`, `sendParts`). Bands of 32 to 256 rows take the same time.
- **All pictures together have 64 MiB** (`config.AgentWork.Pictures`, no setting), counted from the SVG to the last byte sent (`room.go`); one that
  needs more than that is refused in words. An instance cannot grow past what is counted for it. People take turns: two pictures of one person and four in all are ahead of
  their painting at most, and half the processors paint, so that others are answered meanwhile. Who has no turn within 30 seconds is told so.
  A finished picture counts until it is sent, a minute at most. Who has a quarter of the memory in such pictures begins no other before some are
  fetched, and is told that after the same 30 seconds: one who asks and does not fetch does not take the room of all. What was begun before that is still finished.
- **Who hangs up is waited for no longer** (`whileThere`, which looks every quarter of a second; fasthttp tells nobody). The module asks the host at every
  4,096th allocation and every band whether to go on. The runtime's own way (`WithCloseOnContextDone`) made the painting four times as slow.
- **The same picture is made once** for all who ask for it at the same time, whoever they are, and the last 8 MiB of them are kept (`shelf.go`): by the
  workspace, the newest entry of its log, the view, the part and the size. Whether somebody may see it is asked before, each time.
- **How large** (`size.go`): without `size`, as large as a model sees a picture (at most 2,576 pixels a side and 4,784 patches of 28 by 28; a larger one is made smaller before it
  looks, and an older model makes it smaller still), and never larger than the app's. `full` is the app's own size (`pngScale`). A diagram drawn at less than
  60 % comes with words that say its small texts cannot be read, and what to do.
- **A part of it** (`boxes`, by id or name, or `area`), drawn without the title and the key: an agent looks at the whole, then closer. Everything is said in the
  pixels `read_diagram` has the boxes' places in: the `area` asked for, the `area` a picture answers it shows, and `diagram_area`, what the whole takes. For the
  whole they are answered too, so a point of any picture is at `area.x + x / scale`. The core finds the boxes, cuts the area to the diagram and leaves out what is not
  in it before it draws (`session/close_up.rs`, `display/part.rs`), so the painter gets a small SVG and knows nothing of parts, and `svg` takes the
  same arguments. A tab does the same with the app's code (`scene/part.ts`, `session/closeUp.ts`), and is held to the core's answers (`session.spec.ts`); J201
  asks both. A part is as large as a whole is: `model` or `full`, and twice the diagram's size at most. The smallest text on a card is 20 pixels high then, and at four
  times the size a box would cost a model four times the tokens. One card alone is 632 by 432 pixels.
- **What it looks like**: 34 diagrams of all kinds beside the app's PNG had 0.1 to 1 % of their pixels clearly another colour, all at the edges of letters
  (2026-12-30). Chromium puts a line of text on a whole pixel and rounds its height; the painter puts it where the SVG says, up to 2 pixels
  further. The letters are the page's own (`packages/paint/fonts`), in one font for each family and weight, so that no text falls apart where two scripts meet.
- **Signs the page's fonts have not** (→, ≤, ✓, 注, 🚀), which a browser takes of its machine's: a picture is made all the same. The painter has the arrows and signs
  of Geist itself, and Greek and some more signs of Noto (`signs.ttf`); every other sign is a frame as wide as a sign of its kind, and the answer names it
  (`signs_without_a_font`, and in words). No emoji and no ideographs: every picture has all the fonts in its memory. The core asks for the widths of
  such runs (`needs`), as it asks a browser, and gets those the painter draws them with (`Call.Widths`, `paint.Widths`), so the lines fit what is painted. ✅ and ❌ are drawn as ✔ and ✖.
- **Its icons** are SVGs without pictures or files of their own; one that asks for any gets none.

What it takes (2026-12-30; the built image in 1 GiB, a desktop machine of 16 cores, everybody with a workspace of their own, seconds as median / slowest, and
the whole server's memory at most, of which it holds 150 to 350 MB before):

| Cards | At once | SVG | PNG | PNG, `full` |
|---|---|---|---|---|
| 14 | 1 | 0.03, 277 MB | 0.07, 171 MB | 0.08, 207 MB |
| 14 | 10 | 0.06 / 0.10, 297 MB | 0.11 / 0.16, 194 MB | 0.12 / 0.16, 237 MB |
| 14 | 50 | 0.22 / 0.42, 289 MB | 0.31 / 0.54, 231 MB | 0.33 / 0.57, 246 MB |
| 1,000 | 1 | 1.1, 199 MB | 1.6, 199 MB | 2.0, 210 MB |
| 1,000 | 10 | 3.3 / 5.4, 290 MB | 3.8 / 6.0, 223 MB | 4.1 / 6.3, 235 MB |
| 1,000 | 50 | 20 made, the last after 11 | 15 / 29, 242 MB | 15 / 29, 248 MB |
| 2,000 | 1 | 3.6, 243 MB | 4.6, 345 MB | 5.0, 228 MB |
| 2,000 | 10 | 6 made, the last after 11 | 12 / 19, 321 MB | 12 / 19, 268 MB |
| 2,000 | 50 | 6 made, the last after 11 | 18 made, the last after 39 | 20 made, the last after 38 |

What is not made is refused in words. The core's SVG takes most of the time, two at a time; the painting adds up to 1.4 seconds. Other requests took 1 to 2 ms
meanwhile and 16 at most (on one core 1.2 seconds, beside SVGs 1.4), but an agent's `read_diagram` waits for the core too, and may be refused as busy after 10 seconds. Two calls
on histories of 28 MB beside twenty people's pictures without a pause took 0.89 GB, and 0.88 GB without the pictures. Signs the core has no font for add some 0.4 seconds to 1,000 cards.

A part beside the whole, measured the same way (ten people; an area of 960 by 720 in the middle, with ten or so cards; `model` and `full` are the same there):

| Cards | At once | The whole, `full` | An area | One box | An area as SVG |
|---|---|---|---|---|---|
| 1,000 | 1 | 2.0, 181 MB | 0.85, 189 MB | 0.82, 190 MB | 0.81, 190 MB |
| 1,000 | 10 | 4.1 / 6.2, 225 MB | 2.5 / 4.1, 196 MB | 2.5 / 4.1, 200 MB | 2.4 / 4.1, 196 MB |
| 2,000 | 1 | 5.0, 200 MB | 3.4, 201 MB | 2.9, 201 MB | 3.0, 198 MB |
| 2,000 | 10 | 12 / 20, 268 MB | 9.3 / 16, 207 MB | 9.0 / 15, 208 MB | 8 made, the last after 12 |

A part adds 14 to 32 MB to what the server holds before, the whole 27 to 114 MB. Reading the workspace and laying the lines of the whole diagram stay, as a part has the whole's lines: they are what is
left of the time. The file is 0.15 MB for an area and 0.02 MB for a box, where the whole has 1.7 MB.


## Sign-in, the four ways

| Way | Switch | Notes |
| --- | --- | --- |
| Password | `AUTH_PASSWORD_ENABLED` (on) | Argon2id. Users are made by an admin; the first start makes the admin. |
| Single sign-on | `AUTH_OIDC_ISSUER` | OpenID Connect with PKCE, state and nonce. The provider's `sub` says who somebody is; their address only where the provider checked it. |
| Proxy header | `AUTH_PROXY_ENABLED` | As Grafana's `auth.proxy`: believed only from `AUTH_PROXY_TRUSTED`. |
| Token in a header | `AUTH_JWT_ENABLED` | As Grafana's `auth.jwt`: checked against the keys at `AUTH_JWT_JWKS_URL`. |

The last three make a user for somebody new unless their `…_AUTO_SIGN_UP` is off.
