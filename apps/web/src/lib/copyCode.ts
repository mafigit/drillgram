import { h, render } from 'vue'
import type { Directive } from 'vue'
import CodeCopy from '@/components/CodeCopy.vue'

// `v-copy-code` on an element whose HTML is a rendered text (`v-html`, lib/markdown.ts): each
// block of code in it gets a button that copies it (#57: the C4 course shows a Compose file to
// paste into "Compare with Docker Compose"). The block is wrapped in `.code-block` (main.css),
// the button stands in its top right corner. The HTML is put in anew only when the text changes:
// then the buttons of the old text, no longer on the page, are unmounted and the new blocks get
// theirs; a block that is still there keeps its button.

const hosts = new WeakMap<HTMLElement, HTMLElement[]>()

/** The code of a block as it is written: without the line break Markdown ends it with. */
export function codeOf(block: HTMLElement): string {
  return (block.textContent ?? '').replace(/\n$/, '')
}

function addButtons(element: HTMLElement) {
  const added: HTMLElement[] = []
  for (const block of element.querySelectorAll<HTMLElement>('pre')) {
    if (block.parentElement?.classList.contains('code-block')) continue
    const wrapper = document.createElement('div')
    wrapper.className = 'code-block'
    block.replaceWith(wrapper)
    wrapper.append(block)
    const host = document.createElement('div')
    host.className = 'code-block-copy'
    wrapper.append(host)
    render(h(CodeCopy, { code: () => codeOf(block) }), host)
    added.push(host)
  }
  hosts.set(element, [...(hosts.get(element) ?? []), ...added])
}

function removeButtons(element: HTMLElement, gone: (host: HTMLElement) => boolean = () => true) {
  const all = hosts.get(element) ?? []
  for (const host of all.filter(gone)) render(null, host)
  hosts.set(element, all.filter((host) => !gone(host)))
}

export const vCopyCode: Directive<HTMLElement> = {
  mounted: addButtons,
  updated: (element) => {
    removeButtons(element, (host) => !host.isConnected)
    addButtons(element)
  },
  beforeUnmount: (element) => removeButtons(element),
}
