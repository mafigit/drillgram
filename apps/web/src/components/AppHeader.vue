<script setup lang="ts">
import { ref } from 'vue'
import { CheckIcon, ChevronRightIcon, EllipsisVerticalIcon, InfoIcon, PaletteIcon } from '@lucide/vue'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from 'reka-ui'
import { computed } from 'vue'
import { LINE_COLOUR_HEX } from '@drillgram/model'
import { RouterLink, useRoute } from 'vue-router'
import { Button } from '@/components/ui/button'
import AccessTokensDialog from './AccessTokensDialog.vue'
import AccountMenu from './AccountMenu.vue'
import AboutSite from './AboutSite.vue'
import WorkspaceMenu from './WorkspaceMenu.vue'
import { useSession } from '../composables/useSession'
import { browserOnly } from '../lib/api'
import { THEMES, useTheme } from '../composables/useTheme'
import type { Theme } from '../composables/useTheme'
import { COLOUR_PREVIEWS, useColourPreview } from '../composables/useColourPreview'
import type { ColourPreview } from '../composables/useColourPreview'
import ColourVisionFilters from './ColourVisionFilters.vue'

const props = defineProps<{
  /**
   * The name alone, no menus: for a page that is about to give way to another one (a workspace
   * that is being opened). A menu opened there would close under the hand a moment later.
   */
  plain?: boolean
  /** The viewer's (J80): the theme alone, no workspaces, no account, nothing about the site. */
  bare?: boolean
  /**
   * How wide the page's part of the bar (the editor's breadcrumb) must be before what it says
   * most is cut, in pixels (#70). The workspace's name shortens to give it that room, down to
   * its least; beyond that the page's part is cut.
   */
  room?: number
}>()

const logo = `${import.meta.env.BASE_URL}logo.svg`

const { theme, set } = useTheme()
// How the canvas is previewed (#51), a setting of this browser beside the theme: the button says when it is on.
const { preview, set: setPreview } = useColourPreview()
const previewed = computed(() => COLOUR_PREVIEWS.find((known) => known.id === preview.value && known.id !== 'none'))
/** What "Display" says beside its name (J178): the theme in use, and a colour preview while one is on. */
const displayed = computed(() => [THEMES.find((known) => known.id === theme.value)?.name, previewed.value?.name].filter(Boolean).join(', '))
/** The filter a preview draws the canvas with (main.css), for its sample in the menu. */
const sampleFilter = (id: ColourPreview) => (id === 'none' ? 'none' : id === 'greyscale' ? 'grayscale(1)' : `url(#colour-vision-${id})`)
// The workspaces and the account are for somebody who is signed in.
const { user } = useSession()
const route = useRoute()
const workspaceShown = computed(() => !!user.value && !props.plain && !props.bare && !!route.params.workspace)
/** "About this site", opened from "More". */
const about = ref(false)
</script>

