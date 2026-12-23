/**
 * The build's workspaces open on the core in Rust, or wait for it at least (#119); off in the builds
 * that ship. By itself here, for a worker that needs it and nothing else of lib/core.ts, nor Vue.
 */
export const CORE_LOG = import.meta.env.VITE_CORE_LOG === '1'
