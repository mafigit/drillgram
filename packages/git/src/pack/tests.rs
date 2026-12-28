//! Packs against git itself, and damaged ones.
use super::*;
use sha1::{Digest, Sha1};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::support::{Numbers, Server, id};

fn git(at: &Path, words: &[&str], input: &[u8]) -> Vec<u8> {
    let mut child = Command::new("git")
        .args(words)
        .current_dir(at)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    let input = input.to_vec();
    let writing = std::thread::spawn(move || stdin.write_all(&input));
    let done = child.wait_with_output().unwrap();
    let _ = writing.join();
    assert!(
        done.status.success(),
        "git {words:?}: {}",
        String::from_utf8_lossy(&done.stderr)
    );
    done.stdout
}

/// A repository whose files change a little from commit to commit, so that git packs them as changes.
fn history(server: &Server, seed: u64) -> PathBuf {
    let repository = server.repository("history.git");
    let mut numbers = Numbers(seed);
    let mut lines: Vec<String> = (0..400)
        .map(|_| format!("line {}", numbers.next()))
        .collect();
    for n in 0..6 {
        let at = numbers.below(lines.len());
        lines[at] = format!("changed {}", numbers.next());
        lines.remove(numbers.below(200));
        repository.commit(&[
            (&format!("f{}/w.txt", n % 2), lines.join("\n").as_bytes()),
            ("w.txt", lines[50..].join("\n").as_bytes()),
            ("empty", b""),
        ]);
    }
    repository.git(&["tag", "-a", "-m", "One", "one", "main"]);
    repository.bare
}

fn packed(at: &Path, how: &[&str]) -> Vec<u8> {
    git(
        at,
        &[
            &[
                "pack-objects",
                "--stdout",
                "--all",
                "--no-reuse-delta",
                "--depth=40",
                "-q",
            ],
            how,
        ]
        .concat(),
        b"",
    )
}

fn summed(mut body: Vec<u8>) -> Vec<u8> {
    let sum = Sha1::digest(&body);
    body.extend(&sum[..]);
    body
}

const MUCH: usize = 1 << 24;

#[test]
fn reads_every_object_as_git_has_it_whichever_way_it_names_a_base() {
    let server = Server::new();
    let at = history(&server, 3);
    let listed = String::from_utf8(git(
        &at,
        &["cat-file", "--batch-all-objects", "--batch-check"],
        b"",
    ))
    .unwrap();
    for how in [&[][..], &["--delta-base-offset"]] {
        let pack = packed(&at, how);
        let mut objects = Objects::new();
        read(&pack, &mut objects, MUCH).unwrap();
        let mut ours: Vec<String> = objects
            .iter()
            .map(|(id, (kind, data))| {
                format!("{id} {} {}", format!("{kind:?}").to_lowercase(), data.len())
            })
            .collect();
        ours.sort();
        assert_eq!(ours, listed.lines().collect::<Vec<_>>());
        assert!(
            pack.len() < objects.values().map(|(_, data)| data.len()).sum::<usize>() / 4,
            "packed as changes"
        );
    }
}

#[test]
fn reads_a_change_that_comes_before_its_base_or_whose_base_is_here() {
    let base = b"one two three four".to_vec();
    let name = id_of(Kind::Blob, &base);
    // Copies "one two " and adds "2".
    let by_name = |name: Id, from: u8, to: u8, delta: &[u8]| {
        let whole = [&[from, to][..], delta].concat();
        let mut entry = vec![0x70 | whole.len() as u8];
        entry.extend(name.0);
        entry.extend(deflated(&whole));
        entry
    };
    let first = by_name(name, 18, 9, b"\x90\x08\x012");
    let made = id_of(Kind::Blob, b"one two 2");
    let second = by_name(made, 9, 4, b"\x90\x03\x013");
    let whole = [&[0xb2, 0x01][..], &deflated(&base)].concat();
    let pack = |entries: &[&[u8]]| {
        summed(
            [
                b"PACK\0\0\0\x02\0\0\0",
                &[entries.len() as u8][..],
                &entries.concat(),
            ]
            .concat(),
        )
    };
    for order in [
        [&second, &first, &whole],
        [&first, &second, &whole],
        [&whole, &second, &first],
    ] {
        let mut objects = Objects::new();
        read(&pack(&order.map(|entry| &entry[..])), &mut objects, MUCH).unwrap();
        assert_eq!(objects.len(), 3);
        assert_eq!(
            objects[&id_of(Kind::Blob, b"one3")],
            (Kind::Blob, b"one3".to_vec())
        );
    }
    let mut here = Objects::from([(name, (Kind::Blob, base))]);
    read(&pack(&[&second, &first]), &mut here, MUCH).unwrap();
    assert_eq!(here.len(), 3);
    assert!(matches!(
        read(&pack(&[&second, &first]), &mut Objects::new(), MUCH),
        Err(Fail::Git(_))
    ));
}

