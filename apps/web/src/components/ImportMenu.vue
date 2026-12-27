<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue'
import { CombineIcon, ContainerIcon, ExternalLinkIcon, FileCodeIcon, FolderUpIcon, LibraryBigIcon, FileTextIcon, FileUpIcon, LoaderCircleIcon, NetworkIcon, PenToolIcon, StickyNoteIcon } from '@lucide/vue'
import type { MenuEntry } from '../lib/menuEntry'
import { otherFormats } from '../lib/formatsArriving'
import { FORMAT_NAMES } from '../lib/formatNames'
import { IMPORT_FORMATS } from '../lib/importFormats'
import type { ImportFormat } from '../lib/importFormats'
import { loadXmiReader } from '../lib/lazyModel'
import { PartNotLoaded, part, tryAgain } from '../lib/partArriving'
import { drawioFileText } from '../lib/drawioImport'
import { EXAMPLES_ENTRY, GATHER_ENTRY } from '../session/bringMenus'
import type { Diagram, TextRead } from '@drillgram/model'
import type { SysmlFile } from '@drillgram/model/sysml-text'
import { chosenSysmlFiles, pathOf, sysmlFilesPicked } from '../lib/sysmlImport'
import { pastedTooLongToShow, saidOfFile, tooLongToShow } from '../lib/openedFile'
import type { OpenedFile } from '../lib/openedFile'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { vFocus } from '../lib/focus'

// Import: a diagram written as text (Mermaid's C4 diagram, or D2 as the export writes it) or a
// drawing (Excalidraw), pasted or opened from a file, goes onto the open diagram. The editor places it (`bring`), which may take
// a moment: the button spins meanwhile (docs/agents/design.md). Its entries stand in the File menu
// (FileMenu.vue, `entries`); its dialogs are here, open after the menu closes. What reads the formats is
// no part of the page: it comes as the menu opens (lib/otherFormats.ts), and a press waits for it.
const props = defineProps<{
  /** Put the diagram on the open one; throws with a reason in words when it does not fit. */
  bring: (diagram: Diagram) => Promise<void>
  /** Read XMI and put it on the open one (J114); answers with what was read and left out, in words. */
  bringXmi?: (text: string) => Promise<string>
  /** Read an Excalidraw drawing off the main thread and put it on the open one (J180); answers with what came and was left out, in words. */
  bringExcalidraw?: (text: string) => Promise<string>
  /** Read PlantUML off the main thread and put it on the open one (J187); answers with what came and was left out, in words. */
  bringPlantUml?: (text: string) => Promise<string>
  /** Read a draw.io diagram off the main thread and put it on the open one (J182); answers with what came and was left out, in words. */
  bringDrawio?: (text: string) => Promise<string>
  /** Read SysML v2 text, or a folder's files as one model (J150), and put it on the open one (J141), off the main thread; answers with the lines left out, in words; throws with its line and column (and file) where it does not read. */
  bringSysml?: (text: string | readonly SysmlFile[]) => Promise<readonly string[]>
  disabled?: boolean
  /** "From other workspaces" (J99) is offered: on the Overview, with workspaces to read. */
  gather?: boolean
}>()
/** The catalogue of examples (J90), or the dialog that gathers a landscape (J99), was asked for: the editor opens it. */
const emit = defineEmits<{ examples: []; gather: [] }>()

const { d2: d2Format, plantuml: PLANTUML_FORMAT, compose: composeFormat, excalidraw: excalidrawFormat, drawio: drawioFormat, xmi: xmiFormat, sysml: SYSML_FORMAT } = FORMAT_NAMES
/** What each format shows beside its name. */
const ICONS: Record<ImportFormat['id'], typeof FileCodeIcon> = {
  mermaid: FileCodeIcon,
  d2: FileTextIcon,
  plantuml: FileCodeIcon,
  compose: ContainerIcon,
  excalidraw: PenToolIcon,
  drawio: NetworkIcon,
  xmi: FileCodeIcon,
  sysml: FileCodeIcon,
}

