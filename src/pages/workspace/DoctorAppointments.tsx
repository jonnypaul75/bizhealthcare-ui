import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  getAccessMe,
  getAppointmentPrescription,
  getAppointmentPrescriptionEmailJob,
  getAppointmentPrescriptionEmailJobs,
  hasPrescriptionRows,
  JsonRecord,
  listRecords,
  saveAppointmentPrescription,
  type AppointmentPrescriptionEmailJobStatus,
  updateRecord,
} from '../../api'
import { ActionIcon } from '../../components/ActionIcon'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { generateAndSaveInvoicePdfForAppointment } from '../../components/InvoiceDocument'
import { PaymentLockInfo } from '../../components/PaymentLockInfo'
import { queueAppointmentPrescriptionPackage } from '../../components/queueAppointmentPrescriptionPackage'
import { Toast, type ToastTone } from '../../components/Toast'
import { errorMessage, formatTimeRange, text } from '../../format'
import { lookupKind, lookupLabel, lookupRows, lookupStatusTone, lookupText, lookupValues } from '../../lookups'
import { useRoute } from '../../routing'
import { DoctorPatientProfile } from './DoctorPatientProfile'

type Range = 'all' | 'today' | 'tomorrow' | 'custom'
type EmailJobStatus = AppointmentPrescriptionEmailJobStatus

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

function formatDate(value: unknown) {
  const key = dayKeyOf(value)
  if (!key) return '—'
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}

function formatWeekday(value: unknown) {
  const key = dayKeyOf(value)
  if (!key) return '—'
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'long' })
}

function patientName(patients: JsonRecord[], patientId: unknown) {
  const id = Number(patientId)
  const row = patients.find((item) => Number(item.patientId) === id)
  if (!row) return `Patient #${text(patientId)}`
  const display = text(row.displayName, '')
  if (display && display !== '—') return display
  return [row.firstName, row.lastName].filter(Boolean).join(' ').trim() || `Patient #${id}`
}

function patientPhone(patients: JsonRecord[], patientId: unknown) {
  const id = Number(patientId)
  return text(patients.find((item) => Number(item.patientId) === id)?.phone, '')
}

function doctorNameForAppointment(doctors: JsonRecord[], doctorId: unknown) {
  const id = Number(doctorId)
  const doctor = Number.isInteger(id) && id > 0
    ? doctors.find((item) => Number(item.doctorId) === id)
    : undefined
  return doctor ? text(doctor.name, '') : ''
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

function StatIcon({ paths }: { paths: string[] }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  )
}

function ConsultationIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3v5a4 4 0 0 0 8 0V3" />
      <path d="M4 3h4m4 0h4" />
      <path d="M10 12v1a4 4 0 0 0 4 4h1" />
      <circle cx="17" cy="17" r="2" />
    </svg>
  )
}

const icons = {
  calendar: ['M4 5h16v15H4z', 'M4 9h16', 'M8 3v4', 'M16 3v4'],
  check: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8 12.5l2.5 2.5L16 9'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v6l4 2'],
  cancel: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M15 9l-6 6', 'M9 9l6 6'],
}

