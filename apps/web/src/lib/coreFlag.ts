/**
 * The build's workspaces open on the core in Rust (#119): every build's, but one made with
 * `VITE_CORE_LOG=0` and the viewer's (vite.config.ts). By itself here, for a worker that needs it and
 * nothing else of lib/core.ts, nor Vue.
 */
export const CORE_LOG = import.meta.env.VITE_CORE_LOG === '1'
