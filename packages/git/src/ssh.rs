//! SSH: one connection over the caller's stream, and the commands that run over there.
use crate::Fail;
use russh::client::{AuthResult, DisconnectReason, RekeyServerKey};
use russh::keys::agent::AgentIdentity;
use russh::keys::ssh_key::public::Ed25519PublicKey;
use russh::keys::{HashAlg, PublicKey, PublicKeyOrCertificate};
use russh::{ChannelMsg, ChannelReadHalf, ChannelWriteHalf, Disconnect, client};
use std::pin::{Pin, pin};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};

/// Signs with the Ed25519 key of the one who connects. (`Send`, as russh asks for it.)
pub trait Key: Send {
    fn public(&self) -> [u8; 32];
    /// The signature, 64 bytes, or why there is none.
    fn sign(&mut self, data: Vec<u8>) -> impl Future<Output = Result<Vec<u8>, String>> + Send;
}

/// russh's side of `Key`.
struct Signing<'a, K: Key>(&'a mut K);

struct NotSigned(Fail);

impl From<russh::SendError> for NotSigned {
    fn from(_: russh::SendError) -> NotSigned {
        NotSigned(Fail::Connection("it went while the key signed".into()))
    }
}

fn string(to: &mut Vec<u8>, bytes: &[u8]) {
    to.extend((bytes.len() as u32).to_be_bytes());
    to.extend(bytes);
}

impl<K: Key> russh::Signer for Signing<'_, K> {
    type Error = NotSigned;

    async fn auth_sign(
        &mut self,
        _: &AgentIdentity,
        _: Option<HashAlg>,
        mut data: Vec<u8>,
    ) -> Result<Vec<u8>, NotSigned> {
        let signature = self
            .0
            .sign(data.clone())
            .await
            .map_err(|why| NotSigned(Fail::Sign(why)))?;
        if signature.len() != 64 {
            return Err(NotSigned(Fail::Sign(format!(
                "a signature of {} bytes",
                signature.len()
            ))));
        }
        // What russh wants back: what it gave, and after it the signature with the name of its kind.
        let mut named = vec![];
        string(&mut named, b"ssh-ed25519");
        string(&mut named, &signature);
        string(&mut data, &named);
        Ok(data)
    }
}

/// Holds the key the server shows against the one accepted.
struct Host {
    accepted: Option<String>,
    told: Arc<Mutex<Told>>,
}

/// What it tells whoever connects.
#[derive(Default)]
struct Told {
    /// The fingerprint of the key the server showed.
    print: Option<String>,
    /// The server let us not in and ended the connection, or named no other way, where russh ends it.
    refused: bool,
    /// What the server said as it ended the connection, and its reason.
    words: String,
    reason: Option<Disconnect>,
}

impl Told {
    /// Why the connection is over. `why`: what is known of it where the server did not say.
    fn over(&self, why: String) -> Fail {
        Fail::Connection(match &self.reason {
            Some(reason) => format!("the server ended it: {} ({reason:?})", self.words),
            None => why,
        })
    }
}

/// The caller's stream. Where its end cannot be told to the server any more, nothing is lost, but russh would
/// go without saying why the connection ended.
struct Stream<S>(S);

impl<S: AsyncRead + Unpin> AsyncRead for Stream<S> {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        to: &mut ReadBuf<'_>,
    ) -> Poll<std::io::Result<()>> {
        Pin::new(&mut self.0).poll_read(cx, to)
    }
}

impl<S: AsyncWrite + Unpin> AsyncWrite for Stream<S> {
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
    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Pin::new(&mut self.0).poll_shutdown(cx).map(|_| Ok(()))
    }
}

impl Host {
    fn is_accepted(&self, key: &PublicKeyOrCertificate) -> bool {
        let PublicKeyOrCertificate::PublicKey { key, .. } = key else {
            return false;
        };
        let print = key.fingerprint(HashAlg::Sha256).to_string();
        let same = self.accepted.as_ref() == Some(&print);
        self.told.lock().expect("nobody fails with it").print = Some(print);
        same
    }
}

