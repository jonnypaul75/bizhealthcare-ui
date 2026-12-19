import { useEffect, useMemo, useState } from 'react'
import { JsonRecord, getAccessMe, listRecords, recordPatientViews } from '../../api'
import { errorMessage, formatDateOfBirth, formatTimeRange, money, text } from '../../format'
import { lookupLabel, lookupStatusTone, lookupText } from '../../lookups'
import { useRoute } from '../../routing'
import { PatientAppointmentPrescription } from './PatientAppointmentPrescription'
import { PatientWhatsAppChat } from './PatientWhatsAppChat'

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function dayParts(value: unknown) {
  if (value == null || value === '') return null
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return null
  return {
    day: pad(date.getDate()),
    month: date.toLocaleDateString(undefined, { month: 'short' }).toUpperCase(),
    year: String(date.getFullYear()),
  }
}

function patientLabel(row: JsonRecord | null) {
  const fallback = lookupText('patient.profile', 'fallback-patient') || 'Patient'
  if (!row) return fallback
  const display = text(row.displayName, '')
  if (display && display !== '—') return display
  const joined = [row.firstName, row.lastName].filter(Boolean).join(' ').trim()
  return joined || `${fallback} #${text(row.patientId)}`
}

function initialOf(name: string) {
  const letter = name.trim().charAt(0)
  return letter ? letter.toUpperCase() : 'P'
}

function reported(value: unknown) {
  const raw = text(value, '').trim()
  if (raw && raw !== '—') return raw
  return lookupText('patient.profile', 'none-reported')
}

function Icon({ paths }: { paths: string[] }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  )
}

