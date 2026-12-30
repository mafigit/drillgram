import { DiagramFormatError, writeDiagramFile } from '@drillgram/model'
import type { Diagram, DiagramFile, FlowSequence } from '@drillgram/model'
import { iconUrl } from '../composables/useTechIcons'
import { svgDataUrl } from '../composables/useIconPictures'
import { displayListOf } from '../scene/drawing'
import { areaOf, partOf, wholeOf } from '../scene/part'
import type { Area, Asked } from '../scene/part'
import { facesFirst, facesUsed } from './fonts'
import { exportedAs } from './fileName'
import type { ExportFormat } from './fileName'
import { PAGE_FACES, measurer } from './measurer'
import { pictureSize } from './pictureSize'
import type { PictureSize } from './pictureSize'
import { svgOf as listSvg } from './svg'
import type { EmbeddedFace } from './svg'
import type { Theme } from './palette'
import { otherFormats } from '../lib/formatsArriving'
import { writeSysmlInBackground } from '../lib/sysmlImport'
import type { Scene } from './svg'

/** The formats a diagram is written in as text. */
export type TextFormat = 'mermaid' | 'd2' | 'plantuml' | 'xmi'
export const isTextFormat = (format: ExportFormat): format is TextFormat => format === 'mermaid' || format === 'd2' || format === 'plantuml' || format === 'xmi'

export { EXTENSION, fileName } from './fileName'
export type { ExportFormat } from './fileName'
export { measurer }
export { pictureSize, pngScale } from './pictureSize'

export function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes)
  let binary = ''
  for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000))
  return btoa(binary)
}

async function fetchAsDataUrl(url: string, type: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return `data:${type};base64,${toBase64(await response.arrayBuffer())}`
}

/** The icons of the cards as `data:` URLs. One that does not load is left out of the file. */
async function iconPictures(scene: Scene): Promise<Map<string, string>> {
  // A cloud's frame (J77) has its icon too.
  const names = [...new Set([...scene.cards.flatMap((card) => card.icons), ...(scene.groups ?? []).flatMap((group) => group.style?.icon ?? [])])]
  const pictures = await Promise.all(
    names.map((name) =>
      // A custom icon (#104) is the workspace's own sanitised picture; one it does not hold is left out.
      (name.includes(':') ? Promise.resolve(scene.customIcons?.[name] && svgDataUrl(scene.customIcons[name].svg)) : fetchAsDataUrl(iconUrl(name), 'image/svg+xml')).catch((error: unknown) => {
        console.warn(`The icon ${name} is left out of the export:`, error)
        return undefined
      }),
    ),
  )
  return new Map(names.flatMap((name, i) => (pictures[i] ? [[name, pictures[i]] as const] : [])))
}

const FONT_FILES = import.meta.glob<string>('../assets/fonts/*.woff2', { query: '?url', import: 'default', eager: true })
const fontUrl = (file: string) => FONT_FILES[`../assets/fonts/${file}`]

/** The faces a drawing's texts use, each as a `data:` URL of its file. One that does not load is left out of the file. */
async function embeddedFaces(list: ReturnType<typeof displayListOf>): Promise<EmbeddedFace[]> {
  const faces = await Promise.all(
    facesUsed(list, PAGE_FACES).map(async (face) => {
      const url = fontUrl(face.file)
      if (!url) return undefined
      return fetchAsDataUrl(url, 'font/woff2').then(
        (data): EmbeddedFace => ({ name: face.name, weight: face.weight, range: face.range, url: data }),
        (error: unknown) => {
          console.warn(`The face ${face.file} is left out of the export:`, error)
          return undefined
        },
      )
    }),
  )
  return faces.filter((face) => face !== undefined)
}

/** A drawing as an SVG document that stands on its own, the area of the diagram it shows and what all of that takes. */
export interface Drawn {
  svg: string
  area: Area
  whole: Area
}

/** The open diagram, or the part of it that is asked for, with the faces of the fonts its texts use; `theme`: the light one without. */
export async function drawn(scene: Scene, { asked, theme }: { asked?: Asked; theme?: Theme } = {}): Promise<Drawn> {
  // Every character the scene holds (its keys too, which are Latin): the faces it needs load first.
  const measuring = measurer(JSON.stringify(scene))
  // Of a part only its own icons are fetched.
  const part = asked && partOf(scene, await measuring, asked)
  const shown = part?.scene ?? scene
  const [measure, icons] = await Promise.all([measuring, iconPictures(shown)])
  const list = displayListOf(shown, { measure, icons: new Set(icons.keys()), ...(part && { area: part.area }) })
  const svg = listSvg(list, { fonts: await embeddedFaces(list), icons, theme })
  return { svg, area: part?.area ?? areaOf(scene, measure, list), whole: part?.whole ?? wholeOf(scene, measure) }
}

/** The open diagram as an SVG document that stands on its own. */
export const svgOf = async (scene: Scene, theme?: Theme): Promise<string> => (await drawn(scene, { theme })).svg

/** An SVG document painted into a PNG: as large as asked for, or at `pngScale` times its size. */
export async function pngOfSvg(svg: string, size?: Pick<PictureSize, 'width' | 'height'>): Promise<Blob> {
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(facesFirst(svg))}`
  await image.decode()
  const { width, height } = size ?? pictureSize(image.naturalWidth, image.naturalHeight, 'full')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No canvas to paint the PNG on')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise((done, fail) =>
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('The PNG could not be made'))), 'image/png'),
  )
}

/** Hand a file to the browser to save. */
export function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // The browser has taken the file by then.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Make the file of the open diagram in a format and save it: a picture of the scene, the
 * diagram as text (a flow as its sequence), the diagrams for the viewer, or all of them as
 * Markdown for a language model.
 */
export async function exportDiagram(open: { scene: Scene; diagram: Diagram; sequence?: FlowSequence; deployment?: Diagram; states?: Diagram; sysml?: Diagram; viewer: DiagramFile }, format: ExportFormat): Promise<void> {
  const name = exportedAs(format, open.viewer.name, open.scene.file ?? open.scene.title)
  // The whole workspace, whatever diagram is open.
  if (format === 'llm') {
    const { workspaceAsMarkdown } = await otherFormats()
    save(new Blob([workspaceAsMarkdown(open.viewer)], { type: 'text/markdown;charset=utf-8' }), name)
    return
  }
  if (format === 'viewer') {
    save(new Blob([writeDiagramFile(open.viewer, new Date().toISOString())], { type: 'application/json' }), name)
    return
  }
  if (isTextFormat(format)) {
    const { textOf } = await otherFormats()
    save(new Blob([textOf(open.diagram, format, open.sequence, open.deployment, open.states)], { type: 'text/plain;charset=utf-8' }), name)
    return
  }
  // The view's SysML v2 text (J142): the model under its boxes, an imported text edited in place.
  if (format === 'sysml') {
    if (open.sysml === undefined) throw new DiagramFormatError('SysML v2 is written for a view of SysML')
    save(new Blob([await writeSysmlInBackground(open.sysml)], { type: 'text/plain;charset=utf-8' }), name)
    return
  }
  const svg = await svgOf(open.scene)
  save(format === 'svg' ? new Blob([svg], { type: 'image/svg+xml' }) : await pngOfSvg(svg), name)
}
