import { describe, it, expect } from 'vitest'
import { applyEvent, describeEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { EXAMPLES, exampleNamed, exampleWorkspace } from '../catalogue'
import { EXAMPLE_EDITION, bookshopExample } from '../examples'
import { CARD_GAP, ROOT_VIEW_ID, addObject, diagramTitle, emptyWorkspace, flowLines, frameBoxes, isFlow, syncView, validateWorkspace, viewType } from '../workspace'
import type { View, Workspace } from '../workspace'

// The catalogue of examples (J90): whole sets to build on, one for each kind of drawing.

const clouds = EXAMPLES.filter((example) => example.group !== 'C4')

/** The frames a card stands in, at any depth, by the ids of their groups. */
function framesOf(view: View, id: string): Set<string> {
  const groups = view.groups ?? []
  const found = new Set<string>()
  for (let at = groups.find((g) => g.members.includes(id)); at; at = groups.find((g) => g.id === at!.parent)) found.add(at.id)
  return found
}

const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a, gap = 0) =>
  a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap

describe('the catalogue of examples', () => {
  it('draws the C4 example in the notation C4, every edition, and the cloud ones in none (J93)', () => {
    for (const example of EXAMPLES) {
      for (const edition of new Set([1, example.edition])) {
        expect(viewType(example.build(edition), ROOT_VIEW_ID) !== undefined, `${example.name} ${edition}`).toBe(example.group === 'C4')
      }
    }
    const ws = bookshopExample()
    expect(diagramTitle(ws, ROOT_VIEW_ID)).toBe('System Landscape View: Overview')
    expect(diagramTitle(ws, 'inside-WebShop')).toBe('Container View: Web Shop')
  })

  it('has C4, AWS and Google Cloud, each example once', () => {
    expect(EXAMPLES.map((e) => [e.group, e.name])).toEqual([
      ['C4', 'Bookshop'],
      ['AWS', 'Three-tier web app'],
      ['AWS', 'Serverless API'],
      ['AWS', 'Data lake'],
      ['Google Cloud', 'Web app on Cloud Run'],
      ['Google Cloud', 'Microservices on GKE'],
      ['Google Cloud', 'Analytics pipeline'],
    ])
    expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length)
    for (const example of EXAMPLES) {
      expect(example.id, example.name).toMatch(/^[a-z0-9-]+$/)
      expect(example.about, example.name).toMatch(/\.$/)
      expect(exampleNamed(example.id)).toBe(example)
    }
    expect(exampleNamed('nothing')).toBeUndefined()
  })

  it('keeps the bookshop of J21 as it is, under its own id and none', () => {
    expect(EXAMPLES[0]).toMatchObject({ id: 'bookshop', edition: EXAMPLE_EDITION })
    expect(exampleWorkspace('bookshop')).toEqual(bookshopExample())
    expect(exampleWorkspace(undefined, 1)).toEqual(bookshopExample(1))
    expect(exampleWorkspace('nothing')).toBeUndefined()
  })

  for (const example of EXAMPLES) {
    describe(example.name, () => {
      const ws = exampleWorkspace(example.id)!

      it('is a valid workspace, the same every time, and stays valid with every view opened', () => {
        validateWorkspace(ws)
        expect(exampleWorkspace(example.id)).toEqual(ws)
        const opened = ws.views.reduce((all, view) => syncView(all, view.id), ws)
        validateWorkspace(opened)
        // The Overview has all it shows already: nothing comes by itself when it is opened.
        expect(syncView(ws, ROOT_VIEW_ID)).toBe(ws)
      })

      it('says what each box is and what each connection does', () => {
        for (const object of ws.model.objects) expect(object.description, object.name).toBeTruthy()
        for (const connection of ws.model.connections) expect(connection.label, connection.id).toBeTruthy()
        expect(new Set(ws.model.objects.map((o) => o.name)).size).toBe(ws.model.objects.length)
      })

      it('names its views, and has a flow along connections of the model', () => {
        expect(example.views(ws)).toEqual(['Structure', ...ws.views.filter((v) => v.scope === undefined && v.name !== undefined).map((v) => v.name)])
        const flows = ws.views.filter(isFlow)
        expect(flows.length, example.name).toBeGreaterThanOrEqual(1)
        for (const flow of flows) {
          const connections = new Map(ws.model.connections.map((c) => [c.id, c]))
          expect(flow.flow!.steps.length).toBeGreaterThanOrEqual(4)
          for (const step of flow.flow!.steps) {
            const along = connections.get(step.connection)!
            expect(along, step.text).toBeDefined()
            expect(flow.positions, step.text).toHaveProperty(along.from)
            expect(flow.positions, step.text).toHaveProperty(along.to)
          }
          expect(flowLines(ws, flow.id)).toHaveLength(flow.flow!.steps.length)
        }
      })

      it('stands no card on another, nor in a frame it is not in, and no frame across another', () => {
        for (const view of ws.views) {
          const ids = Object.keys(view.positions)
          const card = (id: string) => ({ ...view.positions[id]!, width: view.sizes?.[id]?.width ?? 220, height: view.sizes?.[id]?.height ?? 120 })
          for (const [i, a] of ids.entries()) {
            for (const b of ids.slice(i + 1)) expect(overlap(card(a), card(b), CARD_GAP - 1), `${a} and ${b} on ${view.id}`).toBe(false)
          }
          const frames = frameBoxes(view)
          const groups = view.groups ?? []
          for (const group of groups) {
            const frame = frames.get(group.id)!
            for (const id of ids.filter((id) => !framesOf(view, id).has(group.id))) {
              expect(overlap(frame, card(id)), `${id} in the frame ${group.name} on ${view.id}`).toBe(false)
            }
            const within = (inner: string, outer: string): boolean => {
              for (let at = groups.find((g) => g.id === inner); at; at = groups.find((g) => g.id === at!.parent)) if (at.id === outer) return true
              return false
            }
            for (const other of groups.filter((g) => g.id !== group.id && !within(g.id, group.id) && !within(group.id, g.id))) {
              expect(overlap(frame, frames.get(other.id)!), `${group.name} across ${other.name} on ${view.id}`).toBe(false)
            }
          }
        }
      })
    })
  }

  for (const example of clouds) {
    const prefix = example.group === 'AWS' ? 'aws' : 'gcp'
    it(`draws ${example.name} with ${example.group}'s own icons, in its frames inside each other`, () => {
      const ws = exampleWorkspace(example.id)!
      for (const object of ws.model.objects) {
        if (object.kind === 'person' || object.shape === undefined) continue
        expect(object.shape, object.name).toBe('icon')
        expect(object.icons?.length, object.name).toBe(1)
      }
      // The services are the cloud's: everything but people and what stands outside it.
      const services = ws.model.objects.filter((o) => o.shape === 'icon')
      expect(services.length).toBeGreaterThanOrEqual(8)
      expect(services.filter((o) => !o.icons![0]!.startsWith(`${prefix}-`))).toEqual([])
      const overview = ws.views.find((v) => v.id === ROOT_VIEW_ID)!
      const groups = overview.groups ?? []
      for (const group of groups) expect(group.style, group.name).toMatch(example.group === 'AWS' ? /^aws/ : /^(gcp|k8s)/)
      const depth = (id: string | undefined): number => (id === undefined ? 0 : 1 + depth(groups.find((g) => g.id === id)?.parent))
      expect(Math.max(...groups.map((g) => depth(g.id))), example.name).toBeGreaterThanOrEqual(2)
      // Every service stands in a frame of its cloud.
      for (const service of services) expect(framesOf(overview, service.id).size, service.name).toBeGreaterThan(0)
    })
  }

  it('gives the three-tier web app a VPC with two Availability Zones and their subnets', () => {
    const overview = exampleWorkspace('aws-three-tier')!.views.find((v) => v.id === ROOT_VIEW_ID)!
    const styles = (overview.groups ?? []).map((g) => g.style)
    expect(styles.filter((s) => s === 'awsAvailabilityZone')).toHaveLength(2)
    expect(styles.filter((s) => s === 'awsPublicSubnet')).toHaveLength(2)
    expect(styles.filter((s) => s === 'awsPrivateSubnet')).toHaveLength(4)
    expect(styles).toEqual(expect.arrayContaining(['awsCloud', 'awsRegion', 'awsVpc']))
  })

  it('puts the services of GKE in namespaces of a cluster', () => {
    const overview = exampleWorkspace('gcp-gke')!.views.find((v) => v.id === ROOT_VIEW_ID)!
    const styles = (overview.groups ?? []).map((g) => g.style)
    expect(styles.filter((s) => s === 'k8sNamespace')).toHaveLength(2)
    expect(styles).toEqual(expect.arrayContaining(['gcpProject', 'gcpRegion', 'gcpVpc', 'gcpSubnet', 'k8sCluster']))
  })
})

