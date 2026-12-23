//! The workspace: one model of boxes and connections, and the views that place parts of it.
//!
//! The same JSON as `packages/model/src/diagram/workspace.ts` writes, field for field: an optional
//! field is absent rather than empty where the TypeScript code leaves it out, and a record keeps
//! the order of its keys (`IndexMap`), since code walks it in that order. Parts that no ported
//! change reads yet are kept as JSON (`Value`) until their family of changes is ported.

use std::collections::BTreeSet;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::quick::{HashMap, IndexMap};
use crate::shared::Shared;

/// A record of the TypeScript code: an object whose keys are ids, in the order they were set.
pub type Record<T> = IndexMap<String, T>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub model: Model,
    pub views: Vec<Shared<View>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hints: Option<HintSettings>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<KeySettings>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<TagGroup>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decisions: Option<Vec<Decision>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_decision: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interactions: Option<Record<Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sysml_sources: Option<Vec<Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon_sets: Option<Vec<CustomIconSet>>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Model {
    pub objects: Shared<Vec<Shared<ModelObject>>>,
    pub connections: Shared<Vec<Shared<Connection>>>,
    /// Where the objects stand in the list, by their ids (`Model::object`).
    #[serde(skip)]
    pub places: Places,
}

impl Model {
    /// Where the object of an id stands (`objectById`), mostly in one look: a change asks for each
    /// card of each view and each end of each connection, and a search through all objects for each
    /// of them made it slower with the square of the workspace.
    pub fn place(&self, id: &str) -> Option<usize> {
        let mut kept = self.places.kept();
        // The list may have changed since: a place is looked at before it is believed.
        let said = kept.by_id.as_ref().and_then(|places| places.get(id));
        if let Some(at) = said
            && self.objects.get(*at).is_some_and(|o| o.id == id)
        {
            return Some(*at);
        }
        let found = self.objects.iter().position(|o| o.id == id);
        let looked = found.map_or(self.objects.len(), |at| at + 1);
        crate::work::did(looked);
        // Written anew only for boxes that are there: one that is not is searched for in full
        // whatever is written down.
        if found.is_some() || kept.by_id.is_none() {
            kept.searched += looked;
        }
        if kept.searched > SEARCHES * self.objects.len() {
            crate::work::did(self.objects.len());
            let mut places =
                HashMap::with_capacity_and_hasher(self.objects.len(), Default::default());
            for (at, object) in self.objects.iter().enumerate() {
                places.entry(object.id.clone()).or_insert(at);
            }
            *kept = Kept {
                by_id: Some(Arc::new(places)),
                searched: 0,
            };
        }
        found
    }

    /// The object of an id.
    pub fn object(&self, id: &str) -> Option<&ModelObject> {
        self.place(id).map(|at| &*self.objects[at])
    }

    /// Some objects by their ids, each once and in the model's order (`objectsInOrder`).
    pub fn in_order<'i>(&self, ids: impl IntoIterator<Item = &'i String>) -> Vec<&ModelObject> {
        let places: BTreeSet<usize> = ids.into_iter().filter_map(|id| self.place(id)).collect();
        places.into_iter().map(|at| &*self.objects[at]).collect()
    }
}

/// How many searches through the whole list are done before the places are written down: writing
/// them takes about as long, and a list a box was just added to is searched for that one alone.
const SEARCHES: usize = 8;

/// Where the objects of a model stand, by their ids: written down once searching has cost more
/// than that, shared by the copies of a model, and written anew when enough of it is out of date.
/// It says nothing about the model: two models are the same whatever they have of it.
#[derive(Default)]
pub struct Places(Mutex<Kept>);

#[derive(Clone, Default)]
struct Kept {
    by_id: Option<Arc<HashMap<String, usize>>>,
    /// How many objects were looked at since because that did not say where.
    searched: usize,
}

impl Places {
    fn kept(&self) -> MutexGuard<'_, Kept> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Lets go of them: a history keeps many workspaces, and asks nothing of most (`History::thin`).
    pub fn forget(&self) {
        *self.kept() = Kept::default();
    }

