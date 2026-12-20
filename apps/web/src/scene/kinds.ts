import type { ElementKind } from '@drillgram/model'

/** What each kind of box is called (#112): in a frame's tag, the key and the forms. */
export const KIND_LABEL: Record<ElementKind, string> = {
  box: 'Box',
  person: 'Person',
  softwareSystem: 'Software System',
  container: 'Container',
  component: 'Component',
  code: 'Code',
  infrastructureNode: 'Infrastructure Node',
  deploymentNode: 'Deployment Node',
}

/**
 * The last line of a card: the kind, "external" for what is not ours, and the technology where
 * there is one ("Container: Vue").
 */
export function cardType(card: { kind: ElementKind; external: boolean; technology?: string }): string {
  // A plain box says nothing of its kind: it has none.
  if (card.kind === 'box') return ''
  // Code says what it is in the words of its language: "Go struct".
  if (card.kind === 'code') return card.technology ?? 'Code'
  const TYPE: Record<Exclude<ElementKind, 'box' | 'code'>, string> = {
    person: 'person',
    softwareSystem: 'system',
    container: 'container',
    component: 'component',
    infrastructureNode: 'infrastructure node',
    deploymentNode: 'deployment node',
  }
  const kind = card.external ? `external ${TYPE[card.kind]}` : card.kind === 'softwareSystem' ? 'software system' : TYPE[card.kind]
  const said = kind.charAt(0).toUpperCase() + kind.slice(1)
  return card.technology ? `${said}: ${card.technology}` : said
}

/** How many of what runs inside a deployment node its card names (J83); the rest it counts. The SVG export draws it so too (#63). */
export const INSIDE_SHOWN = 4
