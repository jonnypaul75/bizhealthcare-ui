import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { JsonRecord, createPlatformInvoice, deletePlatformInvoice, setPlatformInvoiceStatus } from '../../api'
import { errorMessage, formatDay, initials, money, text } from '../../format'
import { Combobox } from '../../components/Combobox'
import { Toast, type ToastTone } from '../../components/Toast'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { lookupChoices, lookupDefault, lookupKind, lookupLabel, lookupStatusClass } from '../../lookups'
import { currentSubscription, raw, useRows } from './support'

type InvoiceDraft = {
  tenantId: string
  subscriptionId: string
  amount: string
  status: string
  periodStart: string
  periodEnd: string
}

function isoDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function InvoicesScreen() {
  const records = useRows('/api/SubscriptionInvoices')
  const tenants = useRows('/api/Tenants')
  const subscriptions = useRows('/api/Subscriptions')
  const plans = useRows('/api/Plans')
  const [draft, setDraft] = useState<InvoiceDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [payingId, setPayingId] = useState(0)
  const [deletingId, setDeletingId] = useState(0)
  const [pendingDelete, setPendingDelete] = useState<JsonRecord | null>(null)
  const [formError, setFormError] = useState('')
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const toastId = useRef(0)
  const clinics = tenants.rows.filter((row) => row.isDeleted !== true)
  const invoices = records.rows.filter((row) => row.isDeleted !== true)
  const error = records.error || tenants.error || subscriptions.error || plans.error

  function quote(tenantId: string): InvoiceDraft {
    const subscription = currentSubscription(subscriptions.rows, tenantId)
    const plan = plans.rows.find((row) => row.planId === subscription?.planId)
    const yearly = lookupKind('billing.cycle', subscription?.billingCycle) === 'yearly'
    const start = new Date()
    const end = new Date(start)
    if (yearly) end.setFullYear(end.getFullYear() + 1)
    else end.setMonth(end.getMonth() + 1)
    const price = plan ? Number(yearly ? plan.yearlyPrice : plan.monthlyPrice) : 0
    return { tenantId, subscriptionId: subscription ? raw(subscription.subscriptionId) : '', amount: Number.isFinite(price) ? String(price) : '0', status: '1', periodStart: isoDate(start), periodEnd: isoDate(end) }
  }

  function openNew() {
    const clinic = clinics.find((item) => currentSubscription(subscriptions.rows, item.tenantId)) ?? clinics[0]
    setFormError('')
    setDraft(quote(clinic ? raw(clinic.tenantId) : ''))
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!draft?.tenantId) return
    if (!draft.subscriptionId) {
      setFormError('This clinic has no subscription yet.')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      await createPlatformInvoice({
        tenantId: draft.tenantId,
        subscriptionId: Number(draft.subscriptionId),
        amount: Number(draft.amount),
        currencyCode: lookupDefault('billing.currency'),
        status: Number(draft.status),
        periodStart: `${draft.periodStart}T00:00:00.000Z`,
        periodEnd: `${draft.periodEnd}T00:00:00.000Z`,
      })
      setDraft(null)
      records.reload()
      setToast({ id: ++toastId.current, message: 'Invoice raised.', tone: 'ok' })
    } catch (saveError) {
      const message = errorMessage(saveError)
      setFormError(message)
      setToast({ id: ++toastId.current, message, tone: 'error' })
    } finally {
      setSaving(false)
    }
  }

  async function markPaid(row: JsonRecord) {
    const id = Number(row.subscriptionInvoiceId)
    setPayingId(id)
    try {
      await setPlatformInvoiceStatus(row, 2)
      records.reload()
      setToast({ id: ++toastId.current, message: 'Invoice marked paid.', tone: 'ok' })
    } catch (saveError) {
      setToast({ id: ++toastId.current, message: errorMessage(saveError), tone: 'error' })
    } finally {
      setPayingId(0)
    }
  }

  async function remove() {
    if (!pendingDelete) return
    const id = Number(pendingDelete.subscriptionInvoiceId)
    setDeletingId(id)
    try {
      await deletePlatformInvoice(id)
      setPendingDelete(null)
      records.reload()
      setToast({ id: ++toastId.current, message: 'Invoice deleted.', tone: 'ok' })
    } catch (deleteError) {
      setToast({ id: ++toastId.current, message: errorMessage(deleteError), tone: 'error' })
    } finally {
      setDeletingId(0)
    }
  }

  useEffect(() => {
    if (!pendingDelete) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && deletingId === 0) setPendingDelete(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pendingDelete, deletingId])

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">BILLING</p>
          <h2>Subscription invoices</h2>
          {!records.loading && <p className="result-count">{invoices.length} {invoices.length === 1 ? 'item' : 'items'}</p>}
        </div>
        <button className="primary-button" type="button" onClick={openNew}>Raise invoice</button>
      </div>
      {draft && (
        <form className="editor" onSubmit={(event) => void save(event)}>
          {formError && <div className="alert error">{formError}</div>}
          <div className="form-grid two-col">
            <label>Clinic
              <Combobox
                value={draft.tenantId}
                required
                placeholder="Choose a clinic"
                options={clinics.map((clinic) => ({ value: raw(clinic.tenantId), label: text(clinic.name) }))}
                onChange={(next) => setDraft(quote(next))}
              />
            </label>
            <label>Amount<input type="number" min="0" step="0.01" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} required /></label>
            <label>Status
              <Combobox value={draft.status} options={lookupChoices('platform.invoice.status')} onChange={(next) => setDraft({ ...draft, status: next })} placeholder="Select status" />
            </label>
            <label>Period start<input type="date" value={draft.periodStart} onChange={(event) => setDraft({ ...draft, periodStart: event.target.value })} required /></label>
            <label>Period end<input type="date" value={draft.periodEnd} onChange={(event) => setDraft({ ...draft, periodEnd: event.target.value })} required /></label>
          </div>
          <div className="editor-actions">
            <button className="secondary-button" type="button" onClick={() => setDraft(null)}>Cancel</button>
            <button className="primary-button" type="submit" disabled={saving || !draft.tenantId}>{saving ? 'Saving…' : 'Raise invoice'}</button>
          </div>
        </form>
      )}
      {error && <div className="alert error page-alert">{error}</div>}
      {records.loading || tenants.loading ? <div className="empty-state"><LoadingIndicator label="Loading invoices" centered /></div> : invoices.length === 0 ? (
        <div className="empty-state"><h3>No invoices yet</h3><p>Raise an invoice when a clinic is billed for its plan. A new clinic gets one automatically.</p></div>
      ) : (
        <div className="contact-list">
          {invoices.map((row: JsonRecord) => {
            const tenant = clinics.find((item) => item.tenantId === row.tenantId)
            const status = Number(row.status)
            const name = text(tenant?.name, 'Unknown clinic')
            return (
              <div className="contact-row" key={text(row.subscriptionInvoiceId)}>
                <div className="contact-avatar">{initials(name)}</div>
                <div className="contact-main"><strong>{name}</strong><span>{formatDay(row.periodStart)} – {formatDay(row.periodEnd)}</span></div>
                <div className="contact-detail">{money(row.amount, text(row.currencyCode, ''))}<small>{row.paidAt ? `Paid ${formatDay(row.paidAt)}` : lookupLabel('platform.invoice.status', status) || text(status, '')}</small></div>
                <div className="contact-status invoice-actions">
                  <span className={lookupStatusClass('platform.invoice.status', status)}>{lookupLabel('platform.invoice.status', status) || text(status, '')}</span>
                  {status !== 2 && <button className="secondary-button" type="button" disabled={payingId === Number(row.subscriptionInvoiceId) || deletingId === Number(row.subscriptionInvoiceId)} onClick={() => void markPaid(row)}>{payingId === Number(row.subscriptionInvoiceId) ? 'Saving…' : 'Mark paid'}</button>}
                  <button className="invoice-delete" type="button" aria-label={`Delete invoice for ${name}`} disabled={deletingId === Number(row.subscriptionInvoiceId)} onClick={() => setPendingDelete(row)}>
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16" /><path d="M9 7V5h6v2" /><path d="M8 7l1 12h6l1-12" /></svg>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
      {pendingDelete && createPortal(
        <div className="modal-backdrop">
          <div className="modal confirm-dialog" role="alertdialog" aria-labelledby="invoice-delete-title" aria-describedby="invoice-delete-copy">
            <div className="confirm-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16" /><path d="M9 7V5h6v2" /><path d="M8 7l1 12h6l1-12" /></svg>
            </div>
            <p className="eyebrow">Please confirm</p>
            <h2 id="invoice-delete-title">Delete this invoice?</h2>
            <p id="invoice-delete-copy" className="form-note">
              {text(clinics.find((item) => item.tenantId === pendingDelete.tenantId)?.name, 'This clinic')} · {money(pendingDelete.amount, text(pendingDelete.currencyCode, ''))}
              <br />
              {formatDay(pendingDelete.periodStart)} – {formatDay(pendingDelete.periodEnd)}
            </p>
            <p className="form-note">It leaves the list. The record stays stored.</p>
            <div className="modal-actions">
              <button className="secondary-button" type="button" disabled={deletingId !== 0} onClick={() => setPendingDelete(null)}>Keep it</button>
              <button className="primary-button danger-button" type="button" disabled={deletingId !== 0} onClick={() => void remove()}>{deletingId !== 0 ? 'Deleting…' : 'Delete invoice'}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
    </section>
  )
}
