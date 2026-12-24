<script setup lang="ts">
import { LoaderCircleIcon } from '@lucide/vue'
import { coreState } from '../lib/core'

// A workspace is on its way: said the moment it is asked for, and until the editor stands there.
</script>

<template>
  <p role="status" class="text-muted-foreground flex items-center gap-2 text-sm">
    <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
    {{ coreState === 'loading' ? 'Opening the workspace. Drillgram is still loading.' : 'Opening the workspace' }}
  </p>
</template>
