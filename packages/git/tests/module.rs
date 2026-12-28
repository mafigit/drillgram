//! The WebAssembly module (pkg/drillgram_git.wasm, bin/build), run by a host as small as one can be:
//! `cargo test --features module`. What fetch and push do is tests/sync.rs; here, that the module does it.
mod support;
use drillgram_git::Key;
use sha1::{Digest, Sha1};
use support::{MINE, Server, Silent, TestKey, key};
use tokio::io::{AsyncReadExt, AsyncWriteExt, DuplexStream, ReadHalf};
use tokio::sync::mpsc::{UnboundedSender, unbounded_channel};
use wasmi::{Caller, Engine, Extern, Instance, Linker, Module, Store};

#[derive(Default)]
struct Heard {
    out: Vec<Vec<u8>>,
    to_sign: Vec<Vec<u8>>,
    answers: Vec<Vec<Vec<u8>>>,
    clock: f64,
    random: u64,
}

struct Host {
    store: Store<Heard>,
    instance: Instance,
    from: ReadHalf<DuplexStream>,
    to: Option<UnboundedSender<Vec<u8>>>,
    key: TestKey,
}

fn bytes(caller: &Caller<'_, Heard>, at: i32, len: i32) -> Vec<u8> {
    let Some(Extern::Memory(memory)) = caller.get_export("memory") else {
        panic!("no memory")
    };
    memory.data(caller)[at as usize..][..len as usize].to_vec()
}

fn module() -> Vec<u8> {
    let at = concat!(env!("CARGO_MANIFEST_DIR"), "/pkg/drillgram_git.wasm");
    std::fs::read(at).unwrap_or_else(|why| panic!("{at}: {why}; bin/build makes it"))
}

fn words(words: &[&[u8]]) -> Vec<u8> {
    words
        .iter()
        .flat_map(|word| [&(word.len() as u32).to_le_bytes(), *word].concat())
        .collect()
}

fn apart(mut bytes: &[u8]) -> Vec<Vec<u8>> {
    let mut words = vec![];
    while let Some((len, rest)) = bytes.split_first_chunk::<4>() {
        let (word, rest) = rest.split_at(u32::from_le_bytes(*len) as usize);
        words.push(word.to_vec());
        bytes = rest;
    }
    words
}

