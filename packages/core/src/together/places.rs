//! A place that is taken by now: `together/places.ts` of the model. The second side put a card where
//! the first has another one since; it goes to the free place nearest, and the change says that place.

use std::borrow::Cow;

use serde_json::{Value, json};

use super::facts::{list, text};
use crate::boxes::{
    PointArg, arrange_view, card_size, find_view, free_place_near, move_object, point_arg,
    resize_card, size_arg,
};
use crate::model::{Point, Size, View, Workspace};

/// A card that went elsewhere than its own side put it: the view and the box, by their ids there.
pub struct Moved {
    pub view: String,
    pub object: String,
    pub wanted: Point,
}

fn at(view: Option<&View>, object: &str) -> Option<Point> {
    view?.positions.get(object).copied()
}
fn place_of(value: &Value, field: &str) -> Option<Point> {
    match point_arg(value.get(field)) {
        PointArg::At(point) => Some(point),
        _ => None,
    }
}
fn said(point: Point) -> Value {
    json!(point)
}

/// The workspaces a change is said for: its own side's before and after it, and the one it comes to.
#[derive(Clone, Copy)]
pub struct Sides<'a> {
    pub own: &'a Workspace,
    pub done: &'a Workspace,
    pub there: &'a Workspace,
}

/// `landed`: a change with the places it gives said as those that are free in the workspace it comes
/// to, where its own side did it and it would be refused there. `event` is the change as made, `now`
/// the same with the ids of the other workspace.
pub fn landed(event: &Value, now: Value, sides: Sides, moved: &mut Vec<Moved>) -> Value {
    match text(event, "type") {
        Some("objectsMoved") => moves_landed(event, now, sides, moved),
        Some("viewArranged") => arrangement_landed(event, now, sides, moved),
        Some("cardResized") => {
            let ids = (text(event, "view"), text(&now, "view"));
            let to = size_landed(event, &now, ids, event, sides, moved);
            with_place(now, None, to)
        }
        Some("objectEdited") => {
            let (Some(card), Some(there)) = (event.get("card"), now.get("card")) else {
                return now;
            };
            let ids = (text(card, "view"), text(there, "view"));
            let to = size_landed(event, &now, ids, card, sides, moved);
            with_place(now, Some("card"), to)
        }
        _ => now,
    }
}

fn with_place(mut now: Value, within: Option<&str>, to: Option<Point>) -> Value {
    if let Some(to) = to {
        match within {
            Some(field) => now[field]["to"] = said(to),
            None => now["to"] = said(to),
        }
    }
    now
}

fn moves_landed(event: &Value, mut now: Value, sides: Sides, moved: &mut Vec<Moved>) -> Value {
    let (Some(view), Some(view_there)) = (text(event, "view"), text(&now, "view")) else {
        return now;
    };
    let mine = find_view(sides.done, view);
    let there = list(&now, "moves");
    let alone: Vec<&str> = there.iter().filter_map(|one| text(one, "object")).collect();
    let mut ws = Cow::Borrowed(sides.there);
    let mut places: Vec<(usize, Point)> = Vec::new();
    for (i, (one, other)) in list(event, "moves").iter().zip(there).enumerate() {
        let (Some(object), Some(object_there)) = (text(one, "object"), text(other, "object"))
        else {
            return now;
        };
        let to = other.get("to");
        let Ok(next) = move_object(&ws, view_there, object_there, to, &alone) else {
            return now;
        };
        let next = next.into_owned();
        if let Some(wanted) = place_of(one, "to")
            && let Some(on) = find_view(&ws, view_there)
            && on.positions.contains_key(object_there)
            && at(mine, object) == Some(wanted)
            && at(find_view(&next, view_there), object_there) != Some(wanted)
        {
            let size = card_size(on, object_there);
            if let Some(free) = free_place_near(&ws, on, object_there, wanted, size)
                && let Ok(put) =
                    move_object(&ws, view_there, object_there, Some(&said(free)), &alone)
            {
                moved.push(Moved {
                    view: view.into(),
                    object: object.into(),
                    wanted,
                });
                places.push((i, free));
                ws = Cow::Owned(put.into_owned());
                continue;
            }
        }
        ws = Cow::Owned(next);
    }
    for (i, free) in places {
        now["moves"][i]["to"] = said(free);
    }
    now
}

