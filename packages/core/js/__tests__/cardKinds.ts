// Cards of every kind the room of a card is worked out for (#119, slice 3c): Markdown, UML
// classifiers and objects with their compartments, SysML elements with theirs, code elements and
// tables, made at random from a seed, for the browser check of the room and the session's family
// of cards alike.
import { SYSML_METACLASSES, UML_METACLASSES, tidySysmlElement, tidyUmlElement } from '@drillgram/model'
import type { SysmlElement, UmlElement } from '@drillgram/model'
import { drawnAsClassifier, drawnAsObject } from '../../../../apps/web/src/components/canvas/umlForm'
import { drawnAsSysml } from '../../../../apps/web/src/components/canvas/sysmlForm'
import type { CardText } from '../index'
import type { CardKind } from './cardProbe'

const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]!
const some = <T>(random: () => number, most: number, make: (i: number) => T): T[] => Array.from({ length: Math.floor(random() * (most + 1)) }, (_, i) => make(i))

/** Words of a card's text, short and long, plain and odd, that wrap in their own places. */
const WORDS = ['order', 'the', 'bank', 'Payments', 'well-known', 'long-lived', 'Ümlaut', 'café', 'Supercalifragilisticexpialidocious', 'x'.repeat(40), 'a b', 'is—it', 'up?', 'Αθήνα', 'Москва', '1.5', '(id)', 'https://example.com/a/b']
const sentence = (random: () => number, most = 14) => some(random, most, () => pick(random, WORDS)).join(' ') || 'word'

/** Pieces of Markdown a card's text is made of: inline marks, blocks, and what makes them odd. */
const INLINE = (random: () => number): string =>
  pick(random, [
    () => sentence(random),
    () => `**${sentence(random, 4)}**`,
    () => `*${sentence(random, 4)}*`,
    () => `_${sentence(random, 3)}_`,
    () => `***${sentence(random, 3)}***`,
    () => `\`${sentence(random, 3)}\``,
    () => `[${sentence(random, 3)}](${pick(random, ['/docs/a', 'https://example.com'])})`,
    () => `~~${pick(random, WORDS)}~~`,
    () => `**${sentence(random, 2)} \`${pick(random, WORDS)}\` ${sentence(random, 2)}**`,
    () => `\`${'y'.repeat(30 + Math.floor(random() * 40))}\``,
  ])()
const line = (random: () => number) => some(random, 4, () => INLINE(random)).join(' ') || sentence(random)
const BLOCK = (random: () => number): string =>
  pick(random, [
    () => line(random),
    () => `${line(random)}\n${line(random)}`,
    () => `${pick(random, ['#', '##', '###', '####', '#####', '######'])} ${line(random)}`,
    () => some(random, 4, () => `- ${line(random)}`).join('\n') || '- item',
    () => some(random, 4, (i) => `${i + 1}. ${line(random)}`).join('\n') || '1. item',
    () => `- ${line(random)}\n  - ${line(random)}\n    - ${line(random)}\n- ${line(random)}`,
    () => `- [ ] ${line(random)}\n- [x] ${line(random)}`,
    () => `1. [ ] ${line(random)}\n2. [X] ${line(random)}`,
    () => `* ${line(random)}\n\n* ${line(random)}\n\n  ${line(random)}`,
    () => `> ${line(random)}\n> ${line(random)}`,
    () => `> ${line(random)}\n>\n> - ${line(random)}`,
    () => `\`\`\`\n${some(random, 4, () => pick(random, ['let a = 1', '  fn b()', '', 'x := y'])).join('\n')}\n\`\`\``,
    () => `    ${pick(random, ['indented', 'code here'])}\n    more`,
    () => '---',
    () => '***',
    () => `${line(random)}\n---`,
    () => `${pick(random, ['fields', 'id: int'])}\n---\n${pick(random, ['methods()', 'pay(): void'])}`,
  ])()

/** A Markdown text of a few blocks. */
export function markdownOf(random: () => number): string {
  return Array.from({ length: 1 + Math.floor(random() * 4) }, () => BLOCK(random)).join(random() < 0.8 ? '\n\n' : '\n')
}

const NAMES = ['Order', 'Shop', 'Payment Service', 'Order Fulfilment Service Gateway', 'Supercalifragilisticexpialidocious', 'Ümlaut café', 'Αθήνα', 'Single-Page Application', 'a', 'x'.repeat(60)]

const TYPES = ['int', 'String', 'Money [0..1]', 'List<Order>', '']
const feature = (random: () => number, i: number) => ({ name: `${pick(random, ['id', 'total', 'items', 'createdAt', 'a', 'veryLongAttributeNameThatRunsOn'])}${i}`, ...(random() < 0.7 && { type: pick(random, TYPES) || 'T' }), ...(random() < 0.3 && { visibility: pick(random, ['public', 'private', 'protected', 'package']) }) })

