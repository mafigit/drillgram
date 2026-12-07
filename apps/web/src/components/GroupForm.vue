<script setup lang="ts">
import { computed, ref } from 'vue'
import { Trash2Icon, UngroupIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { vFocus } from '@/lib/focus'
import { GROUP_STYLES, LINE_COLOURS } from '@drillgram/model'
import type { FrameLook, GroupStyle, LineColour } from '@drillgram/model'
import { GROUP_STYLE, GROUP_STYLE_CLOUDS } from './canvas/groupStyles'

// A frame around cards of a view (a group): its name and, in a few words, what it is, as a
// deployment diagram says of a node ("Deployment Node: Azure App Service"). The same form puts
// the selected cards in a frame (a new one, or one the view has) and changes a frame. A frame
// can be drawn as a cloud draws such a frame, a VPC or a namespace (J77): its style. Its colour
// and how strongly that fills it (J86) go over any style's.
const props = defineProps<{
  /** The frames the view has, to join one. Not asked for when a frame is edited. */
  existing?: { id: string; name: string }[]
  /** The frame being changed: the form starts with what it says. */
  edit?: { name: string; type?: string; style?: GroupStyle; parent?: string; colour?: LineColour; opacity?: number }
  /** The frames a frame that is changed can stand in (J79): not itself, nor one inside it. */
  frames?: { id: string; name: string }[]
  /**
   * A selected card stands in a frame: the form offers to take the selection out of there. Here
   * and not as a button of the toolbar, whose buttons would move when it came and went (#71).
   */
  ungroup?: boolean
}>()
const emit = defineEmits<{
  /** `parent` only when a frame is changed: the frame it stands in, `''` none. `look.opacity` only once it was set. */
  submit: [name: string, what: string, style: GroupStyle | '', parent: string | undefined, look: FrameLook]
  remove: []
  ungroup: []
}>()

const NEW = ''
/** The name of the frame to join, or `NEW`. */
const joined = ref(NEW)
const name = ref(props.edit?.name ?? '')
const what = ref(props.edit?.type ?? '')
const style = ref<GroupStyle | ''>(props.edit?.style ?? '')
const parent = ref(props.edit?.parent ?? '')
const colour = ref<LineColour | ''>(props.edit?.colour ?? '')
/** A frame with no opacity of its own has its usual tint; the slider starts at a light one. */
const opacity = ref(props.edit?.opacity ?? 10)
const opacitySet = ref(props.edit?.opacity !== undefined)
const colourName = (c: LineColour | '') => (c ? c[0]!.toUpperCase() + c.slice(1) : 'No colour')
const joining = computed(() => joined.value !== NEW)
// A frame with a style needs no title of its own: it is then named after its style.
const ready = computed(() => joining.value || name.value.trim() !== '' || style.value !== '')
const styles = GROUP_STYLE_CLOUDS.map((cloud) => ({ cloud, styles: GROUP_STYLES.filter((s) => GROUP_STYLE[s].cloud === cloud) }))

function submit() {
  if (!ready.value) return
  if (joining.value) emit('submit', joined.value, '', '', undefined, {})
  else {
    const look: FrameLook = { colour: colour.value, ...(opacitySet.value && { opacity: opacity.value }) }
    emit('submit', name.value.trim() || GROUP_STYLE[style.value as GroupStyle].label, what.value, style.value, props.edit ? parent.value : undefined, look)
  }
}
</script>

<template>
  <form :aria-label="edit ? 'Edit the group' : 'Group the selection'" class="flex w-64 flex-col gap-2.5" @submit.prevent="submit">
    <select
      v-if="!edit && existing && existing.length > 0"
      v-model="joined"
      aria-label="Group"
      class="border-input bg-background h-9 rounded-lg border px-2 text-sm outline-none"
    >
      <option :value="NEW">New group</option>
      <option v-for="group in existing" :key="group.id" :value="group.name">{{ group.name }}</option>
    </select>
    <template v-if="!joining">
      <Input v-model="name" v-focus aria-label="Title" placeholder="Title, e.g. prod-appsvc-shop" autocomplete="off" class="h-9" />
      <Input v-model="what" aria-label="What it is" placeholder="What it is, e.g. Deployment Node: Azure App Service" class="h-9" />
      <select v-model="style" aria-label="Style" class="border-input bg-background h-9 rounded-lg border px-2 text-sm outline-none">
        <option value="">Plain frame</option>
        <optgroup v-for="group in styles" :key="group.cloud" :label="group.cloud">
          <option v-for="each in group.styles" :key="each" :value="each">{{ GROUP_STYLE[each].label }}</option>
        </optgroup>
      </select>
      <div role="radiogroup" aria-label="Colour" class="flex items-center gap-1.5 px-1 py-0.5">
        <button
          v-for="each in ['', ...LINE_COLOURS] as const"
          :key="each || 'none'"
          type="button"
          role="radio"
          :aria-checked="colour === each"
          :aria-label="colourName(each)"
          :title="colourName(each)"
          class="line-swatch"
          :class="{ 'is-none': !each }"
          :style="each ? { background: `var(--line-${each})` } : undefined"
          @click="colour = each"
        />
      </div>
      <label class="flex items-center gap-2 px-1 text-sm">
        <span class="text-muted-foreground">Opacity</span>
        <input
          v-model.number="opacity"
          type="range"
          min="0"
          max="100"
          step="5"
          aria-label="Opacity"
          title="How strongly the colour fills the frame"
          class="accent-primary min-w-0 flex-1"
          @input="opacitySet = true"
        />
        <output class="w-10 text-right tabular-nums">{{ opacitySet ? `${opacity}%` : 'Usual' }}</output>
      </label>
      <select v-if="edit" v-model="parent" aria-label="Inside" title="The frame it stands in" class="border-input bg-background h-9 rounded-lg border px-2 text-sm outline-none">
        <option value="">No frame</option>
        <option v-for="frame in frames ?? []" :key="frame.id" :value="frame.id">{{ frame.name }}</option>
      </select>
    </template>
    <div class="flex items-center gap-2">
      <Button v-if="edit" type="button" variant="ghost" size="sm" class="text-muted-foreground" aria-label="Delete the group" title="Delete the group: its cards stay" @click="emit('remove')">
        <Trash2Icon aria-hidden="true" />
        Delete
      </Button>
      <Button v-else-if="ungroup" type="button" variant="ghost" size="sm" class="text-muted-foreground" title="Take the selected cards out of their frames" @click="emit('ungroup')">
        <UngroupIcon aria-hidden="true" />
        Ungroup
      </Button>
      <Button type="submit" size="sm" class="ml-auto" :disabled="!ready">{{ edit ? 'Save' : 'Group' }}</Button>
    </div>
  </form>
</template>
