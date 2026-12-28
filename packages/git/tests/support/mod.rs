//! A git server inside the test: russh's server on a stream in memory, and behind it git itself, on
//! repositories in a folder of the test's own. No socket, no network, no account of the machine.
#![allow(dead_code)]
use drillgram_git::{Fail, Id, Key, Session};
use ed25519_dalek::{Signer, SigningKey};
use russh::keys::ssh_key::private::{Ed25519Keypair, KeypairData};
use russh::keys::{HashAlg, PrivateKey, PublicKey};
use russh::server::{self, Auth, Msg};
use russh::{Channel, ChannelId};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, DuplexStream, ReadBuf};
use tokio::sync::mpsc;

/// A key made up for the tests: whoever holds it signs with it.
pub struct TestKey {
    key: SigningKey,
    pub asked: usize,
    pub signs: bool,
    pub length: usize,
}

pub fn key(seed: u8) -> TestKey {
    TestKey {
        key: SigningKey::from_bytes(&[seed; 32]),
        asked: 0,
        signs: true,
        length: 64,
    }
}

impl Key for TestKey {
    fn public(&self) -> [u8; 32] {
        self.key.verifying_key().to_bytes()
    }
    async fn sign(&mut self, data: Vec<u8>) -> Result<Vec<u8>, String> {
        self.asked += 1;
        match self.signs {
            true => Ok(self.key.sign(&data).to_bytes()[..self.length].to_vec()),
            false => Err("the key is locked".into()),
        }
    }
}

fn pair(seed: u8) -> PrivateKey {
    PrivateKey::new(
        KeypairData::from(Ed25519Keypair::from_seed(&[seed; 32])),
        "",
    )
    .unwrap()
}

type Between = Box<dyn FnOnce() + Send>;

/// Whether the server says how a push went.
#[derive(Clone, Copy, Default, PartialEq)]
pub enum Silent {
    #[default]
    No,
    /// It ends the command without a word.
    Command,
    /// It ends the connection.
    Connection,
}

/// What the server does in the middle of a push, once it has read so many bytes of it.
#[derive(Clone)]
pub enum Midway {
    /// Closes the command, having said this.
    Close(Vec<u8>),
    /// Says this and that it says nothing more, and reads no further. It closes when the client has ended.
    Eof(Vec<u8>),
}

/// What the server does besides git's own.
#[derive(Default)]
struct Odd {
    /// Runs once, when the client's part of a push arrives: after it was told where the branch is.
    between: Option<Between>,
    silent: Silent,
    midway: Option<(usize, Midway)>,
    /// In place of git: these bytes, whatever is asked.
    says: Option<Vec<u8>>,
}

