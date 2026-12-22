//! Where the boxes of an XMI file stood, and how its diagrams draw them (`uml/xmiReadLayout.ts`):
//! UML's diagram interchange (UMLDI) when the file has it, else Enterprise Architect's own diagrams
//! in its extension. All by the ids of the file.

use std::collections::{HashMap, HashSet};

use indexmap::IndexMap;
use serde_json::Value;

use super::tree::{Node, Tree};
use crate::import::Fields;
use crate::import::drawn::number;
use crate::js::{inherited, trim};
use crate::ocl::number_of;
use crate::uml_data::array_index;

/// Where a diagram draws an element, and how large when it says so.
#[derive(Clone, Copy)]
pub(super) struct Place {
    at: (f64, f64),
    size: Option<(f64, f64)>,
}

impl Place {
    pub(super) fn value(&self) -> Value {
        Fields::default()
            .set("x", number(self.at.0))
            .set("y", number(self.at.1))
            .maybe("width", self.size.map(|(width, _)| number(width)))
            .maybe("height", self.size.map(|(_, height)| number(height)))
            .done()
    }
}

/// `XmiLayout`: its places in the order JavaScript goes through them.
pub(super) struct Layout<'d> {
    pub(super) kind: &'static str,
    pub(super) places: IndexMap<&'d str, Place>,
}

/// Places by the ids of the file, the first of an id: an object of JavaScript's, which seems to have
/// one already for an id that is the name of what every object has.
#[derive(Default)]
struct Places<'d>(IndexMap<&'d str, Place>);

impl<'d> Places<'d> {
    fn add(&mut self, id: &'d str, place: Place) {
        if !inherited(id) {
            self.0.entry(id).or_insert(place);
        }
    }

    fn in_order(mut self) -> IndexMap<&'d str, Place> {
        self.0
            .sort_by_key(|id, _| array_index(id).unwrap_or(u32::MAX));
        self.0
    }
}

fn has_word(text: &str, word: &str) -> bool {
    text.to_ascii_lowercase().contains(word)
}

/// `isUmlDi`: a diagram of UMLDI.
fn is_uml_di(at: Node, tree: &Tree) -> bool {
    let local = tree.local(at);
    local.starts_with("UML")
        && local[3..].ends_with("Diagram")
        && !local.contains(['\n', '\r', '\u{2028}', '\u{2029}'])
        && has_word(tree.ns(at), "umldi")
}

fn is_shape(at: Node, tree: &Tree) -> bool {
    let said = tree.element(at).said_type();
    said.unwrap_or(tree.local(at)).ends_with("UMLShape")
}

/// `Number(said)`, of an attribute that may be absent.
fn number_or(said: Option<&str>, absent: f64) -> f64 {
    said.map_or(absent, number_of)
}

/// `shapesOf`: the shapes of a diagram of UMLDI that show an element and say where.
fn shapes_of<'d>(diagram: Node, tree: &Tree<'d>) -> Vec<(&'d str, Place, Node)> {
    let shapes = tree.walk(diagram).filter(|at| is_shape(*at, tree));
    let shown = shapes.filter_map(|shape| {
        let element = tree.reference(shape, "modelElement")?;
        let bounds = tree.child(shape, "bounds")?;
        let said = |name, absent| number_or(tree.attr(bounds, name), absent);
        let at = (said("x", 0.0), said("y", 0.0));
        let size = (said("width", f64::NAN), said("height", f64::NAN));
        let size = Some(size).filter(|size| size.0.is_finite() && size.1.is_finite());
        (at.0.is_finite() && at.1.is_finite()).then_some((element, Place { at, size }, shape))
    });
    shown.collect()
}

/// `inPart`: a shape drawn in the shape of a part: a port there is the part's, not its type's own.
fn in_part(shape: Node, tree: &Tree) -> bool {
    tree.parent(shape)
        .filter(|parent| is_shape(*parent, tree))
        .and_then(|parent| tree.by_id(Some(tree.reference(parent, "modelElement")?)))
        .is_some_and(|element| tree.type_of(element) == Some("Property"))
}

