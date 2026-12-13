<script setup lang="ts">
import { CheckIcon, GraduationCapIcon, LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useCourses } from '../../composables/useCourses'
import { courseLength } from '../../tutorials/catalogue'
import type { CourseEntry } from '../../tutorials/catalogue'

// A course's card (J166): on Home and in the catalogue the same, so that both say the same of it.
// Its name, what it teaches, how long it takes or how far the learner is (the steps done of all,
// with a hairline of ink), and its press: Start, Resume or Review. Finished once with steps left
// since, Review stays beside Resume (#64). The catalogue adds the About card below (the slot).
const props = defineProps<{
  course: CourseEntry
  /** The heading's level: 4 under Home's section, 3 under the catalogue's title. */
  level: 3 | 4
  /** The course being started or opened, while it is: every press waits for it. */
  starting?: string
  /** Home's: what it teaches in two lines at most. */
  compact?: boolean
}>()
const emit = defineEmits<{ open: [course: CourseEntry]; review: [course: CourseEntry] }>()
const { action, complete, finished, where } = useCourses()
const id = `course-card-${props.compact ? 'home' : 'catalogue'}-${props.course.id}`
</script>

<template>
  <article :aria-labelledby="id" class="bg-card flex min-w-0 flex-1 flex-col gap-2 rounded-xl border p-3">
    <div class="flex items-start gap-3">
      <span class="bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded-lg" aria-hidden="true">
        <GraduationCapIcon class="size-4" />
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <component :is="`h${level}`" :id="id" class="text-sm font-medium">{{ course.name }}</component>
        <p class="text-muted-foreground text-xs leading-snug text-pretty" :class="{ 'line-clamp-2': compact }">{{ course.about }}</p>
        <p class="text-muted-foreground flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums">
          <template v-if="complete(course)">
            <CheckIcon class="text-foreground size-3.5" stroke-width="2.5" aria-hidden="true" />
            <span class="text-foreground font-medium">Course done</span>
          </template>
          <template v-else-if="where(course)">
            <template v-if="finished(course)">
              <CheckIcon class="text-foreground size-3.5" stroke-width="2.5" aria-hidden="true" />
              <span class="text-foreground font-medium">Finished</span>
              <span aria-hidden="true">·</span>
            </template>
            {{ where(course)!.said }}
          </template>
          <template v-else>{{ courseLength(course.minutes) }}</template>
        </p>
        <!-- How far in: a hairline of ink, as the lesson's own. -->
        <div
          v-if="where(course) && !complete(course)"
          role="progressbar"
          :aria-label="`Progress in ${course.name}`"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="Math.round(where(course)!.progress * 100)"
          class="bg-muted mt-0.5 h-0.5 overflow-hidden rounded-full"
        >
          <div class="bg-foreground h-full" :style="{ width: `${Math.round(where(course)!.progress * 100)}%` }" />
        </div>
      </div>
      <div v-if="course.load" class="flex shrink-0 items-center gap-1">
        <Button
          v-if="finished(course) && !complete(course)"
          variant="ghost"
          size="sm"
          class="pointer-coarse:h-11"
          :aria-label="`Review ${course.name}`"
          :disabled="starting !== undefined"
          @click="emit('review', course)"
        >
          Review
        </Button>
        <Button
          :variant="action(course) === 'Resume' ? 'default' : 'outline'"
          size="sm"
          class="pointer-coarse:h-11"
          :aria-label="`${action(course)} ${course.name}`"
          :aria-busy="starting === course.id"
          :disabled="starting !== undefined"
          @click="emit('open', course)"
        >
          <LoaderCircleIcon v-if="starting === course.id" class="animate-spin" aria-hidden="true" />
          {{ action(course) }}
        </Button>
      </div>
      <p v-else class="text-muted-foreground shrink-0 text-xs">Being written</p>
    </div>
    <slot />
  </article>
</template>
