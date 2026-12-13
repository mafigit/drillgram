<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { CompassIcon, LoaderCircleIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { showError } from '../../composables/useErrors'
import { openCourse, starting } from '../../composables/useLesson'
import { useWorkspaces } from '../../composables/useWorkspaces'
import { failureText } from '../../lib/api'
import { tourSeen } from '../../tour/seen'
import { courseNamed } from '../../tutorials/catalogue'

// A first visit's welcome on Home (J160): what the app is, the tour and the C4 course, until the
// tour was seen in this browser or the welcome put away ("Not now"), which the browser keeps.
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
function notNow() {
  shown.value = false
  try {
    window.localStorage.setItem(KEY, 'away')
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
const c4 = courseNamed('c4')
</script>

<template>
  <section v-if="shown" aria-label="Welcome" class="bg-card relative flex flex-col gap-3 rounded-xl border p-4 pr-12">
    <div class="flex flex-col gap-1">
      <p class="text-base font-semibold tracking-tight">Architecture diagrams you can drill into.</p>
      <p class="text-muted-foreground text-sm leading-snug">A box holds a diagram of its own: open it to see what is inside, and go back out the way you came.</p>
    </div>
    <div class="flex flex-wrap gap-2">
      <Button size="sm" :aria-busy="going" :disabled="going" @click="tour">
        <LoaderCircleIcon v-if="going" class="animate-spin" aria-hidden="true" />
        <CompassIcon v-else aria-hidden="true" />
        Take the tour
      </Button>
      <Button
        v-if="c4?.load"
        variant="outline"
        size="sm"
        :aria-label="`Start ${c4.name}`"
        :aria-busy="starting === c4.id"
        :disabled="starting !== undefined"
        @click="openCourse(c4, router)"
      >
        <LoaderCircleIcon v-if="starting === c4.id" class="animate-spin" aria-hidden="true" />
        Start {{ c4.name }}
      </Button>
    </div>
    <Button variant="ghost" size="icon-sm" class="text-muted-foreground absolute top-2 right-2" aria-label="Not now" title="Not now: the welcome goes, and stays away" @click="notNow">
      <XIcon aria-hidden="true" />
    </Button>
  </section>
</template>
