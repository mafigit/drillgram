//! Where the browsers break a line of text (`white-space: normal`): the table of apps/web
//! `scene/lineBreaks.ts`, measured in Chromium, not derived; what it is and how it was found is said
//! there, and `textFlow.spec.ts` holds the two tables to each other and to a browser. Every
//! character is in a class, and which class breaks before which is one bit.
//!
//! The scripts written without blanks that need a dictionary (Thai, Lao, Khmer, Burmese) are one
//! class with letters, broken only where a line is full.

use std::sync::OnceLock;

/// From which character on a class holds, in hexadecimal, each with its class.
const FROM: &str = "
21A 22B 23C 24D 25E 26C 27F 28G 29H 2aC 2bI 2cH 2dJ 2eH 2fK 30L 3aH 3cM 3dC 3fN 40O 5bG 5cI 5dH
5eO 7bG 7cP 7dA 7eC 85j a0W a1V a2Y a3U a6i abX aci adk aei b0Y b1U b2i b4T b5i bbX bci bfV c0i
2c8T 2c9i 2ccT 2cdi 2dfT 2e0i 35cW 370i 37eb 37fi 589b 58aa 58di 58fU 5bea 5c0i 5c6g 5d0i 609Y
60cb 60ei 61bg 620i 66aY 66bi 6d4g 6d5i 7f8b 7f9g 7fai 7feU 800i 964k 966i 9f2Y 9f4i 9f9Y 9fai
9fbU 9fci af1U af9i bf9U bfai c77T c78i c84T c85i d79Y d7ai e3fU e40i e5ak e81i f01T f05i f06T
f08W f09T f0bk f0cW f0dg f12W f13i f14g f15i f34k f36i f3aV f3bg f3cV f3dg f40i f7fk f88i fbek
fc0i fd0T fd2k fd3T fd4i fd9W 1000i 104ak 104ci 1100S 1160R 1200i 1361k 1362i 1400a 1401i 1680k
1681i 169bV 169cg 16a0i 16ebk 16eei 1735k 1740i 17d4k 17d6g 17d7i 17d8k 17d9i 17dak 17dbU 17dci
1802g 1804k 1806T 1807i 1808g 180ai 180eW 1810i 1944g 1946i 1aebW 1b05h 1b44Z 1b45h 1b4ek 1b50h
1b5ak 1b5cQ 1b5dk 1b61Q 1b7dk 1b83i 1bc0h 1bf2Z 1bfci 1c3bk 1c40i 1c7ek 1c80i 1dcdW 1e00i 1ffdT
1ffei 2000k 2007W 2008k 200bd 200dX 2010a 2011W 2012a 2014c 2015i 2018X 201aV 201bX 201eV 201fX
2020i 2024g 2027k 2028j 202fW 2030Y 2038i 2039X 203bi 203cg 203ei 2044b 2045V 2046g 204ai 2056k
2057Y 2058k 205ci 205dk 2060X 2061i 207dV 207eg 207fi 208dV 208eg 2090i 20a0U 20a7Y 20a8U 20b6Y
20b7U 20bbY 20bcU 20beY 20bfU 20c0Y 20c1U 2100i 2103Y 2104i 2109Y 210ai 2116U 2117i 2212U 2214i
22efg 22f0i 2308V 2309g 230aV 230bg 230ci 231aQ 231ci 2329T 232ag 232bi 23f0Q 23f4i 2600Q 2604i
2614Q 2616i 2618Q 2619i 261aQ 2620i 2639Q 263ci 2668Q 2669i 267fQ 2680i 26bdQ 26c9i 26cdQ 26cei
26cfQ 26d2i 26d3Q 26d5i 26d8Q 26dai 26dcQ 26ddi 26dfQ 26e2i 26eaQ 26ebi 26f1Q 26f6i 26f7Q 26fbi
26fdQ 2705i 2708Q 270ei 275bX 2761i 2762g 2764Q 2765i 2768V 2769g 276aV 276bg 276cV 276dg 276eV
276fg 2770V 2771g 2772V 2773g 2774V 2775g 2776i 27c5V 27c6g 27c7i 27e6V 27e7g 27e8V 27e9g 27eaV
27ebg 27ecV 27edg 27eeV 27efg 27f0i 2800k 2801i 2983V 2984g 2985V 2986g 2987V 2988g 2989V 298ag
298bV 298cg 298dV 298eg 298fV 2990g 2991V 2992g 2993V 2994g 2995V 2996g 2997V 2998g 2999i 29d8V
29d9g 29daV 29dbg 29dci 29fcV 29fdg 29fei 2cf9g 2cfak 2cfdi 2cfeg 2cffk 2d00i 2d70k 2d80i 2e00X
2e0ek 2e16i 2e17a 2e18V 2e19k 2e1ai 2e1cX 2e1ei 2e20X 2e22V 2e23g 2e24V 2e25g 2e26V 2e27g 2e28V
2e29g 2e2ak 2e2eg 2e2fi 2e30k 2e32i 2e33k 2e35i 2e3ac 2e3ck 2e3fi 2e40a 2e41k 2e42V 2e43k 2e4bi
2e4ck 2e4di 2e4ek 2e50i 2e53g 2e55V 2e56b 2e57V 2e58b 2e59V 2e5ab 2e5bV 2e5cb 2e5da 2e80Q 3000k
3001g 3003Q 3005g 3006Q 3008T 3009g 300aT 300bg 300cT 300dg 300eT 300fg 3010T 3011g 3012Q 3014T
3015g 3016T 3017g 3018T 3019g 301aT 301bg 301dT 301eg 3020Q 303bg 303dQ 309bg 309fQ 30a0g 30a1Q
30fbg 30fcQ 30fdg 30ffQ 3164e 3165Q 3248i 3250Q 4dc0i 4e00Q a015g a016Q a4d0i a4fek a500i a60dk
a60eg a60fk a610i a6f3k a700i a838Y a839i a874T a876g a882i a8cek a8d0i a8fcT a8fdi a92ek a930i
a960S a984h a9c0Z a9c1Q a9c7k a9caQ a9cfk a9d0h a9deQ a9e0i aa00h aa40k aa50h aa5cQ aa5dk aa60i
aaf0k aaf2i abebk abf0i ac00Q d7b0R f900Q fb00i fd3eg fd3fV fd40i fdfcY fdfdi fe10g fe17T fe18g
fe20W fe30Q fe35T fe36g fe37T fe38g fe39T fe3ag fe3bT fe3cg fe3dT fe3eg fe3fT fe40g fe41T fe42g
fe43T fe44g fe45Q fe47T fe48g fe49Q fe50g fe51Q fe52g fe58Q fe59T fe5ag fe5bT fe5cg fe5dT fe5eg
fe5fQ fe69U fe6aY fe6bQ fe70i feffX ff01g ff02Q ff04U ff05Y ff06Q ff08T ff09g ff0aQ ff0cg ff0dQ
ff0eg ff0fQ ff1ag ff1cQ ff1fg ff20Q ff3bT ff3cQ ff3dg ff3eQ ff5bT ff5cQ ff5dg ff5eQ ff5fT ff60g
ff62T ff63g ff66Q ff9eg ffa0Q ffe0Y ffe1U ffe2Q ffe5U ffe8i fffcf fffdi 10100k 10107i 1039fk
103a0i 103d0k 103d1i 10857k 10858i 1091fk 10920i 10a50k 10a58i 10af0k 10af6g 10b00i 10b39k 10b40i
10d6ea 10d6fi 10eada 10eb0i 10ed0k 10ed1i 11003h 11046Z 11047k 11049Q 11066h 1107fW 11083i 110bek
110cdi 11140k 11144i 11175T 11176i 111c5k 111c7i 111c8k 111cdi 111dbT 111dci 111ddk 111e1i 11238k
1123ai 1123bk 1123di 112a9k 112b0i 11305h 1133dk 1134dZ 11350h 1135dk 1135eh 113b7Q 113d0Z 113d1h
113d3Q 11400i 1144bk 1144fi 1145ak 1145di 115c1T 115c2k 115c4g 115c6i 115c9k 115d8i 11641k 11643i
11660T 11680i 1173ck 1173fi 11900h 1193eZ 11944k 11950h 119a0i 119e2T 119e3i 11a3fT 11a40i 11a41k
11a45T 11a46i 11a9ak 11a9di 11a9eT 11aa1k 11ab0i 11b00T 11bc0i 11c41k 11c50i 11c70T 11c71g 11c72i
11ee0h 11ef2k 11f02h 11f42Z 11f43k 11f45Q 11f50h 11fb0i 11fddY 11fe1i 11fffk 12000i 12470k 12480i
13258V 1325bg 1325ei 13282g 13283i 13286V 13287g 13288V 13289g 1328ai 13379V 1337ag 1337ci 1342fV
13430W 13437V 13438g 13439W 1343cV 1343dg 1343eV 1343fg 13441i 145ceV 145cfg 145d0i 16100h 16800i
16a6ek 16a70i 16af5k 16b00i 16b37k 16b3ai 16b44k 16b45i 16d6ek 16d70i 16e97k 16e99i 16fe0g 16fe4W
16ff2g 16ff4Q 18b00i 18d00Q 1aff0i 1b000Q 1bc00i 1bc9fk 1bca0g 1cc00i 1da87k 1da8bi 1e2ffU 1e4d0i
1e95eV 1ec71i 1ecacY 1ecadi 1ecb0Y 1ecb1i 1f000Q 1f100i 1f1aeQ 1f1e6Z 1f200Q 1f39ci 1f39eQ 1f3b5i
1f3b7Q 1f3bci 1f3bdQ 1f4a0i 1f4a1Q 1f4a2i 1f4a3Q 1f4a4i 1f4a5Q 1f4afi 1f4b0Q 1f4b1i 1f4b3Q 1f500i
1f507Q 1f517i 1f525Q 1f532i 1f54aQ 1f5d4i 1f5dcQ 1f5f4i 1f5faQ 1f650i 1f676X 1f679g 1f67ci 1f680Q
1f700i 1f774Q 1f777i 1f77bQ 1f780i 1f7d5Q 1f800i 1f90cQ 1fa00i 1fa58Q 1fb00i 1fc00Q";