impl client::Handler for Host {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        key: &PublicKeyOrCertificate,
    ) -> Result<bool, russh::Error> {
        Ok(self.is_accepted(key))
    }

    /// The keys are exchanged again within a connection: the host's stays the accepted one.
    async fn check_server_key_rekey(
        &mut self,
        key: RekeyServerKey<'_>,
    ) -> Result<bool, russh::Error> {
        Ok(self.is_accepted(key.presented))
    }

    async fn disconnected(
        &mut self,
        why: DisconnectReason<russh::Error>,
    ) -> Result<(), russh::Error> {
        let mut told = self.told.lock().expect("nobody fails with it");
        match why {
            DisconnectReason::Error(russh::Error::NoAuthMethod) => told.refused = true,
            DisconnectReason::ReceivedDisconnect(why) => {
                told.refused = matches!(
                    why.reason_code,
                    Disconnect::NoMoreAuthMethodsAvailable | Disconnect::IllegalUserName
                );
                let mut words = vec![];
                hear(&mut words, why.message.as_bytes());
                told.words = heard(&words);
                told.reason = Some(why.reason_code);
            }
            _ => {}
        }
        Ok(())
    }
}

/// A connection the server let us in on.
pub struct Session {
    handle: client::Handle<Host>,
    told: Arc<Mutex<Told>>,
}

impl Session {
    /// `accepted`: the fingerprint of the host key a person said yes to, "SHA256:…". Natively within a
    /// tokio runtime, in which the connection then runs.
    pub async fn connect<S, K>(
        stream: S,
        user: &str,
        key: &mut K,
        accepted: Option<&str>,
    ) -> Result<Session, Fail>
    where
        S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
        K: Key,
    {
        let told = Arc::new(Mutex::new(Told::default()));
        let host = Host {
            accepted: accepted.map(String::from),
            told: told.clone(),
        };
        let connected =
            client::connect_stream(Arc::new(client::Config::default()), Stream(stream), host).await;
        let mut handle = connected.map_err(|why| {
            let mut told = told.lock().expect("nobody fails with it");
            match (why, told.print.take()) {
                (russh::Error::UnknownKey, Some(seen)) => Fail::HostKey { seen },
                (why, _) => told.over(why.to_string()),
            }
        })?;
        let public = PublicKey::from(Ed25519PublicKey(key.public()));
        let over = match handle
            .authenticate_publickey_with(user, public, None, &mut Signing(key))
            .await
        {
            Ok(AuthResult::Success) => return Ok(Session { handle, told }),
            // Without another way in named, russh ends the connection itself. It says the same when the
            // connection went before there was an answer: why it ended tells the two apart.
            Ok(AuthResult::Failure {
                remaining_methods, ..
            }) if remaining_methods.is_empty() => "it went while it signed in".into(),
            Ok(_) => {
                return Err(Fail::NotLetIn {
                    said: String::new(),
                });
            }
            Err(NotSigned(Fail::Connection(why))) => why,
            Err(NotSigned(why)) => return Err(why),
        };
        let _ = handle.await;
        let told = told.lock().expect("nobody fails with it");
        Err(match told.refused {
            true => Fail::NotLetIn {
                said: told.words.clone(),
            },
            false => told.over(over),
        })
    }

    pub async fn close(self) {
        let _ = self
            .handle
            .disconnect(russh::Disconnect::ByApplication, "", "")
            .await;
    }

    pub(crate) async fn run(&self, command: &str) -> Result<Running<'_>, Fail> {
        let over = |why: russh::Error| {
            let told = self.told.lock().expect("nobody fails with it");
            told.over(why.to_string())
        };
        let channel = self.handle.channel_open_session().await.map_err(over)?;
        channel.exec(true, command).await.map_err(over)?;
        let (from, to) = channel.split();
        Ok(Running {
            session: self,
            from,
            to,
            out: Out::default(),
            silent: false,
        })
    }
}

/// How much of what a server says to a person is kept.
pub(crate) const WORDS: usize = 16 << 10;

