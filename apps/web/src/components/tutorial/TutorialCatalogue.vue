<script setup lang="ts">
import { ref, watch } from 'vue'
import { ChevronDownIcon } from '@lucide/vue'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { renderMarkdown } from '@/lib/markdown'
import { useCourses } from '../../composables/useCourses'
import { COURSES } from '../../tutorials/catalogue'
import type { CourseEntry } from '../../tutorials/catalogue'
import CourseCard from './CourseCard.vue'

// The catalogue of courses (Tutorial 2/11), opened by "Courses": each course with what it
// teaches, Start or Resume, and its About card. A course opens in a workspace of its own. Its card
// is Home's (J166): both say the same of a course.
const props = defineProps<{
  open: boolean
  /** The course being started, while it is. */
  starting?: string
}>()
const emit = defineEmits<{ 'update:open': [open: boolean]; start: [course: CourseEntry]; resume: [course: CourseEntry, options: { review?: boolean }] }>()

const { complete, action } = useCourses()
const press = (course: CourseEntry) => (action(course) === 'Start' ? emit('start', course) : emit('resume', course, { review: complete(course) }))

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
        <DialogTitle>Courses</DialogTitle>
        <DialogDescription>Learn by doing, in the editor itself. A course opens in a workspace of its own: your diagrams stay as they are.</DialogDescription>
      </DialogHeader>
      <ul class="flex flex-col gap-2">
        <li v-for="course in COURSES" :key="course.id">
          <CourseCard :course="course" :level="3" :starting="starting" @open="press" @review="emit('resume', course, { review: true })">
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
          </CourseCard>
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
.about-card :deep(ul) {
  margin-top: 0.5rem;
  list-style: disc;
  padding-left: 1.25rem;
}
.about-card :deep(ol) {
  margin-top: 0.5rem;
  list-style: decimal;
  padding-left: 1.25rem;
}
.about-card :deep(a) {
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
