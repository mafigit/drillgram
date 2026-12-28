//! SSH: one connection over the caller's stream.
use crate::Fail;
use tokio::io::{AsyncRead, AsyncWrite};

/// Signs with the Ed25519 key of the one who connects. (`Send`, as russh asks for it.)
pub trait Key: Send {
    fn public(&self) -> [u8; 32];
    /// The signature, 64 bytes, or why there is none.
    fn sign(&mut self, data: Vec<u8>) -> impl Future<Output = Result<Vec<u8>, String>> + Send;
}

/// A connection the server let us in on.
pub struct Session {}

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
        let _ = (stream, user, key, accepted);
        todo!()
    }

    pub async fn close(self) {
        todo!()
    }
}
