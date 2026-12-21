import fontsCss from '../assets/fonts/fonts.css?raw'
import { DiagramFormatError, d2Format, mermaidActivityFormat, mermaidClassFormat, mermaidCommunicationFormat, mermaidFormat, mermaidSequenceFormat, mermaidStateFormat, plantumlFormat, sequenceAsD2, sequenceAsMermaid, sequenceDiagramAsD2, sysmlFormat, writableAsMermaid, workspaceAsMarkdown, writeDiagramFile, xmiFormat } from '@drillgram/model'
import type { Diagram, DiagramFile, FlowSequence } from '@drillgram/model'
import { iconUrl } from '../composables/useTechIcons'
import { svgDataUrl } from '../composables/useIconPictures'
import { displayListOf } from '../scene/drawing'
import { MONO, SANS } from '../scene/text'
import { facesUsed, parseFaces } from './fonts'
import { svgOf as listSvg } from './svg'
import type { EmbeddedFace } from './svg'
import { writeSysmlInBackground } from '../lib/sysmlImport'
import type { Scene } from './svg'

/**
 * `viewer`: the diagrams as they are now, for the viewer (J80); `llm`: all of them as Markdown (J135);
 * `sysml`: the view's SysML v2 text (J142), written in a worker (`writeSysmlInBackground`).
 */
export type ExportFormat = 'svg' | 'png' | 'mermaid' | 'd2' | 'plantuml' | 'xmi' | 'sysml' | 'viewer' | 'llm'

/** The formats a diagram is written in as text. */
export type TextFormat = 'mermaid' | 'd2' | 'plantuml' | 'xmi'
export const isTextFormat = (format: ExportFormat): format is TextFormat => format === 'mermaid' || format === 'd2' || format === 'plantuml' || format === 'xmi'

/** The file extension of each format. */
const EXTENSION: Record<ExportFormat, string> = { svg: 'svg', png: 'png', mermaid: 'mmd', d2: 'd2', plantuml: plantumlFormat.fileExtension, xmi: xmiFormat.fileExtension, sysml: sysmlFormat.fileExtension, viewer: 'json', llm: 'md' }

/** A file name from a diagram's title: "Online Shop" gives "online-shop". */
export function fileName(title: string, format: ExportFormat): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `${slug || 'diagram'}.${EXTENSION[format]}`
}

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

/** The faces of the page's fonts (#118), and the address the build gives each file. */
const PAGE_FACES = parseFaces(fontsCss)
const FONT_FILES = import.meta.glob<string>('../assets/fonts/*.woff2', { query: '?url', import: 'default', eager: true })
const fontUrl = (file: string) => FONT_FILES[`../assets/fonts/${file}`]

/** The weights of each of the page's fonts, as the stylesheet declares them. */
const WEIGHTS = { sans: [...new Set(PAGE_FACES.filter((face) => face.family === 'sans').map((face) => face.weight))], mono: [...new Set(PAGE_FACES.filter((face) => face.family === 'mono').map((face) => face.weight))] }

/**
 * Measures text in the fonts of the canvas, once they are loaded: every weight of both, the faces
 * of each subset that a character of `texts` needs (Latin with none), so no text is measured in a
 * stand-in while its face is on its way.
 */
export async function measurer(texts = ''): Promise<(text: string, font: string) => number> {
  const sample = texts || 'A'
  await Promise.all([
    ...WEIGHTS.sans.map((weight) => document.fonts.load(`${weight} 12px ${SANS}`, sample)),
    ...WEIGHTS.mono.map((weight) => document.fonts.load(`${weight} 12px ${MONO}`, sample)),
  ])
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return (text, font) => text.length * (Number(/(\d+)px/.exec(font)?.[1] ?? 12) * 0.6)
  return (text, font) => {
    context.font = font
    return context.measureText(text).width
  }
}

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

/** The open diagram as an SVG document that stands on its own, with the faces of the fonts its texts use. */
export async function svgOf(scene: Scene): Promise<string> {
  // Every character the scene holds (its keys too, which are Latin): the faces it needs load first.
  const [measure, icons] = await Promise.all([measurer(JSON.stringify(scene)), iconPictures(scene)])
  const list = displayListOf(scene, { measure, icons: new Set(icons.keys()) })
  return listSvg(list, { fonts: await embeddedFaces(list), icons })
}

