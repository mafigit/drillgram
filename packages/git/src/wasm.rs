//! The WebAssembly module's functions, for a host that moves bytes: a page's worker, or a server through a
//! runtime of WebAssembly. No wasm-bindgen: everything is numbers and bytes in the module's memory.
//!
//! The host gives five functions (module "host"). `send`: bytes for the server. `sign`: bytes to sign, which
//! it answers with `signed`, now or later. `answer`: the answer to `ask`. `now`: milliseconds of a clock that
//! never goes back. `random`: fills with random bytes, good enough for keys.
//!
//! It calls `start` once; `incoming`, `signed` and `ask` with bytes at a place `room` gave; and after any of
//! them `poll`, which works until everything waits for the host again. `poll` never from within one of the five.
//!
//! A question and an answer are words: each its length (4 bytes, the lowest first), then its bytes. One
//! question at a time. What each says: `docs/agents/git.md`.
use crate::{
    Author, Change, Fail, Held, Id, Key, Limits, Place, Pushed, Session, fetch, push, tip,
};
use futures::executor::LocalPool;
use futures::task::LocalSpawnExt;
use std::cell::RefCell;
use std::io;
use std::pin::Pin;
use std::task::{Context, Poll, ready};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};

mod host {
    #[link(wasm_import_module = "host")]
    unsafe extern "C" {
        pub fn send(at: *const u8, len: usize);
        pub fn sign(at: *const u8, len: usize);
        pub fn answer(at: *const u8, len: usize);
        pub fn random(at: *mut u8, len: usize);
    }
}

// SAFETY of the calls to the host: each gives it a place in the module's memory and how much is there, which
// it reads, or for `random` fills, before it comes back.

#[unsafe(no_mangle)]
unsafe extern "Rust" fn __getrandom_v03_custom(
    at: *mut u8,
    len: usize,
) -> Result<(), getrandom::Error> {
    unsafe { host::random(at, len) };
    Ok(())
}

fn random(to: &mut [u8]) -> Result<(), getrandom02::Error> {
    unsafe { host::random(to.as_mut_ptr(), to.len()) };
    Ok(())
}
getrandom02::register_custom_getrandom!(random);

/// The server, as russh reads and writes it: what came in, and out to the host at once.
struct Server {
    from: UnboundedReceiver<Vec<u8>>,
    came: Vec<u8>,
    at: usize,
}

impl AsyncRead for Server {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        to: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        if self.at == self.came.len() {
            match ready!(self.from.poll_recv(cx)) {
                Some(came) => (self.came, self.at) = (came, 0),
                None => return Poll::Ready(Ok(())),
            }
        }
        let len = to.remaining().min(self.came.len() - self.at);
        to.put_slice(&self.came[self.at..][..len]);
        self.at += len;
        Poll::Ready(Ok(()))
    }
}

impl AsyncWrite for Server {
    fn poll_write(
        self: Pin<&mut Self>,
        _: &mut Context<'_>,
        data: &[u8],
    ) -> Poll<io::Result<usize>> {
        unsafe { host::send(data.as_ptr(), data.len()) };
        Poll::Ready(Ok(data.len()))
    }
    fn poll_flush(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        Poll::Ready(Ok(()))
    }
    fn poll_shutdown(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        Poll::Ready(Ok(()))
    }
}

/// The host has the key.
struct HostKey<'a> {
    public: [u8; 32],
    signed: &'a mut UnboundedReceiver<Vec<u8>>,
}

impl Key for HostKey<'_> {
    fn public(&self) -> [u8; 32] {
        self.public
    }
    async fn sign(&mut self, data: Vec<u8>) -> Result<Vec<u8>, String> {
        unsafe { host::sign(data.as_ptr(), data.len()) };
        match self.signed.recv().await {
            Some(signature) if !signature.is_empty() => Ok(signature),
            _ => Err("the key did not sign".into()),
        }
    }
}

type Words = Vec<Vec<u8>>;

/// Where what the host gives goes in.
struct In {
    /// None: the connection is over.
    server: Option<UnboundedSender<Vec<u8>>>,
    signed: UnboundedSender<Vec<u8>>,
    asked: UnboundedSender<Words>,
}

thread_local! {
    static IN: RefCell<Option<In>> = const { RefCell::new(None) };
    static POOL: RefCell<LocalPool> = RefCell::new(LocalPool::new());
}

