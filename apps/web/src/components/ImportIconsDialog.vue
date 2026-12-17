<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { LoaderCircleIcon } from '@lucide/vue'
import { iconPrefixOf, iconSetDetailsProblem, iconSetInWords } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useBusy } from '../composables/useBusy'
import { showError } from '../composables/useErrors'
import type { IconCatalogue } from '../composables/useIconCatalogue'
import { failureText } from '../lib/api'
import { LibraryRefusal } from '../lib/iconLibrary'
import { readIconsInBackground } from '../lib/iconFiles'
import type { ReadIcons } from '../lib/iconFiles'

// Icons of one's own (#104): SVG files, or one set in Iconify's JSON form, read and cleaned off
// the page's thread, then put into a library as a set: the space's for its owners and editors,
// else this browser's. Not into the workspace: that takes an icon only when it is picked.
const props = defineProps<{ catalogue: IconCatalogue }>()
const emit = defineEmits<{ imported: [prefix: string] }>()
const shown = defineModel<boolean>('open', { default: false })

/** Licences to choose from; a set's own, read from its file, joins them. */
const LICENCES = ['Own work', 'MIT', 'Apache-2.0', 'ISC', 'BSD-3-Clause', 'CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0']

const reading = ref(false)
const read = ref<ReadIcons>()
const name = ref('')
const prefix = ref('')
const prefixTyped = ref(false)
const licence = ref('')
const author = ref('')
const { busy, run } = useBusy()

watch(shown, (now) => {
  if (!now) return
  read.value = undefined
  name.value = prefix.value = licence.value = author.value = ''
  prefixTyped.value = false
})
watch(name, (now) => prefixTyped.value || (prefix.value = iconPrefixOf(now) ?? ''))

const icons = computed(() => (read.value && 'icons' in read.value ? read.value.icons : {}))
const names = computed(() => Object.keys(icons.value).sort())
const skipped = computed(() => (read.value && 'skipped' in read.value ? read.value.skipped : []))
const licences = computed(() => (licence.value && !LICENCES.includes(licence.value) ? [...LICENCES, licence.value] : LICENCES))

const ready = computed(() => {
  const count = names.value.length
  if (count === 0) return read.value && 'refused' in read.value ? read.value.refused : read.value ? 'No icon is ready.' : ''
  const shownNames = names.value.slice(0, 12).join(', ')
  const more = count > 12 ? ` and ${count - 12} more` : ''
  return `${count === 1 ? '1 icon is' : `${count.toLocaleString('en')} icons are`} ready: ${shownNames}${more}.`
})

/**
 * What is wrong with the set's details, said at the fields once they are filled: another set the
 * library holds under the prefix too. More icons of the same set are welcome.
 */
const problem = computed(() => {
  if (!name.value.trim() || !prefix.value || !licence.value) return undefined
  const wrong = iconSetDetailsProblem({ prefix: prefix.value, name: name.value, licence: licence.value })
  if (wrong) return wrong
  const held = props.catalogue.heldInTarget(prefix.value)
  const same = held && held.name === name.value.trim() && held.licence === licence.value && (held.author ?? '') === author.value.trim()
  return held && !same ? `The library holds another set with the prefix "${prefix.value}": ${iconSetInWords(held)}.` : undefined
})
const canImport = computed(() => names.value.length > 0 && name.value.trim() !== '' && prefix.value !== '' && licence.value !== '' && !problem.value && !busy.value && !reading.value)

async function choose(event: Event) {
  const files = [...((event.target as HTMLInputElement).files ?? [])]
  if (files.length === 0) return
  reading.value = true
  try {
    const texts = await Promise.all(files.map(async (file) => ({ name: file.webkitRelativePath || file.name, text: await file.text() })))
    const answer = await readIconsInBackground(texts)
    read.value = answer
    if ('details' in answer && answer.details) {
      name.value = answer.details.name
      prefix.value = answer.details.prefix
      prefixTyped.value = true
      licence.value = answer.details.licence
      author.value = answer.details.author ?? ''
    }
  } finally {
    reading.value = false
  }
}

const done = () =>
  run(async () => {
    try {
      const details = { prefix: prefix.value, name: name.value.trim(), licence: licence.value, ...(author.value.trim() && { author: author.value.trim() }) }
      await props.catalogue.importSet(details, icons.value)
      shown.value = false
      emit('imported', details.prefix)
    } catch (failure) {
      showError(failure instanceof LibraryRefusal ? failure.message : failureText(failure))
    }
  })
</script>

<template>
  <Dialog :open="shown" @update:open="(now) => busy || (shown = now)">
    <DialogContent class="sm:max-w-lg">
      <form class="contents" :aria-busy="busy || reading" @submit.prevent="done">
        <DialogHeader>
          <DialogTitle>Import icons</DialogTitle>
          <DialogDescription>
            SVG files, one icon each, or an Iconify set (<code>@iconify-json/…</code>). They go to {{ catalogue.target.value.where }}, as a set; a
            workspace takes an icon when it is picked.
          </DialogDescription>
        </DialogHeader>
        <label class="flex flex-col gap-1 text-sm">
          <span class="font-medium">SVG files or an Iconify set</span>
          <input type="file" multiple accept=".svg,.json,image/svg+xml,application/json" class="text-sm" aria-label="SVG files or an Iconify set" @change="choose" />
        </label>
        <p v-if="reading" class="text-muted-foreground flex items-center gap-2 text-sm"><LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" /> Reading and cleaning…</p>
        <p v-else-if="ready" role="status" class="text-sm">{{ ready }}</p>
        <template v-if="skipped.length > 0">
          <p class="text-sm font-medium">Left out</p>
          <ul aria-label="Left out" class="text-muted-foreground max-h-24 list-inside list-disc overflow-y-auto text-xs">
            <li v-for="item in skipped" :key="item.name">{{ item.name }}: {{ item.reason }}</li>
          </ul>
        </template>
        <div class="grid grid-cols-2 gap-2">
          <label class="flex flex-col gap-1 text-sm">
            <span>Name of the set</span>
            <Input v-model="name" aria-label="Name of the set" autocomplete="off" maxlength="120" class="h-9" />
          </label>
          <label class="flex flex-col gap-1 text-sm">
            <span>Prefix</span>
            <Input v-model="prefix" aria-label="Prefix" autocomplete="off" maxlength="40" class="h-9 font-mono" @input="prefixTyped = true" />
          </label>
          <label class="flex flex-col gap-1 text-sm">
            <span>Licence</span>
            <select v-model="licence" aria-label="Licence" class="bg-background h-9 rounded-md border px-2 text-sm">
              <option value="" disabled>Choose its licence</option>
              <option v-for="one in licences" :key="one" :value="one">{{ one }}</option>
            </select>
          </label>
          <label class="flex flex-col gap-1 text-sm">
            <span>Author</span>
            <Input v-model="author" aria-label="Author" autocomplete="off" maxlength="120" placeholder="Where known" class="h-9" />
          </label>
        </div>
        <p v-if="problem" class="text-destructive text-sm">{{ problem }}</p>
        <p class="text-muted-foreground text-xs leading-snug">
          Icons are cleaned before they come in: whatever could run or load from elsewhere is left out. A licence that allows no changes (such as CC BY-ND) does
          not allow passing cleaned icons on. Each icon is named
          <code>{{ prefix || 'prefix' }}:name</code>.
        </p>
        <DialogFooter>
          <Button type="button" variant="ghost" @click="shown = false">Cancel</Button>
          <Button type="submit" :disabled="!canImport" :aria-busy="busy">
            <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
            Import
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
