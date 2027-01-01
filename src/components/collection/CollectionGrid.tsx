import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useWindowVirtualizer } from '@tanstack/react-virtual'

const GAP = 12
const CARD_DETAILS_HEIGHT = 76

type KeyedCard = { key: string }
type Group<Card> = { label: string; cards: Card[] }
type Row<Card> =
  | { key: string; kind: 'header'; label: string; count: number; first: boolean }
  | { key: string; kind: 'cards'; cards: Card[] }

export function CollectionGrid<Card extends KeyedCard>({
  groups,
  showHeaders,
  renderCard,
}: {
  groups: Group<Card>[]
  showHeaders: boolean
  renderCard: (card: Card) => ReactNode
}) {
  const gridRef = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState({ columns: 2, width: 0, top: 0 })
  const { columns, width, top } = layout

  useLayoutEffect(() => {
    const grid = gridRef.current
    if (!grid) return
    let frame = 0
    const measure = () => {
      const rect = grid.getBoundingClientRect()
      const columns = Number(getComputedStyle(grid).getPropertyValue('--collection-columns')) || 2
      const top = Math.round(rect.top + window.scrollY)
      setLayout(previous => previous.columns === columns && previous.width === rect.width && previous.top === top
        ? previous
        : { columns, width: rect.width, top })
    }
    measure()
    const observer = new ResizeObserver(() => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    })
    observer.observe(grid)
    // Opening filters changes where the grid starts in the window.
    if (grid.parentElement) observer.observe(grid.parentElement)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', measure)
    }
  }, [])

  const rows = useMemo(() => {
    const result: Row<Card>[] = []
    for (const group of groups) {
      if (showHeaders) {
        result.push({
          key: `header:${group.label}`,
          kind: 'header',
          label: group.label,
          count: group.cards.length,
          first: result.length === 0,
        })
      }
      for (let index = 0; index < group.cards.length; index += columns) {
        result.push({
          key: `row:${columns}:${group.cards[index].key}`,
          kind: 'cards',
          cards: group.cards.slice(index, index + columns),
        })
      }
    }
    return result
  }, [columns, groups, showHeaders])

  const getItemKey = useCallback((index: number) => rows[index].key, [rows])
  const rowVirtualizer = useWindowVirtualizer({
    count: rows.length,
    getItemKey,
    scrollMargin: top,
    gap: GAP,
    overscan: 3,
    useAnimationFrameWithResizeObserver: true,
    estimateSize(index) {
      const row = rows[index]
      if (row.kind === 'header') return row.first ? 20 : 32
      const tileWidth = width ? (width - (columns - 1) * GAP) / columns : 150
      return tileWidth * 7 / 5 + CARD_DETAILS_HEIGHT
    },
  })
  useLayoutEffect(() => {
    rowVirtualizer.measure()
  }, [columns, width, rowVirtualizer])

  return (
    <div
      ref={gridRef}
      className="relative [overflow-anchor:none] [--collection-columns:2] sm:[--collection-columns:3] md:[--collection-columns:4] lg:[--collection-columns:5] xl:[--collection-columns:6]"
      style={{ height: rowVirtualizer.getTotalSize() }}
    >
      {rowVirtualizer.getVirtualItems().map(item => {
        const row = rows[item.index]
        return (
          <div
            key={item.key}
            ref={rowVirtualizer.measureElement}
            data-index={item.index}
            className="absolute inset-x-0 top-0"
            style={{ transform: `translateY(${item.start - top}px)` }}
          >
            {row.kind === 'header' ? (
              <div className={`flex items-center gap-3 ${row.first ? '' : 'pt-3'}`}>
                <span className="text-white font-semibold text-sm">{row.label}</span>
                <div className="flex-1 h-px bg-gray-800" />
                <span className="text-gray-600 text-xs shrink-0">{row.count} cards</span>
              </div>
            ) : (
              <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                {row.cards.map(renderCard)}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
