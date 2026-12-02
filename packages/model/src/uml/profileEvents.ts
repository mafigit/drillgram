import { ROOT_VIEW_ID, addObject, connect, editObject, openView } from '../diagram/workspace'
import type { ModelObject, Workspace } from '../diagram/workspace'
import { tidyAttribute } from './model'
import type { UmlAttribute } from './model'

// The changes of a profile (UML 15/15) that are more than one change of a box: an agent's
// `define_stereotype`, as one `WorkspaceEvent` (diagram/events.ts), so that one undo takes it back.
// In the editor a profile is drawn as any diagram is: boxes, their forms, and connections.

export type ProfileEvent =
  /**
   * A stereotype defined in a profile, both by name: the profile (made on the Overview, applied to
   * the workspace, when there is none of that name), the stereotype in it with its tags (those of
   * the same name changed, the others added), a metaclass box for each metaclass it extends and
   * the extension to it, on the profile's diagram. What is there already is taken.
   */
  { type: 'stereotypeDefined'; profile: string; stereotype: string; extends: string[]; tags?: UmlAttribute[] }

export function isProfileEvent(event: { type: string }): event is ProfileEvent {
  return event.type === 'stereotypeDefined'
}

const named = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')

/** The workspace after a change of a profile; the same when it cannot apply or changes nothing. */
export function applyProfileEvent(ws: Workspace, event: ProfileEvent): Workspace {
  const [profileName, stereotypeName] = [named(event.profile), named(event.stereotype)]
  const metaclasses = [...new Set((Array.isArray(event.extends) ? event.extends : []).map(named).filter(Boolean))]
  if (profileName === '' || stereotypeName === '' || metaclasses.length === 0) return ws
  const tags = (Array.isArray(event.tags) ? event.tags : []).flatMap((tag) => tidyAttribute(tag) ?? [])

  let changed = false
  let w = ws
  /** Add a box on a view and give it back: the one the model did not have before. */
  const add = (viewId: string, name: string, details: Parameters<typeof addObject>[4]): ModelObject | undefined => {
    const before = new Set(w.model.objects.map((o) => o.id))
    const added = addObject(w, viewId, 'box', name, details)
    const made = added.model.objects.find((o) => !before.has(o.id))
    if (made) [w, changed] = [added, true]
    return made
  }

  let profile = w.model.objects.find((o) => o.uml?.metaclass === 'Profile' && o.name === profileName)
  if (!profile) {
    w = openView(w, ROOT_VIEW_ID)
    profile = add(ROOT_VIEW_ID, profileName, { shape: 'folder', uml: { metaclass: 'Profile', applied: true } })
    if (!profile) return ws
  }
  const profileId = profile.id
  const inside = `inside-${profileId}`
  const opened = openView(w, inside)
  if (opened !== w) [w, changed] = [opened, true]

  const own = (metaclass: string, name: string) => w.model.objects.find((o) => o.parent === profileId && o.uml?.metaclass === metaclass && o.name === name)
  let stereotype = own('Stereotype', stereotypeName)
  if (!stereotype) {
    stereotype = add(inside, stereotypeName, { uml: { metaclass: 'Stereotype', attributes: uniqueTags(tags) } })
    if (!stereotype) return ws
  } else if (tags.length > 0) {
    const had = stereotype.uml?.attributes ?? []
    const merged = uniqueTags([...had.map((tag) => [...tags].reverse().find((one) => one.name === tag.name) ?? tag), ...tags.filter((tag) => !had.some((one) => one.name === tag.name))])
    const edited = editObject(w, stereotype.id, stereotype.name, { uml: { ...stereotype.uml!, attributes: merged } })
    if (edited !== w) [w, changed] = [edited, true]
  }
  const stereotypeId = stereotype.id
  for (const metaclass of metaclasses) {
    const box = own('Metaclass', metaclass) ?? add(inside, metaclass, { uml: { metaclass: 'Metaclass' } })
    if (!box || w.model.connections.some((c) => c.from === stereotypeId && c.to === box.id && c.uml?.metaclass === 'Extension')) continue
    const drawn = connect(w, inside, stereotypeId, box.id, undefined, { metaclass: 'Extension' })
    if (drawn !== w) [w, changed] = [drawn, true]
  }
  return changed ? w : ws
}

/** Tags each once by name: the last said of a name. */
function uniqueTags(tags: readonly UmlAttribute[]): UmlAttribute[] {
  return tags.filter((tag, at) => !tags.slice(at + 1).some((later) => later.name === tag.name))
}

/** `Class`, `Class and Interface`, `Class, Interface and Element`. */
const listed = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** What a change of a profile did, in words, for the change log. */
export function describeProfileEvent(_before: Workspace, event: ProfileEvent): string {
  const metaclasses = [...new Set((Array.isArray(event.extends) ? event.extends : []).map(named).filter(Boolean))]
  return `Defined the stereotype «${named(event.stereotype)}» of the profile "${named(event.profile)}", extending ${listed(metaclasses)}`
}
