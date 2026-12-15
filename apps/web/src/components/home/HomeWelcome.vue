<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { CompassIcon, LoaderCircleIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { showError } from '../../composables/useErrors'
import { openCourse, starting } from '../../composables/useLesson'
import { useWorkspaces } from '../../composables/useWorkspaces'
import { failureText } from '../../lib/api'
import { markTourSeen, tourSeen } from '../../tour/seen'
import { courseNamed } from '../../tutorials/catalogue'

// A first visit's welcome on Home (J160): what to do first, the tour and the short course, until
// the tour was seen in this browser or the welcome put away ("Not now"), which the browser keeps.
// The tagline is the sidebar's; the welcome does not say it again (J166).
const router = useRouter()
const { first, create } = useWorkspaces()
const KEY = 'drillgram.home.welcome'

function putAway(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'away'
  } catch {
    return false
  }
}
const shown = ref(!tourSeen() && !putAway())
/** "Not now" holds for the tour too (J166): it would start by itself over the next empty workspace. */
function notNow() {
  shown.value = false
  try {
    window.localStorage.setItem(KEY, 'away')
    markTourSeen()
  } catch {
    // A browser that keeps nothing welcomes again on the next visit.
  }
}

/** The tour starts by itself in a workspace of a browser that has not seen it (J63): the one opened last, or a new one. */
const going = ref(false)
async function tour() {
  if (going.value) return
  going.value = true
  try {
    const to = first() ?? (await create('My workspace'))
    await router.push(`/w/${to.id}`)
  } catch (failure) {
    showError(`The tour could not start. ${failureText(failure)}`)
  } finally {
    going.value = false
  }
}
/** The short course: three minutes, not the C4 model's hours (J166). */
const course = courseNamed('fixture')
</script>

<template>
  <section v-if="shown" aria-label="Welcome" class="bg-card relative flex flex-col gap-3 rounded-xl border p-4 pr-12">
    <div class="flex flex-col gap-1">
      <p class="text-base font-semibold tracking-tight text-balance">New here? Start with a short look around.</p>
      <p class="text-muted-foreground text-sm leading-snug text-pretty">The tour shows a box that holds a diagram of its own in five steps. A course teaches by doing, in a workspace of its own.</p>
    </div>
    <div class="flex flex-wrap gap-2">
      <Button size="sm" class="pointer-coarse:h-11" :aria-busy="going" :disabled="going" @click="tour">
        <LoaderCircleIcon v-if="going" class="animate-spin" aria-hidden="true" />
        <CompassIcon v-else aria-hidden="true" />
        Take the tour
      </Button>
      <Button
        v-if="course?.load"
        variant="outline"
        size="sm"
        class="pointer-coarse:h-11"
        :title="`Start the course ${course.name}`"
        :aria-busy="starting === course.id"
        :disabled="starting !== undefined"
        @click="openCourse(course, router)"
      >
        <!-- How long it takes, not its name: "Start How courses work" read as a sentence gone wrong (J177). -->
        <LoaderCircleIcon v-if="starting === course.id" class="animate-spin" aria-hidden="true" />
        Start the {{ course.minutes }}-minute course
      </Button>
    </div>
    <Button variant="ghost" size="icon-sm" class="text-muted-foreground absolute top-2 right-2 pointer-coarse:size-11" aria-label="Not now" title="Not now: the welcome and the tour stay away. More, in the editor, takes the tour" @click="notNow">
      <XIcon aria-hidden="true" />
    </Button>
  </section>
</template>
