use std::cell::Cell;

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
    assert_eq!(names.len(), 35);
    for role in Role::all() {
        assert_eq!(Role::named(role.name()), Some(role));
        // No two roles share a font.
        assert_eq!(Role::of(role.font()), Some(role));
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
    // HTML is text, as it stands.
    assert_eq!(
        room(&card("Shop", "box", Some("a <b>"))),
        room(&card("Shop", "box", Some("a &lt;b>")))
    );
    // Bold in a font no face of the core draws is measured by the client, bold.
    let client = ClientWidths::new();
    let measure = Measure::new(&client);
    let bold = card::card_room(&measure, &card("Shop", "box", Some("to **Αθήνα**")));
    assert!(bold.is_ok());
    assert_eq!(measure.needs()[0], (Role::Strong, "Αθήνα".to_string()));
    assert!(
        measure
            .needs()
            .iter()
            .all(|(role, _)| *role == Role::Strong)
    );
    // A text slanted in a font no face of the core draws is as wide as upright.
    let slanted = "to _Αθήνα_ ".repeat(40);
    assert_eq!(
        room(&card("Shop", "box", Some(&slanted))),
        room(&card("Shop", "box", Some(&slanted.replace('_', ""))))
    );
    // Code in a code element's text.
    assert!(room(&card("Shop", "code", Some("calls `pay()` once"))).is_ok());
    // A table: a card grows by its rows.
    let table = |rows: usize| format!("a | b\n--|--{}", "\n1 | 2".repeat(rows));
    let tall = |rows| room(&card("Shop", "box", Some(&table(rows)))).map(|size| size.height);
    assert_eq!(tall(0), Ok(120.0));
    assert!(tall(12) > tall(6) && tall(6) > tall(0), "{:?}", tall(6));
    // A picture: the core says that it does not lay it out.
    let said = room(&card("Shop", "box", Some("See ![the plan](/plan.png)")));
    assert!(
        said.as_ref().is_err_and(|why| why.contains("a picture")),
        "{said:?}"
    );
}

/// Ideographs, Hangul, emoji, Thai, a soft hyphen and a space of a width of its own: the card has a
/// height, though the browsers break some of them by a dictionary the core has not (how far off it is
/// then: js/__tests__/cardSigns.spec.ts).
#[test]
fn a_card_of_any_script_has_a_height() {
    for signs in [
        "東京",
        "서울",
        "Shop \u{1f6d2}",
        "✓ paid",
        "ภาษาไทย",
        "soft\u{ad}ware",
        "a\u{2003}b",
    ] {
        let long = [signs; 40].join(" ");
        let height =
            |name: &str, text: &str| room(&card(name, "container", Some(text))).unwrap().height;
        assert!(height("Shop", &long) > height("Shop", signs), "{signs:?}");
        assert!(height(signs, "x") >= 120.0, "a name {signs:?}");
    }
}

/// A card with UML or SysML data, a shape or columns besides its text.
fn with(mut card: card::CardText, change: impl FnOnce(&mut card::CardText)) -> card::CardText {
    change(&mut card);
    card
}

fn table(kind: &str, columns: &[&str], description: Option<&str>) -> card::CardText {
    with(card("Orders", kind, description), |card| {
        card.shape = Some("table".into());
        card.columns = Some(serde_json::json!(
            columns
                .iter()
                .map(|name| serde_json::json!({ "name": name }))
                .collect::<Vec<_>>()
        ));
    })
}

fn uml(
    name: &str,
    kind: &str,
    data: serde_json::Value,
    description: Option<&str>,
) -> card::CardText {
    with(card(name, kind, description), |card| card.uml = Some(data))
}

fn sysml(name: &str, data: serde_json::Value) -> card::CardText {
    with(card(name, "box", None), |card| card.sysml = Some(data))
}

fn named(names: &[&str]) -> serde_json::Value {
    serde_json::json!(
        names
            .iter()
            .map(|name| serde_json::json!({ "name": name }))
            .collect::<Vec<_>>()
    )
}

/// `n` lines of one letter each.
fn letters(n: usize) -> String {
    (0..n)
        .map(|i| char::from(b'a' + i as u8).to_string())
        .collect::<Vec<_>>()
        .join("\n")
}

