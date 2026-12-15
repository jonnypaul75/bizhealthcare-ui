import { useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export function PaymentLockInfo({ number, kind, iconOnly = false }: { number: string; kind: 'appointment' | 'lab booking'; iconOnly?: boolean }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const titleId = useId()

  function close() {
    setOpen(false)
    button.current?.focus()
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`booking-info-button${iconOnly ? ' is-icon-only' : ''}`}
        title="Payment done"
        aria-label="Payment done"
        onClick={() => setOpen(true)}
      >
        {iconOnly ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <path d="M3 9h18m-13 5 2 2 4-4" />
          </svg>
        ) : 'Payment done'}
      </button>
      {open && createPortal(
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) close()
        }}>
          <section className="modal form-modal payment-lock-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}
            onKeyDown={(event) => { if (event.key === 'Escape') close() }}>
            <div className="modal-heading">
              <div>
                <p className="eyebrow">{kind}</p>
                <h2 id={titleId}>Payment info</h2>
                <p className="form-note">{number}</p>
              </div>
              <button type="button" className="close-button" onClick={close} aria-label="Close" autoFocus>×</button>
            </div>
            <div className="modal-body">
              <p>Payment received; editing and removal are locked.</p>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={close}>Close</button>
            </div>
          </section>
        </div>,
        document.body,
      )}
    </>
  )
}
