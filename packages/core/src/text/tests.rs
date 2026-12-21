use super::card;
use super::fonts::{embedded_files, fonts};
use super::itemise::{Source, blanks, clusters, runs};
use super::*;

/// What a closure lays out once the client has measured every run it needs, as a client answers:
/// `client` gives a run's width.
fn settled<T>(
    widths: &mut ClientWidths,
    client: impl Fn(Role, &str) -> f64,
    layout: impl Fn(&Measure) -> T,
) -> T {
    for _ in 0..10 {
        let measure = Measure::new(widths);
        let laid = layout(&measure);
        let needs = measure.needs();
        if needs.is_empty() {
            return laid;
        }
        for (role, run) in needs {
            widths.give(role, &run, client(role, &run));
        }
    }
    panic!("the client was asked again and again")
}

/// A client that measures every cluster 8 px wide.
fn eight_a_cluster(_: Role, run: &str) -> f64 {
    8.0 * clusters(run).len() as f64
}

fn width(role: Role, text: &str) -> f64 {
    settled(&mut ClientWidths::new(), eight_a_cluster, |m| {
        m.width(role, text)
    })
}

const LATIN: Source = Source::Face(4);

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-9
}

#[test]
fn every_instance_of_faces_json_is_embedded_and_nothing_else() {
    let described: serde_json::Value =
        serde_json::from_str(include_str!("../../fonts/faces.json")).unwrap();
    let mut named: Vec<String> = ["sans", "mono"]
        .iter()
        .flat_map(|family| {
            described["families"][family]["faces"]
                .as_array()
                .unwrap()
                .clone()
        })
        .flat_map(|face| {
            face["files"]
                .as_object()
                .unwrap()
                .values()
                .map(|file| file.as_str().unwrap().to_string())
                .collect::<Vec<_>>()
        })
        .collect();
    named.sort();
    let mut embedded: Vec<String> = embedded_files()
        .iter()
        .map(|name| name.to_string())
        .collect();
    embedded.sort();
    assert_eq!(named, embedded);
    assert_eq!(fonts().faces(Family::Sans).len(), 5);
    assert_eq!(fonts().faces(Family::Mono).len(), 6);
}

#[test]
fn every_role_has_a_name_of_its_own_and_its_font() {
    let names: std::collections::HashSet<&str> = Role::all().map(Role::name).collect();
    assert_eq!(names.len(), 19);
    for role in Role::all() {
        assert_eq!(Role::named(role.name()), Some(role));
    }
    assert_eq!(Role::named("Name"), None);
    assert_eq!(
        Role::Name.font(),
        Font {
            family: Family::Sans,
            weight: 600,
            size: 15.0
        }
    );
    assert_eq!(
        Role::Type.font(),
        Font {
            family: Family::Mono,
            weight: 400,
            size: 10.0
        }
    );
}

#[test]
fn a_letter_is_as_wide_as_the_instance_of_its_weight_says() {
    // Advances of "n" in the instances (units of 8192 an em): 4760 at 400, 4842 at 500, 4924 at 600.
    assert!(close(width(Role::Description, "n"), 4760.0 * 11.0 / 8192.0));
    assert!(close(width(Role::Label, "n"), 4842.0 * 12.0 / 8192.0));
    assert!(close(width(Role::Name, "n"), 4924.0 * 15.0 / 8192.0));
    // Geist Mono: every glyph 0.6 em, which is 4915 units of 8192 (4915.2 rounded).
    assert!(close(
        width(Role::Type, "0000"),
        4.0 * 4915.0 * 10.0 / 8192.0
    ));
    assert!(close(
        width(Role::Badge, "x3"),
        2.0 * 4915.0 * 10.0 / 8192.0
    ));
}

#[test]
fn pairs_are_kerned_within_a_run() {
    let apart = width(Role::Name, "T") + width(Role::Name, "o");
    assert!(
        width(Role::Name, "To") < apart - 0.1,
        "To kerned: {} against {apart}",
        width(Role::Name, "To")
    );
}

