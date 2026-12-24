import './assets/main.css'
import { createApp } from 'vue'
import App from './App.vue'
import { applyTheme } from './composables/useTheme'
import { startCore } from './lib/core'
import { adoptFormerKeys } from './lib/formerKeys'
import router from './router'

// Before anything reads what the browser has saved: what an earlier name of the app left there.
adoptFormerKeys()
// The chosen theme, on every page from the first (useTheme.ts).
applyTheme()
// The core in Rust, which workspaces open on (lib/core.ts): on its way beside the rest of the app.
startCore()

const app = createApp(App)

app.use(router)

app.mount('#app')
