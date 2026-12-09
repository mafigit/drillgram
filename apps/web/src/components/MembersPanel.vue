<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { LoaderCircleIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PopoverDescription, PopoverHeader, PopoverTitle } from '@/components/ui/popover'
import type { MemberRole } from '../collab/mesh'
import { useBusy } from '../composables/useBusy'
import { showError } from '../composables/useErrors'
import { useSession } from '../composables/useSession'
import { api, ApiError } from '../lib/api'

// "Share" with a server (J133, #86): who may open the workspace, and what they may do. Its
// owner finds a user by name or address and gives them a role, changes it, or takes them
// out; the others see the list. Whoever has the workspace open is in it with the others: there
// is no link to give.
const props = defineProps<{ workspace: string; role?: MemberRole }>()
const { user } = useSession()

type Member = { userId: string; email: string; name: string; role: MemberRole }
type Person = { id: string; name: string; email: string }
const ROLES: { value: MemberRole; label: string }[] = [
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
  { value: 'owner', label: 'Owner' },
]
const owner = computed(() => props.role === 'owner')

const members = ref<Member[]>()
/** The member whose role or membership is being changed. */
const changing = ref<string>()
const said = (failure: unknown, otherwise: string) => showError(failure instanceof ApiError ? failure.message : otherwise)

async function load() {
  try {
    members.value = await api.get<Member[]>(`/workspaces/${props.workspace}/members`)
  } catch (failure) {
    members.value = []
    said(failure, 'The members could not be read. Try again in a moment.')
  }
}
onMounted(load)

async function setRole(member: Member, role: MemberRole) {
  changing.value = member.userId
  try {
    await api.put(`/workspaces/${props.workspace}/members/${member.userId}`, { role })
    await load()
  } catch (failure) {
    said(failure, 'The role could not be changed. Try again in a moment.')
    await load()
  } finally {
    changing.value = undefined
  }
}

async function remove(member: Member) {
  changing.value = member.userId
  try {
    await api.delete(`/workspaces/${props.workspace}/members/${member.userId}`)
    await load()
  } catch (failure) {
    said(failure, 'They could not be taken out. Try again in a moment.')
  } finally {
    changing.value = undefined
  }
}

// Adding: a part of a name or an address finds users, as one types.
const typed = ref('')
const role = ref<MemberRole>('editor')
const found = ref<Person[]>([])
const { busy: adding, run } = useBusy()
let asked = 0
watch(typed, async (text) => {
  const mine = ++asked
  if (text.trim().length < 2) return (found.value = [])
  try {
    const people = await api.get<Person[]>(`/people?q=${encodeURIComponent(text.trim())}`)
    if (mine === asked) found.value = people.filter((person) => !members.value?.some((member) => member.userId === person.id) && person.email !== text.trim().toLowerCase())
  } catch {
    if (mine === asked) found.value = []
  }
})
function pick(person: Person) {
  typed.value = person.email
  found.value = []
}

const add = () =>
  run(async () => {
    const email = typed.value.trim()
    if (email === '') return
    try {
      await api.post(`/workspaces/${props.workspace}/members`, { email, role: role.value })
      typed.value = ''
      found.value = []
      await load()
    } catch (failure) {
      said(failure, 'They could not be added. Try again in a moment.')
    }
  })
</script>

<template>
  <PopoverHeader>
    <PopoverTitle>Members</PopoverTitle>
    <PopoverDescription class="leading-snug">
      Who may open this workspace. Whoever has it open works in it with you, live: an editor changes it, a viewer looks.
    </PopoverDescription>
  </PopoverHeader>
  <p v-if="members === undefined" role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
    <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
    Loading the members
  </p>
  <ul v-else aria-label="Members" class="flex max-h-60 flex-col gap-1.5 overflow-auto" :aria-busy="changing !== undefined">
    <li v-for="member in members" :key="member.userId" class="flex items-center gap-2">
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-medium">
          {{ member.name || member.email }}<span v-if="member.userId === user?.id" class="text-muted-foreground text-xs font-normal"> (you)</span>
        </p>
        <p class="text-muted-foreground truncate text-xs">{{ member.email }}</p>
      </div>
      <template v-if="owner">
        <select
          :value="member.role"
          :aria-label="`Role of ${member.name || member.email}`"
          :disabled="changing !== undefined"
          class="border-input bg-background h-8 rounded-lg border px-1.5 text-sm outline-none"
          @change="setRole(member, ($event.target as HTMLSelectElement).value as MemberRole)"
        >
          <option v-for="one in ROLES" :key="one.value" :value="one.value">{{ one.label }}</option>
        </select>
        <Button
          variant="ghost"
          size="icon"
          :aria-label="`Remove ${member.name || member.email}`"
          :title="`Take ${member.name || member.email} out of this workspace`"
          :disabled="changing !== undefined"
          :aria-busy="changing === member.userId"
          @click="remove(member)"
        >
          <LoaderCircleIcon v-if="changing === member.userId" class="animate-spin" aria-hidden="true" />
          <XIcon v-else aria-hidden="true" />
        </Button>
      </template>
      <span v-else class="text-muted-foreground text-xs capitalize">{{ member.role }}</span>
    </li>
  </ul>
  <form v-if="owner" aria-label="Add a member" class="flex flex-col gap-2" :aria-busy="adding" @submit.prevent="add">
    <div class="relative">
      <Input
        v-model="typed"
        role="combobox"
        aria-label="Name or e-mail address"
        aria-autocomplete="list"
        aria-controls="members-found"
        :aria-expanded="found.length > 0"
        autocomplete="off"
        placeholder="Name or e-mail address"
        class="h-9"
      />
      <ul v-if="found.length > 0" id="members-found" role="listbox" aria-label="Users found" class="bg-popover absolute inset-x-0 top-full z-10 mt-1 max-h-48 overflow-auto rounded-lg border p-1 shadow-md">
        <li v-for="person in found" :key="person.id" role="option" aria-selected="false" class="hover:bg-accent cursor-pointer rounded-md px-2 py-1 text-sm" @mousedown.prevent="pick(person)">
          {{ person.name || person.email }} <span class="text-muted-foreground text-xs">{{ person.email }}</span>
        </li>
      </ul>
    </div>
    <div class="flex items-center gap-2">
      <select v-model="role" aria-label="Role" class="border-input bg-background h-9 flex-1 rounded-lg border px-2 text-sm outline-none">
        <option v-for="one in ROLES" :key="one.value" :value="one.value">{{ one.label }}</option>
      </select>
      <Button type="submit" :disabled="adding || typed.trim() === ''" :aria-busy="adding" :class="{ 'disabled:opacity-100': adding }">
        <LoaderCircleIcon v-if="adding" class="animate-spin" aria-hidden="true" />
        Add
      </Button>
    </div>
  </form>
</template>
