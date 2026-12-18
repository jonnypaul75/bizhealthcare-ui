import { useEffect, useMemo, useState } from 'react'
import { JsonRecord, getAccessMe, getSessionProfile, listRecords } from '../../api'
import { AdminDoctorViewCapsules, type AdminDoctorViewScope } from '../../components/AdminDoctorViewCapsules'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { errorMessage, formatTimeRange, text } from '../../format'
import { lookupLabel, lookupRows, lookupStatusTone, lookupText, lookupValues } from '../../lookups'
import { useRoute } from '../../routing'

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function dayKey(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function parseDay(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function sameDay(value: unknown, day: string) {
  if (value == null || value === '') return false
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return false
  return dayKey(date) === day
}

function greeting(now = new Date()) {
  const hour = now.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

function doctorGreetingName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'Doctor'
  if (parts.length === 1) return parts[0]
  const last = parts[parts.length - 1]
  if (/^doctor$/i.test(last) || /^dr\.?$/i.test(last)) return parts[0]
  return last
}

function patientName(patients: JsonRecord[], patientId: unknown) {
  const id = Number(patientId)
  const row = patients.find((item) => Number(item.patientId) === id)
  if (!row) return `Patient #${text(patientId)}`
  const display = text(row.displayName, '')
  if (display && display !== '—') return display
  return [row.firstName, row.lastName].filter(Boolean).join(' ').trim() || `Patient #${id}`
}

function monthMatrix(anchor: Date) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
  const start = new Date(first)
  start.setDate(1 - first.getDay())
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start)
    date.setDate(start.getDate() + index)
    return date
  })
}

function StatIcon({ paths }: { paths: string[] }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  )
}

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {dir === 'left' ? <path d="M15 6l-6 6 6 6" /> : <path d="M9 6l6 6-6 6" />}
    </svg>
  )
}

const icons = {
  calendar: ['M4 5h16v15H4z', 'M4 9h16', 'M8 3v4', 'M16 3v4'],
  check: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8 12.5l2.5 2.5L16 9'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v6l4 2'],
  users: ['M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1', 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M22 19v-1a3.5 3.5 0 0 0-2.6-3.4', 'M16.5 11a2.5 2.5 0 1 0 0-5'],
}

