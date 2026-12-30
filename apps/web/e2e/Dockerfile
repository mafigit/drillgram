# Runs the e2e journeys headless in the official Playwright image.
# Keep the tag equal to the @playwright/test version in apps/web/package.json.
# Build from the repo root: docker build -f apps/web/e2e/Dockerfile -t drillgram-e2e .
# Run without network:      docker run --rm --init --ipc=host --network none drillgram-e2e
# The journeys run against the server (the stage `server`) with a PostgreSQL inside the image.
# The layout engine: run its Rust tests and compile it to WebAssembly. Rust matches mise.toml.
FROM rust:1.99.1-slim AS engine
RUN rustup target add wasm32-unknown-unknown
WORKDIR /src/packages/layout
COPY packages/layout/Cargo.toml packages/layout/Cargo.lock ./
COPY packages/layout/src src
COPY packages/layout/tests tests
RUN cargo test --locked && cargo build --release --locked --target wasm32-unknown-unknown
# The engine's crates and their licences, for the licence gate (`pnpm licences`): the image the
# checks run in has no cargo.
RUN cargo metadata --format-version 1 --locked --offline > /crates.json

# The core (packages/core, Apache-2.0): its Rust tests and WebAssembly, and its crates for the
# licence gate, as the engine's above. The layout engine is linked into it (a crate beside it, its
# own WebAssembly exports left out). Its check against the model (`pnpm test`) runs later, in the
# check's image, on this build.
FROM rust:1.99.1-slim AS core
RUN rustup target add wasm32-unknown-unknown
WORKDIR /src/packages/core
COPY packages/layout/Cargo.toml /src/packages/layout/
COPY packages/layout/src /src/packages/layout/src
COPY packages/core/Cargo.toml packages/core/Cargo.lock packages/core/rust-toolchain.toml ./
COPY packages/core/src src
# The fonts the core measures text with (fonts/, made by bin/fonts), which it carries in.
COPY packages/core/fonts fonts
# The cases the server's check of icons shares, which the core's must answer alike.
COPY apps/server/internal/icons/testdata/svg.json /src/apps/server/internal/icons/testdata/
# The builds packages/core/bin/build makes: the small one, a canvas's, the rule for two logs, the full one.
# What the tests compiled is 3 GB, and the builds below use none of it: it stays out of the layer, which a
# cache keeps for every change of the core (GitHub's: 0.8 GB each of its 10).
RUN cargo test --locked && cargo test --locked --no-default-features --features wasm-exports && rm -rf target
COPY packages/core/bin/build bin/
RUN bin/build && rm -rf target
RUN cargo metadata --format-version 1 --locked --offline > /core-crates.json

