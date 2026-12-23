//! A part of a workspace that its copies share: a change copies the workspace, and most of it is as
//! it was. Read and changed as the part itself; the first change to one that is shared copies it.

use std::ops::{Deref, DerefMut};
use std::sync::Arc;

use serde::{Deserialize, Deserializer, Serialize, Serializer};

#[derive(Debug, Default)]
pub struct Shared<T>(Arc<T>);

impl<T> Shared<T> {
    /// Whether both are one, not only alike.
    pub fn same(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
}

impl<T: Clone> Shared<T> {
    /// The part itself, copied only while others have it too.
    pub fn into_inner(self) -> T {
        Arc::unwrap_or_clone(self.0)
    }
}

impl<T> Clone for Shared<T> {
    fn clone(&self) -> Self {
        Shared(Arc::clone(&self.0))
    }
}

impl<T> From<T> for Shared<T> {
    fn from(part: T) -> Self {
        Shared(Arc::new(part))
    }
}

impl<T> Deref for Shared<T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.0
    }
}

impl<T: Clone> DerefMut for Shared<T> {
    fn deref_mut(&mut self) -> &mut T {
        Arc::make_mut(&mut self.0)
    }
}

impl<T: PartialEq> PartialEq for Shared<T> {
    fn eq(&self, other: &Self) -> bool {
        self.same(other) || self.0 == other.0
    }
}

/// A list or a record that is shared is gone through and gathered as one that is not.
impl<'a, T> IntoIterator for &'a Shared<T>
where
    &'a T: IntoIterator,
{
    type Item = <&'a T as IntoIterator>::Item;
    type IntoIter = <&'a T as IntoIterator>::IntoIter;
    fn into_iter(self) -> Self::IntoIter {
        (&*self.0).into_iter()
    }
}

impl<'a, T: Clone> IntoIterator for &'a mut Shared<T>
where
    &'a mut T: IntoIterator,
{
    type Item = <&'a mut T as IntoIterator>::Item;
    type IntoIter = <&'a mut T as IntoIterator>::IntoIter;
    fn into_iter(self) -> Self::IntoIter {
        (&mut **self).into_iter()
    }
}

impl<T: Clone + IntoIterator> IntoIterator for Shared<T> {
    type Item = T::Item;
    type IntoIter = T::IntoIter;
    fn into_iter(self) -> Self::IntoIter {
        self.into_inner().into_iter()
    }
}

impl<A, T: FromIterator<A>> FromIterator<A> for Shared<T> {
    fn from_iter<I: IntoIterator<Item = A>>(all: I) -> Self {
        T::from_iter(all).into()
    }
}

impl<T: Serialize> Serialize for Shared<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.0.serialize(serializer)
    }
}

// The small build reads every part from text alone (`js::read`), so its reader is in the build once.
impl<'de, T: Deserialize<'de>> Deserialize<'de> for Shared<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        T::deserialize(deserializer).map(Shared::from)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::Shared;
    use crate::model::ModelObject;

    #[test]
    fn a_change_to_one_leaves_the_others_as_they_were() {
        let one: Shared<Vec<i32>> = vec![1, 2].into();
        let mut other = one.clone();
        assert!(one.same(&other));
        other.push(3);
        assert!(!one.same(&other));
        assert_eq!((&*one, &*other), (&vec![1, 2], &vec![1, 2, 3]));
        assert_eq!((one.into_inner(), other.pop()), (vec![1, 2], Some(3)));
    }

    #[test]
    fn a_part_is_read_alike_from_text_and_from_a_value() {
        let object = json!({ "id": "shop", "kind": "softwareSystem", "name": "Shop" });
        let of_text: Shared<ModelObject> = serde_json::from_str(&object.to_string()).expect("text");
        let of_value: Shared<ModelObject> = serde_json::from_value(object.clone()).expect("value");
        assert_eq!(of_text, of_value);
        assert!(!of_text.same(&of_value));
        assert_eq!(serde_json::to_value(&of_text).expect("JSON"), object);
        let nameless = json!({ "id": "shop", "kind": "softwareSystem" }).to_string();
        let refused = serde_json::from_str::<Shared<ModelObject>>(&nameless).expect_err("no name");
        assert!(refused.to_string().contains("name"), "{refused}");
    }
}
