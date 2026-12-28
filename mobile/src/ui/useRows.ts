import { ListDataSource, type ListItem } from 'nitro-ui-renderer'
import { useLayoutEffect, useState } from 'react'

/**
 * Feeds a native list from React values. Rows equal by reference are left alone.
 * Nitro UI 0.6.1 keeps the first height it measured for a key, so a row whose height can change must
 * carry what changes it in its key.
 */
export function useRows<Types>(items: readonly ListItem<Types>[], types: readonly (keyof Types & string)[]): ListDataSource<Types> {
  const [source] = useState(() => new ListDataSource<Types>({
    isContentEqualByType: Object.fromEntries(types.map(type => [type, (before: { data: unknown }, after: { data: unknown }) => before.data === after.data])) as never,
  }))
  useLayoutEffect(() => { source.replaceData(items) }, [source, items])
  return source
}