#[test]
fn a_table_is_its_name_and_a_row_per_column_with_a_name() {
    // Border 2, the name's row 9 over and 8 under with its rule (18), a line of 18.75, 20 a
    // column: four are 118.75, 119, so 120 (a table has no air); five are 138.75, so 140.
    let four = ["id", "total", "created_at", "customer_id"];
    let five = ["id", "total", "created_at", "customer_id", "paid_at"];
    assert_eq!(height(&table("box", &four, None)), 120.0);
    assert_eq!(height(&table("box", &five, None)), 140.0);
    // A column whose name says nothing is no row.
    assert_eq!(
        height(&table(
            "box",
            &[" ", "id", "total", "created_at", "customer_id"],
            None
        )),
        120.0
    );
    // A container's kind under it: 2 over, 12.5, 4 under: 157.25, so 160.
    assert_eq!(height(&table("container", &five, None)), 160.0);
    // Its text under the rows: a rule, 6 over and under, its lines: 118.75 + 13 + 15.125 = 146.875.
    assert_eq!(height(&table("box", &four, Some("a"))), 160.0);
    // No columns: "No columns yet: double-click to add them" in two lines of 16.5 with 10 over
    // and under, 111.75 with a text of two lines (43.25): 135, so 140; one line would be 120.
    assert_eq!(height(&table("box", &[], Some("a\nb"))), 140.0);
    let unnamed = with(card("Orders", "box", None), |card| {
        card.shape = Some("table".into());
        card.columns = Some(serde_json::json!([{ "type": "int" }]));
    });
    assert_eq!(room(&unnamed), Err("a column without a name"));
}

#[test]
fn a_classifier_is_its_name_over_a_compartment_per_kind_of_feature() {
    let class = |attributes: &[&str], operations: &[&str]| serde_json::json!({ "metaclass": "Class", "attributes": named(attributes), "operations": named(operations) });
    // Border 2, 8 over the name, its line 18.75, 6 under: 34.75. A compartment is a rule, 3 over
    // and under and 16 a row: three attributes 55, two operations 39: 128.75, 129 and 2 of air,
    // so 140; four attributes 144.75, 147, so 160.
    assert_eq!(
        height(&uml(
            "Order",
            "box",
            class(&["a", "b", "c"], &["x", "y"]),
            None
        )),
        140.0
    );
    assert_eq!(
        height(&uml(
            "Order",
            "box",
            class(&["a", "b", "c", "d"], &["x", "y"]),
            None
        )),
        160.0
    );
    // An empty compartment is 9 high. Keywords over the name: 7 and a line of 12.59375, the name
    // 1 under them: 47.34375; with three attributes and no operations 111.34375, so 120; four
    // are 127.34375, so 140 (without the keywords they would still be 120).
    let stereotyped = |attributes: &[&str]| serde_json::json!({ "metaclass": "Class", "stereotypes": ["entity"], "attributes": named(attributes) });
    assert_eq!(
        height(&uml("Order", "box", stereotyped(&["a", "b", "c"]), None)),
        120.0
    );
    assert_eq!(
        height(&uml(
            "Order",
            "box",
            stereotyped(&["a", "b", "c", "d"]),
            None
        )),
        140.0
    );
    // Its text under the compartments: a rule, 6 over and under, 15.125 a line: three lines
    // 111.125, so 120; four 126.25, so 140.
    let bare = serde_json::json!({ "metaclass": "Class" });
    assert_eq!(
        height(&uml("Order", "box", bare.clone(), Some(&letters(3)))),
        120.0
    );
    assert_eq!(height(&uml("Order", "box", bare, Some(&letters(4)))), 140.0);
}

#[test]
fn an_object_is_its_title_over_its_slots() {
    let object = |slots: usize| {
        uml(
            "first",
            "box",
            serde_json::json!({
                "metaclass": "InstanceSpecification",
                "classifier": "Order",
                "slots": (0..slots).map(|i| serde_json::json!({ "feature": format!("f{i}"), "value": "1" })).collect::<Vec<_>>(),
            }),
            None,
        )
    };
    // 34.75 and one compartment of its slots: four 105.75, so 120; five 121.75, 124, so 140.
    assert_eq!(height(&object(4)), 120.0);
    assert_eq!(height(&object(5)), 140.0);
}

