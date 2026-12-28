//! The host's key when the keys are exchanged again.
use super::*;
use crate::support::{MINE, Midway, Server, key};
use russh::client::RekeyServerKey;

/// russh's server cannot change its key within a connection. So here what was accepted changes after the
/// first exchange: to the second one the key it shows is another than that.
struct Changing(Host);

impl client::Handler for Changing {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        key: &PublicKeyOrCertificate,
    ) -> Result<bool, russh::Error> {
        let good = self.0.check_server_key(key).await;
        self.0.accepted = Some("SHA256:another".into());
        good
    }

    async fn check_server_key_rekey(
        &mut self,
        key: RekeyServerKey<'_>,
    ) -> Result<bool, russh::Error> {
        self.0.check_server_key_rekey(key).await
    }
}

#[tokio::test]
async fn holds_the_hosts_key_against_the_accepted_one_every_time() {
    let mut server = Server::new();
    server.setup = |config| config.limits.rekey_write_limit = 1_000;
    let host = Host {
        accepted: Some(server.fingerprint()),
        told: Default::default(),
    };
    let config = Arc::new(client::Config::default());
    let mut handle = client::connect_stream(config, server.stream(), Changing(host))
        .await
        .unwrap();
    let mut mine = key(MINE);
    let public = PublicKey::from(Ed25519PublicKey(mine.public()));
    // By the third command at the latest the server has written enough to exchange them again.
    let refused = async {
        let _ = handle
            .authenticate_publickey_with("git", public, None, &mut Signing(&mut mine))
            .await;
        for _ in 0..50 {
            let Ok(mut channel) = handle.channel_open_session().await else {
                return true;
            };
            if channel.exec(true, "printf '%3000s'").await.is_err() {
                return true;
            }
            while channel.wait().await.is_some() {}
        }
        false
    };
    assert!(refused.await, "the connection goes on");
}

#[tokio::test]
async fn stops_writing_to_a_command_that_only_talks() {
    let mut server = Server::new();
    // russh does not read while it writes, on either side: with less than it may send both would wait.
    server.on_its_way = 8 << 20;
    // Nor does it let the client send all: however late the talk begins, only that ends the write.
    server.midway(usize::MAX, Midway::Close(vec![]));
    let session = server.session().await;
    let mut running = session.run("sleep 0.5; yes").await.unwrap();
    let limit = std::time::Duration::from_secs(20);
    let writing = running.write(vec![0; 4_000_000]);
    tokio::time::timeout(limit, writing).await.expect("an end");
    let came = running.out.waits();
    // What came at once is one piece: as much as the server may send before it is let send more.
    assert!(came > AHEAD && came < AHEAD + (2 << 20), "{came}");
    running.close().await;
}
