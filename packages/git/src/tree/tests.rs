//! Trees made to be a burden, and trees as old programs wrote them.
use super::*;
use crate::counted;

fn entry(mode: &str, name: &str, id: Id) -> Vec<u8> {
    [mode.as_bytes(), b" ", name.as_bytes(), b"\0", &id.0].concat()
}

fn add(objects: &mut Objects, data: Vec<u8>) -> Id {
    let id = id_of(Kind::Tree, &data);
    objects.insert(id, (Kind::Tree, data));
    id
}

const SOME: Id = Id([9; 20]);

/// One folder with a long name, and in it many small ones.
fn wide(name: usize, many: usize, last: Option<Vec<u8>>) -> (Objects, Id) {
    let mut objects = Objects::new();
    let mut folders = vec![];
    for n in 0..many {
        let small = add(&mut objects, entry("100644", &format!("f{n}"), SOME));
        folders.extend(entry("40000", &format!("d{n}"), small));
    }
    folders.extend(last.unwrap_or_default());
    let inner = add(&mut objects, folders);
    let root = add(&mut objects, entry("40000", &"x".repeat(name), inner));
    (objects, root)
}

#[test]
fn walks_folders_with_long_names_in_little_memory() {
    let (objects, root) = wide(60_000, 5_000, None);
    let whole: usize = objects.values().map(|(_, data)| data.len()).sum();
    let (all, most) = counted::most(|| all(&objects, root));
    assert_eq!(all.unwrap().len(), 5_002);
    assert!(most < 4 * whole, "{most} for {whole}");
}

#[test]
fn stops_at_the_first_folder_that_did_not_come() {
    let mut objects = Objects::new();
    let folders = (0..50_000u32).flat_map(|n| {
        let mut id = [1; 20];
        id[..4].copy_from_slice(&n.to_be_bytes());
        entry("40000", &n.to_string(), Id(id))
    });
    let folders = folders.collect();
    let root = add(&mut objects, folders);
    let (all, most) = counted::most(|| all(&objects, root));
    assert!(matches!(all, Err(Fail::Git(_))));
    assert!(most < 10_000, "{most}");
}

#[test]
fn names_a_submodule_by_its_path_and_a_long_one_by_its_end() {
    let submodule = || Some(entry("160000", "lib", SOME));
    let (objects, root) = wide(3, 2, submodule());
    assert_eq!(
        all(&objects, root).err(),
        Some(Fail::Submodule("xxx/lib".into()))
    );
    let (objects, root) = wide(60_000, 2, submodule());
    let Err(Fail::Submodule(path)) = all(&objects, root) else {
        panic!()
    };
    assert!(
        path.ends_with("x/lib") && path.len() < 5_000,
        "{}",
        path.len()
    );
}

#[test]
fn takes_a_mode_for_the_number_it_is() {
    for (mode, folder, as_written) in [
        ("40000", true, "40000"),
        ("040000", true, "40000"),
        ("0040000", true, "40000"),
        ("40755", true, "40000"),
        ("100644", false, "100644"),
        ("0100755", false, "100755"),
        ("00120000", false, "120000"),
    ] {
        let mut objects = Objects::new();
        let inner = add(&mut objects, entry("100644", "f", SOME));
        // Where a folder stands: after "a.b", as if it were "a/". A file: before it.
        let with = |mode, z| {
            let (first, second) = (entry("100644", "a.b", SOME), entry(mode, "a", inner));
            let z = entry("100644", "z", z);
            match folder {
                true => [first, second, z].concat(),
                false => [second, first, z].concat(),
            }
        };
        let root = add(&mut objects, with(mode, SOME));
        let made = with_file(&objects, Some(root), "z", Id([8; 20])).unwrap();
        let wanted = with(as_written, Id([8; 20]));
        assert_eq!(made, [(Kind::Tree, wanted)], "{mode}");
        assert_eq!(find(&objects, root, "a/f").is_ok(), folder, "{mode}");
        let file = as_written.starts_with("100");
        assert_eq!(find(&objects, root, "a").is_ok(), file, "{mode}");
        assert_eq!(
            all(&objects, root).unwrap().len(),
            if folder { 2 } else { 1 },
            "{mode}"
        );
    }
    // What git itself takes for a submodule: whatever is no file, folder or link.
    for mode in ["160000", "0160000", "160755", "0", "20000"] {
        let mut objects = Objects::new();
        let root = add(&mut objects, entry(mode, "lib", SOME));
        assert_eq!(
            all(&objects, root).err(),
            Some(Fail::Submodule("lib".into())),
            "{mode}"
        );
    }
    for mode in ["", "4000x", "8", "-1", "+40000", "77777777777777777777"] {
        let mut objects = Objects::new();
        let root = add(&mut objects, entry(mode, "a", SOME));
        let broken = Some(Fail::Git("a broken tree".into()));
        assert_eq!(all(&objects, root).err(), broken, "{mode}");
    }
}
