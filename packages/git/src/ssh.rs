//! SSH: one connection over the caller's stream, and the commands that run over there.
use crate::Fail;
use russh::keys::agent::AgentIdentity;
use russh::keys::ssh_key::public::Ed25519PublicKey;
use russh::keys::{HashAlg, PublicKey, PublicKeyOrCertificate};
use russh::{ChannelMsg, client};
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncRead, AsyncWrite};

/// Signs with the Ed25519 key of the one who connects. (`Send`, as russh asks for it.)
pub trait Key: Send {
    fn public(&self) -> [u8; 32];
    /// The signature, 64 bytes, or why there is none.
    fn sign(&mut self, data: Vec<u8>) -> impl Future<Output = Result<Vec<u8>, String>> + Send;
}

impl From<russh::Error> for Fail {
    fn from(why: russh::Error) -> Fail {
        Fail::Connection(why.to_string())
    }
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
    seen: Arc<Mutex<Option<String>>>,
}

impl client::Handler for Host {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        key: &PublicKeyOrCertificate,
    ) -> Result<bool, russh::Error> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = key else {
            return Ok(false);
        };
        let print = key.fingerprint(HashAlg::Sha256).to_string();
        let same = self.accepted.as_ref() == Some(&print);
        *self.seen.lock().expect("nobody fails with it") = Some(print);
        Ok(same)
    }
}

/// A connection the server let us in on.
pub struct Session {
    handle: client::Handle<Host>,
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
        let seen = Arc::new(Mutex::new(None));
        let host = Host {
            accepted: accepted.map(String::from),
            seen: seen.clone(),
        };
        let connected =
            client::connect_stream(Arc::new(client::Config::default()), stream, host).await;
        let mut handle = connected.map_err(|why| {
            match (why, seen.lock().expect("nobody fails with it").take()) {
                (russh::Error::UnknownKey, Some(seen)) => Fail::HostKey { seen },
                (why, _) => why.into(),
            }
        })?;
        let public = PublicKey::from(Ed25519PublicKey(key.public()));
        match handle
            .authenticate_publickey_with(user, public, None, &mut Signing(key))
            .await
        {
            Ok(answer) if answer.success() => Ok(Session { handle }),
            Ok(_) => Err(Fail::NotLetIn),
            Err(NotSigned(why)) => Err(why),
        }
    }

    pub async fn close(self) {
        let _ = self
            .handle
            .disconnect(russh::Disconnect::ByApplication, "", "")
            .await;
    }

    pub(crate) async fn run(&self, command: &str) -> Result<Running, Fail> {
        let channel = self.handle.channel_open_session().await?;
        channel.exec(true, command).await?;
        Ok(Running {
            channel,
            came: vec![],
            at: 0,
            said: vec![],
            exit: None,
            ended: false,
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

/// A command that runs over there.
pub(crate) struct Running {
    channel: russh::Channel<client::Msg>,
    came: Vec<u8>,
    at: usize,
    said: Vec<u8>,
    exit: Option<u32>,
    ended: bool,
}

impl Running {
    pub async fn write(&mut self, data: Vec<u8>) -> Result<(), Fail> {
        Ok(self.channel.data_bytes(data).await?)
    }

    /// Nothing more comes from here.
    pub async fn eof(&mut self) -> Result<(), Fail> {
        Ok(self.channel.eof().await?)
    }

    /// Waits for more of its output; false when it has ended.
    async fn more(&mut self) -> bool {
        while !self.ended {
            match self.channel.wait().await {
                Some(ChannelMsg::Data { data }) => {
                    self.came.extend_from_slice(&data);
                    return true;
                }
                Some(ChannelMsg::ExtendedData { data, .. }) => hear(&mut self.said, &data),
                Some(ChannelMsg::ExitStatus { exit_status }) => self.exit = Some(exit_status),
                Some(ChannelMsg::Failure) | None => self.ended = true,
                // The end of its output comes before its exit: until the channel closes there may be more.
                _ => {}
            }
        }
        false
    }

    pub async fn take(&mut self, len: usize) -> Result<Vec<u8>, Fail> {
        while self.came.len() - self.at < len {
            if !self.more().await {
                return Err(Fail::Ended {
                    said: heard(&self.said),
                    exit: self.exit,
                });
            }
        }
        let taken = self.came[self.at..][..len].to_vec();
        self.at += len;
        if self.at == self.came.len() || self.at > 1 << 20 {
            self.came.drain(..self.at);
            self.at = 0;
        }
        Ok(taken)
    }

    /// Until it has ended; what it still says is of no use.
    pub async fn end(&mut self) {
        while self.more().await {
            self.came.clear();
        }
        self.at = 0;
    }
}

#[cfg(test)]
mod tests;
