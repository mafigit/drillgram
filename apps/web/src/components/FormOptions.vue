<script setup lang="ts">
import { computed } from 'vue'
import type { FormChoice } from '@/session/boxFormMenu'

// What a list of a form offers (session/boxFormMenu.ts): those in no group first, then each group with its own.
const props = defineProps<{ choices?: readonly FormChoice[] }>()

const single = computed(() => (props.choices ?? []).filter((choice) => choice.group === undefined))
const groups = computed(() => {
  const all = new Map<string, FormChoice[]>()
  for (const choice of props.choices ?? []) if (choice.group !== undefined) all.set(choice.group, [...(all.get(choice.group) ?? []), choice])
  return all
})
</script>

<template>
  <option v-for="{ value, label } in single" :key="value" :value="value">{{ label }}</option>
  <optgroup v-for="[group, choices] in groups" :key="group" :label="group">
    <option v-for="{ value, label } in choices" :key="value" :value="value">{{ label }}</option>
  </optgroup>
</template>
