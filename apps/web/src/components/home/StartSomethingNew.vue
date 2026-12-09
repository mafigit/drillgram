<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { GraduationCapIcon, LoaderCircleIcon, PlusIcon, ShapesIcon } from '@lucide/vue'
import { EXAMPLES } from '@drillgram/model'
import type { Example } from '@drillgram/model'
import { showError } from '../../composables/useErrors'
import { starting, startCourse } from '../../composables/useLesson'
import { withLog } from '../../composables/useWorkspaces'
import { failureText } from '../../lib/api'
import { COURSES } from '../../tutorials/catalogue'
import type { CourseEntry } from '../../tutorials/catalogue'

// "Start something new" on Home (J131): a blank workspace, an example of the catalogue (J90) or
// a course of "Learn" (Tutorial 2/11), each in a workspace of its own, open in the editor at once.
const emit = defineEmits<{ blank: [] }>()
const router = useRouter()

/** The example whose workspace is being made. */
const making = ref<string>()

async function fromExample(example: Example) {
  if (making.value || starting.value) return
  making.value = example.id
  try {
    const event = { type: 'exampleLoaded' as const, example: example.id, edition: example.edition }
    const made = await withLog(example.name, [{ id: crypto.randomUUID(), type: 'change', at: new Date().toISOString(), event }])
    await router.push(`/w/${made.id}`)
  } catch (failure) {
    showError(`"${example.name}" could not be made. ${failureText(failure)}`)
  } finally {
    making.value = undefined
  }
}

function fromCourse(course: CourseEntry) {
  if (making.value || starting.value) return
  void startCourse(course, router)
}

const busy = () => making.value !== undefined || starting.value !== undefined
const tile =
  'bg-card hover:border-foreground/25 focus-visible:ring-ring/50 flex w-44 shrink-0 snap-start flex-col items-start gap-2 rounded-xl border p-3 text-left outline-none transition-colors focus-visible:ring-3 disabled:opacity-60'
</script>

<template>
  <section aria-labelledby="start-new" class="flex flex-col gap-2.5">
    <h3 id="start-new" class="text-sm font-semibold">Start something new</h3>
    <!-- One row that scrolls sideways where the page is narrow: the first ones are the most used. -->
    <div class="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1" :aria-busy="busy()">
      <button type="button" :class="tile" :disabled="busy()" @click="emit('blank')">
        <span class="bg-primary text-primary-foreground grid size-8 place-items-center rounded-lg" aria-hidden="true">
          <PlusIcon class="size-4" />
        </span>
        <span class="text-sm font-medium">Blank workspace</span>
        <span class="text-muted-foreground text-xs">Empty, to draw from scratch</span>
      </button>
      <button
        v-for="example in EXAMPLES"
        :key="example.id"
        type="button"
        :class="tile"
        :title="example.about"
        :disabled="busy()"
        :aria-busy="making === example.id"
        @click="fromExample(example)"
      >
        <span class="bg-muted text-muted-foreground grid size-8 place-items-center rounded-lg" aria-hidden="true">
          <LoaderCircleIcon v-if="making === example.id" class="size-4 animate-spin" />
          <ShapesIcon v-else class="size-4" />
        </span>
        <span class="text-sm font-medium">{{ example.name }}</span>
        <span class="text-muted-foreground text-xs">Example · {{ example.group }}</span>
      </button>
      <button
        v-for="course in COURSES"
        :key="course.id"
        type="button"
        :class="tile"
        :title="course.about"
        :disabled="busy() || !course.load"
        :aria-busy="starting === course.id"
        @click="fromCourse(course)"
      >
        <span class="bg-muted text-muted-foreground grid size-8 place-items-center rounded-lg" aria-hidden="true">
          <LoaderCircleIcon v-if="starting === course.id" class="size-4 animate-spin" />
          <GraduationCapIcon v-else class="size-4" />
        </span>
        <span class="text-sm font-medium">{{ course.name }}</span>
        <span class="text-muted-foreground text-xs">Course · about {{ course.minutes }} min</span>
      </button>
    </div>
  </section>
</template>
