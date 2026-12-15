import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { listRecords, type JsonRecord } from '../../api'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { errorMessage, formatTimeRange, text } from '../../format'
import { lookupKind, lookupLabel, lookupRows, lookupStatusTone } from '../../lookups'
import '../../styles/doctor-dashboard-insights.css'

const statusChartColors = ['var(--accent)', 'var(--chart-4)', 'var(--chart-3)', 'var(--chart-2)', 'var(--chart-5)']

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function localDay(value: unknown) {
  if (value == null || value === '') return ''
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function timestamp(value: unknown) {
  const result = new Date(String(value ?? '')).getTime()
  return Number.isFinite(result) ? result : 0
}

function displayDate(value: unknown) {
  const date = new Date(String(value ?? ''))
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

function patientName(patients: JsonRecord[], patientId: unknown) {
  const id = Number(patientId)
  const patient = patients.find((item) => Number(item.patientId) === id)
  const displayName = text(patient?.displayName, '')
  if (displayName && displayName !== '—') return displayName
  return [patient?.firstName, patient?.lastName].filter(Boolean).join(' ').trim() || `Patient #${text(patientId)}`
}

export function DoctorDashboardInsights({ calendar }: { calendar?: ReactNode }) {
  const [appointments, setAppointments] = useState<JsonRecord[]>([])
  const [patients, setPatients] = useState<JsonRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [appointmentRows, patientRows] = await Promise.all([
        listRecords('/api/Appointments'),
        listRecords('/api/Patients'),
      ])
      setAppointments(appointmentRows.filter((row) => row.isDeleted !== true))
      setPatients(patientRows.filter((row) => row.isDeleted !== true))
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const nowDate = new Date()
  const now = nowDate.getTime()
  const today = localDay(nowDate)
  const cancelledKinds = new Set(['cancelled', 'noshow'])
  const activeAppointments = appointments.filter((row) => !cancelledKinds.has(lookupKind('appointment.status', row.status)))
  const todaysAppointments = appointments.filter((row) => localDay(row.startAt) === today)
  const upcomingAppointments = activeAppointments
    .filter((row) => timestamp(row.startAt) >= now)
    .sort((left, right) => timestamp(left.startAt) - timestamp(right.startAt))
    .slice(0, 5)
  const recentPatients = useMemo(() => {
    const seen = new Set<number>()
    return activeAppointments
      .filter((row) => timestamp(row.startAt) > 0 && timestamp(row.startAt) < now)
      .sort((left, right) => timestamp(right.startAt) - timestamp(left.startAt))
      .filter((row) => {
        const patientId = Number(row.patientId)
        if (!Number.isInteger(patientId) || patientId <= 0 || seen.has(patientId)) return false
        seen.add(patientId)
        return true
      })
      .slice(0, 5)
  }, [activeAppointments, now])
  const statusBreakdown = lookupRows('appointment.status')
    .map((status) => ({
      label: status.label,
      count: todaysAppointments.filter((row) => Number(row.status) === status.itemValue).length,
    }))
    .filter((status) => status.count > 0)
  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(nowDate)
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - 6 + index)
    const key = localDay(date)
    return {
      key,
      label: date.toLocaleDateString(undefined, { weekday: 'short' }),
      count: appointments.filter((row) => localDay(row.startAt) === key).length,
    }
  })
  const maxTrendCount = Math.max(1, ...weekDays.map((day) => day.count))
  const trendPoints = weekDays.map((day, index) => ({
    ...day,
    x: 42 + (index * 540) / 6,
    y: 18 + (1 - day.count / maxTrendCount) * 142,
  }))
  const linePath = trendPoints.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')
  const lineAreaPath = `${linePath} L ${trendPoints[trendPoints.length - 1].x} 160 L ${trendPoints[0].x} 160 Z`
  const trendTicks = [
    { y: 18, value: maxTrendCount },
    { y: 89, value: Math.round(maxTrendCount / 2) },
    { y: 160, value: 0 },
  ]
  const appointmentStatuses = lookupRows('appointment.status')
  const knownStatusValues = new Set(appointmentStatuses.map((status) => status.itemValue))
  const statusMix = appointmentStatuses
    .map((status) => ({
      label: status.label,
      count: appointments.filter((row) => Number(row.status) === status.itemValue).length,
    }))
    .filter((status) => status.count > 0)
  const otherStatuses = appointments.filter((row) => !knownStatusValues.has(Number(row.status))).length
  if (otherStatuses > 0) statusMix.push({ label: 'Other', count: otherStatuses })
  const totalStatusMix = statusMix.reduce((total, status) => total + status.count, 0)
  let pieOffset = 0
  const pieSlices = statusMix.map((status, index) => {
    const start = pieOffset
    pieOffset += (status.count / totalStatusMix) * 100
    return { ...status, start, end: pieOffset, color: statusChartColors[index % statusChartColors.length] }
  })
  const pieBackground = pieSlices.length
    ? `conic-gradient(${pieSlices.map((slice) => `${slice.color} ${slice.start}% ${slice.end}%`).join(', ')})`
    : 'var(--surface-2)'

  if (loading) return <LoadingIndicator label="Loading dashboard insights" centered />

  return (
    <section className="doctor-dashboard-insights" aria-label="Appointment and patient details">
      {error && <div className="alert error doctor-insights-error" role="alert">{error}</div>}

      <section className="doctor-insight-card">
        <div className="doctor-insight-heading">
          <div>
            <h2>Upcoming appointments</h2>
            <p>Your next scheduled patient visits.</p>
          </div>
          <span className="doctor-insight-count">{loading ? '…' : error ? '—' : upcomingAppointments.length}</span>
        </div>
        {loading ? (
          <div className="empty-state"><LoadingIndicator label="Loading appointments" /></div>
        ) : error ? (
          <div className="doctor-insight-empty">Appointment details are unavailable.</div>
        ) : upcomingAppointments.length === 0 ? (
          <div className="doctor-insight-empty">No upcoming appointments.</div>
        ) : (
          <div className="doctor-insight-list">
            {upcomingAppointments.map((row) => {
              const tone = lookupStatusTone('appointment.status', row.status)
              return (
                <article className="doctor-insight-row" key={String(row.appointmentId)}>
                  <span className="doctor-insight-date">{displayDate(row.startAt)}</span>
                  <div className="doctor-insight-row-copy">
                    <strong>{patientName(patients, row.patientId)}</strong>
                    <span>{formatTimeRange(row.startAt, row.endAt)} · {lookupLabel('appointment.type', row.appointmentType) || 'Appointment'}</span>
                  </div>
                  <span className={`doctor-insight-status pill${tone ? ` ${tone}` : ''}`}>{lookupLabel('appointment.status', row.status) || text(row.status)}</span>
                </article>
              )
            })}
          </div>
        )}
      </section>

      <section className="doctor-insight-card">
        <div className="doctor-insight-heading">
          <div>
            <h2>Today's appointments</h2>
            <p>Breakdown by appointment status.</p>
          </div>
          <span className="doctor-insight-count">{loading ? '…' : error ? '—' : todaysAppointments.length}</span>
        </div>
        {loading ? (
          <div className="empty-state"><LoadingIndicator label="Loading status breakdown" /></div>
        ) : error ? (
          <div className="doctor-insight-empty">Appointment details are unavailable.</div>
        ) : statusBreakdown.length === 0 ? (
          <div className="doctor-insight-empty">No appointments scheduled today.</div>
        ) : (
          <div className="doctor-status-breakdown">
            {statusBreakdown.map((status) => (
              <div className="doctor-status-breakdown-item" key={status.label}>
                <span>{status.label}</span>
                <strong>{status.count}</strong>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="doctor-insight-card recent-patients">
        <div className="doctor-insight-heading">
          <div>
            <h2>Recent patients</h2>
            <p>Patients from your latest appointments.</p>
          </div>
          <span className="doctor-insight-count">{loading ? '…' : error ? '—' : recentPatients.length}</span>
        </div>
        {loading ? (
          <div className="empty-state"><LoadingIndicator label="Loading recent patients" /></div>
        ) : error ? (
          <div className="doctor-insight-empty">Patient details are unavailable.</div>
        ) : recentPatients.length === 0 ? (
          <div className="doctor-insight-empty">No recent patients found.</div>
        ) : (
          <div className="doctor-recent-patients">
            {recentPatients.map((row) => {
              const patient = patients.find((item) => Number(item.patientId) === Number(row.patientId))
              return (
                <article className="doctor-recent-patient" key={String(row.patientId)}>
                  <span className="doctor-patient-initial" aria-hidden="true">
                    {patientName(patients, row.patientId).slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <strong>{patientName(patients, row.patientId)}</strong>
                    <span>{text(patient?.patientNumber, `Patient #${text(row.patientId)}`)}</span>
                  </div>
                  <time>{displayDate(row.startAt)}</time>
                </article>
              )
            })}
          </div>
        )}
      </section>

      <div className="doctor-insight-charts">
        <section className="doctor-insight-card">
          <div className="doctor-insight-heading">
            <div>
              <h2>Appointment trend</h2>
              <p>Appointments over the last seven days.</p>
            </div>
          </div>
          {loading ? (
            <div className="empty-state"><LoadingIndicator label="Loading appointment trend" /></div>
          ) : error ? (
            <div className="doctor-insight-empty">Appointment trend is unavailable.</div>
          ) : (
            <svg className="doctor-appointment-trend" viewBox="0 0 600 202" role="img" aria-label="Appointments over the last seven days">
              <defs>
                <linearGradient id="doctor-appointment-area" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity=".24" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
                </linearGradient>
              </defs>
              {trendTicks.map((tick) => (
                <g key={`${tick.y}-${tick.value}`}>
                  <line x1="42" y1={tick.y} x2="582" y2={tick.y} stroke="var(--line)" strokeDasharray="3 5" />
                  <text x="30" y={tick.y + 4} textAnchor="end" fill="var(--muted)" fontSize="10">{tick.value}</text>
                </g>
              ))}
              <path d={lineAreaPath} fill="url(#doctor-appointment-area)" />
              <path d={linePath} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              {trendPoints.map((point) => (
                <g key={point.key}>
                  <circle cx={point.x} cy={point.y} r="4" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2.5">
                    <title>{point.label}: {point.count} appointments</title>
                  </circle>
                  <text x={point.x} y="190" textAnchor="middle" fill="var(--muted)" fontSize="10">{point.label}</text>
                </g>
              ))}
            </svg>
          )}
        </section>

        <section className="doctor-insight-card">
          <div className="doctor-insight-heading">
            <div>
              <h2>Appointment status mix</h2>
              <p>All your appointments by status.</p>
            </div>
            <span className="doctor-insight-count">{loading ? '…' : error ? '—' : totalStatusMix}</span>
          </div>
          {loading ? (
            <div className="empty-state"><LoadingIndicator label="Loading status mix" /></div>
          ) : error ? (
            <div className="doctor-insight-empty">Appointment status mix is unavailable.</div>
          ) : pieSlices.length === 0 ? (
            <div className="doctor-insight-empty">No appointment status data yet.</div>
          ) : (
            <div className="doctor-insight-pie-layout">
              <div className="doctor-appointment-pie" role="img" aria-label={`${totalStatusMix} appointments by status`} style={{ background: pieBackground }}>
                <strong>{totalStatusMix}</strong>
                <span>appointments</span>
              </div>
              <div className="doctor-appointment-legend">
                {pieSlices.map((slice) => (
                  <div className="doctor-appointment-legend-item" key={slice.label}>
                    <span><i style={{ backgroundColor: slice.color }} />{slice.label}</span>
                    <strong>{slice.count}<small>{Math.round((slice.count / totalStatusMix) * 100)}%</small></strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
        {calendar}
      </div>
    </section>
  )
}

export function DoctorDashboardClock() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <time className="doctor-dashboard-clock" dateTime={now.toISOString()}>
      <span>{now.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</span>
      <strong>{now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</strong>
    </time>
  )
}