pub struct Server {
    pub root: PathBuf,
    host: PrivateKey,
    odd: Arc<Mutex<Odd>>,
    commands: Arc<Mutex<Vec<String>>>,
    sent: Arc<AtomicUsize>,
    /// Changes how the server is set up, for connections from here on.
    pub setup: fn(&mut server::Config),
    /// How much is on its way at most, each way.
    pub on_its_way: usize,
    /// Ends every connection with this reason and these words as soon as the keys are exchanged.
    pub hangs_up: Option<(u32, &'static str)>,
}

const HOST: u8 = 7;
/// The seed of the key the server lets in.
pub const MINE: u8 = 1;

impl Server {
    pub fn new() -> Server {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let name = format!(
            "drillgram-git-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        );
        let root = std::env::temp_dir().join(name);
        std::fs::create_dir_all(&root).unwrap();
        Server {
            root,
            host: pair(HOST),
            odd: Default::default(),
            commands: Default::default(),
            sent: Default::default(),
            setup: |_| {},
            on_its_way: 64 << 10,
            hangs_up: None,
        }
    }

    pub fn fingerprint(&self) -> String {
        self.host
            .public_key()
            .fingerprint(HashAlg::Sha256)
            .to_string()
    }

    /// The other end of a connection to it. Within a tokio runtime.
    pub fn stream(&self) -> DuplexStream {
        let (here, there) = tokio::io::duplex(self.on_its_way);
        let mut config = server::Config::default();
        config.keys = vec![self.host.clone()];
        config.auth_rejection_time = Default::default();
        (self.setup)(&mut config);
        let on = Connection {
            root: self.root.clone(),
            odd: self.odd.clone(),
            commands: self.commands.clone(),
            sent: self.sent.clone(),
            running: HashMap::new(),
            read: 0,
            unread: vec![],
        };
        let hangs_up = self.hangs_up;
        tokio::spawn(async move {
            if let Ok(session) = server::run_stream(Arc::new(config), there, on).await {
                if let Some((reason, words)) = hangs_up {
                    let reason = reason.try_into().unwrap();
                    let words = words.to_string();
                    let _ = session
                        .handle()
                        .disconnect(reason, words, String::new())
                        .await;
                }
                let _ = session.await;
            }
        });
        here
    }

    /// As `stream`, through something that counts the server's bytes and closes both ways: once so many came
    /// from the server, or once so many went to it and what the client still sent was lost.
    pub fn relayed(&self, up: usize, down: usize) -> (DuplexStream, Arc<AtomicUsize>) {
        let (here, there) = tokio::io::duplex(64 << 10);
        let (mut from_client, mut to_client) = tokio::io::split(there);
        let (mut from_server, mut to_server) = tokio::io::split(self.stream());
        let came = Arc::new(AtomicUsize::new(0));
        let count = came.clone();
        tokio::spawn(async move {
            let upwards = async {
                let mut left = up;
                let mut buffer = vec![0; 16 << 10];
                while left > 0 {
                    let most = left.min(buffer.len());
                    let Ok(n @ 1..) = from_client.read(&mut buffer[..most]).await else {
                        return;
                    };
                    if to_server.write_all(&buffer[..n]).await.is_err() {
                        return;
                    }
                    left -= n;
                }
                // The client sends as much as it was let: only then the connection ends.
                let quiet = std::time::Duration::from_millis(200);
                while let Ok(Ok(1..)) =
                    tokio::time::timeout(quiet, from_client.read(&mut buffer)).await
                {
                }
            };
            let downwards = async {
                let mut left = down;
                let mut buffer = vec![0; 16 << 10];
                while left > 0 {
                    let most = left.min(buffer.len());
                    let Ok(n @ 1..) = from_server.read(&mut buffer[..most]).await else {
                        return;
                    };
                    count.fetch_add(n, Ordering::SeqCst);
                    if to_client.write_all(&buffer[..n]).await.is_err() {
                        return;
                    }
                    left -= n;
                }
            };
            tokio::select! { () = upwards => {}, () = downwards => {} }
        });
        (here, came)
    }

    pub async fn over(&self, stream: DuplexStream) -> Result<Session, Fail> {
        Session::connect(stream, "git", &mut key(MINE), Some(&self.fingerprint())).await
    }

    pub fn midway(&self, after: usize, does: Midway) {
        self.odd.lock().unwrap().midway = Some((after, does));
    }

    pub async fn session(&self) -> Session {
        Session::connect(
            self.stream(),
            "git",
            &mut key(MINE),
            Some(&self.fingerprint()),
        )
        .await
        .unwrap()
    }

    pub async fn connect(
        &self,
        key: &mut TestKey,
        accepted: Option<&str>,
    ) -> Result<Session, Fail> {
        Session::connect(self.stream(), "git", key, accepted).await
    }

    pub fn between(&self, does: impl FnOnce() + Send + 'static) {
        self.odd.lock().unwrap().between = Some(Box::new(does));
    }

    pub fn go_silent(&self, silent: Silent) {
        self.odd.lock().unwrap().silent = silent;
    }

    pub fn say(&self, bytes: impl Into<Vec<u8>>) {
        self.odd.lock().unwrap().says = Some(bytes.into());
    }

    /// git answers again.
    pub fn say_nothing_of_its_own(&self) {
        self.odd.lock().unwrap().says = None;
    }

    /// The commands asked for so far.
    pub fn commands(&self) -> Vec<String> {
        self.commands.lock().unwrap().clone()
    }

    /// The bytes git answered with since the last call.
    pub fn sent(&self) -> usize {
        self.sent.swap(0, Ordering::SeqCst)
    }

    /// An empty repository, and a folder beside it with a copy to work in.
    pub fn repository(&self, name: &str) -> Repository {
        let bare = self.root.join(name);
        let work = self.root.join(format!("{name}-work"));
        git(
            &self.root,
            &["init", "-q", "--bare", "-b", "main", bare.to_str().unwrap()],
        );
        git(
            &self.root,
            &["init", "-q", "-b", "main", work.to_str().unwrap()],
        );
        git(&work, &["remote", "add", "origin", bare.to_str().unwrap()]);
        Repository { bare, work }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn environment() -> [(&'static str, &'static str); 9] {
    [
        ("GIT_CONFIG_GLOBAL", "/dev/null"),
        ("GIT_CONFIG_NOSYSTEM", "1"),
        ("GIT_AUTHOR_NAME", "Somebody"),
        ("GIT_AUTHOR_EMAIL", "somebody@example.invalid"),
        ("GIT_COMMITTER_NAME", "Somebody"),
        ("GIT_COMMITTER_EMAIL", "somebody@example.invalid"),
        ("GIT_AUTHOR_DATE", "1800000000 +0100"),
        ("GIT_COMMITTER_DATE", "1800000000 +0100"),
        ("LC_ALL", "C"),
    ]
}

/// git itself, which has to be there: what it says, without the last line's end.
pub fn git(at: &Path, words: &[&str]) -> String {
    let done = std::process::Command::new("git")
        .args(words)
        .current_dir(at)
        .envs(environment())
        .output()
        .expect("git");
    let said = String::from_utf8_lossy(&done.stderr);
    assert!(done.status.success(), "git {words:?}: {said}");
    String::from_utf8_lossy(&done.stdout).trim_end().to_string()
}

#[derive(Clone)]
pub struct Repository {
    pub bare: PathBuf,
    pub work: PathBuf,
}

impl Repository {
    /// Somebody's commit with these files, pushed.
    pub fn commit(&self, files: &[(&str, &[u8])]) -> String {
        for (path, bytes) in files {
            let path = self.work.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, bytes).unwrap();
        }
        self.commit_all()
    }

    /// Whatever the copy to work in holds.
    pub fn commit_all(&self) -> String {
        git(&self.work, &["add", "-A"]);
        git(&self.work, &["commit", "-qm", "Somebody's"]);
        git(
            &self.work,
            &["push", "-q", "--force", "origin", "HEAD:main"],
        );
        self.tip()
    }

    pub fn tip(&self) -> String {
        self.git(&["rev-parse", "main"])
    }

    pub fn git(&self, words: &[&str]) -> String {
        git(&self.bare, words)
    }

    /// Mode, kind, id and path of every file.
    pub fn files(&self, commit: &str) -> Vec<String> {
        self.git(&["ls-tree", "-r", commit])
            .lines()
            .map(String::from)
            .collect()
    }

    /// git finds nothing wrong with any object.
    pub fn sound(&self) {
        let done = std::process::Command::new("git")
            .args(["fsck", "--full", "--strict", "--no-dangling"])
            .current_dir(&self.bare)
            .envs(environment())
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&done.stderr).into_owned()
            + &String::from_utf8_lossy(&done.stdout);
        let wrong: Vec<_> = said
            .lines()
            .filter(|line| !line.starts_with("notice:"))
            .collect();
        assert!(done.status.success() && wrong.is_empty(), "{said}");
    }

    pub fn hook(&self, name: &str, script: &str) {
        use std::os::unix::fs::PermissionsExt;
        let path = self.bare.join("hooks").join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
}

/// A stream whose end cannot be told to the other side, as a socket's that is gone already.
pub struct NoGoodbye(pub DuplexStream);

impl AsyncRead for NoGoodbye {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        to: &mut ReadBuf<'_>,
    ) -> Poll<std::io::Result<()>> {
        Pin::new(&mut self.0).poll_read(cx, to)
    }
}

impl AsyncWrite for NoGoodbye {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        data: &[u8],
    ) -> Poll<std::io::Result<usize>> {
        Pin::new(&mut self.0).poll_write(cx, data)
    }
    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Pin::new(&mut self.0).poll_flush(cx)
    }
    fn poll_shutdown(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Poll::Ready(Err(std::io::ErrorKind::NotConnected.into()))
    }
}

