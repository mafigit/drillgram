//! Fetch and push against git itself.
mod support;
use drillgram_git::{Author, Change, Fail, Held, Limits, Place, Pushed, Session, fetch, push, tip};
use support::{MINE, Midway, Numbers, Repository, Server, Silent, git, id, key};

fn place(repository: &str, file: &str) -> Place {
    Place::new(repository, "main", file).unwrap()
}

fn author() -> Author {
    Author::new("Ada Example", "ada@example.invalid").unwrap()
}

async fn get(session: &Session, place: &Place) -> Held {
    fetch(session, place, None, Limits::default())
        .await
        .unwrap()
}

async fn put(session: &Session, held: &mut Held, file: &[u8]) -> Result<Pushed, Fail> {
    push(
        session,
        held,
        &Change {
            file,
            author: &author(),
            message: "Change the workspace",
            when: 1_800_000_060,
        },
    )
    .await
}

fn done(pushed: Result<Pushed, Fail>) -> String {
    match pushed {
        Ok(Pushed::Done(commit)) => commit.to_string(),
        other => panic!("{other:?}"),
    }
}

/// A repository with some files around the one the tests are about, docs/workspace.json.
fn some(server: &Server) -> Repository {
    let repository = server.repository("some.git");
    repository.commit(&[
        ("README.md", b"# Some\n"),
        ("docs/workspace.json", b"{\"a\":1}\n"),
        ("docs/a/b.txt", b"b\n"),
        ("docs.txt", b"x\n"),
        ("docs-old", b"y\n"),
    ]);
    repository
}
const FILE: &str = "docs/workspace.json";

#[tokio::test]
async fn reads_the_file_and_the_commit_it_is_of() {
    let server = Server::new();
    let repository = some(&server);
    let session = server.session().await;
    let held = get(&session, &place("some.git", FILE)).await;
    assert_eq!(held.commit(), Some(id(&repository.tip())));
    assert_eq!(held.file(), Some(&b"{\"a\":1}\n"[..]));
    assert_eq!(
        tip(&session, &place("some.git", FILE)).await,
        Ok(Some(id(&repository.tip())))
    );
    assert_eq!(
        get(&session, &place("some.git", "docs/none.json"))
            .await
            .file(),
        None
    );
    assert_eq!(
        get(&session, &place("some.git", "none/none.json"))
            .await
            .file(),
        None
    );
    session.close().await;
}

#[tokio::test]
async fn reads_what_git_packed_as_changes_of_other_files() {
    let server = Server::new();
    let repository = server.repository("packed.git");
    let mut numbers = Numbers(11);
    let mut text: Vec<String> = (0..3000)
        .map(|n| format!("{{\"id\":{n},\"at\":{}}}", numbers.next()))
        .collect();
    let mut files = vec![];
    for n in 0..12 {
        for _ in 0..20 {
            let at = numbers.below(text.len());
            text[at] = format!("{{\"changed\":{}}}", numbers.next());
        }
        files.push((format!("all/w{n}.json"), text.join("\n").into_bytes()));
    }
    repository.commit(
        &files
            .iter()
            .map(|(path, bytes)| (&path[..], &bytes[..]))
            .collect::<Vec<_>>(),
    );
    repository.git(&["repack", "-adfq", "--depth=50", "--window=50"]);
    let session = server.session().await;
    for (path, bytes) in &files {
        assert!(
            get(&session, &place("packed.git", path)).await.file() == Some(bytes),
            "{path}"
        );
    }
    let whole: usize = files.iter().map(|(_, bytes)| bytes.len()).sum();
    assert!(server.sent() < files.len() * whole / 3, "git sent changes");
}

#[tokio::test]
async fn pushes_one_commit_that_changes_the_one_file() {
    let server = Server::new();
    let repository = some(&server);
    let before = (repository.tip(), repository.files("main"));
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    let commit = done(put(&session, &mut held, b"{\"a\":2}\n").await);

    assert_eq!(repository.tip(), commit);
    repository.sound();
    assert_eq!(
        repository.git(&["show", "main:docs/workspace.json"]),
        "{\"a\":2}"
    );
    assert_eq!(
        repository.git(&["diff", "--name-status", &before.0, "main"]),
        "M\tdocs/workspace.json"
    );
    let others = |files: Vec<String>| {
        files
            .into_iter()
            .filter(|line| !line.ends_with(FILE))
            .collect::<Vec<_>>()
    };
    assert_eq!(others(repository.files("main")), others(before.1));
    assert_eq!(
        repository.git(&[
            "log",
            "-1",
            "--date=raw",
            "--format=%P|%an|%ae|%ad|%cn|%ce|%cd|%B",
            "main"
        ]),
        format!(
            "{}|Ada Example|ada@example.invalid|1800000060 +0000|Ada Example|ada@example.invalid|1800000060 +0000|Change the workspace",
            before.0
        )
    );

    // The next one goes on top of it, without fetching again.
    assert_eq!(
        (held.commit(), held.file()),
        (Some(id(&commit)), Some(&b"{\"a\":2}\n"[..]))
    );
    let next = done(put(&session, &mut held, b"{\"a\":3}\n").await);
    assert_eq!(repository.git(&["rev-parse", "main~1"]), commit);
    assert_eq!(repository.tip(), next);
    repository.sound();
}

#[tokio::test]
async fn makes_no_commit_for_a_file_that_is_so_already() {
    let server = Server::new();
    let repository = some(&server);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    let (before, asked) = (repository.tip(), server.commands().len());
    assert_eq!(
        put(&session, &mut held, b"{\"a\":1}\n").await,
        Ok(Pushed::Same)
    );
    assert_eq!((repository.tip(), server.commands().len()), (before, asked));
}

