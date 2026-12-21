//! Opening what stands for an interaction (UML 14/15, J116, `uml/interactionOverviewEvents.ts`): a
//! node of an interaction overview (an interaction use, an inline interaction) or a `ref` fragment
//! of a sequence diagram opens onto a view of the interaction it names, made the first time:
//! `interactionOpened`.

use std::borrow::Cow;

use serde_json::{Value, json};

use crate::boxes;
use crate::event::Applied;
use crate::interactions::{self, INTERACTION_NOTATIONS};
use crate::js;
use crate::model::{View, Workspace};
use crate::uml;

/// `interactionNotation`: the drawing a view of an interaction is, a sequence diagram unless its
/// notation says another; none for a view of none.
pub(crate) fn interaction_notation(view: &View) -> Option<&str> {
    view.interaction.as_ref()?;
    Some(match view.notation.as_deref() {
        Some(n) if INTERACTION_NOTATIONS.contains(&n) => n,
        _ => "umlSequence",
    })
}

/// `interactionDrawingOf`: the drawing of its interaction a box opens onto, a sequence diagram;
/// none for a box that opens onto no interaction.
pub(crate) fn interaction_drawing_of(said: Option<&Value>) -> Option<&'static str> {
    let opens = matches!(uml::metaclass(said), Some("InteractionUse" | "Interaction"));
    uml::notation_inside(said).filter(|n| opens && INTERACTION_NOTATIONS.contains(n))
}

/// `opensOntoInteraction`: a node of an interaction overview (J116), whose metaclass has the part
/// `interaction`.
pub(crate) fn opens_onto_interaction(said: Option<&Value>) -> bool {
    matches!(uml::metaclass(said), Some("InteractionUse" | "Interaction"))
}

/// `interactionViewOf`: the view a node of an interaction overview opens onto; none while there is
/// none, or for any other box.
pub(crate) fn interaction_view_of(ws: &Workspace, id: &str) -> Option<String> {
    let said = boxes::object(ws, id)?.uml.as_ref();
    let notation = interaction_drawing_of(said)?;
    let interaction = said?.get("interaction")?.as_str()?;
    if !has_interaction(ws, interaction) {
        return None;
    }
    ws.views
        .iter()
        .find(|v| {
            v.interaction.as_deref() == Some(interaction)
                && interaction_notation(v) == Some(notation)
        })
        .map(|v| v.id.clone())
}

fn has_interaction(ws: &Workspace, id: &str) -> bool {
    ws.interactions
        .as_ref()
        .is_some_and(|all| all.contains_key(id))
}

/// `drawn`: the interaction drawn in a notation on a view of its own, beside a view that shows it;
/// none when it is drawn so, or cannot be.
fn drawn(
    ws: &Workspace,
    from_view: &str,
    name: &str,
    interaction: &str,
    notation: &str,
) -> Applied<Option<Workspace>> {
    let shown = ws.views.iter().any(|v| {
        v.interaction.as_deref() == Some(interaction) && interaction_notation(v) == Some(notation)
    });
    if has_interaction(ws, interaction) && shown {
        return Ok(None);
    }
    // Its lifelines stand on the views of the box a view of it is about: the new one goes there too.
    let beside = ws
        .views
        .iter()
        .find(|v| v.interaction.as_deref() == Some(interaction))
        .map_or(from_view, |v| v.id.as_str())
        .to_string();
    let opened = boxes::open_view(ws, &beside)?;
    let shown = interactions::show_interaction(
        &opened,
        &beside,
        Some(&json!(name)),
        interaction,
        Some(&json!(notation)),
    )?;
    Ok(match shown {
        Cow::Owned(shown) => Some(shown),
        Cow::Borrowed(_) => None,
    })
}

/// `applyInteractionOverviewEvent`: a node or a ref fragment opened.
pub fn open_interaction<'a>(ws: &'a Workspace, event: &Value) -> Applied<Cow<'a, Workspace>> {
    let view = event
        .get("view")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let name = event
        .get("name")
        .and_then(Value::as_str)
        .map(js::trim)
        .unwrap_or_default();
    if name.is_empty() {
        return Ok(Cow::Borrowed(ws));
    }
    let done = |made: Option<Workspace>| match made {
        Some(made) => Cow::Owned(made),
        None => Cow::Borrowed(ws),
    };
    if let Some(Value::String(object_id)) = event.get("object") {
        let Some(index) = ws.model.objects.iter().position(|o| &o.id == object_id) else {
            return Ok(Cow::Borrowed(ws));
        };
        let object = &ws.model.objects[index];
        let notation = interaction_drawing_of(object.uml.as_ref());
        let (Some(said), Some(notation)) = (object.uml.as_ref(), notation) else {
            return Ok(Cow::Borrowed(ws));
        };
        if let Some(named) = said.get("interaction").and_then(Value::as_str)
            && has_interaction(ws, named)
        {
            return Ok(done(drawn(ws, view, name, named, notation)?));
        }
        // The first time: a new interaction, which the node names from then on.
        let id = interactions::next_interaction_id(ws.interactions.as_ref())?;
        let mut with_new = ws.clone();
        with_new
            .interactions
            .get_or_insert_with(Default::default)
            .insert(id.clone(), json!({ "lifelines": [], "fragments": [] }));
        if let Some(Value::Object(fields)) = with_new.model.objects[index].uml.as_mut() {
            fields.insert("interaction".into(), json!(id));
        }
        return Ok(done(drawn(&with_new, view, name, &id, notation)?));
    }
    if let Some(Value::String(interaction)) = event.get("interaction")
        && has_interaction(ws, interaction)
    {
        return Ok(done(drawn(ws, view, name, interaction, "umlSequence")?));
    }
    Ok(Cow::Borrowed(ws))
}