# The git client (packages/git): its tests, against git itself, and its crates for the licence gate. Then the
# server's module (packages/sync), which has it and the core's rule that brings two logs together: its tests, and
# its crates. clang and llvm-ar compile the C of `ring` for that module.
FROM rust:1.99.1-slim AS sync-build
RUN rustup target add wasm32-unknown-unknown \
  && apt-get update && apt-get install -y --no-install-recommends git clang llvm && rm -rf /var/lib/apt/lists/*
WORKDIR /src/packages/git
COPY packages/git/Cargo.toml packages/git/Cargo.lock packages/git/rust-toolchain.toml ./
COPY packages/git/russh-util russh-util
COPY packages/git/src src
COPY packages/git/tests tests
RUN cargo test --locked && rm -rf target
# Not --offline as above: it names crates of other systems too, which nothing here has fetched.
RUN cargo metadata --format-version 1 --locked > /git-crates.json
# The core's manifest names the layout engine, which is not compiled for this.
COPY packages/layout/Cargo.toml /src/packages/layout/
COPY packages/layout/src /src/packages/layout/src
COPY packages/core/Cargo.toml packages/core/Cargo.lock /src/packages/core/
COPY packages/core/src /src/packages/core/src
WORKDIR /src/packages/sync
COPY packages/sync/Cargo.toml packages/sync/Cargo.lock packages/sync/rust-toolchain.toml ./
COPY packages/sync/src src
COPY packages/sync/tests tests
COPY packages/sync/bin/build bin/
RUN bin/build test && rm -rf target
RUN cargo metadata --format-version 1 --locked --filter-platform wasm32-unknown-unknown > /sync-crates.json
# The module alone, for a machine without clang (packages/sync/bin/build).
FROM scratch AS sync
COPY --from=sync-build /src/packages/sync/pkg/drillgram_sync.wasm /

# What the server paints an agent's pictures with (packages/paint): its tests and its crates. The core's fonts are
# what its letters are held to.
FROM rust:1.99.1-slim AS paint
RUN rustup target add wasm32-unknown-unknown
WORKDIR /src/packages/paint
COPY packages/paint/Cargo.toml packages/paint/Cargo.lock packages/paint/rust-toolchain.toml ./
COPY packages/paint/fonts fonts
COPY packages/paint/src src
COPY packages/paint/tests tests
COPY packages/paint/bin/build bin/
COPY packages/core/fonts /src/packages/core/fonts
RUN bin/build test && rm -rf target
RUN cargo metadata --format-version 1 --locked --filter-platform wasm32-unknown-unknown > /paint-crates.json

# The server: its format, `go vet` and its tests against a PostgreSQL of its own, then the
# program and the list of its modules with their licences, for the licence gate. Go matches
# mise.toml, PostgreSQL the image in bin/with-postgres.
FROM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS server
# PostgreSQL from its own package repository: Debian's own is older.
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-common ca-certificates \
  && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
  && apt-get install -y --no-install-recommends postgresql-17 \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /src/apps/server
COPY apps/server/go.mod apps/server/go.sum ./
RUN go mod download
COPY bin/with-postgres /src/bin/
COPY apps/server .
COPY --from=sync /drillgram_sync.wasm internal/gitsync/module/
COPY --from=core /src/packages/core/pkg/drillgram_core.wasm internal/core/module/
COPY --from=paint /src/packages/paint/pkg/drillgram_paint.wasm internal/paint/module/
RUN unformatted=$(gofmt -l .) && [ -z "$unformatted" ] || { echo "gofmt: not formatted: $unformatted" >&2; exit 1; }
RUN go vet ./... && /src/bin/with-postgres go test ./... && CGO_ENABLED=0 go build -o /drillgram ./cmd/drillgram
# The check's image has no Go.
COPY deploy/licences/go-modules.tpl /go-modules.tpl
RUN go run github.com/google/go-licenses/v2@v2.0.1 report ./... --ignore github.com/mafigit/drillgram --template /go-modules.tpl > /go-modules.tsv

FROM mcr.microsoft.com/playwright:v1.65.2-noble

# The journeys run against the server on a PostgreSQL of its own (e2e/serve, bin/with-postgres):
# the same PostgreSQL as the server's tests have above.
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-common ca-certificates \
  && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
  && apt-get install -y --no-install-recommends postgresql-17 \
  && rm -rf /var/lib/apt/lists/*

# The git host of J199 (apps/web/e2e/support/gitServer.ts): OpenSSH's server, which needs its folder in
# /run where root starts it, and git. Each test starts one of its own, with keys made for it: the keys the
# package makes for the machine go, so that no image has one.
RUN apt-get update && apt-get install -y --no-install-recommends git openssh-server \
  && mkdir -p /run/sshd && rm -f /etc/ssh/ssh_host_* && rm -rf /var/lib/apt/lists/*

# The engine and the core are built: their bin/build only checks that they are there.
ENV CI=1 TIDY_LAYOUT_PREBUILT=1 DRILLGRAM_CORE_PREBUILT=1
WORKDIR /src

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches
COPY apps/web/package.json apps/web/
COPY packages/model/package.json packages/model/
COPY packages/layout/package.json packages/layout/
COPY packages/core/package.json packages/core/
COPY deploy/licences/package.json deploy/licences/
COPY deploy/overlap-check/package.json deploy/overlap-check/
COPY deploy/release/package.json deploy/release/
COPY deploy/migrations-check/package.json deploy/migrations-check/
COPY deploy/changed-parts/package.json deploy/changed-parts/
# The image has no corepack: install the pnpm version pinned in packageManager.
RUN npm install -g "$(node -p 'require("./package.json").packageManager')" \
  && pnpm install --frozen-lockfile

COPY . .
COPY --from=engine /src/packages/layout/target/wasm32-unknown-unknown/release/tidy_layout.wasm packages/layout/pkg/
COPY --from=engine /crates.json /crates.json
COPY --from=core /src/packages/core/pkg packages/core/pkg
COPY --from=core /core-crates.json /core-crates.json
COPY --from=sync-build /git-crates.json /git-crates.json
COPY --from=sync-build /sync-crates.json /sync-crates.json
COPY --from=paint /paint-crates.json /paint-crates.json
ENV DRILLGRAM_CRATES=/crates.json DRILLGRAM_CORE_CRATES=/core-crates.json DRILLGRAM_GIT_CRATES=/git-crates.json DRILLGRAM_SYNC_CRATES=/sync-crates.json DRILLGRAM_PAINT_CRATES=/paint-crates.json
COPY --from=server /go-modules.tsv /go-modules.tsv
ENV DRILLGRAM_GO_MODULES=/go-modules.tsv
# The server is built: e2e/serve starts this one.
COPY --from=server /drillgram /usr/local/bin/drillgram
ENV DRILLGRAM_SERVER_BIN=/usr/local/bin/drillgram
CMD ["pnpm", "test:e2e"]
