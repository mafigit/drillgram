//! The WebAssembly module (pkg/drillgram_sync.wasm, bin/build), run by a host as small as one can be:
//! `cargo test --features module`. What its two halves do has tests of its own (packages/core and
//! packages/git; the client in here, over SSH, those of apps/server/internal/gitsync); here, that both are in it,
//! answer as they do there, and nothing else is.
use drillgram_core::together;
use serde_json::{Value, json};
use wasmi::{Caller, Engine, Extern, Instance, Linker, Module, Store};

#[derive(Default)]
struct Heard {
    out: Vec<u8>,
    answers: Vec<Vec<Vec<u8>>>,
}

struct Host {
    store: Store<Heard>,
    instance: Instance,
}

fn module(engine: &Engine) -> Module {
    let at = concat!(env!("CARGO_MANIFEST_DIR"), "/pkg/drillgram_sync.wasm");
    let bytes = std::fs::read(at).unwrap_or_else(|why| panic!("{at}: {why}; bin/build makes it"));
    Module::new(engine, bytes).unwrap()
}

fn bytes(caller: &Caller<'_, Heard>, at: i32, len: i32) -> Vec<u8> {
    let Some(Extern::Memory(memory)) = caller.get_export("memory") else {
        panic!("no memory")
    };
    memory.data(caller)[at as usize..][..len as usize].to_vec()
}

fn words(words: &[&str]) -> Vec<u8> {
    let word = |word: &&str| [&(word.len() as u32).to_le_bytes(), word.as_bytes()].concat();
    words.iter().flat_map(word).collect()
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
    fn new() -> Host {
        let engine = Engine::default();
        let module = module(&engine);
        let mut store = Store::new(&engine, Heard::default());
        let mut linker = Linker::new(&engine);
        let send = |mut host: Caller<'_, Heard>, at: i32, len: i32| {
            let sent = bytes(&host, at, len);
            host.data_mut().out.extend(sent)
        };
        let answer = |mut host: Caller<'_, Heard>, at: i32, len: i32| {
            let said = apart(&bytes(&host, at, len));
            host.data_mut().answers.push(said)
        };
        let sign = |_: i32, _: i32| -> () { panic!("nothing here is to be signed") };
        let random = |mut host: Caller<'_, Heard>, at: i32, len: i32| {
            let Some(Extern::Memory(memory)) = host.get_export("memory") else {
                panic!("no memory")
            };
            memory.data_mut(&mut host)[at as usize..][..len as usize].fill(7)
        };
        linker.func_wrap("host", "send", send).unwrap();
        linker.func_wrap("host", "answer", answer).unwrap();
        linker.func_wrap("host", "sign", sign).unwrap();
        linker.func_wrap("host", "random", random).unwrap();
        linker.func_wrap("host", "now", || 1.0f64).unwrap();
        let instance = linker.instantiate_and_start(&mut store, &module).unwrap();
        Host { store, instance }
    }

    /// Bytes at a place in the module, which the function they are given to frees.
    fn room(&mut self, bytes: &[u8]) -> (i32, i32) {
        let len = bytes.len() as i32;
        let room = self
            .instance
            .get_typed_func::<i32, i32>(&self.store, "room");
        let at = room.unwrap().call(&mut self.store, len).unwrap();
        let memory = self.instance.get_memory(&self.store, "memory").unwrap();
        memory.write(&mut self.store, at as usize, bytes).unwrap();
        (at, len)
    }

    fn call(&mut self, name: &str) {
        let function = self.instance.get_typed_func::<(), ()>(&self.store, name);
        function.unwrap().call(&mut self.store, ()).unwrap();
    }

    /// The rule's half: text in, text out.
    fn rule(&mut self, name: &str, asked: &[u8]) -> String {
        let given = self.room(asked);
        let function = self
            .instance
            .get_typed_func::<(i32, i32), i64>(&self.store, name);
        let answer = function.unwrap().call(&mut self.store, given).unwrap() as u64;
        let (at, len) = ((answer >> 32) as i32, answer as u32 as i32);
        let memory = self.instance.get_memory(&self.store, "memory").unwrap();
        let said = memory.data(&self.store)[at as usize..][..len as usize].to_vec();
        let free = self
            .instance
            .get_typed_func::<(i32, i32), ()>(&self.store, "free");
        free.unwrap().call(&mut self.store, (at, len)).unwrap();
        String::from_utf8(said).unwrap()
    }

    /// The git client's half: a question, and what it said once it waits for the host.
    fn git(&mut self, question: &[&str]) -> Vec<Vec<Vec<u8>>> {
        let given = self.room(&words(question));
        let ask = self
            .instance
            .get_typed_func::<(i32, i32), ()>(&self.store, "ask");
        ask.unwrap().call(&mut self.store, given).unwrap();
        self.call("poll");
        std::mem::take(&mut self.store.data_mut().answers)
    }
}