#[test]
fn a_sysml_element_has_its_keyword_its_title_and_named_compartments() {
    let part = |attributes: &[&str]| {
        sysml(
            "engine",
            serde_json::json!({ "metaclass": "PartUsage", "attributes": named(attributes) }),
        )
    };
    // Border 2, 7 and its keyword's line of 12.59375, 1 over the title, 18.75, 6 under:
    // 47.34375; a compartment with its name: a rule, 3 over and under, 14 its name, 16 a row:
    // three attributes 116.34375, so 120; four 132.34375, so 140.
    assert_eq!(height(&part(&["a", "b", "c"])), 120.0);
    assert_eq!(height(&part(&["a", "b", "c", "d"])), 140.0);
    // An actor's figure takes 36: 152.34375, so 160.
    let actor = sysml(
        "driver",
        serde_json::json!({ "metaclass": "ActorUsage", "attributes": named(&["a", "b", "c"]) }),
    );
    assert_eq!(height(&actor), 160.0);
}

#[test]
fn a_code_element_is_its_kind_its_name_beside_its_badge_and_its_text_in_mono() {
    // Border 2, its kind 8 over a line of 12.5, the name's row 3 over and 8 under with its rule,
    // its line of 18.75, 6 over and under the text, 14.4375 a line of Geist Mono: three lines
    // 108.5625, 109 and 2 of air, so 120; four 123, 125, so 140.
    assert_eq!(height(&card("Repo", "code", Some(&letters(3)))), 120.0);
    assert_eq!(height(&card("Repo", "code", Some(&letters(4)))), 140.0);
}

#[test]
fn markdown_takes_the_room_of_its_blocks() {
    let box_of = |text: &str| height(&card("Shop", "box", Some(text)));
    // A box with no kind's line: border 2, 16 over and 8 under, the name 18.75, 4 to the text:
    // 48.75 and 6 of air. A list item is a line: four 109.25, 109 + 6, so 120; five 130, so 140.
    assert_eq!(box_of("- a\n- b\n- c\n- d"), 120.0);
    assert_eq!(box_of("- a\n- b\n- c\n- d\n- e"), 140.0);
    assert_eq!(box_of("1. a\n2. b\n3. c\n4. d\n5. e"), 140.0);
    assert_eq!(box_of("- [ ] a\n- [x] b\n- [ ] c\n- [ ] d\n- [ ] e"), 140.0);
    // A heading of 14 px is a line of 17.5, 0.45 of its em (6.296875) over the paragraph: with two
    // lines under it 102.796875, so 120; three 117.921875, 118 + 6, so 140.
    assert_eq!(box_of("# A\n\nb\nc"), 120.0);
    assert_eq!(box_of("# A\n\nb\nc\nd"), 140.0);
    // A block of code: 5 over and under, 15.125 a line, its lines as they are: three 103.375,
    // so 120; four 118.5, 119 + 6, so 140.
    assert_eq!(box_of("```\na\nb\nc\n```"), 120.0);
    assert_eq!(box_of("```\na\nb\nc\nd\n```"), 140.0);
    // Bold and plain lines, one line each.
    assert_eq!(box_of("**a**\nb\nc\nd"), 120.0);
    assert_eq!(box_of("**a**\nb\nc\nd\ne"), 140.0);
}

#[test]
fn a_line_fits_where_its_width_cut_to_64ths_of_a_pixel_does() {
    // Both browsers lay out in LayoutUnits, 1/64 px: a line 0.01 px too wide still fits.
    assert!(super::flow::fits(100.01, 100.0));
    assert!(super::flow::fits(100.0, 100.0));
    assert!(!super::flow::fits(100.016, 100.0));
    assert!(!super::flow::fits(100.5, 100.0));
}

fn fits(card: &card::CardText, width: f64, height: f64) -> Result<bool, &'static str> {
    settled(&mut ClientWidths::new(), eight_a_cluster, |m| {
        card::card_fits(m, card, crate::model::Size { width, height })
    })
}

/// The least height a card shows its text whole at, of a width.
fn least_height(card: &card::CardText, width: f64) -> Option<f64> {
    (0..=480)
        .map(f64::from)
        .find(|height| fits(card, width, *height) == Ok(true))
}

