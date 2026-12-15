import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { SearchIcon } from './SearchIcon'
import { LoadingIndicator } from './LoadingIndicator'
import '../styles/datatable.css'

function pageWindow(current: number, total: number): Array<number | 'gap'> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1)
  const items: Array<number | 'gap'> = []
  let last = 0
  for (let number = 1; number <= total; number += 1) {
    const keep = number <= 2 || number > total - 2 || Math.abs(number - current) <= 1
    if (!keep) continue
    if (last && number - last > 1) items.push('gap')
    items.push(number)
    last = number
  }
  return items
}

export type DataColumn<T> = {
  key: string
  header: string
  align?: 'left' | 'right'
  value: (row: T) => string
  sortValue?: (row: T) => string
  searchValue?: (row: T) => string
  sortable?: boolean
  hideable?: boolean
  exportable?: boolean
  render?: (row: T) => ReactNode
}

export function DataTable<T>({ rows, columns, rowKey, loading = false, emptyTitle = 'No records', emptyCopy = 'Nothing matches this view.', initialPageSize = 5, initialSortKey, initialSortDirection = 'asc', exportFileName = 'records.csv', pageResetKey, searchPlaceholder = 'Search records...' }: {
  rows: T[]
  columns: DataColumn<T>[]
  rowKey: (row: T) => string
  loading?: boolean
  emptyTitle?: string
  emptyCopy?: string
  initialPageSize?: number
  initialSortKey?: string
  initialSortDirection?: 'asc' | 'desc'
  exportFileName?: string
  pageResetKey?: string | number
  searchPlaceholder?: string
}) {
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState(initialSortKey ?? columns[0]?.key ?? '')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initialSortDirection)
  const [pageSize, setPageSize] = useState(initialPageSize)
  const [page, setPage] = useState(1)
  const [hidden, setHidden] = useState<string[]>([])
  const [columnsOpen, setColumnsOpen] = useState(false)
  const visibleColumns = columns.filter((column) => column.hideable === false || !hidden.includes(column.key))

  useEffect(() => {
    setPage(1)
  }, [pageResetKey])

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    const matched = term
      ? rows.filter((row) => columns.some((column) => (column.searchValue?.(row) ?? column.value(row)).toLowerCase().includes(term)))
      : rows
    const sorted = [...matched]
    const column = columns.find((item) => item.key === sortKey && item.sortable !== false)
    if (column) {
      const sortValue = column.sortValue ?? column.value
      sorted.sort((left, right) => sortValue(left).localeCompare(sortValue(right), undefined, { numeric: true, sensitivity: 'base' }))
      if (sortDir === 'desc') sorted.reverse()
    }
    return sorted
  }, [rows, columns, query, sortKey, sortDir])

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, pages)
  const start = (safePage - 1) * pageSize
  const view = filtered.slice(start, start + pageSize)

  function sortBy(key: string) {
    if (columns.find((column) => column.key === key)?.sortable === false) return
    if (sortKey === key) setSortDir((dir) => dir === 'asc' ? 'desc' : 'asc')
    else { setSortKey(key); setSortDir('asc') }
  }

  function exportCsv() {
    const exportColumns = visibleColumns.filter((column) => column.exportable !== false)
    const header = exportColumns.map((column) => column.header).join(',')
    const body = filtered.map((row) => exportColumns.map((column) => `"${column.value(row).replaceAll('"', '""')}"`).join(',')).join('\n')
    const blob = new Blob([`${header}\n${body}`], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = exportFileName
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="data-table">
      <div className="data-toolbar">
        <div className="search"><SearchIcon /><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder={searchPlaceholder} aria-label={searchPlaceholder.replace(/\.\.\.$/, '')} /></div>
        <select value={pageSize} aria-label="Rows per page" onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1) }}>
          {[5, 10, 25, 50].map((size) => <option key={size} value={size}>{size} rows</option>)}
        </select>
        <div className="column-menu">
          <button className="secondary-button" type="button" onClick={() => setColumnsOpen((open) => !open)}>Columns</button>
          {columnsOpen && (
            <menu>
              {columns.map((column) => (
                column.hideable === false ? null : <li key={column.key}><label className="checkbox"><input type="checkbox" checked={!hidden.includes(column.key)} onChange={() => setHidden((current) => current.includes(column.key) ? current.filter((key) => key !== column.key) : [...current, column.key])} />{column.header}</label></li>
              ))}
            </menu>
          )}
        </div>
        <button className="secondary-button" type="button" onClick={exportCsv}>Export</button>
      </div>
      {loading ? <div className="empty-state"><LoadingIndicator label="Loading records" centered /></div> : view.length === 0 ? (
        <div className="empty-state"><h3>{emptyTitle}</h3><p>{emptyCopy}</p></div>
      ) : (
        <div className="data-scroll">
          <table className="data-grid">
            <thead>
              <tr>
                {visibleColumns.map((column) => (
                  <th key={column.key} style={{ textAlign: column.align ?? 'left' }}>
                    {column.sortable === false
                      ? column.header
                      : <button type="button" onClick={() => sortBy(column.key)}>{column.header} <span className="sort-mark">{sortKey === column.key ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}</span></button>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.map((row) => (
                <tr key={rowKey(row)}>
                  {visibleColumns.map((column) => <td key={column.key} data-label={column.header} style={{ textAlign: column.align ?? 'left' }}>{column.render ? column.render(row) : column.value(row)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="data-foot">
        <span>{filtered.length === 0 ? 'Showing 0' : `Showing ${start + 1}–${Math.min(start + pageSize, filtered.length)} of ${filtered.length}`}</span>
        <div className="data-pages">
          <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={safePage === 1}>Prev</button>
          {pageWindow(safePage, pages).map((item, index) => item === 'gap' ? (
            <span key={`gap-${index}`} className="page-gap" aria-hidden="true">…</span>
          ) : (
            <button type="button" key={item} aria-current={item === safePage ? 'page' : undefined} onClick={() => setPage(item)}>{item}</button>
          ))}
          <button type="button" onClick={() => setPage((current) => Math.min(pages, current + 1))} disabled={safePage === pages}>Next</button>
        </div>
      </div>
    </div>
  )
}
