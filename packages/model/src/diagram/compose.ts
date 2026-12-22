import { LineCounter, isMap, isScalar, parseDocument } from 'yaml'
import type { Node, Pair } from 'yaml'
import { DiagramFormatError, ELEMENT_ID } from './model'
import type { BoxShape, Diagram, DiagramElement, Relationship } from './model'
import { findViewInside } from './workspace'
import type { ModelObject, Workspace } from './workspace'
import { ownOf } from '../own'

// Containers from a Docker Compose file (J100; C4's maturity level 5: elements reverse engineered
// from deployment environments), and what differs between the file and the model. Read only:
// the app writes no Compose file.
//
// Each service is a container: its name is the service's, its technology the image without
// registry and digest (its tag kept unless "latest"), or "build: <context>" for one that is
// built; its description the label `org.opencontainers.image.description` or
// `com.drillgram.description`. `depends_on` and `links` are relationships "Depends on". A service
// of a database's image (postgres, redis, …) is drawn as a cylinder, C4's data store. Named
// volumes are left out: a volume is where a container keeps its data, no container of its own
// (C4: a data store is a container that runs, which the database's service already is).

/** One service of a Compose file, as the model takes it. */
export interface ComposeService {
  name: string
  technology?: string
  description?: string
  /** The services it depends on (`depends_on`, `links`), by name, each once. */
  dependsOn: string[]
  /** The line the service starts at, 1 the first. */
  line: number
}

export interface ComposeFile {
  /** The project's name (`name:`), when the file gives one. */
  project?: string
  services: ComposeService[]
}

/** What a software system made from a file without `name:` is called. */
export const COMPOSE_PROJECT = 'Docker Compose'

const DESCRIPTION_LABELS = ['org.opencontainers.image.description', 'com.drillgram.description']

/** Images of databases and stores, by their name without registry and tag: drawn as a cylinder. */
const DATA_STORES = /(^|\/)(postgres|postgis|mysql|mariadb|mongo|mongodb|redis|valkey|memcached|cassandra|elasticsearch|opensearch|clickhouse|cockroach|couchdb|influxdb|neo4j|minio|etcd)([-/]|$)/

/**
 * An image as C4 says a technology: without its registry and digest, and without the tag
 * "latest": `ghcr.io/acme/api:1.4@sha256:…` is `acme/api:1.4`, `docker.io/library/postgres:16`
 * is `postgres:16`.
 */
export function imageTechnology(image: string): string {
  let rest = image.trim().replace(/@sha256:[0-9a-f]+$/i, '').replace(/@[\w.+-]+:[0-9a-f]+$/i, '')
  const parts = rest.split('/')
  if (parts.length > 1 && (/[.:]/.test(parts[0]!) || parts[0] === 'localhost')) parts.shift()
  if (parts.length > 1 && parts[0] === 'library') parts.shift()
  rest = parts.join('/')
  return rest.replace(/:latest$/, '')
}

/** Whether a technology looks like an image or a build of a Compose file, as `imageTechnology` writes them. */
export function looksLikeImage(technology: string | undefined): boolean {
  if (technology === undefined) return false
  return /^build: \S+$/.test(technology) || /^[a-z0-9][a-z0-9._\-/]*(:[\w.\-]+)?$/.test(technology)
}

const asText = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '')

/** A label of a service, from a map or from a list of `key=value`. */
function label(labels: unknown, key: string): string | undefined {
  if (Array.isArray(labels)) {
    for (const item of labels) {
      const [name, ...value] = asText(item).split('=')
      if (name === key) return value.join('=').trim() || undefined
    }
    return undefined
  }
  if (typeof labels === 'object' && labels !== null) return asText((labels as Record<string, unknown>)[key]) || undefined
  return undefined
}

