import { ListDataSource, type ListItem } from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useState } from 'react'
import { same } from '../api/same'
import { useDisplay } from '../state/display'

/** A row's key in the list: text of another size makes a row of another height. */
export const rowKey = (key: string, scale: number) => (scale === 1 ? key : `${key}@${scale}`)

/**
 * About how tall a list's rows are, as a height none of them has. iOS does not note a row that is exactly as tall as the
 * estimate, and once others are noted it draws such a row as tall as their average, with a gap below what is in it.
 */
export const estimated = (height: number) => height + 0.1

/**
 * Feeds a native list from React values. Rows equal by reference are left alone, or with `byContent` those
 * that say the same, which suits rows made again on every update. Read `same` for what their functions may use.
 * Nitro UI 0.6.1 keeps the first height it measured for a key, so a row whose height can change must
 * carry what changes it in its key.
 */
export function useRows<Types>(items: readonly ListItem<Types>[], types: readonly (keyof Types & string)[], byContent = false): ListDataSource<Types> {
  const [source] = useState(
    () =>
      new ListDataSource<Types>({
        isContentEqualByType: Object.fromEntries(
          types.map((type) => [
            type,
            (before: { data: unknown }, after: { data: unknown }) => (byContent ? same(before.data, after.data) : before.data === after.data),
          ]),
        ) as never,
      }),
  )
  const { scale } = useDisplay()
  const sized = useMemo(() => (scale === 1 ? items : items.map((item) => ({ ...item, key: rowKey(item.key, scale) }))), [items, scale])
  useLayoutEffect(() => {
    source.replaceData(sized)
  }, [source, sized])
  return source
}
