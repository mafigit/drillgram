<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { onKeyStroke, useElementSize, useEventListener, useWindowSize } from '@vueuse/core'
import {
  CheckIcon,
  ChevronDownIcon,
  LoaderCircleIcon,
  MessageCircleQuestionMarkIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  ScanSearchIcon,
  WandSparklesIcon,
  XIcon,
} from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { renderMarkdown } from '@/lib/markdown'
import { vCopyCode } from '@/lib/copyCode'
import { useSpotlight } from '../../composables/useSpotlight'
import { useCourses } from '../../composables/useCourses'
import { openCourse } from '../../composables/useLesson'
import type { Lesson } from '../../composables/useLesson'
import { courseAfter } from '../../tutorials/catalogue'
import { SHOW_ME } from '../../tutorials/anchors'
import { forTouch } from '../../tutorials/touch'
import LessonQuiz from './LessonQuiz.vue'

// The lesson of a tutorial (Tutorial 2/11, design brief on #48): a column beside the canvas, not
// over it, that folds to a slim rail; on a phone a sheet under the canvas that rests at the step
// and its checks and is pulled up for the whole step. The step comes first; the outline of the
// course opens from the header. A check that passes is an ink tick, no hue: colour belongs to the map.
const props = defineProps<{
  lesson: Lesson
  /** A phone: the sheet under the canvas. */
  narrow: boolean
  /** A finger: the steps' texts for touch. */
  touch: boolean
  /** What a box picked on the canvas is called. */
  nameOf: (object: string) => string
  /** A panel stands in the canvas's corner (the hints, the history, …). */
  panelOpen?: boolean
}>()

const lesson = props.lesson
const tutorial = lesson.tutorial
const step = lesson.step
const module = lesson.module

/**
 * On a phone: pulled up for the whole step. A new step lets it rest again, so the canvas gets its
 * room back (#57); at rest it shows the step, how its text begins, its checks and the help for it
 * (J163): the instruction and the help are never behind the handle. A step with nothing to check
 * (to read, a quiz) shows its whole text and question: there is nothing else to look at.
 */
const expanded = ref(false)
const whole = computed(() => !props.narrow || expanded.value)
const textCut = computed(() => !whole.value && step.value?.kind !== 'read' && step.value?.kind !== 'quiz')
watch(
  () => step.value?.id,
  () => (expanded.value = false),
)
// So does a panel opened in the canvas's corner: pulled up, the sheet leaves the canvas too little
// room, and the floating toolbar lay over the hints (#57).
watch(
  () => props.panelOpen,
  (open) => open && (expanded.value = false),
)

/** The sheet (a phone) or the column. */
const panel = ref<HTMLElement>()
/**
 * Pulled up, the sheet comes over the canvas: the canvas keeps the size it had with the sheet at
 * rest, and with it the cards, the key and the controls stay where they were. Squeezed into the
 * strip above it they lay over one another and over the tabs, the hints' button half under the
 * header, and the cards went under the toolbar (#62). A question to choose from rests so too, as
 * high as its options need: its text, its question and its options at once (#62); one answered on
 * the canvas (pick) leaves the canvas its room.
 */
const quizUp = computed(() => props.narrow && step.value?.kind === 'quiz' && step.value.quiz.type !== 'pick')
const over = computed(() => props.narrow && (expanded.value || quizUp.value))
const { height: windowHeight } = useWindowSize()
const { height: sheetHeight } = useElementSize(panel, undefined, { box: 'border-box' })
/** How high the sheet stands in the page, under the canvas: as it rested when it was pulled up. */
const restHeight = ref<number>()
function pull() {
  const sheet = panel.value
  if (!expanded.value && sheet) restHeight.value = sheet.getBoundingClientRect().height + (parseFloat(getComputedStyle(sheet).marginTop) || 0)
  expanded.value = !expanded.value
}
/**
 * Its height measured at once when it changes what it shows, before the page is drawn: measured a
 * frame later, the canvas under it shrank for that frame. Until the next measure comes.
 */