#[test]
fn a_card_shows_its_text_whole_where_no_word_is_wider_and_no_line_under_its_edge() {
    // Border 2, 16 over and 8 under, a line of 18.75: 44.75, 45 and 6 of air; a kind's line 12.5
    // more, 57.25; a second line of the name 18.75.
    assert_eq!(least_height(&card("Shop", "box", None), 100.0), Some(51.0));
    let container = card("Shop", "container", None);
    assert_eq!(least_height(&container, 220.0), Some(63.0));
    let long = card("Online Shop", "box", None);
    assert_eq!(least_height(&long, 220.0), Some(51.0));
    assert_eq!(least_height(&long, 80.0), Some(70.0));
    // "Warehouse" is 80.5 px in the browsers' units: a pixel of it may
    // be cut, so 79 px show it and 78 do not; 26 px are the card's border and padding.
    let wide = card("Warehouse", "box", None);
    assert_eq!(fits(&wide, 105.0, 480.0), Ok(false));
    assert_eq!(fits(&wide, 106.0, 480.0), Ok(true));
    // Its kind is cut short, or not: "container", 9 letters of 6 px.
    assert_eq!(fits(&container, 78.0, 480.0), Ok(false));
    assert_eq!(fits(&container, 79.0, 480.0), Ok(true));
    // Text longer than any card scrolls: a card as tall as it may be shows it.
    let endless = card("Shop", "box", Some(&letters(26).repeat(4)));
    assert_eq!(least_height(&endless, 100.0), Some(480.0));
}

#[test]
fn notes_and_signs_fit_any_size_and_code_that_scrolls_may_need_room_for_a_bar() {
    let note = with(card("Note", "box", Some("text")), |card| {
        card.shape = Some("stickyNote".into())
    });
    assert_eq!(fits(&note, 10.0, 10.0), Ok(true));
    let fork = uml(
        "",
        "box",
        serde_json::json!({ "metaclass": "Pseudostate", "kind": "fork" }),
        None,
    );
    assert_eq!(fits(&fork, 10.0, 10.0), Ok(true));
    // A block of code wider than the card: 72.875 px with its line, 79 with the air; up to 17 px
    // more under a bar, which only some browsers make room for.
    let code = card("Shop", "box", Some("```\nlet a_long_line = 1\n```"));
    assert_eq!(fits(&code, 120.0, 79.0), Ok(false));
    assert_eq!(
        fits(&code, 120.0, 80.0),
        Err("a block of code wider than the card")
    );
    assert_eq!(fits(&code, 120.0, 97.0), Ok(true));
    assert_eq!(least_height(&code, 220.0), Some(80.0));
    // Said even so: a name too wide shows whole however tall the card.
    assert_eq!(fits(&code, 40.0, 80.0), Ok(false));
}

#[test]
fn a_line_may_break_before_a_bracket_after_most_signs() {
    // The table Chromium and WebKit share for ASCII, asked of both.
    let lines = |text: &str| {
        settled(&mut ClientWidths::new(), eight_a_cluster, |m| {
            card::css_lines(m, Role::Name, text, 1.0, false)
        })
    };
    for (text, expected) in [
        ("a>[b", 2),
        ("f()(x)", 2),
        ("f(x)", 1),
        ("a?$b", 2),
        ("a?\"b", 1),
        ("a-$b", 1),
        ("a.b/c", 1),
    ] {
        assert_eq!(lines(text), expected, "{text}");
    }
}

/// Numbers drawn from a seed (mulberry32), the same in every run.
struct Draw(u32);

impl Draw {
    fn below(&mut self, below: usize) -> usize {
        self.0 = self.0.wrapping_add(0x6D2B_79F5);
        let mut t = (self.0 ^ (self.0 >> 15)).wrapping_mul(1 | self.0);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        ((t ^ (t >> 14)) as usize) % below
    }
}

/// A run's advance as `rustybuzz` shapes it by itself, a plan made for it alone.
fn shaped_alone(face: &rustybuzz::Face<'static>, run: &str) -> i64 {
    run.split_inclusive(['\u{200B}', '\u{00AD}'])
        .map(|word| {
            let mut buffer = rustybuzz::UnicodeBuffer::new();
            buffer.push_str(word);
            rustybuzz::shape(face, &[], buffer)
                .glyph_positions()
                .iter()
                .map(|position| i64::from(position.x_advance))
                .sum::<i64>()
        })
        .sum()
}

