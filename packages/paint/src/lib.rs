//! Paints a diagram for the PNG that Drillgram's server gives an agent without a tab (J201): the SVG the core
//! writes (packages/core/src/session/svg.rs) comes in, and its pixels go out from the top down, a band at a time, so
//! that no whole picture is ever in memory. `src/wasm.rs` is what the server calls; `bin/build` makes the module.
//!
//! resvg draws the shapes and the icons. The texts are drawn here (`text.rs`), and the walk over the drawing is
//! ours too: resvg's own keeps a layer of the whole picture's size for each icon that needs one.

mod faces;
mod marks;
mod text;
#[cfg(target_arch = "wasm32")]
mod wasm;

use marks::{MARK, Marked, Taken};
use resvg::tiny_skia::{Color, IntRect, Paint, Pixmap, PixmapMut, PixmapPaint, Rect, Transform};
use resvg::usvg::{self, ImageHrefResolver, Node, Options, Resolvers, Tree};

/// How wide texts are drawn here, each of a family (whether the one of code), a weight and what it says, as shares of
/// their size: the core lays out with these what no font of its own draws.
pub fn widths<'a>(texts: impl IntoIterator<Item = (bool, u16, &'a str)>) -> Vec<f32> {
    let mut all = text::Texts::default();
    let width = |(mono, weight, said): (bool, u16, &str)| all.width(mono, weight, said);
    texts.into_iter().map(width).collect()
}

/// A drawing that is read and can be painted.
pub struct Drawing {
    tree: Tree,
    taken: Taken,
    /// The icons, each once; none in the place of one that cannot be read.
    pictures: Vec<Option<Tree>>,
}

/// Reads an SVG, and nothing it names: an icon that asks for a file or an address gets none.
fn tree(svg: &[u8]) -> Option<Tree> {
    let resolvers = Resolvers {
        image_href: ImageHrefResolver {
            resolve_data: Box::new(|_, _, _, _| None),
            resolve_string: Box::new(|_, _, _| None),
        },
    };
    Tree::from_str(str::from_utf8(svg).ok()?, &Options::default(), &resolvers).ok()
}

/// Reads what the core wrote; none where it is no SVG.
pub fn read(mut svg: Vec<u8>) -> Option<Drawing> {
    let mut taken = marks::take(&mut svg);
    let pictures = std::mem::take(&mut taken.pictures)
        .into_iter()
        .map(|picture| tree(&picture))
        .collect();
    let tree = tree(&svg)?;
    Some(Drawing {
        tree,
        taken,
        pictures,
    })
}

impl Drawing {
    /// Its own size, in the SVG's units.
    pub fn size(&self) -> (f32, f32) {
        let size = self.tree.size();
        (size.width(), size.height())
    }

    /// The signs in its texts that no font here has, each once, forty at most: a frame stands in their place.
    pub fn without(&self) -> &[String] {
        &self.taken.texts.without
    }

    /// Paints it `width` by `height` pixels large on white, `band` rows at a time, and gives the pixels of each
    /// band, four bytes each: red, green, blue and one that says nothing. None where there is no room for a band.
    pub fn paint(
        &mut self,
        width: u32,
        height: u32,
        band: u32,
        mut give: impl FnMut(&[u8]),
    ) -> Option<()> {
        let (own_width, own_height) = self.size();
        let band = band.min(height);
        let mut pixmap = Pixmap::new(width, band)?;
        let mut top = 0;
        while top < height {
            let rows = band.min(height - top);
            pixmap.fill(Color::WHITE);
            let root = Transform::from_row(
                width as f32 / own_width,
                0.0,
                0.0,
                height as f32 / own_height,
                0.0,
                -(top as f32),
            );
            let mut painter = Painter {
                taken: &mut self.taken,
                pictures: &self.pictures,
            };
            let all = self.tree.root();
            let here = root.pre_concat(all.transform());
            painter.paint(all.children(), root, here, &mut pixmap.as_mut());
            give(&pixmap.data()[..width as usize * rows as usize * 4]);
            top += rows;
        }
        Some(())
    }
}

struct Painter<'a> {
    taken: &'a mut Taken,
    pictures: &'a [Option<Tree>],
}

