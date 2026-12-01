import { DiagramFormatError } from './model'
import type { ModelObject, Workspace } from './workspace'

// Tags (J12): a box carries tags, each in a group ("Compliance: PCI", "Ownership: Team A"). They
// are model data, changed by events like any. A perspective (C4 book, ch. 12, after Woods and
// Rozanski) is a group: it shows each card's tag of that group. So a box has one tag of a group at
// most (owner's call left to the builder, 2026-12-01): one value per group, as a perspective
// colours a card by one value; two values that hold together are two groups.

/** A tag: a value of its group. */
export interface Tag {
  /** Unique in the workspace: `t1`, `t2`, … */
  id: string
  name: string
}

/** A group of tags: what a perspective shows ("Ownership"). */
export interface TagGroup {
  /** Unique in the workspace: `g1`, `g2`, … */
  id: string
  name: string
  /** Its tags, in the order they were made. Empty when its last tag was deleted. */
  tags: Tag[]
}

/** A name as names are compared: without the spaces around it, upper and lower case alike. */
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The first id of a prefix not taken: `t1`, `t2`, … */
function freeId(prefix: string, taken: ReadonlySet<string>): string {
  let n = taken.size + 1
  for (let i = 1; i < n; i++) if (!taken.has(`${prefix}${i}`)) return `${prefix}${i}`
  while (taken.has(`${prefix}${n}`)) n++
  return `${prefix}${n}`
}

/** A workspace with these groups of tags; none: without any. */
function withGroups(ws: Workspace, groups: readonly TagGroup[]): Workspace {
  const { tags: _old, ...rest } = ws
  return groups.length > 0 ? { ...rest, tags: [...groups] } : rest
}

/** An object with these tags; none: without the field. */
function withTags(object: ModelObject, tags: readonly string[]): ModelObject {
  const { tags: _old, ...rest } = object
  return tags.length > 0 ? { ...rest, tags: [...tags] } : rest
}

/** A workspace whose objects carry their tags as `change` says. */
function retagged(ws: Workspace, change: (object: ModelObject) => readonly string[] | undefined): Workspace {
  let changed = false
  const objects = ws.model.objects.map((object) => {
    const tags = change(object)
    if (tags === undefined) return object
    changed = true
    return withTags(object, tags)
  })
  return changed ? { ...ws, model: { ...ws.model, objects } } : ws
}

/** The group a tag stands in. */
function groupOf(ws: Workspace, tagId: string): TagGroup | undefined {
  return ws.tags?.find((group) => group.tags.some((tag) => tag.id === tagId))
}

/** The tags of a box, each with its group, in the order of the groups. */
export function tagsOf(ws: Workspace, objectId: string): { group: TagGroup; tag: Tag }[] {
  const has = new Set(ws.model.objects.find((o) => o.id === objectId)?.tags ?? [])
  return (ws.tags ?? []).flatMap((group) => group.tags.filter((tag) => has.has(tag.id)).map((tag) => ({ group, tag })))
}

/** A box's tag of a group, if it has one. */
export function tagOfGroup(ws: Workspace, objectId: string, groupId: string): Tag | undefined {
  return tagsOf(ws, objectId).find(({ group }) => group.id === groupId)?.tag
}

/** The ids of the boxes with a tag, in the order of the model. */
export function taggedWith(ws: Workspace, tagId: string): string[] {
  return ws.model.objects.filter((o) => o.tags?.includes(tagId)).map((o) => o.id)
}

/**
 * Give a box a tag of a group, both by their names: a group or tag of that name is taken (case
 * and spaces aside), else made. The box's tag of that group before goes: one per group.
 */
export function tagObject(ws: Workspace, objectId: string, groupName: string, tagName: string): Workspace {
  const object = ws.model.objects.find((o) => o.id === objectId)
  const [groupWanted, tagWanted] = [groupName.trim(), tagName.trim()]
  if (!object || groupWanted === '' || tagWanted === '') return ws
  let groups = ws.tags ?? []
  let group = groups.find((g) => same(g.name, groupWanted))
  if (!group) {
    group = { id: freeId('g', new Set(groups.map((g) => g.id))), name: groupWanted, tags: [] }
    groups = [...groups, group]
  }
  let tag = group.tags.find((t) => same(t.name, tagWanted))
  if (!tag) {
    tag = { id: freeId('t', new Set(groups.flatMap((g) => g.tags.map((t) => t.id)))), name: tagWanted }
    const grown: TagGroup = { ...group, tags: [...group.tags, tag] }
    groups = groups.map((g) => (g.id === grown.id ? grown : g))
    group = grown
  }
  const own = new Set(group.tags.map((t) => t.id))
  const before = object.tags ?? []
  if (before.includes(tag.id) && groups === ws.tags) return ws
  const tags = [...before.filter((id) => !own.has(id)), tag.id]
  const tagged = { ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (o === object ? withTags(o, tags) : o)) } }
  return withGroups(tagged, groups)
}

