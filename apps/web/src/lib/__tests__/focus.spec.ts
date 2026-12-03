import { describe, expect, it, afterEach } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineComponent, h, withDirectives } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { vFocus } from '../focus'

const mounted: VueWrapper[] = []
afterEach(() => mounted.splice(0).forEach((wrapper) => wrapper.unmount()))

/** A form of two fields; the first has `v-focus` with the value and modifiers given. */
function form(value?: boolean, modifiers: Record<string, boolean> = {}) {
  const wrapper = mount(
    defineComponent({
      render: () =>
        h('form', [withDirectives(h('input', { name: 'first', value: 'Online Shop' }), [[vFocus, value, '', modifiers]]), h('input', { name: 'second' })]),
    }),
    { attachTo: document.body },
  )
  mounted.push(wrapper)
  return wrapper
}

describe('v-focus', () => {
  it('gives the field the cursor as soon as it is in the page, not a frame later', () => {
    form()
    // Asked at once, before any frame: what is typed from now on goes into this field.
    expect((document.activeElement as HTMLInputElement | null)?.name).toBe('first')
  })

  it('selects what the field holds with .select, and leaves the cursor where it is with false', () => {
    form(undefined, { select: true })
    const field = document.activeElement as HTMLInputElement
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 'Online Shop'.length])
    mounted.splice(0).forEach((wrapper) => wrapper.unmount())

    form(false)
    expect(document.activeElement).toBe(document.body)
  })
})

describe('the fields of the app', () => {
  // The browser gives a field with `autofocus` the cursor at a frame of its own choosing. WebKit
  // did so after the next field had it, and what was typed there went into the first one: the
  // password in front of the address (J57), the context in front of the title (J101), 2026-12-03.
  it('take the cursor with v-focus, never with the attribute autofocus', () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((file) => file.endsWith('.vue'))
    const asking = files.flatMap((file) =>
      [...readFileSync(join(src, file), 'utf8').matchAll(/<(?:Input|input|textarea|select)\b[^>]*?\sautofocus\b/g)].map(() => relative(src, join(src, file))),
    )
    expect(asking).toEqual([])
  })
})