/// The places of the diagrams of UMLDI; `parts`: those of what stands in a part too.
fn uml_di<'d>(tree: &Tree<'d>, parts: bool) -> Places<'d> {
    let mut places = Places::default();
    for diagram in tree.walk(0).filter(|at| is_uml_di(*at, tree)) {
        for (element, place, shape) in shapes_of(diagram, tree) {
            if parts || !in_part(shape, tree) {
                places.add(element, place);
            }
        }
    }
    places
}

/// Enterprise Architect's extensions at the root of the file.
pub(super) fn extensions(tree: &Tree) -> Vec<Node> {
    let top = tree.element(0).children.iter().copied();
    top.filter(|one| {
        tree.is_xmi(*one)
            && tree.local(*one) == "Extension"
            && tree
                .attr(*one, "extender")
                .is_some_and(|by| has_word(by, "enterprise architect"))
    })
    .collect()
}

/// The entries of a list in an element: of its first child of that name.
fn listed<'d>(of: Node, list: &str, tree: &Tree<'d>) -> &'d [Node] {
    tree.child(of, list).map_or(&[], |list| tree.inside(list))
}

/// What Enterprise Architect's diagrams show.
fn on_diagrams<'t>(tree: &'t Tree) -> impl Iterator<Item = Node> + 't {
    extensions(tree)
        .into_iter()
        .flat_map(|extension| tree.walk(extension))
        .filter(|at| tree.local(*at) == "diagram")
        .flat_map(|diagram| listed(diagram, "elements", tree))
        .copied()
}

fn enterprise_architect<'d>(tree: &Tree<'d>) -> Places<'d> {
    let mut places = Places::default();
    for element in on_diagrams(tree) {
        let Some(subject) = tree.attr(element, "subject") else {
            continue;
        };
        let geometry = tree.attr(element, "geometry").unwrap_or("");
        let side = |name: &str| {
            let pairs = geometry.split(';').rev();
            let mut said = pairs.map(|pair| {
                let mut parts = pair.split('=');
                (parts.next(), parts.next())
            });
            let last = said.find(|(key, _)| *key == Some(name));
            number_or(last.and_then(|(_, side)| side), f64::NAN)
        };
        let (x, y) = (side("Left"), side("Top"));
        // Its sides too: EA counts down from 0 with negative numbers, or up in older files.
        let (width, height) = (side("Right") - x, (side("Bottom").abs() - y.abs()).abs());
        let sized = width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0;
        if x.is_finite() && y.is_finite() {
            let place = Place {
                at: (x, y.abs()),
                size: sized.then_some((width, height)),
            };
            places.add(subject, place);
        }
    }
    places
}

/// `readXmiLayout`: the layout of the file.
pub(super) fn read<'d>(tree: &Tree<'d>) -> Layout<'d> {
    let from_uml_di = uml_di(tree, false);
    if !from_uml_di.0.is_empty() {
        return Layout {
            kind: "umldi",
            places: from_uml_di.in_order(),
        };
    }
    Layout {
        kind: "tool",
        places: enterprise_architect(tree).in_order(),
    }
}

/// `readOwnLayout`: where the boxes of Drillgram's own file stood.
pub(super) fn read_own<'d>(tree: &Tree<'d>) -> IndexMap<&'d str, Place> {
    uml_di(tree, true).0
}

/// How a box of the file is drawn, as far as Drillgram asks.
#[derive(Clone, Default)]
pub(super) struct BoxLook {
    /// `#rrggbb`.
    pub(super) fill: Option<String>,
    pub(super) border: bool,
    pub(super) text: bool,
    pub(super) width: Option<f64>,
}

/// How a line of the file is drawn.
#[derive(Clone, Default)]
pub(super) struct LineLook {
    pub(super) colour: Option<String>,
    pub(super) width: Option<f64>,
}

#[derive(Default)]
pub(super) struct Looks<'d> {
    pub(super) boxes: HashMap<&'d str, BoxLook>,
    pub(super) lines: HashMap<&'d str, LineLook>,
    /// The ids of what a diagram of the file shows.
    pub(super) shown: HashSet<&'d str>,
    /// How many styles of UMLDI say a font.
    pub(super) fonts: usize,
}

