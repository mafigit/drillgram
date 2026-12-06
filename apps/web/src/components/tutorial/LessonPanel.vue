<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { onKeyStroke, useElementSize, useEventListener, useWindowSize } from '@vueuse/core'
import {
  CheckIcon,
  ChevronDownIcon,
  LightbulbIcon,
  LoaderCircleIcon,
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
import type { Lesson } from '../../composables/useLesson'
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
 * room back (#57); at rest it shows the step and its checks, and a step with nothing to check (to
 * read, a quiz) its text and question too: there is nothing else to look at.
 */
const expanded = ref(false)
const whole = computed(() => !props.narrow || expanded.value)
const textShown = computed(() => whole.value || step.value?.kind === 'read' || step.value?.kind === 'quiz')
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

// The header: the module, cut short when its title is long, and the step's count, always whole (#57).
const whereModule = computed(() => `Module ${lesson.place.value.module + 1} · ${module.value?.title ?? ''}`)
const whereStep = computed(() => `Step ${lesson.place.value.index + 1} of ${module.value?.steps.length ?? 0}`)
/** The rail's words: the step of the module, and the checks passed. */
const brief = computed(() => {
  const at = lesson.place.value
  const steps = `${at.index + 1}/${module.value?.steps.length ?? 0}`
  const checks = lesson.checks.value
  return checks.length > 0 ? `${steps} · ${lesson.passed.value}/${checks.length}` : steps
})

const text = computed(() => {
  const now = step.value
  if (!now) return ''
  // A finger taps: a step without words of its own for touch gets them from its text (#57).
  return renderMarkdown(props.touch ? (now.touch ?? forTouch(now.text)) : now.text)
})
const remember = computed(() => (lesson.lastOfModule.value && module.value?.remember ? renderMarkdown(module.value.remember) : undefined))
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

const gateWords = computed(() => `${lesson.passed.value} of ${lesson.checks.value.length} done: continue anyway?`)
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
      <p class="rail-words text-muted-foreground font-mono text-xs tabular-nums">{{ brief }}</p>
      <span v-if="lesson.allPassed.value" class="bg-foreground text-background grid size-4 place-items-center rounded-full" aria-hidden="true">
        <CheckIcon class="size-3" stroke-width="3" />
      </span>
    </div>

    <template v-else-if="step && tutorial">
      <!-- On a phone, the handle that pulls the sheet up. -->
      <button
        v-if="narrow"
        type="button"
        class="flex h-5 w-full shrink-0 items-center justify-center"
        aria-label="Show the whole step"
        :aria-expanded="expanded"
        @click="pull"
      >
        <span class="bg-foreground/25 h-1 w-9 rounded-full" aria-hidden="true" />
      </button>

      <header class="flex shrink-0 items-center gap-1 px-2 pt-1" :class="narrow ? 'pb-0' : 'pt-2 pb-1'">
        <button
          type="button"
          class="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground flex min-w-0 flex-1 items-center gap-1 rounded-lg px-2 py-1.5 text-left text-xs font-medium outline-none focus-visible:ring-3"
          :aria-expanded="lesson.outline.value"
          title="The modules of the course"
          @click="lesson.outline.value = !lesson.outline.value"
        >
          <span class="truncate">{{ whereModule }}</span>
          <span class="shrink-0 whitespace-pre"> · </span>
          <span class="shrink-0 tabular-nums">{{ whereStep }}</span>
          <ChevronDownIcon class="size-3.5 shrink-0 transition-transform" :class="{ 'rotate-180': lesson.outline.value }" aria-hidden="true" />
        </button>
        <Button v-if="!narrow" variant="ghost" size="icon-sm" class="text-muted-foreground" aria-label="Fold the lesson" title="Fold the lesson: the map gets its width back" @click="lesson.fold(true)">
          <PanelLeftCloseIcon aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="icon-sm" class="text-muted-foreground" aria-label="Close the lesson" title="Close the lesson: Learn, in the workspace menu, opens it again" @click="lesson.close()">
          <XIcon aria-hidden="true" />
        </Button>
      </header>

      <!-- The outline: the modules with their done marks, and a jump to any of them. -->
      <div v-if="lesson.outline.value" class="border-b px-3 pb-3">
        <ul aria-label="Modules" class="flex flex-col">
          <li v-for="(one, at) in tutorial.modules" :key="one.id" class="flex items-center gap-2 py-1">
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
            <Button variant="ghost" size="xs" :aria-label="`Jump to ${one.title}`" @click="lesson.jumpTo.value = at">Jump</Button>
          </li>
        </ul>
        <div v-if="jumping" class="bg-muted mt-2 flex flex-col gap-2 rounded-xl p-3" role="group" aria-label="Jump to a module">
          <p class="leading-snug">{{ jumpWords }}</p>
          <div class="flex justify-end gap-2">
            <Button variant="ghost" size="sm" @click="lesson.jumpTo.value = undefined">Cancel</Button>
            <Button size="sm" @click="lesson.jump(lesson.jumpTo.value!)">Jump</Button>
          </div>
        </div>
      </div>

      <!-- The moment the course is finished (#57): said once, in ink, with what is next. -->
      <section v-if="lesson.ended.value" aria-labelledby="course-done" class="flex min-h-0 flex-1 flex-col items-start gap-3 overflow-y-auto px-4 pt-3 pb-4">
        <span class="course-done-mark bg-foreground text-background grid size-9 place-items-center rounded-full" aria-hidden="true">
          <CheckIcon class="size-5" stroke-width="3" />
        </span>
        <h3 id="course-done" class="text-base leading-tight font-semibold tracking-tight">Course done</h3>
        <p class="leading-relaxed">
          You finished "{{ tutorial.name }}".
          <span class="text-muted-foreground tabular-nums">{{ stepsDone }} of {{ allSteps.length }} steps done.</span>
        </p>
        <p class="text-muted-foreground leading-relaxed">
          {{ stepsLeft ? 'The outline marks the modules with steps left; jump to any of them to do it again.' : 'Every module is behind you. The outline still opens any of them, to look at it again.' }}
        </p>
      </section>

      <div v-else ref="body" class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-3">
        <h3 class="text-base leading-tight font-semibold tracking-tight">{{ step.title }}</h3>

        <p v-if="lesson.bookmark.value?.pairAgain && whole" class="bg-muted flex items-start gap-2 rounded-xl p-2.5 text-xs leading-snug">
          <span class="flex-1">The course has a workspace of its own, so your agent was left behind: pair it again here with "Connect agent".</span>
          <button type="button" class="font-medium underline underline-offset-2" @click="lesson.pairedAgain()">
            Got it
          </button>
        </p>

        <!-- eslint-disable-next-line vue/no-v-html -- lib/markdown.ts makes it safe -->
        <div v-show="textShown" v-copy-code class="lesson-text leading-relaxed" @click="onText" v-html="text" />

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
              <span v-if="!status.pass && status.why" class="text-muted-foreground block text-xs">{{ status.why }}</span>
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
          @answer="lesson.answerQuiz"
          @pick="lesson.picking.value = !lesson.picking.value"
        />

        <template v-if="whole">
          <ol v-if="lesson.hintsShown.value > 0" aria-label="Hints for this step" class="flex flex-col gap-1.5">
            <li v-for="(hint, at) in hints.slice(0, lesson.hintsShown.value)" :key="at" class="bg-muted flex items-start gap-2 rounded-xl px-2.5 py-2 text-xs leading-snug">
              <LightbulbIcon class="text-muted-foreground mt-px size-3.5 shrink-0" aria-hidden="true" />
              <!-- eslint-disable-next-line vue/no-v-html -- lib/markdown.ts makes it safe -->
              <span class="lesson-text" @click="onText" v-html="renderMarkdown(hint)" />
            </li>
          </ol>

          <div v-if="hints.length > lesson.hintsShown.value || step.showMe?.length || solvable" class="flex flex-wrap gap-1.5">
            <Button v-if="hints.length > lesson.hintsShown.value" variant="ghost" size="sm" @click="lesson.hintsShown.value++">
              <LightbulbIcon aria-hidden="true" />
              {{ lesson.hintsShown.value === 0 ? 'Hint' : 'Another hint' }}
            </Button>
            <Button v-if="step.showMe?.length" variant="ghost" size="sm" :aria-pressed="lesson.spot.value !== undefined" @click="lesson.showMe()">
              <ScanSearchIcon aria-hidden="true" />
              Show me
            </Button>
            <Button v-if="solvable" variant="ghost" size="sm" :aria-busy="lesson.solving.value" :disabled="lesson.solving.value" @click="lesson.solve()">
              <LoaderCircleIcon v-if="lesson.solving.value" class="animate-spin" aria-hidden="true" />
              <WandSparklesIcon v-else aria-hidden="true" />
              Do it for me
            </Button>
          </div>

          <section v-if="remember" aria-label="What to remember" class="rounded-xl border p-3">
            <h4 class="text-muted-foreground mb-1 text-xs font-medium">What to remember</h4>
            <!-- eslint-disable-next-line vue/no-v-html -- lib/markdown.ts makes it safe -->
            <div class="lesson-text leading-relaxed" v-html="remember" />
          </section>
        </template>
      </div>

      <footer class="flex shrink-0 flex-col gap-2 border-t px-3 py-2.5">
        <div v-if="lesson.ended.value" class="flex items-center justify-between gap-2">
          <Button variant="ghost" @click="lesson.review()">Review the course</Button>
          <Button @click="lesson.close()">Close</Button>
        </div>
        <div v-else-if="lesson.gate.value" class="flex flex-col gap-2" role="group" aria-label="Continue anyway?">
          <p class="leading-snug">{{ gateWords }}</p>
          <div class="flex justify-end gap-2">
            <Button variant="ghost" size="sm" @click="lesson.gate.value = false">Stay</Button>
            <Button size="sm" @click="lesson.last.value ? lesson.finish() : lesson.forward(true)">Continue anyway</Button>
          </div>
        </div>
        <div v-else-if="lesson.backAsked.value" class="flex flex-col gap-2" role="group" aria-label="Back to the module before">
          <p class="leading-snug">{{ backWords }}</p>
          <div class="flex justify-end gap-2">
            <Button variant="ghost" size="sm" @click="lesson.backAsked.value = false">Stay</Button>
            <Button size="sm" :aria-busy="lesson.starting.value !== undefined" :disabled="lesson.starting.value !== undefined" @click="lesson.goBack()">
              <LoaderCircleIcon v-if="lesson.starting.value !== undefined" class="animate-spin" aria-hidden="true" />
              Go back
            </Button>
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
