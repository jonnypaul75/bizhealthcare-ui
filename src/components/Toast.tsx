import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import '../styles/toaster.css'

export type ToastTone = 'ok' | 'error'

const pending: number[] = []

function clearPending() {
  pending.splice(0).forEach((id) => window.clearTimeout(id))
}

export function Toast({ message, tone, onClose }: { message: string; tone: ToastTone; onClose: () => void }) {
  const [leaving, setLeaving] = useState(false)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    clearPending()
    pending.push(window.setTimeout(() => setLeaving(true), 3200))
    pending.push(window.setTimeout(() => closeRef.current(), 3600))
    return clearPending
  }, [message])

  return createPortal(
    <div className={`toaster toaster-${tone}${leaving ? ' leaving' : ''}`} role="status">
      <span className="toaster-mark" aria-hidden="true">{tone === 'ok' ? '✓' : '!'}</span>
      <p>{message}</p>
      <button type="button" aria-label="Dismiss" onClick={onClose}>×</button>
      <i className="toaster-bar" />
    </div>,
    document.body,
  )
}
