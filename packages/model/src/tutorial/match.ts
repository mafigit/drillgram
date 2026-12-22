import type { ElementKind } from '../diagram/model'
import type { Connection, ModelObject, Workspace } from '../diagram/workspace'
import { tableOf } from '../own'

// Matching what the learner drew against what a step asks for: by role (kind, the box it stands
// in, a technology) and by loose name, never letter for letter. And the words of labels and
// names that tell a reader nothing.

/** Words taken for the same in a name: each spelling to the one it stands for. */
const SYNONYMS: Readonly<Record<string, string>> = tableOf({
  app: 'application',
  apps: 'applications',
  db: 'database',
  dbs: 'databases',
  admin: 'administrator',
  admins: 'administrators',
  svc: 'service',
  mgmt: 'management',
  msg: 'message',
  msgs: 'messages',
})

/** A name as it is compared: lower case, without blanks, dashes and marks, a few words in one spelling. */
export function looseName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '')
    .map((word) => SYNONYMS[word] ?? word)
    .join('')
}

/** Whether a name is the one wanted, or one of several that are right, loosely. */
export function sameName(name: string, wanted: string | readonly string[]): boolean {
  const loose = looseName(name)
  return (typeof wanted === 'string' ? [wanted] : wanted).some((one) => looseName(one) === loose)
}

/** A box by its role. Everything said must hold; nothing said, any box. */
export interface ObjectMatch {
  kind?: ElementKind | readonly ElementKind[]
  /** Its name, or the names that are right, loosely. */
  name?: string | readonly string[]
  /** The box it stands in, or `'top'` for none (on the Overview). */
  parent?: ObjectMatch | 'top'
  technology?: RegExp
  external?: boolean
}

/** Whether a box is the one a match describes. */
export function matchesObject(ws: Workspace, object: ModelObject, match: ObjectMatch): boolean {
  if (match.kind !== undefined && !(typeof match.kind === 'string' ? [match.kind] : match.kind).includes(object.kind)) return false
  if (match.name !== undefined && !sameName(object.name, match.name)) return false
  if (match.technology !== undefined && !match.technology.test(object.technology ?? '')) return false
  if (match.external !== undefined && (object.external === true) !== match.external) return false
  if (match.parent === 'top') return object.parent === undefined
  if (match.parent !== undefined) {
    const parent = ws.model.objects.find((o) => o.id === object.parent)
    return parent !== undefined && matchesObject(ws, parent, match.parent)
  }
  return true
}

/** The boxes a match describes, in the model's order. */
export function findObjects(ws: Workspace, match: ObjectMatch): ModelObject[] {
  return ws.model.objects.filter((object) => matchesObject(ws, object, match))
}

/** The first box a match describes. */
export function findObject(ws: Workspace, match: ObjectMatch): ModelObject | undefined {
  return ws.model.objects.find((object) => matchesObject(ws, object, match))
}

/** A connection by the boxes at its ends, its label and its technology. */
export interface ConnectionMatch {
  from?: ObjectMatch
  to?: ObjectMatch
  label?: RegExp
  technology?: RegExp
}

/** The connections a match describes, in the model's order. */
export function findConnections(ws: Workspace, match: ConnectionMatch): Connection[] {
  const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
  const end = (id: string, wanted: ObjectMatch | undefined) => {
    if (wanted === undefined) return true
    const object = objects.get(id)
    return object !== undefined && matchesObject(ws, object, wanted)
  }
  return ws.model.connections.filter(
    (c) =>
      end(c.from, match.from) &&
      end(c.to, match.to) &&
      (match.label === undefined || match.label.test(c.label ?? '')) &&
      (match.technology === undefined || match.technology.test(c.technology ?? '')),
  )
}

/** The first connection a match describes. */
export function findConnection(ws: Workspace, match: ConnectionMatch): Connection | undefined {
  return findConnections(ws, match)[0]
}

/** Words a label of a relationship may end in: "Books rides with", "Sends receipts to". */
export const PREPOSITIONS: readonly string[] = [
  'about', 'across', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'onto', 'over', 'through', 'to', 'using', 'via', 'with',
]

/** The words of a text, lower case, without marks. */
const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word !== '')

/** Whether a label ends in a preposition, so that it reads on to the box it points at. */
export function endsInPreposition(label: string): boolean {
  const last = words(label).at(-1)
  return last !== undefined && PREPOSITIONS.includes(last)
}

/** Labels that say a line is there, not what it is for. Compared without case and blanks. */
export const VAGUE_LABELS: readonly string[] = [
  'uses', 'use', 'calls', 'talks to', 'connects to', 'connected to', 'interacts with', 'communicates with', 'depends on',
  'sends', 'gets', 'reads', 'writes', 'data', 'request', 'requests', 'link', 'relationship', 'api', 'http', 'https',
]

/** Whether a label tells the reader nothing of what the line is for. An empty one is no vague label: it says nothing at all. */
export function isVagueLabel(label: string): boolean {
  const said = words(label).join(' ')
  return said !== '' && VAGUE_LABELS.includes(said)
}

/** Names that say what a box is made of, not what it does. Compared without case, blanks and an article. */
export const GENERIC_NAMES: readonly string[] = [
  'system', 'service', 'services', 'application', 'app', 'database', 'db', 'server', 'backend', 'frontend', 'front end',
  'back end', 'api', 'ui', 'web', 'website', 'component', 'container', 'module', 'box', 'thing', 'data', 'storage', 'client',
]

/** Whether a name is generic: "System", "The App", "Database". */
export function isGenericName(name: string): boolean {
  const said = words(name).filter((word, i) => i > 0 || !['the', 'a', 'an', 'our'].includes(word)).join(' ')
  return said !== '' && GENERIC_NAMES.includes(said)
}