/// Two sides of a log: they share a box, the first deletes it, the second gives it another name.
fn two() -> Value {
    let entry = |id: &str, event: Value| json!({ "id": id, "type": "change", "at": "2026-01-01T09:00:00.000Z", "event": event });
    let shop = json!({ "type": "objectAdded", "view": "landscape", "kind": "box", "name": "Shop" });
    let gone = json!({ "type": "objectsRemoved", "objects": ["Shop"] });
    let named = json!({ "type": "objectRenamed", "object": "Shop", "name": "Störe" });
    json!({
        "first": [entry("a", shop.clone()), entry("b", gone)],
        "second": [entry("a", shop), entry("c", named)],
    })
}

#[test]
fn has_the_functions_of_both_halves_and_no_others_of_the_core() {
    let engine = Engine::default();
    let module = module(&engine);
    let mut functions: Vec<&str> = module
        .exports()
        .filter(|export| export.ty().func().is_some())
        .map(|export| export.name())
        .collect();
    functions.sort();
    // Names of the git client's crates, which the linker keeps: no host calls them.
    functions.retain(|name| !name.contains("getrandom") && !name.starts_with("ring_core"));
    let expected =
        "ask bring_together brought_notice free incoming log_file poll room signed start";
    assert_eq!(functions.join(" "), expected);
    let mut asked: Vec<&str> = module.imports().map(|import| import.name()).collect();
    asked.sort();
    assert_eq!(asked, ["answer", "now", "random", "send", "sign"]);
}

#[test]
fn brings_two_logs_together_writes_the_file_and_says_what_was_left_out_as_the_core_does() {
    let mut host = Host::new();
    let asked = two().to_string();
    let together = host.rule("bring_together", asked.as_bytes());
    assert_eq!(together, together::bring_together_json(&asked));
    let together: Value = serde_json::from_str(&together).unwrap();
    assert_eq!(together["leftOut"][0]["entry"], "c");

    let notice = json!({ "second": two()["second"], "leftOut": together["leftOut"], "overwritten": together["overwritten"] }).to_string();
    let said = host.rule("brought_notice", notice.as_bytes());
    assert_eq!(said, together::brought_notice_json(&notice));
    assert!(said.contains("1 change was left out"), "{said}");

    let write = json!({ "op": "write", "name": "Shop", "entries": together["entries"] });
    let written = host.rule("log_file", write.to_string().as_bytes());
    assert_eq!(written, together::log_file_json(&write.to_string()));
    let read =
        json!({ "op": "read", "text": serde_json::from_str::<Value>(&written).unwrap()["text"] });
    let read: Value =
        serde_json::from_str(&host.rule("log_file", read.to_string().as_bytes())).unwrap();
    assert_eq!(
        (&read["name"], &read["entries"]),
        (&json!("Shop"), &together["entries"])
    );
}

#[test]
fn says_of_what_is_no_text_that_it_cannot_be_read() {
    let mut host = Host::new();
    for function in ["bring_together", "brought_notice", "log_file"] {
        let said: Value = serde_json::from_str(&host.rule(function, &[0xff, 0xfe])).unwrap();
        assert!(said["error"].is_string(), "{function}: {said}");
    }
}

#[test]
fn speaks_ssh_as_the_git_client_does() {
    let mut host = Host::new();
    host.call("start");
    let said = host.git(&["tip", "diagrams.git", "main", "shop.json"]);
    assert_eq!(said[0][0], b"misuse", "asked before it is connected");
    let mut host = Host::new();
    host.call("start");
    let key = "k".repeat(32);
    assert!(host.git(&["connect", "git", &key, ""]).is_empty());
    assert!(host.store.data().out.starts_with(b"SSH-2.0-"));
}
