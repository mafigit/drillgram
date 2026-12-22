// The corpus recorder's hook (corpus/record.config.ts): every call of `applyEvent` the model's own
// tests make, from a test or through the history, is written down as a case, the workspace and
// the event as they were. The calls the reducer makes of itself inside its module are not.
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import fc from 'fast-check'
import { afterAll, expect, vi } from 'vitest'

// The model's property tests play random input on a seed of their own each run. Recorded so, the
// corpus differed on every run, and the property tests, which take their starts out of it, passed
// on one machine and failed on another (#105). One seed for every property makes it the same
// everywhere; a property that names a seed of its own keeps it.
fc.configureGlobal({ seed: 20261220 })

const out = process.env.DRILLGRAM_CORPUS_OUT
if (!out) throw new Error('record.setup.ts: DRILLGRAM_CORPUS_OUT names no folder')

const seenCases = new Set<string>()
const lines: string[] = []
const hash = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16)

function record(ws: unknown, event: unknown): void {
  const workspace = JSON.stringify(ws)
  const change = JSON.stringify(event)
  if (workspace === undefined || change === undefined) return
  const key = hash(workspace) + hash(change)
  if (seenCases.has(key)) return
  seenCases.add(key)

  lines.push(JSON.stringify({ workspace: JSON.parse(workspace), event: JSON.parse(change) }))
}

vi.mock(import('../../model/src/diagram/events'), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    applyEvent: (ws: Parameters<typeof real.applyEvent>[0], event: Parameters<typeof real.applyEvent>[1]) => {
      record(ws, event)
      return real.applyEvent(ws, event)
    },
  }
})

// What the model's own tests give OCL (#119, slice 3d), for js/__tests__/ocl.spec.ts: every text
// they parse, as a constraint or as one expression, and every workspace whose constraints they
// check, each once. Written beside the cases, in a folder of their own: `ocl/<test file>.json`.
const documents = new Set<string>()
const expressions = new Set<string>()
const checked = new Set<string>()

vi.mock(import('../../model/src/uml/ocl'), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    parseOcl: (text: string) => {
      documents.add(text)
      return real.parseOcl(text)
    },
    parseOclExpression: (text: string) => {
      expressions.add(text)
      return real.parseOclExpression(text)
    },
  }
})

vi.mock(import('../../model/src/uml/oclCheck'), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    checkConstraints: (ws: Parameters<typeof real.checkConstraints>[0]) => {
      if (ws.model.objects.some((object) => object.uml?.metaclass === 'Constraint')) checked.add(JSON.stringify(ws))
      return real.checkConstraints(ws)
    },
  }
})

// Every SysML v2 and KerML text the model's own tests read (#119), for js/__tests__/sysmlText.spec.ts,
// each once: `sysml/<test file>.json`, a list of `[text, kerml]`.
const texts = new Map<string, [string, boolean]>()

vi.mock(import('../../model/src/sysml/text/parser'), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    parseSysmlTree: (text: string, language?: Parameters<typeof real.parseSysmlTree>[1]) => {
      const kerml = language === 'kerml'
      texts.set(`${kerml} ${text}`, [text, kerml])
      return real.parseSysmlTree(text, language)
    },
  }
})

// Every Mermaid text the model's own tests read (#119), for js/__tests__/imports.spec.ts, each once:
// `mermaid/<test file>.json`, a list of texts. The web app's tests are recorded by recordWeb.setup.ts.
const mermaids = new Set<string>()

/** A reader that notes down each text it is given; it reads as it did. */
const noting =
  <R>(read: (text: string) => R) =>
  (text: string): R => {
    mermaids.add(text)
    return read(text)
  }

vi.mock(import('../../model/src/diagram/flowchart'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, readFlowchart: noting(real.readFlowchart), flowchartFormat: { ...real.flowchartFormat, parse: noting(real.flowchartFormat.parse) } }
})
vi.mock(import('../../model/src/diagram/mermaidC4Read'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, readMermaidC4: noting(real.readMermaidC4) }
})
vi.mock(import('../../model/src/diagram/mermaid'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, mermaidFormat: { ...real.mermaidFormat, parse: noting(real.mermaidFormat.parse) } }
})
vi.mock(import('../../model/src/uml/mermaidClass'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, readMermaidClass: noting(real.readMermaidClass), mermaidClassFormat: { ...real.mermaidClassFormat, parse: noting(real.mermaidClassFormat.parse) } }
})
vi.mock(import('../../model/src/uml/mermaidState'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, readMermaidState: noting(real.readMermaidState), mermaidStateFormat: { ...real.mermaidStateFormat, parse: noting(real.mermaidStateFormat.parse) } }
})
vi.mock(import('../../model/src/uml/mermaidSequence'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, readMermaidSequence: noting(real.readMermaidSequence), mermaidSequenceFormat: { ...real.mermaidSequenceFormat, parse: noting(real.mermaidSequenceFormat.parse) } }
})
vi.mock(import('../../model/src/uml/mermaidCommunication'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, mermaidCommunicationFormat: { ...real.mermaidCommunicationFormat, parse: noting(real.mermaidCommunicationFormat.parse) } }
})

// Every Compose file and every D2 text they read (#119), for importsCompose.spec.ts and
// importsD2.spec.ts beside it: `compose/<test file>.json` and `d2/<test file>.json`, lists of texts.
// Of D2 also what the exports write, which the import reads back.
const composes = new Set<string>()
const d2s = new Set<string>()

/** A reader that notes down what it is given, as `said` says it: else its first argument, a text. It reads as it did. */
const notingIn =
  <A extends unknown[], R>(into: Set<string>, read: (...given: A) => R, said: (...given: A) => string = (...given) => given[0] as string) =>
  (...given: A): R => {
    into.add(said(...given))
    return read(...given)
  }