#[unsafe(no_mangle)]
pub extern "C" fn start() {
    let (server, from) = unbounded_channel();
    let (signed, signatures) = unbounded_channel();
    let (asked, questions) = unbounded_channel();
    IN.set(Some(In {
        server: Some(server),
        signed,
        asked,
    }));
    let server = Server {
        from,
        came: vec![],
        at: 0,
    };
    let desk = Desk {
        server: Some(server),
        signatures,
        session: None,
        held: None,
    };
    POOL.with_borrow(|pool| {
        pool.spawner()
            .spawn_local(desk.serve(questions))
            .expect("the pool is there")
    });
}

/// A place for `len` bytes. It is given back with the call the bytes are for.
#[unsafe(no_mangle)]
pub extern "C" fn room(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// # Safety
/// A place `room` gave for as many bytes, and only once.
unsafe fn given(at: *mut u8, len: usize) -> Vec<u8> {
    unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(at, len)) }.into_vec()
}

fn with_in(does: impl FnOnce(&mut In)) {
    IN.with_borrow_mut(|to| to.as_mut().map(does));
}

/// Bytes from the server; none: it closed the connection.
///
/// # Safety
/// As `given`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn incoming(at: *mut u8, len: usize) {
    let came = unsafe { given(at, len) };
    with_in(|to| match &to.server {
        Some(_) if came.is_empty() => to.server = None,
        Some(server) => drop(server.send(came)),
        None => {}
    });
}

/// The signature `sign` asked for; none: there is none.
///
/// # Safety
/// As `given`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn signed(at: *mut u8, len: usize) {
    let signature = unsafe { given(at, len) };
    with_in(|to| drop(to.signed.send(signature)));
}

/// A question, answered through `answer`.
///
/// # Safety
/// As `given`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ask(at: *mut u8, len: usize) {
    let question = apart(&unsafe { given(at, len) });
    with_in(|to| drop(to.asked.send(question)));
}

#[unsafe(no_mangle)]
pub extern "C" fn poll() {
    POOL.with_borrow_mut(|pool| {
        loop {
            pool.run_until_stalled();
            // What russh began meanwhile runs here too.
            let begun = russh_util::runtime::take_spawned();
            if begun.is_empty() {
                break;
            }
            for task in begun {
                pool.spawner().spawn_local(task).expect("the pool is there");
            }
        }
    });
}

/// The words of a question. One that is cut off has none.
fn apart(mut bytes: &[u8]) -> Words {
    let mut words = vec![];
    while !bytes.is_empty() {
        let word = bytes
            .split_first_chunk::<4>()
            .and_then(|(len, rest)| rest.split_at_checked(u32::from_le_bytes(*len) as usize));
        let Some((word, rest)) = word else {
            return vec![];
        };
        words.push(word.to_vec());
        bytes = rest;
    }
    words
}

/// What is there between two questions.
struct Desk {
    /// Until it is connected.
    server: Option<Server>,
    signatures: UnboundedReceiver<Vec<u8>>,
    session: Option<Session>,
    held: Option<Held>,
}

/// A question that was not answered: what failed, or that it was none.
enum No {
    Failed(Fail),
    Misuse(&'static str),
}

impl From<Fail> for No {
    fn from(why: Fail) -> No {
        No::Failed(why)
    }
}

fn answer(words: &[&[u8]]) -> Words {
    words.iter().map(|word| word.to_vec()).collect()
}

fn text(word: &[u8]) -> Result<&str, No> {
    std::str::from_utf8(word).map_err(|_| No::Misuse("a word is not in UTF-8"))
}

fn number<T: std::str::FromStr>(word: &[u8]) -> Result<T, No> {
    text(word)?
        .parse()
        .map_err(|_| No::Misuse("a word is no number"))
}

/// A commit's name; nothing where there is none.
fn name(commit: Option<Id>) -> String {
    commit.map(|commit| commit.to_string()).unwrap_or_default()
}

fn limit(word: &[u8], else_: usize) -> Result<usize, No> {
    if word.is_empty() {
        Ok(else_)
    } else {
        number(word)
    }
}

impl Desk {
    async fn serve(mut self, mut questions: UnboundedReceiver<Words>) {
        while let Some(question) = questions.recv().await {
            let said = match self.one(&question).await {
                Ok(said) => said,
                Err(No::Misuse(why)) => answer(&[b"misuse", why.as_bytes()]),
                Err(No::Failed(why)) => failed(why),
            };
            let said: Vec<u8> = said
                .iter()
                .flat_map(|word| [&(word.len() as u32).to_le_bytes(), &word[..]].concat())
                .collect();
            unsafe { host::answer(said.as_ptr(), said.len()) };
        }
    }

