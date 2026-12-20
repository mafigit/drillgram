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
