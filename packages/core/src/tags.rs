//! Tags and their groups (J12): `packages/model/src/diagram/tags.ts`.

use std::borrow::Cow;
use std::collections::HashSet;

use crate::js::{same_name, trim};
use crate::model::{ModelObject, Tag, TagGroup, Workspace};

/// The first id of a prefix not taken: `t1`, `t2`, …
fn free_id(prefix: &str, taken: &HashSet<String>) -> String {
    let mut n = taken.len() + 1;
    for i in 1..n {
        let id = format!("{prefix}{i}");
        if !taken.contains(&id) {
            return id;
        }
    }
    while taken.contains(&format!("{prefix}{n}")) {
        n += 1;
    }
    format!("{prefix}{n}")
}

/// The workspace with these groups of tags; none: without any.
fn with_groups(mut ws: Workspace, groups: Vec<TagGroup>) -> Workspace {
    ws.tags = (!groups.is_empty()).then_some(groups);
    ws
}

/// An object with these tags; none: without the field.
fn with_tags(object: &mut ModelObject, tags: Vec<String>) {
    object.tags = (!tags.is_empty()).then_some(tags);
}

/// A workspace whose objects carry their tags as `change` says.
fn retagged<'a>(
    ws: Cow<'a, Workspace>,
    change: impl Fn(&ModelObject) -> Option<Vec<String>>,
) -> Cow<'a, Workspace> {
    let changes: Vec<Option<Vec<String>>> = ws.model.objects.iter().map(|o| change(o)).collect();
    if changes.iter().all(Option::is_none) {
        return ws;
    }
    let mut out = ws.into_owned();
    for (object, tags) in out.model.objects.iter_mut().zip(changes) {
        if let Some(tags) = tags {
            with_tags(object, tags);
        }
    }
    Cow::Owned(out)
}

/// The index of the group a tag stands in.
fn group_of(ws: &Workspace, tag_id: &str) -> Option<usize> {
    ws.tags
        .as_ref()?
        .iter()
        .position(|group| group.tags.iter().any(|tag| tag.id == tag_id))
}

/// Give a box a tag of a group, both by their names: a group or tag of that name is taken (case
/// and spaces aside), else made. The box's tag of that group before goes: one per group.
pub fn tag_object<'a>(
    ws: &'a Workspace,
    object_id: &str,
    group_name: &str,
    tag_name: &str,
) -> Cow<'a, Workspace> {
    let Some(at) = ws.model.objects.iter().position(|o| o.id == object_id) else {
        return Cow::Borrowed(ws);
    };
    let (group_wanted, tag_wanted) = (trim(group_name), trim(tag_name));
    if group_wanted.is_empty() || tag_wanted.is_empty() {
        return Cow::Borrowed(ws);
    }
    // `groups === ws.tags`: false from the start when the workspace has no groups (`?? []`).
    let mut grown = ws.tags.is_none();
    let mut groups = ws.tags.clone().unwrap_or_default();
    let g = match groups.iter().position(|g| same_name(&g.name, group_wanted)) {
        Some(g) => g,
        None => {
            let taken = groups.iter().map(|g| g.id.clone()).collect();
            groups.push(TagGroup {
                id: free_id("g", &taken),
                name: group_wanted.to_string(),
                tags: Vec::new(),
            });
            grown = true;
            groups.len() - 1
        }
    };
    let tag_id = match groups[g]
        .tags
        .iter()
        .find(|t| same_name(&t.name, tag_wanted))
    {
        Some(tag) => tag.id.clone(),
        None => {
            let taken = groups
                .iter()
                .flat_map(|g| g.tags.iter().map(|t| t.id.clone()))
                .collect();
            let id = free_id("t", &taken);
            groups[g].tags.push(Tag {
                id: id.clone(),
                name: tag_wanted.to_string(),
            });
            grown = true;
            id
        }
    };
    let own: HashSet<&str> = groups[g].tags.iter().map(|t| t.id.as_str()).collect();
    let before = ws.model.objects[at].tags.clone().unwrap_or_default();
    if before.contains(&tag_id) && !grown {
        return Cow::Borrowed(ws);
    }
    let mut tags: Vec<String> = before
        .into_iter()
        .filter(|id| !own.contains(id.as_str()))
        .collect();
    tags.push(tag_id);
    let mut out = ws.clone();
    with_tags(&mut out.model.objects[at], tags);
    Cow::Owned(with_groups(out, groups))
}