/// Every instance of the faces of a subset, of all with an empty name.
fn instances(faces: &str) -> Vec<(String, &'static rustybuzz::Face<'static>)> {
    [
        (roles::Family::Sans, [400, 500, 600].as_slice()),
        (roles::Family::Mono, [400, 600].as_slice()),
    ]
    .into_iter()
    .flat_map(|(family, weights)| {
        fonts()
            .faces(family)
            .iter()
            .filter(|face| faces.is_empty() || face.subset == faces)
            .flat_map(move |face| {
                weights
                    .iter()
                    .map(move |w| (format!("{family:?} {} {w}", face.subset), face.at(*w)))
            })
    })
    .collect()
}

#[test]
fn a_run_of_plain_letters_is_as_wide_as_shaping_it_says() {
    let plain: Vec<char> = (' '..='~').collect();
    let mut draw = Draw(1);
    for (name, face) in instances("latin") {
        let same = |run: &str| {
            assert_eq!(
                measure::shaped(face, run),
                shaped_alone(face, run),
                "{name}: {run:?}"
            )
        };
        for a in &plain {
            for b in &plain {
                same(&format!("{a}{b}"));
            }
        }
        // Every kind of beginning of a ligature, whatever stands around it, and any other text.
        for _ in 0..6_000 {
            let of: &[char] = match draw.below(3) {
                0 => &plain,
                1 => &['f', 'i', 'l', 't', '-', '>', '<', 'T', ' ', '.'],
                _ => &['1', '7', '.', '-', '>', '/', ' ', '(', ','],
            };
            let length = 1 + draw.below(14);
            let run: String = (0..length).map(|_| of[draw.below(of.len())]).collect();
            same(&run);
        }
    }
}

#[test]
fn a_name_that_may_break_within_is_summed_and_not_shaped() {
    let mut draw = Draw(3);
    let plain: Vec<char> = (' '..='~')
        .chain("\u{200B}\u{AD}".repeat(20).chars())
        .collect();
    for (name, face) in instances("latin") {
        for _ in 0..4_000 {
            let length = 1 + draw.below(9);
            let run: String = (0..length)
                .map(|_| plain[draw.below(plain.len())])
                .collect();
            assert_eq!(
                measure::shaped(face, &run),
                shaped_alone(face, &run),
                "{name}: {run:?}"
            );
        }
        // "PerMinuteTariff 12.5" as the canvas has it, its pairs known.
        let run = "Per\u{200B}Minute\u{200B}Tariff 12.\u{200B}5";
        measure::shaped(face, run);
        let before = measure::SHAPED.get();
        measure::shaped(face, run);
        assert_eq!(measure::SHAPED.get(), before, "{name}");
    }
}

#[test]
fn a_run_in_any_script_is_as_wide_as_shaping_it_alone_says() {
    let mut draw = Draw(2);
    let some: Vec<char> = "afT1. é\u{301}İßŁжДіֹѢả→①…\u{200B}\u{AD}\u{200D}א"
        .chars()
        .collect();
    for (name, face) in instances("") {
        for _ in 0..400 {
            let length = 1 + draw.below(9);
            let run: String = (0..length).map(|_| some[draw.below(some.len())]).collect();
            assert_eq!(
                measure::shaped(face, &run),
                shaped_alone(face, &run),
                "{name}: {run:?}"
            );
        }
    }
}

#[test]
fn plain_letters_are_all_of_the_latin_face() {
    for family in [roles::Family::Sans, roles::Family::Mono] {
        let latin = fonts()
            .faces(family)
            .iter()
            .position(|f| f.subset == "latin");
        let plain: String = (' '..='~').collect();
        assert_eq!(
            runs(family, &plain),
            vec![(Source::Face(latin.unwrap()), &plain[..])]
        );
        assert_eq!(runs(family, ""), vec![]);
    }
}

/// Everything a card's Markdown can have, at every size it is written in.
const EVERYTHING: &str =
    "A **bold** _slanted_ ~~struck~~ `code` [link](https://example.org) ![plan](p.png)

# One **bold** `code`
## Two **bold** **`code`**
### Three **bold**
#### Four **bold** `code`