export function DoctorAppointmentsScreen() {
  const { navigate } = useRoute()
  const [appointments, setAppointments] = useState<JsonRecord[]>([])
  const [patients, setPatients] = useState<JsonRecord[]>([])
  const [doctors, setDoctors] = useState<JsonRecord[]>([])
  const [linkedDoctorId, setLinkedDoctorId] = useState<number | null>(null)
  const [doctorProfileLoaded, setDoctorProfileLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<number | null>(null)
  const [emailingId, setEmailingId] = useState<number | null>(null)
  const [emailJobs, setEmailJobs] = useState<Record<number, EmailJobStatus>>({})
  const [emailAppointment, setEmailAppointment] = useState<JsonRecord | null>(null)
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const toastId = useRef(0)
  const notifiedEmailJobs = useRef(new Set<string>())
  const emailStatusErrors = useRef(new Set<string>())
  const [profileId, setProfileId] = useState<number | null>(null)
  const rangeOptions = useMemo(() => lookupRows('appointment.range'), [])
  const defaultRange = asRange(rangeOptions.find((item) => item.isDefault)?.itemCode)
    ?? asRange(rangeOptions[0]?.itemCode)
    ?? 'all'
  const [range, setRange] = useState<Range>(defaultRange)
  const [customDay, setCustomDay] = useState(() => dayKey(new Date()))

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: ++toastId.current, message, tone })
  }

  async function load() {
    setLoading(true)
    setToast(null)
    setDoctorProfileLoaded(false)
    try {
      const [appointmentRows, patientRows, doctorRows, me] = await Promise.all([
        listRecords('/api/Appointments'),
        listRecords('/api/Patients'),
        listRecords('/api/Doctors'),
        getAccessMe(),
      ])
      setAppointments(appointmentRows.filter((row) => row.isDeleted !== true))
      setPatients(patientRows.filter((row) => row.isDeleted !== true))
      setDoctors(doctorRows.filter((row) => row.isDeleted !== true))
      setLinkedDoctorId(me.doctorId ?? null)
      setDoctorProfileLoaded(true)
      try {
        const jobs = await getAppointmentPrescriptionEmailJobs()
        const latestJobs: Record<number, EmailJobStatus> = {}
        for (const job of jobs) {
          if (!latestJobs[job.appointmentId]) latestJobs[job.appointmentId] = job
        }
        setEmailJobs(latestJobs)
      } catch (statusError) {
        showToast(`Prescription email status could not be loaded: ${errorMessage(statusError)}`, 'error')
      }
    } catch (loadError) {
      showToast(errorMessage(loadError), 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  useEffect(() => {
    let cancelled = false
    let timer: number | null = null

    async function pollEmailJobs() {
      const activeJobs = Object.entries(emailJobs)
        .filter(([, job]) => job.status === 'queued' || job.status === 'sending')
      if (activeJobs.length === 0) return

      await Promise.all(activeJobs.map(async ([appointmentId, job]) => {
        try {
          const current = await getAppointmentPrescriptionEmailJob(Number(appointmentId), job.jobId)
          if (cancelled) return
          emailStatusErrors.current.delete(job.jobId)
          setEmailJobs((existing) => {
            const previous = existing[Number(appointmentId)]
            if (!previous || previous.jobId !== job.jobId ||
                (previous.status === current.status && previous.errorMessage === current.errorMessage))
              return existing
            return { ...existing, [Number(appointmentId)]: current }
          })
          if ((current.status === 'sent' || current.status === 'failed') &&
              !notifiedEmailJobs.current.has(job.jobId)) {
            notifiedEmailJobs.current.add(job.jobId)
            showToast(
              current.status === 'sent'
                ? `Prescription emailed to ${current.recipient}.`
                : current.errorMessage || 'The prescription email could not be sent.',
              current.status === 'sent' ? 'ok' : 'error',
            )
          }
        } catch (pollError) {
          if (cancelled || emailStatusErrors.current.has(job.jobId)) return
          emailStatusErrors.current.add(job.jobId)
          showToast(`Could not check the prescription email status: ${errorMessage(pollError)}`, 'error')
        }
      }))

      if (!cancelled) timer = window.setTimeout(() => void pollEmailJobs(), 1500)
    }

    void pollEmailJobs()
    return () => {
      cancelled = true
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [emailJobs])

  useEffect(() => {
    if (profileId == null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [profileId])

  const statusOptions = useMemo(() => lookupRows('appointment.status'), [])
  const doneStatuses = useMemo(() => new Set(lookupValues('appointment.status', 'done')), [])
  const cancelledStatuses = useMemo(
    () => new Set([...lookupValues('appointment.status', 'cancelled'), ...lookupValues('appointment.status', 'noshow')]),
    [],
  )

  const filtered = useMemo(() => {
    const today = dayKey(new Date())
    const tomorrow = dayKey(addDays(new Date(), 1))
    return appointments
      .filter((row) => linkedDoctorId != null && Number(row.doctorId) === linkedDoctorId)
      .filter((row) => {
        const key = dayKeyOf(row.startAt)
        if (range === 'today') return key === today
        if (range === 'tomorrow') return key === tomorrow
        if (range === 'custom') return key === customDay
        return true
      })
      .sort((left, right) => String(left.startAt).localeCompare(String(right.startAt)))
  }, [appointments, customDay, linkedDoctorId, range])

  const activeRows = useMemo(
    () => filtered.filter((row) => !cancelledStatuses.has(Number(row.status))),
    [cancelledStatuses, filtered],
  )
  const doneCount = activeRows.filter((row) => doneStatuses.has(Number(row.status))).length
  const remainingCount = Math.max(activeRows.length - doneCount, 0)
  const cancelledCount = filtered.filter((row) => cancelledStatuses.has(Number(row.status))).length

  const stats = [
    { key: 'total', label: lookupText('visit.summary', 'total'), value: filtered.length, tone: 'tone-all', icon: icons.calendar },
    { key: 'done', label: lookupText('visit.summary', 'done'), value: doneCount, tone: 'tone-done', icon: icons.check },
    { key: 'left', label: lookupText('visit.summary', 'remaining'), value: remainingCount, tone: 'tone-left', icon: icons.clock },
    { key: 'off', label: lookupText('visit.summary', 'cancelled-noshow') || lookupText('visit.summary', 'cancelled'), value: cancelledCount, tone: 'tone-off', icon: icons.cancel },
  ]

  async function saveStatus(row: JsonRecord, status: string) {
    const id = Number(row.appointmentId)
    if (!Number.isFinite(id)) return
    const nextStatus = Number(status)
    const completing = !doneStatuses.has(Number(row.status)) && doneStatuses.has(nextStatus)
    setSavingId(id)
    setToast(null)
    try {
      if (doneStatuses.has(nextStatus)) {
        const prescription = await getAppointmentPrescription(id)
        if (!prescription?.data || !hasPrescriptionRows(prescription.data)) {
          showToast('Add at least one medication or lab test row before completing this appointment.', 'error')
          return
        }
        await saveAppointmentPrescription(id, {
          status: 3,
          chiefComplaint: prescription.chiefComplaint ?? '',
          followUpDate: prescription.followUpDate,
          data: prescription.data,
        })
      } else {
        await updateRecord(`/api/Appointments/${id}`, { ...row, status: nextStatus })
      }
      setAppointments((current) => current.map((item) => Number(item.appointmentId) === id ? { ...item, status: nextStatus } : item))
      if (completing) {
        try {
          await generateAndSaveInvoicePdfForAppointment(id, true)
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

  async function sendPrescriptionEmail(row: JsonRecord) {
    const appointmentId = Number(row.appointmentId)
    if (!Number.isInteger(appointmentId) || appointmentId <= 0) return
    const patient = patients.find((item) => Number(item.patientId) === Number(row.patientId))
    const recipient = text(patient?.email, '').trim()
    if (!patient || !recipient) {
      showToast('Appointment completed, but prescription email could not be queued: add a valid email address to the patient profile.', 'error')
      return
    }

    setEmailingId(appointmentId)
    setToast(null)
    try {
      const result = await queueAppointmentPrescriptionPackage(appointmentId)
      setEmailJobs((current) => ({ ...current, [appointmentId]: result }))
      showToast(`Prescription email queued for ${result.recipient}.`)
      setEmailAppointment(null)
    } catch (sendError) {
      showToast(`Appointment completed, but prescription email could not be queued: ${errorMessage(sendError)}`, 'error')
    } finally {
      setEmailingId(null)
    }
  }

  const columns = useMemo<DataColumn<JsonRecord>[]>(() => [
    {
      key: 'number',
      header: 'Appointment No.',
      value: (row) => text(row.appointmentNumber, '—'),
    },
    {
      key: 'when',
      header: lookupText('appointment.page', 'col-when'),
      value: (row) => `${formatDate(row.startAt)} ${formatTimeRange(row.startAt, row.endAt)}`,
      sortValue: (row) => {
        const timestamp = new Date(String(row.startAt ?? '')).getTime()
        return Number.isNaN(timestamp) ? '' : new Date(timestamp).toISOString()
      },
      render: (row) => (
        <div className="appointment-date-time">
          <span className="appointment-weekday">{formatWeekday(row.startAt)}</span>
          <span>{formatDate(row.startAt)}</span>
          <strong>{formatTimeRange(row.startAt, row.endAt)}</strong>
        </div>
      ),
    },
    {
      key: 'patient',
      header: lookupText('appointment.page', 'col-patient'),
      value: (row) => patientName(patients, row.patientId),
      render: (row) => {
        const phone = patientPhone(patients, row.patientId)
        return (
          <div className="doctor-appts-patient">
            <button
              type="button"
              className="doctor-link"
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                const id = Number(row.patientId)
                if (Number.isFinite(id) && id > 0) setProfileId(id)
              }}
            >
              {patientName(patients, row.patientId)}
            </button>
            {phone && <span>Phone: {phone}</span>}
            {doctorNameForAppointment(doctors, row.doctorId) && <span>Doctor: {doctorNameForAppointment(doctors, row.doctorId)}</span>}
          </div>
        )
      },
    },
    {
      key: 'type',
      header: lookupText('appointment.page', 'col-type'),
      value: (row) => lookupLabel('appointment.type', row.appointmentType) || text(row.appointmentType, ''),
      render: (row) => (
        <span className="doctor-appts-type">
          {lookupLabel('appointment.type', row.appointmentType) || text(row.appointmentType, '')}
        </span>
      ),
    },
    {
      key: 'status',
      header: lookupText('appointment.page', 'col-status'),
      value: (row) => lookupLabel('appointment.status', row.status) || text(row.status, ''),
      render: (row) => {
        const tone = lookupStatusTone('appointment.status', row.status)
        const label = lookupLabel('appointment.status', row.status) || text(row.status, '')
        return (
          <span className={`doctor-appts-status-pill pill${tone ? ` ${tone}` : ''}`}>
            {label}
          </span>
        )
      },
    },
    {
      key: 'action',
      header: lookupText('appointment.page', 'col-action'),
      value: () => '',
      render: (row) => {
        const id = Number(row.appointmentId)
        const tone = lookupStatusTone('appointment.status', row.status)
        const patientEmail = text(
          patients.find((item) => Number(item.patientId) === Number(row.patientId))?.email,
          '',
        ).trim()
        const hasPatientEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientEmail)
        const emailJob = emailJobs[id]
        const emailInProgress = emailJob?.status === 'queued' || emailJob?.status === 'sending'
        const consultLabel = lookupText('appointment.page', 'cta-consult') || 'Consult'
        return (
          <div className="doctor-appts-actions">
            <button
              type="button"
              className="primary-button doctor-appts-consult"
              title={consultLabel}
              aria-label={`${consultLabel} for ${patientName(patients, row.patientId)}`}
              onClick={() => navigate(`/doctor/rx/${id}/prescription-voice?from=appointments`)}
            >
              <ConsultationIcon />
            </button>
            <button
              type="button"
              className="secondary-button doctor-appts-profile"
              title={lookupText('appointment.page', 'cta-profile') || 'View profile'}
              aria-label={lookupText('appointment.page', 'cta-profile') || 'View profile'}
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                const patientId = Number(row.patientId)
                if (Number.isFinite(patientId) && patientId > 0) setProfileId(patientId)
              }}
            >
              <ActionIcon name="profile" />
            </button>
            {doneStatuses.has(Number(row.status)) && (
              <>
                <button
                  type="button"
                  className="secondary-button doctor-appts-email"
                  disabled={!hasPatientEmail || emailingId === id || emailInProgress}
                  title={!hasPatientEmail ? 'Add a valid patient email address to enable sending.' : emailingId === id || emailInProgress ? 'Sending prescription email' : 'Email prescription'}
                  aria-label={!hasPatientEmail ? 'Email prescription unavailable: add a valid patient email address' : emailingId === id || emailInProgress ? 'Sending prescription email' : 'Email prescription'}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    setEmailAppointment(row)
                  }}
                >
                  <ActionIcon name="email" />
                </button>
                {emailJob && (
                  <span
                    className={`doctor-appts-email-status is-${emailJob.status}`}
                    role="status"
                    title={emailJob.errorMessage || undefined}
                  >
                    {emailJob.status === 'sent'
                      ? '✓ Done'
                      : emailJob.status === 'failed'
                        ? 'Failed'
                        : emailJob.status === 'sending'
                          ? 'Sending…'
                          : 'Queued'}
                  </span>
                )}
              </>
            )}
            {row.hasPayment === true && (
              <PaymentLockInfo kind="appointment" number={text(row.appointmentNumber, '')} iconOnly />
            )}
            <select
              className={`doctor-appts-status${tone ? ` status-${tone}` : ''}`}
              value={String(row.status ?? '')}
              disabled={savingId === id || row.hasPayment === true}
              title={row.hasPayment === true ? 'Payment received; appointment status cannot be changed.' : undefined}
              aria-label={`${lookupText('appointment.page', 'col-status')} ${patientName(patients, row.patientId)}`}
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
  ], [doctors, doneStatuses, emailJobs, emailingId, navigate, patients, savingId, statusOptions])

  const title = lookupText('appointment.range.title', range) || lookupText('appointment.range', range)
  const emailPatient = emailAppointment
    ? patients.find((item) => Number(item.patientId) === Number(emailAppointment.patientId))
    : undefined
  const emailAddress = text(emailPatient?.email, '').trim()
  const canSendEmail = Boolean(emailPatient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress))
  const emailAppointmentId = emailAppointment ? Number(emailAppointment.appointmentId) : null

  return (
    <div className="doctor-appts">
      <section className="welcome-row doctor-appts-hero">
        <div>
          <p className="eyebrow">{lookupText('appointment.page', 'eyebrow')}</p>
          <h2>{title}</h2>
          <p>{lookupText('appointment.page', 'subtitle')}</p>
        </div>
        <button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>
          {loading ? lookupText('appointment.page', 'refreshing') : lookupText('appointment.page', 'refresh')}
        </button>
      </section>

      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      {doctorProfileLoaded && linkedDoctorId == null && (
        <div className="alert error page-alert" role="alert">Link this account to a doctor profile to view your appointments.</div>
      )}

      <section className="visit-stats cols-4 doctor-appts-stats" aria-label="Appointment summary">
        {stats.map((item) => (
          <article className={`visit-stat ${item.tone}`} key={item.key}>
            <i><StatIcon paths={item.icon} /></i>
            <div>
              <span>{item.label}</span>
              <strong>{loading ? '…' : item.value}</strong>
            </div>
          </article>
        ))}
      </section>

      <section className="panel doctor-appts-panel">
        <div className="panel-heading doctor-appts-heading">
          <div>
            <h2>{lookupText('appointment.page', 'list-title')}</h2>
            <p>{lookupText('appointment.page', 'list-subtitle')}</p>
          </div>
          <span className="count-pill">{filtered.length}</span>
        </div>

        <div className="doctor-toolbar-card doctor-appts-toolbar">
          <div className="doctor-range-pills" role="tablist" aria-label="Appointment range">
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
              aria-label="Custom date"
            />
          )}
        </div>

        <div className="doctor-appts-table-card">
          <DataTable
            rows={filtered}
            columns={columns}
            rowKey={(row) => String(row.appointmentId)}
            loading={loading}
            initialSortKey="when"
            initialSortDirection="desc"
            searchPlaceholder="Search appointments or appointment number..."
            emptyTitle={lookupText('appointment.page', 'empty-title')}
            emptyCopy={lookupText('appointment.page', 'empty-copy')}
          />
        </div>
      </section>

      {profileId != null && createPortal(
        <div className="modal-backdrop">
          <div className="modal form-modal doctor-profile-modal" role="dialog" aria-modal="true" aria-label={lookupText('patient.profile', 'modal-title')}>
            <div className="modal-heading">
              <h2>{lookupText('patient.profile', 'modal-title')}</h2>
              <button type="button" className="close-button" onClick={() => setProfileId(null)} aria-label={lookupText('patient.profile', 'close')}>×</button>
            </div>
            <div className="modal-body">
              <DoctorPatientProfile patientId={profileId} onClose={() => setProfileId(null)} />
            </div>
          </div>
        </div>,
        document.body,
      )}

      {emailAppointment != null && createPortal(
        <div className="modal-backdrop">
          <div className="modal form-modal doctor-appts-email-modal" role="dialog" aria-modal="true" aria-labelledby="doctor-appts-email-title">
            <div className="modal-heading">
              <h2 id="doctor-appts-email-title">Email prescription package</h2>
              <button
                type="button"
                className="close-button"
                disabled={emailingId != null}
                onClick={() => setEmailAppointment(null)}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <div className="doctor-appts-email-summary">
                <span>Recipient</span>
                <strong>{emailAddress || 'No patient email address'}</strong>
                <p>
                  The email includes the English prescription, Hindi and Bengali copies when enabled by the clinic plan,
                  and saved patient-facing consultation recordings when audio is included in the clinic plan.
                  Private doctor-note recordings are excluded.
                  The email sends in the background; this row will show Done when delivery finishes.
                </p>
              </div>
              {!canSendEmail && (
                <div className="alert error" role="alert">
                  Add a valid email address to the patient profile before sending.
                </div>
              )}
              <div className="doctor-appts-email-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={emailingId != null}
                  onClick={() => setEmailAppointment(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="primary-button"
                  disabled={!canSendEmail || emailingId != null}
                  onClick={() => void sendPrescriptionEmail(emailAppointment)}
                >
                  {emailingId === emailAppointmentId ? 'Preparing and queueing…' : 'Send email'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
