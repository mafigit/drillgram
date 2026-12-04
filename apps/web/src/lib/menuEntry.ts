import type { Component } from 'vue'

/** An entry of the File menu (FileMenu.vue), given by the part of the editor that does it. */
export type MenuEntry = {
  key: string
  icon: Component
  label: string
  hint?: string
  disabled?: boolean
  /** It opens a dialog: the closing menu leaves the cursor to the dialog's field. */
  dialog?: boolean
  select: () => void
}