impl Host {
    fn new(server: &Server) -> Host {
        let engine = Engine::default();
        let module = Module::new(&engine, module()).unwrap();
        let mut asked: Vec<String> = module
            .imports()
            .map(|import| format!("{}.{}", import.module(), import.name()))
            .collect();
        asked.sort();
        assert_eq!(
            asked,
            [
                "host.answer",
                "host.now",
                "host.random",
                "host.send",
                "host.sign"
            ]
        );
        let mut store = Store::new(
            &engine,
            Heard {
                random: 99,
                ..Default::default()
            },
        );
        let mut linker = Linker::new(&engine);
        linker
            .func_wrap(
                "host",
                "send",
                |mut host: Caller<'_, Heard>, at: i32, len: i32| {
                    let sent = bytes(&host, at, len);
                    host.data_mut().out.push(sent)
                },
            )
            .unwrap();
        linker
            .func_wrap(
                "host",
                "sign",
                |mut host: Caller<'_, Heard>, at: i32, len: i32| {
                    let data = bytes(&host, at, len);
                    host.data_mut().to_sign.push(data)
                },
            )
            .unwrap();
        linker
            .func_wrap(
                "host",
                "answer",
                |mut host: Caller<'_, Heard>, at: i32, len: i32| {
                    let said = apart(&bytes(&host, at, len));
                    host.data_mut().answers.push(said)
                },
            )
            .unwrap();
        linker
            .func_wrap("host", "now", |mut host: Caller<'_, Heard>| -> f64 {
                host.data_mut().clock += 1.0;
                host.data().clock
            })
            .unwrap();
        linker
            .func_wrap(
                "host",
                "random",
                |mut host: Caller<'_, Heard>, at: i32, len: i32| {
                    let mut numbers = support::Numbers(host.data().random);
                    let made: Vec<u8> = (0..len).map(|_| numbers.next() as u8).collect();
                    host.data_mut().random = numbers.0;
                    let Some(Extern::Memory(memory)) = host.get_export("memory") else {
                        panic!("no memory")
                    };
                    memory.write(&mut host, at as usize, &made).unwrap();
                },
            )
            .unwrap();
        let instance = linker.instantiate_and_start(&mut store, &module).unwrap();
        let (from, mut write) = tokio::io::split(server.stream());
        let (to, mut queue) = unbounded_channel::<Vec<u8>>();
        tokio::spawn(async move {
            while let Some(data) = queue.recv().await {
                if write.write_all(&data).await.is_err() {
                    return;
                }
            }
        });
        let mut host = Host {
            store,
            instance,
            from,
            to: Some(to),
            key: key(MINE),
        };
        host.call("start");
        host
    }

    fn call(&mut self, name: &str) {
        self.instance
            .get_typed_func::<(), ()>(&self.store, name)
            .unwrap()
            .call(&mut self.store, ())
            .unwrap();
    }

    fn give(&mut self, name: &str, bytes: &[u8]) {
        let at = self
            .instance
            .get_typed_func::<i32, i32>(&self.store, "room")
            .unwrap()
            .call(&mut self.store, bytes.len() as i32)
            .unwrap();
        let memory = self.instance.get_memory(&self.store, "memory").unwrap();
        memory.write(&mut self.store, at as usize, bytes).unwrap();
        self.instance
            .get_typed_func::<(i32, i32), ()>(&self.store, name)
            .unwrap()
            .call(&mut self.store, (at, bytes.len() as i32))
            .unwrap();
    }

    /// The answer, its words as text.
    async fn ask(&mut self, asked: &[&[u8]]) -> Vec<String> {
        self.give("ask", &words(asked));
        loop {
            self.call("poll");
            for data in std::mem::take(&mut self.store.data_mut().out) {
                let _ = self.to.as_ref().unwrap().send(data);
            }
            let to_sign = std::mem::take(&mut self.store.data_mut().to_sign);
            if !to_sign.is_empty() {
                for data in to_sign {
                    let signature = self.key.sign(data).await.unwrap_or_default();
                    self.give("signed", &signature);
                }
                continue;
            }
            if let Some(answer) = self.store.data_mut().answers.pop() {
                assert!(
                    self.store.data().answers.is_empty(),
                    "one answer to a question"
                );
                return answer
                    .into_iter()
                    .map(|word| String::from_utf8_lossy(&word).into_owned())
                    .collect();
            }
            let mut came = vec![0; 32 << 10];
            let n = self.from.read(&mut came).await.unwrap_or(0);
            self.give("incoming", &came[..n]);
        }
    }

    async fn connect(&mut self, accepted: &str) -> Vec<String> {
        let public = self.key.public();
        self.ask(&[b"connect", b"git", &public, accepted.as_bytes()])
            .await
    }

    async fn fetch(&mut self, repository: &str, file: &str) -> Vec<String> {
        self.ask(&[
            b"fetch",
            repository.as_bytes(),
            b"main",
            file.as_bytes(),
            b"",
            b"",
        ])
        .await
    }

    async fn push(&mut self, file: &str) -> Vec<String> {
        self.ask(&[
            b"push",
            file.as_bytes(),
            b"Ada Example",
            b"ada@example.invalid",
            b"Change",
            b"1800000060",
        ])
        .await
    }
}

#[tokio::test]
async fn fetches_pushes_and_is_told_what_came_in_between() {
    let server = Server::new();
    let repository = server.repository("some.git");
    let text = "{\"text\":\"ä\"}\n".repeat(20_000);
    let first = repository.commit(&[("docs/w.json", text.as_bytes()), ("b", b"b")]);
    let mut host = Host::new(&server);
    assert_eq!(host.connect(&server.fingerprint()).await, ["connected"]);
    assert_eq!(
        host.ask(&[b"tip", b"some.git", b"main", b"docs/w.json"])
            .await,
        ["tip", &first]
    );
    assert_eq!(
        host.fetch("some.git", "docs/w.json").await,
        ["fetched", &first, "file", &text]
    );
    assert_eq!(host.push(&text).await, ["same"]);
    let pushed = host.push("{}\n").await;
    assert_eq!(pushed, ["done", &repository.tip()]);
    assert_eq!(
        repository.git(&[
            "log",
            "-1",
            "--date=raw",
            "--format=%P|%an|%ae|%ad|%s",
            "main"
        ]),
        format!("{first}|Ada Example|ada@example.invalid|1800000060 +0000|Change")
    );

    git_pull(&repository);
    let theirs = repository.commit(&[("docs/w.json", b"theirs")]);
    assert_eq!(host.push("{\"a\":1}\n").await, ["movedOn", &theirs]);
    assert_eq!(
        host.fetch("some.git", "docs/w.json").await,
        ["fetched", &theirs, "file", "theirs"]
    );
    repository.hook("pre-receive", "echo Protected. >&2; exit 1");
    assert_eq!(
        host.push("{\"a\":1}\n").await,
        ["refused", "pre-receive hook declined", "Protected."]
    );
    assert_eq!(host.ask(&[b"close"]).await, ["closed"]);
    repository.sound();
}

