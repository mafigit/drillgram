<script setup lang="ts">
import { LoaderCircleIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import type { Lesson } from '../../composables/useLesson'
import { LESSON_COLUMN } from '../../tutorials/bookmark'

// Where the lesson of a tutorial is (LessonPanel.vue, which comes with the course): beside the canvas, on a phone under
// it. Busy at once while the course is being opened; where it did not come, the way to try again, and to go on without.
defineProps<{
  lesson: Lesson
  narrow: boolean
  touch: boolean
  nameOf: (object: string) => string
  panelOpen?: boolean
}>()
</script>

<template>
  <component :is="lesson.panel.value" v-if="lesson.panel.value && !lesson.loading.value && !lesson.failed.value" v-bind="$props" />
  <aside
    v-else
    :aria-label="LESSON_COLUMN.lesson"
    :aria-busy="lesson.loading.value"
    class="bg-background text-foreground relative z-10 flex shrink-0 flex-col text-sm"
    :class="narrow ? 'max-h-[45dvh] border-t' : lesson.folded.value && lesson.loading.value ? 'w-12 border-r' : 'w-88 border-r'"
  >
    <div v-if="lesson.loading.value" class="text-muted-foreground flex items-center gap-2 p-4" role="status">
      <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
      Opening the course…
    </div>
    <div v-else class="flex flex-col items-start gap-3 p-4">
      <div class="flex w-full items-start gap-2">
        <p class="flex-1 leading-snug">The course did not load. Your place in it is kept.</p>
        <Button variant="ghost" size="icon-sm" class="text-muted-foreground" :aria-label="LESSON_COLUMN.close.says" :title="LESSON_COLUMN.close.about" @click="lesson.close()">
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      <Button variant="outline" size="sm" @click="lesson.retry()">Try again</Button>
    </div>
  </aside>
</template>
