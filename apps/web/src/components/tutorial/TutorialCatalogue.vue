<script setup lang="ts">
import { ref, watch } from 'vue'
import { CheckIcon, ChevronDownIcon, LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { renderMarkdown } from '@/lib/markdown'
import { useWorkspaces } from '../../composables/useWorkspaces'
import { bookmarkOf } from '../../tutorials/bookmark'
import { COURSES } from '../../tutorials/catalogue'
import type { CourseEntry } from '../../tutorials/catalogue'

// The catalogue of tutorials (Tutorial 2/11), opened by "Learn": each course with what it
// teaches, Start or Resume, and its About card. A course opens in a workspace of its own.
const props = defineProps<{
  open: boolean
  /** The course being started, while it is. */
  starting?: string
}>()
const emit = defineEmits<{ 'update:open': [open: boolean]; start: [course: CourseEntry]; resume: [course: CourseEntry, options: { review?: boolean }] }>()

const { workspaces } = useWorkspaces()
/**
 * A course started in this browser whose workspace is still there, or one whose workspace (named
 * after it) was made in another: it is resumed, not started a second time (#57).
 */
const resumable = (course: CourseEntry) => {
  const kept = bookmarkOf(course.id)
  return workspaces.value.some((known) => (kept !== undefined && known.id === kept.workspace) || (known.name === course.name && known.role === 'owner'))
}
/** A course finished once in this browser: the card says so (#57, #64). */
const finished = (course: CourseEntry) => resumable(course) && bookmarkOf(course.id)?.done === true
/** Finished, and every step still done: it is offered to review. A jump back since forgot steps: to resume, and to review (#64). */
const complete = (course: CourseEntry) => finished(course) && bookmarkOf(course.id)?.complete !== false
/** What the course's button does. */
const action = (course: CourseEntry) => (complete(course) ? 'Review' : resumable(course) ? 'Resume' : 'Start')
const length = (minutes: number) => (minutes < 60 ? `About ${minutes} minutes` : `About ${Math.round(minutes / 60)} hours, over several sittings`)

/** The About cards shown, by course, as HTML once loaded. */
const cards = ref<Record<string, string | undefined>>({})
const shown = ref<string>()
async function about(course: CourseEntry) {
  shown.value = shown.value === course.id ? undefined : course.id
  if (shown.value && course.card && cards.value[course.id] === undefined) cards.value = { ...cards.value, [course.id]: renderMarkdown(await course.card()) }
}
watch(
  () => props.open,
  (open) => open || (shown.value = undefined),
)
</script>

<template>
  <Dialog :open="open" @update:open="(now: boolean) => !starting && emit('update:open', now)">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-xl" :aria-busy="starting !== undefined">
      <DialogHeader>
        <DialogTitle>Tutorials</DialogTitle>
        <DialogDescription>Learn by doing, in the editor itself. A course opens in a workspace of its own: your diagrams stay as they are.</DialogDescription>
      </DialogHeader>
      <ul class="flex flex-col gap-2">
        <li v-for="course in COURSES" :key="course.id">
          <article :aria-labelledby="`course-${course.id}`" class="flex flex-col gap-2 rounded-xl border p-3">
            <div class="flex items-start gap-3">
              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <h3 :id="`course-${course.id}`" class="font-medium">{{ course.name }}</h3>
                <p class="text-muted-foreground flex items-center gap-1.5 text-xs">
                  {{ length(course.minutes) }}
                  <template v-if="finished(course)">
                    <span aria-hidden="true">·</span>
                    <span class="text-foreground inline-flex items-center gap-1 font-medium"><CheckIcon class="size-3.5" stroke-width="2.5" aria-hidden="true" />{{ complete(course) ? 'Course done' : 'Finished' }}</span>
                  </template>
                </p>
              </div>
              <!-- Finished once, steps left since: Review stays beside Resume (#64). -->
              <Button
                v-if="course.load && finished(course) && !complete(course)"
                variant="ghost"
                size="sm"
                :aria-label="`Review ${course.name}`"
                :disabled="starting !== undefined"
                @click="emit('resume', course, { review: true })"
              >
                Review
              </Button>
              <Button
                v-if="course.load"
                :variant="action(course) === 'Resume' ? 'default' : 'outline'"
                size="sm"
                :aria-label="`${action(course)} ${course.name}`"
                :aria-busy="starting === course.id"
                :disabled="starting !== undefined"
                @click="action(course) === 'Start' ? emit('start', course) : emit('resume', course, { review: complete(course) })"
              >
                <LoaderCircleIcon v-if="starting === course.id" class="animate-spin" aria-hidden="true" />
                {{ action(course) }}
              </Button>
              <p v-else class="text-muted-foreground shrink-0 text-xs">Being written</p>
            </div>
            <p class="leading-snug">{{ course.about }}</p>
            <template v-if="course.card">
              <button
                type="button"
                class="text-muted-foreground hover:text-foreground flex items-center gap-1 self-start text-xs font-medium"
                :aria-label="`About ${course.name}`"
                :aria-expanded="shown === course.id"
                @click="about(course)"
              >
                About this course
                <ChevronDownIcon class="size-3.5 transition-transform" :class="{ 'rotate-180': shown === course.id }" aria-hidden="true" />
              </button>
              <!-- eslint-disable-next-line vue/no-v-html -- lib/markdown.ts makes it safe -->
              <div v-if="shown === course.id && cards[course.id]" class="about-card bg-muted rounded-lg p-3 text-sm leading-relaxed" v-html="cards[course.id]" />
            </template>
          </article>
        </li>
      </ul>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
/* The card's own heading: the course's name is above it. */
.about-card :deep(h1) {
  display: none;
}
.about-card :deep(p + p) {
  margin-top: 0.5rem;
}
.about-card :deep(a) {
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
