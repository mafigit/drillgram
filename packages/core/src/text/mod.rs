//! Text laid out by the core (#116, slice 5; spike B of #105): measured with the fonts it embeds,
//! itemised by what they cover, broken into lines at grapheme clusters, cut with "…", and the room
//! a card's text needs. A client measures only the runs no embedded font draws (emoji, CJK, Arabic,
//! …): the core asks for their widths and keeps them (`ClientWidths`).

pub mod ask;
pub(crate) mod blocks;
mod breaks;
pub mod card;
mod flow;
pub mod fonts;
pub(crate) mod guess;
pub mod itemise;
pub mod measure;
pub(crate) mod name;
mod plain;
pub mod roles;
pub mod wrap;

pub use measure::{ClientWidths, Measure};
pub use roles::{Family, Font, Role};
pub use wrap::{Widths, shortened, truncate, wrap};

#[cfg(test)]
mod tests;
