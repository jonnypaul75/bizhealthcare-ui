import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ActionIcon } from '../../components/ActionIcon'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { generateAndSaveInvoicePdfForAppointment } from '../../components/InvoiceDocument'
import { PaymentLockInfo } from '../../components/PaymentLockInfo'
import { DoctorPrescriptionListRecord, getAppointmentPrescription, hasPrescriptionRows, listDoctorPrescriptions, listRecords, saveAppointmentPrescription, updateAppointmentStatus, type JsonRecord } from '../../api'
import { Toast, type ToastTone } from '../../components/Toast'
import { errorMessage, formatTimeRange, formatWeekdayDate, text } from '../../format'
import { lookupKind, lookupRows, lookupStatusTone, lookupText, lookupValues } from '../../lookups'
import { useRoute } from '../../routing'

type Range = 'all' | 'today' | 'tomorrow' | 'custom'

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function dayKey(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function dayKeyOf(value: unknown) {
  if (value == null || value === '') return ''
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return ''
  return dayKey(date)
}

function addDays(base: Date, amount: number) {
  const next = new Date(base)
  next.setDate(base.getDate() + amount)
  return next
}

function asRange(code: string | null | undefined): Range | null {
  if (code === 'all' || code === 'today' || code === 'tomorrow' || code === 'custom') return code
  return null
}

function medicationSummary(row: DoctorPrescriptionListRecord) {
  return row.data?.medications
    .map((medication) => medication.medication.trim())
    .filter(Boolean)
    .join(', ') || '—'
}

function medicationsFor(row: DoctorPrescriptionListRecord) {
  return row.data?.medications.filter((medication) => medication.medication.trim()) ?? []
}

function prescriptionStatus(row: DoctorPrescriptionListRecord) {
  return lookupKind('appointment.status', row.appointmentStatus) === 'done'
    ? 'Completed'
    : 'Not Completed'
}

export function DoctorPrescriptionsScreen() {
  const [rows, setRows] = useState<DoctorPrescriptionListRecord[]>([])
  const [patients, setPatients] = useState<JsonRecord[]>([])
  const [appointments, setAppointments] = useState<JsonRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingId, setSavingId] = useState<number | null>(null)
  const [viewingMedications, setViewingMedications] = useState<DoctorPrescriptionListRecord | null>(null)
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const { navigate } = useRoute()
  const statusOptions = lookupRows('appointment.status')
  const rangeOptions = useMemo(() => lookupRows('appointment.range'), [])
  const defaultRange = asRange(rangeOptions.find((item) => item.isDefault)?.itemCode)
    ?? asRange(rangeOptions[0]?.itemCode)
    ?? 'all'
  const [range, setRange] = useState<Range>(defaultRange)
  const [customDay, setCustomDay] = useState(() => dayKey(new Date()))
  const doneStatuses = new Set(lookupValues('appointment.status', 'done'))

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: Date.now(), message, tone })
  }

  useEffect(() => {
    let active = true
    Promise.all([
      listDoctorPrescriptions(),
      listRecords('/api/Patients'),
      listRecords('/api/Appointments'),
    ])
      .then(([items, patientRows, appointmentRows]) => {
        if (!active) return
        setRows(items)
        setPatients(patientRows.filter((row) => row.isDeleted !== true))
        setAppointments(appointmentRows.filter((row) => row.isDeleted !== true))
      })
      .catch((loadError: unknown) => { if (active) setError(errorMessage(loadError)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('completed') !== '1') return
    url.searchParams.delete('completed')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    setToast({
      id: Date.now(),
      message: 'Appointment completed. Invoice and prescription are saved; use Email Rx in Appointments to send the package.',
      tone: 'ok',
    })
  }, [])

  useEffect(() => {
    if (!viewingMedications) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setViewingMedications(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [viewingMedications])

  const filteredRows = useMemo(() => {
    const today = dayKey(new Date())
    const tomorrow = dayKey(addDays(new Date(), 1))
    return rows.filter((row) => {
      const key = dayKeyOf(row.startAt)
      if (range === 'today') return key === today
      if (range === 'tomorrow') return key === tomorrow
      if (range === 'custom') return key === customDay
      return true
    })
  }, [customDay, range, rows])

  const patientPhones = useMemo(() => new Map(
    patients.map((patient) => [Number(patient.patientId), text(patient.phone, '')] as const),
  ), [patients])
  const appointmentsById = useMemo(() => new Map(
    appointments.map((appointment) => [Number(appointment.appointmentId), appointment] as const),
  ), [appointments])

  async function saveStatus(row: DoctorPrescriptionListRecord, status: string) {
    const appointmentId = Number(row.appointmentId)
    const nextStatus = Number(status)
    if (!Number.isFinite(appointmentId) || !Number.isFinite(nextStatus)) return
    const completing = !doneStatuses.has(Number(row.appointmentStatus)) && doneStatuses.has(nextStatus)
    setSavingId(appointmentId)
    setToast(null)
    try {
      if (doneStatuses.has(nextStatus)) {
        const prescription = await getAppointmentPrescription(appointmentId)
        if (!prescription?.data || !hasPrescriptionRows(prescription.data)) {
          showToast('Add at least one medication or lab test row before completing this appointment.', 'error')
          return
        }
        await saveAppointmentPrescription(appointmentId, {
          status: 3,
          chiefComplaint: prescription.chiefComplaint ?? '',
          followUpDate: prescription.followUpDate,
          data: prescription.data,
        })
      } else {
        await updateAppointmentStatus(appointmentId, nextStatus)
      }
      setRows((current) => current.map((item) =>
        item.appointmentId === appointmentId ? { ...item, appointmentStatus: nextStatus } : item,
      ))
      if (completing) {
        try {
          await generateAndSaveInvoicePdfForAppointment(appointmentId, true)
        } catch (pdfError) {
          showToast(`Appointment completed, but its invoice PDF could not be saved: ${errorMessage(pdfError)}`, 'error')
          return
        }
        showToast('Appointment completed. Invoice and prescription are ready; use Email Rx to send the package.')
      } else {
        showToast(lookupText('appointment.page', 'notice-status-updated'))
      }
    } catch (saveError) {
      showToast(errorMessage(saveError), 'error')
    } finally {
      setSavingId(null)
    }
  }

  const columns: DataColumn<DoctorPrescriptionListRecord>[] = [
    { key: 'appointment', header: 'Appointment', value: (row) => row.appointmentNumber },
    {
      key: 'patient',
      header: 'Patient',
      value: (row) => `${row.patientName} ${row.patientNumber}`,
      render: (row) => (
        <div className="doctor-prescriptions-patient">
          <strong>{row.patientName}</strong>
          {row.patientNumber && <small>PAT No: {row.patientNumber}</small>}
          {patientPhones.get(row.patientId) && <small>Phone: {patientPhones.get(row.patientId)}</small>}
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      value: (row) => row.startAt,
      render: (row) => (
        <div className="appointment-date-time">
          <span className="appointment-weekday">{formatWeekdayDate(row.startAt)}</span>
          <strong>{formatTimeRange(row.startAt, appointmentsById.get(row.appointmentId)?.endAt)}</strong>
        </div>
      ),
    },
    {
      key: 'medications',
      header: 'Medication',
      value: (row) => `${medicationsFor(row).length} medications`,
      searchValue: medicationSummary,
      render: (row) => {
        const count = medicationsFor(row).length
        return count > 0
          ? (
            <button
              type="button"
              className="doctor-prescriptions-medication-trigger"
              onClick={() => setViewingMedications(row)}
              aria-label={`View ${count} ${count === 1 ? 'medication' : 'medications'} for ${row.patientName}`}
            >
              {count} {count === 1 ? 'medication' : 'medications'}
              <span aria-hidden="true">↗</span>
            </button>
          )
          : <span>—</span>
      },
    },
    {
      key: 'status',
      header: 'Status',
      value: prescriptionStatus,
      render: (row) => {
        const label = prescriptionStatus(row)
        const tone = lookupStatusTone('appointment.status', row.appointmentStatus)
        return <span className={`doctor-appts-status-pill pill${tone ? ` ${tone}` : ''}`}>{label}</span>
      },
    },
    {
      key: 'action',
      header: 'Action',
      value: () => '',
      render: (row) => {
        const tone = lookupStatusTone('appointment.status', row.appointmentStatus)
        return (
          <div className="doctor-appts-actions">
            <button
              className="row-action action-view doctor-prescriptions-open"
              type="button"
              title="Open prescription"
              aria-label="Open prescription"
              onClick={() => navigate(`/doctor/rx/${row.appointmentId}/prescription-voice?from=prescription`)}
            >
              <ActionIcon name="prescription" />
            </button>
            {row.hasPayment && <PaymentLockInfo kind="appointment" number={row.appointmentNumber} iconOnly />}
            <select
              className={`doctor-appts-status${tone ? ` status-${tone}` : ''}`}
              value={String(row.appointmentStatus ?? '')}
              disabled={savingId === row.appointmentId || row.hasPayment}
              title={row.hasPayment ? 'Payment received; appointment status cannot be changed.' : undefined}
              aria-label={`Appointment status ${row.patientName}`}
              onChange={(event) => void saveStatus(row, event.target.value)}
            >
              {statusOptions.map((option) => (
                <option key={option.itemValue} value={String(option.itemValue)}>{option.label}</option>
              ))}
            </select>
          </div>
        )
      },
    },
  ]

  return (
    <>
      <section className="welcome-row">
        <div>
          <h2>Prescriptions for your patients.</h2>
          <p>Review saved drafts and completed prescriptions.</p>
        </div>
      </section>
      {error && <div className="alert error page-alert">{error}</div>}
      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">CLINICAL</p>
            <h2>Prescriptions</h2>
          </div>
          <div className="panel-tools">
            {!loading && <span className="count-pill">{filteredRows.length} {filteredRows.length === 1 ? 'record' : 'records'}</span>}
          </div>
        </div>
        <div className="doctor-toolbar-card doctor-appts-toolbar">
          <div className="doctor-range-pills" role="tablist" aria-label="Prescription range">
            {rangeOptions.map((option) => {
              const value = asRange(option.itemCode)
              if (!value) return null
              return (
                <button
                  key={option.itemValue}
                  type="button"
                  role="tab"
                  aria-selected={range === value}
                  className={range === value ? 'on' : ''}
                  onClick={() => setRange(value)}
                >
                  {option.label}
                </button>
              )
            })}
          </div>
          {range === 'custom' && (
            <input
              type="date"
              className="doctor-appts-custom"
              value={customDay}
              onChange={(event) => setCustomDay(event.target.value || dayKey(new Date()))}
              aria-label="Custom prescription date"
            />
          )}
        </div>
        <div className="doctor-prescriptions-table">
          <DataTable
            rows={filteredRows}
            columns={columns}
            rowKey={(row) => String(row.consultationId)}
            loading={loading}
            initialSortKey="date"
            initialSortDirection="desc"
            emptyTitle="No prescriptions yet"
            emptyCopy="Saved prescriptions for your appointments will appear here."
          />
        </div>
      </section>
      {viewingMedications && createPortal(
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setViewingMedications(null)
          }}
        >
          <section
            className="modal form-modal doctor-prescriptions-medication-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="doctor-prescriptions-medication-title"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">PRESCRIPTION</p>
                <h2 id="doctor-prescriptions-medication-title">Medications</h2>
                <span className="doctor-prescriptions-medication-patient">
                  {viewingMedications.patientName}
                  {viewingMedications.patientNumber && ` · PAT No: ${viewingMedications.patientNumber}`}
                </span>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setViewingMedications(null)}
                aria-label="Close medications"
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <div className="doctor-prescriptions-medication-summary">
                <span>Prescribed items</span>
                <strong>{medicationsFor(viewingMedications).length}</strong>
              </div>
              <div className="doctor-prescriptions-medication-list">
                {medicationsFor(viewingMedications).map((medication, index) => {
                  const details = [
                    { label: 'Dosage', value: medication.dosage },
                    { label: 'Route', value: medication.route },
                    { label: 'Frequency', value: medication.frequency },
                    { label: 'Duration', value: medication.duration },
                  ].filter((detail) => detail.value.trim())
                  return (
                    <article className="doctor-prescriptions-medication-card" key={medication.id || `${medication.medication}-${index}`}>
                      <div className="doctor-prescriptions-medication-card-heading">
                        <span>{String(index + 1).padStart(2, '0')}</span>
                        <strong>{medication.medication}</strong>
                      </div>
                      {details.length > 0 && (
                        <dl>
                          {details.map((detail) => (
                            <div key={detail.label}>
                              <dt>{detail.label}</dt>
                              <dd>{detail.value}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {medication.instructions.trim() && <p>{medication.instructions}</p>}
                    </article>
                  )
                })}
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setViewingMedications(null)}>Close</button>
            </div>
          </section>
        </div>,
        document.body,
      )}
    </>
  )
}
