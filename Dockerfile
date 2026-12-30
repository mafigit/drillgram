# Drillgram as one image: the server with the built web app inside. `docker compose up --build`
# (compose.yaml) runs it with a PostgreSQL. Alone:
#
#   docker build -t drillgram .       from the repo root, with the submodule packages/layout there
#
# Versions match mise.toml. The image of the checks is another one (apps/web/e2e/Dockerfile).
#
# Every stage that builds runs on the machine's own platform ($BUILDPLATFORM), also for an image of
# another one: the engine and the web app are the same on all of them, and Go compiles for the
# target ($TARGETARCH). Only the last stage, which builds nothing, is the target's. Emulated, the
# arm64 half of a release took 15 minutes on a runner (2026-11-27).
#
# The web app opens workspaces on the core in Rust and has its canvas edit on it (#119, docs/agents/core.md):
# the two builds of it that takes are compiled here and go along. The server has the full build in it, to run an
# agent's tools with (J201).

# The layout engine, compiled to WebAssembly.
FROM --platform=$BUILDPLATFORM rust:1.99.1-slim AS engine
RUN rustup target add wasm32-unknown-unknown
WORKDIR /src/packages/layout
COPY packages/layout/Cargo.toml packages/layout/Cargo.lock ./
COPY packages/layout/src src
RUN cargo build --release --locked --target wasm32-unknown-unknown

# The core, compiled to WebAssembly: the small build the web app loads, and that its canvas loads after.
FROM --platform=$BUILDPLATFORM rust:1.99.1-slim AS core
RUN rustup target add wasm32-unknown-unknown
WORKDIR /src/packages/core
# The layout engine beside it: its manifest names it, and the canvas's build links it in.
COPY packages/layout/Cargo.toml /src/packages/layout/
COPY packages/layout/src /src/packages/layout/src
COPY packages/core/Cargo.toml packages/core/Cargo.lock ./
COPY packages/core/bin/build bin/
COPY packages/core/fonts fonts
COPY packages/core/src src
RUN bin/build canvas && mv pkg /pkg
# The full one, for the server.
RUN bin/build server && mv pkg /full

# The module the server keeps workspaces in git repositories with (packages/sync): the core's rule and the git
# client. clang and llvm-ar compile the C of `ring` for it.
FROM --platform=$BUILDPLATFORM rust:1.99.1-slim AS sync
RUN rustup target add wasm32-unknown-unknown \
  && apt-get update && apt-get install -y --no-install-recommends clang llvm && rm -rf /var/lib/apt/lists/*
WORKDIR /src/packages/sync
# The core's manifest names the layout engine, which is not compiled for this.
COPY packages/layout/Cargo.toml /src/packages/layout/
COPY packages/layout/src /src/packages/layout/src
COPY packages/core/Cargo.toml packages/core/Cargo.lock /src/packages/core/
COPY packages/core/src /src/packages/core/src
COPY packages/git/Cargo.toml packages/git/Cargo.lock /src/packages/git/
COPY packages/git/russh-util /src/packages/git/russh-util
COPY packages/git/src /src/packages/git/src
COPY packages/sync/Cargo.toml packages/sync/Cargo.lock packages/sync/rust-toolchain.toml ./
COPY packages/sync/bin/build bin/
COPY packages/sync/src src
# Its manifest names them.
COPY packages/sync/tests tests
RUN bin/build

# What the server paints an agent's pictures with (packages/paint, J201).
FROM --platform=$BUILDPLATFORM rust:1.99.1-slim AS paint
RUN rustup target add wasm32-unknown-unknown
WORKDIR /src/packages/paint
COPY packages/paint/Cargo.toml packages/paint/Cargo.lock packages/paint/rust-toolchain.toml ./
COPY packages/paint/bin/build bin/
COPY packages/paint/fonts fonts
COPY packages/paint/src src
RUN bin/build

# The web app.
FROM --platform=$BUILDPLATFORM node:26.13.0-bookworm-slim AS web
# The engine and the core are built: their packages only check that they are there.
ENV CI=1 TIDY_LAYOUT_PREBUILT=1 DRILLGRAM_CORE_PREBUILT=1
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches
COPY apps/web/package.json apps/web/
COPY packages/model/package.json packages/model/
COPY packages/layout/package.json packages/layout/
COPY deploy/licences/package.json deploy/licences/
# The image has no corepack: install the pnpm version pinned in packageManager.
RUN npm install -g "$(node -p 'require("./package.json").packageManager')" \
  && pnpm install --frozen-lockfile
COPY apps/web apps/web
COPY packages/model packages/model
COPY packages/layout/bin packages/layout/bin
COPY packages/layout/js packages/layout/js
# The notices of the build (licences.vite.ts, tech-icons.vite.ts) carry these texts.
COPY LICENSES LICENSES
COPY packages/layout/LICENSE packages/layout/LICENSE-GO packages/layout/NOTICE.md packages/layout/
# The fonts' notice names the packages the page's fonts were made from (#118).
COPY packages/core/fonts/faces.json packages/core/fonts/
# The core: its JavaScript, the texts of its crates, and the file built above.
COPY packages/core/package.json packages/core/crates.txt packages/core/
COPY packages/core/bin packages/core/bin
COPY packages/core/js packages/core/js
COPY --from=core /pkg packages/core/pkg/
COPY --from=engine /src/packages/layout/target/wasm32-unknown-unknown/release/tidy_layout.wasm packages/layout/pkg/
RUN pnpm --filter @drillgram/web run build-only

# The server, and the licence texts of the modules that are in it: they go where the program goes.
FROM --platform=$BUILDPLATFORM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS server
WORKDIR /src/apps/server
COPY apps/server/go.mod apps/server/go.sum ./
RUN go mod download
COPY apps/server .
COPY --from=sync /src/packages/sync/pkg/drillgram_sync.wasm internal/gitsync/module/
COPY --from=core /full/drillgram_core.wasm internal/core/module/
COPY --from=paint /src/packages/paint/pkg/drillgram_paint.wasm internal/paint/module/
RUN go run github.com/google/go-licenses/v2@v2.0.1 save ./... --ignore github.com/mafigit/drillgram --save_path /licences/go
# The one step that differs from platform to platform.
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags='-s -w' -o /drillgram ./cmd/drillgram

# What runs: the program and the app, as a user who owns nothing. No shell, no package manager.
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /drillgram /drillgram
COPY --from=web /src/apps/web/dist /web
COPY LICENSE NOTICE /licences/
COPY --from=server /licences/go /licences/go
COPY packages/sync/crates.txt /licences/sync-crates.txt
COPY packages/core/crates.txt /licences/core-crates.txt
COPY packages/paint/crates.txt /licences/paint-crates.txt
# The texts NOTICE names: the core has the fonts it measures with in it, and code after others', the painter its letters.
COPY LICENSES /licences/LICENSES
ENV DRILLGRAM_LISTEN=:8080 DRILLGRAM_WEB_DIR=/web
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=4s --start-period=20s CMD ["/drillgram", "health"]
ENTRYPOINT ["/drillgram"]
