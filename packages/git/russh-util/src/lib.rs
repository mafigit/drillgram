//! russh-util 0.66.0 (https://github.com/warp-tech/russh, Apache-2.0), changed by Drillgram: in WebAssembly
//! the original asks wasm-bindgen for a clock and for something that runs its tasks. Here the tasks wait in
//! a queue the module takes them from (`runtime::take_spawned`), and the clock is the host's. Natively it is
//! as the original.
pub mod runtime;
pub mod time;