/** The largest picture every browser can draw: Safari stops at 16.7 million pixels. */
const MOST_PIXELS = 16_000_000
const MOST_SIDE = 16_000

/** How much larger than the diagram the PNG is: twice, for screens with dense pixels, if it fits. */
export function pngScale(width: number, height: number): number {
  return Math.min(2, Math.sqrt(MOST_PIXELS / (width * height)), MOST_SIDE / width, MOST_SIDE / height)
}

/** An SVG document painted into a PNG, at `pngScale` times its size. */
export async function pngOfSvg(svg: string): Promise<Blob> {
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await image.decode()
  const scale = pngScale(image.naturalWidth, image.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.naturalWidth * scale)
  canvas.height = Math.round(image.naturalHeight * scale)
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
 * The open diagram as text: Mermaid's C4 diagram or D2. A flow (J13) as a sequence diagram, in
 * either. A deployment diagram (J91) as Mermaid's C4Deployment, its nodes nested; D2 writes its cards.
 * PlantUML (issue #41) writes a view drawn in a UML notation, in that notation's dialect. A state
 * machine (J105) is written by Mermaid and PlantUML with what its composite states hold
 * (`states`); D2 writes its cards. XMI (issue #36) writes any view but a flow as a UML model.
 */
export function textOf(diagram: Diagram, format: TextFormat, sequence?: FlowSequence, deployment?: Diagram, states?: Diagram): string {
  if (format === 'plantuml') {
    if (sequence) throw new DiagramFormatError('PlantUML is not written for a flow yet')
    return plantumlFormat.serialize(states ?? diagram)
  }
  if (format === 'xmi') {
    if (sequence) throw new DiagramFormatError('XMI is not written for a flow yet')
    return xmiFormat.serialize(diagram)
  }
  if (format === 'mermaid' && states && !sequence) return mermaidStateFormat.serialize(states)
  if (sequence) return format === 'mermaid' ? sequenceAsMermaid(sequence) : sequenceAsD2(sequence)
  // A UML sequence diagram (J107): Mermaid's sequenceDiagram, D2's sequence_diagram.
  if (diagram.interaction) return format === 'mermaid' ? mermaidSequenceFormat.serialize(diagram) : sequenceDiagramAsD2(diagram)
  if (format === 'mermaid' && deployment) return mermaidFormat.serialize(writableAsMermaid(deployment))
  // A view drawn as a UML class diagram is written as one in Mermaid (J89).
  if (format === 'mermaid' && diagram.notation === 'umlClass') return mermaidClassFormat.serialize(diagram)
  // A view drawn as a UML activity diagram is written as a Mermaid flowchart (J106).
  if (format === 'mermaid' && diagram.notation === 'umlActivity') return mermaidActivityFormat.serialize(diagram)
  // A communication diagram (J112) is a graph: a Mermaid flowchart (#43); D2 draws it as one too.
  if (format === 'mermaid' && diagram.notation === 'umlCommunication') return mermaidCommunicationFormat.serialize(diagram)
  return format === 'mermaid' ? mermaidFormat.serialize(writableAsMermaid(diagram)) : d2Format.serialize(diagram)
}

/**
 * Make the file of the open diagram in a format and save it: a picture of the scene, the
 * diagram as text (a flow as its sequence), the diagrams for the viewer, or all of them as
 * Markdown for a language model.
 */
export async function exportDiagram(open: { scene: Scene; diagram: Diagram; sequence?: FlowSequence; deployment?: Diagram; states?: Diagram; sysml?: Diagram; viewer: DiagramFile }, format: ExportFormat): Promise<void> {
  // The whole workspace, whatever diagram is open: named after the workspace.
  if (format === 'llm') {
    save(new Blob([workspaceAsMarkdown(open.viewer)], { type: 'text/markdown;charset=utf-8' }), fileName(open.viewer.name, format))
    return
  }
  const name = fileName(open.scene.file ?? open.scene.title, format)
  if (format === 'viewer') {
    save(new Blob([writeDiagramFile(open.viewer, new Date().toISOString())], { type: 'application/json' }), name)
    return
  }
  if (isTextFormat(format)) {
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