#[test]
fn a_piece_of_no_length_is_one_of_65536_bytes() {
    let base: Vec<u8> = (0..70_000).map(|n| (n / 256) as u8).collect();
    let name = id_of(Kind::Blob, &base);
    // From byte 3 on, with no length named.
    let change = [number(70_000), number(65_536), vec![0x81, 3]].concat();
    let entry = [
        &[0x70 | change.len() as u8][..],
        &name.0,
        &deflated(&change),
    ]
    .concat();
    let pack = summed([b"PACK\0\0\0\x02\0\0\0\x01", &entry[..]].concat());
    let mut objects = Objects::from([(name, (Kind::Blob, base.clone()))]);
    read(&pack, &mut objects, MUCH).unwrap();
    assert!(objects.contains_key(&id_of(Kind::Blob, &base[3..][..65_536])));
}

fn deflated(data: &[u8]) -> Vec<u8> {
    let mut to = flate2::write::ZlibEncoder::new(vec![], flate2::Compression::default());
    to.write_all(data).unwrap();
    to.finish().unwrap()
}

#[test]
fn writes_what_git_takes_and_what_it_reads_itself() {
    let server = Server::new();
    let at = server.repository("w.git").bare;
    let mut numbers = Numbers(17);
    let mut objects = vec![(Kind::Blob, vec![])];
    for size in [1, 15, 16, 17, 2047, 2048, 40_000, 300_000] {
        objects.push((
            Kind::Blob,
            (0..size).map(|_| (numbers.next() % 7) as u8).collect(),
        ));
    }
    let pack = write(&objects);
    git(&at, &["index-pack", "--stdin", "--strict"], &pack);
    for (kind, data) in &objects {
        assert!(
            git(
                &at,
                &["cat-file", "blob", &id_of(*kind, data).to_string()],
                b""
            ) == *data
        );
    }
    let mut read_again = Objects::new();
    read(&pack, &mut read_again, MUCH).unwrap();
    assert_eq!(read_again.len(), objects.len());
    assert!(
        objects
            .iter()
            .all(|object| read_again[&id_of(object.0, &object.1)] == *object)
    );
    assert_eq!(
        id_of(Kind::Tree, b""),
        id("4b825dc642cb6eb9a060e54bf8d69288fbee4904")
    );
}

#[test]
fn a_damaged_pack_is_refused_or_read_and_never_a_crash() {
    let server = Server::new();
    let at = history(&server, 9);
    let mut numbers = Numbers(23);
    let mut refused = 0;
    for how in [&[][..], &["--delta-base-offset"]] {
        let pack = packed(&at, how);
        let body = &pack[..pack.len() - 20];
        assert!(
            read(body, &mut Objects::new(), MUCH).is_err(),
            "without its sum"
        );
        for _ in 0..1500 {
            let mut damaged = body.to_vec();
            match numbers.below(4) {
                0 => damaged.truncate(numbers.below(body.len())),
                1 => damaged.extend(&body[..numbers.below(60)]),
                _ => {
                    for _ in 0..=numbers.below(3) {
                        let at = numbers.below(damaged.len());
                        damaged[at] = numbers.next() as u8;
                    }
                }
            }
            let sum_missing = damaged.clone();
            refused += usize::from(read(&summed(damaged), &mut Objects::new(), MUCH).is_err());
            assert!(read(&sum_missing, &mut Objects::new(), MUCH).is_err());
        }
    }
    assert!(refused > 2_900, "{refused}");
}

/// Bytes of a number, seven bits each.
fn number(mut n: usize) -> Vec<u8> {
    let mut bytes = vec![];
    while n > 127 {
        bytes.push(n as u8 | 128);
        n >>= 7;
    }
    bytes.push(n as u8);
    bytes
}

/// A change made at random and what it makes of the base.
fn some_change(base: &[u8], numbers: &mut Numbers) -> (Vec<u8>, Vec<u8>) {
    let (mut pieces, mut made) = (vec![], vec![]);
    for _ in 0..1 + numbers.below(8) {
        if numbers.below(2) == 0 {
            let from = numbers.below(base.len());
            let len = 1 + numbers.below((base.len() - from).min(0xffffff));
            let bytes = [
                from,
                from >> 8,
                from >> 16,
                from >> 24,
                len,
                len >> 8,
                len >> 16,
            ]
            .map(|byte| byte as u8);
            // What is nothing is left out, or not.
            let named: Vec<usize> = (0..7)
                .filter(|at| bytes[*at] != 0 || numbers.below(4) == 0)
                .collect();
            pieces.push(named.iter().fold(128, |what, at| what | 1 << at));
            pieces.extend(named.iter().map(|at| bytes[*at]));
            made.extend(&base[from..][..len]);
        } else {
            let own: Vec<u8> = (0..1 + numbers.below(127))
                .map(|_| numbers.next() as u8)
                .collect();
            pieces.push(own.len() as u8);
            pieces.extend(&own);
            made.extend(own);
        }
    }
    (
        [number(base.len()), number(made.len()), pieces].concat(),
        made,
    )
}