#[test]
fn blanks_are_as_canvas_has_them() {
    assert_eq!(blanks("a\tb\nc\rd\u{c}e"), "a b c d e");
    assert_eq!(
        blanks("a\u{b}b"),
        "a\u{b}b",
        "a vertical tab is not ASCII white space"
    );
    for blank in ["\t", "\n", "\r", "\u{c}"] {
        assert!(close(
            width(Role::Description, &format!("a{blank}b")),
            width(Role::Description, "a b")
        ));
    }
    // Geist has no glyph for these; canvas (HarfBuzz) gives them a share of the em.
    assert!(
        close(width(Role::Description, "\u{2002}"), 5.5),
        "an en space: half an em"
    );
    assert!(
        close(width(Role::Description, "\u{2003}"), 11.0),
        "an em space: an em"
    );
    assert!(
        close(width(Role::Description, "\u{2009}"), 1638.0 * 11.0 / 8192.0),
        "a thin space: a fifth of an em, in whole units (1638.4 of 8192)"
    );
    assert!(close(
        width(Role::Name, "a\u{2003}b"),
        width(Role::Name, "a") + 15.0 + width(Role::Name, "b")
    ));
}

#[test]
fn clusters_are_unicodes_extended_grapheme_clusters() {
    assert_eq!(
        clusters("👨\u{200d}👩\u{200d}👧"),
        ["👨\u{200d}👩\u{200d}👧"]
    );
    assert_eq!(clusters("🇩🇪🇫🇷"), ["🇩🇪", "🇫🇷"]);
    assert_eq!(clusters("e\u{301}x"), ["e\u{301}", "x"]);
    assert_eq!(clusters("👍🏽!"), ["👍🏽", "!"]);
    assert_eq!(clusters("\r\n"), ["\r\n"]);
}

#[test]
fn each_cluster_goes_to_the_face_whose_range_and_glyphs_hold_it() {
    assert_eq!(runs(Family::Sans, "Hello"), [(LATIN, "Hello")]);
    // The CSS's faces: cyrillic-ext, cyrillic, vietnamese, latin-ext, latin.
    assert_eq!(
        runs(Family::Sans, "Hello мир"),
        [(LATIN, "Hello "), (Source::Face(1), "мир")]
    );
    assert_eq!(
        runs(Family::Sans, "Việt"),
        [(LATIN, "Vi"), (Source::Face(2), "ệ"), (LATIN, "t")]
    );
    assert_eq!(
        runs(Family::Sans, "Łódź"),
        [
            (Source::Face(3), "Ł"),
            (LATIN, "ód"),
            (Source::Face(3), "ź")
        ]
    );
    assert_eq!(
        runs(Family::Sans, "数据库 db"),
        [(Source::Client, "数据库"), (LATIN, " db")]
    );
    assert_eq!(
        runs(Family::Sans, "αβ"),
        [(Source::Client, "αβ")],
        "Geist draws no Greek"
    );
    // A base and a mark no one face holds both of are the client's, together.
    assert_eq!(
        runs(Family::Sans, "e\u{301}"),
        [(Source::Client, "e\u{301}")]
    );
    assert_eq!(
        runs(Family::Sans, "a👍🏽b"),
        [(LATIN, "a"), (Source::Client, "👍🏽"), (LATIN, "b")]
    );
    // A hyphen Geist has no glyph for, though its range holds it.
    assert_eq!(
        runs(Family::Sans, "a\u{2010}b"),
        [(LATIN, "a"), (Source::Client, "\u{2010}"), (LATIN, "b")]
    );
    // A letter two faces hold is the last declared one's, as in the browsers: Ă is in Vietnamese
    // and Latin Extended.
    assert_eq!(
        runs(Family::Sans, "Ăn"),
        [(Source::Face(3), "Ă"), (LATIN, "n")]
    );
    // An en space has no glyph either, but is made up from the space: the latin face's.
    assert_eq!(runs(Family::Sans, "a\u{2002}b"), [(LATIN, "a\u{2002}b")]);
    // Geist Mono has a face more, for box drawing.
    assert_eq!(runs(Family::Mono, "─┼─"), [(Source::Face(2), "─┼─")]);
}

