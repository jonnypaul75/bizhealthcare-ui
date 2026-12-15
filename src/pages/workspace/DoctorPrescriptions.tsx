import { useEffect, useState } from 'react'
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
      render: (row) => <div><strong>{row.patientName}</strong>{row.patientNumber && <small>{row.patientNumber}</small>}</div>,
    },
    { key: 'date', header: 'Date', value: (row) => row.startAt, render: (row) => formatDay(row.startAt) },
    { key: 'medications', header: 'Medication', value: medicationSummary },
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
              className="row-action action-view"
              type="button"
              title="Open prescription"
              aria-label="Open prescription"
              onClick={() => navigate(`/doctor/rx/${row.appointmentId}?from=prescriptions`)}
            >
              <ActionIcon name="view" />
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
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(row) => String(row.consultationId)}
          loading={loading}
          emptyTitle="No prescriptions yet"
          emptyCopy="Saved prescriptions for your appointments will appear here."
        />
      </section>
    </>
  )
}
