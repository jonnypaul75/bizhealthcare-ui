import { useEffect, useMemo, useState } from 'react'
import { DoctorPrescriptionListRecord, JsonRecord, listDoctorPrescriptions, listRecords } from '../../api'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { errorMessage, money } from '../../format'
import { lookupLabel, lookupValues } from '../../lookups'

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function dateKey(value: unknown) {
  if (value == null || value === '') return ''
  const date = value instanceof Date ? value : new Date(String(value))
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function dateLabel(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function consultationFee(row: DoctorPrescriptionListRecord) {
  const amount = Number(row.data?.consultationFee)
  return Number.isFinite(amount) && amount >= 0 ? amount : 0
}

function StatIcon({ paths }: { paths: string[] }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths.map((path) => <path key={path} d={path} />)}
    </svg>
  )
}

const icons = {
  appointments: ['M4 5h16v15H4z', 'M4 9h16', 'M8 3v4', 'M16 3v4'],
  revenue: ['M3 6h18v12H3z', 'M7 12h.01', 'M17 12h.01', 'M10 12h4'],
  today: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2'],
  patients: ['M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1', 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M22 19v-1a3.5 3.5 0 0 0-2.6-3.4', 'M16.5 11a2.5 2.5 0 1 0 0-5'],
  completion: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8 12.5l2.5 2.5L16 9'],
  average: ['M3 6h18v12H3z', 'M7 12h.01', 'M17 12h.01', 'M10 12h4'],
  online: ['M4 6h11v12H4z', 'M15 10l5-3v10l-5-3z'],
}

export function DoctorReportsScreen() {
  const [appointments, setAppointments] = useState<JsonRecord[]>([])
  const [prescriptions, setPrescriptions] = useState<DoctorPrescriptionListRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [appointmentRows, prescriptionRows] = await Promise.all([
        listRecords('/api/Appointments'),
        listDoctorPrescriptions(),
      ])
      setAppointments(appointmentRows.filter((row) => row.isDeleted !== true))
      setPrescriptions(prescriptionRows)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const feesByAppointment = useMemo(() => {
    const fees = new Map<number, number>()
    for (const row of prescriptions) {
      const appointmentId = Number(row.appointmentId)
      if (Number.isFinite(appointmentId) && !fees.has(appointmentId)) {
        fees.set(appointmentId, consultationFee(row))
      }
    }
    return fees
  }, [prescriptions])

  const cancelledStatuses = useMemo(
    () => new Set([...lookupValues('appointment.status', 'cancelled'), ...lookupValues('appointment.status', 'noshow')]),
    [],
  )
  const completedStatuses = useMemo(() => new Set(lookupValues('appointment.status', 'done')), [])
  const todayKey = dateKey(new Date())
  const todayAppointments = appointments.filter((row) => dateKey(row.startAt) === todayKey)
  const totalRevenue = appointments.reduce(
    (total, row) => total + (feesByAppointment.get(Number(row.appointmentId)) ?? 0),
    0,
  )
  const todayRevenue = todayAppointments.reduce(
    (total, row) => total + (feesByAppointment.get(Number(row.appointmentId)) ?? 0),
    0,
  )
  const totalPatients = new Set(appointments.map((row) => Number(row.patientId)).filter(Number.isFinite)).size
  const eligibleAppointments = appointments.filter((row) => !cancelledStatuses.has(Number(row.status)))
  const completedAppointments = eligibleAppointments.filter((row) => completedStatuses.has(Number(row.status))).length
  const completionRate = eligibleAppointments.length
    ? Math.round((completedAppointments / eligibleAppointments.length) * 100)
    : 0
  const onlineAppointments = appointments.filter(
    (row) => lookupLabel('appointment.type', row.appointmentType).trim().toLowerCase() === 'online',
  ).length

  const dailyRows = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const start = new Date(today)
    start.setDate(start.getDate() - 29)
    const rows = Array.from({ length: 30 }, (_, index) => {
      const date = new Date(start)
      date.setDate(start.getDate() + index)
      return { key: dateKey(date), label: dateLabel(dateKey(date)), appointments: 0, revenue: 0 }
    })
    const byDate = new Map(rows.map((row) => [row.key, row]))
    for (const appointment of appointments) {
      const row = byDate.get(dateKey(appointment.startAt))
      if (!row) continue
      row.appointments += 1
      row.revenue += feesByAppointment.get(Number(appointment.appointmentId)) ?? 0
    }
    return rows
  }, [appointments, feesByAppointment])

  const maxAppointments = Math.max(1, ...dailyRows.map((row) => row.appointments))
  const maxRevenue = Math.max(1, ...dailyRows.map((row) => row.revenue))
  const plot = { left: 36, right: 900, top: 16, bottom: 166 }
  const pointFor = (value: number, max: number, index: number): [number, number] => {
    const x = plot.left + (index * (plot.right - plot.left)) / (dailyRows.length - 1)
    const y = plot.bottom - (value / max) * (plot.bottom - plot.top)
    return [x, y]
  }
  const appointmentCoordinates = dailyRows.map((row, index) => pointFor(row.appointments, maxAppointments, index))
  const revenueCoordinates = dailyRows.map((row, index) => pointFor(row.revenue, maxRevenue, index))
  const appointmentPoints = appointmentCoordinates.map(([x, y]) => `${x},${y}`).join(' ')
  const revenuePoints = revenueCoordinates.map(([x, y]) => `${x},${y}`).join(' ')
  const onlinePercent = appointments.length ? (onlineAppointments / appointments.length) * 100 : 0
  const circumference = 2 * Math.PI * 54
  const onlineArc = (onlinePercent / 100) * circumference

  const metrics = [
    { key: 'appointments', label: 'Total Appointments', value: appointments.length, detail: 'All scheduled visits', tone: 'visits', icon: icons.appointments },
    { key: 'revenue', label: 'Total Revenue', value: money(totalRevenue), detail: 'From saved consultation fees', tone: 'money', icon: icons.revenue },
    { key: 'today', label: "Today's Appointments", value: todayAppointments.length, detail: 'Scheduled for today', tone: 'patients', icon: icons.today },
    { key: 'today-revenue', label: "Today's Revenue", value: money(todayRevenue), detail: 'Recorded consultation fees', tone: 'money', icon: icons.revenue },
    { key: 'patients', label: 'Total Patients', value: totalPatients, detail: 'Patients with appointments', tone: 'staff', icon: icons.patients },
    { key: 'completion', label: 'Completion Rate', value: `${completionRate}%`, detail: 'Excludes cancelled and no-show', tone: 'visits', icon: icons.completion },
    { key: 'average', label: 'Avg Revenue / Visit', value: money(completedAppointments ? totalRevenue / completedAppointments : 0), detail: 'Per completed visit', tone: 'money', icon: icons.average },
    { key: 'online', label: 'Online Appointments', value: onlineAppointments, detail: 'All online visits', tone: 'patients', icon: icons.online },
  ]

  return (
    <div>
      <section className="welcome-row">
        <div>
          <p className="eyebrow">Doctor</p>
          <h2>Reports &amp; Analytics</h2>
          <p>Your appointment activity and consultation fee overview.</p>
        </div>
        <button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>
          {loading ? <LoadingIndicator label="Refreshing reports" compact /> : 'Refresh'}
        </button>
      </section>

      {error && <div className="alert error page-alert">{error}</div>}

      <section className="metrics dash-metrics" aria-label="Doctor report summary">
        {metrics.map((item) => (
          <article className={`metric tone-${item.tone}`} key={item.key}>
            <span className="metric-icon"><StatIcon paths={item.icon} /></span>
            <div>
              <span>{item.label}</span>
              <strong>{loading ? '…' : item.value}</strong>
              <small>{item.detail}</small>
            </div>
          </article>
        ))}
      </section>

      <div className="trend-split">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Daily Appointments &amp; Revenue</h2>
              <p>Last 30 days · each series uses its own scale</p>
            </div>
          </div>
          {loading ? <div className="empty-state"><LoadingIndicator label="Loading report data" /></div> : (
            <div className="bar-chart">
              <div className="chart-legend">
                <span><i className="swatch" style={{ background: 'var(--chart-4)' }} />Appointments</span>
                <span><i className="swatch" style={{ background: 'var(--chart-2)' }} />Consultation revenue</span>
              </div>
              <svg className="column-chart" viewBox="0 0 940 210" role="img" aria-label="Daily appointments and consultation revenue for the last 30 days">
                {[plot.top, (plot.top + plot.bottom) / 2, plot.bottom].map((y) => (
                  <line key={y} className="grid" x1={plot.left} x2={plot.right} y1={y} y2={y} />
                ))}
                <polyline className="trend appointments" points={appointmentPoints} />
                <polyline className="trend patients" points={revenuePoints} />
                {dailyRows.map((row, index) => {
                  const [appointmentX, appointmentY] = appointmentCoordinates[index]
                  const [revenueX, revenueY] = revenueCoordinates[index]
                  return (
                    <g key={row.key}>
                      <circle className="dot appointments" cx={appointmentX} cy={appointmentY} r="2.8">
                        <title>{row.label}: {row.appointments} appointments</title>
                      </circle>
                      <circle className="dot patients" cx={revenueX} cy={revenueY} r="2.8">
                        <title>{row.label}: {money(row.revenue)} consultation revenue</title>
                      </circle>
                      {(index % 5 === 0 || index === dailyRows.length - 1) && <text className="tick" x={appointmentX} y="194" textAnchor="middle">{row.label}</text>}
                    </g>
                  )
                })}
              </svg>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Appointments by Type</h2>
              <p>Online visits compared with offline visits</p>
            </div>
          </div>
          {loading ? <div className="empty-state"><LoadingIndicator label="Loading report data" /></div> : (
            <div className="ring-layout">
              <svg className="ring" viewBox="0 0 140 140" role="img" aria-label={`Appointment types: ${appointments.length - onlineAppointments} offline, ${onlineAppointments} online`}>
                <circle cx="70" cy="70" r="54" fill="none" stroke="var(--surface-2)" strokeWidth="14" />
                {appointments.length > 0 && (
                  <>
                    <circle cx="70" cy="70" r="54" fill="none" stroke="var(--chart-4)" strokeWidth="14" strokeDasharray={`${circumference - onlineArc} ${circumference}`} transform="rotate(-90 70 70)" />
                    <circle cx="70" cy="70" r="54" fill="none" stroke="var(--accent)" strokeWidth="14" strokeDasharray={`${onlineArc} ${circumference}`} strokeDashoffset={-(circumference - onlineArc)} transform="rotate(-90 70 70)" />
                  </>
                )}
                <text x="70" y="66" textAnchor="middle" className="ring-total">{appointments.length}</text>
                <text x="70" y="84" textAnchor="middle" className="ring-caption">appointments</text>
              </svg>
              <div className="ring-legend">
                <span><i className="swatch" style={{ background: 'var(--chart-4)' }} />Offline<b>{appointments.length - onlineAppointments}</b></span>
                <span><i className="swatch" style={{ background: 'var(--accent)' }} />Online<b>{onlineAppointments}</b></span>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