const icons = {
  user: ['M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1', 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  phone: ['M6 3h3l2 5-2 1a12 12 0 0 0 6 6l1-2 5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z'],
  heart: ['M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6C19 16.5 12 21 12 21z'],
}

export function DoctorPatientProfile({ patientId, onClose }: { patientId: number; onClose?: () => void }) {
  const { navigate } = useRoute()
  const embedded = Boolean(onClose)
  const [patient, setPatient] = useState<JsonRecord | null>(null)
  const [appointments, setAppointments] = useState<JsonRecord[]>([])
  const [consultations, setConsultations] = useState<JsonRecord[]>([])
  const [doctors, setDoctors] = useState<JsonRecord[]>([])
  const [doctorName, setDoctorName] = useState(() => lookupText('patient.profile', 'fallback-doctor') || 'Doctor')
  const [tab, setTab] = useState<'appointments' | 'followups'>('appointments')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const backTo = useMemo(() => {
    const from = new URLSearchParams(window.location.search).get('from')
    return from === 'appointments' ? '/appointments' : '/patients'
  }, [patientId])

  function leave() {
    if (onClose) onClose()
    else navigate(backTo)
  }

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [patientRows, appointmentRows, consultationRows, doctorRows, me] = await Promise.all([
        listRecords('/api/Patients'),
        listRecords('/api/Appointments'),
        listRecords('/api/Consultations').catch(() => [] as JsonRecord[]),
        listRecords('/api/Doctors').catch(() => [] as JsonRecord[]),
        getAccessMe().catch(() => null),
      ])
      const match = patientRows.find((row) => Number(row.patientId) === patientId && row.isDeleted !== true) ?? null
      setPatient(match)
      setAppointments(appointmentRows.filter((row) => row.isDeleted !== true && Number(row.patientId) === patientId))
      setConsultations(consultationRows.filter((row) => row.isDeleted !== true && Number(row.patientId) === patientId))
      setDoctors(doctorRows.filter((row) => row.isDeleted !== true))
      if (me?.name) setDoctorName(me.name)
      if (match) {
        try { await recordPatientViews([patientId]) } catch { /* profile still opens if audit log fails */ }
      }
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [patientId])

  const followUps = useMemo(
    () => consultations.filter((row) => row.followUpDate != null && row.followUpDate !== ''),
    [consultations],
  )

  const doctorById = useMemo(() => {
    const map = new Map<number, JsonRecord>()
    for (const row of doctors) map.set(Number(row.doctorId), row)
    return map
  }, [doctors])

  const consultationByAppointment = useMemo(() => {
    const map = new Map<number, JsonRecord>()
    for (const row of consultations) {
      const appointmentId = Number(row.appointmentId)
      if (Number.isFinite(appointmentId)) map.set(appointmentId, row)
    }
    return map
  }, [consultations])

  function doctorForAppointment(row: JsonRecord) {
    const linked = consultationByAppointment.get(Number(row.appointmentId))
    const doctor = doctorById.get(Number(row.doctorId))
      ?? (linked ? doctorById.get(Number(linked.doctorId)) : undefined)
    const name = doctor ? text(doctor.name, '') : doctorName
    const prefix = lookupText('patient.profile', 'doctor-prefix')
    if (!prefix || name.startsWith(prefix) || /^dr\b/i.test(name)) return name
    return `${prefix} ${name}`.trim()
  }

  function feeForAppointment(row: JsonRecord) {
    const linked = consultationByAppointment.get(Number(row.appointmentId))
    const doctor = doctorById.get(Number(row.doctorId))
      ?? (linked ? doctorById.get(Number(linked.doctorId)) : undefined)
      ?? doctors[0]
    return money(doctor?.consultationFee)
  }

  const sortedAppointments = useMemo(
    () => [...appointments].sort((left, right) => String(right.startAt).localeCompare(String(left.startAt))),
    [appointments],
  )

  const sortedFollowUps = useMemo(
    () => [...followUps].sort((left, right) => String(right.followUpDate).localeCompare(String(left.followUpDate))),
    [followUps],
  )

  if (loading) return <div className="empty-state">{lookupText('patient.profile', 'loading')}</div>
  if (error) return <div className="alert error page-alert">{error}</div>
  if (!patient) {
    return (
      <section className={embedded ? 'doctor-profile-empty' : 'panel'}>
        <div className="empty-state">
          <h3>{lookupText('patient.profile', 'not-found-title')}</h3>
          <p>{lookupText('patient.profile', 'not-found-copy')}</p>
          <button type="button" className="secondary-button" onClick={leave}>{lookupText('patient.profile', 'close')}</button>
        </div>
      </section>
    )
  }

  const name = patientLabel(patient)
  const sexLabel = lookupLabel('patient.sex', patient.sex).toUpperCase() || text(patient.sex, '').toUpperCase()
  const allergies = reported(patient.allergies)
  const chronic = reported(patient.chronicConditions)
  const visitsLabel = lookupText('visit.summary', 'visits')
  const followupsLabel = lookupText('visit.summary', 'followups')

  return (
    <div className={`doctor-profile${embedded ? ' embedded' : ''}`}>
      {!embedded && (
        <button type="button" className="doctor-profile-back" onClick={leave}>
          ← {lookupText('patient.profile', backTo === '/appointments' ? 'back-appointments' : 'back-patients')}
        </button>
      )}

      <section className={`panel doctor-profile-card${embedded ? ' flat' : ''}`}>
        <div className="doctor-profile-top">
          <div className="doctor-profile-identity">
            <div className="doctor-profile-avatar" aria-hidden="true">{initialOf(name)}</div>
            <div>
              <h2>{name}</h2>
              <p>
                <span>#{text(patient.patientNumber, text(patient.patientId))}</span>
                {sexLabel ? <span className="doctor-profile-dot">{sexLabel}</span> : null}
              </p>
            </div>
          </div>
          <div className="doctor-profile-kpis">
            <article>
              <strong>{appointments.length}</strong>
              <span>{visitsLabel}</span>
            </article>
            <article>
              <strong>{followUps.length}</strong>
              <span>{followupsLabel}</span>
            </article>
          </div>
        </div>

        <div className="doctor-profile-grid">
          <div className="doctor-profile-block">
            <h3><i><Icon paths={icons.user} /></i> {lookupText('patient.profile', 'section-basic')}</h3>
            <dl>
              <div><dt>{lookupText('patient.profile', 'field-full-name')}</dt><dd>{name}</dd></div>
              <div><dt>{lookupText('patient.profile', 'field-gender')}</dt><dd>{sexLabel || '—'}</dd></div>
              <div><dt>Date of birth</dt><dd>{patient.dateOfBirth ? formatDateOfBirth(patient.dateOfBirth) : patient.approximateAgeYears != null ? `${patient.approximateAgeYears} years` : '—'}</dd></div>
            </dl>
          </div>
          <div className="doctor-profile-block">
            <h3><i><Icon paths={icons.phone} /></i> {lookupText('patient.profile', 'section-contact')}</h3>
            <dl>
              <div><dt>{lookupText('patient.profile', 'field-phone')}</dt><dd>{text(patient.phone)}</dd></div>
              <div><dt>{lookupText('patient.profile', 'field-email')}</dt><dd>{text(patient.email)}</dd></div>
            </dl>
          </div>
          <div className="doctor-profile-block">
            <h3><i><Icon paths={icons.heart} /></i> {lookupText('patient.profile', 'section-medical')}</h3>
            <dl>
              <div><dt>{lookupText('patient.profile', 'field-allergies')}</dt><dd>{allergies}</dd></div>
              <div><dt>{lookupText('patient.profile', 'field-chronic')}</dt><dd>{chronic}</dd></div>
            </dl>
          </div>
        </div>

      </section>

      <PatientWhatsAppChat
        patientId={patientId}
        patientName={name}
        phone={text(patient.phone, '')}
      />

      <section className={`panel doctor-profile-history${embedded ? ' flat' : ''}`}>
        <div className="doctor-profile-tabs" role="tablist" aria-label={lookupText('patient.profile', 'history-aria')}>
          <button type="button" role="tab" aria-selected={tab === 'appointments'} className={tab === 'appointments' ? 'on' : ''} onClick={() => setTab('appointments')}>
            {lookupText('patient.profile', 'tab-appointments')} <em>{appointments.length}</em>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'followups'} className={tab === 'followups' ? 'on' : ''} onClick={() => setTab('followups')}>
            {lookupText('patient.profile', 'tab-followups')} <em>{followUps.length}</em>
          </button>
        </div>

        {tab === 'appointments' ? (
          sortedAppointments.length === 0 ? (
            <div className="empty-state"><p>{lookupText('patient.profile', 'empty-appointments')}</p></div>
          ) : (
            <div className="doctor-profile-list">
              {sortedAppointments.map((row, index) => {
                const parts = dayParts(row.startAt)
                const status = lookupLabel('appointment.status', row.status) || text(row.status, '')
                const tone = lookupStatusTone('appointment.status', row.status)
                const token = lookupText('patient.profile', 'token-prefix')
                const linkedConsultation = consultationByAppointment.get(Number(row.appointmentId))
                const appointmentDoctor = doctorById.get(Number(row.doctorId))
                  ?? (linkedConsultation ? doctorById.get(Number(linkedConsultation.doctorId)) : undefined)
                return (
                  <article className="doctor-profile-visit" key={String(row.appointmentId)}>
                    <div className="doctor-profile-date" aria-hidden="true">
                      {parts ? (
                        <>
                          <strong>{parts.day}</strong>
                          <span>{parts.month}</span>
                          <span>{parts.year}</span>
                        </>
                      ) : <strong>—</strong>}
                    </div>
                    <div className="doctor-profile-visit-main">
                      <strong>{doctorForAppointment(row)}</strong>
                      <div className="doctor-profile-meta">
                        <span>{formatTimeRange(row.startAt, row.endAt)}</span>
                        <span>{token} #{text(row.appointmentNumber, String(index + 1))}</span>
                        <span>{feeForAppointment(row)}</span>
                        <span>{lookupLabel('appointment.type', row.appointmentType) || text(row.appointmentType, '')}</span>
                      </div>
                    </div>
                    <span className={`doctor-profile-status pill${tone ? ` ${tone}` : ''}`}>{status}</span>
                    <PatientAppointmentPrescription
                      appointment={row}
                      patient={patient}
                      doctor={appointmentDoctor}
                      doctorName={doctorForAppointment(row)}
                    />
                  </article>
                )
              })}
            </div>
          )
        ) : sortedFollowUps.length === 0 ? (
          <div className="empty-state"><p>{lookupText('patient.profile', 'empty-followups')}</p></div>
        ) : (
          <div className="doctor-profile-list">
            {sortedFollowUps.map((row) => {
              const parts = dayParts(row.followUpDate)
              const doctor = doctorById.get(Number(row.doctorId))
              return (
                <article className="doctor-profile-visit" key={String(row.consultationId)}>
                  <div className="doctor-profile-date" aria-hidden="true">
                    {parts ? (
                      <>
                        <strong>{parts.day}</strong>
                        <span>{parts.month}</span>
                        <span>{parts.year}</span>
                      </>
                    ) : <strong>—</strong>}
                  </div>
                  <div className="doctor-profile-visit-main">
                    <strong>{doctor ? text(doctor.name) : doctorName}</strong>
                    <div className="doctor-profile-meta">
                      <span>{text(row.chiefComplaint, lookupText('patient.profile', 'fallback-followup'))}</span>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
