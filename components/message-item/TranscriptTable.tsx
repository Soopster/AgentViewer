'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { tableFits } from '@/lib/tableLayout'
import { useWebViewStyle } from '../message-view/webViewStyle'

const CHARACTER_WIDTH = 8
const CELL_PADDING = 28

/** The longest text in each column, and each value named by its column so CSS can print the name beside it. */
function readColumns(table: HTMLTableElement): number[] {
  const names = Array.from(table.tHead?.rows[0]?.cells ?? [], (cell) => cell.textContent?.trim() ?? '')
  const widths = names.map((name) => name.length)
  for (const row of Array.from(table.tBodies[0]?.rows ?? [])) {
    Array.from(row.cells).forEach((cell, column) => {
      cell.dataset.column = names[column] ?? ''
      widths[column] = Math.max(widths[column] ?? 0, cell.textContent?.length ?? 0)
    })
  }
  return widths
}

function RecordsTable({ auto, children }: { auto: boolean; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const [records, setRecords] = useState(!auto)
  // Measured before paint, on every render, because a streamed table gains rows.
  useLayoutEffect(() => {
    const element = frame.current
    const table = element?.querySelector('table')
    if (!element || !table) return
    const widths = readColumns(table)
    if (!auto) {
      setRecords(true)
      return
    }
    const measure = () => {
      if (element.clientWidth) setRecords(!tableFits(widths, element.clientWidth / CHARACTER_WIDTH, CELL_PADDING / CHARACTER_WIDTH))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [auto, children])
  return (
    <div ref={frame} className="brumby-table" data-records={records || undefined}>
      {children}
    </div>
  )
}

export function TranscriptTable({ children }: { children: ReactNode }) {
  const { tableLayout = 'grid' } = useWebViewStyle()
  const table = <table style={{ borderCollapse: 'collapse', fontSize: 14, color: 'var(--text)', width: '100%' }}>{children}</table>
  return tableLayout === 'grid' ? (
    <div style={{ overflowX: 'auto', marginBottom: 12 }}>{table}</div>
  ) : (
    <RecordsTable auto={tableLayout === 'auto'}>{table}</RecordsTable>
  )
}
