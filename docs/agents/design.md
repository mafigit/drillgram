# Design rules

Owner's rules for how the app behaves. They hold for every feature.

## Nothing ever just sticks

- A button press gives feedback at once, in the same moment as the press: the button itself
  changes (a spinner, a pressed state), and what the press works on shows that it is being
  worked on.
- The page never freezes. Work that can take longer than a frame or two (about 50 ms) runs off
  the main thread, in a web worker, or in small steps. The layout engine's `arrange` is the
  example: `src/workers/arrange.worker.ts`, asked through `arrangeInBackground`. So is a large file in the
  import dialog, named there and not laid out in the field (`src/lib/openedFile.ts`, J197).
- One press, one piece of work: the button is disabled until its work is done, so a second
  press cannot start it again. It keeps its spinner at full strength.
- Work that can take longer than a person wants to wait has a way out, with no time limit of its
  own: the same button stops it (it says so: "Stop arranging", a square in its spinner), and
  Escape does. The work itself ends, not only the waiting for it; what it worked on is as it was,
  the button is free at once and the end is said in words. The second click of a double click
  stops nothing. An agent's call that is given up ends the work the same way. "Arrange" is the
  example (J32): its workers are ended, `arrangeThrough` with a `signal`.
- While it works, the control says so to everyone: `aria-busy="true"` on the button and on the
  part of the page that will change.
- A result moves into place; it does not jump. Cards glide to new places, after
  "Arrange" and after a step in the history (undo, redo, the timeline).
- A control whose words change by themselves (a count that comes in a moment after a change)
  keeps its width: never narrower than what it says first ("0 hints"), or a number on its icon
  that takes no room. Else the buttons beside it move, and a press meant for one lands on its
  neighbour (History pressed, Redo hit; J87, #45). Reserve no more than that: the header has no
  room to spare (J3's breadcrumb, J65's key). Its words take no pointer (`pointer-events-none`
  on the element round them, as on its icon): when they are written anew between pressing and
  letting go, WebKit takes no press at all, and the count did not open the hints (J87, #46).
- So does a bar whose buttons depend on the selection: they stay in it, disabled with a title
  that says why, rather than come and go (the canvas toolbar's Group and Delete; J2, #71).
- When the work fails or its answer no longer fits, say so in words. A press never ends in
  nothing.
- A field that should take the cursor takes it with `v-focus` (`src/lib/focus.ts`) the moment
  it appears, never with the attribute `autofocus`: WebKit honours that a frame later, after
  the next field had the cursor, and takes what was typed there (`lib/__tests__/focus.spec.ts`
  checks every template).
- No style asks an element at large whether it is the last of its parent (`> :last-child`,
  Tailwind's `space-y-*`, `-space-x-*`, `divide-y`): WebKit then works out the style of all that is
  on the canvas once more as something is laid over it or put at the end of the page, 100 ms on
  1,000 cards. Use `gap-*`, or `last:` on the items (`src/__tests__/last-child.spec.ts` checks it).

## What went wrong is said on a card

- An error is a card in the top right corner, over the page: `showError('…')` from
  `src/composables/useErrors.ts`, drawn by `ErrorCards.vue` (`role="alert"`). Not a line in the
  bar, not only the console.
- The card says what happened and, where there is one, what to do next, in a sentence.
- It goes by itself after 8 seconds, has a button to close it, and goes when what it was about
  has changed. The same words are one card.
- A card stays until its reader closes it or it is no longer so (`stays`, the third argument) where
  it names work that was lost, or that is not saved: 8 seconds are soon missed.
- Where the person has to do something to go on, the card has the button for it, "Try again" (the
  second argument of `showError`). Such a card does not go by itself, and since it can be closed,
  the page offers the same way on (J189 is the example).
- The exception is a field of a form: what is wrong with what was typed stands at that field
  (the import dialog). There too a part of the app that did not come is said, with "Try again" beside
  it (J195): the dialog lies over the cards.
- A part of the app that comes later (`import()`) is loaded through `part` in `src/lib/partArriving.ts`:
  its failure is for the person (`PartNotLoaded`), and the page is not loaded anew over what was typed.
- Respect `prefers-reduced-motion`: keep the sign that something is working (the spinner), drop
  the movement.

## How to test it

- The journey records `aria-busy` with `editor.recordAttribute` before the press and expects
  `['true', 'false']`. A browser only notes a value the page had the time to show, so a handler
  that blocks the page fails this (J32 is the example).
