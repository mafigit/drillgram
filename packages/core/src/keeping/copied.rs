//! "Keep in a folder" (`chooseFolder`, apps/web lib/folder.ts, J71): the workspaces of the
//! client's own database with changes are copied into the folder its user picked. The two places
//! are asked as anybody asks them: each step is a request, its answer the answer.

use serde::Deserialize;
use serde_json::{Value, json};

use crate::from_text::from_text;
use crate::steps::{self, Client, Done, Stop};
use crate::workspace_file::since_cleared;

/// What a place answered.
#[derive(Deserialize)]
struct Answer {
    status: u16,
    #[serde(default)]
    data: Value,
}

#[derive(Deserialize)]
struct Listed {
    id: String,
    name: String,
    head: f64,
}

#[derive(Deserialize)]
struct Asked {
    /// The workspace that is open.
    open: Option<String>,
}

async fn ask(client: &Client, place: &str, method: &str, path: &str, body: Value) -> Done<Answer> {
    let step = json!({ "do": "ask", "in": place, "method": method, "path": path });
    let mut step = step;
    if !body.is_null() {
        step["body"] = body;
    }
    client.find(step).await
}

fn read<T: serde::de::DeserializeOwned>(data: Value) -> Done<T> {
    serde_json::from_value(data).map_err(|why| Stop::Odd(why.to_string()))
}

async fn made(client: &Client, name: &str) -> Done<Result<String, Value>> {
    let answer = ask(
        client,
        "folder",
        "POST",
        "/workspaces",
        json!({ "name": name }),
    )
    .await?;
    match answer.data.get("id").and_then(Value::as_str) {
        Some(id) if answer.status == 201 => Ok(Ok(id.to_string())),
        _ => Ok(Err(not_taken(name))),
    }
}

fn not_taken(name: &str) -> Value {
    let why = format!("The folder did not take the workspace {name}.");
    json!({ "do": "refused", "why": why })
}

async fn copied(client: Client, open: Option<String>) -> Done<Value> {
    let client = &client;
    let kept = ask(client, "database", "GET", "/workspaces", Value::Null).await?;
    let kept: Vec<Listed> = read(kept.data)?;
    let mut open_there: Option<String> = None;
    for workspace in &kept {
        if workspace.head == 0.0 {
            continue;
        }
        let path = format!("/workspaces/{}/log?after=0", workspace.id);
        let mut log = ask(client, "database", "GET", &path, Value::Null)
            .await?
            .data;
        let rows: Vec<Value> = read(log["entries"].take())?;
        let entries: Vec<Value> = rows
            .into_iter()
            .map(|mut row| row["entry"].take())
            .collect();
        let id = match made(client, &workspace.name).await? {
            Ok(id) => id,
            Err(refused) => return Ok(refused),
        };
        let path = format!("/workspaces/{id}/log");
        let body = json!({ "after": 0, "entries": since_cleared(&entries) });
        if ask(client, "folder", "POST", &path, body).await?.status != 200 {
            return Ok(not_taken(&workspace.name));
        }
        if open.as_ref() == Some(&workspace.id) {
            open_there = Some(id);
        }
    }
    // A folder with no workspace gets the open one, empty as it is: the editor stays open.
    let opened = kept.iter().find(|one| Some(&one.id) == open.as_ref());
    if let (None, Some(opened)) = (&open_there, opened) {
        let there = ask(client, "folder", "GET", "/workspaces", Value::Null).await?;
        if there.data.as_array().is_some_and(Vec::is_empty) {
            match made(client, &opened.name).await? {
                Ok(id) => open_there = Some(id),
                Err(refused) => return Ok(refused),
            }
        }
    }
    Ok(json!({ "do": "copied", "open": open_there }))
}

/// `{open?}` → the first step, or what came of it: `{do: "copied", open}` with the id the open
/// workspace has in the folder, or `{do: "refused", why}`.
pub fn copy_json(input: &str) -> String {
    match from_text::<Asked>(input) {
        Ok(asked) => steps::begin(|client| copied(client, asked.open)).to_string(),
        Err(why) => json!({ "error": why.to_string() }).to_string(),
    }
}