/// Whether a line may break between two classes: a row for the one before, a sign for the one after.
#[rustfmt::skip]
const PAIRS: [&str; 37] = [
    "0000001000001000111111001100101101100",
    "0000001000001000000000000000000000000",
    "0000001000001000111100000100101101000",
    "0000000000000000000111001100100101000",
    "0000001000001000111111001100101101000",
    "0000000000000000000000000000000000000",
    "0000000000000000000000000000000000000",
    "0000001000001000111111001100101101000",
    "0000001000001000000111001100100101000",
    "0110111011011011111111101100101101100",
    "0000000000000000111111001100101101100",
    "0000000000000000111100000100101101000",
    "0000000000000000111100000100101101000",
    "0011101011011011111111001100101101100",
    "0000000000000000111100000100101101000",
    "0000001000001000111111101100101101100",
    "0011001010011010111111000100101101100",
    "0011001010011010101111000100101101100",
    "0011001010011010110111000100101101100",
    "0000000000000000000000000000000100000",
    "0001101010000000000111001100100101000",
    "0000000000000000000000000000000000000",
    "0000000000000000000000000000000000000",
    "0000000000000000000000000000000000000",
    "0001101010000000111111001100101101000",
    "0011101010011010111111001000101101100",
    "0011101010011010111111101100101101100",
    "0001101010000000111111001100101101000",
    "0011101010011010111111001100001101100",
    "1111111111111111111111111111101111101",
    "0011001010011010111111000100100101100",
    "0011101011011011111111001110101111101",
    "0011101010011010111111001100101101100",
    "0011101010011010111111001100101101100",
    "0000000000000000111100000100101101000",
    "1111111111111111111111111111111111111",
    "0011101010011010111111101100101101100",
];