const heightNow = ref<number>()
watch(sheetHeight, () => (heightNow.value = undefined))
watch(
  () => [over.value, expanded.value, step.value?.id],
  () => (heightNow.value = panel.value?.getBoundingClientRect().height),
  { flush: 'post' },
)
const sheetStyle = computed(() => {
  if (!over.value) return undefined
  const height = heightNow.value ?? sheetHeight.value
  const resting = Math.min(height, windowHeight.value * 0.45)
  const flow = expanded.value ? (restHeight.value ?? resting) : resting
  return { marginTop: `${Math.min(0, flow - height)}px` }
})
// "Show me" lights a control on the canvas: the sheet lets it be seen whole first (#62).
watch(
  () => lesson.spot.value,
  (spot) => spot !== undefined && props.narrow && (expanded.value = false),
)
// A clue shows where the sheet rests, the newest in sight: pulled up, the sheet lay over the bar the
// clue names (J167).
const clues = ref<HTMLElement>()
watch(
  () => lesson.hintsShown.value,
  async (shown) => {
    if (shown === 0) return
    await nextTick()
    clues.value?.lastElementChild?.scrollIntoView({ block: 'nearest' })
  },
)
// A question resting high: its question and options in sight, the text above it a scroll away.
const body = ref<HTMLElement>()
watch(
  () => [step.value?.id, quizUp.value] as const,
  async ([, up]) => {
    if (!up) return
    await nextTick()
    requestAnimationFrame(() => {
      const [room, quiz] = [body.value, body.value?.querySelector('fieldset')]
      if (!room || !quiz) return
      const top = quiz.getBoundingClientRect().top - room.getBoundingClientRect().top + room.scrollTop
      room.scrollTop = Math.max(0, Math.min(top - 4, top + quiz.offsetHeight - room.clientHeight))
    })
  },
  { immediate: true },
)

// The header: where in the whole course and in the module, always whole, and the module's title
// on a line of its own under them (#57, J159).
const whereModule = computed(() => `Module ${lesson.place.value.module + 1} of ${tutorial.value?.modules.length ?? 0}`)
const whereStep = computed(() => `Step ${lesson.place.value.index + 1} of ${module.value?.steps.length ?? 0}`)
/** How far into the whole course the open step is, 0 to 100: the hairline under the header. */
/** The steps done of all, as the end says them ("1 of 7 steps done"), from the bookmark: no check runs for it. */
const progress = computed(() => {
  const all = new Set(tutorial.value?.modules.flatMap((one) => one.steps.map((step) => step.id)) ?? [])
  if (all.size === 0) return 0
  const finished = new Set(lesson.bookmark.value?.finished ?? [])
  return Math.round(([...all].filter((id) => finished.has(id)).length / all.size) * 100)
})
/** The rail's words: the step of the module, and the checks passed, said as what they are (J166). */
const brief = computed(() => {
  const at = lesson.place.value
  const steps = `Step ${at.index + 1} of ${module.value?.steps.length ?? 0}`
  const checks = lesson.checks.value
  return checks.length > 0 ? `${steps} · ${lesson.passed.value} of ${checks.length} checks` : steps
})

const text = computed(() => {
  const now = step.value
  if (!now) return ''
  // A finger taps: a step without words of its own for touch gets them from its text (#57).
  return renderMarkdown(props.touch ? (now.touch ?? forTouch(now.text)) : now.text)
})
/**
 * "What to remember", on the module's last step, once that step is behind the learner: a quiz
 * answered right, a step's checks passed (J159). Shown before, it gave a quiz's answer away.
 */
const remember = computed(() => {
  const now = step.value
  if (!lesson.lastOfModule.value || !module.value?.remember || !now) return undefined
  const earned = now.kind === 'quiz' ? (lesson.result.value?.right ?? false) : now.kind === 'read' || lesson.allPassed.value
  return earned ? renderMarkdown(module.value.remember) : undefined
})
/** An open check's reason, unless the open check above gave the same one (J159). */
const whyOf = (at: number) => {
  const checks = lesson.checks.value
  const why = checks[at]?.why
  if (!why || checks[at]!.pass) return undefined
  return checks.slice(0, at).some((one) => !one.pass && one.why === why) ? undefined : why
}
const hints = computed(() => (step.value?.hints ?? []).map((hint) => (props.touch ? forTouch(hint) : hint)))
const solvable = computed(() => step.value?.kind === 'do' || step.value?.kind === 'fix')

