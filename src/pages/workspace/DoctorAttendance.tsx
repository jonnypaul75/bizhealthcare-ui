import { useEffect, useMemo, useState } from 'react'
import {
  checkDoctorAttendanceIn,
  checkDoctorAttendanceOut,
  getDoctorAttendanceMonth,
  type DoctorAttendanceMonth,
} from '../../api'
import { errorMessage } from '../../format'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import '../../styles/pages/doctor-attendance.css'

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function dateKey(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function parseDateKey(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function monthMatrix(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const start = new Date(first)
  start.setDate(1 - first.getDay())
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start)
    date.setDate(start.getDate() + index)
    return date
  })
}

function timeLabel(value: string | null) {
  return value
    ? new Date(value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : '—'
}

function durationLabel(start: string, end: string | null, now: number) {
  const seconds = Math.max(0, Math.floor(((end ? new Date(end).getTime() : now) - new Date(start).getTime()) / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainder = seconds % 60
  return `${pad(hours)}:${pad(minutes)}:${pad(remainder)}`
}

function monthLabel(date: Date) {
  return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}

export function DoctorAttendanceScreen() {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [attendance, setAttendance] = useState<DoctorAttendanceMonth | null>(null)
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now())

  async function load() {
    setLoading(true)
    setError('')
    try {
      const current = new Date()
      const monthStart = `${month.getFullYear()}-${pad(month.getMonth() + 1)}-01`
      const result = await getDoctorAttendanceMonth(
        monthStart,
        dateKey(current),
        -current.getTimezoneOffset(),
      )
      setAttendance(result)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [month])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const calendar = useMemo(() => {
    const days = new Map((attendance?.calendarDays ?? []).map((day) => [day.date, day]))
    return monthMatrix(month).map((date) => ({ date, day: days.get(dateKey(date)) }))
  }, [attendance, month])

  async function checkIn() {
    setWorking(true)
    setError('')
    try {
      const current = new Date()
      await checkDoctorAttendanceIn(dateKey(current), -current.getTimezoneOffset())
      await load()
    } catch (actionError) {
      setError(errorMessage(actionError))
    } finally {
      setWorking(false)
    }
  }

  async function checkOut() {
    const session = attendance?.currentSession
    if (!session) return
    setWorking(true)
    setError('')
    try {
      await checkDoctorAttendanceOut(session.workDate)
      await load()
    } catch (actionError) {
      setError(errorMessage(actionError))
    } finally {
      setWorking(false)
    }
  }

  const session = attendance?.currentSession ?? null
  const stats = attendance?.summary
  const chartMaximum = Math.max(8, ...(attendance?.workHours.map((item) => item.hours) ?? []))

  return (
    <section className="doctor-attendance">
      <header className="doctor-attendance-heading">
        <h2>My Attendance</h2>
        <span>Clock-in, clock-out and work hours</span>
      </header>

      {error && <div className="alert error" role="alert">{error}</div>}

      <section className={`doctor-attendance-session${session ? ' is-present' : ''}`}>
        <div className="doctor-attendance-session-main">
          <span className="doctor-attendance-clock-icon" aria-hidden="true">◷</span>
          <div>
            <span className="doctor-attendance-session-eyebrow">TODAY&apos;S SESSION</span>
            <strong>{session ? 'Present' : 'Not checked in'}</strong>
            <small>{session ? `Checked in at ${timeLabel(session.checkInAtUtc)}` : 'Check in to start recording today’s hours'}</small>
          </div>
        </div>
        <div className="doctor-attendance-session-time">
          <span>CHECK-IN</span>
          <strong>{session ? timeLabel(session.checkInAtUtc) : '—'}</strong>
        </div>
        <div className="doctor-attendance-session-time doctor-attendance-live-time">
          <span>{session ? 'LIVE DURATION' : 'WORK HOURS'}</span>
          <strong>{session ? durationLabel(session.checkInAtUtc, session.checkOutAtUtc, now) : '00:00:00'}</strong>
        </div>
        {session
          ? <button className="doctor-attendance-action is-checkout" type="button" onClick={checkOut} disabled={working || loading}>
            {working ? 'Saving…' : 'Check Out'}
          </button>
          : <button className="doctor-attendance-action" type="button" onClick={checkIn} disabled={working || loading}>
            {working ? 'Saving…' : 'Check In'}
          </button>}
      </section>

      <p className="doctor-attendance-privacy">
        Work times are stored with your doctor account. This page does not collect your location.
      </p>

      <div className="doctor-attendance-month-row">
        <div className="doctor-attendance-month-picker">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</button>
          <strong>{monthLabel(month)}</strong>
          <button type="button" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</button>
        </div>
        <button className="doctor-attendance-refresh" type="button" onClick={() => void load()} disabled={loading}>
          <span aria-hidden="true">↻</span> Refresh
        </button>
        <div className="doctor-attendance-stats">
          <div className="doctor-attendance-stat is-teal"><span>ATTENDANCE</span><strong>{stats?.attendancePercent ?? 0}%</strong></div>
          <div className="doctor-attendance-stat is-blue"><span>AVG HOURS</span><strong>{stats?.averageHours ?? 0}h</strong></div>
          <div className="doctor-attendance-stat is-green"><span>PRESENT</span><strong>{stats?.present ?? 0}</strong></div>
          <div className="doctor-attendance-stat is-amber"><span>LATE</span><strong>{stats?.late ?? 0}</strong></div>
          <div className="doctor-attendance-stat is-orange"><span>HALF DAY</span><strong>{stats?.halfDay ?? 0}</strong></div>
          <div className="doctor-attendance-stat is-slate"><span>WORKING DAYS</span><strong>{stats?.workingDays ?? 0}</strong></div>
        </div>
      </div>

      {loading && !attendance ? (
        <div className="panel"><div className="empty-state"><LoadingIndicator label="Loading attendance" /></div></div>
      ) : (
        <div className="doctor-attendance-lower">
          <section className="doctor-attendance-panel">
            <header className="doctor-attendance-panel-heading">
              <h3><span aria-hidden="true">▦</span> Attendance Calendar</h3>
            </header>
            <div className="doctor-attendance-calendar">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => (
                <span className="doctor-attendance-weekday" key={`${day}-${index}`}>{day}</span>
              ))}
              {calendar.map(({ date, day }) => {
                const inMonth = date.getMonth() === month.getMonth()
                const className = [
                  'doctor-attendance-calendar-day',
                  !inMonth ? 'is-outside' : '',
                  day ? `is-${day.status}` : '',
                  day?.date === dateKey(new Date()) ? 'is-today' : '',
                ].filter(Boolean).join(' ')
                return (
                  <div className={className} key={dateKey(date)} title={day?.status ?? ''}>
                    <span>{inMonth ? date.getDate() : ''}</span>
                    {day && day.hours > 0 && <small>{day.hours.toFixed(1)}h</small>}
                  </div>
                )
              })}
            </div>
            <div className="doctor-attendance-legend">
              <span><i className="is-present" /> Present</span>
              <span><i className="is-late" /> Late</span>
              <span><i className="is-half-day" /> Half day</span>
              <span><i className="is-absent" /> Absent</span>
            </div>
          </section>

          <section className="doctor-attendance-panel doctor-attendance-chart-panel">
            <header className="doctor-attendance-panel-heading">
              <div>
                <h3><span aria-hidden="true">▥</span> Daily Work Hours</h3>
                <p>8h target line</p>
              </div>
              <small>Last 5 working days</small>
            </header>
            <div className="doctor-attendance-chart">
              <div className="doctor-attendance-axis">
                {[8, 6, 4, 2, 0].map((value) => <span key={value}>{value}</span>)}
              </div>
              <div className="doctor-attendance-bars">
                {attendance?.workHours.length ? attendance.workHours.map((item) => (
                  <div className="doctor-attendance-bar-group" key={item.date}>
                    <div className="doctor-attendance-bar-track">
                      <div
                        className="doctor-attendance-bar"
                        style={{ height: `${Math.min(100, (item.hours / chartMaximum) * 100)}%` }}
                        title={`${item.hours.toFixed(1)} hours`}
                      />
                    </div>
                    <span>{parseDateKey(item.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                  </div>
                )) : <p className="doctor-attendance-chart-empty">No scheduled work days in this range.</p>}
              </div>
            </div>
            <div className="doctor-attendance-legend">
              <span><i className="is-present" /> Present</span>
              <span><i className="is-late" /> Late</span>
              <span><i className="is-half-day" /> Half day</span>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}