#[tokio::test]
async fn writes_a_new_file_into_new_folders_and_leaves_a_program_one() {
    use std::os::unix::fs::PermissionsExt;
    let server = Server::new();
    let repository = some(&server);
    std::fs::write(repository.work.join("run"), "#!/bin/sh\n").unwrap();
    std::fs::set_permissions(
        repository.work.join("run"),
        std::fs::Permissions::from_mode(0o755),
    )
    .unwrap();
    repository.commit_all();
    let session = server.session().await;
    for path in ["new/er/ä b.json", "docs/z.json", "a"] {
        let mut held = get(&session, &place("some.git", path)).await;
        assert_eq!(held.file(), None);
        done(put(&session, &mut held, path.as_bytes()).await);
        assert_eq!(repository.git(&["show", &format!("main:{path}")]), path);
    }
    let mut held = get(&session, &place("some.git", "run")).await;
    done(put(&session, &mut held, b"#!/bin/sh\nexit 1\n").await);
    assert!(
        repository
            .files("main")
            .iter()
            .any(|line| line.starts_with("100755") && line.ends_with("\trun"))
    );
    assert_eq!(repository.files("main").len(), 9);
    repository.sound();
}

#[tokio::test]
async fn an_empty_repository_gets_its_first_commit() {
    let server = Server::new();
    let repository = server.repository("empty.git");
    let session = server.session().await;
    let place = place("empty.git", FILE);
    assert_eq!(tip(&session, &place).await, Ok(None));
    let mut held = get(&session, &place).await;
    assert_eq!((held.commit(), held.file()), (None, None));
    let commit = done(put(&session, &mut held, b"{}\n").await);
    assert_eq!(repository.tip(), commit);
    assert_eq!(repository.git(&["rev-list", "--count", "main"]), "1");
    assert_eq!(
        repository.git(&["ls-tree", "-r", "--name-only", "main"]),
        FILE
    );
    repository.sound();
}

#[tokio::test]
async fn is_told_that_somebody_was_there_first_and_goes_on_top_of_them() {
    let server = Server::new();
    let repository = some(&server);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    let theirs = repository.commit(&[(FILE, b"{\"theirs\":1}\n")]);
    let asked = server.commands().len();
    assert_eq!(
        put(&session, &mut held, b"{\"a\":2}\n").await,
        Ok(Pushed::MovedOn {
            now: Some(id(&theirs))
        })
    );
    // It saw so before it sent anything.
    assert_eq!(server.commands().len(), asked + 1);
    assert_eq!(repository.tip(), theirs);
    // What is held is known to be old: the file as it was is not so already.
    assert_eq!(
        put(&session, &mut held, b"{\"a\":1}\n").await,
        Ok(Pushed::MovedOn {
            now: Some(id(&theirs))
        })
    );

    let mut held = fetch(
        &session,
        &place("some.git", FILE),
        Some(held),
        Limits::default(),
    )
    .await
    .unwrap();
    assert_eq!(
        (held.commit(), held.file()),
        (Some(id(&theirs)), Some(&b"{\"theirs\":1}\n"[..]))
    );
    done(put(&session, &mut held, b"{\"both\":1}\n").await);
    assert_eq!(repository.git(&["rev-parse", "main~1"]), theirs);
    repository.sound();
}

#[tokio::test]
async fn is_told_so_too_when_they_come_between_the_servers_word_and_the_commit() {
    let server = Server::new();
    let repository = some(&server);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    let other = repository.clone();
    server.between(move || {
        other.commit(&[("other.txt", b"theirs\n")]);
    });
    let pushed = put(&session, &mut held, b"{\"a\":2}\n").await;
    assert_eq!(repository.git(&["show", "main:other.txt"]), "theirs");
    assert_eq!(
        pushed,
        Ok(Pushed::MovedOn {
            now: Some(id(&repository.tip()))
        })
    );
    assert_eq!(
        repository.git(&["show", "main:docs/workspace.json"]),
        "{\"a\":1}"
    );
}

#[tokio::test]
async fn is_told_that_the_branch_is_gone() {
    let server = Server::new();
    let repository = some(&server);
    repository.git(&["branch", "other", "main"]);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    repository.git(&["update-ref", "-d", "refs/heads/main"]);
    assert_eq!(
        put(&session, &mut held, b"{\"a\":2}\n").await,
        Ok(Pushed::MovedOn { now: None })
    );
    let none = Fail::NoBranch("main".into());
    assert_eq!(
        tip(&session, &place("some.git", FILE)).await,
        Err(none.clone())
    );
    assert_eq!(
        fetch(
            &session,
            &place("some.git", FILE),
            Some(held),
            Limits::default()
        )
        .await
        .err(),
        Some(none)
    );
}

#[tokio::test]
async fn passes_on_why_the_servers_rules_say_no() {
    let server = Server::new();
    let repository = some(&server);
    repository.hook(
        "pre-receive",
        "echo 'This branch is protected.' >&2; exit 1",
    );
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    let before = (repository.tip(), held.commit());
    let refused = Pushed::Refused {
        why: "pre-receive hook declined".into(),
        words: "This branch is protected.".into(),
    };
    assert_eq!(put(&session, &mut held, b"{\"a\":2}\n").await, Ok(refused));
    assert_eq!((repository.tip(), held.commit()), before);
    assert_eq!(held.file(), Some(&b"{\"a\":1}\n"[..]));
}

#[tokio::test]
async fn says_that_it_does_not_know_when_the_answer_does_not_come() {
    let server = Server::new();
    let repository = some(&server);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    server.go_silent(Silent::Connection);
    let pushed = put(&session, &mut held, b"{\"a\":2}\n").await;
    let Err(Fail::Unsure { commit }) = pushed else {
        panic!("{pushed:?}")
    };
    server.go_silent(Silent::No);
    assert_eq!(
        tip(&server.session().await, &place("some.git", FILE)).await,
        Ok(Some(commit))
    );
    assert_eq!(repository.tip(), commit.to_string());
}

#[tokio::test]
async fn asks_where_the_branch_is_when_only_the_answer_is_lost() {
    let server = Server::new();
    let repository = some(&server);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    server.go_silent(Silent::Command);
    let commit = done(put(&session, &mut held, b"{\"a\":2}\n").await);
    assert_eq!(repository.tip(), commit);
    assert_eq!(held.commit(), Some(id(&commit)));
}