/** Take a tag off a box. The tag stays, for other boxes. */
export function untagObject(ws: Workspace, objectId: string, tagId: string): Workspace {
  return retagged(ws, (object) => (object.id === objectId && object.tags?.includes(tagId) ? object.tags.filter((id) => id !== tagId) : undefined))
}

/** Give a tag another name; not one its group has already, nor none. */
export function renameTag(ws: Workspace, tagId: string, name: string): Workspace {
  const group = groupOf(ws, tagId)
  const wanted = name.trim()
  const tag = group?.tags.find((t) => t.id === tagId)
  if (!group || !tag || wanted === '' || tag.name === wanted || group.tags.some((t) => t !== tag && same(t.name, wanted))) return ws
  const renamed = { ...group, tags: group.tags.map((t) => (t === tag ? { ...t, name: wanted } : t)) }
  return withGroups(ws, ws.tags!.map((g) => (g === group ? renamed : g)))
}

/** Give a group of tags another name; not one another group has, nor none. */
export function renameTagGroup(ws: Workspace, groupId: string, name: string): Workspace {
  const group = ws.tags?.find((g) => g.id === groupId)
  const wanted = name.trim()
  if (!group || wanted === '' || group.name === wanted || ws.tags!.some((g) => g !== group && same(g.name, wanted))) return ws
  return withGroups(ws, ws.tags!.map((g) => (g === group ? { ...g, name: wanted } : g)))
}

/** Delete a tag: from its group and from every box. */
export function removeTag(ws: Workspace, tagId: string): Workspace {
  const group = groupOf(ws, tagId)
  if (!group) return ws
  const kept = withGroups(ws, ws.tags!.map((g) => (g === group ? { ...g, tags: g.tags.filter((t) => t.id !== tagId) } : g)))
  return retagged(kept, (object) => (object.tags?.includes(tagId) ? object.tags.filter((id) => id !== tagId) : undefined))
}

/** Delete a group of tags with its tags, from every box. */
export function removeTagGroup(ws: Workspace, groupId: string): Workspace {
  const group = ws.tags?.find((g) => g.id === groupId)
  if (!group) return ws
  const gone = new Set(group.tags.map((t) => t.id))
  const kept = withGroups(ws, ws.tags!.filter((g) => g !== group))
  return retagged(kept, (object) => (object.tags?.some((id) => gone.has(id)) ? object.tags.filter((id) => !gone.has(id)) : undefined))
}

/**
 * The groups of tags after a change that knows nothing of them: the functions of the model make
 * a workspace anew and leave them out, so they are taken from before.
 */
export function keptTags(before: Workspace, after: Workspace): Workspace {
  if (Object.hasOwn(after, 'tags') || before.tags === undefined) return after
  return { ...after, tags: before.tags }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isName = (value: unknown) => typeof value === 'string' && value.trim() !== ''

/** Refuse tags that make no sense: as `validateWorkspace` asks. */
export function validateTags(ws: Workspace): void {
  const groupOfTag = new Map<string, string>()
  if (ws.tags !== undefined) {
    const groups: unknown = ws.tags
    if (!Array.isArray(groups) || groups.length === 0) throw new DiagramFormatError('The groups of tags are no list')
    const groupIds = new Set<string>()
    const groupNames: string[] = []
    for (const group of groups as unknown[]) {
      if (!isRecord(group) || typeof group.id !== 'string' || group.id === '' || !isName(group.name) || !Array.isArray(group.tags)) {
        throw new DiagramFormatError('A group of tags has no id, name or tags')
      }
      if (groupIds.has(group.id)) throw new DiagramFormatError(`Two groups of tags have the id ${group.id}`)
      if (groupNames.some((other) => same(other, group.name as string))) throw new DiagramFormatError(`Two groups of tags are called ${String(group.name)}`)
      groupIds.add(group.id)
      groupNames.push(group.name as string)
      const names: string[] = []
      for (const tag of group.tags as unknown[]) {
        if (!isRecord(tag) || typeof tag.id !== 'string' || tag.id === '' || !isName(tag.name)) {
          throw new DiagramFormatError(`A tag of ${group.id} has no id or name`)
        }
        if (groupOfTag.has(tag.id)) throw new DiagramFormatError(`Two tags have the id ${tag.id}`)
        if (names.some((other) => same(other, tag.name as string))) throw new DiagramFormatError(`${group.id} has two tags called ${String(tag.name)}`)
        groupOfTag.set(tag.id, group.id)
        names.push(tag.name as string)
      }
    }
  }
  for (const object of ws.model.objects) {
    if (object.tags === undefined) continue
    const tags: unknown = object.tags
    if (!Array.isArray(tags) || tags.length === 0) throw new DiagramFormatError(`Object ${object.id} has tags that are no list`)
    const groups = new Set<string>()
    for (const id of tags as unknown[]) {
      const group = typeof id === 'string' ? groupOfTag.get(id) : undefined
      if (group === undefined) throw new DiagramFormatError(`Object ${object.id} has an unknown tag: ${String(id)}`)
      if (groups.has(group)) throw new DiagramFormatError(`Object ${object.id} has two tags of one group (${group})`)
      groups.add(group)
    }
  }
}