/// Take a tag off a box. The tag stays, for other boxes.
pub fn untag_object<'a>(ws: &'a Workspace, object_id: &str, tag_id: &str) -> Cow<'a, Workspace> {
    retagged(Cow::Borrowed(ws), |object| {
        let tags = object.tags.as_ref()?;
        (object.id == object_id && tags.iter().any(|t| t == tag_id))
            .then(|| tags.iter().filter(|t| *t != tag_id).cloned().collect())
    })
}

/// Give a tag another name; not one its group has already, nor none.
pub fn rename_tag<'a>(ws: &'a Workspace, tag_id: &str, name: &str) -> Cow<'a, Workspace> {
    let Some(g) = group_of(ws, tag_id) else {
        return Cow::Borrowed(ws);
    };
    let wanted = trim(name);
    let group = &ws.tags.as_ref().unwrap()[g];
    let Some(t) = group.tags.iter().position(|t| t.id == tag_id) else {
        return Cow::Borrowed(ws);
    };
    if wanted.is_empty()
        || group.tags[t].name == wanted
        || group
            .tags
            .iter()
            .enumerate()
            .any(|(i, other)| i != t && same_name(&other.name, wanted))
    {
        return Cow::Borrowed(ws);
    }
    let mut out = ws.clone();
    out.tags.as_mut().unwrap()[g].tags[t].name = wanted.to_string();
    Cow::Owned(out)
}

/// Give a group of tags another name; not one another group has, nor none.
pub fn rename_tag_group<'a>(ws: &'a Workspace, group_id: &str, name: &str) -> Cow<'a, Workspace> {
    let Some(groups) = ws.tags.as_ref() else {
        return Cow::Borrowed(ws);
    };
    let Some(g) = groups.iter().position(|g| g.id == group_id) else {
        return Cow::Borrowed(ws);
    };
    let wanted = trim(name);
    if wanted.is_empty()
        || groups[g].name == wanted
        || groups
            .iter()
            .enumerate()
            .any(|(i, other)| i != g && same_name(&other.name, wanted))
    {
        return Cow::Borrowed(ws);
    }
    let mut out = ws.clone();
    out.tags.as_mut().unwrap()[g].name = wanted.to_string();
    Cow::Owned(out)
}

/// Delete a tag: from its group and from every box.
pub fn remove_tag<'a>(ws: &'a Workspace, tag_id: &str) -> Cow<'a, Workspace> {
    let Some(g) = group_of(ws, tag_id) else {
        return Cow::Borrowed(ws);
    };
    let mut groups = ws.tags.clone().unwrap();
    groups[g].tags.retain(|t| t.id != tag_id);
    let kept = with_groups(ws.clone(), groups);
    let out = retagged(Cow::Owned(kept), |object| {
        let tags = object.tags.as_ref()?;
        tags.iter()
            .any(|t| t == tag_id)
            .then(|| tags.iter().filter(|t| *t != tag_id).cloned().collect())
    });
    Cow::Owned(out.into_owned())
}

/// Delete a group of tags with its tags, from every box.
pub fn remove_tag_group<'a>(ws: &'a Workspace, group_id: &str) -> Cow<'a, Workspace> {
    let Some(groups) = ws.tags.as_ref() else {
        return Cow::Borrowed(ws);
    };
    let Some(g) = groups.iter().position(|g| g.id == group_id) else {
        return Cow::Borrowed(ws);
    };
    let gone: HashSet<String> = groups[g].tags.iter().map(|t| t.id.clone()).collect();
    let mut left = groups.clone();
    left.remove(g);
    let kept = with_groups(ws.clone(), left);
    let out = retagged(Cow::Owned(kept), |object| {
        let tags = object.tags.as_ref()?;
        tags.iter().any(|t| gone.contains(t)).then(|| {
            tags.iter()
                .filter(|t| !gone.contains(*t))
                .cloned()
                .collect()
        })
    });
    Cow::Owned(out.into_owned())
}

/// The groups of tags after a change that knows nothing of them.
pub fn kept_tags<'a>(before: &Workspace, after: Cow<'a, Workspace>) -> Cow<'a, Workspace> {
    if after.tags.is_some() || before.tags.is_none() {
        return after;
    }
    let mut out = after.into_owned();
    out.tags = before.tags.clone();
    Cow::Owned(out)
}
