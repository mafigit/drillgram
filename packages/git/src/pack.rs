//! Git's objects, and the packs they travel in.
use crate::{Fail, Id};
use sha1::{Digest, Sha1};
use std::collections::HashMap;
use std::io::Write;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Commit = 1,
    Tree = 2,
    Blob = 3,
    Tag = 4,
}

pub type Object = (Kind, Vec<u8>);
pub type Objects = HashMap<Id, Object>;

/// The name git gives an object.
pub fn id_of(kind: Kind, data: &[u8]) -> Id {
    let name = match kind {
        Kind::Commit => "commit",
        Kind::Tree => "tree",
        Kind::Blob => "blob",
        Kind::Tag => "tag",
    };
    let mut sum = Sha1::new();
    sum.update(format!("{name} {}\0", data.len()));
    sum.update(data);
    Id(sum.finalize().into())
}

fn broken(what: &str) -> Fail {
    Fail::Git(format!("a broken pack: {what}"))
}

fn cut_off() -> Fail {
    broken("it is cut off")
}

/// What is too large where all of it together is.
pub const ALL: &str = "the repository";

/// What may still be unpacked: counted before the memory for it is taken.
struct Room {
    left: usize,
    limit: usize,
}

/// What an object takes beside its bytes, in the tables while they grow, so that a great many empty ones
/// count too.
const EACH: usize = 256;

impl Room {
    fn take(&mut self, size: usize) -> Result<(), Fail> {
        let too_large = Fail::TooLarge {
            what: ALL.into(),
            limit: self.limit,
        };
        self.left = size
            .checked_add(EACH)
            .and_then(|size| self.left.checked_sub(size))
            .ok_or(too_large)?;
        Ok(())
    }

    /// Memory for as many bytes, counted. Where the limit is more than there is, that is told too.
    fn make(&mut self, size: usize) -> Result<Vec<u8>, Fail> {
        self.take(size)?;
        let mut data = vec![];
        // One byte more, so that unpacking reaches the end with the last byte, or passes it.
        data.try_reserve_exact(size.saturating_add(1))
            .map_err(|_| Fail::TooLarge {
                what: ALL.into(),
                limit: self.limit,
            })?;
        Ok(data)
    }
}

/// Bytes read one after another.
struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn next(&mut self) -> Result<u8, Fail> {
        let byte = *self.bytes.get(self.at).ok_or_else(cut_off)?;
        self.at += 1;
        Ok(byte)
    }

    fn take(&mut self, len: usize) -> Result<&'a [u8], Fail> {
        let taken = self
            .at
            .checked_add(len)
            .and_then(|to| self.bytes.get(self.at..to))
            .ok_or_else(cut_off)?;
        self.at += len;
        Ok(taken)
    }

    /// A number in groups of seven bits, the lowest first.
    fn number(&mut self) -> Result<usize, Fail> {
        let mut number = 0;
        for shift in (0..=21).step_by(7).chain([28]) {
            let byte = self.next()?;
            // 32 bits, as much as a module's memory counts to.
            if shift == 28 && byte > 15 {
                break;
            }
            number |= ((byte & 127) as usize) << shift;
            if byte < 128 {
                return Ok(number);
            }
        }
        Err(broken("a number too large"))
    }

    /// How far back in the pack a base lies: groups of seven bits, the highest first, each but the last one less.
    fn way_back(&mut self) -> Result<usize, Fail> {
        let mut byte = self.next()?;
        let mut back = (byte & 127) as usize;
        while byte & 128 != 0 {
            byte = self.next()?;
            if back >= 1 << 24 {
                return Err(broken("a base too far away"));
            }
            back = (back + 1) << 7 | (byte & 127) as usize;
        }
        Ok(back)
    }

    /// `data`: empty, with room for one byte more than `size`.
    fn unpack(&mut self, size: usize, mut data: Vec<u8>) -> Result<Vec<u8>, Fail> {
        let from = &self.bytes[self.at..];
        let mut unpacking = flate2::Decompress::new(true);
        loop {
            let before = (unpacking.total_in(), unpacking.total_out());
            let rest = &from[before.0 as usize..];
            let status = unpacking
                .decompress_vec(rest, &mut data, flate2::FlushDecompress::Finish)
                .map_err(|why| broken(&why.to_string()))?;
            if status == flate2::Status::StreamEnd {
                break;
            }
            if before == (unpacking.total_in(), unpacking.total_out()) {
                return Err(broken("an object is longer than it says, or cut off"));
            }
        }
        if data.len() != size {
            return Err(broken("an object is of another size than it says"));
        }
        self.at += unpacking.total_in() as usize;
        Ok(data)
    }
}