#[test]
fn the_client_measures_what_no_face_draws_once_a_role_and_run() {
    let mut widths = ClientWidths::new();
    {
        let measure = Measure::new(&widths);
        assert!(
            measure
                .width(Role::Description, "Hi 数据 and 数据")
                .is_infinite()
        );
        assert!(measure.width(Role::Name, "数据").is_infinite());
        assert_eq!(
            measure.needs(),
            [
                (Role::Description, "数据".to_string()),
                (Role::Name, "数据".to_string())
            ]
        );
    }
    widths.give(Role::Description, "数据", 22.0);
    let measure = Measure::new(&widths);
    let latin = measure.width(Role::Description, "Hi ");
    assert!(close(
        measure.width(Role::Description, "Hi 数据"),
        latin + 22.0
    ));
    assert!(measure.needs().is_empty());
    // Another role is another font: its width is asked for anew.
    assert!(measure.width(Role::Name, "数据").is_infinite());
    assert_eq!(measure.needs(), [(Role::Name, "数据".to_string())]);
}

/// Whether a line starts with a mark, or a cluster of the text is cut across lines.
fn whole_clusters(text: &str, lines: &[String]) {
    let all: Vec<&str> = clusters(text)
        .into_iter()
        .filter(|c| !c.chars().all(crate::js::is_space))
        .collect();
    let laid: Vec<&str> = lines
        .iter()
        .flat_map(|line| clusters(line))
        .filter(|c| !c.chars().all(crate::js::is_space))
        .collect();
    assert_eq!(all, laid, "every cluster whole, in order: {lines:?}");
    for line in lines {
        let first = line.chars().next().unwrap();
        assert!(
            !matches!(first, '\u{300}'..='\u{36f}' | '\u{200d}' | '\u{1f3fb}'..='\u{1f3ff}'),
            "a line starts with a mark: {line:?}"
        );
    }
}

#[test]
fn a_word_too_long_breaks_between_clusters_never_inside_one() {
    let mut widths = ClientWidths::new();
    for (text, width) in [
        (
            "👨\u{200d}👩\u{200d}👧👨\u{200d}👩\u{200d}👧👨\u{200d}👩\u{200d}👧",
            20.0,
        ),
        ("🇩🇪🇫🇷🇮🇹🇪🇸", 20.0),
        ("e\u{301}e\u{301}e\u{301}e\u{301}e\u{301}e\u{301}", 20.0),
        ("👍🏽👍🏽👍🏽👍🏽", 10.0),
        (
            "Supercalifragilistic👨\u{200d}👩\u{200d}👧expialidocious",
            30.0,
        ),
    ] {
        let lines = settled(&mut widths, eight_a_cluster, |m| {
            wrap(m, Role::Description, text, width, None)
        });
        assert!(lines.len() > 1, "{text} is broken: {lines:?}");
        whole_clusters(text, &lines);
    }
    // At 20 px two of the 8 px clusters fit a line.
    let lines = settled(&mut widths, eight_a_cluster, |m| {
        wrap(m, Role::Description, "🇩🇪🇫🇷🇮🇹🇪🇸", 20.0, None)
    });
    assert_eq!(lines, ["🇩🇪🇫🇷", "🇮🇹🇪🇸"]);
    // A client that measures a cluster's part narrower than the cluster (as a browser does a
    // family without its last member): a cluster that does not fit is still not cut.
    let eight_a_char = |_: Role, run: &str| 8.0 * run.chars().count() as f64;
    let mut widths = ClientWidths::new();
    for text in ["👨\u{200d}👩\u{200d}👧👨\u{200d}👩\u{200d}👧", "👍🏽👍🏽👍🏽"]
    {
        let lines = settled(&mut widths, eight_a_char, |m| {
            wrap(m, Role::Description, text, 20.0, None)
        });
        whole_clusters(text, &lines);
        let cut = settled(&mut widths, eight_a_char, |m| {
            truncate(m, Role::Description, text, 20.0)
        });
        // A whole cluster and the ellipsis are wider than 20 px, a part of one would not be.
        assert_eq!(cut, "…", "{text}");
    }
}

