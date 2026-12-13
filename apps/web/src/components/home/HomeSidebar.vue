<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { HouseIcon, InfoIcon, LibraryBigIcon, LoaderCircleIcon, PlusIcon, SearchIcon, StarIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import AboutSite from '../AboutSite.vue'
import AccountMenu from '../AccountMenu.vue'
import SidebarSpaces from './SidebarSpaces.vue'
import { makeBlank, making } from '../../composables/useBlankWorkspace'
import { starting } from '../../composables/useLesson'
import { useSession } from '../../composables/useSession'
import { browserOnly } from '../../lib/api'

// The sidebar of Home (J132): the app's name, a new workspace, the sections, and at its foot the
// account, or without a server what the top bar's "About this site" says. With a server, "Your
// spaces" (J133) under the sections. Beside the page; on a phone behind "Menu" (HomePage.vue).
// "New workspace" does what "Blank workspace" does (J165): "Untitled", open at once.
const emit = defineEmits<{ newSpace: [] }>()
const router = useRouter()
const { user } = useSession()
const logo = `${import.meta.env.BASE_URL}logo.svg`
const about = ref(false)

const SECTIONS = [
  { to: '/', name: 'Home', icon: HouseIcon },
  { to: '/favourites', name: 'Favourites', icon: StarIcon },
  { to: '/browse', name: 'Browse', icon: LibraryBigIcon },
  { to: '/search', name: 'Search', icon: SearchIcon },
] as const
</script>

<template>
  <div class="bg-sidebar text-sidebar-foreground flex h-full w-60 flex-col gap-4 border-r p-3">
    <div class="flex flex-col gap-0.5 px-1.5 pt-1">
      <div class="flex items-center gap-2">
        <img :src="logo" alt="" class="size-6 rounded-md" />
        <h1 class="text-sm font-semibold tracking-tight">Drillgram</h1>
      </div>
      <!-- What the app is, in its own words (J160). -->
      <!-- Balanced: no word alone on its second line (J164). -->
      <p class="text-muted-foreground text-xs leading-snug text-balance">Architecture diagrams you can drill into.</p>
    </div>
    <Button
      class="justify-start"
      :aria-busy="making === 'blank'"
      :disabled="making !== undefined || starting !== undefined"
      @click="makeBlank(router)"
    >
      <LoaderCircleIcon v-if="making === 'blank'" class="animate-spin" aria-hidden="true" />
      <PlusIcon v-else aria-hidden="true" />
      New workspace
    </Button>
    <nav aria-label="Sections" class="flex flex-col gap-0.5">
      <RouterLink
        v-for="section in SECTIONS"
        :key="section.to"
        :to="section.to"
        class="hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-ring/50 text-muted-foreground flex h-8 items-center gap-2.5 rounded-lg px-2 text-sm font-medium outline-none focus-visible:ring-3"
        exact-active-class="bg-sidebar-accent !text-sidebar-accent-foreground"
      >
        <component :is="section.icon" class="size-4" aria-hidden="true" />
        {{ section.name }}
      </RouterLink>
    </nav>
    <!-- Spaces are the server's (J133): without one nobody else could reach them. -->
    <SidebarSpaces v-if="!browserOnly" @new="emit('newSpace')" />
    <div class="mt-auto flex items-center gap-2 border-t pt-3">
      <template v-if="browserOnly">
        <Button variant="ghost" size="sm" class="text-muted-foreground" :aria-expanded="about" @click="about = true">
          <InfoIcon aria-hidden="true" />
          About this site
        </Button>
        <AboutSite v-model:open="about" />
      </template>
      <template v-else-if="user">
        <span class="min-w-0 flex-1 truncate px-1.5 text-sm" :title="user.email">{{ user.name || user.email }}</span>
        <AccountMenu />
      </template>
    </div>
  </div>
</template>
