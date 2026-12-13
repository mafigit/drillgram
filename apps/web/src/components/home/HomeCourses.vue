<script setup lang="ts">
import { useRouter } from 'vue-router'
import { openCourse, starting } from '../../composables/useLesson'
import { COURSES } from '../../tutorials/catalogue'
import type { CourseEntry } from '../../tutorials/catalogue'
import CourseCard from '../tutorial/CourseCard.vue'

// "Courses" on Home (J159): a card each, apart from the things to start from, with how long it
// takes and, once started in this browser, how far the learner is. Its press goes on where the
// course was left: Start, Resume or Review. The catalogue's card is the same one (J166).
const router = useRouter()

function open(course: CourseEntry, review = false) {
  if (starting.value) return
  void openCourse(course, router, { review })
}
</script>

<template>
  <section aria-labelledby="courses" class="flex flex-col gap-2.5">
    <h3 id="courses" class="text-sm font-semibold">Courses</h3>
    <ul class="grid gap-3 sm:grid-cols-2" :aria-busy="starting !== undefined">
      <li v-for="course in COURSES" :key="course.id" class="flex">
        <CourseCard :course="course" :level="4" compact :starting="starting" @open="open(course)" @review="open(course, true)" />
      </li>
    </ul>
  </section>
</template>