/// What a change makes of its base: pieces of the base and bytes of its own.
fn changed(base: &[u8], change: &[u8], room: &mut Room) -> Result<Vec<u8>, Fail> {
    let mut change = Reader {
        bytes: change,
        at: 0,
    };
    if change.number()? != base.len() {
        return Err(broken("a change of another base"));
    }
    let size = change.number()?;
    let mut made = room.make(size)?;
    while change.at < change.bytes.len() {
        let what = change.next()?;
        let piece = if what & 128 != 0 {
            let mut numbers = [0; 7];
            for (bit, number) in numbers.iter_mut().enumerate() {
                if what & 1 << bit != 0 {
                    *number = change.next()? as usize;
                }
            }
            let [a, b, c, d, e, f, g] = numbers;
            let from = a | b << 8 | c << 16 | d << 24;
            let len = match e | f << 8 | g << 16 {
                0 => 0x10000,
                len => len,
            };
            from.checked_add(len)
                .and_then(|to| base.get(from..to))
                .ok_or_else(|| broken("a change takes what its base has not"))?
        } else if what != 0 {
            change.take(what as usize)?
        } else {
            return Err(broken("a change of no kind"));
        };
        if made.len() + piece.len() > size {
            return Err(broken("a change makes more than it says"));
        }
        made.extend(piece);
    }
    if made.len() != size {
        return Err(broken("a change makes less than it says"));
    }
    Ok(made)
}

/// Where a change's base is: at a place in the pack or by its name.
#[derive(PartialEq, Eq, Hash)]
enum Base {
    At(usize),
    Named(Id),
}

/// Reads a whole pack into `objects`, where the bases of its changes may be already. `limit`: how many bytes
/// all of it may be, unpacked, with what is in `objects` before.
pub fn read(pack: &[u8], objects: &mut Objects, limit: usize) -> Result<(), Fail> {
    if pack.len() < 32 || pack[..8] != *b"PACK\0\0\0\x02" {
        return Err(broken("it is none of version 2"));
    }
    let (body, sum) = pack.split_at(pack.len() - 20);
    if Sha1::digest(body)[..] != *sum {
        return Err(broken("its sum is wrong"));
    }
    let mut room = Room { left: limit, limit };
    for (_, data) in objects.values() {
        room.take(data.len())?;
    }
    let mut reader = Reader { bytes: body, at: 8 };
    let count = u32::from_be_bytes(reader.take(4)?.try_into().expect("four bytes"));
    let mut places: HashMap<usize, Id> = HashMap::new();
    // Changes whose base did not come yet, each with its own place.
    let mut waiting: HashMap<Base, Vec<(usize, Vec<u8>)>> = HashMap::new();
    for _ in 0..count {
        let start = reader.at;
        let first = reader.next()?;
        let mut size = (first & 15) as usize;
        if first & 128 != 0 {
            size |= reader
                .number()?
                .checked_mul(16)
                .ok_or_else(|| broken("a number too large"))?;
        }
        let kind = match first >> 4 & 7 {
            1 => Ok(Kind::Commit),
            2 => Ok(Kind::Tree),
            3 => Ok(Kind::Blob),
            4 => Ok(Kind::Tag),
            6 => Err(Base::At(
                start
                    .checked_sub(reader.way_back()?)
                    .ok_or_else(|| broken("a base before its start"))?,
            )),
            7 => Err(Base::Named(Id(reader
                .take(20)?
                .try_into()
                .expect("twenty bytes")))),
            _ => return Err(broken("an object of no kind")),
        };
        let data = reader.unpack(size, room.make(size)?)?;
        let made = match kind {
            Ok(kind) => (kind, data),
            Err(base) => {
                let id = match &base {
                    Base::At(at) => places.get(at),
                    Base::Named(id) => Some(id),
                };
                match id.and_then(|id| objects.get(id)) {
                    Some((kind, from)) => (*kind, changed(from, &data, &mut room)?),
                    None => {
                        waiting.entry(base).or_default().push((start, data));
                        continue;
                    }
                }
            }
        };
        // It, what waited for it, and what waited for that.
        let mut come = vec![(start, made)];
        while let Some((at, (kind, data))) = come.pop() {
            let id = id_of(kind, &data);
            places.insert(at, id);
            for base in [Base::At(at), Base::Named(id)] {
                for (at, change) in waiting.remove(&base).unwrap_or_default() {
                    come.push((at, (kind, changed(&data, &change, &mut room)?)));
                }
            }
            objects.insert(id, (kind, data));
        }
    }
    if reader.at != body.len() {
        return Err(broken("there is more in it than it says"));
    }
    if !waiting.is_empty() {
        return Err(broken("a change without its base"));
    }
    Ok(())
}

/// A pack of whole objects.
pub fn write(objects: &[Object]) -> Vec<u8> {
    let mut pack = b"PACK\0\0\0\x02".to_vec();
    pack.extend((objects.len() as u32).to_be_bytes());
    for (kind, data) in objects {
        let mut byte = (*kind as u8) << 4 | (data.len() & 15) as u8;
        let mut size = data.len() >> 4;
        while size > 0 {
            pack.push(byte | 128);
            byte = (size & 127) as u8;
            size >>= 7;
        }
        pack.push(byte);
        let mut packing =
            flate2::write::ZlibEncoder::new(&mut pack, flate2::Compression::default());
        packing
            .write_all(data)
            .and_then(|()| packing.finish())
            .expect("memory takes what is written");
    }
    let sum = Sha1::digest(&pack);
    pack.extend(&sum[..]);
    pack
}

#[cfg(test)]
mod tests;
