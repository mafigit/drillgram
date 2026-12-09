<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, RouterLink } from 'vue-router'
import { useIntervalFn } from '@vueuse/core'
import { LayoutGridIcon, ListIcon, LoaderCircleIcon, MenuIcon, SearchIcon } from '@lucide/vue'
import { DialogContent, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { DialogOverlay } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import HomeSidebar from '../components/home/HomeSidebar.vue'
import NewWorkspaceDialog from '../components/home/NewWorkspaceDialog.vue'
import StartSomethingNew from '../components/home/StartSomethingNew.vue'
import WorkspaceRows from '../components/home/WorkspaceRows.vue'
import { useNarrow } from '../composables/useTouch'
import { useWorkspaces } from '../composables/useWorkspaces'
import { browserOnly, NO_ANSWER } from '../lib/api'
import { favourites, matching, otherOwners, ownedBy, recent, SORTS, sorted } from '../lib/homeLists'
import type { OwnerFilter, Sort } from '../lib/homeLists'

// Home (J131), the app's own address: a sidebar with the sections, and the section beside it.
// Home: a search, something new to start, the workspaces opened last. Favourites: the starred
// ones. Browse: all of them, sorted and filtered. Search: by any part of a name, as one types.
const props = defineProps<{ section: 'home' | 'favourites' | 'browse' | 'search' }>()
const TITLES = { home: 'Home', favourites: 'Favourites', browse: 'Browse', search: 'Search' } as const

const route = useRoute()
const { workspaces, load } = useWorkspaces()
/** The time the dates are said from: "Opened 5 minutes ago" moves on. */
const now = ref(Date.now())
useIntervalFn(() => (now.value = Date.now()), 60_000)

/** The list is read when the page opens: what another tab or device did shows here. */
const loading = ref(false)
const loaded = ref(false)
const unreachable = ref(false)
async function read() {
  loading.value = true
  unreachable.value = false
  try {
    await load()
    loaded.value = true
  } catch {
    unreachable.value = true
  } finally {
    loading.value = false
  }
}
onMounted(read)
/** Nothing to show yet: the list that is read is all there will be. */
const waiting = computed(() => !loaded.value && !unreachable.value)

// On a phone the sidebar folds to "Menu"; it folds again once a section is chosen.
const narrow = useNarrow()
const menu = ref(false)
watch(() => route.fullPath, () => (menu.value = false))

const naming = ref(false)
function askName() {
  menu.value = false
  naming.value = true
}

/** What is typed into the search, of the section that is open. */
const typed = ref('')
watch(() => props.section, () => (typed.value = ''))
const found = computed(() => matching(workspaces.value, typed.value))
const searching = computed(() => typed.value.trim() !== '')

/** "Recently opened" shows this many; Browse has them all. */
const RECENT = 12
const recentOnes = computed(() => recent(workspaces.value).slice(0, RECENT))

const sort = ref<Sort>('opened')
const ownerChosen = ref('anyone')
const owners = computed(() => otherOwners(workspaces.value))
const filter = computed<OwnerFilter>(() =>
  ownerChosen.value === 'you' ? { you: true } : ownerChosen.value.startsWith('owner:') ? { owner: ownerChosen.value.slice('owner:'.length) } : { anyone: true },
)
const browsed = computed(() => sorted(ownedBy(workspaces.value, filter.value), sort.value))

/** Browse as a list or a grid: the browser keeps which. */
const LAYOUT_KEY = 'drillgram.home.layout'
function keptLayout(): 'list' | 'grid' {
  try {
    return window.localStorage.getItem(LAYOUT_KEY) === 'grid' ? 'grid' : 'list'
  } catch {
    return 'list'
  }
}
const layout = ref(keptLayout())
function show(as: 'list' | 'grid') {
  layout.value = as
  try {
    window.localStorage.setItem(LAYOUT_KEY, as)
  } catch {
    // A browser that keeps nothing shows it so until the page is left.
  }
}

const logo = `${import.meta.env.BASE_URL}logo.svg`
const selectClass =
  'border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 h-8 rounded-lg border bg-transparent px-2 text-sm outline-none focus-visible:ring-3'
</script>

<template>
  <div class="bg-background flex h-dvh">
    <HomeSidebar v-if="!narrow" class="shrink-0" @new="askName" />
    <div class="flex min-w-0 flex-1 flex-col">
      <header v-if="narrow" class="flex h-12 shrink-0 items-center gap-2 border-b px-2">
        <Button variant="ghost" size="icon" aria-label="Menu" title="Menu: the sections, a new workspace" @click="menu = true">
          <MenuIcon aria-hidden="true" />
        </Button>
        <img :src="logo" alt="" class="size-6 rounded-md" />
        <span class="text-sm font-semibold tracking-tight">Drillgram</span>
      </header>
      <main class="flex-1 overflow-auto" :aria-busy="loading">
        <div class="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6 max-sm:p-4">
          <h2 class="text-xl font-semibold tracking-tight">{{ TITLES[section] }}</h2>

          <!-- The search: Home's field and the one of Search find the same. -->
          <label v-if="section === 'home' || section === 'search'" class="relative block max-w-xl">
            <SearchIcon class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden="true" />
            <Input
              :key="section"
              v-model="typed"
              v-focus="section === 'search'"
              type="search"
              aria-label="Search workspaces"
              placeholder="Search workspaces"
              autocomplete="off"
              class="h-9 pl-8"
            />
          </label>

          <div v-if="unreachable && !loaded" class="flex max-w-sm flex-col items-start gap-3">
            <h3 class="text-lg font-semibold tracking-tight">{{ NO_ANSWER.title }}</h3>
            <p class="text-muted-foreground text-sm leading-snug">{{ NO_ANSWER.text }}</p>
            <Button @click="read">Try again</Button>
          </div>
          <p v-else-if="waiting" role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
            <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
            Loading your workspaces
          </p>

          <template v-else-if="searching">
            <WorkspaceRows v-if="found.length" label="Results" :workspaces="found" :now="now" />
            <p v-else role="status" class="text-muted-foreground text-sm">No workspace has "{{ typed.trim() }}" in its name.</p>
          </template>
          <p v-else-if="section === 'search'" class="text-muted-foreground text-sm">Type a part of a workspace's name.</p>

          <template v-else-if="section === 'home'">
            <StartSomethingNew @blank="askName" />
            <section aria-labelledby="recently-opened" class="flex flex-col gap-2.5">
              <div class="flex items-baseline justify-between gap-3">
                <h3 id="recently-opened" class="text-sm font-semibold">Recently opened</h3>
                <RouterLink v-if="workspaces.length > RECENT" to="/browse" class="text-muted-foreground hover:text-foreground text-sm underline-offset-2 hover:underline">
                  All {{ workspaces.length }} workspaces
                </RouterLink>
              </div>
              <WorkspaceRows v-if="recentOnes.length" label="Recently opened" :workspaces="recentOnes" :now="now" />
              <p v-else class="text-muted-foreground text-sm">No workspaces yet. Start one above.</p>
            </section>
          </template>

          <template v-else-if="section === 'favourites'">
            <WorkspaceRows v-if="favourites(workspaces).length" label="Favourites" :workspaces="favourites(workspaces)" :now="now" />
            <p v-else class="text-muted-foreground text-sm">No favourites yet. Star a workspace to find it here.</p>
          </template>

          <template v-else-if="section === 'browse'">
            <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label v-if="!browserOnly" class="text-muted-foreground flex items-center gap-2 text-sm">
                Owner
                <select v-model="ownerChosen" :class="selectClass" class="text-foreground">
                  <option value="anyone">Anyone</option>
                  <option value="you">You</option>
                  <option v-for="owner in owners" :key="owner" :value="`owner:${owner}`">{{ owner }}</option>
                </select>
              </label>
              <label class="text-muted-foreground flex items-center gap-2 text-sm">
                Sort by
                <select v-model="sort" :class="selectClass" class="text-foreground">
                  <option v-for="known in SORTS" :key="known.id" :value="known.id">{{ known.name }}</option>
                </select>
              </label>
              <div class="ml-auto flex items-center gap-0.5 rounded-lg border p-0.5">
                <Button variant="ghost" size="icon-sm" aria-label="List" title="Show as a list" :aria-pressed="layout === 'list'" :class="layout === 'list' && 'bg-muted'" @click="show('list')">
                  <ListIcon aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="Grid" title="Show as a grid" :aria-pressed="layout === 'grid'" :class="layout === 'grid' && 'bg-muted'" @click="show('grid')">
                  <LayoutGridIcon aria-hidden="true" />
                </Button>
              </div>
            </div>
            <WorkspaceRows v-if="browsed.length" label="All workspaces" :workspaces="browsed" :layout="layout" :now="now" />
            <p v-else class="text-muted-foreground text-sm">No workspaces here.</p>
          </template>
        </div>
      </main>
    </div>

    <!-- On a phone: the sidebar over the page, from the left. -->
    <DialogRoot v-if="narrow" v-model:open="menu">
      <DialogPortal>
        <DialogOverlay />
        <!-- The cursor stays where the section put it (Search's field), not back on "Menu". -->
        <DialogContent class="fixed inset-y-0 left-0 z-50 outline-none" :aria-describedby="undefined" @close-auto-focus.prevent>
          <DialogTitle class="sr-only">Menu</DialogTitle>
          <HomeSidebar class="shadow-lg" @new="askName" />
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
    <NewWorkspaceDialog v-model:open="naming" />
  </div>
</template>
