<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { LoaderCircleIcon } from '@lucide/vue'
import { WorkspaceFileError } from '@drillgram/model'
import { Button } from '@/components/ui/button'
import { leavesOwnOut } from '../composables/useBroughtNotices'
import type { GitNotice } from '../composables/useBroughtNotices'
import { useBusy } from '../composables/useBusy'
import { useWorkspaces } from '../composables/useWorkspaces'
import { api, failureText } from '../lib/api'
import { agoWords } from '../lib/agoWords'

// What did not fit as a workspace and its git file were brought together (J199), in words: on a card
// (BroughtNotices.vue) and in "Sync with git…". What is named in it others wrote: it is text, never anything else.
const props = defineProps<{ workspace: string; one: GitNotice }>()
const emit = defineEmits<{ failed: [text: string] }>()

const { load, fromData } = useWorkspaces()
const router = useRouter()
const { busy, run } = useBusy()

/** The server names the first hundred; the title counts all. */
const more = computed(() => Math.max(0, (Number.parseInt(props.one.notice.title, 10) || 0) - props.one.notice.leftOut.length))

/** The copy, of the side that something was left out of, is kept with the notice: the git host is not asked for it. */
const openCopy = () =>
  run(async () => {
    try {
      const [file] = await Promise.all([api.get<unknown>(`/workspaces/${props.workspace}/git/notices/${props.one.id}/file`), load()])
      const made = await fromData(file)
      await router.push(`/w/${made.id}`)
    } catch (failure) {
      emit('failed', `The copy was not opened. ${failure instanceof WorkspaceFileError ? failure.message : failureText(failure)}`)
    }
  })
</script>

<template>
  <div class="flex min-w-0 flex-col items-start gap-2">
    <p class="font-medium">
      {{ one.notice.title }}
      <span v-if="one.ago !== null" class="text-muted-foreground text-xs font-normal">{{ agoWords(one.ago) }}</span>
    </p>
    <p class="leading-snug">{{ one.notice.says }}</p>
    <template v-if="one.notice.leftOut.length > 0">
      <ul :aria-label="`Left out, from ${leavesOwnOut ? 'this workspace' : 'the git file'}`" class="flex w-full flex-col gap-1.5 border-l-2 pl-2.5">
        <li v-for="left in one.notice.leftOut" :key="left.entry" class="break-words">
          {{ left.says }}
          <span class="text-muted-foreground block text-xs">{{ left.why }}</span>
        </li>
      </ul>
      <p v-if="more > 0" class="text-muted-foreground text-xs">And {{ more }} more, which the copy has.</p>
    </template>
    <details v-if="one.notice.overwritten" class="w-full" :open="one.notice.leftOut.length === 0">
      <summary class="cursor-pointer">{{ one.notice.overwritten.title }}</summary>
      <ul :aria-label="`Written over by ${leavesOwnOut ? 'this workspace' : 'the git file'}`" class="mt-1 flex flex-col gap-1 border-l-2 pl-2.5">
        <li v-for="(says, at) in one.notice.overwritten.says" :key="at" class="break-words">{{ says }}</li>
      </ul>
    </details>
    <p v-if="one.file === 'gone'" class="text-muted-foreground text-xs">The copy of {{ leavesOwnOut ? 'this workspace as it was' : 'the other side' }} made room for newer ones.</p>
    <Button v-else-if="one.notice.open && one.file === 'kept'" variant="outline" size="sm" :disabled="busy" :aria-busy="busy" :class="{ 'disabled:opacity-100': busy }" @click="openCopy">
      <LoaderCircleIcon v-if="busy" class="animate-spin" aria-hidden="true" />
      Open as a workspace
    </Button>
  </div>
</template>
