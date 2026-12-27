'use client'
import { useLayoutEffect } from 'react'

const held = new Map<string, number>()

/**
 * Sets `data-page-<name>` on <html> while mounted, for styles outside this component. Not a `:root:has(…)`
 * rule: with one of those, any element added anywhere restyles the whole page.
 */
export function PageMark({ name }: { name: string }) {
  useLayoutEffect(() => {
    const attribute = `data-page-${name}`
    held.set(name, (held.get(name) ?? 0) + 1)
    document.documentElement.setAttribute(attribute, 'true')
    return () => {
      const left = held.get(name)! - 1
      held.set(name, left)
      if (!left) document.documentElement.removeAttribute(attribute)
    }
  }, [name])
  return null
}