/// `pairsOf`: `key=value;` pairs, as EA writes a style.
fn pairs_of(said: Option<&str>) -> HashMap<&str, &str> {
    let pairs = said.unwrap_or("").split(';');
    pairs
        .filter_map(|pair| {
            let (key, value) = pair.split_once('=')?;
            (!key.is_empty()).then(|| (trim(key), trim(value)))
        })
        .collect()
}

/// `eaColour`: a decimal number with red in its lowest byte; none for its default (-1).
fn ea_colour(said: Option<&str>) -> Option<String> {
    let said = said.filter(|said| !said.is_empty() && said.bytes().all(|b| b.is_ascii_digit()))?;
    let digits = said.trim_start_matches('0');
    let n = if digits.is_empty() {
        0
    } else {
        digits.parse::<u32>().ok().filter(|n| *n <= 0x00ff_ffff)?
    };
    let [red, green, blue, _] = n.to_le_bytes();
    Some(format!("#{red:02x}{green:02x}{blue:02x}"))
}

/// `eaWidth`: none for its default (-1, 0).
fn ea_width(said: Option<&str>) -> Option<f64> {
    let width = number_of(said?);
    (width.is_finite() && width > 0.0).then_some(width)
}

/// `readXmiLooks`: the looks of the file's diagrams, as far as they are known.
pub(super) fn looks<'d>(tree: &Tree<'d>) -> Looks<'d> {
    let mut looks = Looks::default();
    for diagram in tree.walk(0).filter(|at| is_uml_di(*at, tree)) {
        let shapes = tree.walk(diagram).skip(1);
        let shown = shapes.filter_map(|shape| tree.reference(shape, "modelElement"));
        looks.shown.extend(shown);
    }
    let says_font = |at: &Node| {
        let element = tree.element(*at);
        let said = element.said_type();
        said.is_some_and(|said| said.ends_with("UMLStyle"))
            && ["fontName", "fontSize"]
                .iter()
                .any(|name| element.attr(name).is_some())
    };
    looks.fonts = tree.walk(0).filter(says_font).count();

    // An element's own appearance, and a connector's; the last that says one counts.
    for extension in extensions(tree) {
        for element in listed(extension, "elements", tree) {
            let style = tree.child(*element, "style");
            let own = pairs_of(style.and_then(|style| tree.attr(style, "appearance")));
            let said = |key: &str| own.get(key).copied();
            let look = BoxLook {
                fill: ea_colour(said("BackColor")),
                border: ea_colour(said("BorderColor")).is_some(),
                text: ea_colour(said("FontColor")).is_some(),
                width: ea_width(said("BorderWidth")),
            };
            let says = look.fill.is_some() || look.border || look.text || look.width.is_some();
            if let Some(id) = tree.element(*element).idref().filter(|_| says) {
                looks.boxes.insert(id, look);
            }
        }
        for connector in listed(extension, "connectors", tree) {
            let own = tree.child(*connector, "appearance");
            let said = |key| tree.attr(own?, key);
            let look = LineLook {
                colour: ea_colour(said("linecolor")),
                width: ea_width(said("linewidth")),
            };
            let says = look.colour.is_some() || look.width.is_some();
            if let Some(id) = tree.element(*connector).idref().filter(|_| says) {
                looks.lines.insert(id, look);
            }
        }
    }
    // What the first diagram that shows it says goes before that.
    let mut on_diagram = HashSet::new();
    for element in on_diagrams(tree) {
        let Some(subject) = tree.attr(element, "subject") else {
            continue;
        };
        looks.shown.insert(subject);
        if !on_diagram.insert(subject) {
            continue;
        }
        let style = pairs_of(tree.attr(element, "style"));
        let said = |key: &str| style.get(key).copied();
        let shape = looks.boxes.entry(subject).or_default();
        shape.fill = ea_colour(said("BCol")).or(shape.fill.take());
        shape.border |= ea_colour(said("LCol")).is_some();
        shape.text |= ea_colour(said("BFol")).is_some();
        shape.width = ea_width(said("LWth")).or(shape.width);
        let line = looks.lines.entry(subject).or_default();
        line.colour = ea_colour(said("Color")).or(line.colour.take());
        line.width = ea_width(said("LWidth")).or(line.width);
    }
    looks
}
