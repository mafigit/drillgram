//! Work that needs its client on the way (#120): a request answered from files, a room that asks
//! for a hash. The core has no file, no database and no crypto of its own, and calls nobody back:
//! the work stops where it needs something ([`Client::ask`]), says what as a step (`{do: …}`), and
//! goes on when the client gives what it found ([`give_json`]). The last step is what came of it.
//!
//! A work is an `async` function, so that it reads as the web app's own does, step for step in the
//! same order; there is no executor and nothing waits but for the client.

use std::cell::RefCell;
use std::future::{Future, poll_fn};
use std::pin::Pin;
use std::rc::Rc;
use std::task::{Context, Poll, Waker};

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};

use crate::from_text::from_text;

/// Why a work ends without what it was to give.
#[derive(Clone, Debug, PartialEq)]
pub enum Stop {
    /// The web app's own code throws here.
    Odd(String),
    /// The web app takes it and the core cannot.
    Unported(String),
    /// The client is to fail with what it met last: its file did not read, however often.
    Failed,
}

pub type Done<T> = Result<T, Stop>;

#[derive(Default)]
struct Line {
    asked: Option<Value>,
    given: Option<Value>,
}

/// Who a work asks: whoever gives it its steps' answers.
#[derive(Clone, Default)]
pub struct Client(Rc<RefCell<Line>>);

impl Client {
    /// Has the client do a step, and gives what it found.
    pub async fn ask(&self, step: Value) -> Value {
        self.0.borrow_mut().asked = Some(step);
        poll_fn(|_| match self.0.borrow_mut().given.take() {
            Some(given) => Poll::Ready(given),
            None => Poll::Pending,
        })
        .await
    }

    /// As [`Client::ask`], for an answer of a form.
    pub async fn find<T: DeserializeOwned>(&self, step: Value) -> Done<T> {
        let what = step["do"].as_str().unwrap_or_default().to_string();
        serde_json::from_value(self.ask(step).await)
            .map_err(|why| Stop::Odd(format!("no answer to the step {what}: {why}")))
    }
}

struct Work {
    client: Client,
    doing: Pin<Box<dyn Future<Output = Done<Value>>>>,
}

thread_local! {
    static WORKS: RefCell<Vec<Option<Work>>> = const { RefCell::new(Vec::new()) };
}

/// Goes on with a work as far as it goes: its next step, or its last.
fn went_on(work: &mut Work) -> Poll<Value> {
    match work
        .doing
        .as_mut()
        .poll(&mut Context::from_waker(Waker::noop()))
    {
        Poll::Pending => Poll::Pending,
        Poll::Ready(Ok(done)) => Poll::Ready(done),
        Poll::Ready(Err(Stop::Odd(why))) => Poll::Ready(json!({ "do": "odd", "why": why })),
        Poll::Ready(Err(Stop::Unported(why))) => {
            Poll::Ready(json!({ "do": "unported", "why": why }))
        }
        Poll::Ready(Err(Stop::Failed)) => Poll::Ready(json!({ "do": "fail" })),
    }
}

/// A step the client is to do, with the number of the work it belongs to.
fn step_of(work: &Work, number: usize) -> Value {
    let mut step = Map::new();
    step.insert("work".into(), json!(number));
    if let Some(Value::Object(asked)) = work.client.0.borrow_mut().asked.take() {
        step.extend(asked);
    }
    Value::Object(step)
}

/// Begins a work: its first step, with the `work` to go on with; or what came of it at once.
pub fn begin<F>(work: impl FnOnce(Client) -> F) -> Value
where
    F: Future<Output = Done<Value>> + 'static,
{
    let client = Client::default();
    let mut work = Work {
        doing: Box::pin(work(client.clone())),
        client,
    };
    if let Poll::Ready(done) = went_on(&mut work) {
        return done;
    }
    WORKS.with_borrow_mut(|all| {
        let number = match all.iter().position(Option::is_none) {
            Some(free) => free,
            None => {
                all.push(None);
                all.len() - 1
            }
        };
        let step = step_of(&work, number);
        all[number] = Some(work);
        step
    })
}

fn error(why: impl Into<String>) -> String {
    json!({ "error": why.into() }).to_string()
}

#[derive(Deserialize)]
struct Given {
    work: usize,
    #[serde(default)]
    given: Value,
}

/// `{work, given}` → the next step, or what came of the work, which is then over.
pub fn give_json(input: &str) -> String {
    let Given {
        work: number,
        given,
    } = match from_text(input) {
        Ok(given) => given,
        Err(why) => return error(format!("no answer to a step: {why}")),
    };
    let taken = WORKS.with_borrow_mut(|all| all.get_mut(number).and_then(Option::take));
    let Some(mut work) = taken else {
        return error(format!("no work {number}"));
    };
    work.client.0.borrow_mut().given = Some(given);
    match went_on(&mut work) {
        Poll::Ready(done) => done.to_string(),
        Poll::Pending => {
            let step = step_of(&work, number);
            WORKS.with_borrow_mut(|all| all[number] = Some(work));
            step.to_string()
        }
    }
}

/// `{work}` → `{}`: a work whose client could not do a step is let go of.
pub fn free_json(input: &str) -> String {
    let Ok(Given { work, .. }) = from_text(input) else {
        return error("no work");
    };
    let gone = WORKS.with_borrow_mut(|all| all.get_mut(work).and_then(Option::take));
    drop(gone);
    "{}".to_string()
}

/// How many works wait for their client: for a client's tests, that none is left behind.
pub fn kept_json(_input: &str) -> String {
    let count = WORKS.with_borrow(|all| all.iter().flatten().count());
    json!({ "kept": count }).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asked(call: fn(&str) -> String, input: Value) -> Value {
        serde_json::from_str(&call(&input.to_string())).expect("an answer is JSON")
    }

    async fn sum(client: Client) -> Done<Value> {
        let mut sum = 0;
        for step in 1..=2 {
            sum += client
                .find::<i64>(json!({ "do": "number", "step": step }))
                .await?;
        }
        Ok(json!({ "do": "sum", "sum": sum }))
    }

    #[test]
    fn a_work_goes_on_with_what_it_is_given_and_is_over_with_its_answer() {
        let first = begin(sum);
        let other = begin(sum);
        assert_eq!(first["do"], "number");
        assert_ne!(first["work"], other["work"]);
        let second = asked(give_json, json!({ "work": first["work"], "given": 3 }));
        assert_eq!(second["step"], 2);
        assert_eq!(second["work"], first["work"]);
        let done = asked(give_json, json!({ "work": first["work"], "given": 4 }));
        assert_eq!(done, json!({ "do": "sum", "sum": 7 }));
        assert!(
            asked(give_json, json!({ "work": first["work"], "given": 4 }))["error"].is_string()
        );

        // What is no answer to the step ends the work, and one let go of is over too.
        let odd = asked(
            give_json,
            json!({ "work": other["work"], "given": "three" }),
        );
        assert_eq!(odd["do"], "odd");
        let left = begin(sum);
        assert_eq!(asked(kept_json, json!({})), json!({ "kept": 1 }));
        asked(free_json, json!({ "work": left["work"] }));
        assert_eq!(asked(kept_json, json!({})), json!({ "kept": 0 }));
    }
}