/** UML data of a box: a classifier with its features, an object with its slots, stereotypes and tagged values. */
export function umlOf(random: () => number): UmlElement {
  const metaclass = random() < 0.6 ? pick(random, ['Class', 'Interface', 'Enumeration', 'DataType', 'InstanceSpecification', 'Component']) : pick(random, UML_METACLASSES)
  const stereotypes = random() < 0.3 ? some(random, 2, (i) => pick(random, ['entity', 'service', 'boundary']) + (i || '')) : undefined
  const uml = {
    metaclass,
    ...(random() < 0.7 && { attributes: some(random, 5, (i) => feature(random, i)) }),
    ...(random() < 0.6 && { operations: some(random, 4, (i) => ({ name: `op${i}`, ...(random() < 0.5 && { parameters: [{ name: 'p', type: 'int' }] }), ...(random() < 0.5 && { returnType: 'void' }) })) }),
    ...(random() < 0.3 && { literals: some(random, 4, (i) => `L${i}`) }),
    ...(metaclass === 'InstanceSpecification' && { classifier: pick(random, ['Order', 'Shop']), slots: some(random, 4, (i) => ({ feature: `f${i}`, ...(random() < 0.6 && { value: `${i}` }) })) }),
    ...(stereotypes && stereotypes.length > 0 && { stereotypes }),
    ...(stereotypes && stereotypes.length > 0 && random() < 0.6 && { taggedValues: Object.fromEntries(stereotypes.map((name) => [name, { owner: 'team', since: '2024' }])) }),
    ...(random() < 0.2 && { isAbstract: true }),
  }
  return tidyUmlElement(uml as UmlElement) ?? (uml as UmlElement)
}

/** SysML data of a box: a part, an actor, a case with its subject, a requirement, an action with its parameters. */
export function sysmlOf(random: () => number): SysmlElement {
  const metaclass = random() < 0.6 ? pick(random, ['PartDefinition', 'PartUsage', 'ActorUsage', 'UseCaseUsage', 'RequirementDefinition', 'ActionUsage', 'StateUsage', 'PortUsage', 'ItemDefinition']) : pick(random, SYSML_METACLASSES)
  const sysml = {
    metaclass,
    ...(random() < 0.6 && { attributes: some(random, 4, (i) => feature(random, i)) }),
    ...(random() < 0.4 && { ports: some(random, 3, (i) => ({ name: `p${i}`, type: 'Port' })) }),
    ...(random() < 0.3 && { parameters: some(random, 3, (i) => ({ name: `q${i}`, direction: pick(random, ['in', 'out', 'inout']) })) }),
    ...(random() < 0.3 && { entry: 'action ignite' }),
    ...(random() < 0.4 && { subject: { name: 'vehicle', type: 'Vehicle' } }),
    ...(random() < 0.3 && { objective: 'deliver it' }),
    ...(random() < 0.3 && { type: 'Engine' }),
    ...(random() < 0.2 && { isAbstract: true }),
    ...(random() < 0.2 && { direction: pick(random, ['in', 'out']) }),
  }
  return tidySysmlElement(sysml as SysmlElement) ?? (sysml as SysmlElement)
}

/** A card of a kind, at random. */
export function cardOf(random: () => number, kind: CardKind): CardText {
  const name = pick(random, NAMES)
  const description = random() < 0.6 ? (random() < 0.6 ? markdownOf(random) : sentence(random, 30)) : undefined
  const base = { name, icons: random() < 0.2 ? Math.floor(random() * 3) : 0, ...(description !== undefined && { description }) }
  switch (kind) {
    case 'plain':
      return { ...base, kind: pick(random, ['box', 'container', 'softwareSystem']), description: sentence(random, 40) }
    case 'markdown':
      return { ...base, kind: pick(random, ['box', 'container', 'component', 'person']), description: markdownOf(random), ...(random() < 0.2 && { shape: pick(random, ['cylinder', 'hexagon', 'cloud']) }) }
    case 'uml':
      return { ...base, kind: random() < 0.2 ? 'code' : pick(random, ['box', 'component', 'container']), uml: umlOf(random), ...(random() < 0.3 && { technology: pick(random, ['Go struct', 'Java class', 'Rust']) }) }
    case 'sysml':
      return { ...base, kind: pick(random, ['box', 'component']), sysml: sysmlOf(random) }
    case 'code':
      return { ...base, kind: 'code', description: random() < 0.5 ? markdownOf(random) : 'id: int\n---\npay(): void', ...(random() < 0.7 && { technology: pick(random, ['Go struct', 'Python class', 'Rust trait', 'Java interface', 'Elixir module', '']) }) }
    case 'table':
      return { ...base, kind: pick(random, ['container', 'component', 'box']), shape: 'table', columns: some(random, 7, (i) => ({ name: pick(random, ['id', 'total', ' ', '', 'created_at']) + (i % 2 ? i : '') })) }
  }
}

/** Which of cardRoom.ts's probes lays a card out (`probeFor`), Markdown where a card as any has more than plain text. */
export function kindOf(card: CardText): CardKind {
  const shaped = { kind: card.kind as never, shape: (card.shape ?? undefined) as never, uml: card.uml as UmlElement | undefined, sysml: card.sysml as SysmlElement | undefined }
  if (card.shape === 'table') return 'table'
  if (drawnAsClassifier(shaped) || drawnAsObject(shaped)) return 'uml'
  if (drawnAsSysml(shaped) && shaped.sysml?.metaclass !== 'PortUsage') return 'sysml'
  if (card.kind === 'code') return 'code'
  return /[*_`#>[\]~]|^\s*([-+]|\d+[.)])\s/m.test(card.description ?? '') ? 'markdown' : 'plain'
}
