// A lesson's text on a touch screen (#57), where its step or hint has no text of its own for it
// (`Step.touch`): a finger taps, where a mouse presses or clicks. The keys of a keyboard keep
// their verb: "press Delete" says what a keyboard does.

/** The keys a text may name after "press": those keep the word. */
const KEYS = 'Delete|Escape|Esc|Enter|Return|Backspace|Tab|Shift|Ctrl|Cmd|Alt|Option|Space'
const PRESS = new RegExp(`\\b[Pp]ress(?:es|ed|ing)?\\b(?!\\s+\\**(?:${KEYS})\\b)`, 'g')
const CLICK = /\b(?:[Dd]ouble-)?[Cc]lick(?:s|ed|ing)?\b/g

/** "Tap" in the place of a word that presses or clicks, of its case and ending; "double-" stays. */
function tap(word: string): string {
  const double = /^[Dd]ouble-/.exec(word)?.[0] ?? ''
  const rest = word.slice(double.length)
  const suffix = rest.replace(/^(?:[Pp]ress|[Cc]lick)/, '')
  const ending = suffix === 'es' || suffix === 's' ? 's' : suffix === 'ed' ? 'ped' : suffix === 'ing' ? 'ping' : ''
  const verb = `tap${ending}`
  if (double) return `${double}${verb}`
  return rest[0] === rest[0]!.toUpperCase() ? `T${verb.slice(1)}` : verb
}

/** A text for a finger: taps where it presses or clicks, double-taps where it double-clicks. */
export const forTouch = (text: string): string => text.replace(PRESS, tap).replace(CLICK, tap)
