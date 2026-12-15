import { useEffect, useState } from 'react'
import { JsonRecord, listRecords } from '../../api'
import { lookupValues } from '../../lookups'
import { errorMessage, formatDay, initials, money, text } from '../../format'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { useRoute } from '../../routing'

export type Rows = { rows: JsonRecord[]; loading: boolean; error: string; reload: () => void }

export function Directory({ records, count, eyebrow, title, emptyTitle, emptyCopy, children }: { records: Rows; count: number; eyebrow: string; title: string; emptyTitle: string; emptyCopy: string; children: React.ReactNode }) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2>{!records.loading && <p className="result-count">{count} {count === 1 ? 'item' : 'items'}</p>}</div>
      </div>
      {records.error && <div className="alert error page-alert">{records.error}</div>}
      {records.loading ? <div className="empty-state"><LoadingIndicator label="Loading support records" /></div> : count === 0 ? (
        <div className="empty-state">
          <h3>{emptyTitle}</h3>
          <p>{emptyCopy}</p>
        </div>
      ) : (
        <div className="contact-list">{children}</div>
      )}
    </section>
  )
}

export function useRows(path: string): Rows {
  const [rows, setRows] = useState<JsonRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let active = true
    listRecords(path)
      .then((next) => { if (active) { setRows(next); setError('') } })
      .catch((loadError: unknown) => { if (active) setError(errorMessage(loadError)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [path, tick])

  return { rows, loading, error, reload: () => setTick((value) => value + 1) }
}

export function currentSubscription(rows: JsonRecord[], tenantId: unknown) {
  const live = lookupValues('subscription.status', 'live')
  return rows.find((row) => row.tenantId === tenantId && live.includes(Number(row.status)))
    ?? rows.find((row) => row.tenantId === tenantId)
}

export function raw(value: unknown) {
  return value === null || value === undefined ? '' : String(value)
}
