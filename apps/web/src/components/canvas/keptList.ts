import { defineComponent, withMemo } from 'vue'
import type { PropType, VNode } from 'vue'

interface Entry {
  piece: { id: string }
}
interface Given<T> {
  items: readonly T[]
  /** What an entry is rendered by. */
  memo: (item: T) => unknown[]
}

/**
 * A list of which each entry is rendered again only where something in its `memo` is another one, as
 * `v-memo` does in a `v-for`. That one goes by the place in the list: where one comes or goes, each behind
 * it is rendered again. What stands on a large diagram comes in pieces, the nearest first and so in between:
 * this goes by the piece's id. What the slot gives for an entry is one element, with the id for its key.
 */
export const KeptList = defineComponent({
  name: 'KeptList',
  props: { items: { type: Array as PropType<readonly Entry[]>, required: true }, memo: { type: Function as PropType<Given<Entry>['memo']>, required: true } },
  setup(props, { slots }) {
    let made = new Map<string, VNode>()
    return () => {
      const before = made
      made = new Map()
      return props.items.map((item) => {
        const { id } = item.piece
        // Vue marks what this gives, and takes it for the one that is there; another node it would copy, and compare.
        const node = withMemo(props.memo(item), () => slots.default!(item)[0]!, [before.get(id)], 0) as VNode
        made.set(id, node)
        return node
      })
    }
  },
}) as unknown as new <T extends Entry>(props: Given<T>) => { $props: Given<T>; $slots: { default: (item: T) => VNode[] } }