#[tokio::test]
async fn touches_no_other_branch() {
    let server = Server::new();
    let repository = some(&server);
    git(&repository.work, &["checkout", "-qb", "other"]);
    std::fs::write(repository.work.join("only-there"), "x").unwrap();
    git(&repository.work, &["add", "-A"]);
    git(&repository.work, &["commit", "-qm", "Other"]);
    git(
        &repository.work,
        &[
            "push",
            "-q",
            "origin",
            "other",
            "other:deep/er",
            "other:main-2",
        ],
    );
    git(&repository.work, &["tag", "main"]);
    git(
        &repository.work,
        &["push", "-q", "origin", "refs/tags/main"],
    );
    let refs = || {
        repository
            .git(&["for-each-ref", "--format=%(refname) %(objectname)"])
            .lines()
            .filter(|l| !l.starts_with("refs/heads/main "))
            .map(String::from)
            .collect::<Vec<_>>()
    };
    let before = refs();
    assert_eq!(before.len(), 4);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    let commit = done(put(&session, &mut held, b"{\"a\":2}\n").await);
    assert_eq!(refs(), before);
    assert_eq!(repository.git(&["rev-parse", "refs/heads/main"]), commit);
    let deep = Place::new("some.git", "deep/er", "only-there").unwrap();
    assert_eq!(get(&session, &deep).await.file(), Some(&b"x"[..]));
}

#[tokio::test]
async fn fetches_only_what_is_new_on_top_of_what_it_holds() {
    let server = Server::new();
    let repository = some(&server);
    let mut numbers = Numbers(5);
    let big: Vec<u8> = (0..400_000).map(|_| numbers.next() as u8).collect();
    repository.commit(&[("big.bin", &big)]);
    let session = server.session().await;
    let held = get(&session, &place("some.git", FILE)).await;
    assert!(server.sent() > big.len());
    // Nothing new, then one file, then another that is not ours.
    let held = fetch(
        &session,
        &place("some.git", FILE),
        Some(held),
        Limits::default(),
    )
    .await
    .unwrap();
    repository.commit(&[(FILE, b"{\"a\":5}\n")]);
    let held = fetch(
        &session,
        &place("some.git", FILE),
        Some(held),
        Limits::default(),
    )
    .await
    .unwrap();
    assert_eq!(held.file(), Some(&b"{\"a\":5}\n"[..]));
    repository.commit(&[("other", b"1")]);
    repository.commit(&[("other", b"2")]);
    let mut held = fetch(
        &session,
        &place("some.git", FILE),
        Some(held),
        Limits::default(),
    )
    .await
    .unwrap();
    assert_eq!(
        (held.commit(), held.file()),
        (Some(id(&repository.tip())), Some(&b"{\"a\":5}\n"[..]))
    );
    assert!(server.sent() < 20_000);
    done(put(&session, &mut held, b"{\"a\":6}\n").await);
    repository.sound();
}

#[tokio::test]
async fn reads_a_file_that_was_there_under_another_name_and_a_branch_that_was_written_anew() {
    let server = Server::new();
    let repository = some(&server);
    repository.commit(&[("docs/copy.json", b"{\"copy\":1}\n")]);
    let session = server.session().await;
    let held = get(&session, &place("some.git", FILE)).await;
    // What it holds by the server's count, and let go of: the server does not send it again by itself.
    let now = repository.commit(&[(FILE, b"{\"copy\":1}\n")]);
    let held = fetch(
        &session,
        &place("some.git", FILE),
        Some(held),
        Limits::default(),
    )
    .await
    .unwrap();
    assert_eq!(
        (held.commit(), held.file()),
        (Some(id(&now)), Some(&b"{\"copy\":1}\n"[..]))
    );

    git(&repository.work, &["checkout", "-q", "--orphan", "anew"]);
    let anew = repository.commit(&[(FILE, b"{\"anew\":1}\n")]);
    let mut held = fetch(
        &session,
        &place("some.git", FILE),
        Some(held),
        Limits::default(),
    )
    .await
    .unwrap();
    assert_eq!(
        (held.commit(), held.file()),
        (Some(id(&anew)), Some(&b"{\"anew\":1}\n"[..]))
    );
    done(put(&session, &mut held, b"{\"a\":6}\n").await);
    repository.sound();

    // What is held of another file helps nothing here.
    let other = fetch(
        &session,
        &place("some.git", "docs.txt"),
        Some(held),
        Limits::default(),
    )
    .await
    .unwrap();
    assert_eq!(other.file(), Some(&b"x\n"[..]));
}

