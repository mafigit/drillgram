// Changed by Drillgram: `spawn` in WebAssembly, `take_spawned`. The rest is russh-util's.
use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll};

#[derive(Debug)]
pub struct JoinError;

impl std::fmt::Display for JoinError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "JoinError")
    }
}

impl std::error::Error for JoinError {}

pub struct JoinHandle<T: Send> {
    handle: tokio::sync::oneshot::Receiver<T>,
}

#[cfg(target_arch = "wasm32")]
mod queue {
    use super::*;
    use std::cell::RefCell;

    pub type Task = Pin<Box<dyn Future<Output = ()>>>;
    thread_local!(static TASKS: RefCell<Vec<Task>> = const { RefCell::new(vec![]) });

    /// The tasks begun since the last call: whoever runs the module's futures runs them too.
    pub fn take_spawned() -> Vec<Task> {
        TASKS.with(|tasks| std::mem::take(&mut *tasks.borrow_mut()))
    }

    pub fn add(task: Task) {
        TASKS.with(|tasks| tasks.borrow_mut().push(task));
    }
}
#[cfg(target_arch = "wasm32")]
pub use queue::take_spawned;

pub fn spawn<F, T>(future: F) -> JoinHandle<T>
where
    F: Future<Output = T> + 'static + Send,
    T: Send + 'static,
{
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let task = async {
        let _ = sender.send(future.await);
    };
    #[cfg(target_arch = "wasm32")]
    queue::add(Box::pin(task));
    #[cfg(not(target_arch = "wasm32"))]
    tokio::spawn(task);
    JoinHandle { handle: receiver }
}

impl<T: Send> Future for JoinHandle<T> {
    type Output = Result<T, JoinError>;

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        Pin::new(&mut self.handle)
            .poll(cx)
            .map(|done| done.map_err(|_| JoinError))
    }
}