const chosen = ref<ImportFormat>()
const text = ref('')
/** A file or a text pasted that is too long for the field (J197): named in its place, with its size. */
const opened = shallowRef<OpenedFile>()
/** SysML v2 files chosen together, or a folder's (J150), read as one model in place of the text. */
const sysmlFiles = ref<SysmlFile[]>()
/** While the files chosen are read: the control that chose them spins. */
const choosing = ref(false)
const isSysml = computed(() => chosen.value?.id === SYSML_FORMAT.id)
const problem = ref<string>()
/** The problem is a part of the app that did not come: what "Try again" at the field does. */
const missing = shallowRef<{ failure: PartNotLoaded; again: () => void }>()
/** Says at the field why something did not work; `again`: what was asked for, where a part of the app did not come. */
function fail(error: unknown, again: () => void) {
  const said = error instanceof Error ? error.message : String(error)
  problem.value = chosen.value && opened.value ? saidOfFile(opened.value.name, said) : said
  missing.value = error instanceof PartNotLoaded ? { failure: error, again } : undefined
}
/** Still what the field says: what is typed or chosen next takes the words away, and the button with them. */
const canTryAgain = computed(() => missing.value !== undefined && missing.value.failure.message === problem.value)
const working = ref(false)
/** What an import of XMI (J114) or of a drawing (J180) read and left out, or the lines a SysML v2 text named in vain (J141): said in a dialog of its own once it is in. */
const report = ref<{ from: string; text: string }>()

const entry = (item: ImportFormat): MenuEntry => ({ key: item.id, icon: ICONS[item.id], label: item.name, hint: item.hint, group: item.group, dialog: true, select: () => start(item) })
/**
 * "Import" in the File menu, in groups of a kind (J162): text, the examples and workspaces, and
 * other tools; XMI and SysML v2 last: C4 and free drawing come first, UML and SysML are chosen on
 * purpose (J117). A workspace file (J64) is opened in the workspace menu alone (J178): it becomes a
 * workspace of its own, it brings nothing into this one.
 */
const entries = computed<MenuEntry[]>(() => [
  ...IMPORT_FORMATS.filter((item) => item.group === 'Text').map(entry),
  { key: 'examples', icon: LibraryBigIcon, ...EXAMPLES_ENTRY, dialog: true, select: () => emit('examples') },
  ...(props.gather ? [{ key: 'gather', icon: CombineIcon, ...GATHER_ENTRY, dialog: true, select: () => emit('gather') }] : []),
  { key: 'miro', icon: StickyNoteIcon, label: 'Miro', hint: 'Copied items, or a board', group: 'From other tools', dialog: true, select: () => startMiro() },
  ...IMPORT_FORMATS.filter((item) => item.group === 'From other tools' && (item.id !== SYSML_FORMAT.id || props.bringSysml)).map(entry),
])
defineExpose({ entries })

function start(item: ImportFormat) {
  chosen.value = item
  text.value = ''
  toText()
}

/** Back to the field, with what was typed there before a file was named in its place. */
function toText() {
  opened.value = undefined
  sysmlFiles.value = undefined
  problem.value = undefined
}

/** The text of a file goes into the field; one too long for it stays beside it, and the dialog names the file (J197). */
function take(file: File, read: string) {
  sysmlFiles.value = undefined
  opened.value = tooLongToShow(file, read)
  if (!opened.value) text.value = read
}

/** A long text pasted is named as a file is (J197), where it is all the field would hold; put into other text it goes where the cursor is. */
function pasteText(event: ClipboardEvent) {
  const { selectionStart, selectionEnd, value } = event.target as HTMLTextAreaElement
  if (selectionEnd - selectionStart < value.length) return
  const long = pastedTooLongToShow(event.clipboardData?.getData('text/plain') ?? '')
  if (!long) return
  event.preventDefault()
  problem.value = undefined
  opened.value = long
}

function openFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) return readFile(file)
}
async function readFile(file: File) {
  problem.value = undefined
  choosing.value = true
  try {
    // draw.io (J182): a .drawio.png is read as bytes, the diagram it carries is its text.
    take(file, await (chosen.value?.id === drawioFormat.id ? drawioFileText(file) : file.text()))
  } catch (error) {
    fail(error, () => void readFile(file))
  } finally {
    choosing.value = false
  }
}

/**
 * SysML v2 files picked together, or a folder chosen (J150): its `.sysml` files, and those of the
 * folders in it, are read as one model and listed. One file picked alone goes into the text, as
 * any format's.
 */
async function openSysmlFiles(event: Event, folder: boolean) {
  const input = event.target as HTMLInputElement
  const picked = [...(input.files ?? [])]
  input.value = ''
  if (picked.length === 0 || choosing.value) return
  problem.value = undefined
  choosing.value = true
  try {
    const found = sysmlFilesPicked(picked.map(pathOf), folder)
    if ('field' in found) {
      const file = picked[found.field]!
      take(file, await file.text())
      return
    }
    if ('refused' in found) {
      problem.value = found.refused
      return
    }
    sysmlFiles.value = await chosenSysmlFiles(picked)
    opened.value = undefined
  } catch (error) {
    problem.value = `Drillgram could not read the files: ${error instanceof Error ? error.message : String(error)}`
  } finally {
    choosing.value = false
  }
}

// Miro (J67): items copied on a board and pasted here, a board exported as a vector PDF, or a whole
// board read by the browser through Miro's REST API with the user's token. The token is used for
// this import only: it is kept nowhere, not even in this dialog once it closes.
const miro = ref(false)
/** What was pasted or opened, to bring: a PDF's with what its reading left out, said once it is in (J185). */
const pasted = ref<{ diagram: Diagram; summary: string; read?: TextRead }>()
const board = ref('')
const token = ref('')
const byLink = ref(false)
/** While a PDF is read: pdf.js does the parsing in a worker of its own. */
const reading = ref(false)

function startMiro() {
  miro.value = true
  pasted.value = undefined
  board.value = ''
  token.value = ''
  byLink.value = false
  problem.value = undefined
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const summary = (diagram: Diagram, from: string) =>
  `${count(diagram.elements.length, 'box', 'boxes')} and ${count(diagram.relationships.length, 'connection', 'connections')} from ${from}`

/** A paste brings what Miro put on the clipboard as HTML; the field itself stays empty. */
function pasteFromMiro(event: ClipboardEvent) {
  event.preventDefault()
  if (reading.value) return
  // Read now: once this event is over the clipboard is closed.
  return readMiroItems(event.clipboardData?.getData('text/html') ?? '')
}
async function readMiroItems(html: string) {
  problem.value = undefined
  pasted.value = undefined
  reading.value = true
  try {
    const { miroPastedDiagram } = await otherFormats()
    const diagram = miroPastedDiagram(html)
    pasted.value = { diagram, summary: summary(diagram, 'Miro') }
  } catch (error) {
    fail(error, () => void readMiroItems(html))
  } finally {
    reading.value = false
  }
}

/** What reads a PDF comes when one is opened: pdf.js is large. */
const pdfReader = part(() => import('../lib/pdfDrawing'))

/** A board exported from Miro as a vector PDF (Board, Export, "Export as image", "Vector PDF"). */
function openPdf(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file && !reading.value) return readPdf(file)
}
async function readPdf(file: File) {
  problem.value = undefined
  pasted.value = undefined
  reading.value = true
  try {
    const [{ readPdfDrawings }, { miroPdfRead }] = await Promise.all([pdfReader(), otherFormats()])
    const read = miroPdfRead(await readPdfDrawings(await file.arrayBuffer()))
    const { diagram } = read
    if (diagram.elements.length === 0) throw new Error('Drillgram found no boxes in this PDF. Export the board from Miro as a vector PDF.')
    pasted.value = { diagram, summary: summary(diagram, file.name), read }
  } catch (error) {
    fail(error instanceof Error && error.name !== 'InvalidPDFException' ? error : 'This file is no PDF Drillgram can read. Export the board from Miro as a vector PDF.', () => void readPdf(file))
  } finally {
    reading.value = false
  }
}