#[tokio::test]
async fn signs_nothing_for_a_host_whose_key_was_not_accepted() {
    let server = Server::new();
    let seen = Fail::HostKey {
        seen: server.fingerprint(),
    };
    for accepted in [
        None,
        Some("SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
        Some(""),
    ] {
        let mut key = key(MINE);
        assert_eq!(
            server.connect(&mut key, accepted).await.err(),
            Some(seen.clone())
        );
        assert_eq!(key.asked, 0);
    }
}

#[tokio::test]
async fn says_who_is_not_let_in_and_who_did_not_sign() {
    let server = Server::new();
    let print = server.fingerprint();
    assert_eq!(
        server.connect(&mut key(2), Some(&print)).await.err(),
        Some(not_let_in(""))
    );
    let mut short = key(MINE);
    short.length = 63;
    let cut = Fail::Sign("a signature of 63 bytes".into());
    assert_eq!(
        server.connect(&mut short, Some(&print)).await.err(),
        Some(cut)
    );
    let mut locked = key(MINE);
    locked.signs = false;
    assert_eq!(
        server.connect(&mut locked, Some(&print)).await.err(),
        Some(Fail::Sign("the key is locked".into()))
    );
    let stranger =
        Session::connect(server.stream(), "somebody", &mut key(MINE), Some(&print)).await;
    assert_eq!(stranger.err(), Some(not_let_in("")));
}

#[tokio::test]
async fn says_when_nobody_or_no_ssh_is_at_the_other_end() {
    let (here, there) = tokio::io::duplex(1024);
    drop(there);
    let gone = Session::connect(here, "git", &mut key(MINE), None)
        .await
        .err();
    assert!(matches!(gone, Some(Fail::Connection(_))), "{gone:?}");
    let (here, mut there) = tokio::io::duplex(1024);
    tokio::io::AsyncWriteExt::write_all(&mut there, b"HTTP/1.1 400 Bad Request\r\n\r\n")
        .await
        .unwrap();
    drop(there);
    let other = Session::connect(here, "git", &mut key(MINE), None)
        .await
        .err();
    assert!(matches!(other, Some(Fail::Connection(_))), "{other:?}");
}

#[tokio::test]
async fn says_when_there_is_no_such_repository_or_branch() {
    let server = Server::new();
    some(&server);
    let session = server.session().await;
    let none = tip(&session, &place("none.git", FILE)).await;
    let Err(Fail::Ended {
        said,
        exit: Some(128),
    }) = none
    else {
        panic!("{none:?}")
    };
    assert!(said.contains("none.git"), "{said}");
    let branch = Place::new("some.git", "mian", FILE).unwrap();
    assert_eq!(
        fetch(&session, &branch, None, Limits::default())
            .await
            .err(),
        Some(Fail::NoBranch("mian".into()))
    );
}

#[tokio::test]
async fn a_repositorys_name_is_a_name_and_no_command() {
    let server = Server::new();
    let name = "it's $(touch taken) `touch taken`; touch taken #!";
    let repository = server.repository(name);
    repository.commit(&[(FILE, b"{}\n")]);
    let session = server.session().await;
    let mut held = get(&session, &place(name, FILE)).await;
    done(put(&session, &mut held, b"{\"a\":2}\n").await);
    assert!(!server.root.join("taken").exists());
}

#[tokio::test]
async fn refuses_a_repository_with_a_submodule() {
    let server = Server::new();
    let repository = some(&server);
    let commit = repository.tip();
    git(
        &repository.work,
        &[
            "update-index",
            "--add",
            "--cacheinfo",
            &format!("160000,{commit},docs/lib/other"),
        ],
    );
    git(&repository.work, &["commit", "-qm", "A submodule"]);
    git(&repository.work, &["push", "-q", "origin", "main"]);
    let session = server.session().await;
    let refused = fetch(&session, &place("some.git", FILE), None, Limits::default())
        .await
        .err();
    assert_eq!(refused, Some(Fail::Submodule("docs/lib/other".into())));
    // Gone again, it is none of ours any more: also for one that comes from before it.
    git(
        &repository.work,
        &["rm", "-q", "--cached", "docs/lib/other"],
    );
    repository.commit_all();
    assert!(
        get(&session, &place("some.git", FILE))
            .await
            .file()
            .is_some()
    );
}

#[tokio::test]
async fn refuses_a_submodule_that_comes_later() {
    let server = Server::new();
    let repository = some(&server);
    let session = server.session().await;
    let held = get(&session, &place("some.git", FILE)).await;
    git(
        &repository.work,
        &[
            "update-index",
            "--add",
            "--cacheinfo",
            &format!("160000,{},lib", repository.tip()),
        ],
    );
    git(&repository.work, &["commit", "-qm", "A submodule"]);
    git(&repository.work, &["push", "-q", "origin", "main"]);
    let refused = fetch(
        &session,
        &place("some.git", FILE),
        Some(held),
        Limits::default(),
    )
    .await
    .err();
    assert_eq!(refused, Some(Fail::Submodule("lib".into())));
}

#[tokio::test]
async fn refuses_more_than_the_limits_let_in() {
    let server = Server::new();
    let repository = some(&server);
    repository.commit(&[
        ("zeros", &vec![0; 300_000]),
        ("docs/large.json", &vec![b'7'; 5_000]),
    ]);
    let session = server.session().await;
    let at = |file: usize, all: usize| Limits { file, all };
    let large = place("some.git", "docs/large.json");
    let too_large = |what: &str, limit: usize| {
        Some(Fail::TooLarge {
            what: what.into(),
            limit,
        })
    };
    assert!(
        fetch(&session, &large, None, at(5_000, 400_000))
            .await
            .is_ok()
    );
    assert_eq!(
        fetch(&session, &large, None, at(4_999, 400_000))
            .await
            .err(),
        too_large("docs/large.json", 4_999)
    );
    // Packed, the zeros are a few hundred bytes: what counts is how much they are unpacked.
    assert_eq!(
        fetch(&session, &large, None, at(5_000, 300_000))
            .await
            .err(),
        too_large("the repository", 300_000)
    );
    // Another file may be larger than ours may.
    let mut held = fetch(&session, &place("some.git", FILE), None, at(100, 400_000))
        .await
        .unwrap();
    let before = repository.tip();
    assert_eq!(
        put(&session, &mut held, &[b'1'; 101]).await.err(),
        too_large(FILE, 100)
    );
    assert_eq!(repository.tip(), before);
    done(put(&session, &mut held, &[b'1'; 100]).await);
}

#[tokio::test]
async fn refuses_a_folder_a_link_and_a_way_through_a_file() {
    let server = Server::new();
    let repository = some(&server);
    std::os::unix::fs::symlink("docs/workspace.json", repository.work.join("link.json")).unwrap();
    std::os::unix::fs::symlink("docs", repository.work.join("linked")).unwrap();
    repository.commit_all();
    let session = server.session().await;
    for path in [
        "docs",
        "link.json",
        "linked/workspace.json",
        "docs.txt/workspace.json",
        "docs/a/b.txt/c/d",
    ] {
        let refused = fetch(&session, &place("some.git", path), None, Limits::default())
            .await
            .err();
        assert_eq!(refused, Some(Fail::NotAFile(path.into())));
    }
}

#[tokio::test]
async fn refuses_a_repository_that_names_by_sha_256() {
    let server = Server::new();
    git(
        &server.root,
        &["init", "-q", "--bare", "--object-format=sha256", "new.git"],
    );
    let refused = tip(&server.session().await, &place("new.git", FILE)).await;
    assert!(
        matches!(&refused, Err(Fail::Git(why)) if why.contains("SHA-256")),
        "{refused:?}"
    );
}

#[test]
fn takes_a_branchs_name_where_git_does() {
    let server = Server::new();
    let names = [
        "main",
        "a/b",
        "feature/ä-1",
        "a.b",
        "a@b",
        "@a",
        "a-",
        "a.lock.b",
        "HEAD-1",
        "x{",
        "a}",
        "",
        "a b",
        "a*",
        "a?",
        "a[b",
        "a:b",
        "main:main",
        "+main",
        "a^",
        "a~1",
        "a\\b",
        "a..b",
        "a@{b",
        "@",
        "/a",
        "a/",
        "a//b",
        ".a",
        "a/.b",
        "a.",
        "a.lock",
        "a.lock/b",
        "-a",
        "a\tb",
        "a\nb",
        "a\u{7f}b",
        "refs/heads/main",
        "HEAD",
    ];
    for name in names {
        let taken = std::process::Command::new("git")
            .args(["check-ref-format", "--branch", name])
            .current_dir(&server.root)
            .output()
            .unwrap()
            .status
            .success();
        // "@" is short for HEAD to git, and "+" says to force where a push names a branch: none of ours.
        let taken = taken && !matches!(name, "@" | "+main");
        let ours = Place::new("a.git", name, "a");
        assert_eq!(ours.is_ok(), taken, "{name:?}: {ours:?}");
        if !taken {
            assert_eq!(
                ours,
                Err(Fail::Name {
                    what: "branch",
                    name: name.into()
                })
            );
        }
    }
}

#[test]
fn takes_only_names_that_can_be_a_file_a_repository_and_an_author() {
    let bad_file = |name: &str| {
        assert_eq!(
            Place::new("a.git", "main", name),
            Err(Fail::Name {
                what: "file",
                name: name.into()
            })
        )
    };
    for name in [
        "",
        "/a",
        "a/",
        "a//b",
        ".",
        "..",
        "a/../b",
        "./a",
        ".git",
        ".git/config",
        "a/.GIT/b",
        ".git ",
        ".git.",
        "git~1",
        "a/GIT~1/x",
        ".g\u{200c}it",
        ".git::$INDEX_ALLOCATION/config",
        ".git:x",
        "a/GIT~1::$DATA",
        ".git .:x",
        "a\\b",
        "a\nb",
        "a\0b",
    ] {
        bad_file(name);
    }
    bad_file(&"a/".repeat(2_100));
    for name in [
        "a",
        "a b.json",
        ".github/a",
        ".gitignored",
        "git",
        "ä/ö",
        "...",
        "-a",
        "$(x)",
    ] {
        assert!(Place::new("a.git", "main", name).is_ok(), "{name}");
    }
    for name in ["", "--upload-pack=x", "a\nb", "a\0b"] {
        assert_eq!(
            Place::new(name, "main", "a"),
            Err(Fail::Name {
                what: "repository",
                name: name.into()
            })
        );
    }
    for name in ["a.git", "/srv/a.git", "~/a.git", "group/sub/a", "it's"] {
        assert!(Place::new(name, "main", "a").is_ok(), "{name}");
    }
    for (name, address) in [
        ("", "a@example.invalid"),
        (" ", "a"),
        ("A <b>", "a"),
        ("A\nparent x", "a"),
        ("A", "a>b"),
        ("A", "a\n"),
        ("A\0", "a"),
    ] {
        assert!(
            matches!(
                Author::new(name, address),
                Err(Fail::Name { what: "author", .. })
            ),
            "{name:?} {address:?}"
        );
    }
    assert!(Author::new("Ada", "").is_ok());
}

#[tokio::test]
async fn takes_only_a_message_git_can_keep() {
    let server = Server::new();
    let repository = some(&server);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    let (author, before) = (author(), repository.tip());
    let mut change = Change {
        file: b"1",
        author: &author,
        message: "a\0b",
        when: 0,
    };
    assert_eq!(
        push(&session, &mut held, &change).await,
        Err(Fail::Name {
            what: "message",
            name: "a\0b".into()
        })
    );
    assert_eq!(repository.tip(), before);
    change.message = "Change\n\nIn two parts: ä\n";
    done(push(&session, &mut held, &change).await);
    assert_eq!(
        repository.git(&["log", "-1", "--format=%B|%ad", "--date=raw", "main"]),
        "Change\n\nIn two parts: ä\n|0 +0000"
    );
    repository.sound();
}

#[tokio::test]
async fn says_so_when_a_server_talks_nonsense() {
    let server = Server::new();
    let line = |text: &str| format!("{:04x}{text}", text.len() + 4);
    let one = "1".repeat(40);
    let can = "side-band-64k ofs-delta shallow report-status";
    let first = line(&format!("{one} refs/heads/main\0{can}\n")) + "0000";
    let mut packs = vec![first.clone() + "0000" + &line("NAK\n") + &line("\u{1}PACK") + "0000"];
    packs.push(first.clone() + "0000" + &line("NAK\n") + &line("\u{3}no more room") + "0000");
    packs.push(first.clone() + "0000" + &line("what?\n"));
    packs.push(first.clone() + &line("what?\n"));
    packs.push(first.clone() + "0000" + &line("NAK\n") + &line("\u{9}x") + "0000");
    packs.push(first.clone() + "0000" + &line("NAK\n") + "0004" + "0000");
    let mut nonsense: Vec<String> = [
        "",
        "0",
        "zzzz",
        "0001",
        "0003",
        "ffff",
        "0008ab",
        "+004",
        "Welcome!\n",
    ]
    .map(String::from)
    .to_vec();
    nonsense.push(line("ERR go away\n"));
    nonsense.push(line("") + "0000");
    nonsense.push(line(&format!("{one}\n")) + "0000");
    nonsense.push(line(&format!("{} refs/heads/main\0{can}", "x".repeat(40))) + "0000");
    nonsense.push(line(&format!("{one} refs/heads/main\0nothing")) + "0000");
    nonsense.push(first);
    nonsense.extend(packs);
    let session = server.session().await;
    for said in nonsense {
        server.say(said.clone());
        let failed = fetch(&session, &place("a.git", FILE), None, Limits::default())
            .await
            .err();
        assert!(
            matches!(failed, Some(Fail::Git(_) | Fail::Ended { .. })),
            "{said:?}: {failed:?}"
        );
    }
}

#[tokio::test]
async fn makes_the_trees_git_makes_of_the_same_files() {
    let server = Server::new();
    let repository = server.repository("trees.git");
    let session = server.session().await;
    let mut numbers = Numbers(41);
    // Names whose order as a folder is not their order as a file.
    let names = ["a", "a.b", "a-b", "a0", "ab", "A", "ä", "a b"];
    let mut files = std::collections::BTreeMap::<String, u64>::new();
    while files.len() < 40 {
        let deep = 1 + numbers.below(3);
        let path = (0..deep)
            .map(|_| names[numbers.below(names.len())])
            .collect::<Vec<_>>()
            .join("/");
        let clash = |other: &String| {
            other.starts_with(&format!("{path}/")) || path.starts_with(&format!("{other}/"))
        };
        if files.keys().any(clash) {
            continue;
        }
        let text = numbers.next();
        let mut held = get(&session, &place("trees.git", &path)).await;
        assert_eq!(held.file().is_some(), files.contains_key(&path));
        done(put(&session, &mut held, text.to_string().as_bytes()).await);
        files.insert(path, text);
    }
    for (path, text) in &files {
        let path = repository.work.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text.to_string()).unwrap();
    }
    git(&repository.work, &["add", "-A"]);
    assert_eq!(
        repository.git(&["rev-parse", "main^{tree}"]),
        git(&repository.work, &["write-tree"])
    );
    repository.sound();
}

