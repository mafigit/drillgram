import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID, checkWorkspace, openView, replay, readWorkspaceFile, viewType, writeWorkspaceFile } from '@drillgram/model'
import type { LogEntry, ModelObject, Workspace, WorkspaceEvent } from '@drillgram/model'
import { diagramSvg } from '../../export/svg'
import { COLOURS, DARK_COLOURS } from '../../export/palette'
import { drawnView, inputOf, linkTo, pictureName, picturedViews, sourceOf, viewerFileOf } from '../files'

// Drillgram drawn in Drillgram (J198): what docs/diagram holds and what README.md shows are of one
// diagram, docs/diagram/drillgram.drillgram.json. Whoever changes that one file runs `pnpm diagram`,
// which writes the others; these say when that was forgotten, or when the README was.
//
// They hold on every machine, as no letter is measured: a card's outline, its words, the words of the
// lines and the boxes each line joins are the same whatever the fonts and the browser are. What they
// do not see: the way a line takes between its two boxes, where a text breaks, and a change of how
// Drillgram draws or lays lines out. The pictures are then older than the app, and still true.

const root = `${resolve(__dirname, '../../../../..')}/`
const folder = `${root}docs/diagram/`
const read = (file: string) => readFileSync(`${folder}${file}`, 'utf8')
const HOW = 'Run `pnpm diagram` (context/operations.md, "The diagram of Drillgram")'

const source = read('drillgram.drillgram.json')
// The core comes as to a page: by its address.
const core = new Uint8Array(readFileSync(`${root}packages/core/pkg/drillgram_small.wasm`))
vi.stubGlobal('fetch', async () => new Response(core, { headers: { 'Content-Type': 'application/wasm' } }))
const kept = await sourceOf(source)
const workspace: Workspace = kept.workspace
const views = picturedViews(workspace)
const readme = readFileSync(`${root}README.md`, 'utf8')
const { objects } = workspace.model
const byId = new Map(objects.map((object) => [object.id, object]))

/** No letter is as wide as one that is measured: nothing breaks, so every text is whole. */
const labelSize = () => ({ width: 1, height: 22 })

const parse = (svg: string) => {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
  return doc
}
/** All a picture says, in its order, however its lines break. */
const wordsOf = (part: Element) => [...part.getElementsByTagName('text')].map((text) => text.textContent).join(' ').replace(/\s+/g, ' ').trim()
/** The cards of a picture, each by its outline, in the view's own measure, and its words. */
const cardsOf = (doc: Document) =>
  [...doc.querySelectorAll('svg > g > g')].flatMap((group) => {
    // A rectangle has its place itself, another shape stands in a group that has it.
    const outline = group.querySelector('rect, path')
    if (group.attributes.length > 0 || !outline) return []
    const place = outline.parentElement === group ? null : outline.parentElement!.getAttribute('transform')
    return [{ outline: [place, ...['x', 'y', 'width', 'height', 'd'].map((name) => outline.getAttribute(name))].filter((value) => value !== null).join(' '), words: wordsOf(group) }]
  })
/** Where the lines of a picture begin and end, in their order. */
const endsOf = (doc: Document) =>
  [...doc.querySelectorAll('path[marker-end]')].map((path) => {
    const numbers = path.getAttribute('d')!.match(/-?[\d.]+/g)!.map(Number)
    return [numbers.slice(0, 2), numbers.slice(-2)] as [[number, number], [number, number]]
  })

