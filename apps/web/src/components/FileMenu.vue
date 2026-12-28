<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRightIcon, DownloadIcon, EraserIcon, FolderOpenIcon, GitBranchIcon, LoaderCircleIcon, UploadIcon, UsersIcon } from '@lucide/vue'
import {
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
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
import { otherFormats } from '../lib/formatsArriving'

// The File menu: what goes in and out of the workspace, in one place of the top bar. Import and
// Export each a list of their formats, Share, Sync with git, and apart at the end Clear. The parts that do them
// keep their dialogs (ImportMenu, ExportMenu, ShareMenu, SyncGitDialog, ClearWorkspace): a menu's entries are
// gone once it closes, their dialogs stay open.
const props = defineProps<{
  /** None: no Import (the viewer, J80). */
  imports?: readonly MenuEntry[]
  importDisabled?: boolean
  exports: readonly MenuEntry[]
  exportDisabled?: boolean
  /** An export is being made: the button spins (docs/agents/design.md). */
  exporting?: boolean
  /** Working together (J19), where the app has it. `members`: with a server, "Share" is the workspace's members (J134). */
  share?: { on: boolean; open: () => void; members?: boolean }
  /** Kept in a git repository as well (J199); none where the server, or the browser in its place, keeps none. */
  git?: { hint?: string; open: () => void; ahead: () => void }
  /** Start over; none for a guest. */
  clear?: { disabled: boolean; ask: () => void }
}>()

/** Import's entries in their groups (J162), in the order they come; an entry of no group is a group of one without a name. */
const importGroups = computed(() => {
  const groups: { name?: string; entries: MenuEntry[] }[] = []
  for (const entry of props.imports ?? []) {
    const last = groups.at(-1)
    if (last && last.name === entry.group) last.entries.push(entry)
    else groups.push({ name: entry.group, entries: [entry] })
  }
  return groups
})

/** What reads and writes the formats, and what is in "Sync with git…", comes as the menu opens, to be there once it is chosen; whoever needs it says if it does not come. */
function ahead(open: boolean) {
  if (!open) return
  void otherFormats().catch(() => {})
  props.git?.ahead()
}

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
  <DropdownMenuRoot :modal="false" @update:open="ahead">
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
            <!-- Never wider than the screen (J163): a hint wraps rather than run past its edge. -->
            <DropdownMenuSubContent :side-offset="6" :collision-padding="8" :class="[LIST, 'max-w-[calc(100vw-1rem)] min-w-64']">
              <DropdownMenuGroup
                v-for="(group, at) in importGroups"
                :key="group.name ?? at"
                :aria-labelledby="group.name ? `import-group-${at}` : undefined"
                :class="at > 0 && 'mt-1 border-t pt-1'"
              >
                <DropdownMenuLabel v-if="group.name" :id="`import-group-${at}`" class="text-muted-foreground px-2 pt-1 pb-0.5 text-xs font-medium">{{ group.name }}</DropdownMenuLabel>
                <DropdownMenuItem v-for="entry in group.entries" :key="entry.key" :disabled="entry.disabled" :class="ITEM" @select="choose(entry)">
                  <component :is="entry.icon" class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                  <span class="shrink-0 font-medium">{{ entry.label }}</span>
                  <span v-if="entry.hint" class="text-muted-foreground ml-auto min-w-0 text-right text-xs">{{ entry.hint }}</span>
                </DropdownMenuItem>
              </DropdownMenuGroup>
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
        <DropdownMenuItem v-if="git" :class="ITEM" @select="choose({ dialog: true, select: git.open })">
          <GitBranchIcon class="text-muted-foreground size-4" aria-hidden="true" />
          <span class="font-medium">Sync with git…</span>
          <span v-if="git.hint" class="text-muted-foreground ml-auto text-xs">{{ git.hint }}</span>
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
