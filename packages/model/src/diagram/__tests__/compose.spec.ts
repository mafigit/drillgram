import { describe, it, expect } from 'vitest'
import { ROOT_VIEW_ID, addObject, emptyWorkspace, ensureViewInside, importDiagram, validateWorkspace } from '../workspace'
import type { Workspace } from '../workspace'
import { DiagramFormatError } from '../model'
import { composeDiagram, composeDrift, imageTechnology, readCompose } from '../compose'

// Containers from a Docker Compose file, and what differs between the file and the model (J100).

const SHOP = `name: shop
services:
  web:
    build: ./web
    depends_on: [api]
  api:
    image: ghcr.io/acme/shop-api:1.4@sha256:0123456789abcdef
    labels:
      org.opencontainers.image.description: Serves the shop
    depends_on:
      db:
        condition: service_healthy
    links:
      - "cache:redis"
  db:
    image: docker.io/library/postgres:16
    volumes:
      - data:/var/lib/postgresql/data
  cache:
    image: redis:latest
    labels:
      - com.drillgram.description=Keeps sessions
volumes:
  data: {}
`

const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id

describe('imageTechnology', () => {
  it.each([
    ['ghcr.io/acme/api:1.4@sha256:0123abcd', 'acme/api:1.4'],
    ['docker.io/library/postgres:16', 'postgres:16'],
    ['localhost:5000/team/app', 'team/app'],
    ['redis:latest', 'redis'],
    ['nginx', 'nginx'],
    ['bitnami/kafka:3.7', 'bitnami/kafka:3.7'],
  ])('writes %s as %s', (image, technology) => {
    expect(imageTechnology(image)).toBe(technology)
  })
})

describe('readCompose', () => {
  it('reads services, their images or builds, descriptions and what they depend on', () => {
    expect(readCompose(SHOP)).toEqual({
      project: 'shop',
      services: [
        { name: 'web', technology: 'build: ./web', dependsOn: ['api'], line: 3 },
        { name: 'api', technology: 'acme/shop-api:1.4', description: 'Serves the shop', dependsOn: ['db', 'cache'], line: 6 },
        { name: 'db', technology: 'postgres:16', dependsOn: [], line: 15 },
        { name: 'cache', technology: 'redis', description: 'Keeps sessions', dependsOn: [], line: 19 },
      ],
    })
  })

  it('takes what an anchor and a merge key give', () => {
    const text = 'x-base: &base\n  image: node:22\nservices:\n  worker:\n    <<: *base\n'
    expect(readCompose(text).services).toEqual([{ name: 'worker', technology: 'node:22', dependsOn: [], line: 4 }])
  })

  it.each([
    ['services:\n  web:\n    image: nginx\n  - api\n', 4],
    ['version: "3"\n', 1],
    ['services:\n  web:\n    depends_on: [db]\n', 2],
    ['services:\n  web: nginx\n', 2],
  ])('refuses %j at line %i', (text, line) => {
    let error: unknown
    try {
      readCompose(text)
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(DiagramFormatError)
    expect((error as DiagramFormatError).line).toBe(line)
  })
})

describe('composeDiagram', () => {
  it('makes a software system of the project with its services as containers, the databases as cylinders', () => {
    const diagram = composeDiagram(SHOP)
    expect(diagram.boundary).toMatchObject({ kind: 'softwareSystem', name: 'shop', members: ['web', 'api', 'db', 'cache'] })
    expect(diagram.elements.find((e) => e.name === 'db')).toMatchObject({ kind: 'container', technology: 'postgres:16', shape: 'cylinder' })
    expect(diagram.relationships).toEqual([
      { from: 'web', to: 'api', label: 'Depends on' },
      { from: 'api', to: 'db', label: 'Depends on' },
      { from: 'api', to: 'cache', label: 'Depends on' },
    ])
  })

  it('comes onto the Overview as a new system, and into an open software system as its containers', () => {
    const onOverview = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, composeDiagram(SHOP))
    expect(() => validateWorkspace(onOverview)).not.toThrow()
    const shop = idOf(onOverview, 'shop')
    expect(onOverview.model.objects.filter((o) => o.parent === shop)).toHaveLength(4)

    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
    ws = ensureViewInside(ws, idOf(ws, 'Online Shop'))
    const inside = importDiagram(ws, `inside-${idOf(ws, 'Online Shop')}`, composeDiagram(SHOP))
    expect(inside.model.objects.filter((o) => o.parent === idOf(ws, 'Online Shop')).map((o) => o.name)).toEqual(['web', 'api', 'db', 'cache'])
  })
})

describe('composeDrift', () => {
  it('lists services missing from the model, containers the file does not have, and differing images', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
    const shop = idOf(ws, 'Online Shop')
    ws = ensureViewInside(ws, shop)
    const inside = `inside-${shop}`
    ws = addObject(ws, inside, 'container', 'Web', { technology: 'build: ./web' })
    ws = addObject(ws, inside, 'container', 'api', { technology: 'acme/shop-api:1.3' })
    ws = addObject(ws, inside, 'container', 'mailer', { technology: 'acme/mailer:2' })
    ws = addObject(ws, inside, 'container', 'Single-page app', { technology: 'Vue 3' })
    expect(composeDrift(ws, shop, SHOP)).toEqual([
      { kind: 'differing', box: idOf(ws, 'api'), name: 'api', model: 'acme/shop-api:1.3', file: 'acme/shop-api:1.4' },
      { kind: 'missing', service: 'db', technology: 'postgres:16' },
      { kind: 'missing', service: 'cache', technology: 'redis', description: 'Keeps sessions' },
      { kind: 'extra', box: idOf(ws, 'mailer'), name: 'mailer', technology: 'acme/mailer:2' },
    ])
  })

  it('takes a service for the container of the same name written as people write it: case, blanks, dashes and dots aside', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
    const shop = idOf(ws, 'Online Shop')
    ws = ensureViewInside(ws, shop)
    const inside = `inside-${shop}`
    ws = addObject(ws, inside, 'container', 'Order API', { technology: 'acme/shop-api:1.4' })
    ws = addObject(ws, inside, 'container', 'Session Cache', { technology: 'redis' })
    ws = addObject(ws, inside, 'container', 'Mail.Sender', { technology: 'acme/mailer:2' })
    const file = `services:
  order-api:
    image: acme/shop-api:1.5
  session_cache:
    image: redis
  mail-sender:
    image: acme/mailer:2
  web:
    image: nginx
`
    expect(composeDrift(ws, shop, file)).toEqual([
      { kind: 'differing', box: idOf(ws, 'Order API'), name: 'Order API', model: 'acme/shop-api:1.4', file: 'acme/shop-api:1.5' },
      { kind: 'missing', service: 'web', technology: 'nginx' },
    ])
  })

  it("does not set a built service's folder against the language the model gives its container", () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
    const shop = idOf(ws, 'Online Shop')
    ws = ensureViewInside(ws, shop)
    const inside = `inside-${shop}`
    ws = addObject(ws, inside, 'container', 'Web', { technology: 'Vue 3' })
    ws = addObject(ws, inside, 'container', 'Worker', { technology: 'build: ./jobs' })
    const file = `services:
  web:
    build: ./web
  worker:
    build: ./worker
`
    // The file says where a service is built from, not what it is written in: only a model that
    // says a build too is compared with it.
    expect(composeDrift(ws, shop, file)).toEqual([{ kind: 'differing', box: idOf(ws, 'Worker'), name: 'Worker', model: 'build: ./jobs', file: 'build: ./worker' }])
  })
})
