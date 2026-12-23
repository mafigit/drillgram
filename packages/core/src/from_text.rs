//! JSON text read into a part of the model or a question of a caller: `serde_json::from_str`, but a
//! struct is read from an object alone.
//!
//! serde writes two readers for every struct, one for `{"id": "a"}` and one for `["a"]`, where the
//! fields stand in their order, and serde_json asks for both. Nobody writes a struct in the second
//! form, no log holds one, and the readers of it were 43 kB of the small build. So what is read
//! passes through here on its way: a struct is asked for as a map, of which there is one reader.

use std::fmt;

use serde::de::{
    DeserializeOwned, DeserializeSeed, Deserializer, EnumAccess, Error, MapAccess, SeqAccess,
    VariantAccess, Visitor,
};

/// `serde_json::from_str`, a struct from an object alone.
pub fn from_text<T: DeserializeOwned>(text: &str) -> serde_json::Result<T> {
    let mut from = serde_json::Deserializer::from_str(text);
    let read = T::deserialize(Objects(&mut from))?;
    from.end()?;
    Ok(read)
}

/// What reads, or is read into, with everything in it read this way as well.
struct Objects<T>(T);

macro_rules! passed_on {
    ($($name:ident($($given:ident: $of:ty),*);)*) => {
        $(fn $name<V: Visitor<'d>>(self, $($given: $of,)* into: V) -> Result<V::Value, D::Error> {
            self.0.$name($($given,)* Objects(into))
        })*
    };
}

impl<'d, D: Deserializer<'d>> Deserializer<'d> for Objects<D> {
    type Error = D::Error;

    fn deserialize_struct<V: Visitor<'d>>(
        self,
        _name: &'static str,
        _fields: &'static [&'static str],
        into: V,
    ) -> Result<V::Value, D::Error> {
        self.0.deserialize_map(Objects(into))
    }

    passed_on! {
        deserialize_any();
        deserialize_bool();
        deserialize_i8();
        deserialize_i16();
        deserialize_i32();
        deserialize_i64();
        deserialize_u8();
        deserialize_u16();
        deserialize_u32();
        deserialize_u64();
        deserialize_f32();
        deserialize_f64();
        deserialize_char();
        deserialize_str();
        deserialize_string();
        deserialize_bytes();
        deserialize_byte_buf();
        deserialize_option();
        deserialize_unit();
        deserialize_unit_struct(name: &'static str);
        deserialize_newtype_struct(name: &'static str);
        deserialize_seq();
        deserialize_tuple(length: usize);
        deserialize_tuple_struct(name: &'static str, length: usize);
        deserialize_map();
        deserialize_enum(name: &'static str, variants: &'static [&'static str]);
        deserialize_identifier();
        deserialize_ignored_any();
    }
}

macro_rules! a_value {
    ($($name:ident: $of:ty;)*) => {
        $(fn $name<E: Error>(self, value: $of) -> Result<V::Value, E> {
            self.0.$name(value)
        })*
    };
}

impl<'d, V: Visitor<'d>> Visitor<'d> for Objects<V> {
    type Value = V::Value;

    fn expecting(&self, out: &mut fmt::Formatter) -> fmt::Result {
        self.0.expecting(out)
    }

    a_value! {
        visit_bool: bool;
        visit_i64: i64;
        visit_u64: u64;
        visit_f64: f64;
        visit_str: &str;
        visit_borrowed_str: &'d str;
        visit_string: String;
    }

    fn visit_none<E: Error>(self) -> Result<V::Value, E> {
        self.0.visit_none()
    }

    fn visit_unit<E: Error>(self) -> Result<V::Value, E> {
        self.0.visit_unit()
    }

    fn visit_some<D: Deserializer<'d>>(self, from: D) -> Result<V::Value, D::Error> {
        self.0.visit_some(Objects(from))
    }

    fn visit_newtype_struct<D: Deserializer<'d>>(self, from: D) -> Result<V::Value, D::Error> {
        self.0.visit_newtype_struct(Objects(from))
    }

    fn visit_seq<A: SeqAccess<'d>>(self, items: A) -> Result<V::Value, A::Error> {
        self.0.visit_seq(Objects(items))
    }

    fn visit_map<A: MapAccess<'d>>(self, entries: A) -> Result<V::Value, A::Error> {
        self.0.visit_map(Objects(entries))
    }

    fn visit_enum<A: EnumAccess<'d>>(self, choice: A) -> Result<V::Value, A::Error> {
        self.0.visit_enum(Objects(choice))
    }
}

impl<'d, S: DeserializeSeed<'d>> DeserializeSeed<'d> for Objects<S> {
    type Value = S::Value;

    fn deserialize<D: Deserializer<'d>>(self, from: D) -> Result<S::Value, D::Error> {
        self.0.deserialize(Objects(from))
    }
}

impl<'d, A: SeqAccess<'d>> SeqAccess<'d> for Objects<A> {
    type Error = A::Error;

    fn next_element_seed<S: DeserializeSeed<'d>>(
        &mut self,
        seed: S,
    ) -> Result<Option<S::Value>, A::Error> {
        self.0.next_element_seed(Objects(seed))
    }

    fn size_hint(&self) -> Option<usize> {
        self.0.size_hint()
    }
}

impl<'d, A: MapAccess<'d>> MapAccess<'d> for Objects<A> {
    type Error = A::Error;

    fn next_key_seed<S: DeserializeSeed<'d>>(
        &mut self,
        seed: S,
    ) -> Result<Option<S::Value>, A::Error> {
        self.0.next_key_seed(Objects(seed))
    }

    fn next_value_seed<S: DeserializeSeed<'d>>(&mut self, seed: S) -> Result<S::Value, A::Error> {
        self.0.next_value_seed(Objects(seed))
    }

    fn size_hint(&self) -> Option<usize> {
        self.0.size_hint()
    }
}

impl<'d, A: EnumAccess<'d>> EnumAccess<'d> for Objects<A> {
    type Error = A::Error;
    type Variant = Objects<A::Variant>;

    fn variant_seed<S: DeserializeSeed<'d>>(
        self,
        seed: S,
    ) -> Result<(S::Value, Self::Variant), A::Error> {
        let (value, variant) = self.0.variant_seed(Objects(seed))?;
        Ok((value, Objects(variant)))
    }
}

impl<'d, A: VariantAccess<'d>> VariantAccess<'d> for Objects<A> {
    type Error = A::Error;

    fn unit_variant(self) -> Result<(), A::Error> {
        self.0.unit_variant()
    }

    fn newtype_variant_seed<S: DeserializeSeed<'d>>(self, seed: S) -> Result<S::Value, A::Error> {
        self.0.newtype_variant_seed(Objects(seed))
    }

    fn tuple_variant<V: Visitor<'d>>(self, length: usize, into: V) -> Result<V::Value, A::Error> {
        self.0.tuple_variant(length, Objects(into))
    }

    fn struct_variant<V: Visitor<'d>>(
        self,
        fields: &'static [&'static str],
        into: V,
    ) -> Result<V::Value, A::Error> {
        self.0.struct_variant(fields, Objects(into))
    }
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
