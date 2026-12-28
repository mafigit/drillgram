//! What is held between two pushes.
use super::*;
use crate::support::Server;

#[tokio::test]
async fn holds_no_more_after_many_pushes_than_after_a_fetch() {
    let server = Server::new();
    let repository = server.repository("some.git");
    repository.commit(&[("a/b/c.json", b"0"), ("a/other", b"x"), ("d/e", b"y")]);
    let session = server.session().await;
    let place = Place::new("some.git", "main", "a/b/c.json").unwrap();
    let mut held = fetch(&session, &place, None, Limits::default())
        .await
        .unwrap();
    let author = Author::new("Ada", "ada@example.invalid").unwrap();
    for n in 1..=10 {
        let file = n.to_string();
        let change = Change {
            file: file.as_bytes(),
            author: &author,
            message: "One more",
            when: n,
        };
        assert!(matches!(
            push(&session, &mut held, &change).await,
            Ok(Pushed::Done(_))
        ));
    }
    let fresh = fetch(&session, &place, None, Limits::default())
        .await
        .unwrap();
    assert_eq!(held.objects.len(), fresh.objects.len());
    assert!(held.objects == fresh.objects);
    assert_eq!((held.commit, held.file), (fresh.commit, fresh.file));
}