const canBringBoard = computed(() => pasted.value !== undefined || (board.value.trim() !== '' && token.value.trim() !== ''))

async function bringBoard() {
  if (working.value || !canBringBoard.value) return
  problem.value = undefined
  working.value = true
  try {
    const { readMiroBoard, textReportText } = await otherFormats()
    const read = pasted.value?.read
    await props.bring(pasted.value?.diagram ?? (await readMiroBoard(board.value, token.value)))
    if (read) {
      working.value = false
      await nextTick()
      report.value = { from: 'Miro', text: textReportText(read) }
    }
    miro.value = false
    token.value = ''
  } catch (error) {
    fail(error, () => void bringBoard())
  } finally {
    working.value = false
  }
}

/** The field of the text, for the cursor where the text does not read. */
const field = ref<InstanceType<typeof Textarea>>()

/** The cursor at the line and column an error names ("Line 3, column 19"), in the field, which takes it. */
async function caretAt(said: string) {
  const at = /line (\d+), column (\d+)/i.exec(said)
  await nextTick()
  const area = field.value?.$el as HTMLTextAreaElement | undefined
  if (!area || !at) return area?.focus()
  const lines = text.value.split('\n')
  const line = Math.min(Number(at[1]), lines.length) - 1
  const offset = lines.slice(0, line).reduce((sum, row) => sum + row.length + 1, 0) + Math.min(Number(at[2]) - 1, lines[line]!.length)
  area.focus()
  area.setSelectionRange(offset, offset)
}

