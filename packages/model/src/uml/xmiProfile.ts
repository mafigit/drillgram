import type { Diagram, DiagramElement, Relationship } from '../diagram/model'
import { LOOSE_PROFILE_ID, LOOSE_PROFILE_NAME, isUmlMetaclassName, specializes } from './profile'
import type { UmlProfile } from './profile'
import { xmiClassifier } from './xmiClass'
import { connectionHasOnly, hasOnly } from './xmiParts'
import { UML_METAMODEL, xmlName } from './xmiWrite'
import type { XmiContext, XmiNode } from './xmiWrite'

// Profiles in XMI 2.5.1 (UML 15/15, on #36), what diagram/xmi.ts writes of them for every view:
//
// - Each profile of the diagram (`Diagram.profiles`, from the workspace: those shown or whose
//   stereotypes a box has) is a `uml:Profile` beside the model, applied to it, its namespace the
//   URI `PROFILE_URI` and its id. A stereotype is a `uml:Stereotype` in it, with its tags as
//   attributes (their types and defaults, as a class's), and for each metaclass it extends a
//   property `base_<Metaclass>` and a `uml:Extension` to the metaclass, which the profile imports
//   (`metaclassReference`). The ids are the boxes': the profile's, the stereotype's, the metaclass
//   box's; the extension's that of the connection (`Entity.to.Class`).
// - A box that has a stereotype of a profile is the instance of it at the root: `base_<Metaclass>`
//   the box (the metaclass it extends that the box is written as), and a value of each tag. A
//   value XMI cannot carry (of no tag, not of its type, of a tag whose name is no XML name) is kept
//   in Drillgram's extension, as is a stereotype applied to a box whose metaclass it does not
//   extend: that one is written as a free one (below).
// - A stereotype given as free text (UML 1/15), and one that stands in no profile, belong to the
//   file's profile "Stereotypes" (`LOOSE_PROFILE_ID`), a free one extending `Element`.
// - On a view that shows them, the profile's box, a stereotype's box and a metaclass's box are
//   those elements, and an extension that connection. A metaclass box another relationship
//   touches, or a profile box one touches that UML has no place for between packages, is written as
//   the mappings write any box (a `uml:Class`, its metaclass kept), and the profile gets the import
//   or itself an id of the file. So every view gives a valid file.
// - A metaclass UML does not have (`UML_METACLASS_GENERALS`) is imported as `Element`, its name the
//   import's `alias`.
// - An «apply» (`ProfileApplication`) is written by the mappings: from a package, the package's
//   `profileApplication` (uml/xmiPackage.ts), as UML keeps it; from any other box, a dependency.

export const PROFILE_URI = 'https://github.com/mafigit/drillgram/xmi/profile/'
export const LOOSE_PROFILE_URI = 'https://github.com/mafigit/drillgram/xmi/stereotypes'

const XML_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/
/** The prefixes the file has already: of XMI, UML, the profile C4, and of the layout (UMLDI, DC; DI's, which it may need). */
const TAKEN_PREFIXES = ['xmi', 'uml', 'C4', 'stereotypes', 'umldi', 'dc', 'di']

interface Extended {
  /** As written: a metaclass of UML, or `Element` for one UML does not have. */
  metaclass: string
  /** The id of its property `base_<Metaclass>` in the stereotype, and that property's name. */
  base: string
  baseName: string
  extension: string
  end: string
  /** The box of the metaclass, or the import of the file when the box is written otherwise. */
  reference: string
  link?: Relationship
}

interface Planned {
  id: string
  /** Its name as an XML name, for the tag of its instances. */
  name: string
  /** The name as given, when `name` is made from it. */
  given?: string
  element: DiagramElement
  extends: Extended[]
  /** A free stereotype (UML 1/15): extends Element, its ids made by the file. */
  free?: true
}

interface PlannedProfile {
  /** The id it is written with: its box's, or one of the file. */
  id: string
  name: string
  uri: string
  prefix: string
  box?: string
  imports: { id: string; metaclass: string; alias?: string }[]
  stereotypes: Planned[]
}

export interface ProfilePlan {
  /** The boxes whose nodes are the profiles' (a profile, a stereotype, an imported metaclass). */
  boxes: ReadonlySet<string>
  /** The relationships whose nodes are the profiles' (an extension). */
  relationships: ReadonlySet<Relationship>
  /** The metaclass a box the profiles write is written as. */
  metaclassOf(id: string): string | undefined
  /** The instances of the stereotypes a box has, at the root of the file, with their tagged values. */
  applicationsOf(element: DiagramElement, written: string): XmiNode[]
  /** The profiles: to write beside the model, to apply to it, and their namespaces. Call after `applicationsOf`. */
  written(): { profiles: XmiNode[]; applied: string[]; namespaces: Record<string, string> }
}