    #[cfg(test)]
    pub fn held(&self) -> bool {
        self.kept().by_id.is_some()
    }
}

impl Clone for Places {
    fn clone(&self) -> Self {
        Places(Mutex::new(self.kept().clone()))
    }
}

impl PartialEq for Places {
    fn eq(&self, _: &Self) -> bool {
        true
    }
}

impl std::fmt::Debug for Places {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Places")
    }
}

/// A box of the model. It exists once and can be placed on many views.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelObject {
    pub id: String,
    pub kind: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub technology: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shape: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub columns: Option<Vec<TableColumn>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inside: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub region: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icons: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instances: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uml: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sysml: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub view_enclosing: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub svg: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub drawn_text: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sources: Option<Vec<SourceLink>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TableColumn {
    pub name: String,
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub column_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
}

/// Where a gathered box or relationship came from (J99).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceLink {
    pub workspace: String,
    pub workspace_name: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external: Option<bool>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Connection {
    pub id: String,
    pub from: String,
    pub to: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub technology: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub colour: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uml: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sysml: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub constraints: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub messages: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sources: Option<Vec<SourceLink>>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Size {
    pub width: f64,
    pub height: f64,
}

/// A frame on one view around some of its cards.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ViewGroup {
    pub id: String,
    pub name: String,
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub group_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub colour: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub opacity: Option<f64>,
    pub members: Vec<String>,
}

/// A diagram: some boxes of the model and where they sit.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scope: Option<String>,
    pub positions: Shared<Record<Point>>,
    pub connections: Shared<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sizes: Option<Shared<Record<Size>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub groups: Option<Shared<Vec<ViewGroup>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deployed: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub around: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attached: Option<Shared<Record<String>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flow: Option<Flow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notation: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub left_off: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enclosing: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interaction: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sysml: Option<Value>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Flow {
    pub steps: Vec<FlowStep>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FlowStep {
    pub id: String,
    pub connection: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub technology: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reverse: Option<bool>,
}

/// What the entries of the key mean (J92).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct KeySettings {
    pub meanings: Record<String>,
}

/// The rule sets switched off and the hints ignored (J87).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct HintSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub off: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ignored: Option<Vec<String>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Tag {
    pub id: String,
    pub name: String,
}

/// A group of tags: what a perspective shows (J12).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TagGroup {
    pub id: String,
    pub name: String,
    pub tags: Vec<Tag>,
}

/// An architecture decision (J101), in Nygard's format.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Decision {
    pub number: f64,
    pub title: String,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub superseded_by: Option<f64>,
    pub date: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decision: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub consequences: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub boxes: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub connections: Option<Vec<String>>,
}

/// A set of custom icons the workspace holds (#104): only the icons put into it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CustomIconSet {
    pub prefix: String,
    pub name: String,
    pub licence: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    pub icons: Record<String>,
}

/// The id of the Overview, the view every workspace starts with.
pub const ROOT_VIEW_ID: &str = "landscape";

impl Workspace {
    /// An empty workspace: no boxes, and the Overview.
    pub fn empty() -> Workspace {
        Workspace {
            model: Model::default(),
            views: vec![View::new(ROOT_VIEW_ID).into()],
            hints: None,
            key: None,
            tags: None,
            decisions: None,
            last_decision: None,
            interactions: None,
            sysml_sources: None,
            icon_sets: None,
        }
    }
}

impl View {
    /// The frames on it.
    pub fn groups(&self) -> &[ViewGroup] {
        self.groups.as_ref().map_or(&[], |groups| groups)
    }

    /// A view with nothing on it.
    pub fn new(id: &str) -> View {
        View {
            id: id.to_string(),
            name: None,
            scope: None,
            positions: Record::default().into(),
            connections: Vec::new().into(),
            sizes: None,
            groups: None,
            deployed: None,
            around: None,
            attached: None,
            flow: None,
            notation: None,
            left_off: None,
            context: None,
            enclosing: None,
            interaction: None,
            sysml: None,
        }
    }
}
