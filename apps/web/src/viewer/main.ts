import '../assets/main.css'
import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import ViewerApp from './ViewerApp.vue'
import OpenWorkspace from '../pages/OpenWorkspace.vue'

// The viewer (J80): one diagram file, read-only, on a page of its own or in a frame of
// somebody's page (embed.js). The file is named by `?src=`; the open view is in the address
// after "#", so a static host needs nothing but the files.
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    // Until the file is read; then the view it opens on (ViewerApp.vue).
    { path: '/', component: OpenWorkspace },
    { path: '/w/:workspace', component: OpenWorkspace },
    { path: '/w/:workspace/view/:viewId', component: OpenWorkspace, props: true },
    { path: '/:unknown(.*)*', redirect: '/' },
  ],
})

createApp(ViewerApp).use(router).mount('#app')
