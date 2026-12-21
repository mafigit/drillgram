//! The fonts the app writes text in, each a role by name (#116, slice 5): a client asks for the
//! width of a text in a role, not in a CSS font. Each role is one font: its family, its weight and
//! its size in pixels.
//!
//! Spike B (#105) counted 16 fonts. The app draws in 19 today: the 16 of the display list's
//! `drawing.ts` (apps/web/src/scene), the two of `interactionDrawing.ts` (a fragment's operator,
//! a ref's text) and the decision badge of a card (`ObjectNode.vue`). `drawing.ts` measures in
//! the fonts of its `FONT` (CSS strings), which are these roles:
//!
//! | `FONT` of drawing.ts | role |
//! |---|---|
//! | `title` | `title` |
//! | `name` | `name` |
//! | `description`, `feature`, `end`, `meaning` | `description` |
//! | `type` | `type` |
//! | `member` | `member` |
//! | `keywords` | `keywords` |
//! | `badge` | `badge` |
//! | `inside`, `groupType` | `inside` |
//! | `constraint` | `constraint` |
//! | `label`, `keyHeading` | `label` (also `labelSize.ts`: a connection's label) |
//! | `boundaryName` | `boundaryName` |
//! | `groupName` | `groupName` |
//! | `small` | `small` |
//!
//! Drawn but measured in another font by `drawing.ts`, or not measured at all: `tag` (a perspective's
//! tag on an end, measured as `end`), `perspective` (a perspective's badge on a card, drawn in
//! Geist, measured as the mono `badge`), `key` (a table's key sign), `operator`, `reference` and
//! `decision`.
//! The web draws and measures the mono roles in Geist Mono too, as the core does (#118; spike B:
//! the `ui-monospace` it drew in before is SF Mono in Safari and Menlo in Chrome, up to 36 px apart).

/// The family of a role's font.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Family {
    /// Geist.
    Sans,
    /// Geist Mono.
    Mono,
}

/// A font: its family, weight and size in pixels.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Font {
    pub family: Family,
    pub weight: u16,
    pub size: f64,
}

/// What a text is written as.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, PartialOrd, Ord)]
pub enum Role {
    Title,
    Name,
    BoundaryName,
    Reference,
    GroupName,
    Label,
    Small,
    Tag,
    Description,
    Keywords,
    Perspective,
    Decision,
    Inside,
    Operator,
    Constraint,
    Member,
    Badge,
    Type,
    Key,
}

const fn font(family: Family, weight: u16, size: f64) -> Font {
    Font {
        family,
        weight,
        size,
    }
}

use Family::{Mono, Sans};

/// Every role: its name, as a client says it, and its font.
const ROLES: [(Role, &str, Font); 19] = [
    // The title of a drawing (the export).
    (Role::Title, "title", font(Sans, 600, 16.0)),
    // A card's name.
    (Role::Name, "name", font(Sans, 600, 15.0)),
    // The name of the frame of the opened box and of the box around it.
    (Role::BoundaryName, "boundaryName", font(Sans, 600, 14.0)),
    // The text of a ref in a sequence diagram.
    (Role::Reference, "reference", font(Sans, 500, 14.0)),
    // A group's name; a frame's count of instances.
    (Role::GroupName, "groupName", font(Sans, 600, 12.0)),
    // A line's label; the heading of the key.
    (Role::Label, "label", font(Sans, 500, 12.0)),
    // A frame's tag, a row of the key, a guard, a lifeline's name, a timing diagram's labels.
    (Role::Small, "small", font(Sans, 400, 12.0)),
    // A perspective's tag at the end of a line.
    (Role::Tag, "tag", font(Sans, 600, 11.0)),
    // A card's text, a feature of a compartment, a line's end, a meaning in the key.
    (Role::Description, "description", font(Sans, 400, 11.0)),
    // A card's keywords («interface»).
    (Role::Keywords, "keywords", font(Sans, 400, 10.5)),
    // A perspective's badge on a card.
    (Role::Perspective, "perspective", font(Sans, 600, 10.0)),
    // A card's decision badge.
    (Role::Decision, "decision", font(Sans, 500, 10.0)),
    // What a card holds, a group's kind, a compartment's name, a node's inline messages.
    (Role::Inside, "inside", font(Sans, 400, 10.0)),
    // A fragment's operator in a sequence diagram.
    (Role::Operator, "operator", font(Mono, 600, 12.0)),
    // A constraint's text.
    (Role::Constraint, "constraint", font(Mono, 400, 11.0)),
    // A member of a code element.
    (Role::Member, "member", font(Mono, 400, 10.5)),
    // A code element's badge, a count of instances, a sign of the key.
    (Role::Badge, "badge", font(Mono, 600, 10.0)),
    // A card's kind and technology.
    (Role::Type, "type", font(Mono, 400, 10.0)),
    // A table's key sign.
    (Role::Key, "key", font(Mono, 600, 8.5)),
];

impl Role {
    /// Every role, in the order above.
    pub fn all() -> impl Iterator<Item = Role> {
        ROLES.iter().map(|(role, _, _)| *role)
    }

    fn entry(self) -> &'static (Role, &'static str, Font) {
        ROLES
            .iter()
            .find(|(role, _, _)| *role == self)
            .expect("every role has its entry")
    }

    /// Its name, as a client says it.
    pub fn name(self) -> &'static str {
        self.entry().1
    }

    /// Its font.
    pub fn font(self) -> Font {
        self.entry().2
    }

    /// The role of a name; none for a name no role has.
    pub fn named(name: &str) -> Option<Role> {
        ROLES
            .iter()
            .find(|(_, said, _)| *said == name)
            .map(|(role, _, _)| *role)
    }
}
