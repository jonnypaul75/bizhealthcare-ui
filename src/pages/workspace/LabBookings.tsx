import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { createLabBooking, getLabBookings, listRecords, removeLabBooking, updateLabBooking, type JsonRecord, type LabBooking } from '../../api'
import { ActionIcon } from '../../components/ActionIcon'
import { Combobox } from '../../components/Combobox'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { generateAndSaveInvoicePdf } from '../../components/InvoiceDocument'
import { PaymentLockInfo } from '../../components/PaymentLockInfo'
import { Toast } from '../../components/Toast'
import { VisitStatIcon, visitStatIcons } from '../../components/VisitStatIcon'
import { errorMessage, money, text } from '../../format'
import { lookupLabel, lookupRows, lookupStatusClass } from '../../lookups'
import '../../styles/pages/lab-bookings.css'

type Draft = {
  patientId: string
  collectionType: '1' | '2'
  collectionDate: string
  collectionTime: string
  collectionAddress: string
  testIds: number[]
}

type EditDraft = {
  collectionType: '1' | '2'
  collectionDate: string
  collectionTime: string
  collectionAddress: string
  status: string
}

function collectionDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric',
  })
}

const baseColumns: DataColumn<LabBooking>[] = [
  { key: 'number', header: 'Order no.', value: (row) => row.orderNumber },
  { key: 'source', header: 'Source', value: (row) => row.isOnlineBooking ? 'Online' : 'In-house' },
  { key: 'patient', header: 'Patient', value: (row) => row.patientName },
  { key: 'phone', header: 'Phone', value: (row) => row.phone || '—' },
  {
    key: 'tests',
    header: 'Tests',
    value: (row) => row.tests.map((test) => test.name).join(', ') || '—',
  },
  {
    key: 'total',
    header: 'Test total (before tax)',
    value: (row) => money(row.tests.reduce((sum, test) => sum + test.price, 0)),
  },
  {
    key: 'collection',
    header: 'Collection',
    value: (row) => lookupLabel('order.collection', row.collectionType) || String(row.collectionType),
  },
  {
    key: 'date',
    header: 'Requested date',
    value: (row) => collectionDate(row.collectionDate),
    sortValue: (row) => row.collectionDate || '',
  },
  { key: 'time', header: 'Requested time', value: (row) => row.collectionTime || '—' },
  {
    key: 'status',
    header: 'Order status',
    value: (row) => lookupLabel('order.status', row.status) || String(row.status),
    render: (row) => (
      <span className={lookupStatusClass('order.status', row.status)}>
        {lookupLabel('order.status', row.status) || String(row.status)}
      </span>
    ),
  },
]