fn git_pull(repository: &support::Repository) {
    support::git(&repository.work, &["pull", "-q", "origin", "main"]);
}

#[tokio::test]
async fn says_what_is_wrong_in_words_a_host_can_tell_apart() {
    let server = Server::new();
    let repository = server.repository("some.git");
    repository.commit(&[("docs/w.json", b"12345"), ("b", b"b")]);
    server.repository("empty.git");
    let print = server.fingerprint();
    assert_eq!(Host::new(&server).connect("").await, ["hostKey", &print]);
    let mut stranger = Host::new(&server);
    stranger.key = key(2);
    assert_eq!(stranger.connect(&print).await, ["notLetIn", ""]);
    let mut locked = Host::new(&server);
    locked.key.signs = false;
    assert_eq!(locked.connect(&print).await[0], "sign");

    let mut host = Host::new(&server);
    assert_eq!(host.fetch("some.git", "b").await[0], "misuse");
    assert_eq!(host.connect(&print).await, ["connected"]);
    assert_eq!(host.push("x").await[0], "misuse");
    assert_eq!(host.ask(&[b"dance"]).await[0], "misuse");
    assert_eq!(host.ask(&[]).await[0], "misuse");
    assert_eq!(host.ask(&[b"fetch", b"some.git"]).await[0], "misuse");
    assert_eq!(host.connect(&print).await[0], "misuse");
    assert_eq!(host.fetch("some.git", "docs").await, ["notAFile", "docs"]);
    assert_eq!(
        host.fetch("some.git", "none").await,
        ["fetched", &repository.tip(), "none", ""]
    );
    assert_eq!(
        host.fetch("some.git", "../b").await,
        ["name", "file", "../b"]
    );
    assert_eq!(
        host.ask(&[
            b"fetch",
            b"some.git",
            b"main",
            b"docs/w.json",
            b"4",
            b"10000"
        ])
        .await,
        ["tooLarge", "docs/w.json", "4"]
    );
    assert_eq!(
        host.ask(&[b"tip", b"some.git", b"mian", b"b"]).await,
        ["noBranch", "mian"]
    );
    let none = host.fetch("none.git", "b").await;
    assert_eq!((&none[0][..], &none[2][..]), ("ended", "128"));
    assert_eq!(
        host.fetch("empty.git", "b").await,
        ["fetched", "", "none", ""]
    );
    // The module counts its memory in 32 bits: an object that says it has 3 GB, let in by the limit.
    server.say(large_by_its_word());
    let all = u32::MAX.to_string();
    let large = host
        .ask(&[b"fetch", b"some.git", b"main", b"b", b"", all.as_bytes()])
        .await;
    assert_eq!(large, ["tooLarge", "the repository", &all]);

    let mut host = Host::new(&server);
    server.say_nothing_of_its_own();
    assert_eq!(host.connect(&print).await, ["connected"]);
    assert_eq!(
        host.fetch("empty.git", "b").await,
        ["fetched", "", "none", ""]
    );
    server.go_silent(Silent::Connection);
    let unsure = host.push("first").await;
    assert_eq!(
        unsure,
        [
            "unsure",
            &support::git(&server.root.join("empty.git"), &["rev-parse", "main"])
        ]
    );
}

/// What a server says to a fetch whose pack has one object, of 3 GB by its own word.
fn large_by_its_word() -> Vec<u8> {
    let line = |text: &[u8]| [format!("{:04x}", text.len() + 4).as_bytes(), text].concat();
    let mut pack = b"PACK\0\0\0\x02\0\0\0\x01".to_vec();
    let mut size = 3_000_000_000_u32 >> 4;
    let mut byte = 3 << 4;
    while size > 0 {
        pack.push(byte | 128);
        byte = (size & 127) as u8;
        size >>= 7;
    }
    pack.push(byte);
    pack.extend([0; 20]);
    let sum = Sha1::digest(&pack);
    pack.extend(&sum[..]);
    [
        line(b"1111111111111111111111111111111111111111 refs/heads/main\0shallow side-band-64k ofs-delta\n"),
        b"0000".to_vec(),
        line(b"shallow 1111111111111111111111111111111111111111\n"),
        b"0000".to_vec(),
        line(b"NAK\n"),
        line(&[b"\x01", &pack[..]].concat()),
        b"0000".to_vec(),
    ]
    .concat()
}