async function bring() {
  const item = chosen.value
  if (!item || working.value) return
  problem.value = undefined
  // The press shows at once, whatever has still to come.
  working.value = true
  let formats: Awaited<ReturnType<typeof otherFormats>>
  try {
    formats = await otherFormats()
  } catch (error) {
    fail(error, () => void bring())
    return
  } finally {
    working.value = false
  }
  const { isSysmlText, loadD2Reader, readAs, readDiagramText, sysmlRefused, textReportText } = formats
  const file = opened.value
  const given = file?.text ?? text.value
  // What the text is may be another format than the one chosen: that one's import has it (lib/pastedKind.ts).
  const as = readAs(item.id, given)
  // SysML v2 (J141), chosen or pasted where another format was: read off the main thread. Where it
  // does not read, what is wrong stands at the field with its line and column, as any format's
  // (docs/agents/design.md): the dialog stays open with the text in it, the cursor on that line,
  // so a slip is mended where it is (J153). Nothing comes in.
  if (props.bringSysml && as === SYSML_FORMAT.id) {
    working.value = true
    const files = sysmlFiles.value
    try {
      const leftOut = await props.bringSysml(files ?? given)
      if (leftOut.length > 0) {
        working.value = false
        await nextTick()
        report.value = { from: SYSML_FORMAT.name, text: leftOut.join('\n') }
      }
      chosen.value = undefined
    } catch (error) {
      if (error instanceof PartNotLoaded) return fail(error, () => void bring())
      const said = error instanceof Error ? error.message : String(error)
      // Words that start no SysML at all get plain words, not the parser's, what it expected where (J175).
      // What is to be mended is the file where there is no text of it here (J150, J197).
      problem.value = sysmlRefused(file ? saidOfFile(file.name, said) : said, files || (file && !file.pasted && isSysmlText(given)) ? undefined : given)
      if (!files && !file) await caretAt(said)
    } finally {
      working.value = false
    }
    return
  }
  // PlantUML (J187), chosen or pasted where another format was: read off the main thread.
  if (props.bringPlantUml && as === PLANTUML_FORMAT.id) {
    working.value = true
    try {
      const said = await props.bringPlantUml(given)
      working.value = false
      await nextTick()
      report.value = { from: PLANTUML_FORMAT.name, text: said }
      chosen.value = undefined
    } catch (error) {
      fail(error, () => void bring())
    } finally {
      working.value = false
    }
    return
  }
  // A draw.io diagram (J182), chosen or pasted where another format was: read off the main thread.
  if (props.bringDrawio && as === drawioFormat.id) {
    working.value = true
    try {
      const said = await props.bringDrawio(given)
      working.value = false
      await nextTick()
      report.value = { from: drawioFormat.name, text: said }
      chosen.value = undefined
    } catch (error) {
      fail(error, () => void bring())
    } finally {
      working.value = false
    }
    return
  }
  // An Excalidraw drawing (J180), chosen or pasted where another format was: read off the main thread.
  if (props.bringExcalidraw && as === excalidrawFormat.id) {
    working.value = true
    try {
      const said = await props.bringExcalidraw(given)
      // The button says the work is done before the dialog closes over it.
      working.value = false
      await nextTick()
      report.value = { from: excalidrawFormat.name, text: said }
      chosen.value = undefined
    } catch (error) {
      fail(error, () => void bring())
    } finally {
      working.value = false
    }
    return
  }
  if (item.id === xmiFormat.id && props.bringXmi) {
    working.value = true
    try {
      report.value = { from: 'XMI', text: await props.bringXmi(given) }
      chosen.value = undefined
    } catch (error) {
      fail(error, () => void bring())
    } finally {
      working.value = false
    }
    return
  }
  let read: { read: TextRead; from: string }
  working.value = true
  try {
    // XMI read here, not in the editor's worker: its reader comes when it is needed (J72).
    if (item.id === xmiFormat.id) await loadXmiReader()
    // D2 written anywhere (J185): its reader comes when it is needed, as XMI's.
    if (item.id === d2Format.id) await loadD2Reader()
    read = readDiagramText(item.id, given)
  } catch (error) {
    fail(error, () => void bring())
    working.value = false
    return
  }
  try {
    await props.bring(read.read.diagram)
    // A text of another tool says what came and what was left out, as a drawing does (J185); a
    // Compose file brings its services and says nothing.
    if (item.id !== composeFormat.id) {
      working.value = false
      await nextTick()
      report.value = { from: read.from, text: textReportText(read.read) }
    }
    chosen.value = undefined
  } catch (error) {
    fail(error, () => void bring())
  } finally {
    working.value = false
  }
}
</script>

