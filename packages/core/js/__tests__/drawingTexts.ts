// What the reference's own tests, the web app's and the journeys read of drawings (#119;
// imports.drawings.spec.ts): the texts of the model's, as `pnpm corpus:record` wrote them down, and
// what the journeys paste or open, worked out from their files.
import { deflateRawSync } from 'node:zlib'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext, runInContext } from 'node:vm'
import ts from 'typescript'
import { CORPUS } from './corpus'

const WEB = fileURLToPath(new URL('../../../../apps/web', import.meta.url))

/** What says that a piece of a file makes a drawing. */
const MARKS = { excalidraw: /type: 'excalidraw(?:\/clipboard)?'/, drawio: /<mxfile|<mxGraphModel/ }
export type Drawing = keyof typeof MARKS

/** The text a value of a journey is given as, where it is a drawing of this kind. */
function textOf(kind: Drawing, value: unknown): string | undefined {
  if (typeof value === 'string') return (kind === 'drawio' ? MARKS.drawio : /"type":"excalidraw/).test(value) ? value : undefined
  if (kind === 'drawio' || typeof value !== 'object' || value === null) return undefined
  const { type, elements } = value as { type?: unknown; elements?: unknown }
  return typeof type === 'string' && type.startsWith('excalidraw') && Array.isArray(elements) ? JSON.stringify(value) : undefined
}

/**
 * The drawings a test's file makes: each piece of it that says it makes one is worked out, with
 * what is declared before it round it. Tests run a browser or a component; what is declared with
 * one of theirs is none here, and nothing of it is a drawing's.
 */
function madeIn(file: string, kind: Drawing): string[] {
  const mark = MARKS[kind]
  const source = readFileSync(file, 'utf8')
  if (!mark.test(source)) return []
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const scripts = new Map<string, string>()
  const script = (code: string): string => {
    let made = scripts.get(code)
    if (made === undefined) scripts.set(code, (made = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.None } }).outputText.replace(/^export \{\};?$/m, '')))
    return made
  }
  const found: string[] = []
  const visit = (node: ts.Node, declared: readonly ts.Statement[]): void => {
    if (!mark.test(node.getText())) return
    if (ts.isExpression(node) && !ts.isFunctionLike(node)) {
      const context = createContext({ deflateRawSync, Buffer, encodeURIComponent })
      const run = (code: string): unknown => {
        try {
          return runInContext(code, context)
        } catch {
          return undefined
        }
      }
      for (const one of declared) run(script(one.getText()))
      const text = textOf(kind, run(script(`(${node.getText()})`)))
      if (text !== undefined) {
        found.push(text)
        return
      }
    }
    const statements = ts.isSourceFile(node) || ts.isBlock(node) ? node.statements : undefined
    if (!statements) return ts.forEachChild(node, (child) => visit(child, declared))
    const here = [...statements].filter((one) => ts.isFunctionDeclaration(one) || ts.isVariableStatement(one))
    for (const one of statements) visit(one, [...declared, ...here.filter((other) => ts.isFunctionDeclaration(other) || other.end <= one.pos)])
  }
  visit(tree, [])
  return found
}

/** Every drawing the journeys and the web app's tests make, by the file. */
export function writtenDrawings(kind: Drawing): Map<string, string[]> {
  const files = ['e2e', 'src'].flatMap((folder) => readdirSync(join(WEB, folder), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.spec.ts')).sort().map((file) => join(WEB, folder, file)))
  return new Map(files.map((file): [string, string[]] => [file.slice(WEB.length + 1), madeIn(file, kind)]).filter(([, texts]) => texts.length > 0))
}

/** What the recorder wrote into a folder of the corpus: a list in each file. */
export function recorded<T>(folder: string): T[] {
  const at = join(CORPUS, folder)
  if (!existsSync(at)) throw new Error(`${at} is not there: run \`pnpm corpus:record\``)
  return readdirSync(at).sort().flatMap((name) => JSON.parse(readFileSync(join(at, name), 'utf8')) as T[])
}

/** Every drawing of a kind the tests and the journeys read, each once. */
export const recordedDrawings = (kind: Drawing): string[] => [...new Set([...recorded<string>(kind), ...[...writtenDrawings(kind).values()].flat()])]
