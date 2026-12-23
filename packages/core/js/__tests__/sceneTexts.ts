// The texts of the scene corpus (corpus/scenes, `pnpm scene:record` in apps/web) as the display
// list lays them out (apps/web scene/drawing.ts): a card's name at the width inside it, less its
// icons, in at most two lines; its text in plain lines at that width; a line's label. Each once,
// in the order first met.
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { plainLines } from '../../../../apps/web/src/lib/markdown'
import { fewOf } from './byName'
import { sceneIn, sceneName } from './corpus'
import type { CardText, TextRole } from '../index'

export const SCENES = fileURLToPath(new URL('../../corpus/scenes', import.meta.url))

/** A text, the role it is written in, the width it is laid out at and how many lines it may take. */
export interface SceneText {
  role: TextRole
  text: string
  width: number
  most?: number
}

/** A card's padding beside its text (drawing.ts `CARD.padX`). */
const PAD_X = 12
/** The width a label is laid out at, as spike B measured it. */
export const LABEL_WIDTH = 160

interface SceneCard {
  width: number
  name: string
  kind: string
  description?: string
  technology?: string
  external?: boolean
  icons?: unknown[]
  shape?: string
  uml?: unknown
  sysml?: unknown
  columns?: { name: string }[]
}

interface Scene {
  cards: SceneCard[]
  connectors: { label?: string }[]
}

/** Each scene of the corpus, or `perFile` of each file, chosen by their names (byName.ts), in the order of the files'. */
async function eachScene(perFile: number, visit: (scene: Scene) => void): Promise<void> {
  if (!existsSync(SCENES)) throw new Error('the scene corpus is recorded: pnpm scene:record in apps/web')
  for (const file of readdirSync(SCENES).filter((name) => name.endsWith('.jsonl')).sort()) {
    const chosen: string[] = []
    for await (const line of createInterface({ input: createReadStream(join(SCENES, file)), crlfDelay: Infinity })) {
      if (line === '') continue
      if (perFile === Infinity) visit(sceneIn(line) as unknown as Scene)
      else chosen.push(line)
    }
    for (const line of fewOf(chosen, perFile, sceneName)) visit(sceneIn(line) as unknown as Scene)
  }
}

/**
 * The text of every card of the corpus with a text of its own, each once: what `cardRoom` is asked.
 * With `every`, also the cards without one that are laid out all the same: tables, UML and SysML.
 */
export async function sceneCards(perFile = Infinity, every = false): Promise<CardText[]> {
  const seen = new Set<string>()
  const cards: CardText[] = []
  await eachScene(perFile, (scene) => {
    for (const card of scene.cards) {
      if (!card.description && !(every && (card.shape === 'table' || card.uml !== undefined || card.sysml !== undefined))) continue
      const { name, kind, description, technology, external, shape, uml, sysml, columns } = card
      const text: CardText = { name, kind, icons: card.icons?.length ?? 0, ...(description !== undefined && { description }), ...(technology !== undefined && { technology }), ...(external !== undefined && { external }), ...(shape !== undefined && { shape }), ...(uml !== undefined && { uml }), ...(sysml !== undefined && { sysml }), ...(every && columns !== undefined && { columns }) }
      const key = JSON.stringify(text)
      if (seen.has(key)) continue
      seen.add(key)
      cards.push(text)
    }
  })
  return cards
}

/**
 * Every text of the scene corpus, or of `perFile` scenes of each file: in the order of the files'
 * names, each text once.
 */
export async function sceneTexts(perFile = Infinity): Promise<SceneText[]> {
  const seen = new Set<string>()
  const texts: SceneText[] = []
  const add = (text: SceneText) => {
    const key = `${text.role}\u0000${text.width}\u0000${text.most ?? ''}\u0000${text.text}`
    if (text.text.trim() === '' || seen.has(key)) return
    seen.add(key)
    texts.push(text)
  }
  await eachScene(perFile, (scene) => {
    for (const card of scene.cards) {
      const inner = card.width - 2 * PAD_X
      const icons = card.icons?.length ?? 0
      add({ role: 'name', text: card.name, width: Math.max(inner - (icons > 0 ? 2 * (icons * 18 + 14) : 0), 20), most: 2 })
      if (card.description) for (const said of plainLines(card.description)) add({ role: 'description', text: said, width: inner })
    }
    for (const connector of scene.connectors) if (connector.label) add({ role: 'label', text: connector.label, width: LABEL_WIDTH, most: 2 })
  })
  return texts
}