/** Reads a Compose file. Throws `DiagramFormatError` with the line of what is wrong. */
export function readCompose(text: string): ComposeFile {
  const lines = new LineCounter()
  const doc = parseDocument(text, { lineCounter: lines, merge: true, prettyErrors: false, uniqueKeys: false })
  const lineOf = (node: { range?: [number, number, number] | null } | null | undefined) => (node?.range ? lines.linePos(node.range[0]).line : undefined)
  const error = doc.errors[0]
  if (error) {
    const line = error.linePos?.[0]?.line ?? lines.linePos(error.pos[0]).line
    throw new DiagramFormatError(error.message.split('\n')[0]!.replace(/ at line \d+, column \d+:?$/, ''), line)
  }
  const top = doc.contents
  if (!isMap(top)) throw new DiagramFormatError('A Compose file is a map with "services"', lineOf(top as Node | null) ?? 1)
  const project = asText(top.get('name')) || undefined
  const servicesNode = top.get('services', true) as Node | undefined
  if (servicesNode === undefined) throw new DiagramFormatError('A Compose file has "services": none was found', 1)
  if (!isMap(servicesNode)) throw new DiagramFormatError('"services" is a map of services', lineOf(servicesNode))
  const all = doc.toJS({ maxAliasCount: 1000 }) as { services: Record<string, unknown> }
  const services: ComposeService[] = []
  const names = new Set<string>()
  for (const pair of servicesNode.items as Pair<Node, Node>[]) {
    const name = isScalar(pair.key) ? asText(pair.key.value) : ''
    const line = lineOf(pair.key) ?? 1
    if (name === '') throw new DiagramFormatError('A service has no name', line)
    if (names.has(name)) throw new DiagramFormatError(`The service ${name} is there twice`, line)
    names.add(name)
    const service = ownOf(all.services, name)
    if (service !== null && (typeof service !== 'object' || Array.isArray(service))) {
      throw new DiagramFormatError(`The service ${name} is no map`, lineOf(pair.value) ?? line)
    }
    const s = (service ?? {}) as Record<string, unknown>
    const image = asText(s.image)
    const build = typeof s.build === 'object' && s.build !== null ? asText((s.build as Record<string, unknown>).context) || '.' : asText(s.build)
    const technology = image !== '' ? imageTechnology(image) : build !== '' ? `build: ${build}` : undefined
    const description = DESCRIPTION_LABELS.map((key) => label(s.labels, key)).find((found) => found !== undefined)
    const depends = Array.isArray(s.depends_on)
      ? s.depends_on.map(asText)
      : typeof s.depends_on === 'object' && s.depends_on !== null
        ? Object.keys(s.depends_on)
        : []
    const links = Array.isArray(s.links) ? s.links.map((link) => asText(link).split(':')[0]!) : []
    const dependsOn = [...new Set([...depends, ...links].filter((other) => other !== '' && other !== name))]
    services.push({ name, ...(technology && { technology }), ...(description && { description }), dependsOn, line })
  }
  for (const service of services) {
    const unknown = service.dependsOn.find((other) => !names.has(other))
    if (unknown !== undefined) throw new DiagramFormatError(`The service ${service.name} depends on ${unknown}, which the file does not have`, service.line)
  }
  return { ...(project && { project }), services }
}

/** An id of ours for a name of the file: letters, digits and _, unique. */
function idFor(name: string, taken: Set<string>): string {
  let base = name.replace(/[^A-Za-z0-9_]/g, '_')
  if (!ELEMENT_ID.test(base)) base = `s_${base}`
  let id = base
  for (let n = 2; taken.has(id.toLowerCase()); n++) id = `${base}_${n}`
  taken.add(id.toLowerCase())
  return id
}

const shapeOf = (technology: string | undefined): BoxShape | undefined =>
  technology !== undefined && !technology.startsWith('build: ') && DATA_STORES.test(technology.split(':')[0]!) ? 'cylinder' : undefined

/**
 * A Compose file as a container diagram: its services in a software system named after the
 * project (the open box itself, when that is a software system: `importDiagram`).
 */
