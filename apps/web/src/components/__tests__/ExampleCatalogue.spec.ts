import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import ExampleCatalogue from '../ExampleCatalogue.vue'

// What the catalogue (J90) shows is a list of its own (lib/exampleCatalogue.ts), which the native apps
// have from the core: here, that the dialog shows it as it is.

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
})

async function shown(here = true) {
  wrapper = mount(ExampleCatalogue, { props: { open: true, here }, attachTo: document.body })
  await nextTick()
  return document.querySelector<HTMLElement>('[role="dialog"]')!
}
const textOf = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim()

describe('the catalogue of examples (J90)', () => {
  it('has a section for each kind of drawing and in it its examples', async () => {
    const dialog = await shown()
    const sections = [...dialog.querySelectorAll('section')].map((section) => [textOf(section.querySelector('h3')), ...[...section.querySelectorAll('h4')].map(textOf)])
    expect(sections).toEqual([
      ['C4', 'Bookshop'],
      ['AWS', 'Three-tier web app', 'Serverless API', 'Data lake'],
      ['Google Cloud', 'Web app on Cloud Run', 'Microservices on GKE', 'Analytics pipeline'],
    ])
  })

  it('says of each what it shows, its views and six of its icons at most, and draws its Overview', async () => {
    const dialog = await shown()
    const article = dialog.querySelector('[aria-labelledby="example-aws-three-tier"]')!
    expect([...article.querySelectorAll('p')].map(textOf)).toEqual([
      'A web app on ECS behind a load balancer, in two Availability Zones with their subnets, RDS and ElastiCache.',
      'Views: Structure, Page request',
    ])
    expect(article.querySelectorAll('img')).toHaveLength(6)
    expect(article.querySelector('svg.preview')?.getAttribute('aria-label')).toBe('Three-tier web app: its Overview')
    expect(article.querySelectorAll('.preview-box').length).toBeGreaterThan(5)
    expect(article.querySelector('button')?.getAttribute('aria-label')).toBe('Add Three-tier web app')
    // C4's is drawn without a cloud's icons.
    expect(dialog.querySelector('[aria-labelledby="example-bookshop"]')!.querySelectorAll('img')).toHaveLength(0)
  })

  it('says where the one added goes: it fills an empty workspace, else it comes beside what is there', async () => {
    expect(textOf(await shown())).toContain('Whole sets of diagrams to build on. The one you add fills this workspace; Undo takes it back.')
    wrapper!.unmount()
    expect(textOf(await shown(false))).toContain('Whole sets of diagrams to build on. The one you add comes onto this diagram, beside what is there; Undo takes it back.')
  })
})
