import { ref } from 'vue'

/**
 * Whether "Access tokens" (J201) is open. The account menu opens it, and the page it is on shows it: Home folds
 * the sidebar with that menu away on a narrow window, and a token that is told once would go with it.
 */
export const accessTokensOpen = ref(false)