/// The classes in the order of their characters.
fn classes() -> &'static [(u32, char)] {
    static CLASSES: OnceLock<Vec<(u32, char)>> = OnceLock::new();
    CLASSES.get_or_init(|| {
        let read = |said: &str| {
            let (code, of) = said.split_at(said.len() - 1);
            let code = u32::from_str_radix(code, 16).expect("a character's number");
            (code, of.chars().next().expect("a class"))
        };
        FROM.split_whitespace().map(read).collect()
    })
}

/// The class of a character.
fn class_of(c: char) -> char {
    let classes = classes();
    let past = classes.partition_point(|&(from, _)| from <= u32::from(c));
    classes[past.saturating_sub(1)].1
}

/// Whether a line may break between two classes.
fn pair(before: char, after: char) -> bool {
    let place = |of: char| of as usize - if of >= 'a' { 71 } else { 65 };
    PAIRS[place(before)].as_bytes()[place(after)] == b'1'
}

/// Quotes that open and that close: between ideographs, what is not in them is apart from them as
/// from an ideograph.
fn opens(c: char) -> bool {
    "\u{ab}\u{2018}\u{201b}\u{201c}\u{201f}\u{2039}\u{2e02}\u{2e04}\u{2e09}\u{2e0c}\u{2e1c}\u{2e20}"
        .contains(c)
}

