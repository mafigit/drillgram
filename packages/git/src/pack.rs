//! Git's objects, and the packs they travel in.
use crate::{Fail, Id};
use std::collections::HashMap;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Commit = 1,
    Tree = 2,
    Blob = 3,
    Tag = 4,
}

pub type Objects = HashMap<Id, (Kind, Vec<u8>)>;

/// The name git gives an object.
pub fn id_of(kind: Kind, data: &[u8]) -> Id {
    let _ = (kind, data);
    todo!()
}

/// Reads a whole pack into `objects`, where the bases of its changes may be already. `limit`: how many bytes
/// all of it may be, unpacked.
pub fn read(pack: &[u8], objects: &mut Objects, limit: usize) -> Result<(), Fail> {
    let _ = (pack, objects, limit);
    todo!()
}

/// A pack of whole objects.
pub fn write(objects: &[(Kind, Vec<u8>)]) -> Vec<u8> {
    let _ = objects;
    todo!()
}

#[cfg(test)]
mod tests;
