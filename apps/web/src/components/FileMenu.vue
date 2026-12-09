<script setup lang="ts">
import { ref } from 'vue'
import { ChevronRightIcon, DownloadIcon, EraserIcon, FolderOpenIcon, LoaderCircleIcon, UploadIcon, UsersIcon } from '@lucide/vue'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from 'reka-ui'
import { Button } from '@/components/ui/button'
import type { MenuEntry } from '../lib/menuEntry'

// The File menu: what goes in and out of the workspace, in one place of the top bar. Import and
// Export each a list of their formats, Share, and apart at the end Clear. The parts that do them
// keep their dialogs (ImportMenu, ExportMenu, ShareMenu, ClearWorkspace): a menu's entries are
// gone once it closes, their dialogs stay open.
const props = defineProps<{
  /** None: no Import (the viewer, J80). */
  imports?: readonly MenuEntry[]
  importDisabled?: boolean
  exports: readonly MenuEntry[]
  exportDisabled?: boolean
  /** An export is being made: the button spins (docs/agents/design.md). */
  exporting?: boolean
  /** Working together (J19), where the app has it. `members`: with a server, "Share" is the workspace's members (J133). */
  share?: { on: boolean; open: () => void; members?: boolean }
  /** Start over; none for a guest. */
  clear?: { disabled: boolean; ask: () => void }
}>()

/** The entry chosen opens a dialog or a panel: the closing menu leaves the cursor to it. */
const toDialog = ref(false)
function choose(entry: { dialog?: boolean; select: () => void }) {
  toDialog.value = entry.dialog === true
  entry.select()
}

const ITEM = 'data-highlighted:bg-accent data-[state=open]:bg-accent data-disabled:pointer-events-none data-disabled:opacity-50 flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none'
const LIST = 'bg-popover text-popover-foreground ring-foreground/10 z-50 rounded-lg p-1 text-sm shadow-md ring-1'
</script>

<template>
  <DropdownMenuRoot :modal="false">
    <DropdownMenuTrigger as-child>
      <Button
        variant="ghost"
        size="sm"
        aria-label="File"
        title="Import, export, share or clear the workspace"
        class="max-lg:size-8 max-lg:px-0"
        :class="{ 'bg-accent': props.share?.on && !props.share.members }"
        :aria-busy="exporting"
      >
        <LoaderCircleIcon v-if="exporting" class="animate-spin" aria-hidden="true" />
        <FolderOpenIcon v-else aria-hidden="true" />
        <span class="max-lg:sr-only">File</span>
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        align="end"
        :side-offset="4"
        :class="[LIST, 'min-w-52']"
        @close-auto-focus="(event: Event) => toDialog && ((toDialog = false), event.preventDefault())"
      >
        <DropdownMenuSub v-if="imports">
          <DropdownMenuSubTrigger :disabled="importDisabled" :class="ITEM">
            <UploadIcon class="text-muted-foreground size-4" aria-hidden="true" />
            <span class="font-medium">Import</span>
            <ChevronRightIcon class="text-muted-foreground ml-auto size-4" aria-hidden="true" />
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent :side-offset="6" :collision-padding="8" :class="[LIST, 'min-w-64']">
              <DropdownMenuItem v-for="entry in imports" :key="entry.key" :disabled="entry.disabled" :class="ITEM" @select="choose(entry)">
                <component :is="entry.icon" class="text-muted-foreground size-4" aria-hidden="true" />
                <span class="font-medium">{{ entry.label }}</span>
                <span v-if="entry.hint" class="text-muted-foreground ml-auto text-xs">{{ entry.hint }}</span>
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger :disabled="exportDisabled || exporting" :class="ITEM">
            <DownloadIcon class="text-muted-foreground size-4" aria-hidden="true" />
            <span class="font-medium">Export</span>
            <ChevronRightIcon class="text-muted-foreground ml-auto size-4" aria-hidden="true" />
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent :side-offset="6" :collision-padding="8" :class="[LIST, 'min-w-56']">
              <DropdownMenuItem v-for="entry in exports" :key="entry.key" :disabled="entry.disabled" :class="ITEM" @select="choose(entry)">
                <component :is="entry.icon" class="text-muted-foreground size-4" aria-hidden="true" />
                <span class="font-medium">{{ entry.label }}</span>
                <span v-if="entry.hint" class="text-muted-foreground ml-auto text-xs">{{ entry.hint }}</span>
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
        <DropdownMenuItem v-if="share" :class="ITEM" @select="choose({ dialog: true, select: share.open })">
          <UsersIcon class="text-muted-foreground size-4" aria-hidden="true" />
          <span class="font-medium">Share</span>
          <span class="text-muted-foreground ml-auto text-xs">{{ share.members ? 'Who may open it' : share.on ? 'On: the link, stop' : 'Work on it together' }}</span>
        </DropdownMenuItem>
        <template v-if="clear">
          <DropdownMenuSeparator class="bg-border -mx-1 my-1 h-px" />
          <DropdownMenuItem :disabled="clear.disabled" :class="[ITEM, 'text-destructive']" @select="choose({ dialog: true, select: clear.ask })">
            <EraserIcon class="size-4" aria-hidden="true" />
            <span class="font-medium">Clear workspace</span>
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
