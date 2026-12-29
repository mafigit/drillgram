<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { LoaderCircleIcon } from '@lucide/vue'
import { iconSetInWords } from '@drillgram/model'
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
import { EMPTY_SET, iconImport, setOfFiles } from '../session/iconImport'

// Icons of one's own (#104): SVG files, or one set in Iconify's JSON form, read and cleaned off
// the page's thread, then put into a library as a set: the space's for its owners and editors,
// else this browser's. Not into the workspace: that takes an icon only when it is picked. What came
// of the files, what is wrong with the set and the words are session/iconImport.ts's, which the core
// has too, for the native apps.
const props = defineProps<{ catalogue: IconCatalogue }>()
const emit = defineEmits<{ imported: [prefix: string] }>()
const shown = defineModel<boolean>('open', { default: false })

const reading = ref(false)
const read = ref<ReadIcons>()
const form = ref({ ...EMPTY_SET })
const { busy, run } = useBusy()

watch(shown, (now) => {
  if (!now) return
  read.value = undefined
  form.value = { ...EMPTY_SET }
})

/** Another set the library holds under the prefix is in the way; more icons of the same set are welcome. */
const menu = computed(() =>
  iconImport(read.value, form.value, `to ${props.catalogue.target.value.where}, as a set; a workspace takes an icon when it is picked.`, (set) => {
    const held = props.catalogue.heldInTarget(set.prefix)
    const same = held && held.name === set.name && held.licence === set.licence && (held.author ?? '') === (set.author ?? '')
    return held && !same ? `The library holds another set with the prefix "${set.prefix}": ${iconSetInWords(held)}.` : undefined
  }),
)
const prefix = computed({ get: () => menu.value.form.prefix, set: (typed) => (form.value = { ...form.value, prefix: typed, prefixTyped: true }) })
const canImport = computed(() => menu.value.set !== undefined && !busy.value && !reading.value)
/** A text in its parts, every other one code. */
const parts = (text: string) => text.split('`')

async function choose(event: Event) {
  const files = [...((event.target as HTMLInputElement).files ?? [])]
  if (files.length === 0) return
  reading.value = true
  try {
    const texts = await Promise.all(files.map(async (file) => ({ name: file.webkitRelativePath || file.name, text: await file.text() })))
    const answer = await readIconsInBackground(texts)
    read.value = answer
    form.value = setOfFiles(answer, form.value)
  } finally {
    reading.value = false
  }
}

const done = () =>
  run(async () => {
    const { set } = menu.value
    if (!set || !read.value || !('icons' in read.value)) return
    try {
      await props.catalogue.importSet(set, read.value.icons)
      shown.value = false
      emit('imported', set.prefix)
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
          <DialogTitle>{{ menu.words.title }}</DialogTitle>
          <DialogDescription>
            <component :is="i % 2 ? 'code' : 'span'" v-for="(part, i) in parts(menu.words.about)" :key="i">{{ part }}</component>
          </DialogDescription>
        </DialogHeader>
        <label class="flex flex-col gap-1 text-sm">
          <span class="font-medium">{{ menu.words.files }}</span>
          <input type="file" multiple accept=".svg,.json,image/svg+xml,application/json" class="text-sm" :aria-label="menu.words.files" @change="choose" />
        </label>
        <p v-if="reading" class="text-muted-foreground flex items-center gap-2 text-sm"><LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" /> {{ menu.words.reading }}</p>
        <p v-else-if="menu.ready" role="status" class="text-sm">{{ menu.ready }}</p>
        <template v-if="menu.skipped.length > 0">
          <p class="text-sm font-medium">{{ menu.words.skipped }}</p>
          <ul :aria-label="menu.words.skipped" class="text-muted-foreground max-h-24 list-inside list-disc overflow-y-auto text-xs">
            <li v-for="item in menu.skipped" :key="item.name">{{ item.name }}: {{ item.reason }}</li>
          </ul>
        </template>
        <div class="grid grid-cols-2 gap-2">
          <label class="flex flex-col gap-1 text-sm">
            <span>{{ menu.words.name }}</span>
            <Input v-model="form.name" :aria-label="menu.words.name" autocomplete="off" maxlength="120" class="h-9" />
          </label>
          <label class="flex flex-col gap-1 text-sm">
            <span>{{ menu.words.prefix }}</span>
            <Input v-model="prefix" :aria-label="menu.words.prefix" autocomplete="off" maxlength="40" class="h-9 font-mono" />
          </label>
          <label class="flex flex-col gap-1 text-sm">
            <span>{{ menu.words.licence }}</span>
            <select v-model="form.licence" :aria-label="menu.words.licence" class="bg-background h-9 rounded-md border px-2 text-sm">
              <option value="" disabled>{{ menu.words.licences }}</option>
              <option v-for="one in menu.licences" :key="one" :value="one">{{ one }}</option>
            </select>
          </label>
          <label class="flex flex-col gap-1 text-sm">
            <span>{{ menu.words.author }}</span>
            <Input v-model="form.author" :aria-label="menu.words.author" autocomplete="off" maxlength="120" :placeholder="menu.words.authorHint" class="h-9" />
          </label>
        </div>
        <p v-if="menu.problem" class="text-destructive text-sm">{{ menu.problem }}</p>
        <p class="text-muted-foreground text-xs leading-snug">
          <component :is="i % 2 ? 'code' : 'span'" v-for="(part, i) in parts(menu.words.cleaned)" :key="i">{{ part }}</component>
        </p>
        <DialogFooter>
          <Button type="button" variant="ghost" @click="shown = false">{{ menu.words.cancel }}</Button>
          <Button type="submit" :disabled="!canImport" :aria-busy="busy">
            <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
            {{ menu.words.import }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