#[test]
fn a_change_makes_what_it_says_and_damaged_it_is_refused_or_read() {
    let mut numbers = Numbers(31);
    let base: Vec<u8> = (0..70_000).map(|_| numbers.next() as u8).collect();
    let name = id_of(Kind::Blob, &base);
    let objects = || Objects::from([(name, (Kind::Blob, base.clone()))]);
    let pack = |change: &[u8]| {
        let mut entry = vec![0xf0 | (change.len() & 15) as u8];
        entry.extend(number(change.len() >> 4));
        entry.extend(name.0);
        entry.extend(deflated(change));
        summed([b"PACK\0\0\0\x02\0\0\0\x01", &entry[..]].concat())
    };
    let (mut read_well, mut refused) = (0, 0);
    for _ in 0..1_000 {
        let (mut change, made) = some_change(&base, &mut numbers);
        let mut here = objects();
        read(&pack(&change), &mut here, MUCH).unwrap();
        assert!(here.get(&id_of(Kind::Blob, &made)) == Some(&(Kind::Blob, made)));

        let at = numbers.below(change.len());
        change[at] = numbers.next() as u8;
        if numbers.below(4) == 0 {
            change.truncate(at);
        }
        match read(&pack(&change), &mut objects(), MUCH) {
            Ok(()) => read_well += 1,
            Err(Fail::Git(_) | Fail::TooLarge { .. }) => refused += 1,
            Err(other) => panic!("{other:?}"),
        }
    }
    assert!(read_well > 100 && refused > 100, "{read_well} {refused}");
}

#[test]
fn stops_at_the_limit_before_it_takes_the_memory() {
    let zeros = write(&[
        (Kind::Blob, vec![0; 200_000]),
        (Kind::Blob, vec![1; 200_000]),
    ]);
    let too_large = |limit| {
        Err(Fail::TooLarge {
            what: "the repository".into(),
            limit,
        })
    };
    assert_eq!(
        read(&zeros, &mut Objects::new(), 399_999),
        too_large(399_999)
    );
    assert_eq!(read(&zeros, &mut Objects::new(), 401_000), Ok(()));
    // An object that says it is 4 TB; one that is made of a small one a thousand times over.
    let huge = summed(b"PACK\0\0\0\x02\0\0\0\x01\xb0\xff\xff\xff\x7f\x78\x9c".to_vec());
    assert!(read(&huge, &mut Objects::new(), 1_000).is_err());
    let base = vec![5; 60_000];
    let name = id_of(Kind::Blob, &base);
    let mut delta = vec![0xe0, 0xd4, 0x03, 0x80, 0x8e, 0xce, 0x1c];
    delta.extend([0xb0, 0x60, 0xea].repeat(1_000));
    let mut entry = vec![
        0x70 | 0x80 | (delta.len() & 15) as u8,
        (delta.len() >> 4 & 127) as u8 | 128,
        (delta.len() >> 11) as u8,
    ];
    entry.extend(name.0);
    entry.extend(deflated(&delta));
    let pack = summed([b"PACK\0\0\0\x02\0\0\0\x01", &entry[..]].concat());
    assert_eq!(
        read(
            &pack,
            &mut Objects::from([(name, (Kind::Blob, base.clone()))]),
            1_000_000
        ),
        too_large(1_000_000)
    );
    assert_eq!(
        read(
            &pack,
            &mut Objects::from([(name, (Kind::Blob, base))]),
            61_000_000
        ),
        Ok(())
    );
}

#[test]
fn counts_what_a_great_many_small_objects_take() {
    let many: Vec<Object> = (0..50_000)
        .map(|n: u32| (Kind::Blob, n.to_string().into_bytes()))
        .collect();
    let pack = write(&many);
    let limit = 4_000_000;
    let (read_it, most) = crate::counted::most(|| read(&pack, &mut Objects::new(), limit));
    assert_eq!(
        read_it,
        Err(Fail::TooLarge {
            what: "the repository".into(),
            limit
        })
    );
    assert!(most < 2 * limit, "{most}");
    assert_eq!(read(&pack, &mut Objects::new(), 20_000_000), Ok(()));
}

#[test]
fn counts_what_is_here_already() {
    let base = vec![5; 60_000];
    let mut here = Objects::from([(id_of(Kind::Blob, &base), (Kind::Blob, base))]);
    let pack = write(&[(Kind::Blob, vec![6; 50_000])]);
    let limit = 100_000;
    assert_eq!(
        read(&pack, &mut here, limit),
        Err(Fail::TooLarge {
            what: "the repository".into(),
            limit
        })
    );
    assert_eq!(read(&pack, &mut here, 120_000), Ok(()));
}

#[test]
fn refuses_a_size_no_memory_holds_whatever_the_limit() {
    // Sixty-four gigabytes, it says, and has none of them.
    let mut pack = b"PACK\0\0\0\x02\0\0\0\x01".to_vec();
    pack.extend([0xbf, 0xff, 0xff, 0xff, 0xff, 0x0f]);
    pack.extend([0; 20]);
    let sum = Sha1::digest(&pack);
    pack.extend(&sum[..]);
    assert!(read(&pack, &mut Objects::new(), usize::MAX).is_err());
}