/**
 * What the profiles of a diagram write, and which of its boxes and relationships are theirs.
 * `boxes` are the diagram's elements and frames as diagram/xmi.ts writes them.
 */
export function planProfiles(diagram: Diagram, boxes: readonly DiagramElement[], context: XmiContext): ProfilePlan {
  const byId = new Map(boxes.map((box) => [box.id, box]))
  const metaclassOfBox = (id: string) => byId.get(id)?.uml?.metaclass
  const given: UmlProfile[] = structuredClone(diagram.profiles ?? [])

  // Stereotypes, metaclasses and profiles drawn on the view but known to no profile of the
  // workspace (a diagram made elsewhere): those of the file's own profile.
  const known = (id: string) => given.some((p) => p.id === id || p.stereotypes.some((s) => s.id === id) || p.metaclasses.some((m) => m.id === id))
  const loose = () => {
    let found = given.find((p) => p.id === LOOSE_PROFILE_ID)
    if (!found) given.push((found = { id: LOOSE_PROFILE_ID, name: LOOSE_PROFILE_NAME, applied: true, appliedTo: [], stereotypes: [], metaclasses: [] }))
    return found
  }
  for (const box of boxes) {
    if (known(box.id)) continue
    const metaclass = metaclassOfBox(box.id)
    if (metaclass === 'Profile') given.splice(given.length - (given.at(-1)?.id === LOOSE_PROFILE_ID ? 1 : 0), 0, { id: box.id, name: box.name, applied: true, appliedTo: [], stereotypes: [], metaclasses: [] })
    if (metaclass === 'Metaclass') loose().metaclasses.push({ id: box.id, name: box.name })
    if (metaclass === 'Stereotype') {
      const extended = diagram.relationships
        .filter((link) => link.from === box.id && link.uml?.metaclass === 'Extension' && metaclassOfBox(link.to) === 'Metaclass')
        .map((link) => ({ metaclass: byId.get(link.to)!.name.trim(), reference: link.to }))
        .filter((one, at, all) => all.findIndex((other) => other.metaclass === one.metaclass) === at)
      for (const one of extended) if (!known(one.reference) && !loose().metaclasses.some((m) => m.id === one.reference)) loose().metaclasses.push({ id: one.reference, name: byId.get(one.reference)!.name })
      loose().stereotypes.push({ id: box.id, name: box.name.trim(), profile: LOOSE_PROFILE_ID, tags: box.uml?.attributes ?? [], extends: extended, constraints: [] })
    }
  }

  // Which relationships are extensions the profiles write: from a stereotype to a metaclass it
  // extends, the first for each; and which boxes they write: a metaclass every relationship of
  // which is such, a profile no relationship touches that it cannot have.
  const claimedLinks = new Set<Relationship>()
  const linkFor = new Map<string, Relationship>()
  for (const profile of given) {
    for (const stereotype of profile.stereotypes) {
      for (const one of stereotype.extends) {
        // Only an extension it writes whole (`connectionHasOnly`); one with more is the mappings' (#37).
        const link = diagram.relationships.find((r) => r.from === stereotype.id && r.to === one.reference && r.uml?.metaclass === 'Extension' && connectionHasOnly(r) && !claimedLinks.has(r))
        if (link) {
          claimedLinks.add(link)
          linkFor.set(`${stereotype.id} ${one.reference}`, link)
        }
      }
    }
  }
  const touching = (id: string) => diagram.relationships.filter((r) => r.from === id || r.to === id)
  /** What a profile, a package, has room for: a dependency on it, an «apply», an extension. */
  const packageCan = (r: Relationship) => claimedLinks.has(r) || r.uml === undefined || !['Association', 'Generalization', 'Realization'].includes(r.uml.metaclass)
  const boxesClaimed = new Set<string>()
  for (const profile of given) {
    // A profile and a metaclass are written with their name and stereotypes only: one with more (features, a
    // visibility) is written as the mappings write any box, and loses nothing (#37).
    if (byId.has(profile.id) && touching(profile.id).every(packageCan) && hasOnly(byId.get(profile.id)!.uml, ['stereotypes', 'taggedValues', 'applied'])) boxesClaimed.add(profile.id)
    for (const stereotype of profile.stereotypes) if (byId.has(stereotype.id)) boxesClaimed.add(stereotype.id)
    for (const metaclass of profile.metaclasses) if (byId.has(metaclass.id) && touching(metaclass.id).every((r) => claimedLinks.has(r)) && hasOnly(byId.get(metaclass.id)!.uml, ['stereotypes', 'taggedValues'])) boxesClaimed.add(metaclass.id)
  }

  // Ids, names and prefixes.
  const prefixes = new Set(TAKEN_PREFIXES)
  const prefixOf = (name: string) => {
    const base = /^xml/i.test(xmlName(name)) ? `_${xmlName(name)}` : xmlName(name)
    let prefix = base
    for (let n = 2; prefixes.has(prefix); n++) prefix = `${base}_${n}`
    prefixes.add(prefix)
    return prefix
  }
  const imported = new Set<string>()
  const planned: PlannedProfile[] = given.map((profile) => {
    const own = profile.id === LOOSE_PROFILE_ID
    const id = own || boxesClaimed.has(profile.id) || !byId.has(profile.id) ? profile.id : `${profile.id}-profile`
    const imports = profile.metaclasses.map((metaclass) => {
      const known = isUmlMetaclassName(metaclass.name.trim())
      const importId = boxesClaimed.has(metaclass.id) && !imported.has(metaclass.id) ? metaclass.id : `${id}-import-${metaclass.id}`
      imported.add(metaclass.id)
      return { box: metaclass.id, id: importId, metaclass: known ? metaclass.name.trim() : 'Element', ...(!known && { alias: metaclass.name }) }
    })
    const names = new Set<string>()
    const stereotypes = profile.stereotypes.map((stereotype): Planned => {
      let name = xmlName(stereotype.name)
      for (let n = 2; names.has(name); n++) name = `${xmlName(stereotype.name)}_${n}`
      names.add(name)
      const bases = new Map<string, number>()
      const element: DiagramElement = byId.get(stereotype.id) ?? { id: stereotype.id, kind: 'box', name: stereotype.name, uml: { metaclass: 'Stereotype', attributes: stereotype.tags } }
      return {
        id: stereotype.id,
        name,
        ...(name !== stereotype.name && { given: stereotype.name }),
        element,
        extends: stereotype.extends.map((one): Extended => {
          const reference = imports.find((i) => i.box === one.reference)
          const metaclass = reference?.metaclass ?? 'Element'
          const count = (bases.get(metaclass) ?? 0) + 1
          bases.set(metaclass, count)
          const baseName = `base_${metaclass}${count > 1 ? `_${count}` : ''}`
          const link = linkFor.get(`${stereotype.id} ${one.reference}`)
          const plain = `${stereotype.id}.to.${one.reference}`
          const extension = link ? context.relationshipId(link) : diagram.relationships.some((r) => context.relationshipId(r) === plain) ? `${plain}-extension` : plain
          return { metaclass, base: `${stereotype.id}-${baseName}`, baseName, extension, end: `${extension}-end`, reference: reference?.id ?? `${id}-Element`, link }
        }),
      }
    })
    return { id, name: profile.name, uri: own ? LOOSE_PROFILE_URI : `${PROFILE_URI}${encodeURIComponent(profile.id)}`, prefix: own ? 'stereotypes' : prefixOf(profile.name), ...(byId.has(profile.id) && { box: profile.id }), imports: imports.map(({ box: _box, ...rest }) => rest), stereotypes }
  })

  // Free stereotypes, made as they are met, in the file's profile.
  const looseProfile = (): PlannedProfile => {
    let found = planned.find((p) => p.id === LOOSE_PROFILE_ID)
    if (!found) planned.push((found = { id: LOOSE_PROFILE_ID, name: LOOSE_PROFILE_NAME, uri: LOOSE_PROFILE_URI, prefix: 'stereotypes', imports: [], stereotypes: [] }))
    return found
  }
  let freeCount = 0
  const freeNamed = (name: string): Planned => {
    const own = looseProfile()
    const found = own.stereotypes.find((one) => one.free && (one.given ?? one.name) === name)
    if (found) return found
    let tagName = xmlName(name)
    for (let n = 2; own.stereotypes.some((one) => one.name === tagName); n++) tagName = `${xmlName(name)}_${n}`
    const id = `drillgram-stereotype-${++freeCount}`
    if (!own.imports.some((one) => one.id === `${LOOSE_PROFILE_ID}-Element`)) own.imports.unshift({ id: `${LOOSE_PROFILE_ID}-Element`, metaclass: 'Element' })
    const made: Planned = {
      id,
      name: tagName,
      ...(tagName !== name && { given: name }),
      element: { id, kind: 'box', name: tagName, uml: { metaclass: 'Stereotype' } },
      extends: [{ metaclass: 'Element', base: `${id}-base_Element`, extension: `${id}-extension`, end: `${id}-extension-end`, reference: `${LOOSE_PROFILE_ID}-Element`, baseName: 'base_Element' }],
      free: true,
    }
    own.stereotypes.push(made)
    return made
  }

  const used = new Set<string>()
  const metaclassOf = (id: string) => {
    if (!boxesClaimed.has(id)) return undefined
    const metaclass = metaclassOfBox(id)
    return metaclass === 'Metaclass' ? 'ElementImport' : metaclass
  }

  return {
    boxes: boxesClaimed,
    relationships: claimedLinks,
    metaclassOf,
    applicationsOf(element, written) {
      const stereotypes = element.uml?.stereotypes ?? []
      return stereotypes.map((name, at) => {
        const id = `${element.id}.stereotype.${at + 1}`
        const values = Object.entries(element.uml?.taggedValues?.[name] ?? {})
        // The stereotype a name means: of a profile, one that extends what the box is written as.
        const candidates = planned.flatMap((profile) => profile.stereotypes.filter((s) => !s.free && (s.given ?? s.name) === name).map((stereotype) => ({ profile, stereotype })))
        for (const { profile, stereotype } of candidates) {
          const base = stereotype.extends.find((one) => specializes(written, one.metaclass))
          if (!base) continue
          used.add(profile.id)
          const tags = new Map((stereotype.element.uml?.attributes ?? []).map((tag) => [tag.name, tag]))
          const fits = (tag: string, value: string) => {
            const type = tags.get(tag)?.type
            return XML_NAME.test(tag) && !tag.startsWith('base_') && tags.has(tag) && (type !== 'Boolean' || /^(true|false)$/.test(value)) && (type !== 'Integer' || /^-?\d+$/.test(value))
          }
          return {
            tag: `${profile.prefix}:${stereotype.name}`,
            attributes: { 'xmi:id': id, [base.baseName]: element.id, ...Object.fromEntries(values.filter(([tag, value]) => fits(tag, value))) },
            drillgramParts: values.filter(([tag, value]) => !fits(tag, value)).map(([tag, value]) => ({ tag: 'tag', attributes: { name: tag, value } })),
          }
        }
        // A free stereotype, or one applied where it does not extend what the box is.
        const free = freeNamed(name)
        used.add(LOOSE_PROFILE_ID)
        return {
          tag: `stereotypes:${free.name}`,
          attributes: { 'xmi:id': id, base_Element: element.id },
          drillgramParts: values.map(([tag, value]) => ({ tag: 'tag', attributes: { name: tag, value } })),
        }
      })
    },
    written() {
      const shown = planned.filter((profile) => profile.stereotypes.length > 0 || profile.imports.length > 0 || profile.box !== undefined || used.has(profile.id))
      return {
        profiles: shown.map(profileNode),
        applied: shown.map((profile) => profile.id),
        namespaces: Object.fromEntries(shown.map((profile) => [profile.prefix, profile.uri])),
      }
    },
  }

  function profileNode(profile: PlannedProfile): XmiNode {
    const optional = (owner: string) => ({ tag: 'lowerValue', attributes: { 'xmi:type': 'uml:LiteralInteger', 'xmi:id': `${owner}-lower`, value: '0' } })
    return {
      tag: 'uml:Profile',
      attributes: { 'xmi:id': profile.id, name: profile.name, URI: profile.uri },
      // Whether a profile drawn as a box is applied to the workspace (UML 15/15): Drillgram's, for the import (#37).
      drillgram: { applied: profile.box !== undefined && profile.box === profile.id && byId.get(profile.box)?.uml?.applied ? 'true' : undefined },
      children: [
        ...profile.imports.map((one) => ({
          tag: 'metaclassReference',
          attributes: { 'xmi:type': 'uml:ElementImport', 'xmi:id': one.id, alias: one.alias },
          children: [{ tag: 'importedElement', attributes: { href: `${UML_METAMODEL}${one.metaclass}` } }],
        })),
        ...profile.stereotypes.flatMap((stereotype): XmiNode[] => {
          const node = xmiClassifier(context, stereotype.element, 'Stereotype')
          node.attributes = { ...node.attributes, name: stereotype.name }
          node.drillgram = { ...node.drillgram, name: stereotype.given }
          const bases = stereotype.extends.map((one) => ({
            tag: 'ownedAttribute',
            attributes: { 'xmi:type': 'uml:Property', 'xmi:id': one.base, name: one.baseName, association: one.extension },
            children: [{ tag: 'type', attributes: { href: `${UML_METAMODEL}${one.metaclass}` } }],
          }))
          node.children = [...bases, ...(node.children ?? [])]
          const extensions = stereotype.extends.map((one) => ({
            tag: 'packagedElement',
            attributes: { 'xmi:type': 'uml:Extension', 'xmi:id': one.extension, name: `E_${stereotype.name}_${one.metaclass}`, memberEnd: `${one.base} ${one.end}` },
            // An extension's name is UML's: the label of its line is Drillgram's (#37).
            drillgram: { label: one.link?.label },
            children: [
              {
                tag: 'ownedEnd',
                attributes: { 'xmi:type': 'uml:ExtensionEnd', 'xmi:id': one.end, name: `extension_${stereotype.name}`, type: stereotype.id, aggregation: 'composite', association: one.extension },
                children: [optional(one.end)],
              },
            ],
          }))
          return [node, ...extensions]
        }),
      ],
    }
  }
}