/** Next is the button to press: every check passes, the quiz is answered right, or there is nothing to do. */
const ready = computed(() => {
  const now = step.value
  if (!now) return false
  if (now.kind === 'quiz') return lesson.result.value?.right ?? false
  if (now.kind === 'read') return true
  return lesson.allPassed.value
})

/** A link "Show me" in the text: lights its control instead of going anywhere. */
function onText(event: MouseEvent) {
  const link = (event.target as Element).closest?.('a[href^="#show:"]')
  if (!link) return
  event.preventDefault()
  lesson.showMe(link.getAttribute('href')!.slice('#show:'.length))
}

// The light of "Show me": on its control until the learner does something elsewhere or presses Escape.
const { light } = useSpotlight({ target: () => (lesson.spot.value ? SHOW_ME[lesson.spot.value]?.target : undefined), active: () => lesson.spot.value !== undefined, anyShown: true })
useEventListener(
  window,
  'pointerdown',
  (event: PointerEvent) => {
    if (lesson.spot.value !== undefined && !panel.value?.contains(event.target as Node)) lesson.spot.value = undefined
  },
  { capture: true },
)
onKeyStroke('Escape', () => {
  if (lesson.spot.value !== undefined) lesson.spot.value = undefined
})

/** What Next asks first: a quiz as a step with checks does (J166). */
const gateWords = computed(() =>
  step.value?.kind === 'quiz' ? 'The question is not answered right yet: continue anyway?' : `${lesson.passed.value} of ${lesson.checks.value.length} done: continue anyway?`,
)
const jumping = computed(() => (lesson.jumpTo.value === undefined ? undefined : tutorial.value?.modules[lesson.jumpTo.value]))
/** What the jump asked about does, in words, before it is made: where, and what stays (#57). */
const jumpWords = computed(() => {
  const to = lesson.jumpTo.value
  const title = jumping.value?.title
  if (to === undefined || title === undefined) return ''
  const where = lesson.jumpPlace(to)
  if (where.kind === 'new') return `Jumping to "${title}" opens a new, empty workspace for it, "${where.name}". This workspace keeps its diagram.`
  if (where.kind === 'there' && where.own) return `Jumping to "${title}" opens your workspace "${where.name}" again, with your diagram as you left it.`
  if (where.kind === 'there') return `Jumping to "${title}" opens the course's workspace "${where.name}" and puts the start of that module there. "${where.here}" keeps your diagram.`
  if (where.own) return `Jumping to "${title}" replaces your own diagram here with the start of that module. One undo brings it back.`
  return `Jumping to "${title}" replaces the diagram with the start of that module. One undo brings it back.`
})

/** What Back from the first step of a part does, in words, before it goes to the part before's workspace (#62). */
const backWords = computed(() => {
  const to = lesson.place.value.module - 1
  const title = tutorial.value?.modules[to]?.title
  if (!lesson.backAsked.value || title === undefined) return ''
  const where = lesson.jumpPlace(to)
  if (where.kind === 'there' && where.own) return `Back opens your workspace "${where.name}" again, with your diagram as you left it.`
  if (where.kind === 'there') return `Back opens the course's workspace "${where.name}" as you left it, at the end of "${title}". "${where.here}" keeps your diagram.`
  if (where.kind === 'new') return `Back opens a new workspace "${where.name}" with the start of "${title}". This workspace keeps its diagram.`
  return ''
})

/** Finish: the course is done; with every check passed, else asked first, as Next is. */
const finishPressed = () => (ready.value ? lesson.finish() : (lesson.gate.value = true))
/** The steps done of the whole course, for the moment it is finished. */
const allSteps = computed(() => tutorial.value?.modules.flatMap((one) => one.steps) ?? [])
const stepsDone = computed(() => (lesson.ended.value ? allSteps.value.filter(lesson.done).length : 0))
const stepsLeft = computed(() => stepsDone.value < allSteps.value.length)
/** The steps still open at the end, by their place: the first few are offered there (J159). */
const OPEN_OFFERED = 3
const openSteps = computed(() => {
  const course = tutorial.value
  if (!course || !lesson.ended.value) return []
  return course.modules.flatMap((one, at) => one.steps.flatMap((each, index) => (lesson.done(each) ? [] : [{ step: each, place: { module: at, index } }])))
})
/** The course to go on with after this one, and what its press does. */
const router = useRouter()
const { action } = useCourses()
const nextCourse = computed(() => (lesson.entry.value ? courseAfter(lesson.entry.value.id) : undefined))