struct Connection {
    root: PathBuf,
    odd: Arc<Mutex<Odd>>,
    commands: Arc<Mutex<Vec<String>>>,
    sent: Arc<AtomicUsize>,
    running: HashMap<ChannelId, mpsc::UnboundedSender<Vec<u8>>>,
    /// The bytes of a push so far.
    read: usize,
    /// Channels nobody reads from: the client is not let send more than the first 2 MB.
    unread: Vec<Channel<Msg>>,
}

impl server::Handler for Connection {
    type Error = russh::Error;

    async fn auth_publickey(
        &mut self,
        user: &str,
        key: server::VerifiedPublicKey<'_>,
    ) -> Result<Auth, Self::Error> {
        let mine = pair(MINE);
        let mine: &PublicKey = mine.public_key();
        let same = key.public_key.key_data() == mine.key_data() && user == "git";
        Ok(if same { Auth::Accept } else { Auth::reject() })
    }

    async fn channel_open_session(
        &mut self,
        channel: Channel<Msg>,
        reply: server::ChannelOpenHandle,
        _: &mut server::Session,
    ) -> Result<(), Self::Error> {
        if self.odd.lock().unwrap().midway.is_some() {
            self.unread.push(channel);
        }
        reply.accept().await;
        Ok(())
    }