impl Painter<'_> {
    /// `root` takes the units of the whole to the band's pixels, `here` those of the group the nodes are in.
    fn paint(&mut self, nodes: &[Node], root: Transform, here: Transform, to: &mut PixmapMut) {
        for node in nodes {
            // Of a line straight across or down it has no area, and is a box all the same.
            let Some(part) = node
                .abs_stroke_bounding_box()
                .and_then(|bounds| on_band(bounds, root, to))
            else {
                continue;
            };
            match node {
                Node::Group(group) => {
                    let inside = here.pre_concat(group.transform());
                    if !group.should_isolate() {
                        self.paint(group.children(), root, inside, to);
                        continue;
                    }
                    // The core writes no clip, mask or filter: what is painted by itself first is see-through.
                    let Some(mut layer) = Layer::new(part) else {
                        continue;
                    };
                    let (root, inside) = (layer.at(root), layer.at(inside));
                    self.paint(group.children(), root, inside, &mut layer.pixmap.as_mut());
                    layer.onto(to, group.opacity().get());
                }
                Node::Path(path) => match marked(path.id()) {
                    Some(which) => match self.taken.marked.get(which) {
                        Some(Marked::Text(text)) => self.taken.texts.draw(text, here, to),
                        Some(Marked::Picture(which, place)) => {
                            if let Some(tree) = &self.pictures[*which] {
                                picture(tree, *place, here, part, to);
                            }
                        }
                        _ => {}
                    },
                    None => match node.abs_layer_bounding_box() {
                        Some(b) => {
                            resvg::render_node(node, here.pre_translate(b.x(), b.y()), to);
                        }
                        None => line(path, here, to),
                    },
                },
                _ => {}
            }
        }
    }
}

fn marked(id: &str) -> Option<usize> {
    id.strip_prefix(MARK)?.parse().ok()
}

/// The part of the band that a box is on, with two pixels around it; none if it is not on it.
fn on_band(bounds: Rect, at: Transform, band: &PixmapMut) -> Option<IntRect> {
    let b = bounds.transform(at)?;
    let left = (b.left().floor() - 2.0).max(0.0);
    let top = (b.top().floor() - 2.0).max(0.0);
    let right = (b.right().ceil() + 2.0).min(band.width() as f32);
    let bottom = (b.bottom().ceil() + 2.0).min(band.height() as f32);
    if right <= left || bottom <= top {
        return None;
    }
    IntRect::from_ltrb(left as i32, top as i32, right as i32, bottom as i32)
}

/// What is painted by itself before it goes onto the band, no larger than its part of that.
struct Layer {
    part: IntRect,
    pixmap: Pixmap,
}

impl Layer {
    fn new(part: IntRect) -> Option<Layer> {
        let pixmap = Pixmap::new(part.width(), part.height())?;
        Some(Layer { part, pixmap })
    }

    /// A place on the band as one on the layer.
    fn at(&self, on_band: Transform) -> Transform {
        Transform::from_translate(-self.part.x() as f32, -self.part.y() as f32).pre_concat(on_band)
    }

    fn onto(&self, to: &mut PixmapMut, opacity: f32) {
        let how = PixmapPaint {
            opacity,
            ..PixmapPaint::default()
        };
        let (x, y) = (self.part.x(), self.part.y());
        to.draw_pixmap(
            x,
            y,
            self.pixmap.as_ref(),
            &how,
            Transform::identity(),
            None,
        );
    }
}

/// An icon, as large as its place has room for and in the middle of it. By itself first: it may blend.
fn picture(tree: &Tree, place: Rect, here: Transform, part: IntRect, to: &mut PixmapMut) {
    let (width, height) = (tree.size().width(), tree.size().height());
    let scale = (place.width() / width).min(place.height() / height);
    let Some(mut layer) = Layer::new(part) else {
        return;
    };
    let at = layer
        .at(here)
        .pre_translate(
            place.x() + (place.width() - width * scale) / 2.0,
            place.y() + (place.height() - height * scale) / 2.0,
        )
        .pre_scale(scale, scale);
    resvg::render(tree, at, &mut layer.pixmap.as_mut());
    layer.onto(to, 1.0);
}

/// A line straight across or down: its box has no area, and `render_node` paints none of those.
fn line(path: &usvg::Path, here: Transform, to: &mut PixmapMut) {
    let Some(stroke) = path.stroke().filter(|_| path.is_visible()) else {
        return;
    };
    let usvg::Paint::Color(colour) = stroke.paint() else {
        return;
    };
    let mut paint = Paint::default();
    paint.set_color_rgba8(
        colour.red,
        colour.green,
        colour.blue,
        stroke.opacity().to_u8(),
    );
    to.stroke_path(path.data(), &paint, &stroke.to_tiny_skia(), here, None);
}