- a dot
  1. a number
- [x] done
- [ ] to **do**

> a quote with `code`
> and _more_

```
let\ttabbed = wide(\"enough to scroll out of any card there is, and further than that\")
```

---

| a **head** | `code` |
|:--|--:|
| a cell with **bold** | b |

An end";

/// The text of a picture asks for no font that is none of the roles, and is as tall as the room a
/// card is made with where both say it (#119).
#[test]
fn a_text_is_drawn_in_every_look_and_as_tall_as_its_room() {
    use super::blocks::{
        CARD_TEXT, CODE_TEXT, NOTE_TEXT, PART_TEXT, Reach, Room, card_text, height,
    };
    let client = ClientWidths::new();
    let measure = Measure::new(&client);
    let width = |text: &str, role: Role| measure.width(role, text);
    for look in [&CARD_TEXT, &PART_TEXT, &NOTE_TEXT, &CODE_TEXT] {
        for wide in [240.0, 194.0, 90.0, 24.0, 0.0] {
            let drawn = card_text(EVERYTHING, wide, look, &width);
            assert!(drawn.pictures, "{look:?} at {wide}");
            assert!(drawn.height > 250.0, "{look:?} at {wide}: {}", drawn.height);
        }
        let plain: String = EVERYTHING
            .replace("![plan](p.png)", "")
            .split("| a **head**")
            .next()
            .expect("what is before the table")
            .lines()
            .filter(|line| look != &CODE_TEXT || !line.contains('`') && !line.contains("let"))
            .map(|line| format!("{line}\n"))
            .collect();
        for wide in [240.0, 194.0, 90.0] {
            let drawn = card_text(&plain, wide, look, &width);
            let reach = Reach::default();
            let room = Room {
                left: 0.0,
                width: wide - 2.0 * drawn.pad.x,
                most: f64::INFINITY,
                reach: Some(&reach),
            };
            let said = height(&measure, &plain, look, room).map(|tall| tall + 2.0 * drawn.pad.y);
            assert_eq!(said, Ok(drawn.height), "{look:?} at {wide}");
        }
    }
    assert!(measure.needs().is_empty());
}

/// Of a text its card is too low for only what is seen is drawn, and the rest is said.
#[test]
fn a_text_too_long_for_its_card_is_cut_off_and_said() {
    use super::blocks::{CARD_TEXT, card_text};
    let width = |text: &str, _: Role| 5.0 * text.len() as f64;
    let text = "one\n\ntwo\n\nthree";
    let whole = card_text(text, 100.0, &CARD_TEXT, &width);
    let tall = whole.height;
    let whole = whole.at(10.0, 20.0, tall);
    assert_eq!(
        (whole.clip, whole.full, whole.items.map(|items| items.len())),
        (None, None, Some(3))
    );
    let cut = card_text(text, 100.0, &CARD_TEXT, &width).at(10.0, 20.0, 18.0);
    assert_eq!(
        cut.clip.map(|clip| (clip.width, clip.height)),
        Some((100.0, 18.0))
    );
    assert_eq!(cut.full.as_deref(), Some("one\ntwo\nthree"));
    assert_eq!(cut.items.map(|items| items.len()), Some(1));
}

/// The rounds a client that measures every character 12 px wide is asked in.
fn rounds_of<T>(layout: impl Fn(&Measure) -> T) -> (T, usize) {
    let mut client = ClientWidths::new();
    let mut rounds = 0;
    loop {
        let measure = Measure::new(&client);
        let laid = layout(&measure);
        let needs = measure.needs();
        if needs.is_empty() {
            return (laid, rounds);
        }
        rounds += 1;
        for (role, run) in needs {
            client.give(role, &run, 12.0 * run.chars().count() as f64);
        }
    }
}

/// A name of 40 letters with no blank in it, in scripts no font of the core draws.
fn of_forty(letters: &str) -> String {
    letters.chars().cycle().take(40).collect()
}