#[test]
fn words_go_onto_a_line_while_they_fit_as_text_ts_puts_them() {
    let mut widths = ClientWidths::new();
    let w = |text: &str| width(Role::Description, text);
    let lines = settled(&mut widths, eight_a_cluster, |m| {
        wrap(
            m,
            Role::Description,
            "  Order  service\tnotifies the\ncustomer ",
            w("Order service"),
            None,
        )
    });
    assert_eq!(lines, ["Order service", "notifies the", "customer"]);
    // At most two lines: the second cut with "…".
    let lines = settled(&mut widths, eight_a_cluster, |m| {
        wrap(
            m,
            Role::Description,
            "Order service notifies the customer",
            w("Order service"),
            Some(2),
        )
    });
    assert_eq!(lines.len(), 2);
    assert_eq!(lines[0], "Order service");
    assert!(
        lines[1].ends_with('…') && lines[1].starts_with("notifies"),
        "{lines:?}"
    );
    assert!(
        settled(&mut widths, eight_a_cluster, |m| wrap(
            m,
            Role::Description,
            " \t ",
            100.0,
            None
        ))
        .is_empty()
    );
    assert!(
        settled(&mut widths, eight_a_cluster, |m| wrap(
            m,
            Role::Description,
            "a b",
            100.0,
            Some(0)
        ))
        .is_empty()
    );
}

#[test]
fn a_cut_ends_in_an_ellipsis_after_whole_clusters_and_no_blank() {
    let mut widths = ClientWidths::new();
    let w = |text: &str| width(Role::Description, text);
    let cut = |text: &str, width: f64, widths: &mut ClientWidths| {
        settled(widths, eight_a_cluster, |m| {
            truncate(m, Role::Description, text, width)
        })
    };
    assert_eq!(
        cut("Hello world", w("Hello world"), &mut widths),
        "Hello world",
        "a text that fits stays"
    );
    assert_eq!(
        cut("Hello world", w("Hello w…") - 0.01, &mut widths),
        "Hello…",
        "the blank before the ellipsis goes"
    );
    assert_eq!(cut("Hello world", w("Hello w…"), &mut widths), "Hello w…");
    let family = "ab👨\u{200d}👩\u{200d}👧cd";
    assert_eq!(
        cut(family, w("ab") + 8.0 + w("…") - 0.01, &mut widths),
        "ab…",
        "never half a family"
    );
    assert_eq!(
        cut(family, w("ab") + 8.0 + w("…"), &mut widths),
        "ab👨\u{200d}👩\u{200d}👧…"
    );
    assert_eq!(
        cut("e\u{301}e\u{301}e\u{301}", 8.0 + w("…"), &mut widths),
        "e\u{301}…",
        "never a base without its mark"
    );
    assert_eq!(
        cut("Hello", 0.0, &mut widths),
        "…",
        "nothing fits: the ellipsis alone"
    );
}

#[test]
fn nothing_kerns_across_a_zero_width_space_or_a_soft_hyphen() {
    // The browsers shape the words on either side apart: "o" and "w" kern, but not across.
    assert!(
        width(Role::Description, "ow")
            < width(Role::Description, "o") + width(Role::Description, "w") - 0.1
    );
    for between in ["\u{200b}", "\u{ad}"] {
        let apart = width(Role::Description, "zero") + width(Role::Description, "width");
        assert!(
            close(
                width(Role::Description, &format!("zero{between}width")),
                apart
            ),
            "{between:?}"
        );
    }
}

