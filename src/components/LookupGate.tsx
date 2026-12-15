import { useEffect, useState, type ReactNode } from 'react'
import { getLookups } from '../api'
import { errorMessage } from '../format'
import { replaceLookups } from '../lookups'
import { LoadingIndicator } from './LoadingIndicator'

export function LookupGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    getLookups()
      .then((rows) => { if (active) replaceLookups(rows) })
      .catch((loadError: unknown) => { if (active) setError(errorMessage(loadError)) })
      .finally(() => { if (active) setReady(true) })
    return () => { active = false }
  }, [])

  if (!ready) return <div className="empty-state"><LoadingIndicator label="Loading options" centered /></div>
  if (error) return <div className="alert error page-alert">{error}</div>
  return children
}