/** The outline in the course's parts, each with its modules; one part of all when it has none (J159). */
const parts = computed(() => {
  const modules = tutorial.value?.modules ?? []
  const named = lesson.entry.value?.parts ?? [{ title: '', from: 0 }]
  return named.map((part, at) => {
    const until = named[at + 1]?.from ?? modules.length
    return { title: part.title, modules: modules.slice(part.from, until).map((one, offset) => ({ one, at: part.from + offset })) }
  })
})
/** A part whose modules are all done is folded, unless the learner is in it; the learner unfolds it. */
const unfolded = ref<Record<string, boolean>>({})
const partOpen = (part: { title: string; modules: { at: number }[] }) =>
  unfolded.value[part.title] ?? (part.modules.some(({ at }) => at === lesson.place.value.module) || !part.modules.every(({ at }) => lesson.moduleDone(at)))
</script>

<template>
  <aside
    ref="panel"
    aria-label="Lesson"
    :aria-busy="lesson.loading.value"
    class="lesson bg-background text-foreground relative z-10 flex shrink-0 flex-col text-sm"
    :style="sheetStyle"
    :class="
      narrow
        ? ['border-t', over ? 'lesson-over z-30 max-h-[70dvh] rounded-t-2xl' : 'max-h-[45dvh]']
        : lesson.folded.value
          ? 'w-12 border-r'
          : 'w-88 border-r'
    "
  >
    <!-- Busy at once: the course is being opened. -->
    <div v-if="lesson.loading.value" class="text-muted-foreground flex items-center gap-2 p-4" role="status">
      <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
      Opening the course…
    </div>

    <!-- The rail: the step and the checks, the rest of the room is the map's. -->
    <div v-else-if="lesson.folded.value && !narrow" class="flex h-full flex-col items-center gap-3 py-2">
      <Button variant="ghost" size="icon" aria-label="Open the lesson" title="Open the lesson" @click="lesson.fold(false)">
        <PanelLeftOpenIcon aria-hidden="true" />
      </Button>
      <p class="rail-words text-muted-foreground text-xs tabular-nums" :title="brief">{{ brief }}</p>
      <span v-if="lesson.allPassed.value" class="bg-foreground text-background grid size-4 place-items-center rounded-full" aria-hidden="true">
        <CheckIcon class="size-3" stroke-width="3" />
      </span>
    </div>

    <template v-else-if="step && tutorial">
      <!-- On a phone, the handle that pulls the sheet up. -->
      <!-- 44 px high, with its words: a finger takes it, and an eye knows what it does (J163). -->
      <button
        v-if="narrow"
        type="button"
        class="text-muted-foreground flex h-11 w-full shrink-0 flex-col items-center justify-center gap-1 text-xs"
        :aria-expanded="expanded"
        @click="pull"
      >
        <span class="bg-foreground/25 h-1 w-9 rounded-full" aria-hidden="true" />
        <span class="flex items-center gap-1">{{ expanded ? 'Show less' : 'Show the whole step' }}<ChevronDownIcon class="size-3.5 transition-transform" :class="{ 'rotate-180': !expanded }" aria-hidden="true" /></span>
      </button>

      <header class="flex shrink-0 items-center gap-1 px-2 pt-1" :class="narrow ? 'pb-0' : 'pt-2 pb-1'">
        <button
          type="button"
          class="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground flex min-w-0 flex-1 items-center gap-1 rounded-lg px-2 py-1.5 text-left text-xs font-medium outline-none focus-visible:ring-3"
          :aria-expanded="lesson.outline.value"
          title="The modules of the course"
          @click="lesson.outline.value = !lesson.outline.value"
        >
          <!-- Read as one line, "Module 4 of 17 · Containers · Step 2 of 5"; seen as the counts over the title. -->
          <span class="where grid min-w-0 flex-1">
            <span class="where-module tabular-nums">{{ whereModule }}</span>
            <span class="sr-only"> · </span>
            <span class="where-title text-foreground truncate text-sm">{{ module?.title }}</span>
            <span class="where-dot whitespace-pre" aria-hidden="true"> · </span>
            <span class="where-step tabular-nums">{{ whereStep }}</span>
          </span>
          <ChevronDownIcon class="size-3.5 shrink-0 transition-transform" :class="{ 'rotate-180': lesson.outline.value }" aria-hidden="true" />
        </button>
        <Button v-if="!narrow" variant="ghost" size="icon-sm" class="text-muted-foreground" aria-label="Fold the lesson" title="Fold the lesson: the map gets its width back" @click="lesson.fold(true)">
          <PanelLeftCloseIcon aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="icon-sm" class="text-muted-foreground" aria-label="Close the lesson" title="Close the lesson: your place is kept, and Resume lesson in the top bar opens it again" @click="lesson.close()">
          <XIcon aria-hidden="true" />
        </Button>
      </header>
      <div
        role="progressbar"
        aria-label="Course progress"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="progress"
        class="bg-muted mx-4 mb-1 h-0.5 shrink-0 overflow-hidden rounded-full"
      >
        <div class="bg-foreground h-full transition-[width]" :style="{ width: `${progress}%` }" />
      </div>

      <!-- The outline: the modules with their done marks, and a jump to any of them. -->
      <div v-if="lesson.outline.value" class="border-b px-3 pb-3">
        <!-- In the course's parts; a part done is folded. The whole row is the way to its module. -->
        <div v-for="part in parts" :key="part.title" class="flex flex-col">
          <button
            v-if="part.title"
            type="button"
            class="text-muted-foreground hover:text-foreground flex items-center gap-1 pt-2 pb-1 text-left text-xs font-medium"
            :aria-expanded="partOpen(part)"
            @click="unfolded = { ...unfolded, [part.title]: !partOpen(part) }"
          >
            {{ part.title }}
            <ChevronDownIcon class="size-3.5 transition-transform" :class="{ 'rotate-180': partOpen(part) }" aria-hidden="true" />
          </button>
          <ul v-show="partOpen(part)" :aria-label="part.title ? `Modules: ${part.title}` : 'Modules'" class="flex flex-col">
            <li v-for="{ one, at } in part.modules" :key="one.id">
              <button
                type="button"
                class="hover:bg-muted focus-visible:ring-ring/50 aria-[current=step]:bg-muted flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left outline-none focus-visible:ring-3"
                :aria-label="`Jump to ${one.title}`"
                :aria-current="at === lesson.place.value.module ? 'step' : undefined"
                @click="lesson.jumpTo.value = at"
              >
                <span
                  class="grid size-4 shrink-0 place-items-center rounded-full"
                  :class="lesson.moduleDone(at) ? 'bg-foreground text-background' : 'border-foreground/30 border'"
                  aria-hidden="true"
                >
                  <CheckIcon v-if="lesson.moduleDone(at)" class="size-3" stroke-width="3" />
                </span>
                <span class="min-w-0 flex-1 truncate" :class="{ 'font-medium': at === lesson.place.value.module }">
                  <span class="text-muted-foreground tabular-nums">{{ at + 1 }}</span> {{ one.title }}
                  <span class="sr-only">{{ lesson.moduleDone(at) ? ', Done' : '' }}</span>
                </span>
                <span v-if="at === lesson.place.value.module" class="text-muted-foreground shrink-0 text-xs">You are here</span>
              </button>
            </li>
          </ul>
        </div>
        <div v-if="jumping" class="bg-muted mt-2 flex flex-col gap-2 rounded-xl p-3" role="group" aria-label="Jump to a module">
          <p class="leading-snug">{{ jumpWords }}</p>
          <div class="flex justify-end gap-2">
            <Button variant="ghost" size="sm" @click="lesson.jumpTo.value = undefined">Cancel</Button>
            <Button size="sm" @click="lesson.jump(lesson.jumpTo.value!)">Jump</Button>
          </div>
        </div>
      </div>

      <!-- The moment the course is finished (#57): said once, in ink, with what is next. -->
      <!-- Done only when every step is: with steps left, the end says so and leads to them (J159). -->
      <section v-if="lesson.ended.value" aria-labelledby="course-done" class="flex min-h-0 flex-1 flex-col items-start gap-3 overflow-y-auto px-4 pt-3 pb-4">
        <span v-if="!stepsLeft" class="course-done-mark bg-foreground text-background grid size-9 place-items-center rounded-full" aria-hidden="true">
          <CheckIcon class="size-5" stroke-width="3" />
        </span>
        <h2 id="course-done" class="text-base leading-tight font-semibold tracking-tight">{{ stepsLeft ? 'You reached the end' : 'Course done' }}</h2>
        <p class="leading-relaxed">
          {{ stepsLeft ? `You went through "${tutorial.name}".` : `You finished "${tutorial.name}".` }}
          <span class="text-muted-foreground tabular-nums">{{ stepsDone }} of {{ allSteps.length }} steps done.</span>
        </p>
        <template v-if="stepsLeft">
          <p class="leading-relaxed">{{ openSteps.length === 1 ? '1 step is still open:' : `${openSteps.length} steps are still open:` }}</p>
          <ul aria-label="Steps still open" class="flex w-full flex-col gap-1">
            <li v-for="{ step: open, place } in openSteps.slice(0, OPEN_OFFERED)" :key="open.id">
              <Button variant="outline" size="sm" class="w-full justify-start" :aria-label="`Open ${open.title}`" @click="lesson.openStep(place)">
                <span class="truncate">{{ open.title }}</span>
              </Button>
            </li>
          </ul>
          <p v-if="openSteps.length > OPEN_OFFERED" class="text-muted-foreground text-xs">{{ openSteps.length - OPEN_OFFERED }} more in the outline.</p>
        </template>
        <p v-else class="text-muted-foreground leading-relaxed">Every module is behind you. The outline still opens any of them, to look at it again.</p>
        <!-- One main button (J166): the next course, else looking back over this one. -->
        <div class="flex flex-wrap items-center gap-2 pt-1">
          <Button v-if="nextCourse" variant="default" size="sm" :aria-label="`${action(nextCourse)} ${nextCourse.name}`" @click="openCourse(nextCourse, router)">
            {{ action(nextCourse) }} {{ nextCourse.name }}
          </Button>
          <Button :variant="nextCourse ? 'ghost' : 'default'" size="sm" @click="lesson.review()">Review the course</Button>
          <Button variant="ghost" size="sm" as-child>
            <RouterLink to="/">Home</RouterLink>
          </Button>
        </div>
      </section>

      <div v-else ref="body" class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-3">
        <h2 class="text-base leading-tight font-semibold tracking-tight">{{ step.title }}</h2>

        <p v-if="lesson.bookmark.value?.pairAgain && whole" class="bg-muted flex items-start gap-2 rounded-xl p-2.5 text-xs leading-snug">
          <span class="flex-1">The course has a workspace of its own, so your agent was left behind: pair it again here with "Connect agent".</span>
          <button type="button" class="font-medium underline underline-offset-2" @click="lesson.pairedAgain()">
            Got it
          </button>
        </p>

        <!-- eslint-disable-next-line vue/no-v-html -- lib/markdown.ts makes it safe -->
        <div v-copy-code class="lesson-text leading-relaxed" :class="{ 'line-clamp-2': textCut }" @click="onText" v-html="text" />

        <ul v-if="lesson.checks.value.length > 0" aria-label="Checks" class="flex flex-col gap-2">
          <li v-for="status in lesson.checks.value" :key="status.id" class="flex items-start gap-2.5">
            <span class="relative mt-0.5 size-4 shrink-0" aria-hidden="true">
              <Transition name="tick">
                <span v-if="status.pass" class="bg-foreground text-background absolute inset-0 grid place-items-center rounded-full">
                  <CheckIcon class="size-3" stroke-width="3" />
                </span>
                <span v-else class="border-foreground/40 absolute inset-0 rounded-full border-[1.5px]" />
              </Transition>
            </span>
            <span class="min-w-0 leading-snug">
              <span class="sr-only">{{ status.pass ? 'Done:' : 'Not done:' }}</span>
              <span :class="{ 'text-muted-foreground': status.pass }">{{ status.says }}</span>
              <span v-if="whyOf(lesson.checks.value.indexOf(status))" class="text-muted-foreground block text-xs">{{ whyOf(lesson.checks.value.indexOf(status)) }}</span>
            </span>
          </li>
        </ul>

        <LessonQuiz
          v-if="step.kind === 'quiz'"
          :key="step.id"
          :quiz="step.quiz"
          :result="lesson.result.value"
          :kept="lesson.answer.value"
          :picking="lesson.picking.value"
          :name-of="nameOf"
          :touch="touch"
          @answer="lesson.answerQuiz"
          @pick="lesson.picking.value = !lesson.picking.value"
        />

        <!-- A clue of the lesson, not a hint: the canvas's hints are notation rules (J159). At rest too
             on a phone (J167): the sheet stays down, and the bar a clue names in sight. -->
        <ol v-if="lesson.hintsShown.value > 0" ref="clues" aria-label="Clues for this step" class="flex flex-col gap-1.5">
          <li v-for="(hint, at) in hints.slice(0, lesson.hintsShown.value)" :key="at" class="bg-muted flex items-start gap-2 rounded-xl px-2.5 py-2 text-xs leading-snug">
            <MessageCircleQuestionMarkIcon class="text-muted-foreground mt-px size-3.5 shrink-0" aria-hidden="true" />
            <!-- eslint-disable-next-line vue/no-v-html -- lib/markdown.ts makes it safe -->
            <span class="lesson-text" @click="onText" v-html="renderMarkdown(hint)" />
          </li>
        </ol>

        <!-- The help for the step, at rest too on a phone (J163); dimmed once every check is done
             (J166): nothing is left to help with, and "Do it for me" still says its work ended. -->
        <div
          v-if="hints.length > lesson.hintsShown.value || step.showMe?.length || solvable"
          class="-ml-2.5 flex flex-wrap gap-1"
          :title="lesson.allPassed.value ? 'Every check is done: no help needed' : undefined"
        >
            <Button v-if="hints.length > lesson.hintsShown.value" variant="ghost" size="sm" :disabled="lesson.allPassed.value" @click="lesson.hintsShown.value++">
              <MessageCircleQuestionMarkIcon aria-hidden="true" />
              {{ lesson.hintsShown.value === 0 ? 'Clue' : 'Another clue' }}
            </Button>
            <Button v-if="step.showMe?.length" variant="ghost" size="sm" :disabled="lesson.allPassed.value" :aria-pressed="lesson.spot.value !== undefined" @click="lesson.showMe()">
              <ScanSearchIcon aria-hidden="true" />
              Show me
            </Button>
            <Button v-if="solvable" variant="ghost" size="sm" :aria-busy="lesson.solving.value" :disabled="lesson.solving.value || lesson.allPassed.value" @click="lesson.solve()">
              <LoaderCircleIcon v-if="lesson.solving.value" class="animate-spin" aria-hidden="true" />
              <WandSparklesIcon v-else aria-hidden="true" />
              Do it for me
            </Button>
        </div>

        <section v-if="!textCut && remember" aria-label="What to remember" class="rounded-xl border p-3">
          <h3 class="text-muted-foreground mb-1 text-xs font-medium">What to remember</h3>
          <!-- eslint-disable-next-line vue/no-v-html -- lib/markdown.ts makes it safe -->
          <div class="lesson-text leading-relaxed" v-html="remember" />
        </section>
      </div>

      <!-- At the end its buttons are the end's own, and the header closes the lesson (J166). -->
      <footer v-if="!lesson.ended.value" class="flex shrink-0 flex-col gap-2 border-t px-3 py-2.5">
        <div v-if="lesson.gate.value" class="flex flex-col gap-2" role="group" aria-label="Continue anyway?">
          <p class="leading-snug">{{ gateWords }}</p>
          <div class="flex justify-end gap-2">
            <!-- Staying is the way the lesson suggests; going on anyway is the quiet one (J159). -->
            <Button variant="ghost" size="sm" @click="lesson.last.value ? lesson.finish() : lesson.forward(true)">Continue anyway</Button>
            <Button variant="default" size="sm" @click="lesson.gate.value = false">Stay</Button>
          </div>
        </div>
        <div v-else-if="lesson.backAsked.value" class="flex flex-col gap-2" role="group" aria-label="Back to the module before">
          <p class="leading-snug">{{ backWords }}</p>
          <!-- Staying is the way the lesson suggests, as at Next's question (J166). -->
          <div class="flex justify-end gap-2">
            <Button variant="ghost" size="sm" :aria-busy="lesson.starting.value !== undefined" :disabled="lesson.starting.value !== undefined" @click="lesson.goBack()">
              <LoaderCircleIcon v-if="lesson.starting.value !== undefined" class="animate-spin" aria-hidden="true" />
              Go back
            </Button>
            <Button variant="default" size="sm" @click="lesson.backAsked.value = false">Stay</Button>
          </div>
        </div>
        <div v-else class="flex items-center justify-between gap-2">
          <Button variant="ghost" :disabled="lesson.first.value" @click="lesson.back()">Back</Button>
          <Button v-if="lesson.last.value" :variant="ready ? 'default' : 'outline'" @click="finishPressed">Finish</Button>
          <Button v-else :variant="ready ? 'default' : 'outline'" @click="lesson.forward(ready)">Next</Button>
        </div>
      </footer>
    </template>

    <Teleport to="body">
      <div v-if="light" data-testid="lesson-spotlight" class="lesson-light pointer-events-none fixed z-40 rounded-xl" :style="light" />
    </Teleport>
  </aside>
</template>

<style scoped>
/* Over the canvas, the sheet floats over the map, as every tool over it does. */
.lesson-over {
  box-shadow: 0 -10px 28px -14px color-mix(in oklch, var(--foreground) 35%, transparent);
}

.where {
  grid-template-columns: auto auto 1fr;
}
.where-module {
  grid-area: 1 / 1;
}
.where-dot {
  grid-area: 1 / 2;
}
.where-step {
  grid-area: 1 / 3;
}
.where-title {
  grid-area: 2 / 1 / 3 / 4;
}

.rail-words {
  writing-mode: vertical-rl;
  transform: rotate(180deg);
}

.lesson-text :deep(p + p),
.lesson-text :deep(ul),
.lesson-text :deep(ol) {
  margin-top: 0.5rem;
}
.lesson-text :deep(ul) {
  list-style: disc;
  padding-left: 1.25rem;
}
.lesson-text :deep(ol) {
  list-style: decimal;
  padding-left: 1.25rem;
}
.lesson-text :deep(strong) {
  font-weight: 600;
}
.lesson-text :deep(a) {
  text-decoration: underline;
  text-decoration-color: color-mix(in oklch, currentColor 40%, transparent);
  text-underline-offset: 3px;
}
.lesson-text :deep(a:hover) {
  text-decoration-color: currentColor;
}
.lesson-text :deep(code) {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.85em;
}

/* The frame of "Show me", and around it the dark that makes the rest of the page step back. */
.lesson-light {
  box-shadow:
    0 0 0 2px var(--primary),
    0 0 0 200vmax rgb(0 0 0 / 0.18);
}

/* The focal moment: a check that passes fills its ring with ink, with a short pop. */
.tick-enter-active {
  animation: tick-pop 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.tick-leave-active {
  transition: opacity 120ms ease;
}
.tick-leave-to {
  opacity: 0;
}
@keyframes tick-pop {
  0% {
    transform: scale(0.4);
    opacity: 0;
  }
  60% {
    transform: scale(1.15);
    opacity: 1;
  }
  100% {
    transform: scale(1);
  }
}
/* The course done: the same ink tick, once, a little slower: the end of a long way. */
.course-done-mark {
  animation: tick-pop 420ms cubic-bezier(0.22, 1, 0.36, 1);
}
@media (prefers-reduced-motion: reduce) {
  .tick-enter-active,
  .course-done-mark {
    animation: none;
  }
  .tick-leave-active {
    transition: none;
  }
}
</style>