/// Adds to the server's words what of it there is room for.
pub(crate) fn hear(words: &mut Vec<u8>, more: &[u8]) {
    words.extend(&more[..more.len().min(WORDS.saturating_sub(words.len()))]);
}

/// The server's words, as a person reads them.
pub(crate) fn heard(words: &[u8]) -> String {
    String::from_utf8_lossy(words).trim().to_string()
}

/// How much of a command's output is let come while something is still written to it.
const AHEAD: usize = 1 << 20;

/// A command that runs over there. Whoever is done with it closes it, whatever came of it: of one only
/// dropped, the server still sends all it has.
pub(crate) struct Running<'a> {
    session: &'a Session,
    from: ChannelReadHalf,
    to: ChannelWriteHalf<client::Msg>,
    out: Out,
    /// Our end was told.
    silent: bool,
}

/// What came from it.
#[derive(Default)]
struct Out {
    came: Vec<u8>,
    at: usize,
    said: Vec<u8>,
    exit: Option<u32>,
    /// Its output is at an end; how it went may still come.
    done: bool,
    ended: bool,
}

impl Out {
    fn hear(&mut self, told: Option<ChannelMsg>) {
        match told {
            Some(ChannelMsg::Data { data }) => self.came.extend_from_slice(&data),
            Some(ChannelMsg::ExtendedData { data, .. }) => hear(&mut self.said, &data),
            Some(ChannelMsg::ExitStatus { exit_status }) => self.exit = Some(exit_status),
            Some(ChannelMsg::Eof) => self.done = true,
            Some(ChannelMsg::Failure) | None => self.ended = true,
            _ => {}
        }
    }

    fn waits(&self) -> usize {
        self.came.len() - self.at
    }
}

impl Running<'_> {
    /// Writes, for as long as the command listens. Where it ends first, or the connection does, nothing says
    /// so here: what comes from it, or that nothing does, tells more.
    pub async fn write(&mut self, data: Vec<u8>) {
        let (from, out) = (&mut self.from, &mut self.out);
        let mut writing = pin!(self.to.data_bytes(data));
        // The write alone would wait for ever for the server to let it send more, once that is gone.
        while !out.done && !out.ended {
            tokio::select! {
                biased;
                _ = &mut writing => return,
                told = from.wait() => out.hear(told),
            }
            // An answer to what it has not read yet, and without an end.
            out.ended |= out.waits() > AHEAD;
        }
    }

    /// Waits for more of its output; false when it has ended.
    async fn more(&mut self) -> bool {
        let before = self.out.came.len();
        while !self.out.ended {
            // It may wait for our end in turn before it says how it went.
            if self.out.done {
                self.eof().await;
            }
            self.out.hear(self.from.wait().await);
            if self.out.came.len() > before {
                return true;
            }
        }
        false
    }

    async fn eof(&mut self) {
        if !std::mem::replace(&mut self.silent, true) {
            let _ = self.to.eof().await;
        }
    }

    pub async fn take(&mut self, len: usize) -> Result<Vec<u8>, Fail> {
        while self.out.waits() < len {
            if !self.more().await {
                return Err(self.why_ended());
            }
        }
        let out = &mut self.out;
        let taken = out.came[out.at..][..len].to_vec();
        out.at += len;
        if out.at == out.came.len() || out.at > 1 << 20 {
            out.came.drain(..out.at);
            out.at = 0;
        }
        Ok(taken)
    }

    fn why_ended(&self) -> Fail {
        match self.out.exit {
            None if self.session.handle.is_closed() => {
                let told = self.session.told.lock().expect("nobody fails with it");
                told.over("it went before the answer was whole".into())
            }
            exit => Fail::Ended {
                said: heard(&self.out.said),
                exit,
            },
        }
    }

    /// Nothing more goes there, and nothing more is wanted. It does not wait for the server to agree.
    pub async fn close(mut self) {
        self.eof().await;
        let _ = self.to.close().await;
    }
}

#[cfg(test)]
mod tests;
