import { useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export function PaymentLockInfo({ number, kind }: { number: string; kind: 'appointment' | 'lab booking' }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const titleId = useId()

  function close() {
    setOpen(false)
    button.current?.focus()
  }

  return (
    <>
      <button ref={button} type="button" className="booking-info-button" onClick={() => setOpen(true)}>
        Payment done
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
