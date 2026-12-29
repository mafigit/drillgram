`drillgram_core.wasm` lies here once it is built (`packages/core/bin/build server`), and the server is compiled
with it in. It is no file of the repository. Without it the server compiles too, and an agent with an access
token finds workspaces and cannot read them.
