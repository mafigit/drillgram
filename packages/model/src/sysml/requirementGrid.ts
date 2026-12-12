import { isSysmlRequirement } from './requirements'
import type { ModelObject, Workspace } from '../diagram/workspace'

// The grid of requirements (SysML 5/10): every requirement of the workspace, a definition or a
// usage, with its id, name and text, and what satisfies and verifies it. Read-only; the dialog
// "Requirements" and the agent's `read_requirements` show the same.

export interface SysmlRequirementRow {
  /** The box's id. */
  id: string
  /** Its id as a requirement: its short name, `R1`. */
  shortName?: string
  name: string
  metaclass: 'RequirementDefinition' | 'RequirementUsage'
  /** Its text: its doc. */
  text?: string
  /** The requirement it is nested in, when it is. */
  parent?: string
  /** How many requirements it is nested in. */
  depth: number
  /** The boxes at the start of a satisfy that ends at it, in the order of the lines. */
  satisfiedBy: { id: string; name: string }[]
  /** The boxes at the start of a verify that ends at it. */
  verifiedBy: { id: string; name: string }[]
}

/** Every requirement of the workspace, an owner before what is nested in it, in the order of the model. */
export function sysmlRequirements(ws: Workspace): SysmlRequirementRow[] {
  const objects = ws.model.objects
  const byId = new Map(objects.map((object) => [object.id, object]))
  const isRequirement = (object: ModelObject | undefined) => object !== undefined && isSysmlRequirement(object.sysml?.metaclass)
  const children = new Map<string | undefined, ModelObject[]>()
  for (const object of objects) {
    if (!isRequirement(object)) continue
    // Nested in the nearest requirement around it, if any.
    let owner = object.parent === undefined ? undefined : byId.get(object.parent)
    while (owner !== undefined && !isRequirement(owner)) owner = owner.parent === undefined ? undefined : byId.get(owner.parent)
    const key = owner?.id
    children.set(key, [...(children.get(key) ?? []), object])
  }
  const ends = (to: string, metaclass: string) =>
    ws.model.connections.flatMap((line) => {
      const from = line.to === to && line.sysml?.metaclass === metaclass ? byId.get(line.from) : undefined
      return from === undefined ? [] : [{ id: from.id, name: from.name }]
    })
  const rows: SysmlRequirementRow[] = []
  const walk = (parent: string | undefined, depth: number) => {
    for (const object of children.get(parent) ?? []) {
      const sysml = object.sysml!
      rows.push({
        id: object.id,
        ...(sysml.shortName !== undefined && { shortName: sysml.shortName }),
        name: object.name,
        metaclass: sysml.metaclass as SysmlRequirementRow['metaclass'],
        ...(sysml.doc !== undefined && { text: sysml.doc }),
        ...(parent !== undefined && { parent }),
        depth,
        satisfiedBy: ends(object.id, 'Satisfy'),
        verifiedBy: ends(object.id, 'Verify'),
      })
      walk(object.id, depth + 1)
    }
  }
  walk(undefined, 0)
  return rows
}
