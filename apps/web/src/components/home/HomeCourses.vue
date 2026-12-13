<script setup lang="ts">
import { useRouter } from 'vue-router'
import { CheckIcon, GraduationCapIcon, LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useCourses } from '../../composables/useCourses'
import { openCourse, starting } from '../../composables/useLesson'
import { COURSES, courseLength } from '../../tutorials/catalogue'
import type { CourseEntry } from '../../tutorials/catalogue'

// "Courses" on Home (J159): a card each, apart from the things to start from, with how long it
// takes and, once started in this browser, where the learner is. Its press goes on where the
// course was left: Start, Resume or Review, as in the catalogue.
const router = useRouter()
const { action, complete, where } = useCourses()

function press(course: CourseEntry) {
  if (starting.value) return
  void openCourse(course, router)
}
</script>

<template>
  <section aria-labelledby="courses" class="flex flex-col gap-2.5">
    <h3 id="courses" class="text-sm font-semibold">Courses</h3>
    <ul class="grid gap-3 sm:grid-cols-2" :aria-busy="starting !== undefined">
      <li v-for="course in COURSES" :key="course.id" class="flex">
        <article :aria-labelledby="`home-course-${course.id}`" class="bg-card flex min-w-0 flex-1 items-start gap-3 rounded-xl border p-3">
          <span class="bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded-lg" aria-hidden="true">
            <GraduationCapIcon class="size-4" />
          </span>
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <h4 :id="`home-course-${course.id}`" class="text-sm font-medium">{{ course.name }}</h4>
            <p class="text-muted-foreground line-clamp-2 text-xs leading-snug">{{ course.about }}</p>
            <p class="text-muted-foreground flex items-center gap-1.5 text-xs tabular-nums">
              <template v-if="complete(course)">
                <CheckIcon class="text-foreground size-3.5" stroke-width="2.5" aria-hidden="true" />
                <span class="text-foreground font-medium">Course done</span>
              </template>
              <template v-else-if="where(course)">{{ where(course)!.said }}</template>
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
          <Button
            v-if="course.load"
            :variant="action(course) === 'Resume' ? 'default' : 'outline'"
            size="sm"
            class="shrink-0"
            :aria-label="`${action(course)} ${course.name}`"
            :aria-busy="starting === course.id"
            :disabled="starting !== undefined"
            @click="press(course)"
          >
            <LoaderCircleIcon v-if="starting === course.id" class="animate-spin" aria-hidden="true" />
            {{ action(course) }}
          </Button>
          <p v-else class="text-muted-foreground shrink-0 text-xs">Being written</p>
        </article>
      </li>
    </ul>
  </section>
</template>
