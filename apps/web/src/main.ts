import './assets/main.css'
import { createApp } from 'vue'
import App from './App.vue'
import { applyTheme } from './composables/useTheme'
import { CORE_LOG, startCore } from './lib/core'
import { adoptFormerKeys } from './lib/formerKeys'
import router from './router'

// Before anything reads what the browser has saved: what an earlier name of the app left there.
adoptFormerKeys()
// The chosen theme, on every page from the first (useTheme.ts).
applyTheme()
// The core in Rust, where workspaces open on it (lib/core.ts): on its way beside the rest of the app.
if (CORE_LOG) startCore()
// The core in Rust beside the model, where the build says so (lib/coreBeside.ts). Not in a build
// without it: this branch and the core's file are left out of that. Where workspaces open on the
// core, the model is beside it instead (lib/modelBeside.ts).
if (import.meta.env.VITE_CORE_BESIDE === '1' && !CORE_LOG) void import('./lib/coreLoad').then(({ loadCoreBeside }) => loadCoreBeside())

const app = createApp(App)

app.use(router)

app.mount('#app')
