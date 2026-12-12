import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { it } from 'vitest'
import { applyEvent, emptyWorkspace, sysmlDiagramOfView, sysmlFormat, validateDiagram, validateWorkspace } from '../../packages/model/src/index'
import { parseSysml, printSysml, readSysmlDiagram, SysmlSyntaxError, sysmlProblemText } from '../../packages/model/src/sysml/text/index'
import { rewrittenSysml } from '../../packages/model/src/sysml/testing/sysmlSamples'

// The read part of the official examples check (SysML 10/10): every .sysml and .kerml file of the
// SysML v2 Release (its folders sysml/, kerml/ and sysml.library/, in DRILLGRAM_SYSML_CORPUS) read
// with our parser, printed back, and each .sysml file imported into a workspace that stays valid, as
// the app imports it (the event `diagramImported`), and exported unedited from its view byte for byte.
// Each example of sysml/ is then rewritten with the text editor (`rewrittenSysml`: a layout, a doc,
// a multiplicity, a member) for the pilot implementation to read. It writes, to DRILLGRAM_SYSML_OUT,
// `read.tsv` (a row a file) and `rewritten/` (the rewritten examples, at their paths under sysml/);
// SysmlCheck.java judges them and prints the table. It fails only when it cannot run at all.

const FOLDERS = ['sysml', 'kerml', 'sysml.library']

function files(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.sysml') || name.endsWith('.kerml'))
    .map((name) => join(folder, name))
    .sort()
}

/** One line: no tabs or line ends in a cell of the table. */
function cell(text: string): string {
  return text.replace(/[\t\r\n]+/g, ' ').slice(0, 300)
}

/** Where two texts part: "line 12". */
function firstDifference(a: string, b: string): string {
  let at = 0
  while (at < a.length && a[at] === b[at]) at++
  return `printed back differs from line ${a.slice(0, at).split(/\r\n|\r|\n/).length}`
}

function problem(step: string, error: unknown): string {
  if (error instanceof SysmlSyntaxError) return `${step}: ${sysmlProblemText(error)}`
  return `${step}: ${error instanceof Error ? error.message : String(error)}`
}

it('reads, prints back and imports every file of the Release', () => {
  const corpus = process.env.DRILLGRAM_SYSML_CORPUS
  const out = process.env.DRILLGRAM_SYSML_OUT
  if (!corpus || !out) throw new Error('DRILLGRAM_SYSML_CORPUS and DRILLGRAM_SYSML_OUT name the folders: deploy/sysml-check/check runs this')
  const rows = ['file\tread\tidentical\timported\trewritten\tproblem']
  for (const folder of FOLDERS) {
    for (const path of files(join(corpus, folder))) {
      const file = relative(corpus, path)
      const text = readFileSync(path, 'utf8')
      const kerml = file.endsWith('.kerml')
      let read = false
      let identical = false
      let imported = kerml ? '-' : 'no'
      let rewritten = folder === 'sysml' ? 'no' : '-'
      let why = ''
      try {
        const document = parseSysml(text, { language: kerml ? 'kerml' : 'sysml' })
        read = true
        const printed = printSysml(document.root)
        identical = printed === text
        if (!identical) why = `print: ${firstDifference(text, printed)}`
      } catch (error) {
        why = problem('read', error)
      }
      if (read && !kerml) {
        try {
          // As the app imports a file (J140): one event, the places of the top on the view, the rest inside.
          const { diagram, places } = readSysmlDiagram(text)
          validateDiagram(diagram)
          const ws = emptyWorkspace()
          const view = ws.views[0]!.id
          const top = new Set(diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
          const pick = (onTop: boolean) => Object.fromEntries(Object.entries(places).filter(([id]) => top.has(id) === onTop))
          const into = applyEvent(ws, { type: 'diagramImported', view, diagram, places: pick(true), inside: pick(false) })
          if (into === ws) throw new Error('the import took nothing in')
          validateWorkspace(into)
          // And exported unedited from the view it came onto, as the app does (J141): the text, byte for byte.
          const back = sysmlFormat.serialize(sysmlDiagramOfView(into, view))
          if (back !== text) throw new Error(`exported unedited, ${firstDifference(text, back).replace('printed back', 'it')}`)
          imported = 'yes'
        } catch (error) {
          why ||= problem('import', error)
        }
      }
      if (imported === 'yes' && folder === 'sysml') {
        try {
          const target = join(out, 'rewritten', relative(join(corpus, folder), path))
          mkdirSync(dirname(target), { recursive: true })
          writeFileSync(target, rewrittenSysml(text))
          rewritten = 'yes'
        } catch (error) {
          why ||= problem('rewrite', error)
        }
      }
      rows.push([file, read ? 'yes' : 'no', identical ? 'yes' : 'no', imported, rewritten, cell(why)].join('\t'))
    }
  }
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'read.tsv'), rows.join('\n') + '\n')
})