fn card(name: &str, kind: &str, description: Option<&str>) -> card::CardText {
    serde_json::from_value(
        serde_json::json!({ "name": name, "kind": kind, "description": description, "icons": 0 }),
    )
    .unwrap()
}

fn room(card: &card::CardText) -> Result<crate::model::Size, &'static str> {
    settled(&mut ClientWidths::new(), eight_a_cluster, |m| {
        card::card_room(m, card)
    })
}

fn height(card: &card::CardText) -> f64 {
    room(card).unwrap().height
}

#[test]
fn a_card_of_a_name_alone_or_a_short_text_is_a_card() {
    assert_eq!(
        room(&card("Online Shop", "softwareSystem", None)),
        Ok(crate::boxes::CARD)
    );
    assert_eq!(
        room(&card("Online Shop", "softwareSystem", Some(""))),
        Ok(crate::boxes::CARD)
    );
    assert_eq!(
        room(&card(
            "Online Shop",
            "softwareSystem",
            Some("Sells things.")
        )),
        Ok(crate::boxes::CARD)
    );
}

#[test]
fn a_card_grows_with_its_text_in_steps_of_the_grid_up_to_480() {
    let lines = |n: usize| {
        (0..n)
            .map(|i| char::from(b'a' + (i % 26) as u8).to_string())
            .collect::<Vec<_>>()
            .join("\n")
    };
    // Border 2, padding 24, a name's line 18.75, 4 apart, ten lines of 15.125, the kind's 12.5:
    // 212.5, 213 as offsetHeight rounds it, 6 of air: 219, so 220.
    assert_eq!(height(&card("Shop", "container", Some(&lines(10)))), 220.0);
    // Nine lines: 197.375, 197 + 6, so 220; a plain box has no kind's line: 184.875, 185 + 6, 200.
    assert_eq!(height(&card("Shop", "container", Some(&lines(9)))), 220.0);
    assert_eq!(height(&card("Shop", "box", Some(&lines(9)))), 200.0);
    // Two paragraphs are 0.45 em apart: 2 + 24 + 18.75 + 4 + 2 × 15.125 + 4.95 + 12.5 = 96.45.
    assert_eq!(height(&card("Shop", "container", Some("a\n\nb"))), 120.0);
    assert_eq!(
        height(&card("Shop", "container", Some(&lines(40)))),
        card::MAX_CARD_HEIGHT
    );
    // A line too long for the card wraps.
    let long = "word ".repeat(80);
    assert!(height(&card("Shop", "container", Some(&long))) > 200.0);
}

#[test]
fn a_word_too_long_for_a_name_stays_one_line_and_icons_take_room_beside_it() {
    let one = height(&card("Shop", "container", Some(&"x\n".repeat(7))));
    let unbroken = height(&card(
        &"Supercalifragilistic".repeat(3),
        "container",
        Some(&"x\n".repeat(7)),
    ));
    assert_eq!(one, unbroken, "a word too long for the line is one line");
    let name = "Order Fulfilment Service";
    let mut beside: card::CardText = card(name, "container", Some(&"x\n".repeat(6)));
    let plain = height(&beside);
    beside.icons = 3;
    assert!(
        height(&beside) > plain,
        "three icons narrow the name to two lines"
    );
}