    async fn exec_request(
        &mut self,
        channel: ChannelId,
        command: &[u8],
        session: &mut server::Session,
    ) -> Result<(), Self::Error> {
        let command = String::from_utf8(command.to_vec()).unwrap();
        self.commands.lock().unwrap().push(command.clone());
        session.channel_success(channel)?;
        let handle = session.handle();
        let says = self.odd.lock().unwrap().says.clone();
        if let Some(says) = says {
            tokio::spawn(async move {
                let _ = handle.data(channel, says).await;
                let _ = handle.eof(channel).await;
                let _ = handle.close(channel).await;
            });
            return Ok(());
        }
        // As a login shell runs it, which takes the quotes apart.
        let mut child = tokio::process::Command::new("sh")
            .args(["-c", &command])
            .current_dir(&self.root)
            .envs(environment())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()?;
        let (to, mut from) = mpsc::unbounded_channel::<Vec<u8>>();
        self.running.insert(channel, to);
        let (mut stdin, mut stdout, mut stderr) = (
            child.stdin.take().unwrap(),
            child.stdout.take().unwrap(),
            child.stderr.take().unwrap(),
        );
        let (odd, push) = (self.odd.clone(), command.starts_with("git-receive-pack"));
        // Once anything came from the client, what git says is no longer where the branches are.
        let answers = Arc::new(AtomicBool::new(false));
        let asked = answers.clone();
        tokio::spawn(async move {
            while let Some(data) = from.recv().await {
                asked.store(true, Ordering::SeqCst);
                let between = if push {
                    odd.lock().unwrap().between.take()
                } else {
                    None
                };
                if let Some(between) = between {
                    tokio::task::spawn_blocking(between).await.unwrap();
                }
                if stdin.write_all(&data).await.is_err() {
                    break;
                }
            }
        });
        let (odd, sent) = (self.odd.clone(), self.sent.clone());
        tokio::spawn(async move {
            let mut buffer = vec![0; 32 << 10];
            while let Ok(n @ 1..) = stdout.read(&mut buffer).await {
                if push && answers.load(Ordering::SeqCst) && odd.lock().unwrap().midway.is_some() {
                    return;
                }
                let silent = odd.lock().unwrap().silent;
                if push && answers.load(Ordering::SeqCst) && silent != Silent::No {
                    let _ = child.wait().await;
                    let _ = match silent {
                        Silent::Connection => handle
                            .disconnect(
                                russh::Disconnect::ByApplication,
                                String::new(),
                                String::new(),
                            )
                            .await
                            .is_ok(),
                        _ => handle.close(channel).await.is_ok(),
                    };
                    return;
                }
                sent.fetch_add(n, Ordering::SeqCst);
                if handle.data(channel, buffer[..n].to_vec()).await.is_err() {
                    return;
                }
            }
            let mut said = Vec::new();
            let _ = stderr.read_to_end(&mut said).await;
            if !said.is_empty() {
                let _ = handle.extended_data(channel, 1, said).await;
            }
            let code = child
                .wait()
                .await
                .ok()
                .and_then(|status| status.code())
                .unwrap_or(255);
            let _ = handle.eof(channel).await;
            let _ = handle.exit_status_request(channel, code as u32).await;
            let _ = handle.close(channel).await;
        });
        Ok(())
    }

    async fn data(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        session: &mut server::Session,
    ) -> Result<(), Self::Error> {
        self.read += data.len();
        let midway = self.odd.lock().unwrap().midway.clone();
        if let Some((after, does)) = midway.filter(|(after, _)| self.read > *after) {
            // What git was given stays open: it has nothing to say about it.
            if self.read - data.len() <= after {
                match does {
                    Midway::Close(says) => {
                        session.data(channel, says)?;
                        session.close(channel)?;
                    }
                    Midway::Eof(says) => {
                        session.data(channel, says)?;
                        session.eof(channel)?;
                    }
                }
            }
            return Ok(());
        }
        if let Some(to) = self.running.get(&channel) {
            let _ = to.send(data.to_vec());
        }
        Ok(())
    }

    async fn channel_eof(
        &mut self,
        channel: ChannelId,
        session: &mut server::Session,
    ) -> Result<(), Self::Error> {
        self.running.remove(&channel);
        if matches!(self.odd.lock().unwrap().midway, Some((after, Midway::Eof(_))) if self.read > after)
        {
            session.close(channel)?;
        }
        Ok(())
    }
}

/// Numbers that look random and are the same on every run.
pub struct Numbers(pub u64);

impl Numbers {
    pub fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
}

pub fn id(hex: &str) -> Id {
    assert_eq!(hex.len(), 40, "{hex}");
    Id(std::array::from_fn(|i| {
        u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).unwrap()
    }))
}
