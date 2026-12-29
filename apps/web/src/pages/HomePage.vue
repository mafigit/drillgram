<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { useIntervalFn } from '@vueuse/core'
import { BoxesIcon, LayoutGridIcon, ListIcon, LoaderCircleIcon, MenuIcon, SearchIcon } from '@lucide/vue'
import { DialogContent, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { DialogOverlay } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import AccessTokensDialog from '../components/AccessTokensDialog.vue'
import HomeCourses from '../components/home/HomeCourses.vue'
import HomeSidebar from '../components/home/HomeSidebar.vue'
import HomeWelcome from '../components/home/HomeWelcome.vue'
import StartSomethingNew from '../components/home/StartSomethingNew.vue'
import WorkspaceRows from '../components/home/WorkspaceRows.vue'
import NoticeCard from '../components/home/NoticeCard.vue'
import MoveToSpaceDialog from '../components/spaces/MoveToSpaceDialog.vue'
import SpaceNameDialog from '../components/spaces/SpaceNameDialog.vue'
import SpaceSection from '../components/spaces/SpaceSection.vue'
import { useNarrow } from '../composables/useTouch'
import { useSpaces } from '../composables/useSpaces'
import { useWorkspaces } from '../composables/useWorkspaces'
import { browserOnly, NO_ANSWER, SIGN_IN_ENDED, SignInEnded } from '../lib/api'
import type { WorkspaceInfo } from '../lib/api'
import { favourites, inSpace, matching, otherOwners, ownedBy, recent, SORTS, sorted, spacesOf } from '../lib/homeLists'
import type { OwnerFilter, Sort, SpaceFilter } from '../lib/homeLists'

// Home (J132), the app's own address: a sidebar with the sections, and the section beside it.
// Home: a search, something new to start, the workspaces opened last. Favourites: the starred
// ones. Browse: all of them, sorted and filtered. Search: by any part of a name, as one types.
// With a server, spaces (J133): a space's page (`space`, its id) and all of one's spaces.
const props = defineProps<{ section: 'home' | 'favourites' | 'browse' | 'search' | 'spaces' | 'space'; space?: string }>()
const TITLES = { home: 'Home', favourites: 'Favourites', browse: 'Browse', search: 'Search', spaces: 'Spaces', space: '' } as const

const route = useRoute()
const { workspaces, load } = useWorkspaces()
/** The time the dates are said from: "Opened 5 minutes ago" moves on. */
const now = ref(Date.now())
useIntervalFn(() => (now.value = Date.now()), 60_000)

/** The list is read when the page opens: what another tab or device did shows here. */
const loading = ref(false)
const loaded = ref(false)
const unreachable = ref(false)
/** The sign-in of a proxy in front ran out (J138): a page load signs in again. */
const signInEnded = ref(false)
const signingIn = ref(false)
function signInAgainAtTheDoor() {
  signingIn.value = true
  location.reload()
}
async function read() {
  loading.value = true
  unreachable.value = false
  signInEnded.value = false
  try {
    await load()
    loaded.value = true
  } catch (failure) {
    unreachable.value = true
    signInEnded.value = failure instanceof SignInEnded
  } finally {
    loading.value = false
  }
}
onMounted(read)
// Read again on the way to another section or space: what another member did since shows there.
watch(() => [props.section, props.space], () => void read())
/** Nothing to show yet: the list that is read is all there will be. */
const waiting = computed(() => !loaded.value && !unreachable.value)

// On a phone the sidebar folds to "Menu"; it folds again once a section is chosen.
const narrow = useNarrow()
const menu = ref(false)
watch(() => route.fullPath, () => (menu.value = false))


/** What is typed into the search, of the section that is open. */
const typed = ref('')
watch(() => props.section, () => (typed.value = ''))
const found = computed(() => matching(workspaces.value, typed.value))
const searching = computed(() => typed.value.trim() !== '')

/** "Recent" shows this many; Browse has them all. */
const RECENT = 12
const recentOnes = computed(() => recent(workspaces.value).slice(0, RECENT))
/** The user has opened a workspace: Home puts their own work first and folds the rest (J164). */
const returning = computed(() => workspaces.value.some((known) => known.openedAt !== null))
const homeOrder = computed(() => (returning.value ? (['recent', 'start', 'courses'] as const) : (['start', 'courses', 'recent'] as const)))

const sort = ref<Sort>('opened')
const ownerChosen = ref('anyone')
const owners = computed(() => otherOwners(workspaces.value))
const filter = computed<OwnerFilter>(() =>
  ownerChosen.value === 'you' ? { you: true } : ownerChosen.value.startsWith('owner:') ? { owner: ownerChosen.value.slice('owner:'.length) } : { anyone: true },
)
const spaceChosen = ref('any')
const spacesThere = computed(() => spacesOf(workspaces.value))
const spaceFilter = computed<SpaceFilter>(() =>
  spaceChosen.value === 'none' ? { none: true } : spaceChosen.value.startsWith('space:') ? { space: spaceChosen.value.slice('space:'.length) } : { any: true },
)
const browsed = computed(() => sorted(inSpace(ownedBy(workspaces.value, filter.value), spaceFilter.value), sort.value))

// Spaces (J133): a new one opens its page; "Move to space…" on a row of Browse or a space's page.
const router = useRouter()
const { spaces, create: createSpace } = useSpaces()
const namingSpace = ref(false)
function askSpaceName() {
  menu.value = false
  namingSpace.value = true
}
async function makeSpace(name: string) {
  const made = await createSpace(name)
  await router.push(`/spaces/${made.id}`)
}
const moving = ref<WorkspaceInfo>()
const movingShown = computed({ get: () => moving.value !== undefined, set: (shown) => shown || (moving.value = undefined) })
/** The workspace being moved, as the list says it now: its space changes when it was moved. */
const movingNow = computed(() => workspaces.value.find((known) => known.id === moving.value?.id) ?? moving.value)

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
    <HomeSidebar v-if="!narrow" class="shrink-0" @new-space="askSpaceName" />
    <div class="flex min-w-0 flex-1 flex-col">
      <header v-if="narrow" class="flex h-12 shrink-0 items-center gap-2 border-b px-2">
        <Button variant="ghost" size="icon" class="pointer-coarse:size-11" aria-label="Menu" title="Menu: the sections, a new workspace" @click="menu = true">
          <MenuIcon aria-hidden="true" />
        </Button>
        <img :src="logo" alt="" class="size-6 rounded-md" />
        <!-- The page's own heading on a phone, where the sidebar that has it is folded away (J163). -->
        <h1 class="text-sm font-semibold tracking-tight">Drillgram</h1>
      </header>
      <main class="flex-1 overflow-auto" :aria-busy="loading">
        <div class="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6 max-sm:p-4">
          <h2 v-if="section !== 'space'" class="text-base font-semibold tracking-tight">{{ TITLES[section] }}</h2>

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

          <div v-if="unreachable && !loaded && signInEnded" class="flex max-w-sm flex-col items-start gap-3">
            <h3 class="text-base font-semibold tracking-tight">{{ SIGN_IN_ENDED.title }}</h3>
            <p class="text-muted-foreground text-sm leading-snug">{{ SIGN_IN_ENDED.text }}</p>
            <Button :disabled="signingIn" :aria-busy="signingIn" @click="signInAgainAtTheDoor">
              <LoaderCircleIcon v-if="signingIn" class="size-4 animate-spin" aria-hidden="true" />
              Sign in again
            </Button>
          </div>
          <div v-else-if="unreachable && !loaded" class="flex max-w-sm flex-col items-start gap-3">
            <h3 class="text-base font-semibold tracking-tight">{{ NO_ANSWER.title }}</h3>
            <p class="text-muted-foreground text-sm leading-snug">{{ NO_ANSWER.text }}</p>
            <Button @click="read">Try again</Button>
          </div>
          <p v-else-if="waiting" role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
            <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
            Loading your workspaces
          </p>

          <SpaceSection v-else-if="section === 'space' && space" :id="space" :workspaces="workspaces" :now="now" @move="(workspace) => (moving = workspace)" />

          <template v-else-if="searching">
            <WorkspaceRows v-if="found.length" label="Results" :workspaces="found" :now="now" />
            <p v-else role="status" class="text-muted-foreground text-sm">No workspace has "{{ typed.trim() }}" in its name.</p>
          </template>
          <p v-else-if="section === 'search'" class="text-muted-foreground text-sm">Type a part of a workspace's name.</p>

          <!-- Coming back, one's own work first and the things to start from folded under it; on a
               first visit those first, Recent last (J164). In that order for the keyboard too. -->
          <template v-else-if="section === 'home'">
            <HomeWelcome />
            <template v-for="part in homeOrder" :key="part">
              <StartSomethingNew v-if="part === 'start'" :folded="returning" />
              <HomeCourses v-else-if="part === 'courses'" />
              <section v-else aria-labelledby="recent" class="flex flex-col gap-2.5">
                <div class="flex items-baseline justify-between gap-3">
                  <h3 id="recent" class="text-sm font-semibold">Recent</h3>
                  <RouterLink v-if="workspaces.length > RECENT" to="/browse" class="text-muted-foreground hover:text-foreground text-sm underline-offset-2 hover:underline">
                    All {{ workspaces.length }} workspaces
                  </RouterLink>
                </div>
                <!-- As the diagrams they are (J160): each with its Overview as this browser last saw it. -->
                <WorkspaceRows v-if="recentOnes.length" label="Recent" layout="grid" :workspaces="recentOnes" :now="now" />
                <p v-else class="text-muted-foreground text-sm">No workspaces yet. Start one above.</p>
              </section>
            </template>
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
              <label v-if="!browserOnly" class="text-muted-foreground flex items-center gap-2 text-sm">
                Space
                <select v-model="spaceChosen" :class="selectClass" class="text-foreground">
                  <option value="any">Any space</option>
                  <option value="none">No space</option>
                  <option v-for="one in spacesThere" :key="one.id" :value="`space:${one.id}`">{{ one.name }}</option>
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
            <!-- The columns of the list, for the eye: each row says them to a reader too. -->
            <div v-if="!browserOnly && layout === 'list' && browsed.length" class="text-muted-foreground -mb-4 flex gap-3 px-3 text-xs font-medium" aria-hidden="true">
              <span class="flex-1">Name</span>
              <span class="w-36 max-sm:w-20">Space</span>
              <span class="w-[6.75rem]" />
            </div>
            <WorkspaceRows
              v-if="browsed.length"
              label="All workspaces"
              :workspaces="browsed"
              :layout="layout"
              :now="now"
              :spaces="!browserOnly"
              :movable="!browserOnly"
              @move="(workspace) => (moving = workspace)"
            />
            <p v-else class="text-muted-foreground text-sm">No workspaces here.</p>
          </template>

          <template v-else-if="section === 'spaces'">
            <ul v-if="spaces.length" aria-label="All spaces" class="bg-card overflow-hidden rounded-xl border">
              <li v-for="one in spaces" :key="one.id" class="hover:bg-muted/60 relative flex items-center gap-3 border-b px-3 py-2.5 transition-colors last:border-b-0">
                <BoxesIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                <RouterLink
                  :to="`/spaces/${one.id}`"
                  class="focus-visible:ring-ring/50 min-w-0 flex-1 truncate rounded-sm text-sm font-medium outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-3"
                >{{ one.name }}</RouterLink>
                <span class="text-muted-foreground text-xs capitalize">{{ one.role }}</span>
              </li>
            </ul>
            <p v-else class="text-muted-foreground text-sm">No spaces yet. "New space" in the sidebar makes one.</p>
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
          <HomeSidebar class="shadow-lg" @new-space="askSpaceName" />
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
    <!-- What a press on a row did: "Copied as …", "Deleted …" with Undo (J165). -->
    <NoticeCard />
    <template v-if="!browserOnly">
      <!-- Here and not beside the menu that opens it, which goes as the window gets narrow. -->
      <AccessTokensDialog />
      <SpaceNameDialog v-model:open="namingSpace" :save="makeSpace" />
      <MoveToSpaceDialog v-model:open="movingShown" :workspace="movingNow" />
    </template>
  </div>
</template>
