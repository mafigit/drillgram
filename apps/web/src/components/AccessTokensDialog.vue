<script setup lang="ts">
import { onBeforeUnmount, shallowRef, watch } from 'vue'
import { LoaderCircleIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { accessTokensOpen as open } from '../composables/useAccessTokens'
import { accessTokens } from '../lib/accessTokensArriving'
import { PartNotLoaded, tryAgain } from '../lib/partArriving'

// "Access tokens" of the account menu (J201): with one, an agent works in the person's workspaces without an open tab. This is
// its frame, open at the press; what is in it comes later (AccessTokens.vue).

const inside = shallowRef<Awaited<ReturnType<typeof accessTokens>>>()
const notCome = shallowRef<PartNotLoaded>()
async function fill() {
  notCome.value = undefined
  try {
    inside.value = await accessTokens()
  } catch (failure) {
    if (!(failure instanceof PartNotLoaded)) throw failure
    notCome.value = failure
  }
}
watch(open, (now) => {
  if (now && !inside.value) void fill()
})
// The page is left: the next one does not begin with it.
onBeforeUnmount(() => (open.value = false))
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg" :aria-busy="!inside && !notCome">
      <DialogHeader>
        <DialogTitle>Access tokens</DialogTitle>
        <DialogDescription>
          With a token, an AI agent works in your workspaces over MCP, also when you do not have Drillgram open. It sees all that you can open, and changes something only if you let it.
        </DialogDescription>
      </DialogHeader>

      <component :is="inside" v-if="inside" />
      <div v-else-if="notCome" class="grid justify-items-start gap-2">
        <p role="alert" class="text-destructive leading-snug">{{ notCome.message }}</p>
        <Button variant="outline" size="sm" @click="tryAgain(notCome, fill)">Try again</Button>
      </div>
      <p v-else role="status" class="text-muted-foreground flex items-center gap-2">
        <LoaderCircleIcon class="size-4 animate-spin" aria-hidden="true" />
        Looking for your tokens
      </p>
    </DialogContent>
  </Dialog>
</template>
