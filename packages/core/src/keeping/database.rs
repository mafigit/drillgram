//! The server in the client's own database (`browserServer`, apps/web lib/browserServer.ts): a
//! record for each workspace and one for each entry of every log. One request is one piece of work
//! on the database, whole or not at all: the first step says whether it writes.

use serde_json::{Map, Value, json};

use super::{
    FIRST_WORKSPACE, LONG_AGO, Request, Taken, Wanted, answer, begun, id_of, missed, moment,
    name_of, no_name, no_star, not_there, number, opened_now, sent, star_of, taken,
};
use crate::steps::{Client, Done, Stop};

/// A workspace as the database keeps it: `id`, `name`, `head` (the number of the newest entry of
/// its log), `made` (workspaces are listed in the order they were made), `created`, `opened`,
/// `starred`. What else it holds stays.
type Kept = Map<String, Value>;

/// The workspace a new database starts with.
pub(super) fn first(id: String, created: String) -> Value {
    json!({ "id": id, "name": FIRST_WORKSPACE, "head": 0, "made": 1, "created": created })
}

fn at(kept: &Kept, field: &str) -> Done<f64> {
    kept.get(field)
        .and_then(Value::as_f64)
        .ok_or_else(|| Stop::Odd(format!("a workspace is kept without its {field}")))
}

/// A workspace as the server lists it: there is no owner to name, who has the browser is the user.
fn view(kept: &Kept) -> Value {
    json!({
        "id": kept.get("id"),
        "name": kept.get("name"),
        "role": "owner",
        "head": kept.get("head"),
        "createdAt": kept.get("created").unwrap_or(&json!(LONG_AGO)),
        "openedAt": kept.get("opened"),
        "starred": kept.get("starred") == Some(&Value::Bool(true)),
    })
}

/// A record with some of its fields set.
fn with(mut kept: Kept, fields: &[(&str, Value)]) -> Kept {
    for (field, value) in fields {
        kept.insert((*field).into(), value.clone());
    }
    kept
}

async fn all(client: &Client) -> Done<Vec<Kept>> {
    client.find(json!({ "do": "workspaces" })).await
}

async fn put(client: &Client, kept: &Kept) {
    client.ask(json!({ "do": "put", "workspace": kept })).await;
}

pub(super) async fn answered(client: &Client, request: Request) -> Done<Value> {
    if request.wanted == Wanted::Append && request.body.is_none() {
        return Err(Stop::Odd("an append sends its entries".into()));
    }
    let writes = !matches!(request.wanted, Wanted::List | Wanted::Read);
    let now = begun(client, writes).await?;
    match request.wanted {
        Wanted::List => return list(client).await,
        Wanted::Create => return create(client, request, now).await,
        _ => {}
    }
    let id = &request.id;
    let found: Option<Kept> = client.find(json!({ "do": "workspace", "id": id })).await?;
    let Some(kept) = found else {
        return Ok(not_there());
    };
    match request.wanted {
        Wanted::Rename => {
            let Some(name) = name_of(&request.body) else {
                return Ok(no_name());
            };
            let kept = with(kept, &[("name", json!(name))]);
            put(client, &kept).await;
            Ok(answer(200, view(&kept)))
        }
        Wanted::Remove => {
            client.ask(json!({ "do": "remove", "id": id })).await;
            client.ask(json!({ "do": "removeEntries", "id": id })).await;
            Ok(json!({ "do": "answer", "status": 204 }))
        }
        Wanted::Opened => {
            let all = all(client).await?;
            let others = all.iter().filter_map(|known| known.get("opened"));
            let opened = json!(opened_now(others, now)?);
            put(client, &with(kept, &[("opened", opened.clone())])).await;
            Ok(answer(200, json!({ "openedAt": opened })))
        }
        Wanted::Starred => {
            let Some(starred) = star_of(&request.body) else {
                return Ok(no_star());
            };
            put(client, &with(kept, &[("starred", json!(starred))])).await;
            Ok(answer(200, json!({ "starred": starred })))
        }
        // The client puts the entries into the answer itself: a log goes through no one for nothing.
        Wanted::Read => {
            let mut answer = answer(200, json!({ "head": kept.get("head") }));
            answer["entriesAfter"] = number(request.after);
            Ok(answer)
        }
        Wanted::Append => append(client, kept, &request).await,
        // Every entry goes and one in their place says so. The numbers go on: nobody appends
        // after an entry that is gone.
        Wanted::Clear => {
            let head = number(at(&kept, "head")? + 1.0);
            client.ask(json!({ "do": "removeEntries", "id": id })).await;
            let entry = json!({ "type": "cleared" });
            client
                .ask(json!({ "do": "addEntry", "id": id, "seq": head, "entry": entry }))
                .await;
            put(client, &with(kept, &[("head", head.clone())])).await;
            Ok(answer(200, json!({ "head": head })))
        }
        Wanted::Session | Wanted::List | Wanted::Create => unreachable!("answered before"),
    }
}

async fn list(client: &Client) -> Done<Value> {
    let mut made = Vec::new();
    for kept in all(client).await? {
        made.push((at(&kept, "made")?, kept));
    }
    made.sort_by(|(a, _), (b, _)| a.total_cmp(b));
    let views = made.iter().map(|(_, kept)| view(kept)).collect();
    Ok(answer(200, Value::Array(views)))
}

async fn create(client: &Client, request: Request, now: f64) -> Done<Value> {
    let Some(name) = name_of(&request.body) else {
        return Ok(no_name());
    };
    let mut newest = 0.0_f64;
    for kept in all(client).await? {
        newest = newest.max(at(&kept, "made")?);
    }
    let created = moment(now)?;
    let made = json!({ "id": request.new_id, "name": name, "head": 0, "made": number(newest + 1.0), "created": created });
    let Value::Object(made) = made else {
        unreachable!("an object")
    };
    client.ask(json!({ "do": "add", "workspace": made })).await;
    Ok(answer(201, view(&made)))
}

/// An entry as the database keeps it, with its number.
#[derive(serde::Deserialize)]
struct Row {
    seq: f64,
    entry: Value,
}

async fn append(client: &Client, kept: Kept, request: &Request) -> Done<Value> {
    let sent = sent(&request.body)?;
    let head = at(&kept, "head")?;
    let id = &request.id;
    let next: Vec<Row>;
    let held: Option<Vec<Option<&str>>> = if head == sent.after {
        None
    } else {
        let after = number(sent.after);
        next = client
            .find(json!({ "do": "entries", "id": id, "after": after, "most": sent.entries.len() }))
            .await?;
        let follows = |(at, row): (usize, &Row)| row.seq == sent.after + 1.0 + at as f64;
        Some(
            next.iter()
                .enumerate()
                .map(|(at, row)| follows((at, row)).then(|| id_of(&row.entry)).flatten())
                .collect(),
        )
    };
    let (from, new_head) = match taken(&sent, head, held.as_deref()) {
        Taken::Missed => return Ok(missed(head)),
        Taken::From { held, head } => (held, number(head)),
    };
    if from < sent.entries.len() {
        // The entries asked to be appended, from this one on, numbered from after the head on.
        client
            .ask(json!({ "do": "append", "id": id, "after": number(head), "from": from }))
            .await;
        put(client, &with(kept, &[("head", new_head.clone())])).await;
    }
    let mut answer = answer(200, json!({ "head": new_head }));
    answer["worthKeeping"] = json!(true);
    Ok(answer)
}