#[tokio::test]
async fn takes_a_file_of_several_megabytes_both_ways() {
    let server = Server::new();
    let repository = some(&server);
    let mut numbers = Numbers(77);
    let mut large = || {
        (0..5_000_000)
            .map(|_| numbers.next() as u8)
            .collect::<Vec<u8>>()
    };
    let (first, second) = (large(), large());
    repository.commit(&[(FILE, &first)]);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    assert!(held.file() == Some(&first));
    let commit = done(put(&session, &mut held, &second).await);
    assert_eq!(repository.tip(), commit);
    assert!(get(&session, &place("some.git", FILE)).await.file() == Some(&second));
}

#[tokio::test]
async fn takes_no_more_than_it_lets_in_and_what_was_on_its_way() {
    let server = Server::new();
    let repository = some(&server);
    let mut numbers = Numbers(78);
    let large: Vec<u8> = (0..10_000_000).map(|_| numbers.next() as u8).collect();
    repository.commit(&[("large.bin", &large)]);
    let (stream, came) = server.relayed(usize::MAX, usize::MAX);
    let session = server.over(stream).await.unwrap();
    let limits = Limits {
        file: 1_000,
        all: 100_000,
    };
    let refused = fetch(&session, &place("some.git", FILE), None, limits)
        .await
        .err();
    let what = "the repository".to_string();
    assert_eq!(
        refused,
        Some(Fail::TooLarge {
            what,
            limit: 100_000
        })
    );
    // The connection is as good as before, and by then the server has heard that no more is wanted.
    for _ in 0..3 {
        assert_eq!(
            tip(&session, &place("some.git", FILE)).await,
            Ok(Some(id(&repository.tip())))
        );
    }
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    // A server may send 2 MB before it is let send more.
    let came = came.load(std::sync::atomic::Ordering::SeqCst);
    assert!(came < 2_400_000, "{came}");
}