/// A line takes one ideograph after another until it is full: a client is asked for all of them at
/// once. One more in each round it gave up after six, over a name of seven (#119).
#[test]
fn a_name_of_forty_letters_no_font_of_the_core_draws_is_measured_in_a_few_rounds() {
    use super::name::name_lines;
    let words = |letters: &str| {
        let all: Vec<char> = of_forty(letters).chars().collect();
        let words = all.chunks(5).map(|word| word.iter().collect::<String>());
        words.collect::<Vec<String>>().join(" ")
    };
    for (script, name) in [
        ("Chinese", of_forty("发货管理系统国际配送追踪")),
        ("Thai", of_forty("ระบบจัดการคำสั่งซื้อ")),
        ("Arabic", of_forty("نظامإدارةالطلبات")),
        ("Arabic, in words", words("نظامإدارةالطلبات")),
    ] {
        let rounds = |anywhere: bool| {
            let laid = rounds_of(|m| {
                name_lines(&name, 190.0, anywhere, &|text, role| m.width(role, text))
            });
            laid.1
        };
        // Whole where it has no place to break: Chinese took 28 rounds either way, Thai 5 and Arabic 4
        // where it breaks anywhere.
        let whole = if script == "Chinese" { 2 } else { 1 };
        let broken = if script == "Arabic, in words" { 1 } else { 2 };
        assert_eq!((rounds(false), rounds(true)), (whole, broken), "{script}");
    }
}

const LONG_NAMES: [&str; 3] = [
    "発送管理システム",
    "発送管理システム国際配送追跡通知基盤倉庫在庫連携",
    "発送 管理システム 国際配送追跡 12 倉庫",
];

/// A name far out is measured in steps, each on what the one before made of it: its size, its
/// words broken, its lines, its last one cut.
#[test]
fn a_name_far_out_is_measured_in_a_few_rounds() {
    use super::name::FarName;
    for name in LONG_NAMES {
        for (height, tight) in [20.0, 60.0, 200.0]
            .map(|height| [(height, 24.0), (height, 16.0)])
            .into_iter()
            .flatten()
        {
            let (far, rounds) = rounds_of(|measure| {
                FarName::of(name, 120.0, (24.0, 40.0), tight, height, &|text, role| {
                    measure.width(role, text)
                })
            });
            assert!(rounds <= 3, "{name} at {height}: {rounds} rounds");
            assert!(far.lines.iter().all(|(_, width)| width.is_finite()));
        }
    }
}

/// As apps/web `textFlow.spec.ts` has it: a canvas lays a table's cell out on the page's main thread, one of
/// an agent's longest text (20,000 characters) too, so the work grows with the text, not with its square.
#[test]
fn a_long_text_is_laid_out_by_measuring_each_letter_a_few_times() {
    let letters = Cell::new(0);
    let measure = |_: Font, _: bool, text: &str| {
        letters.set(letters.get() + text.len());
        let of = |what: &str| text.matches(what).count() as f64;
        Ok(text.len() as f64 * 6.0 - of("AV") * 2.0 + of("W") * 4.0)
    };
    let words = "pay the AV Web shop ".repeat(1000);
    for (text, widest) in [(words.trim(), 10.0), (&"payAVshop".repeat(2200), 6.0)] {
        let runs = [flow::Run::plain(text, Role::Description.font())];
        assert_eq!(flow::widest_cluster(&runs, &measure), Ok(widest));
        assert!(letters.take() < 100 * text.len());
        let lines = flow::flow(&runs, f64::INFINITY, &measure).unwrap();
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].parts[0].text, text);
        assert!(letters.take() < 10 * text.len());
    }
}

/// As apps/web `text.spec.ts` has it, by a client's widths of two letters drawn closer together.
#[test]
fn a_long_text_is_cut_to_its_room_by_measuring_it_a_few_times() {
    let letters = Cell::new(0);
    let measure = |text: &str, _: Role| {
        letters.set(letters.get() + text.chars().count());
        text.chars().count() as f64 * 6.0 - text.matches("AV").count() as f64 * 3.0
    };
    let measure: &dyn Fn(&str, Role) -> f64 = &measure;
    let text = "payAVshop".repeat(2200);
    let cut = truncate(measure, Role::Description, &text, 200.0);
    assert_eq!(cut.chars().count(), 35);
    assert!(letters.take() < 3 * text.len());
    let lines = wrap(measure, Role::Description, &text, 200.0, None);
    assert_eq!(lines.concat(), text);
    assert!(letters.take() < 300 * text.len());
}
