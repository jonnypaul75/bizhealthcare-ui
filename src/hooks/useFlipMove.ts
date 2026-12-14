import { useLayoutEffect, useRef } from 'react'

/** FLIP reorder: call capture() before state that reorders, then register nodes by key. */
export function useFlipMove(token: unknown) {
  const nodes = useRef(new Map<string, HTMLElement>())
  const first = useRef(new Map<string, DOMRect>())
  const pending = useRef(false)

  function register(key: string) {
    return (node: HTMLElement | null) => {
      if (node) nodes.current.set(key, node)
      else nodes.current.delete(key)
    }
  }

  function capture() {
    first.current.clear()
    for (const [key, node] of nodes.current) {
      first.current.set(key, node.getBoundingClientRect())
    }
    pending.current = first.current.size > 0
  }

  useLayoutEffect(() => {
    if (!pending.current) return
    pending.current = false
    for (const [key, node] of nodes.current) {
      const from = first.current.get(key)
      if (!from) continue
      const to = node.getBoundingClientRect()
      const dx = from.left - to.left
      const dy = from.top - to.top
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
      node.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration: 340, easing: 'cubic-bezier(.2, .8, .2, 1)' },
      )
    }
    first.current.clear()
  }, [token])

  return { register, capture }
}

export function compareActiveThenName(leftActive: boolean, leftName: string, rightActive: boolean, rightName: string) {
  if (leftActive !== rightActive) return leftActive ? -1 : 1
  return leftName.localeCompare(rightName, undefined, { sensitivity: 'base' })
}
