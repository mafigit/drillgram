<script setup lang="ts">
import { computed } from 'vue'
import { PopoverDescription, PopoverHeader, PopoverTitle } from '@/components/ui/popover'
import type { MemberRole } from '../collab/mesh'
import { useWorkspaces } from '../composables/useWorkspaces'
import LinksPanel from './LinksPanel.vue'
import MemberList from './MemberList.vue'

// "Share" with a server (J134, #86): who may open the workspace, and what they may do. Its
// owner finds a user by name or address and gives them a role, changes it, or takes them
// out; the others see the list. Whoever has the workspace open is in it with the others. Its
// owner may give out a view link or an invite link instead of a name (LinksPanel.vue, J137). A
// workspace in a space is open to the space's members too (J133).
const props = defineProps<{ workspace: string; role?: MemberRole }>()
const { workspaces } = useWorkspaces()
const space = computed(() => workspaces.value.find((known) => known.id === props.workspace)?.space ?? null)
</script>

<template>
  <PopoverHeader>
    <PopoverTitle>Members</PopoverTitle>
    <PopoverDescription class="leading-snug">
      Who may open this workspace. Whoever has it open works in it with you, live: an editor changes it, a viewer looks.
      <template v-if="space"> The members of the space "{{ space.name }}" may open it too, with their role there.</template>
    </PopoverDescription>
  </PopoverHeader>
  <MemberList :path="`/workspaces/${workspace}`" noun="workspace" :owner="role === 'owner'" />
  <LinksPanel v-if="role === 'owner'" :workspace="workspace" />
</template>