    async fn one(&mut self, question: &Words) -> Result<Words, No> {
        let words: Vec<&[u8]> = question.iter().map(|word| &word[..]).collect();
        let session = || self.session.as_ref().ok_or(No::Misuse("not connected"));
        match words[..] {
            [b"connect", user, public, accepted] => {
                let public = public
                    .try_into()
                    .map_err(|_| No::Misuse("a public key has 32 bytes"))?;
                let (user, accepted) = (text(user)?, text(accepted)?);
                let server = self
                    .server
                    .take()
                    .ok_or(No::Misuse("one connection to a module"))?;
                let mut key = HostKey {
                    public,
                    signed: &mut self.signatures,
                };
                self.session =
                    Some(Session::connect(server, user, &mut key, Some(accepted)).await?);
                Ok(answer(&[b"connected"]))
            }
            [b"tip", repository, branch, file] => {
                let place = Place::new(text(repository)?, text(branch)?, text(file)?)?;
                let tip = tip(session()?, &place).await?;
                Ok(answer(&[b"tip", name(tip).as_bytes()]))
            }
            [b"fetch", repository, branch, file, of_file, of_all] => {
                let place = Place::new(text(repository)?, text(branch)?, text(file)?)?;
                let usual = Limits::default();
                let limits = Limits {
                    file: limit(of_file, usual.file)?,
                    all: limit(of_all, usual.all)?,
                };
                let session = session()?;
                let fetched = fetch(session, &place, self.held.take(), limits).await?;
                let held = self.held.insert(fetched);
                let there: &[u8] = if held.file().is_some() {
                    b"file"
                } else {
                    b"none"
                };
                Ok(answer(&[
                    b"fetched",
                    name(held.commit()).as_bytes(),
                    there,
                    held.file().unwrap_or_default(),
                ]))
            }
            [b"push", file, name_, address, message, when] => {
                let author = Author::new(text(name_)?, text(address)?)?;
                let change = Change {
                    file,
                    author: &author,
                    message: text(message)?,
                    when: number(when)?,
                };
                let session = session()?;
                let held = self
                    .held
                    .as_mut()
                    .ok_or(No::Misuse("nothing was fetched"))?;
                Ok(match push(session, held, &change).await? {
                    Pushed::Done(commit) => answer(&[b"done", name(Some(commit)).as_bytes()]),
                    Pushed::Same => answer(&[b"same"]),
                    Pushed::MovedOn { now } => answer(&[b"movedOn", name(now).as_bytes()]),
                    Pushed::Refused { why, words } => {
                        answer(&[b"refused", why.as_bytes(), words.as_bytes()])
                    }
                })
            }
            [b"close"] => {
                if let Some(session) = self.session.take() {
                    session.close().await;
                }
                Ok(answer(&[b"closed"]))
            }
            _ => Err(No::Misuse("no such question")),
        }
    }
}

fn failed(why: Fail) -> Words {
    let said: Vec<String> = match why {
        Fail::HostKey { seen } => vec!["hostKey".into(), seen],
        Fail::NotLetIn { said } => vec!["notLetIn".into(), said],
        Fail::Sign(why) => vec!["sign".into(), why],
        Fail::Connection(why) => vec!["connection".into(), why],
        Fail::Ended { said, exit } => vec![
            "ended".into(),
            said,
            exit.map(|exit| exit.to_string()).unwrap_or_default(),
        ],
        Fail::NoBranch(name) => vec!["noBranch".into(), name],
        Fail::NotAFile(path) => vec!["notAFile".into(), path],
        Fail::Submodule(path) => vec!["submodule".into(), path],
        Fail::TooLarge { what, limit } => vec!["tooLarge".into(), what, limit.to_string()],
        Fail::Name { what, name } => vec!["name".into(), what.into(), name],
        Fail::Git(why) => vec!["git".into(), why],
        Fail::Unsure { commit } => vec!["unsure".into(), commit.to_string()],
    };
    said.into_iter().map(String::into_bytes).collect()
}