fn arrangement_landed(
    event: &Value,
    mut now: Value,
    sides: Sides,
    moved: &mut Vec<Moved>,
) -> Value {
    let (Some(view), Some(view_there)) = (text(event, "view"), text(&now, "view")) else {
        return now;
    };
    let mine = find_view(sides.done, view);
    let Some(on) = find_view(sides.there, view_there) else {
        return now;
    };
    let mut cards: Vec<(&str, &str, Point, Size)> = Vec::new();
    for (one, other) in list(event, "cards").iter().zip(list(&now, "cards")) {
        let (Some(object), Some(object_there)) = (text(one, "object"), text(other, "object"))
        else {
            return now;
        };
        let (Some(to), Some(size)) = (place_of(one, "to"), size_arg(one.get("size"))) else {
            return now;
        };
        if at(mine, object) != Some(to) || !on.positions.contains_key(object_there) {
            return now;
        }
        cards.push((object, object_there, to, size));
    }
    if !matches!(
        arrange_view(sides.there, view_there, now.get("cards")),
        Ok(Cow::Borrowed(_))
    ) {
        return now;
    }
    // One card after the other, among those that stay and those that have their place already.
    let mut among = on.clone();
    for (_, object, _, _) in &cards {
        among.positions.shift_remove(*object);
    }
    let mut places: Vec<(usize, Point)> = Vec::new();
    for (i, (object, object_there, to, size)) in cards.iter().enumerate() {
        let free = free_place_near(sides.there, &among, object_there, *to, *size).unwrap_or(*to);
        among.positions.insert(object_there.to_string(), free);
        let mut sizes = among.sizes.take().unwrap_or_default();
        sizes.insert(object_there.to_string(), *size);
        among.sizes = Some(sizes);
        if free != *to {
            moved.push(Moved {
                view: view.into(),
                object: object.to_string(),
                wanted: *to,
            });
            places.push((i, free));
        }
    }
    for (i, free) in places {
        now["cards"][i]["to"] = said(free);
    }
    now
}

/// `sizeLanded`: where a card goes that its own side made larger or smaller, where that is refused.
fn size_landed(
    event: &Value,
    now: &Value,
    (view, view_there): (Option<&str>, Option<&str>),
    card: &Value,
    sides: Sides,
    moved: &mut Vec<Moved>,
) -> Option<Point> {
    let (view, view_there) = (view?, view_there?);
    let (object, object_there) = (text(event, "object")?, text(now, "object")?);
    let size = size_arg(card.get("size"))?;
    let (mine, had) = (
        find_view(sides.done, view)?,
        find_view(sides.there, view_there)?,
    );
    let from = at(Some(had), object_there)?;
    at(Some(mine), object)?;
    if card_size(mine, object) != size {
        return None;
    }
    let to = place_of(card, "to");
    let wanted = to.unwrap_or(from);
    let arg = to.map_or(PointArg::None, PointArg::At);
    let next = resize_card(sides.there, view_there, object_there, card.get("size"), arg).ok()?;
    let then = find_view(&next, view_there)?;
    if card_size(then, object_there) == size && at(Some(then), object_there) == Some(wanted) {
        return None;
    }
    let free = free_place_near(sides.there, had, object_there, wanted, size)?;
    moved.push(Moved {
        view: view.into(),
        object: object.into(),
        wanted: to.or(at(find_view(sides.own, view), object))?,
    });
    Some(free)
}

/// `withoutPlaces`: a change without the places it gives cards, for each log may have its own.
pub fn without_places(event: &Value) -> Value {
    let nowhere = json!({ "x": 0, "y": 0 });
    let mut event = event.clone();
    let each = |event: &mut Value, field: &str| {
        for one in event[field].as_array_mut().into_iter().flatten() {
            one["to"] = nowhere.clone();
        }
    };
    match text(&event, "type") {
        Some("objectsMoved") => each(&mut event, "moves"),
        Some("viewArranged") => each(&mut event, "cards"),
        Some("cardResized") => event["to"] = nowhere,
        Some("objectEdited") if event.get("card").is_some_and(Value::is_object) => {
            event["card"]["to"] = nowhere;
        }
        Some("changesApplied") => {
            for one in event["events"].as_array_mut().into_iter().flatten() {
                *one = without_places(one);
            }
        }
        _ => {}
    }
    event
}