/// Nothing here takes long: what does waits for ever.
async fn soon<T>(work: impl Future<Output = T>) -> T {
    let limit = std::time::Duration::from_secs(20);
    tokio::time::timeout(limit, work)
        .await
        .expect("it waits for something that does not come")
}

fn noise(seed: u64, size: usize) -> Vec<u8> {
    let mut numbers = Numbers(seed);
    (0..size).map(|_| numbers.next() as u8).collect()
}

#[tokio::test]
async fn a_push_ends_when_the_connection_does_in_the_middle_of_it() {
    let server = Server::new();
    let repository = some(&server);
    let before = repository.tip();
    for up in [100_000, 2_100_000, 3_000_000] {
        let (stream, _) = server.relayed(up, usize::MAX);
        let session = server.over(stream).await.unwrap();
        let mut held = get(&session, &place("some.git", FILE)).await;
        let pushed = soon(put(&session, &mut held, &noise(5, 5_000_000))).await;
        assert!(
            matches!(pushed, Err(Fail::Unsure { .. })),
            "{up}: {pushed:?}"
        );
        assert_eq!(repository.tip(), before);
    }
}

#[tokio::test]
async fn a_push_ends_when_the_server_ends_the_command_in_the_middle_of_it() {
    let server = Server::new();
    let repository = some(&server);
    let line = |text: &str| format!("{:04x}{text}", text.len() + 4);
    let report = line("unpack index-pack abnormal exit\n")
        + &line("ng refs/heads/main unpacker error\n")
        + "0000";
    let cut_off = line("\u{2}The disk is full.\n") + &line(&format!("\u{1}{report}"));
    let said = cut_off.clone() + "0000";
    let no = Pushed::Refused {
        why: "unpacker error".into(),
        words: "The disk is full.".into(),
    };
    for (does, refused) in [
        (Midway::Close(vec![]), false),
        (Midway::Eof(vec![]), false),
        (Midway::Close(cut_off.into_bytes()), true),
        (Midway::Close(said.clone().into_bytes()), true),
        (Midway::Eof(said.into_bytes()), true),
    ] {
        let session = server.session().await;
        let mut held = get(&session, &place("some.git", FILE)).await;
        server.midway(1_000_000, does);
        let pushed = soon(put(&session, &mut held, &noise(6, 5_000_000))).await;
        match refused {
            true => assert_eq!(pushed, Ok(no.clone())),
            false => assert!(matches!(pushed, Err(Fail::Unsure { .. })), "{pushed:?}"),
        }
        assert_eq!(held.commit(), Some(id(&repository.tip())));
    }
}

#[tokio::test]
async fn does_not_say_that_a_file_is_so_already_when_it_may_have_changed_it() {
    let server = Server::new();
    let repository = some(&server);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    server.go_silent(Silent::Connection);
    let pushed = put(&session, &mut held, b"new").await;
    let Err(Fail::Unsure { commit }) = pushed else {
        panic!("{pushed:?}")
    };
    server.go_silent(Silent::No);
    // It did arrive: the file is not as it was.
    let session = server.session().await;
    let moved = Ok(Pushed::MovedOn { now: Some(commit) });
    assert_eq!(put(&session, &mut held, b"{\"a\":1}\n").await, moved);
    // Nor is it after the word that somebody else changed it.
    assert_eq!(put(&session, &mut held, b"{\"a\":1}\n").await, moved);
    // The same again is the commit that is there.
    assert_eq!(
        put(&session, &mut held, b"new").await,
        Ok(Pushed::Done(commit))
    );
    assert_eq!(put(&session, &mut held, b"new").await, Ok(Pushed::Same));
    assert_eq!(repository.tip(), commit.to_string());
}