<template>
  <Dialog :open="chosen !== undefined" @update:open="(open: boolean) => !open && !working && (chosen = undefined)">
    <DialogContent v-if="chosen" class="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Import {{ chosen.name }}</DialogTitle>
        <DialogDescription>
          <!-- SysML v2 is a model, said so (J175): its views are drawn from it. -->
          Paste the {{ isSysml ? 'model' : 'diagram' }} or open a file. It is added to the open diagram, beside what is there; Undo takes it back.
        </DialogDescription>
      </DialogHeader>
      <!-- The box grows with its text up to half the window, then the text scrolls in it: the
           button under it stays on screen however long the diagram is. -->
      <form class="grid gap-3" @submit.prevent="bring">
        <!-- A folder's files (J150), listed in place of the text and read as one model; or a file whose text
             is too long for the field (J197), which holds the page up while it lays the text out. -->
        <div v-if="sysmlFiles || opened" class="grid gap-2 text-sm">
          <p v-if="sysmlFiles" class="text-muted-foreground">
            {{ sysmlFiles.length === 1 ? 'This file is read' : `These ${sysmlFiles.length} files are read as one model` }}, in this order:
          </p>
          <p v-else class="text-muted-foreground">{{ opened?.pasted ? 'This text is read whole. It' : 'This file is read whole. Its text' }} is too long to show here:</p>
          <ul :aria-label="sysmlFiles ? 'SysML files' : opened?.pasted ? 'Text' : 'File'" class="max-h-[40vh] overflow-y-auto rounded-md border px-3 py-2 font-mono text-xs">
            <template v-if="sysmlFiles">
              <li v-for="file in sysmlFiles" :key="file.name" class="py-0.5">{{ file.name }}</li>
            </template>
            <li v-else-if="opened" class="flex justify-between gap-4 py-0.5">
              <span class="min-w-0 break-all">{{ opened.name }}</span> <span class="text-muted-foreground shrink-0">{{ opened.size }}</span>
            </li>
          </ul>
          <button type="button" class="text-muted-foreground hover:text-foreground justify-self-start underline" @click="toText">Paste text instead</button>
        </div>
        <Textarea
          v-else
          ref="field"
          v-model="text"
          v-focus
          :aria-label="chosen.name"
          :placeholder="chosen.example"
          rows="12"
          class="max-h-[50vh] overflow-y-auto font-mono text-xs"
          :aria-invalid="problem !== undefined"
          @input="problem = undefined"
          @paste="pasteText"
        />
        <p v-if="problem" role="alert" class="text-destructive text-sm">{{ problem }}</p>
        <Button v-if="canTryAgain" type="button" variant="outline" size="sm" class="justify-self-start" @click="tryAgain(missing!.failure, missing!.again)">Try again</Button>
        <DialogFooter class="items-center sm:justify-between">
          <!-- SysML v2 (J150): a model is often a folder of files, which are read together. -->
          <div v-if="isSysml" class="flex flex-wrap items-center gap-4" :aria-busy="choosing">
            <label class="text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-2 text-sm">
              <LoaderCircleIcon v-if="choosing" class="size-4 animate-spin" aria-hidden="true" />
              <FileUpIcon v-else class="size-4" aria-hidden="true" />
              Open files
              <input type="file" class="sr-only" multiple :accept="chosen.accept.join(',')" :disabled="choosing || working" @change="openSysmlFiles($event, false)" />
            </label>
            <label class="text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-2 text-sm">
              <LoaderCircleIcon v-if="choosing" class="size-4 animate-spin" aria-hidden="true" />
              <FolderUpIcon v-else class="size-4" aria-hidden="true" />
              Open a folder
              <input type="file" class="sr-only" webkitdirectory :disabled="choosing || working" @change="openSysmlFiles($event, true)" />
            </label>
          </div>
          <label v-else class="text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-2 text-sm">
            <LoaderCircleIcon v-if="choosing" class="size-4 animate-spin" aria-hidden="true" />
            <FileUpIcon v-else class="size-4" aria-hidden="true" />
            Open a file
            <input type="file" class="sr-only" :accept="chosen.accept.join(',')" :disabled="choosing" @change="openFile" />
          </label>
          <Button
            type="submit"
            :disabled="(sysmlFiles === undefined && opened === undefined && text.trim() === '') || working || choosing"
            :class="{ 'disabled:opacity-100': working }"
            :aria-busy="working"
          >
            <LoaderCircleIcon v-if="working" class="animate-spin" aria-hidden="true" />
            {{ isSysml ? 'Import model' : 'Import diagram' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>

  <!-- What an import of XMI (J114), a drawing (J180) or a text (J185) read and left out: the boxes are on the diagram behind it. -->
  <Dialog :open="report !== undefined" @update:open="(open: boolean) => !open && (report = undefined)">
    <DialogContent v-if="report !== undefined" class="sm:max-w-md" :show-close-button="false">
      <DialogHeader>
        <DialogTitle>Imported from {{ report.from }}</DialogTitle>
        <DialogDescription class="whitespace-pre-line">{{ report.text }}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button type="button" @click="report = undefined">Close</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <Dialog :open="miro" @update:open="(open: boolean) => !open && !working && ((miro = false), (token = ''))">
    <DialogContent v-if="miro" class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Import from Miro</DialogTitle>
        <DialogDescription>
          Frames become boxes with what stands in them inside, sticky notes, shapes, texts and cards become boxes, connectors
          connections. It is added to the open diagram; Undo takes it back.
        </DialogDescription>
      </DialogHeader>
      <form class="grid gap-3" @submit.prevent="bringBoard">
        <Textarea
          v-focus
          aria-label="Miro items"
          :model-value="pasted?.summary ?? ''"
          readonly
          rows="3"
          placeholder="Select items on a Miro board, copy them (Cmd or Ctrl and C) and paste them here."
          class="resize-none"
          :aria-invalid="problem !== undefined && !byLink"
          :aria-busy="reading"
          @paste="pasteFromMiro"
        />
        <label class="text-muted-foreground hover:text-foreground flex cursor-pointer items-center gap-2 text-sm">
          <LoaderCircleIcon v-if="reading" class="size-4 animate-spin" aria-hidden="true" />
          <FileUpIcon v-else class="size-4" aria-hidden="true" />
          Or open a board exported as a vector PDF
          <input type="file" class="sr-only" accept=".pdf,application/pdf" aria-label="Vector PDF" :disabled="reading" @change="openPdf" />
        </label>
        <p class="text-muted-foreground -mt-2 ml-6 text-xs">In Miro: Board, Export, Export as image, Vector PDF. Frame titles are not in it.</p>
        <details class="text-sm" :open="byLink" @toggle="byLink = ($event.target as HTMLDetailsElement).open">
          <summary class="text-muted-foreground hover:text-foreground cursor-pointer">Or read a whole board, with an access token</summary>
          <!-- Drawn once opened: then the link takes the cursor, as the first field of a form does. -->
          <div v-if="byLink" class="mt-3 grid gap-3">
            <label class="flex flex-col gap-1.5 text-sm font-medium">
              Board link
              <Input
                v-model="board"
                v-focus
                inputmode="url"
                placeholder="https://miro.com/app/board/…"
                autocomplete="off"
                class="h-9"
                :aria-invalid="problem !== undefined && byLink"
                @input="(problem = undefined), (pasted = undefined)"
              />
            </label>
            <label class="flex flex-col gap-1.5 text-sm font-medium">
              Access token
              <Input
                v-model="token"
                type="password"
                autocomplete="off"
                class="h-9"
                :aria-invalid="problem !== undefined && byLink"
                @input="(problem = undefined), (pasted = undefined)"
              />
            </label>
            <div class="text-muted-foreground">
              <p>A token is made in Miro once, where Miro lets you make apps:</p>
              <ol class="mt-1 ml-5 flex list-decimal flex-col gap-1">
                <li>
                  Open
                  <a class="text-foreground underline" href="https://miro.com/app/settings/user-profile/apps" target="_blank" rel="noopener noreferrer">
                    Your apps</a
                  >
                  and create a new app.
                </li>
                <li>Allow it <code>boards:read</code> only.</li>
                <li>Install it to the team of the board and copy the access token it shows.</li>
              </ol>
              <p class="mt-1">
                The browser asks Miro itself; Drillgram keeps the token nowhere.
                <a
                  class="text-foreground inline-flex items-center gap-1 underline"
                  href="https://developers.miro.com/docs/rest-api-build-your-first-hello-world-app"
                  target="_blank"
                  rel="noopener noreferrer"
                  >Miro's guide<ExternalLinkIcon class="size-3" aria-hidden="true"
                /></a>
              </p>
            </div>
          </div>
        </details>
        <p v-if="problem" role="alert" class="text-destructive text-sm">{{ problem }}</p>
        <Button v-if="canTryAgain" type="button" variant="outline" size="sm" class="justify-self-start" @click="tryAgain(missing!.failure, missing!.again)">Try again</Button>
        <DialogFooter>
          <Button
            type="submit"
            :disabled="!canBringBoard || working || reading"
            :class="{ 'disabled:opacity-100': working }"
            :aria-busy="working"
          >
            <LoaderCircleIcon v-if="working" class="animate-spin" aria-hidden="true" />
            Import from Miro
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
