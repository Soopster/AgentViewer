// A squarified treemap: rectangles of area proportional to value, kept close to square.
export type TreemapRect = { index: number; x: number; y: number; width: number; height: number }

export function squarify(values: readonly number[], width: number, height: number): TreemapRect[] {
  const total = values.reduce((sum, value) => sum + Math.max(value, 0), 0)
  if (total <= 0 || width <= 0 || height <= 0) return []
  const items = values.map((value, index) => ({ index, area: (Math.max(value, 0) / total) * width * height })).filter((item) => item.area > 0)
  const out: TreemapRect[] = []
  let x = 0
  let y = 0
  let w = width
  let h = height
  const worst = (row: typeof items, side: number) => {
    const sum = row.reduce((a, item) => a + item.area, 0)
    return Math.max(...row.map((item) => Math.max((side * side * item.area) / (sum * sum), (sum * sum) / (side * side * item.area))))
  }
  let at = 0
  while (at < items.length) {
    const side = Math.min(w, h)
    const row = [items[at]]
    while (at + row.length < items.length && worst([...row, items[at + row.length]], side) <= worst(row, side)) row.push(items[at + row.length])
    const sum = row.reduce((a, item) => a + item.area, 0)
    const thickness = sum / side
    let offset = 0
    for (const item of row) {
      const length = item.area / thickness
      out.push(
        w >= h
          ? { index: item.index, x, y: y + offset, width: thickness, height: length }
          : { index: item.index, x: x + offset, y, width: length, height: thickness },
      )
      offset += length
    }
    if (w >= h) {
      x += thickness
      w -= thickness
    } else {
      y += thickness
      h -= thickness
    }
    at += row.length
  }
  return out
}