#[tokio::test]
async fn asks_whether_a_file_is_so_already_when_it_does_not_know_and_then_makes_no_commit() {
    let server = Server::new();
    let repository = some(&server);
    let before = repository.tip();
    let (stream, _) = server.relayed(1_000_000, usize::MAX);
    let mut held = get(
        &server.over(stream).await.unwrap(),
        &place("some.git", FILE),
    )
    .await;
    let (stream, _) = server.relayed(1_000_000, usize::MAX);
    let lost = server.over(stream).await.unwrap();
    let pushed = soon(put(&lost, &mut held, &noise(8, 3_000_000))).await;
    assert!(matches!(pushed, Err(Fail::Unsure { .. })), "{pushed:?}");
    // It did not arrive.
    let session = server.session().await;
    let asked = server.commands().len();
    assert_eq!(
        put(&session, &mut held, b"{\"a\":1}\n").await,
        Ok(Pushed::Same)
    );
    assert_eq!(server.commands().len(), asked + 1, "it asked");
    assert_eq!(
        put(&session, &mut held, b"{\"a\":1}\n").await,
        Ok(Pushed::Same)
    );
    // What was sent before may still arrive: it asks each time.
    assert_eq!(server.commands().len(), asked + 2);
    // From this commit on there is nothing that could.
    done(put(&session, &mut held, b"2").await);
    let asked = server.commands().len();
    assert_eq!(put(&session, &mut held, b"2").await, Ok(Pushed::Same));
    assert_eq!(server.commands().len(), asked);
    assert_eq!(repository.git(&["rev-parse", "main^"]), before);
}

#[tokio::test]
async fn a_push_given_up_on_may_arrive_after_others_and_after_a_fetch() {
    let server = Server::new();
    let repository = some(&server);
    let before = Some(id(&repository.tip()));
    let script = "mkdir first || exit 1; while [ ! -e go ]; do sleep 0.02; done";
    repository.hook("pre-receive", script);
    let there = |name: &'static str| {
        let path = repository.bare.join(name);
        async move {
            while !path.exists() {
                tokio::time::sleep(std::time::Duration::from_millis(5)).await;
            }
        }
    };
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    tokio::select! {
        pushed = put(&session, &mut held, b"new") => panic!("{pushed:?}"),
        () = soon(there("first")) => {}
    }
    let session = server.session().await;
    let refused = put(&session, &mut held, b"other").await;
    assert!(matches!(refused, Ok(Pushed::Refused { .. })), "{refused:?}");
    let mut held = fetch(
        &session,
        &place("some.git", FILE),
        Some(held),
        Limits::default(),
    )
    .await
    .unwrap();
    assert_eq!(held.commit(), before);
    let old = b"{\"a\":1}\n";
    assert_eq!(put(&session, &mut held, old).await, Ok(Pushed::Same));
    std::fs::write(repository.bare.join("go"), "").unwrap();
    soon(async {
        while Some(id(&repository.tip())) == before {
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }
    })
    .await;
    let now = Some(id(&repository.tip()));
    assert_eq!(
        put(&session, &mut held, old).await,
        Ok(Pushed::MovedOn { now })
    );
}

#[tokio::test]
async fn a_push_given_up_on_may_have_arrived_too() {
    let server = Server::new();
    let repository = some(&server);
    // The server takes it and is slow to say so.
    repository.hook("post-receive", "touch arrived; sleep 3");
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    let arrived = async {
        while !repository.bare.join("arrived").exists() {
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }
    };
    tokio::select! {
        pushed = put(&session, &mut held, b"new") => panic!("{pushed:?}"),
        () = soon(arrived) => {}
    }
    let now = Some(id(&repository.tip()));
    let session = server.session().await;
    assert_eq!(
        put(&session, &mut held, b"{\"a\":1}\n").await,
        Ok(Pushed::MovedOn { now })
    );
}

#[tokio::test]
async fn a_connection_that_is_lost_while_it_signs_in_is_no_refusal() {
    let server = Server::new();
    let (stream, came) = server.relayed(usize::MAX, usize::MAX);
    server.over(stream).await.unwrap();
    let whole = came.load(std::sync::atomic::Ordering::SeqCst);
    assert!(whole > 600, "{whole}");
    let mut lost = 0;
    for down in (0..whole).step_by(whole / 60) {
        let (stream, _) = server.relayed(usize::MAX, down);
        match soon(server.over(stream)).await.err() {
            Some(Fail::Connection(_)) => lost += 1,
            None => {}
            other => panic!("after {down} of {whole} bytes: {other:?}"),
        }
    }
    assert!(lost > 50, "{lost}");
}

fn not_let_in(said: &str) -> Fail {
    Fail::NotLetIn { said: said.into() }
}

#[tokio::test]
async fn a_refusal_is_one_whatever_way_in_it_names_and_when_the_server_hangs_up_after_it() {
    let mut server = Server::new();
    let print = server.fingerprint();
    let sets: [fn(&mut russh::server::Config); 2] = [
        |config| config.methods = [russh::MethodKind::PublicKey].as_slice().into(),
        |config| config.methods = [].as_slice().into(),
    ];
    for setup in sets {
        server.setup = setup;
        let refused = server.connect(&mut key(2), Some(&print)).await.err();
        assert_eq!(refused, Some(not_let_in("")));
    }
    for setup in sets {
        server.setup = setup;
        let stream = support::NoGoodbye(server.stream());
        let refused = Session::connect(stream, "git", &mut key(2), Some(&print)).await;
        assert_eq!(refused.err(), Some(not_let_in("")));
    }
    // It closes the connection right after the last byte of its answer.
    for setup in sets {
        server.setup = setup;
        let (stream, came) = server.relayed(usize::MAX, usize::MAX);
        let refused = Session::connect(stream, "git", &mut key(2), Some(&print)).await;
        assert_eq!(refused.err(), Some(not_let_in("")));
        let whole = came.load(std::sync::atomic::Ordering::SeqCst);
        for _ in 0..20 {
            let (stream, _) = server.relayed(usize::MAX, whole);
            let refused = Session::connect(stream, "git", &mut key(2), Some(&print)).await;
            assert_eq!(refused.err(), Some(not_let_in("")));
        }
    }
}