fn closes(c: char) -> bool {
    "\u{bb}\u{2019}\u{201d}\u{203a}\u{2e03}\u{2e05}\u{2e0a}\u{2e0d}\u{2e1d}\u{2e21}".contains(c)
}

/// Characters as wide as an ideograph.
fn wide(c: char) -> bool {
    matches!(c, '\u{1100}'..='\u{115f}' | '\u{2329}' | '\u{232a}' | '\u{2e80}'..='\u{303e}' | '\u{3041}'..='\u{a4cf}' | '\u{a960}'..='\u{a97c}' | '\u{ac00}'..='\u{d7a3}' | '\u{f900}'..='\u{faff}' | '\u{fe10}'..='\u{fe19}' | '\u{fe30}'..='\u{fe6f}' | '\u{ff01}'..='\u{ffee}' | '\u{16fe0}'..='\u{18dff}' | '\u{1aff0}'..='\u{1b2ff}' | '\u{1f200}'..='\u{1f265}' | '\u{1f300}'..='\u{1faff}' | '\u{20000}'..='\u{3fffd}')
}

/// `mayBreak`: whether a line may break between two characters next to each other, neither of them
/// a blank: the first ones of two clusters. `earlier` and `later`: of those around the two.
pub(super) fn may_break(
    earlier: Option<char>,
    before: char,
    after: char,
    later: Option<char>,
) -> bool {
    let (one, other) = (class_of(before), class_of(after));
    // A hyphen stays with the digit after it, but after a letter or a digit; one that starts a word
    // stays with it.
    if one == 'J' && other == 'L' {
        return earlier.is_some_and(|c| c.is_ascii_alphanumeric());
    }
    let starts = (one == 'J' && other == 'i') || (one == 'a' && "CMOPi".contains(other));
    if starts && earlier.is_none_or(|c| crate::js::is_space(c) || c == '\u{200b}') {
        return false;
    }
    if opens(after) && wide(before) && later.is_some_and(wide) {
        return pair(one, 'Q');
    }
    if closes(before) && wide(after) && earlier.is_some_and(wide) {
        return pair('Q', other);
    }
    pair(one, other)
}