export function DoctorTodayScreen({ adminDoctorMode = false }: { adminDoctorMode?: boolean }) {
  const { navigate } = useRoute()
  const [day, setDay] = useState(() => dayKey(new Date()))
  const [appointments, setAppointments] = useState<JsonRecord[]>([])
  const [patients, setPatients] = useState<JsonRecord[]>([])
  const [doctors, setDoctors] = useState<JsonRecord[]>([])
  const [carePlans, setCarePlans] = useState<JsonRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [typeFilter, setTypeFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [doctorName, setDoctorName] = useState(getSessionProfile().name || 'Doctor')
  const [linkedDoctorId, setLinkedDoctorId] = useState<number | null>(null)
  const [adminDoctorScope, setAdminDoctorScope] = useState<AdminDoctorViewScope>('mine')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [appointmentRows, patientRows, doctorRows, carePlanRows, me] = await Promise.all([
        listRecords('/api/Appointments'),
        listRecords('/api/Patients'),
        listRecords('/api/Doctors'),
        listRecords('/api/CarePlans'),
        adminDoctorMode ? getAccessMe() : getAccessMe().catch(() => null),
      ])
      setAppointments(appointmentRows.filter((row) => row.isDeleted !== true))
      setPatients(patientRows.filter((row) => row.isDeleted !== true))
      setDoctors(doctorRows.filter((row) => row.isDeleted !== true))
      setCarePlans(carePlanRows.filter((row) => row.isDeleted !== true))
      if (me?.name) setDoctorName(me.name)
      setLinkedDoctorId(me?.doctorId ?? null)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  function assignedDoctorName(row: JsonRecord) {
    const doctorId = Number(row.doctorId)
    if (!Number.isInteger(doctorId) || doctorId <= 0) return ''
    const doctor = doctors.find((item) => Number(item.doctorId) === doctorId)
    return doctor ? text(doctor.name, '') : ''
  }

  const scopedAppointments = useMemo(
    () => adminDoctorMode && adminDoctorScope === 'mine'
      ? appointments.filter((row) => linkedDoctorId != null && Number(row.doctorId) === linkedDoctorId)
      : appointments,
    [adminDoctorMode, adminDoctorScope, appointments, linkedDoctorId],
  )

  const cancelled = useMemo(
    () => new Set([...lookupValues('appointment.status', 'cancelled'), ...lookupValues('appointment.status', 'noshow')]),
    [],
  )
  const done = useMemo(() => new Set(lookupValues('appointment.status', 'done')), [])
  const activePlanStatuses = useMemo(() => new Set(lookupValues('care.status', 'active')), [])
  const appointmentTypes = useMemo(() => lookupRows('appointment.type'), [])
  const weekdayLabels = useMemo(() => {
    const sunday = new Date(2024, 0, 7)
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(sunday)
      date.setDate(sunday.getDate() + index)
      return date.toLocaleDateString(undefined, { weekday: 'narrow' })
    })
  }, [])

  const dayAppointments = useMemo(() => {
    return scopedAppointments
      .filter((row) => showAll || sameDay(row.startAt, day))
      .filter((row) => typeFilter === 'all' || Number(row.appointmentType) === Number(typeFilter))
      .filter((row) => {
        const hay = `${patientName(patients, row.patientId)} ${assignedDoctorName(row)} ${formatTimeRange(row.startAt, row.endAt)} ${lookupLabel('appointment.type', row.appointmentType)}`.toLowerCase()
        return !query.trim() || hay.includes(query.trim().toLowerCase())
      })
      .sort((left, right) => String(left.startAt).localeCompare(String(right.startAt)))
  }, [day, doctors, patients, query, scopedAppointments, showAll, typeFilter])

  const todayActive = useMemo(
    () => scopedAppointments.filter((row) => sameDay(row.startAt, day) && !cancelled.has(Number(row.status))),
    [cancelled, day, scopedAppointments],
  )
  const completed = todayActive.filter((row) => done.has(Number(row.status))).length
  const remaining = Math.max(todayActive.length - completed, 0)
  const activePlans = carePlans.filter((row) =>
    activePlanStatuses.has(Number(row.status))
    && (!adminDoctorMode || adminDoctorScope === 'all'
      || linkedDoctorId != null && Number(row.doctorId) === linkedDoctorId),
  ).length
  const schedulePatientCount = new Set(scopedAppointments.map((row) => Number(row.patientId)).filter((id) => id > 0)).size

  const selected = parseDay(day)
  const calendarDays = monthMatrix(selected)
  const calendarWeeks = Array.from({ length: 6 }, (_, week) => calendarDays.slice(week * 7, week * 7 + 7))
  const monthLabel = selected.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const badge = selected.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })
  const queue = todayActive.filter((row) => !done.has(Number(row.status))).slice(0, 8)
  const shift = (days: number) => setDay(dayKey(new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + days)))
  const shiftMonth = (months: number) => {
    const probe = new Date(selected.getFullYear(), selected.getMonth() + months + 1, 0)
    const dayNum = Math.min(selected.getDate(), probe.getDate())
    setDay(dayKey(new Date(selected.getFullYear(), selected.getMonth() + months, dayNum)))
  }

  const stats = [
    { key: 'today', label: lookupText('visit.summary', 'today'), value: todayActive.length, icon: icons.calendar, tone: 'visits' },
    { key: 'done', label: lookupText('visit.summary', 'done'), value: completed, icon: icons.check, tone: 'patients' },
    { key: 'left', label: lookupText('visit.summary', 'remaining'), value: remaining, icon: icons.clock, tone: 'money' },
    { key: 'patients', label: lookupText('dash.metric', 'patients'), value: adminDoctorMode && adminDoctorScope === 'mine' ? schedulePatientCount : patients.length, icon: icons.users, tone: 'staff' },
    { key: 'plans', label: 'Active Treatment Plans', value: activePlans, icon: icons.calendar, tone: 'visits' },
  ]

  return (
    <div className="doctor-day">
      {adminDoctorMode && (
        <AdminDoctorViewCapsules
          area="schedule"
          value={adminDoctorScope}
          onChange={setAdminDoctorScope}
        />
      )}
      <section className="doctor-hello">
        <div>
          <h2>{greeting()}, Dr. {doctorGreetingName(doctorName)}</h2>
          <p>Your clinical schedule and patient queue for the selected day.</p>
        </div>
        <span className="doctor-date-chip">{badge}</span>
      </section>

      {error && <div className="alert error page-alert">{error}</div>}
      {adminDoctorMode && adminDoctorScope === 'mine' && linkedDoctorId == null && !loading && (
        <div className="alert error page-alert" role="alert">Link this account to a doctor profile to view your schedule.</div>
      )}

      <section className="metrics doctor-metrics">
        {stats.map((item) => (
          <article className={`metric tone-${item.tone}`} key={item.key}>
            <span className="metric-icon"><StatIcon paths={item.icon} /></span>
            <div>
              <span>{item.label}</span>
              <strong>{loading ? '…' : item.value}</strong>
            </div>
          </article>
        ))}
      </section>

      <div className="doctor-board">
        <section className="panel doctor-schedule">
          <div className="panel-heading doctor-schedule-head">
            <div>
              <h2>{lookupText('visit.summary', 'today')}</h2>
              <p>{showAll ? 'All visits in your roster' : `Schedule for ${badge}`}</p>
            </div>
            <div className="doctor-schedule-tools">
              <div className="doctor-day-nav">
                <button type="button" className="icon-button" aria-label="Previous day" onClick={() => shift(-1)}><Chevron dir="left" /></button>
                <input type="date" value={day} onChange={(event) => setDay(event.target.value || dayKey(new Date()))} aria-label="Schedule date" />
                <button type="button" className="icon-button" aria-label="Next day" onClick={() => shift(1)}><Chevron dir="right" /></button>
              </div>
              <button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>{loading ? <LoadingIndicator label="Refreshing schedule" compact /> : 'Refresh'}</button>
            </div>
          </div>

          <div className="doctor-toolbar-card">
            <label className="doctor-check">
              <input type="checkbox" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />
              <span>Show all</span>
            </label>
            <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} aria-label="Appointment type">
              <option value="all">{lookupText('appointment.range', 'all') || 'All'}</option>
              {appointmentTypes.map((item) => <option key={item.itemValue} value={item.itemValue}>{item.label}</option>)}
            </select>
            <label className="doctor-search">
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search patient or time" aria-label="Search appointments" />
            </label>
          </div>

          {loading ? (
            <div className="empty-state"><LoadingIndicator label="Loading schedule" /></div>
          ) : dayAppointments.length === 0 ? (
            <div className="empty-state doctor-empty">
              <div className="doctor-empty-icon" aria-hidden="true">
                <StatIcon paths={icons.calendar} />
              </div>
              <h3>No appointments today</h3>
              <p>Your schedule is clear for this day.</p>
              <button className="secondary-button" type="button" onClick={() => navigate('/appointments')}>Open appointments</button>
            </div>
          ) : (
            <div className="doctor-appt-table">
              <div className="doctor-appt-head" aria-hidden="true">
                <span>Time</span>
                <span>Patient</span>
                <span>Type</span>
                <span>Status</span>
                <span>Ref</span>
              </div>
              {dayAppointments.map((row) => {
                const isDone = done.has(Number(row.status))
                const isGone = cancelled.has(Number(row.status))
                const statusTone = lookupStatusTone('appointment.status', row.status)
                const doctorName = assignedDoctorName(row)
                return (
                  <button
                    type="button"
                    className={`doctor-appt-row${isDone ? ' done' : ''}${isGone ? ' cancelled' : ''}`}
                    key={String(row.appointmentId)}
                    onClick={() => navigate(adminDoctorMode ? '/doctor/appointments' : '/appointments')}
                  >
                    <strong>{formatTimeRange(row.startAt, row.endAt)}</strong>
                    <span className="doctor-appt-main">
                      <b>{patientName(patients, row.patientId)}</b>
                      {doctorName && <small>Doctor: {doctorName}</small>}
                    </span>
                    <span>{lookupLabel('appointment.type', row.appointmentType) || '—'}</span>
                    <span className={`doctor-status pill${statusTone ? ` ${statusTone}` : ''}`}>{lookupLabel('appointment.status', row.status) || text(row.status, '')}</span>
                    <em>{text(row.appointmentNumber, '—')}</em>
                  </button>
                )
              })}
            </div>
          )}
        </section>

        <aside className="doctor-side">
          <section className="panel doctor-calendar">
            <div className="doctor-cal-toolbar">
              <h2>{monthLabel}</h2>
              <div className="doctor-cal-nav">
                <button type="button" className="doctor-cal-nav-btn" aria-label="Previous month" onClick={() => shiftMonth(-1)}><Chevron dir="left" /></button>
                <button type="button" className="doctor-cal-nav-btn" aria-label="Next month" onClick={() => shiftMonth(1)}><Chevron dir="right" /></button>
              </div>
            </div>
            <table className="doctor-cal-table">
              <thead>
                <tr>
                  {weekdayLabels.map((label, index) => <th key={`dow-${index}`} scope="col">{label}</th>)}
                </tr>
              </thead>
              <tbody>
                {calendarWeeks.map((week, weekIndex) => (
                  <tr key={`week-${weekIndex}`}>
                    {week.map((date) => {
                      const key = dayKey(date)
                      const inMonth = date.getMonth() === selected.getMonth()
                      const hasVisit = scopedAppointments.some((row) => sameDay(row.startAt, key) && !cancelled.has(Number(row.status)))
                      return (
                        <td key={key}>
                          <button
                            type="button"
                            className={`doctor-cal-day${key === day ? ' selected' : ''}${inMonth ? '' : ' muted'}${hasVisit ? ' marked' : ''}`}
                            onClick={() => setDay(key)}
                          >
                            {date.getDate()}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>Today’s queue</h2>
                <p>Still waiting on {badge}</p>
              </div>
              <span className="count-pill">{queue.length}</span>
            </div>
            {queue.length === 0 ? (
              <div className="empty-state"><p>No patients waiting in your queue.</p></div>
            ) : (
              <div className="doctor-queue">
                {queue.map((row) => {
                  const doctorName = assignedDoctorName(row)
                  return (
                    <button type="button" className="doctor-queue-row" key={`q-${String(row.appointmentId)}`} onClick={() => navigate(adminDoctorMode ? '/doctor/appointments' : '/appointments')}>
                      <strong>{patientName(patients, row.patientId)}</strong>
                      <span>{formatTimeRange(row.startAt, row.endAt)} · {lookupLabel('appointment.status', row.status)}</span>
                      {doctorName && <small>Doctor: {doctorName}</small>}
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}

export function DoctorPlaceholder({ title, copy }: { title: string; copy: string }) {
  return (
    <>
      <section className="welcome-row">
        <div>
          <p className="eyebrow">Doctor</p>
          <h2>{title}</h2>
          <p>{copy}</p>
        </div>
      </section>
      <section className="panel">
        <div className="empty-state">
          <h3>Coming next</h3>
          <p>This doctor workspace page is reserved. The menu stays limited to your clinical lane.</p>
        </div>
      </section>
    </>
  )
}
