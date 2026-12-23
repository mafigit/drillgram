//! JSON text read into a part of the model or a question of a caller.

use serde::de::DeserializeOwned;

/// `serde_json::from_str`, a struct from an object alone.
#[cfg_attr(not(test), expect(dead_code, reason = "its callers come with it"))]
pub fn from_text<T: DeserializeOwned>(text: &str) -> serde_json::Result<T> {
    serde_json::from_str(text)
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::from_text;
    use crate::model::{ModelObject, View, Workspace};

    fn workspace(objects: Value) -> String {
        json!({
            "model": { "objects": objects, "connections": [] },
            "views": [],
        })
        .to_string()
    }

    /// What the reference has for a box is an object. In a list of its fields it is none, however
    /// deep it is in what is read.
    #[test]
    fn a_struct_is_read_from_an_object_alone() {
        assert!(from_text::<crate::model::Point>(r#"{"x":1,"y":2}"#).is_ok());
        assert!(from_text::<crate::model::Point>("[1,2]").is_err());
        assert!(from_text::<Vec<crate::model::Point>>("[[1,2]]").is_err());
        assert!(from_text::<Option<crate::model::Point>>("[1,2]").is_err());
        let places = |place: &str| {
            format!(r#"{{"id":"v","name":"V","positions":{{"a":{place}}},"connections":[]}}"#)
        };
        assert!(from_text::<View>(&places(r#"{"x":1,"y":2}"#)).is_ok());
        assert!(from_text::<View>(&places("[1,2]")).is_err());
    }

    /// What else is in it is read as serde_json reads it: a list as a list, null as nothing.
    #[test]
    fn everything_else_is_read_as_before() {
        let given = workspace(json!([{ "id": "a", "kind": "person", "name": "A", "tags": ["x"] }]));
        assert_eq!(
            from_text::<Workspace>(&given).ok(),
            serde_json::from_str::<Workspace>(&given).ok()
        );
        assert!(from_text::<Workspace>(&given).is_ok());
        let whole: Value = from_text(&given).expect("JSON");
        assert_eq!(whole.to_string(), given);
        assert_eq!(from_text::<Option<ModelObject>>("null").ok(), Some(None));
        assert_eq!(
            from_text::<Vec<f64>>("[1,-2,0.1]").ok(),
            Some(vec![1.0, -2.0, 0.1])
        );
    }

    #[test]
    fn text_after_it_is_refused_and_a_fault_says_where_it_is() {
        assert!(from_text::<Value>("{} {}").is_err());
        let (ours, serdes) = (
            from_text::<ModelObject>("{\"id\":\n 1}"),
            serde_json::from_str::<ModelObject>("{\"id\":\n 1}"),
        );
        assert_eq!(
            ours.unwrap_err().to_string(),
            serdes.unwrap_err().to_string()
        );
    }
}