export function LabBookingsScreen() {
  const [bookings, setBookings] = useState<LabBooking[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [patients, setPatients] = useState<JsonRecord[]>([])
  const [tests, setTests] = useState<JsonRecord[]>([])
  const [optionsLoading, setOptionsLoading] = useState(false)
  const [optionsFailed, setOptionsFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [viewingTests, setViewingTests] = useState<LabBooking | null>(null)
  const [editing, setEditing] = useState<LabBooking | null>(null)
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null)
  const [pending, setPending] = useState<LabBooking | null>(null)
  const [removing, setRemoving] = useState(false)
  const testsButton = useRef<HTMLButtonElement | null>(null)

  const columns = useMemo(() => [...baseColumns.map((column): DataColumn<LabBooking> => column.key === 'tests'
    ? {
        ...column,
        render: (row) => row.tests.length === 0 ? '—' : (
          <button type="button" className="booking-info-button" onClick={(event) => {
            testsButton.current = event.currentTarget
            setViewingTests(row)
          }}>
            View {row.tests.length} {row.tests.length === 1 ? 'test' : 'tests'}
          </button>
        ),
      }
    : column), {
      key: 'actions',
      header: '',
      align: 'right' as const,
      sortable: false,
      hideable: false,
      exportable: false,
      value: () => '',
      render: (row: LabBooking) => row.hasPayment ? (
        <PaymentLockInfo kind="lab booking" number={row.orderNumber} />
      ) : (
        <span className="row-actions">
          <button type="button" className="row-action action-edit" title="Edit lab booking" aria-label="Edit lab booking" onClick={() => {
            setNotice('')
            setFormError('')
            setEditing(row)
            setEditDraft({
              collectionType: row.collectionType === 2 ? '2' : '1',
              collectionDate: row.collectionDate?.slice(0, 10) ?? '',
              collectionTime: row.collectionTime?.slice(0, 5) ?? '',
              collectionAddress: row.collectionAddress ?? '',
              status: String(row.status),
            })
          }}><ActionIcon name="edit" /></button>
          <button type="button" className="row-action action-remove" title="Remove lab booking" aria-label="Remove lab booking" onClick={() => {
            setError('')
            setPending(row)
          }}><ActionIcon name="remove" /></button>
        </span>
      ),
    }], [])

  function closeTests() {
    setViewingTests(null)
    testsButton.current?.focus()
  }

  async function load() {
    setLoading(true)
    setError('')
    try {
      setBookings(await getLabBookings())
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  async function openDraft() {
    setNotice('')
    setFormError('')
    setOptionsFailed(false)
    setPatients([])
    setTests([])
    setDraft({ patientId: '', collectionType: '1', collectionDate: '', collectionTime: '', collectionAddress: '', testIds: [] })
    setOptionsLoading(true)
    try {
      const [patientRows, testRows] = await Promise.all([
        listRecords('/api/Patients'), listRecords('/api/Tests'),
      ])
      setPatients(patientRows.filter((row) => row.isDeleted !== true))
      setTests(testRows.filter((row) => row.isDeleted !== true && row.isActive !== false))
    } catch (loadError) {
      setOptionsFailed(true)
      setFormError(`Could not load booking options: ${errorMessage(loadError)}`)
    } finally {
      setOptionsLoading(false)
    }
  }

  function setField<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => current ? { ...current, [key]: value } : current)
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault()
    if (!editing || !editDraft || saving) return
    if (editDraft.collectionType === '2' && !editDraft.collectionAddress.trim()) {
      setFormError('Enter the home collection address.')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const result = await updateLabBooking(editing.testOrderId, {
        collectionType: Number(editDraft.collectionType),
        collectionDate: editDraft.collectionDate,
        collectionTime: editDraft.collectionTime,
        collectionAddress: editDraft.collectionType === '2' ? editDraft.collectionAddress.trim() : null,
        status: Number(editDraft.status),
        rowVersion: editing.rowVersion,
      })
      setEditing(null)
      setEditDraft(null)
      await load()
      if (result.invoiceId !== null) {
        try {
          await generateAndSaveInvoicePdf(result.invoiceId, true)
        } catch (pdfError) {
          setError(`Lab booking completed, but its invoice PDF could not be saved: ${errorMessage(pdfError)}`)
          return
        }
      }
      setNotice(`Lab booking ${editing.orderNumber} updated.`)
    } catch (saveError) {
      setFormError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!pending || removing) return
    setRemoving(true)
    setError('')
    try {
      await removeLabBooking(pending.testOrderId)
      setNotice(`Lab booking ${pending.orderNumber} removed.`)
      setPending(null)
      await load()
    } catch (removeError) {
      setPending(null)
      setError(errorMessage(removeError))
    } finally {
      setRemoving(false)
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!draft || saving || optionsLoading) return
    if (!draft.patientId || !draft.collectionDate || !draft.collectionTime
      || draft.testIds.length === 0 || draft.testIds.length > 20) {
      setFormError('Choose a patient, collection date and time, and up to 20 tests.')
      return
    }
    if (draft.collectionType === '2' && !draft.collectionAddress.trim()) {
      setFormError('Enter the home collection address.')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const created = await createLabBooking({
        patientId: Number(draft.patientId),
        collectionType: Number(draft.collectionType),
        collectionDate: draft.collectionDate,
        collectionTime: draft.collectionTime,
        collectionAddress: draft.collectionType === '2' ? draft.collectionAddress.trim() : null,
        testIds: draft.testIds,
      })
      setDraft(null)
      setNotice(`Lab booking ${created.orderNumber} created. Confirm the requested collection time with the patient.`)
      await load()
    } catch (saveError) {
      setFormError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const today = new Date()
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const todayBookings = bookings.filter((booking) => booking.collectionDate?.slice(0, 10) === todayKey)
  const completedToday = todayBookings.filter((booking) => booking.status === 4).length
  const cancelledToday = todayBookings.filter((booking) => booking.status === 5).length
  const figure = (value: number) => loading ? '…' : error ? '—' : value
  const stats = [
    { label: "Today's requests", value: figure(todayBookings.length), tone: 'tone-today', icon: visitStatIcons.calendar },
    { label: 'Completed for today', value: figure(completedToday), tone: 'tone-done', icon: visitStatIcons.check },
    { label: 'Remaining for today', value: figure(todayBookings.length - completedToday - cancelledToday), tone: 'tone-left', icon: visitStatIcons.clock },
    { label: 'Total bookings', value: figure(bookings.length), tone: 'tone-all', icon: visitStatIcons.list },
    { label: 'Cancelled for today', value: figure(cancelledToday), tone: 'tone-off', icon: visitStatIcons.cancel },
  ]

  return (
    <>
      <section className="welcome-row">
        <div>
          <h2>Lab bookings</h2>
          <p>Online and in-house lab bookings and their requested collection details.</p>
        </div>
      </section>
      <section className="visit-board" aria-label="Lab booking summary">
        <div className="visit-stats">
          {stats.map((item) => (
            <article className={`visit-stat ${item.tone}`} key={item.label}>
              <i><VisitStatIcon paths={item.icon} /></i>
              <div>
                <span>{item.label}</span>
                <strong>{item.value}</strong>
              </div>
            </article>
          ))}
        </div>
        <button className="book-banner" type="button" onClick={() => void openDraft()} disabled={loading}>
          <span className="book-mark" aria-hidden="true">+</span>
          <span>
            <strong>Book new lab test</strong>
            <small>Opens the form to request a collection.</small>
          </span>
          <span className="book-chev" aria-hidden="true">›</span>
        </button>
      </section>
      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      {notice && <Toast message={notice} tone="ok" onClose={() => setNotice('')} />}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">CLINICAL</p>
            <h2>Lab bookings</h2>
            <p>Collection times are requests; confirm availability and any home-collection fee with the patient.</p>
          </div>
          <div className="panel-tools">
            {!loading && <span className="count-pill">{bookings.length} {bookings.length === 1 ? 'record' : 'records'}</span>}
            <button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button className="primary-button" type="button" onClick={() => void openDraft()} disabled={loading}>Add lab booking</button>
          </div>
        </div>
        <DataTable
          rows={bookings}
          columns={columns}
          rowKey={(row) => String(row.testOrderId)}
          loading={loading}
          initialSortKey="date"
          initialSortDirection="desc"
          searchPlaceholder="Search lab bookings..."
          exportFileName="lab-bookings.csv"
          emptyTitle="No lab bookings yet"
          emptyCopy="Online and in-house lab bookings will appear here."
        />
      </section>
      {viewingTests && createPortal(
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeTests()
        }}>
          <section className="modal form-modal lab-booking-details" role="dialog" aria-modal="true" aria-labelledby="lab-booking-tests-title"
            onKeyDown={(event) => { if (event.key === 'Escape') closeTests() }}>
            <div className="modal-heading">
              <div>
                <p className="eyebrow">LAB BOOKING</p>
                <h2 id="lab-booking-tests-title">Selected tests</h2>
                <p className="lab-booking-details-order">{viewingTests.orderNumber}</p>
              </div>
              <button type="button" className="close-button" onClick={closeTests} aria-label="Close" autoFocus>×</button>
            </div>
            <div className="modal-body">
              <ul className="lab-booking-details-list">
                {viewingTests.tests.map((test, index) => (
                  <li key={`${test.name}-${index}`}>
                    <span>{test.name}</span>
                    <strong>{money(test.price)}</strong>
                  </li>
                ))}
              </ul>
              <div className="lab-booking-details-total">
                <span>Total before tax</span>
                <strong>{money(viewingTests.tests.reduce((sum, test) => sum + test.price, 0))}</strong>
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={closeTests}>Close</button>
            </div>
          </section>
        </div>,
        document.body,
      )}
      {editing && editDraft && createPortal(
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (!saving && event.target === event.currentTarget) { setEditing(null); setEditDraft(null) }
        }}>
          <form className="modal form-modal" role="dialog" aria-modal="true" aria-labelledby="edit-lab-booking-title" onSubmit={(event) => void saveEdit(event)}>
            <div className="modal-heading">
              <h2 id="edit-lab-booking-title">Edit lab booking</h2>
              <button type="button" className="close-button" onClick={() => { setEditing(null); setEditDraft(null) }} aria-label="Close" disabled={saving}>×</button>
            </div>
            <div className="modal-body">
              <p className="form-note">{editing.orderNumber} · {editing.patientName}. Collection times are requests and must be confirmed.</p>
              {formError && <div className="alert error" role="alert">{formError}</div>}
              {lookupRows('order.status').length === 0 && <div className="alert error" role="alert">Order statuses are unavailable. Refresh the page and try again.</div>}
              <div className="form-grid two-col">
                <label>Order status
                  <select value={editDraft.status} required onChange={(event) => setEditDraft({ ...editDraft, status: event.target.value })}>
                    {lookupRows('order.status').map((item) => <option key={item.itemValue} value={item.itemValue}>{item.label}</option>)}
                  </select>
                </label>
                <label>Collection type
                  <select value={editDraft.collectionType} onChange={(event) => setEditDraft({ ...editDraft, collectionType: event.target.value === '2' ? '2' : '1' })}>
                    <option value="1">Visit lab</option>
                    <option value="2">Home collection</option>
                  </select>
                </label>
                {editDraft.collectionType === '2' && (
                  <label className="span-2">Home collection address<span className="required-mark"> *</span>
                    <textarea required maxLength={500} value={editDraft.collectionAddress} onChange={(event) => setEditDraft({ ...editDraft, collectionAddress: event.target.value })} />
                  </label>
                )}
                <label>Requested date<span className="required-mark"> *</span>
                  <input type="date" required value={editDraft.collectionDate} onChange={(event) => setEditDraft({ ...editDraft, collectionDate: event.target.value })} />
                </label>
                <label>Requested time<span className="required-mark"> *</span>
                  <input type="time" required value={editDraft.collectionTime} onChange={(event) => setEditDraft({ ...editDraft, collectionTime: event.target.value })} />
                </label>
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" disabled={saving} onClick={() => { setEditing(null); setEditDraft(null) }}>Cancel</button>
              <button className="primary-button" disabled={saving || lookupRows('order.status').length === 0}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </div>,
        document.body,
      )}
      {pending && createPortal(
        <div className="modal-backdrop" onMouseDown={(event) => { if (!removing && event.target === event.currentTarget) setPending(null) }}>
          <div className="modal confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="lab-booking-remove-title">
            <div className="modal-heading">
              <div>
                <p className="eyebrow">Please confirm</p>
                <h2 id="lab-booking-remove-title">Remove {pending.orderNumber}?</h2>
              </div>
            </div>
            <p className="form-note">This removes the booking from the list. Bookings with linked samples, results, reports or invoices cannot be removed.</p>
            <div className="modal-actions">
              <button type="button" className="secondary-button" disabled={removing} onClick={() => setPending(null)}>Keep it</button>
              <button type="button" className="primary-button danger-button" disabled={removing} onClick={() => void remove()}>{removing ? 'Removing…' : 'Remove'}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
      {draft && createPortal(
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (!saving && !optionsLoading && event.target === event.currentTarget) setDraft(null)
        }}>
          <form className="modal form-modal" onSubmit={(event) => void save(event)}>
            <div className="modal-heading">
              <h2>Add lab booking</h2>
              <button type="button" className="close-button" onClick={() => setDraft(null)} aria-label="Close" disabled={saving || optionsLoading}>×</button>
            </div>
            <div className="modal-body">
              <p className="form-note">The collection time is a request, not a reserved slot. Confirm availability and any home-collection fee with the patient.</p>
              {formError && <div className="alert error" role="alert">{formError}</div>}
              {optionsFailed && <button type="button" className="secondary-button" onClick={() => void openDraft()}>Retry loading options</button>}
              {optionsLoading ? <p>Loading booking options…</p> : (
                <div className="form-grid two-col">
                  <label className="span-2"><span>Patient<span className="required-mark"> *</span></span>
                    <Combobox
                      value={draft.patientId}
                      required
                      aria-label="Patient"
                      placeholder="Search by name, patient no. or phone"
                      options={patients.map((patient) => ({
                        value: text(patient.patientId),
                        label: `${text(patient.displayName, 'Patient')} (${text(patient.patientNumber, '')})${patient.phone ? ` · ${text(patient.phone)}` : ''}`,
                        searchText: text(patient.phone, ''),
                      }))}
                      onChange={(value) => setField('patientId', value)}
                    />
                  </label>
                  <label>Collection type
                    <select value={draft.collectionType} onChange={(event) => setField('collectionType', event.target.value === '2' ? '2' : '1')}>
                      <option value="1">Visit lab</option>
                      <option value="2">Home collection</option>
                    </select>
                  </label>
                  {draft.collectionType === '2' && (
                    <label className="span-2"><span>Home collection address<span className="required-mark"> *</span></span>
                      <textarea required maxLength={500} value={draft.collectionAddress} onChange={(event) => setField('collectionAddress', event.target.value)} />
                    </label>
                  )}
                  <label><span>Requested date<span className="required-mark"> *</span></span>
                    <input type="date" required value={draft.collectionDate} onChange={(event) => setField('collectionDate', event.target.value)} />
                  </label>
                  <label><span>Requested time<span className="required-mark"> *</span></span>
                    <input type="time" required value={draft.collectionTime} onChange={(event) => setField('collectionTime', event.target.value)} />
                  </label>
                  <fieldset className="lab-booking-tests span-2">
                    <legend>Tests <span className="required-mark">*</span></legend>
                    <p className="form-note">Select up to 20 tests. Prices are before tax.</p>
                    {tests.length === 0 ? <p className="form-note">No active tests are available.</p> : (
                      <div className="lab-booking-test-list">
                        {tests.map((test) => {
                          const testId = Number(test.testId)
                          const selected = draft.testIds.includes(testId)
                          return (
                            <label key={testId}>
                              <input type="checkbox" checked={selected} disabled={!selected && draft.testIds.length >= 20}
                                onChange={() => setField('testIds', selected ? draft.testIds.filter((id) => id !== testId) : [...draft.testIds, testId])} />
                              <span>{text(test.name, 'Test')} — {money(test.price)}</span>
                            </label>
                          )
                        })}
                      </div>
                    )}
                  </fieldset>
                </div>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setDraft(null)} disabled={saving || optionsLoading}>Cancel</button>
              <button className="primary-button" disabled={saving || optionsLoading || optionsFailed || !patients.length || !tests.length}>
                {saving ? 'Saving…' : 'Save booking'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      )}
    </>
  )
}
