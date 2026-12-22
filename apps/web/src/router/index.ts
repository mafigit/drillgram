import { shallowRef } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import type { RouteLocationNormalized } from 'vue-router'
import { useSession } from '../composables/useSession'
import { useWorkspaces } from '../composables/useWorkspaces'
import { mayLeave } from '../lib/agentSharing'
import { browserOnly } from '../lib/api'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/login', name: 'login', component: () => import('../pages/SignIn.vue') },
    // Home (J132): the workspaces one opened last, one starred, all of them and a search.
    { path: '/', name: 'home', component: () => import('../pages/HomePage.vue'), props: { section: 'home' }, meta: { home: true } },
    { path: '/favourites', name: 'favourites', component: () => import('../pages/HomePage.vue'), props: { section: 'favourites' }, meta: { home: true } },
    { path: '/browse', name: 'browse', component: () => import('../pages/HomePage.vue'), props: { section: 'browse' }, meta: { home: true } },
    { path: '/search', name: 'search', component: () => import('../pages/HomePage.vue'), props: { section: 'search' }, meta: { home: true } },
    // Spaces (J133): the server's alone; without one nobody else could reach them.
    ...(browserOnly
      ? []
      : [
          { path: '/spaces', name: 'spaces', component: () => import('../pages/HomePage.vue'), props: { section: 'spaces' }, meta: { home: true } },
          {
            path: '/spaces/:space',
            name: 'space',
            component: () => import('../pages/HomePage.vue'),
            props: (route: RouteLocationNormalized) => ({ section: 'space', space: String(route.params.space) }),
            meta: { home: true },
          },
          // A view or invite link to a workspace (J137): signed in first, like every page.
          { path: '/join/:token', name: 'join', component: () => import('../pages/JoinPage.vue'), props: true },
        ]),
    { path: '/w/:workspace', name: 'workspace', component: () => import('../pages/WorkspacePage.vue'), props: true },
    { path: '/w/:workspace/view/:viewId', name: 'view', component: () => import('../pages/WorkspacePage.vue'), props: true },
    { path: '/users', name: 'users', component: () => import('../pages/UsersPage.vue'), meta: { admin: true } },
    // A workspace somebody else shares, by its link (collab/, J19): in the app without a server.
    // With one, working together is by account (J134): an old link leads to the start.
    ...(browserOnly
      ? [
          { path: '/s/:room', name: 'shared', component: () => import('../pages/SharedPage.vue'), props: true },
          { path: '/s/:room/view/:viewId', name: 'shared-view', component: () => import('../pages/SharedPage.vue'), props: true },
        ]
      : []),
    { path: '/:unknown(.*)*', redirect: '/' },
  ],
})

// With an agent connected to the open workspace (J7), leaving it ends the agent's connection:
// asked first, for every way out (the workspace menu, a link, the browser's back button),
// out of a shared session too. A workspace that was just deleted is left without a question.
router.beforeEach((to, from) => {
  const { workspaces } = useWorkspaces()
  return mayLeave(to, from, (place) => from.params.room !== undefined || workspaces.value.some((known) => known.id === place))
})

// Nobody uses the app without being signed in. The server is asked once who that is; when it
// does not answer, the page that was asked for says so (it asks again itself).
router.beforeEach(async (to) => {
  const { user, load } = useSession()
  if (user.value === undefined) {
    try {
      await load()
    } catch {
      return true
    }
  }
  if (to.name === 'login') {
    // Signed in already: on to where the sign-in was meant to lead.
    return user.value ? next(to.query.next) : true
  }
  if (!user.value) return { name: 'login', query: to.fullPath === '/' ? {} : { next: to.fullPath } }
  if (to.meta.admin && user.value.role !== 'admin') return '/'
  return true
})

// A page of the app that a later deploy took away (J72): index.html loads the app anew, at the
// address that was asked for while the page loads, not at the one being left: a workspace opened
// from Home opens, not Home again. The last guard: the ones before may still say no.
type Going = { drillgramGoingTo?: string }
/** On the way to a workspace whose page has not come yet: App.vue says so. */
export const goingToWorkspace = shallowRef(false)
router.beforeEach((to, from) => {
  ;(window as Going).drillgramGoingTo = router.resolve(to).href
  goingToWorkspace.value = to.params.workspace !== undefined && to.params.workspace !== from.params.workspace
})
const arrived = () => {
  ;(window as Going).drillgramGoingTo = undefined
  goingToWorkspace.value = false
}
router.afterEach(arrived)
router.onError(arrived)

/** Where to go after a sign-in: an address of this app, never one somebody else's link names. */
export function next(wanted: unknown): string {
  return typeof wanted === 'string' && wanted.startsWith('/') && !wanted.startsWith('//') && !wanted.startsWith('/login') ? wanted : '/'
}

export default router
