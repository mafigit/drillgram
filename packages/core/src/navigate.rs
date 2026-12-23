//! Moving through the views (`drillDown`, `breadcrumb` in `diagram/workspace.ts`, #115): what opens
//! when a box is opened from a view, and the trail from the Overview down to a view. The apps ask
//! the core for both.

use std::borrow::Cow;

use crate::boxes::{ancestors, find_view, is_placed, object, sync_view};
use crate::event::Applied;
use crate::model::{View, Workspace};
use crate::opened::{ensure_view_inside, find_view_inside};
use crate::overview::{interaction_view_of, opens_onto_interaction};

/// What the breadcrumb calls the Overview.
const OVERVIEW: &str = "Overview";

/// One step of the breadcrumb: the view it leads back to and what it says.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Crumb {
    pub view_id: String,
    pub label: String,
}

/// `drillDown`: the workspace with the view inside a box made and brought up to date, and that
/// view's id: from a named view, the named view of the box of that name where it has one. A node
/// of an interaction overview (J116) opens onto its interaction's view, until there is one onto
/// nothing. None from a view that is not there or into what opens nowhere.
pub fn drill_down<'a>(
    ws: &'a Workspace,
    from_view: &str,
    object_id: &str,
) -> Applied<Option<(Cow<'a, Workspace>, String)>> {
    let Some(from) = find_view(ws, from_view) else {
        return Ok(None);
    };
    if opens_onto_interaction(object(ws, object_id).and_then(|o| o.uml.as_ref())) {
        return Ok(interaction_view_of(ws, object_id).map(|id| (Cow::Borrowed(ws), id)));
    }
    let mut with_view = Cow::Borrowed(ws);
    if find_view_inside(ws, object_id).is_none() {
        ensure_view_inside(with_view.to_mut(), object_id);
    }
    let Some(first) = find_view_inside(&with_view, object_id) else {
        return Ok(None);
    };
    let named = from.name.as_ref().and_then(|name| {
        with_view
            .views
            .iter()
            .map(|v| &**v)
            .find(|v| v.scope.as_deref() == Some(object_id) && v.name.as_ref() == Some(name))
    });
    let view_id = named.unwrap_or(first).id.clone();
    let synced = match sync_view(&with_view, &view_id)? {
        Cow::Borrowed(_) => None,
        Cow::Owned(synced) => Some(synced),
    };
    Ok(Some((synced.map_or(with_view, Cow::Owned), view_id)))
}

/// `breadcrumb`: the Overview, then each box the view is inside, outermost first. Each level leads
/// back to its view that shows the box opened from it: its first view when that does, else a named
/// one that does (a deployment node is on "Deployment", J83).
pub fn breadcrumb(ws: &Workspace, view_id: &str) -> Vec<Crumb> {
    let view = find_view(ws, view_id);
    let mut down = ancestors(ws, view.and_then(|v| v.scope.as_deref()));
    down.reverse();
    let back = |scope: Option<&str>, first: Option<&View>, child: Option<&str>, label: &str| {
        let shows = |v: &View| child.is_some_and(|c| is_placed(v, c));
        let named = if first.is_some_and(shows) {
            None
        } else {
            ws.views.iter().find(|v| {
                v.scope.as_deref() == scope && v.name.is_some() && v.flow.is_none() && shows(v)
            })
        };
        match (named, first) {
            (Some(named), _) => Some(Crumb {
                view_id: named.id.clone(),
                label: format!("{label}: {}", named.name.as_deref().unwrap_or_default()),
            }),
            (None, Some(first)) => Some(Crumb {
                view_id: first.id.clone(),
                label: label.to_string(),
            }),
            (None, None) => None,
        }
    };
    let root = back(
        None,
        find_view(ws, crate::model::ROOT_VIEW_ID),
        down.first().map(|o| o.id.as_str()),
        OVERVIEW,
    )
    .unwrap_or_else(|| Crumb {
        view_id: crate::model::ROOT_VIEW_ID.to_string(),
        label: OVERVIEW.to_string(),
    });
    let mut trail = vec![root];
    for (i, above) in down.iter().enumerate() {
        let child = down.get(i + 1).map(|o| o.id.as_str());
        if let Some(crumb) = back(
            Some(&above.id),
            find_view_inside(ws, &above.id),
            child,
            &above.name,
        ) {
            trail.push(crumb);
        }
    }
    trail
}
