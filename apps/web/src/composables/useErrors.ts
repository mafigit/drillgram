import { readonly, ref, toValue } from 'vue'

// What went wrong is said on a card in the top right corner (components/ErrorCards.vue), as
// other apps do it: over the page, so it is seen wherever the eye is, and gone by itself.
// One list for the whole app: anything may say that something failed.

export interface ErrorCard {
  id: number
  /** A function where the words change with what they are about: the card says what is so now. */
  text: string | (() => string)
  /** The way on, a button on the card: "Try again". */
  action?: ErrorAction
  /** It is true until somebody says otherwise: neither time nor a change of the diagram takes it away. */
  stays?: true
}

export interface ErrorAction {
  label: string
  press: () => void
  /** It was pressed, and what it does takes a while. */
  busy?: () => boolean
}

/** How long a card stays when nobody closes it, in ms. Long enough to read two lines. */
export const ERROR_STAYS = 8000
/** More cards than this are not read: the oldest makes room. */
const MOST = 4

const errors = ref<ErrorCard[]>([])
const timers = new Map<number, ReturnType<typeof setTimeout>>()
let next = 1

/** Close a card. */
export function dismissError(id: number): void {
  clearTimeout(timers.get(id))
  timers.delete(id)
  errors.value = errors.value.filter((card) => card.id !== id)
}

/**
 * Say that something went wrong. The same words are on one card only, which then stays longer. A
 * card with something to press does not go by itself, and one that `stays` not with a change of the
 * diagram either: it is closed by its reader, or by who said it. Gives what closes the card.
 */
export function showError(text: ErrorCard['text'], action?: ErrorAction, stays = false): () => void {
  const same = errors.value.find((card) => toValue(card.text) === toValue(text))
  const card: ErrorCard = { id: same?.id ?? next++, text, ...(action && { action }), ...(stays && { stays }) }
  errors.value = same ? errors.value.map((old) => (old === same ? card : old)) : [...errors.value, card]
  clearTimeout(timers.get(card.id))
  if (!action && !stays) timers.set(card.id, setTimeout(() => dismissError(card.id), ERROR_STAYS))
  // One that stays makes room only for others that do.
  const byAge = [...errors.value.filter((old) => !old.stays), ...errors.value.filter((old) => old.stays)]
  for (const old of byAge.slice(0, Math.max(0, byAge.length - MOST))) dismissError(old.id)
  return () => dismissError(card.id)
}

/** Close the cards: what they were about is no longer so. One that stays is about something else. */
export function clearErrors(): void {
  for (const card of errors.value) if (!card.stays) dismissError(card.id)
}

export function useErrors() {
  return { errors: readonly(errors), dismiss: dismissError }
}
