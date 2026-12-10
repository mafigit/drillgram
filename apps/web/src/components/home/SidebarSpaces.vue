<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { BoxesIcon, PlusIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useSpaces } from '../../composables/useSpaces'

// "Your spaces" in the sidebar of Home (J133), with a server: the first few by name, then "Show
// all", and "New space". Read anew whenever the sidebar shows: a space another member made or
// took one out of shows here.
const emit = defineEmits<{ new: [] }>()
const { spaces, read, load } = useSpaces()
onMounted(() => load().catch(() => {}))

/** The sidebar lists this many; "Show all" has every one. */
const FIRST = 5
const first = computed(() => spaces.value.slice(0, FIRST))
const linkClass =
  'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-ring/50 text-muted-foreground flex h-8 items-center gap-2.5 rounded-lg px-2 text-sm font-medium outline-none focus-visible:ring-3'
</script>

<template>
  <section aria-labelledby="your-spaces" class="flex min-h-0 flex-col gap-0.5">
    <div class="flex items-center justify-between gap-2 pr-0.5 pl-2">
      <h3 id="your-spaces" class="text-muted-foreground text-xs font-medium">Your spaces</h3>
      <Button variant="ghost" size="icon-sm" aria-label="New space" title="New space: a team’s workspaces under one name" @click="emit('new')">
        <PlusIcon aria-hidden="true" />
      </Button>
    </div>
    <ul v-if="first.length > 0" aria-label="Your spaces" class="flex flex-col gap-0.5 overflow-auto">
      <li v-for="space in first" :key="space.id">
        <RouterLink :to="`/spaces/${space.id}`" :class="linkClass" exact-active-class="bg-sidebar-accent !text-sidebar-accent-foreground">
          <BoxesIcon class="size-4 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ space.name }}</span>
        </RouterLink>
      </li>
    </ul>
    <p v-else-if="read" class="text-muted-foreground px-2 py-1 text-xs leading-snug">No spaces yet. A space puts a team’s workspaces under one name.</p>
    <RouterLink v-if="spaces.length > FIRST" to="/spaces" :title="`All ${spaces.length} spaces`" :class="linkClass" exact-active-class="bg-sidebar-accent !text-sidebar-accent-foreground">
      <span class="pl-6.5">Show all</span>
    </RouterLink>
  </section>
</template>