#[test]
fn a_card_breaks_its_lines_where_the_browsers_do() {
    // At a width nothing fits in, every place a line may break makes one line more. Measured in
    // Chromium and WebKit (their line breaker, ICU's tailoring of UAX #14).
    let lines = |text: &str| {
        settled(&mut ClientWidths::new(), eight_a_cluster, |m| {
            Ok::<_, &str>(card::css_lines(m, Role::Name, text, 1.0, false))
        })
        .unwrap()
    };
    for (text, expected) in [
        ("aa-bb", 2),
        ("e-mail", 2),
        ("12-21", 2),
        ("aa-12", 2),
        ("-aa", 2),
        ("x -aa", 3),
        ("aa--bb", 3),
        ("aa\u{2013}bb", 2),
        ("aa\u{2014}bb", 3),
        ("a\u{2010}b", 2),
        ("a?b", 2),
        ("a\u{2026}b", 2),
        ("a\u{200b}b", 2),
        ("aa/bb", 1),
        ("Pub/Sub", 1),
        ("a.b", 1),
        ("a,b", 1),
        ("a!b", 1),
        ("a\u{a0}b", 1),
        ("a-)", 1),
        ("a-/b", 1),
        ("a?-b", 3),
        ("a-?b", 2),
        ("a\u{2014})", 2),
        ("(\u{2014}a", 2),
        ("a\u{2014}\u{2014}b", 3),
        ("a,\u{2014}b", 3),
        ("one  two\tthree", 3),
    ] {
        assert_eq!(lines(text), expected, "{text:?}");
    }
    // A name too long stays one line; a text breaks it between clusters (`overflow-wrap: anywhere`).
    let anywhere = settled(&mut ClientWidths::new(), eight_a_cluster, |m| {
        Ok::<_, &str>(card::css_lines(
            m,
            Role::Description,
            "abe\u{301}",
            1.0,
            true,
        ))
    })
    .unwrap();
    assert_eq!(anywhere, 3);
    // A hyphen breaks a long name, so the card is taller than for the name without it.
    let text = Some("x\nx\nx\nx\nx\nx\nx");
    let unbroken = height(&card(
        "SupercalifragilisticSupercalifragilistic",
        "container",
        text,
    ));
    assert!(
        height(&card(
            "Supercalifragilistic-Supercalifragilistic",
            "container",
            text
        )) > unbroken
    );
}

#[test]
fn signs_and_notes_keep_their_size_and_what_the_core_does_not_lay_out_says_so() {
    let mut note = card("Note", "box", Some("text"));
    note.shape = Some("stickyNote".into());
    assert_eq!(room(&note), Ok(crate::boxes::STICKY_NOTE));
    let mut fork = card("", "box", None);
    fork.uml = Some(serde_json::json!({ "metaclass": "Pseudostate", "kind": "fork" }));
    assert_eq!(
        room(&fork).map(|size| (size.width, size.height)),
        Ok((120.0, 20.0))
    );
    let mut table = card("Orders", "container", Some("x"));
    table.shape = Some("table".into());
    assert!(room(&table).is_err());
    let mut class = card("Order", "code", Some("x"));
    class.uml = Some(serde_json::json!({ "metaclass": "Class" }));
    assert!(room(&class).is_err());
    assert!(room(&card("Order", "code", Some("x"))).is_err());
    for marked in [
        "# Heading",
        "- item",
        "1. first",
        "**bold**",
        "`code`",
        "[link](x)",
        "> quote",
        "    indented",
    ] {
        assert!(
            room(&card("Shop", "container", Some(marked))).is_err(),
            "{marked}"
        );
    }
    // Where the browsers break a line otherwise than at blanks and hyphens: between ideographs,
    // around emoji, by a dictionary (Thai), at a soft hyphen (which then shows), at a space of a
    // width of its own.
    for odd in [
        "東京",
        "서울",
        "Shop \u{1f6d2}",
        "ภาษาไทย",
        "soft\u{ad}ware",
        "a\u{2003}b",
    ] {
        assert!(
            room(&card(odd, "container", Some("x"))).is_err(),
            "a name {odd:?}"
        );
        assert!(
            room(&card("Shop", "container", Some(odd))).is_err(),
            "a text {odd:?}"
        );
    }
}
