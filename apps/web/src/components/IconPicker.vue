<script setup lang="ts">
import { computed, onMounted, ref, watch, watchEffect } from 'vue'
import { CheckIcon, LoaderCircleIcon, SearchIcon, UploadIcon } from '@lucide/vue'
import { vFocus } from '@/lib/focus'
import { ICON_SETS, iconUrl, useTechIcons } from '../composables/useTechIcons'
import { useBusy } from '../composables/useBusy'
import { showError } from '../composables/useErrors'
import type { IconCatalogue } from '../composables/useIconCatalogue'
import { failureText } from '../lib/api'
import type { LibraryPlace } from '../lib/iconLibrary'
import ImportIconsDialog from './ImportIconsDialog.vue'

// The icon of one object: find one in the library by a part of its name and press it to put it
// on the card, in the place of the one that was there; press the attached one to take it off.
// A card carries one icon. Custom sets (#104) are tabs after the app's own, searched with them:
// the workspace's icons and those of its libraries (this browser's, the space's).
const props = defineProps<{
  /** The icons the object has now, in their order. */
  attached: string[]
  /** The custom sets; none where the editor has none (the viewer). */
  catalogue?: IconCatalogue
  /** Whether icons may be imported and sets removed from the workspace (not while it is locked). */
  canChange?: boolean
}>()
const emit = defineEmits<{ change: [icons: string[]]; close: []; removeFromWorkspace: [prefix: string] }>()

const library = useTechIcons()
const text = ref('')
const set = ref<string>()
/** How many icons are listed at most: the search narrows the rest down. */
const SHOWN = 72

/** An icon as the picker lists it, the app's or of a custom set. */
interface Entry {
  name: string
  /** What it is called: its title, or a custom icon's whole name. */
  title: string
  /** The key of its tab. */
  set: string
  /** Its name under it, with the set's name left out where the set is chosen. */
  short: string
  /** Its whole name, set and licence, said under the pointer. */
  said: string
  custom: boolean
}

const customKey = (prefix: string) => `custom:${prefix}`
const customSets = computed(() => props.catalogue?.sets.value ?? [])
const chosenSet = computed(() => customSets.value.find((one) => customKey(one.prefix) === set.value))

const entries = computed((): Entry[] => {
  const builtIn = [...library.value.values()].map((icon) => {
    const prefix = `${ICON_SETS[icon.set] ?? ''} `
    // With one set chosen, without the set's name in front of it: the room under an icon is short.
    const short = set.value === icon.set && prefix !== ' ' && icon.title.startsWith(prefix) && icon.title.length > prefix.length ? icon.title.slice(prefix.length) : icon.title
    return { name: icon.name, title: icon.title, set: icon.set, short, said: `${icon.title} · ${ICON_SETS[icon.set] ?? icon.set} · ${icon.licence}`, custom: false }
  })
  const custom = customSets.value.flatMap((one) =>
    one.names.map((name) => {
      const whole = `${one.prefix}:${name}`
      return { name: whole, title: whole, set: customKey(one.prefix), short: name, said: `${whole} · ${setWords(one)}`, custom: true }
    }),
  )
  return [...builtIn, ...custom]
})

function setWords(one: { name: string; licence: string; author?: string }): string {
  return [one.name, one.licence || 'no licence said', ...(one.author ? [`by ${one.author}`] : [])].join(' · ')
}

const found = computed(() => {
  const words = text.value.toLowerCase().split(/\s+/).filter(Boolean)
  const fits = entries.value.filter((icon) => (set.value === undefined || icon.set === set.value) && words.every((word) => icon.title.toLowerCase().includes(word) || icon.name.includes(word)))
  // What is attached comes first, then names that start with what was typed.
  const first = text.value.trim().toLowerCase()
  const rank = (icon: Entry) => (props.attached.includes(icon.name) ? 0 : 2) + (first && icon.short.toLowerCase().startsWith(first) ? 0 : 1)
  return { count: fits.length, icons: fits.sort((a, b) => rank(a) - rank(b)).slice(0, SHOWN) }
})

// The pictures of a library come by name, as they are shown.
watchEffect(() => props.catalogue?.want(found.value.icons.filter((icon) => icon.custom).map((icon) => icon.name)))
onMounted(() => void props.catalogue?.refresh())
// A set that went from everywhere takes its tab along.
watch(customSets, (now) => set.value?.startsWith('custom:') && !now.some((one) => customKey(one.prefix) === set.value) && (set.value = undefined))

const pictureOf = (icon: Entry) => (icon.custom ? props.catalogue?.url(icon.name) : iconUrl(icon.name))

const field = ref<HTMLInputElement>()
/** The icon under the pointer: its whole name, set and licence are spelled out below the list. */
const pointed = ref<string>()
const details = computed(() => entries.value.find((icon) => icon.name === pointed.value)?.said)

function toggle(name: string) {
  // The cursor stays in the field: the next icon is a few letters away.
  field.value?.focus()
  if (props.attached.includes(name)) emit('change', props.attached.filter((icon) => icon !== name))
  else emit('change', [name])
}

const importing = ref(false)
const { busy: removing, run } = useBusy()
const removeFrom = (place: LibraryPlace, prefix: string) =>
  run(async () => {
    try {
      await props.catalogue!.removeFrom(place, prefix)
    } catch (failure) {
      showError(failureText(failure))
    }
  })
