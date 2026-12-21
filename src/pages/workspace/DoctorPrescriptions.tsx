import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ActionIcon } from '../../components/ActionIcon'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { generateAndSaveInvoicePdfForAppointment } from '../../components/InvoiceDocument'
import { PaymentLockInfo } from '../../components/PaymentLockInfo'
import { DoctorPrescriptionListRecord, getAppointmentPrescription, hasPrescriptionRows, listDoctorPrescriptions, saveAppointmentPrescription, updateAppointmentStatus } from '../../api'
import { Toast, type ToastTone } from '../../components/Toast'
import { errorMessage, formatDay } from '../../format'
import { lookupKind, lookupRows, lookupStatusTone, lookupText, lookupValues } from '../../lookups'
import { useRoute } from '../../routing'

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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingId, setSavingId] = useState<number | null>(null)
  const [viewingMedications, setViewingMedications] = useState<DoctorPrescriptionListRecord | null>(null)
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const { navigate } = useRoute()
  const statusOptions = lookupRows('appointment.status')
  const doneStatuses = new Set(lookupValues('appointment.status', 'done'))

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: Date.now(), message, tone })
  }

  useEffect(() => {
    let active = true
    listDoctorPrescriptions()
      .then((items) => { if (active) setRows(items) })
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
        </div>
      ),
    },
    { key: 'date', header: 'Date', value: (row) => row.startAt, render: (row) => formatDay(row.startAt) },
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
              className="row-action action-view doctor-prescriptions-voice"
              type="button"
              title={`Start voice prescription for ${row.patientName}`}
              aria-label={`Start voice prescription for ${row.patientName}`}
              onClick={() => navigate(`/doctor/rx/${row.appointmentId}/prescription-voice`)}
            >
              <svg className="action-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="9" y="2" width="6" height="12" rx="3" />
                <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" />
              </svg>
            </button>
            <button
              className="row-action action-view doctor-prescriptions-open"
              type="button"
              title="Open prescription"
              aria-label="Open prescription"
              onClick={() => navigate(`/doctor/rx/${row.appointmentId}?from=prescriptions`)}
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
            {!loading && <span className="count-pill">{rows.length} {rows.length === 1 ? 'record' : 'records'}</span>}
          </div>
        </div>
        <div className="doctor-prescriptions-table">
          <DataTable
            rows={rows}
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
