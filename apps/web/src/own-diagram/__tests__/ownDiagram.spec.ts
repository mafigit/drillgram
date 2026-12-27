import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID, checkWorkspace, openView, replay, readWorkspaceFile, writeWorkspaceFile } from '@drillgram/model'
import type { LogEntry, Workspace, WorkspaceEvent } from '@drillgram/model'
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

  it('has the context, the containers and the components of each container that is opened', () => {
    expect(views[0]!.context).toBeDefined()
    expect(views.map((view) => view.id)).toEqual(workspace.views.map((view) => view.id).filter((id) => id !== ROOT_VIEW_ID).sort((a, b) => views.findIndex((v) => v.id === a) - views.findIndex((v) => v.id === b)))
    expect(readdirSync(folder).sort(), HOW).toEqual(['drillgram.drillgram.json', 'viewer.json', ...views.flatMap((view) => ['dark', 'light'].map((theme) => `${pictureName(workspace, view.id)}-${theme}.svg`))].sort())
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
      const about = view.scope
      for (const box of workspace.model.objects.filter((object) => (about === undefined ? scene.cards.some((card) => card.name === object.name) : object.parent === about))) expect(alt).toContain(box.name)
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