describe('loading an example', () => {
  const apply = (events: WorkspaceEvent[], ws: Workspace = emptyWorkspace()) => events.reduce(applyEvent, ws)

  it('loads the example the change names, in its edition, into an empty workspace', () => {
    for (const example of EXAMPLES) {
      expect(apply([{ type: 'exampleLoaded', example: example.id, edition: example.edition }])).toEqual(exampleWorkspace(example.id))
    }
    // A log from before the catalogue names none: the bookshop.
    expect(apply([{ type: 'exampleLoaded', edition: 2 }])).toEqual(bookshopExample(2))
  })

  it('changes nothing for an example it does not know, nor in a workspace that has something', () => {
    const ws = emptyWorkspace()
    expect(applyEvent(ws, { type: 'exampleLoaded', example: 'nothing', edition: 1 })).toBe(ws)
    const shop = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
    expect(applyEvent(shop, { type: 'exampleLoaded', example: 'aws-serverless', edition: 1 })).toBe(shop)
  })

  it('says which example it loaded', () => {
    const ws = emptyWorkspace()
    expect(describeEvent(ws, { type: 'exampleLoaded' })).toBe('Loaded the example')
    expect(describeEvent(ws, { type: 'exampleLoaded', example: 'bookshop', edition: 2 })).toBe('Loaded the example')
    expect(describeEvent(ws, { type: 'exampleLoaded', example: 'aws-serverless', edition: 1 })).toBe('Loaded the example "Serverless API"')
  })
})