export function composeDiagram(text: string): Diagram {
  const file = readCompose(text)
  const taken = new Set<string>()
  const ids = new Map(file.services.map((service) => [service.name, idFor(service.name, taken)]))
  const elements: DiagramElement[] = file.services.map((service) => {
    const shape = shapeOf(service.technology)
    return {
      id: ids.get(service.name)!,
      kind: 'container',
      name: service.name,
      ...(service.technology && { technology: service.technology }),
      ...(service.description && { description: service.description }),
      ...(shape && { shape }),
    }
  })
  const relationships: Relationship[] = file.services.flatMap((service) =>
    service.dependsOn.map((other) => ({ from: ids.get(service.name)!, to: ids.get(other)!, label: 'Depends on' })),
  )
  const name = file.project ?? COMPOSE_PROJECT
  return {
    level: 'container',
    elements,
    relationships,
    boundary: { id: idFor('compose_project', taken), kind: 'softwareSystem', name, members: elements.map((element) => element.id) },
  }
}

/** Reads a Docker Compose file. The app does not write one. */
export const composeFormat = {
  id: 'compose',
  name: 'Docker Compose',
  /** Throws `DiagramFormatError` with a 1-based `line`. */
  parse: composeDiagram,
}

/** One difference between a Compose file and the containers of a box (J100). */
export type DriftEntry =
  /** A service of the file that the box has no container for. */
  | { kind: 'missing'; service: string; technology?: string; description?: string }
  /** A container of the box whose technology looks like an image, which the file has no service for. */
  | { kind: 'extra'; box: string; name: string; technology: string }
  /** A container whose technology is not what the file says. */
  | { kind: 'differing'; box: string; name: string; model?: string; file?: string }

/** The containers directly in a box (its parts of the kind container). */
function containersOf(ws: Workspace, boxId: string): ModelObject[] {
  return ws.model.objects.filter((o) => o.parent === boxId && o.kind === 'container')
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** A name as a file and a model may both write it: `ride-api`, `ride_api` and "Ride API" are one. */
const looseName = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * Whether the technology a model gives a container is what a service of the file says. A built
 * service names the folder it is built from, not what it is written in: only a model that says a
 * build too is compared with it.
 */
function sameTechnology(model: string | undefined, file: string | undefined): boolean {
  if (file?.startsWith('build: ') && !(model ?? '').trim().startsWith('build: ')) return true
  return same(model ?? '', file ?? '')
}

/**
 * What differs between a Compose file and the containers of a box: services the box has no
 * container for (by name, case, blanks, dashes and dots aside: `ride-api` is "Ride API"),
 * containers whose technology looks like an image that the file has no service for, and
 * containers whose technology is not the file's (an image's tag).
 * Throws `DiagramFormatError` as `readCompose` does.
 */
export function composeDrift(ws: Workspace, boxId: string, text: string): DriftEntry[] {
  const file = readCompose(text)
  const containers = containersOf(ws, boxId)
  const entries: DriftEntry[] = []
  for (const service of file.services) {
    const found = containers.find((container) => looseName(container.name) === looseName(service.name))
    if (!found) {
      entries.push({ kind: 'missing', service: service.name, ...(service.technology && { technology: service.technology }), ...(service.description && { description: service.description }) })
    } else if (!sameTechnology(found.technology, service.technology)) {
      entries.push({ kind: 'differing', box: found.id, name: found.name, ...(found.technology && { model: found.technology }), ...(service.technology && { file: service.technology }) })
    }
  }
  for (const container of containers) {
    if (!looksLikeImage(container.technology) || file.services.some((service) => looseName(service.name) === looseName(container.name))) continue
    entries.push({ kind: 'extra', box: container.id, name: container.name, technology: container.technology! })
  }
  return entries
}

/** The view a missing container is added on: the first view inside the box. */
export function driftView(ws: Workspace, boxId: string): string {
  return findViewInside(ws, boxId)?.id ?? `inside-${boxId}`
}