<template>
  <!-- On a phone the buttons of the page take a second row: in one they would run off the screen.
       Its first row has the tighter gap: the breadcrumb needs each pixel there (#70). -->
  <header class="bg-background flex h-12 shrink-0 items-center gap-3 border-b px-3 max-sm:h-auto max-sm:flex-wrap max-sm:gap-x-2 max-sm:gap-y-1 max-sm:py-1.5">
    <!-- The app's sign and name lead back to Home (J132), but in the viewer, which has none. -->
    <component
      :is="bare ? 'div' : RouterLink"
      v-bind="bare ? {} : { to: '/', 'aria-label': 'Home', title: 'Home: all your workspaces' }"
      class="focus-visible:ring-ring/50 -m-1 flex shrink-0 items-center gap-3 rounded-md p-1 outline-none focus-visible:ring-3"
    >
      <img :src="logo" alt="" class="size-6 rounded-md" />
      <!-- On a phone and a tablet the name gives its room to the breadcrumb and the buttons; beside a
           breadcrumb, below 1280 wide too, where the editor's buttons take most of the bar (#70). -->
      <h1 class="text-sm font-semibold tracking-tight whitespace-nowrap" :class="$slots.default ? 'max-xl:sr-only' : 'max-lg:sr-only'">
        Drillgram
      </h1>
    </component>
    <!-- Which workspace is open, where one is, and the page's own part (the breadcrumb): one
         stretch of the bar, in which the workspace's name gives way to the page's part, down to
         its least (`room`). One piece on a phone too, so that the row never breaks between them. -->
    <div
      class="flex min-w-0 flex-1 items-center gap-3 max-sm:gap-2"
      :class="workspaceShown ? '[--keep:6rem] max-sm:[--keep:4.5rem] xl:[--keep:7.25rem]' : '[--keep:0px]'"
    >
      <template v-if="workspaceShown">
        <span class="text-border" :class="$slots.default ? 'max-xl:hidden' : 'max-lg:hidden'" aria-hidden="true">/</span>
        <WorkspaceMenu />
      </template>
      <span v-if="$slots.default" class="text-border max-sm:hidden" aria-hidden="true">/</span>
      <div class="min-w-0 flex-1 overflow-hidden" :style="room ? { minWidth: `min(${Math.ceil(room)}px, 100% - var(--keep))` } : undefined">
        <slot />
      </div>
    </div>
    <!-- The page's buttons close together, as one group: the header's gap between each of them
         took the breadcrumb's room on a tablet. -->
    <div v-if="$slots.actions" data-header-actions class="flex shrink-0 items-center gap-0.5 max-sm:order-last max-sm:w-full max-sm:justify-between max-sm:gap-0">
      <slot name="actions" />
    </div>
    <!-- What the page is connected to (an agent, J7): beside the theme, so on a phone it takes the
         first row, where there is room, not the second one with the page's buttons. -->
    <slot name="status" />
    <!-- The filters of the canvas's colour preview (#51): there whenever the header is. -->
    <ColourVisionFilters />
    <!-- "More" (J129): what is used less, the page's own entries (the lock), the theme, chosen and
         in use at once, how the canvas is previewed (#51, a dot on the button while a preview is
         on) and without a server the site. Each theme shows its ground and an accent. -->
    <DropdownMenuRoot v-if="!plain" :modal="false">
      <DropdownMenuTrigger as-child>
        <Button variant="ghost" size="icon" class="relative" aria-label="More" :title="previewed ? `More: the canvas ${previewed.said}` : 'More: lock, display, about'">
          <EllipsisVerticalIcon aria-hidden="true" />
          <span v-if="previewed" class="bg-foreground absolute top-1.5 right-1.5 size-1.5 rounded-full" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <!-- "About this site" takes the keyboard when it opens: the menu gives it no focus back. -->
        <DropdownMenuContent
          align="end"
          :side-offset="4"
          class="bg-popover text-popover-foreground ring-foreground/10 z-50 min-w-48 rounded-lg p-1 text-sm shadow-md ring-1"
          @close-auto-focus="(event: Event) => about && event.preventDefault()"
        >
          <slot name="more" />
          <!-- "Display" (J178): how the app looks here, the theme and the colour preview, in a list of
               their own; "More" keeps to what the page does. It says the theme in use. -->
          <DropdownMenuSeparator v-if="$slots.more" class="bg-border -mx-1 my-1 h-px" />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger class="data-highlighted:bg-accent data-[state=open]:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none">
              <PaletteIcon class="text-muted-foreground size-4" aria-hidden="true" />
              Display
              <span class="text-muted-foreground ml-auto max-w-32 truncate pl-3 text-xs">{{ displayed }}</span>
              <ChevronRightIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent
                :side-offset="6"
                :collision-padding="8"
                class="bg-popover text-popover-foreground ring-foreground/10 z-50 min-w-52 rounded-lg p-1 text-sm shadow-md ring-1"
              >
                <DropdownMenuLabel class="text-muted-foreground px-2 pt-1 pb-1.5 text-[11px] font-medium tracking-wide uppercase">Theme</DropdownMenuLabel>
                <DropdownMenuRadioGroup aria-label="Theme" :model-value="theme" @update:model-value="(chosen) => set(chosen as Theme)">
                  <DropdownMenuRadioItem
                    v-for="known in THEMES"
                    :key="known.id"
                    :value="known.id"
                    class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none"
                  >
                    <span
                      class="ring-foreground/20 grid size-4 place-items-center rounded-full ring-1"
                      :style="{ background: known.colours[0] }"
                      aria-hidden="true"
                    >
                      <span class="size-1.5 rounded-full" :style="{ background: known.colours[1] }" />
                    </span>
                    <span class="font-medium">{{ known.name }}</span>
                    <DropdownMenuItemIndicator class="ml-auto">
                      <CheckIcon class="size-4" aria-hidden="true" />
                    </DropdownMenuItemIndicator>
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator class="bg-border -mx-1 my-1 h-px" />
                <!-- The canvas as a reader without full colour vision sees it: this browser only, never the workspace. -->
                <DropdownMenuLabel class="text-muted-foreground px-2 pt-1 pb-1.5 text-[11px] font-medium tracking-wide uppercase">Colour vision</DropdownMenuLabel>
                <DropdownMenuRadioGroup aria-label="Colour vision" :model-value="preview" @update:model-value="(chosen) => setPreview(chosen as ColourPreview)">
                  <DropdownMenuRadioItem
                    v-for="known in COLOUR_PREVIEWS"
                    :key="known.id"
                    :value="known.id"
                    class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none"
                  >
                    <!-- A red and a green of the map, as this preview shows them: where they look alike, colour alone says too little. -->
                    <span class="ring-foreground/20 flex size-4 overflow-hidden rounded-full ring-1" :style="{ filter: sampleFilter(known.id) }" aria-hidden="true">
                      <span class="h-full w-1/2" :style="{ background: LINE_COLOUR_HEX.red }" />
                      <span class="h-full w-1/2" :style="{ background: LINE_COLOUR_HEX.green }" />
                    </span>
                    <span class="font-medium">{{ known.name }}</span>
                    <DropdownMenuItemIndicator class="ml-auto">
                      <CheckIcon class="size-4" aria-hidden="true" />
                    </DropdownMenuItemIndicator>
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
          <template v-if="browserOnly && !bare">
            <DropdownMenuSeparator class="bg-border -mx-1 my-1 h-px" />
            <DropdownMenuItem class="data-highlighted:bg-accent flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none" @select="about = true">
              <InfoIcon class="text-muted-foreground size-4" aria-hidden="true" />
              About this site
            </DropdownMenuItem>
          </template>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenuRoot>
    <template v-if="!plain && !bare">
      <!-- Without a server there is no account: where the diagrams are, and who runs the site. -->
      <AboutSite v-if="browserOnly" v-model:open="about" />
      <template v-else>
        <AccountMenu />
        <AccessTokensDialog />
      </template>
    </template>
  </header>
</template>