describe('the diagram of Drillgram', () => {
  it('is a workspace the app imports, without the history of who drew it when', () => {
    const { entries } = readWorkspaceFile(source)
    expect(entries.map((entry) => ('event' in entry ? entry.event.type : entry.type)), HOW).toEqual(['workspaceBrought'])
    expect(Object.keys(entries[0]!).sort()).toEqual(['at', 'event', 'id', 'type'])
    expect(replay(entries).states.at(-1)).toEqual(workspace)
    expect(kept.text, HOW).toBe(source)
  })

  describe('is taken from an export with a history', () => {
    const at = '2026-12-27T14:31:07.123Z'
    const change = (id: string, event: WorkspaceEvent): LogEntry => ({ id, type: 'change', at, who: 'account-7', by: 'agent', event })
    const named = (id: string, name: string) => change(id, { type: 'objectRenamed', object: 'Miro', name })
    const brought = { ...readWorkspaceFile(source).entries[0]!, who: 'account-7' } as LogEntry
    const line = change('line', { type: 'connected', view: 'inside-Drillgram', from: 'DiagramReader', to: 'Server', label: 'Asks' })
    it.each<[string, LogEntry[], string]>([
      ['every change made', [named('a', 'A board'), named('b', 'A whiteboard')], 'A whiteboard'],
      ['the last ones undone: they are after where it stands', [named('a', 'A board'), named('b', 'A whiteboard'), named('c', 'A wall'), { id: 'd', type: 'wentTo', position: 2 }], 'A board'],
      ['one undone, and another made in its place', [named('a', 'A whiteboard'), { id: 'b', type: 'wentTo', position: 1 }, named('c', 'A board')], 'A board'],
      ['a line that brings a box onto a view nobody opened since', [named('a', 'A board'), line], 'A board'],
    ])('%s: what it shows now, and nothing of who and when', async (_, changes, name) => {
      const entries = [brought, ...changes]
      const { text, workspace: now } = await sourceOf(writeWorkspaceFile('Drillgram', entries, at))
      expect(now.model.objects.find((object) => object.id === 'Miro')?.name).toBe(name)
      // As the reference has it: the state it is at, every view opened.
      const { states, cursor } = replay(entries)
      expect(now).toEqual(states[cursor]!.views.map((view) => view.id).reduce(openView, states[cursor]!))
      expect('DiagramReader' in now.views.find((view) => view.id === 'inside-Server')!.positions).toBe(changes.includes(line))
      for (const other of ['A board', 'A whiteboard', 'A wall'].filter((one) => one !== name)) expect(text).not.toContain(other)
      expect(text).not.toMatch(/account-7|"agent"|14:31/)
      expect((await sourceOf(text)).text).toBe(text)
    })
  })

  it('has nothing C4 would have otherwise, and no text cut off', () => {
    expect(checkWorkspace(workspace).map((hint) => hint.message)).toEqual([])
    for (const view of views) expect(wordsOf(parse(read(`${pictureName(workspace, view.id)}-light.svg`)).documentElement)).not.toContain('…')
  })

  it('is what the viewer reads', () => {
    expect(read('viewer.json'), HOW).toBe(viewerFileOf(kept))
  })

  it('has a picture of every diagram but the Overview, which the context says better, and the inside of a node, which its card says', () => {
    expect(views[0]!.context).toBeDefined()
    const without = workspace.views.filter((view) => view.id === ROOT_VIEW_ID || byId.get(view.scope ?? '')?.kind === 'deploymentNode')
    expect(new Set(views)).toEqual(new Set(workspace.views.filter((view) => !without.includes(view))))
    expect(readdirSync(folder).sort(), HOW).toEqual(['drillgram.drillgram.json', 'viewer.json', ...views.flatMap((view) => ['dark', 'light'].map((theme) => `${pictureName(workspace, view.id)}-${theme}.svg`))].sort())
  })

  it('goes down all four levels of C4: in each container that opens, one component opens into its code', () => {
    const opened = (kind: string) => views.flatMap((view) => (view.name === undefined && byId.get(view.scope ?? '')?.kind === kind ? [byId.get(view.scope!)!] : []))
    expect(opened('softwareSystem').map((box) => box.name)).toEqual(['Drillgram'])
    expect(opened('container').length).toBeGreaterThan(0)
    expect(opened('component').map((box) => box.parent).sort()).toEqual(opened('container').map((box) => box.id).sort())
  })

  it('marks each box that opens into a picture, and no other, in the one shape the key explains', () => {
    const opens = objects.filter((object) => views.some((view) => view.scope === object.id))
    const shapes = new Set(opens.map((object) => object.shape))
    expect([...shapes]).toEqual([expect.any(String)])
    expect(objects.filter((object) => object.shape === [...shapes][0])).toEqual(opens)
    for (const { kind, shape } of opens) expect(workspace.key?.meanings[`shape:${kind}:${shape}`]).toMatch(/opens/i)
  })

  // The SVG in the dark theme writes in its light ink on the light paper of a card with a colour.
  it('has no card in a colour, whose words nobody could read in the dark', () => {
    expect(objects.filter((object) => object.fill !== undefined)).toEqual([])
  })

  describe('says what is in the source', () => {
    const code = objects.filter((object) => object.kind === 'code')
    /** The file a piece of code is in: its tag in the group "Source". */
    const fileOf = (object: ModelObject) => workspace.tags?.find((group) => group.name === 'Source')?.tags.find((tag) => object.tags?.includes(tag.id))?.name
    /** A declaration whole: from its first line to the one that closes what that opened. */
    const declared = (text: string, construct: string, name: string) => {
      const lines = text.split('\n')
      const from = lines.findIndex((line) => new RegExp(`^\\s*[\\w ]*\\b${construct} ${name}\\b`, 'i').test(line))
      if (from < 0) return undefined
      let open = 0
      for (let at = from; at < lines.length; at++) {
        // What stands in quotes opens and closes nothing.
        for (const letter of lines[at]!.replace(/"(?:\\.|[^"\\])*"/g, '')) open += '{(['.includes(letter) ? 1 : '})]'.includes(letter) ? -1 : 0
        if (open <= 0) return lines.slice(from, at + 1).join('\n')
      }
      return undefined
    }
    /** All words of a declaration, but those of its comments: an interface's with what it `extends`, less what it `Omit`s. */
    const wordsIn = (file: string, construct: string, name: string): Set<string> => {
      const text = readFileSync(`${root}${file}`, 'utf8')
      const body = declared(text, construct, name)
      expect(body, `${file} declares no ${construct} ${name} any more`).toBeDefined()
      const said = (part: string) => part.replace(/\/\*[\s\S]*?\*\//g, '').replace(file.endsWith('.sql') ? /--.*/g : /\/\/.*/g, '').match(/\w+/g) ?? []
      if (construct !== 'interface') return new Set(said(body!))
      // What stands between its name and its brace says whose members it has too, and is none.
      const [heading, bases = ''] = /^[^{]*?(?:\bextends ([^{]*))?\{/.exec(body!)!
      const words = new Set(said(body!.slice(heading.length)))
      for (const [, less, left, whole] of bases.matchAll(/Omit<(\w+), ([^>]*)>|(\w+)/g)) {
        const base = (less ?? whole)!
        const from = new RegExp(`import (?:type )?\\{[^}]*\\b${base}\\b[^}]*\\} from '(\\.[^']*)'`).exec(text)?.[1]
        const inherited = wordsIn(from ? `${join(dirname(file), from)}.ts` : file, construct, base)
        for (const word of left?.match(/\w+/g) ?? []) inherited.delete(word)
        for (const word of inherited) words.add(word)
      }
      return words
    }

    it.each(code.map((object) => ({ of: byId.get(object.parent!)!.name, name: object.name, object })))('$of: $name', ({ name, object }) => {
      const file = fileOf(object)
      expect(file, `${name} has no tag of the group "Source" that names its file`).toBeDefined()
      expect(existsSync(`${root}${file}`), `${file}, where ${name} was, is gone`).toBe(true)
      // "TypeScript interface", "SQL table", "Swift actor": the language, then what it is there.
      const construct = object.technology!.split(' ').slice(1).join(' ')
      const words = wordsIn(file!, construct, name)
      const said = object.description!.match(/[A-Za-z]\w*/g)!
      expect(said.filter((word) => !words.has(word)), `not in ${construct} ${name} of ${file} any more`).toEqual([])
    })
  })

  describe('says where it runs', () => {
    const setups = views.filter((view) => viewType(workspace, view.id) === 'Deployment')

    it('in a view for each setup, beside the context', () => {
      expect(setups.map((view) => [view.scope, view.name])).toEqual([[undefined, 'On iPad and iPhone'], [undefined, 'On Cloudflare'], [undefined, 'Self-hosted with Helm']])
    })

    it('with one way into the cluster, whoever comes', () => {
      const view = setups.find((setup) => setup.name === 'Self-hosted with Helm')!
      const inside = view.groups![0]!.members
      const { lines } = drawnView(workspace, view.id, inputOf(workspace, labelSize))
      const coming = lines.filter((line) => !inside.includes(line.from))
      expect(coming).toHaveLength(2)
      expect(coming.map((line) => byId.get(line.to)!.name)).toEqual(['Service', 'Service'])
    })

    it('with the containers themselves, not with copies of them', () => {
      const inNodes = workspace.views.flatMap((view) => view.deployed ?? []).map((id) => byId.get(id)!)
      expect(inNodes.every((object) => object.kind === 'container')).toBe(true)
      // The viewer runs in the page of whoever puts it there.
      const containers = objects.filter((object) => object.kind === 'container' && object.name !== 'Viewer')
      expect(new Set(inNodes)).toEqual(new Set(containers))
      const names = objects.filter((object) => object.kind !== 'code').map((object) => object.name)
      expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([])
    })
  })

  describe.each(views.map((view) => ({ id: view.id, name: pictureName(workspace, view.id) })))('$name', ({ id, name }) => {
    const { view, scene, lines, boxes } = drawnView(workspace, id, inputOf(workspace, labelSize))
    const expected = parse(diagramSvg(scene, { measure: () => 0 }))
    const picture = (theme: string) => parse(read(`${name}-${theme}.svg`))

    it('shows the boxes where they stand, with their words', () => {
      expect(cardsOf(expected)).toHaveLength(scene.cards.length)
      expect(cardsOf(picture('light')), HOW).toEqual(cardsOf(expected))
      expect(picture('light').querySelector('title')?.textContent, HOW).toBe(scene.title)
    })

    it('says what the lines say, and has each between its two boxes', () => {
      expect(wordsOf(picture('light').documentElement), HOW).toBe(wordsOf(expected.documentElement))
      const ends = endsOf(picture('light'))
      expect(ends.length, HOW).toBe(lines.length)
      lines.forEach((line, i) => {
        // At the edge of its box, or at the badge that stands 16 px over a person's.
        const beside = ([x, y]: [number, number], box: string) => {
          const { x: left, y: top, width, height } = boxes.get(box)!
          return Math.max(left - x, x - left - width, top - y, y - top - height)
        }
        for (const [end, box] of [[ends[i]![0], line.from], [ends[i]![1], line.to]] as const) expect(beside(end, box), `${line.label}: ${HOW}`).toBeLessThanOrEqual(17)
      })
    })

    it('is easy to take in: few boxes, wider than high, and not shrunk to where nobody reads it', () => {
      expect(scene.cards.length).toBeLessThanOrEqual(9)
      const [width, height] = ['width', 'height'].map((side) => Number(picture('light').documentElement.getAttribute(side)))
      expect(width!).toBeGreaterThanOrEqual(height!)
      // The README has room for 837 px.
      expect(837 / width!).toBeGreaterThan(0.7)
    })

    it('is one picture in two themes', () => {
      const uncoloured = (theme: string) => read(`${name}-${theme}.svg`).replace(/#[0-9a-f]{6}\b/g, '#')
      expect(uncoloured('dark') === uncoloured('light'), HOW).toBe(true)
      const ground = (theme: string) => picture(theme).querySelector('svg > rect')?.getAttribute('fill')
      expect([ground('light'), ground('dark')]).toEqual([COLOURS.canvas, DARK_COLOURS.canvas])
    })

    it('stands in the README in both themes, says there what it shows, and opens in the viewer', () => {
      const shown = [...readme.matchAll(/<a href="([^"]*)"><picture><source media="\(prefers-color-scheme: dark\)" srcset="([^"]*)"><img src="([^"]*)" alt="([^"]*)"><\/picture><\/a>/g)].filter((found) => found[3] === `docs/diagram/${name}-light.svg`)
      expect(shown).toHaveLength(1)
      const [, href, dark, , alt] = shown[0]!
      expect(href).toBe(linkTo(id))
      expect(dark).toBe(`docs/diagram/${name}-dark.svg`)
      // By name, all the boxes a diagram is about: a box that came or went is told of there too.
      const about = Object.keys(view.positions).filter((id) => view.scope === undefined || byId.get(id)?.parent === view.scope)
      expect(about.length).toBeGreaterThan(1)
      for (const box of about) expect(alt).toContain(byId.get(box)!.name)
    })
  })

  it('is all the README shows of it, none of it inside a line to fold out', () => {
    const files = [...readme.matchAll(/docs\/diagram\/[\w-]+\.svg/g)].map((found) => found[0])
    expect([...new Set(files)].sort()).toEqual(views.flatMap((view) => ['dark', 'light'].map((theme) => `docs/diagram/${pictureName(workspace, view.id)}-${theme}.svg`)).sort())
    for (const file of files) expect(existsSync(`${root}${file}`)).toBe(true)
    // GitHub links a picture in a summary to itself: a press would leave the page.
    for (const [, summary] of readme.matchAll(/<summary>(.*?)<\/summary>/gs)) expect(summary).not.toContain('<')
  })
})