const tabs = computed(() => [
  [undefined, 'All'] as [string | undefined, string],
  ...Object.entries(ICON_SETS),
  ...customSets.value.map((one) => [customKey(one.prefix), one.name] as [string, string]),
])
const loadingWords = computed(() => (library.value.size === 0 || props.catalogue?.loading.value ? 'Loading the icons…' : 'No icon found.'))
</script>

<template>
  <div role="dialog" aria-label="Icons" class="flex w-[22rem] flex-col" @keydown.esc.stop="emit('close')">
    <div class="flex items-center gap-2 border-b px-3">
      <SearchIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
      <input
        ref="field"
        v-model="text"
        v-focus
        role="combobox"
        aria-label="Find an icon"
        aria-expanded="true"
        aria-controls="icon-picker-results"
        placeholder="Find an icon: PostgreSQL, S3, Cloudflare…"
        class="placeholder:text-muted-foreground h-10 w-full bg-transparent text-sm outline-none"
      />
    </div>
    <div class="flex flex-wrap gap-1 px-2 pt-2" role="group" aria-label="Icon set">
      <button
        v-for="[key, label] in tabs"
        :key="key ?? 'all'"
        type="button"
        class="rounded-full border px-2 py-0.5 text-xs transition-colors"
        :class="set === key ? 'bg-primary text-primary-foreground border-primary' : 'text-muted-foreground hover:bg-accent'"
        :aria-pressed="set === key"
        @click="set = key"
      >
        {{ label }}
      </button>
      <button
        v-if="catalogue && canChange"
        type="button"
        class="text-muted-foreground hover:bg-accent flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-xs"
        @click="importing = true"
      >
        <UploadIcon class="size-3" aria-hidden="true" />
        Import icons…
      </button>
    </div>
    <!-- A custom set: whose it is, under what licence, and where it can be taken out of. -->
    <div v-if="chosenSet" class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-2 text-xs" :aria-busy="removing">
      <span data-testid="icon-set-details" class="text-muted-foreground">{{ setWords(chosenSet) }}</span>
      <template v-if="canChange">
        <button v-if="chosenSet.places.includes('workspace')" type="button" class="text-destructive underline-offset-2 hover:underline" @click="emit('removeFromWorkspace', chosenSet.prefix)">
          Remove from the workspace
        </button>
        <button
          v-if="chosenSet.places.includes('browser')"
          type="button"
          class="text-destructive underline-offset-2 hover:underline disabled:opacity-50"
          :disabled="removing"
          @click="removeFrom('browser', chosenSet.prefix)"
        >
          Remove from this browser
        </button>
        <button
          v-if="chosenSet.places.includes('space') && catalogue?.mayEditSpace.value"
          type="button"
          class="text-destructive underline-offset-2 hover:underline disabled:opacity-50"
          :disabled="removing"
          @click="removeFrom('space', chosenSet.prefix)"
        >
          Remove from the space
        </button>
      </template>
      <LoaderCircleIcon v-if="removing" class="size-3 animate-spin" aria-hidden="true" />
    </div>
    <ul
      id="icon-picker-results"
      role="listbox"
      aria-label="Icons"
      aria-multiselectable="true"
      class="grid max-h-72 grid-cols-4 gap-1 overflow-y-auto p-2"
      @pointerleave="pointed = undefined"
    >
      <li
        v-for="icon in found.icons"
        :key="icon.name"
        role="option"
        :aria-label="icon.title"
        :aria-selected="attached.includes(icon.name)"
        :title="icon.said"
        class="hover:bg-accent relative flex cursor-default flex-col items-center gap-1 rounded-lg border border-transparent p-1.5 aria-disabled:opacity-40 aria-selected:border-primary"
        @pointerenter="pointed = icon.name"
        @click="toggle(icon.name)"
      >
        <span class="grid size-10 place-items-center rounded-md bg-white p-1.5">
          <img v-if="pictureOf(icon)" :src="pictureOf(icon)" alt="" loading="lazy" class="size-full object-contain" />
          <span v-else class="bg-muted size-full animate-pulse rounded-sm" aria-hidden="true" />
        </span>
        <span class="w-full truncate text-center text-[10px] leading-tight">{{ icon.short }}</span>
        <CheckIcon
          v-if="attached.includes(icon.name)"
          class="bg-primary text-primary-foreground absolute -top-1 -right-1 size-4 rounded-full p-0.5"
          aria-hidden="true"
        />
      </li>
    </ul>
    <p v-if="found.count === 0" class="text-muted-foreground px-3 pb-2 text-sm">{{ loadingWords }}</p>
    <p v-else-if="found.count > SHOWN" class="text-muted-foreground px-3 pb-1 text-xs">
      {{ SHOWN }} of {{ found.count }} shown. Type more to narrow them down.
    </p>
    <p data-testid="icon-details" class="min-h-5 truncate px-3 text-xs font-medium">{{ details }}</p>
    <p class="text-muted-foreground border-t px-3 py-2 text-[11px] leading-snug">
      Icons from theSVG and, for its products, from Cloudflare's documentation; shown unchanged, each
      under its own licence (point at an icon to see it). AWS icons: CC BY-ND 2.0. Cloudflare icons:
      CC BY 4.0, © Cloudflare, Inc. Names and logos are trademarks of their owners. Imported sets:
      each under the licence it says.
    </p>
    <ImportIconsDialog v-if="catalogue" v-model:open="importing" :catalogue="catalogue" @imported="(prefix) => (set = customKey(prefix))" />
  </div>
</template>