/** One that notes down each text it writes. */
const notingOut =
  <A extends unknown[]>(into: Set<string>, write: (...given: A) => string) =>
  (...given: A): string => {
    const text = write(...given)
    into.add(text)
    return text
  }

vi.mock(import('../../model/src/diagram/compose'), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    readCompose: notingIn(composes, real.readCompose),
    composeDiagram: notingIn(composes, real.composeDiagram),
    composeFormat: { ...real.composeFormat, parse: notingIn(composes, real.composeFormat.parse) },
    composeDrift: (...[ws, box, text]: Parameters<typeof real.composeDrift>) => {
      composes.add(text)
      return real.composeDrift(ws, box, text)
    },
  }
})
vi.mock(import('../../model/src/diagram/d2Read'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, readD2: notingIn(d2s, real.readD2) }
})
vi.mock(import('../../model/src/diagram/d2'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, d2Format: { ...real.d2Format, parse: notingIn(d2s, real.d2Format.parse), serialize: notingOut(d2s, real.d2Format.serialize) } }
})
vi.mock(import('../../model/src/uml/d2Sequence'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, sequenceDiagramAsD2: notingOut(d2s, real.sequenceDiagramAsD2) }
})

// Every PlantUML text they read (#119), for js/__tests__/imports.plantuml.spec.ts, each once:
// `plantuml/<test file>.json`, a list of texts.
const plantumls = new Set<string>()

vi.mock(import('../../model/src/diagram/plantumlRead'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, readPlantUml: notingIn(plantumls, real.readPlantUml) }
})

// Every drawing the model's own tests read (#119), for js/__tests__/imports.drawings.spec.ts, each
// once, a list in each file: `excalidraw/`, the texts of Excalidraw's; `drawio/`, draw.io's; `xml/`,
// every XML document parsed; `png/` and `packed/`, in base64, the pictures a draw.io diagram is
// taken out of and the streams of deflate that are unpacked.
const drawings = { excalidraw: new Set<string>(), drawio: new Set<string>(), xml: new Set<string>(), png: new Set<string>(), packed: new Set<string>() }
const inBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

vi.mock(import('../../model/src/diagram/excalidraw'), async (importOriginal) => {
  const real = await importOriginal()
  const to = drawings.excalidraw
  return {
    ...real,
    readExcalidraw: notingIn(to, real.readExcalidraw),
    excalidrawElements: notingIn(to, real.excalidrawElements),
    excalidrawDiagram: notingIn(to, real.excalidrawDiagram, (elements, files = {}) => JSON.stringify({ type: 'excalidraw', elements, files })),
    excalidrawFormat: { ...real.excalidrawFormat, parse: notingIn(to, real.excalidrawFormat.parse) },
  }
})
vi.mock(import('../../model/src/diagram/drawioRead'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, readDrawio: notingIn(drawings.drawio, real.readDrawio) }
})
vi.mock(import('../../model/src/uml/xmiDom'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, parseXml: notingIn(drawings.xml, real.parseXml) }
})
vi.mock(import('../../model/src/diagram/drawioPng'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, drawioOfPng: notingIn(drawings.png, real.drawioOfPng, inBase64) }
})
vi.mock(import('../../model/src/diagram/inflate'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, inflateRaw: notingIn(drawings.packed, real.inflateRaw, inBase64) }
})

// Every text of XMI they import (#119), for js/__tests__/imports.xmi.spec.ts, each once, with whether
// the file's interaction was asked for: `xmi/<test file>.json`, a list of `[text, interaction]`.
const xmis = new Set<string>()

vi.mock(import('../../model/src/uml/xmiRead'), async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, readXmiDiagram: notingIn(xmis, real.readXmiDiagram, (text, options) => JSON.stringify([text, options?.interaction === true])) }
})

const testFile = () => (expect.getState().testPath ?? 'unknown').split('/src/').at(-1)!.replace(/[^a-zA-Z0-9]+/g, '-')

afterAll(() => {
  if (documents.size + expressions.size + checked.size === 0) return
  mkdirSync(join(out, 'ocl'), { recursive: true })
  writeFileSync(join(out, 'ocl', `${testFile()}.json`), JSON.stringify({ documents: [...documents], expressions: [...expressions], workspaces: [...checked].map((text) => JSON.parse(text) as unknown) }))
})

afterAll(() => {
  if (mermaids.size === 0) return
  mkdirSync(join(out, 'mermaid'), { recursive: true })
  writeFileSync(join(out, 'mermaid', `${testFile()}.json`), JSON.stringify([...mermaids]))
})

afterAll(() => {
  for (const [folder, found] of [['compose', composes], ['d2', d2s], ['plantuml', plantumls], ...Object.entries(drawings)] as const) {
    if (found.size === 0) continue
    mkdirSync(join(out, folder), { recursive: true })
    writeFileSync(join(out, folder, `${testFile()}.json`), JSON.stringify([...found]))
  }
})

afterAll(() => {
  if (xmis.size === 0) return
  mkdirSync(join(out, 'xmi'), { recursive: true })
  writeFileSync(join(out, 'xmi', `${testFile()}.json`), `[${[...xmis].join(',')}]`)
})

afterAll(() => {
  if (texts.size === 0) return
  mkdirSync(join(out, 'sysml'), { recursive: true })
  writeFileSync(join(out, 'sysml', `${testFile()}.json`), JSON.stringify([...texts.values()]))
})

afterAll(() => {
  if (lines.length === 0) return
  mkdirSync(out, { recursive: true })
  const file = testFile()
  appendFileSync(join(out, `${file}.jsonl`), lines.join('\n') + '\n')
  lines.length = 0
})