#[tokio::test]
async fn passes_on_why_the_server_hung_up_in_place_of_an_answer() {
    let mut server = Server::new();
    let ended = |said: &str| Fail::Connection(format!("the server ended it: {said}"));
    let words = "Too many\nof you";
    for (reason, why) in [
        (14, not_let_in(words)),
        (15, not_let_in(words)),
        (2, ended("Too many\nof you (ProtocolError)")),
        (12, ended("Too many\nof you (TooManyConnections)")),
    ] {
        server.hangs_up = Some((reason, words));
        assert_eq!(server.over(server.stream()).await.err(), Some(why.clone()));
        let print = server.fingerprint();
        let stream = support::NoGoodbye(server.stream());
        let refused = Session::connect(stream, "git", &mut key(MINE), Some(&print)).await;
        assert_eq!(refused.err(), Some(why));
    }
}

#[tokio::test]
async fn a_connection_that_is_lost_while_it_fetches_is_no_answer_of_the_servers() {
    let server = Server::new();
    let repository = some(&server);
    repository.commit(&[("large.bin", &noise(9, 1_000_000))]);
    for down in [3_000, 100_000, 900_000] {
        let (stream, _) = server.relayed(usize::MAX, down);
        let failed = match server.over(stream).await {
            Ok(session) => soon(fetch(
                &session,
                &place("some.git", FILE),
                None,
                Limits::default(),
            ))
            .await
            .err(),
            Err(why) => Some(why),
        };
        assert!(
            matches!(failed, Some(Fail::Connection(_))),
            "{down}: {failed:?}"
        );
    }
}

/// A commit of these entries (mode, name, id), as somebody's old program wrote them.
fn raw_commit(repository: &Repository, entries: &[(&str, &str, &str)]) -> String {
    let tree = raw_tree(repository, entries);
    let commit = repository.git(&["commit-tree", "-m", "Old", &tree]);
    repository.git(&["update-ref", "refs/heads/main", &commit]);
    commit
}

fn raw_tree(repository: &Repository, entries: &[(&str, &str, &str)]) -> String {
    let bytes: Vec<u8> = entries
        .iter()
        .flat_map(|(mode, name, hex)| {
            [mode.as_bytes(), b" ", name.as_bytes(), b"\0", &id(hex).0].concat()
        })
        .collect();
    let file = repository.bare.join("raw-tree");
    std::fs::write(&file, bytes).unwrap();
    repository.git(&[
        "hash-object",
        "-t",
        "tree",
        "--literally",
        "-w",
        file.to_str().unwrap(),
    ])
}

#[tokio::test]
async fn takes_a_folder_for_one_as_old_programs_wrote_them() {
    let server = Server::new();
    let repository = some(&server);
    let file = repository.git(&["rev-parse", "main:README.md"]);
    let inner = raw_tree(&repository, &[("100644", "w.json", &file)]);
    let before = raw_commit(
        &repository,
        &[
            ("100644", "a.b", &file),
            ("040000", "a", &inner),
            ("040000", "untouched", &inner),
            ("100644", "z", &file),
        ],
    );
    // It looks at what is new as strictly as git can.
    repository.git(&["config", "receive.fsckObjects", "true"]);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", "a/w.json")).await;
    assert_eq!(held.file(), Some(&b"# Some\n"[..]));
    done(put(&session, &mut held, b"{}\n").await);
    assert_eq!(
        repository.git(&["diff", "--name-status", &before, "main"]),
        "M\ta/w.json"
    );
    let raw = std::process::Command::new("git")
        .args(["cat-file", "tree", "main^{tree}"])
        .current_dir(&repository.bare)
        .output()
        .unwrap()
        .stdout;
    // As git writes them itself.
    let names: Vec<&[u8]> = [
        &b"100644 a.b\0"[..],
        b"40000 a\0",
        b"40000 untouched\0",
        b"100644 z\0",
    ]
    .to_vec();
    let mut at = 0;
    for name in names {
        assert_eq!(&raw[at..][..name.len()], name);
        at += name.len() + 20;
    }

    let hidden = raw_tree(&repository, &[("160000", "lib", &before)]);
    raw_commit(
        &repository,
        &[("040000", "a", &hidden), ("100644", "z", &file)],
    );
    let refused = fetch(&session, &place("some.git", "z"), None, Limits::default())
        .await
        .err();
    assert_eq!(refused, Some(Fail::Submodule("a/lib".into())));
}

#[tokio::test]
async fn fetches_anew_where_what_is_new_is_more_than_all_there_is() {
    let server = Server::new();
    let repository = some(&server);
    let session = server.session().await;
    let limits = Limits {
        file: 1_000,
        all: 100_000,
    };
    let at = place("some.git", FILE);
    let held = fetch(&session, &at, None, limits).await.unwrap();
    // A large file that came and went again: only what goes from commit to commit has it.
    repository.commit(&[("large.bin", &noise(10, 200_000))]);
    std::fs::remove_file(repository.work.join("large.bin")).unwrap();
    let now = repository.commit(&[(FILE, b"{\"a\":9}\n")]);
    assert!(fetch(&session, &at, None, limits).await.is_ok());
    let held = fetch(&session, &at, Some(held), limits).await.unwrap();
    assert_eq!(
        (held.commit(), held.file()),
        (Some(id(&now)), Some(&b"{\"a\":9}\n"[..]))
    );
}

#[tokio::test]
async fn goes_on_when_the_keys_are_exchanged_again() {
    let mut server = Server::new();
    server.setup = |config| {
        config.limits.rekey_write_limit = 200_000;
        config.limits.rekey_read_limit = 200_000;
    };
    let repository = some(&server);
    let (first, second) = (noise(11, 1_500_000), noise(12, 1_500_000));
    repository.commit(&[(FILE, &first)]);
    let session = server.session().await;
    let mut held = get(&session, &place("some.git", FILE)).await;
    assert!(held.file() == Some(&first));
    let commit = done(soon(put(&session, &mut held, &second)).await);
    assert_eq!(repository.tip(), commit);
}
