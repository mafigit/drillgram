// Changed by Drillgram: the clock in WebAssembly.
#[cfg(not(target_arch = "wasm32"))]
pub use std::time::Instant;

#[cfg(target_arch = "wasm32")]
pub use host::Instant;

#[cfg(target_arch = "wasm32")]
mod host {
    use std::time::Duration;

    #[link(wasm_import_module = "host")]
    unsafe extern "C" {
        /// Milliseconds of a clock that never goes back.
        fn now() -> f64;
    }

    /// What russh uses of `std::time::Instant`, on the host's clock.
    #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
    pub struct Instant(Duration);

    impl Instant {
        pub fn now() -> Instant {
            // SAFETY: takes nothing and gives a number.
            let now = unsafe { now() };
            Instant(Duration::try_from_secs_f64(now / 1000.0).unwrap_or_default())
        }

        pub fn duration_since(&self, earlier: Instant) -> Duration {
            self.0.saturating_sub(earlier.0)
        }
    }
}
