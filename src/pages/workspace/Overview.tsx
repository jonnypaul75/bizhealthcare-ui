import { useEffect, useState } from 'react'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { Dashboard, DashboardTrend, RoleHome, getDashboard } from '../../api'
import { lookupRows, lookupText } from '../../lookups'
import { errorMessage, formatTimeRange, money, text } from '../../format'
import { useRoute } from '../../routing'
import { DoctorDashboardClock, DoctorDashboardInsights } from './DoctorDashboardInsights'

const blankHome: RoleHome = {
  roleKey: '',
  title: 'Dashboard',
  subtitle: '',
  metrics: [],
  queue: [],
  actions: [],
}

const blank: Dashboard = {
  staffCount: 0,
  activeDoctors: 0,
  totalPatients: 0,
  patientsThisMonth: 0,
  todayAppointments: 0,
  todayAppointmentsCompleted: 0,
  revenueToday: 0,
  revenueThisMonth: 0,
  scheduled: 0,
  confirmed: 0,
  completed: 0,
  cancelled: 0,
  pendingBills: 0,
  activePlans: 0,
  plansDone: 0,
  trends: [],
  alerts: [],
  doctorsOnDuty: [],
  followUpsToday: 0,
  newPatientsToday: 0,
  roleHome: blankHome,
}

export function OverviewScreen() {
  const { navigate } = useRoute()
  const [dashboard, setDashboard] = useState<Dashboard>(blank)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [updated, setUpdated] = useState<Date | null>(null)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const next = await getDashboard()
      setDashboard(next)
      setUpdated(new Date())
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const home = dashboard.roleHome ?? blankHome
  if (!home.roleKey) {
    return (
      <section className="panel" role={error ? 'alert' : 'status'} aria-live="polite">
        <div className="empty-state">
          {error ? <h3>Dashboard unavailable</h3> : <LoadingIndicator label="Loading your dashboard" centered />}
          {error && <><p>{error}</p><button className="secondary-button" type="button" onClick={() => void load()}>Try again</button></>}
        </div>
      </section>
    )
  }
  const isAdmin = home.roleKey === 'Admin'
  const isReceptionist = home.roleKey === 'Receptionist'
  const isDetailedRole = isAdmin || isReceptionist
  const topActions = home.roleKey === 'Doctor'
    ? home.actions.map((action) => action.route === '/consultations'
      ? { ...action, label: 'Appointments', route: '/appointments' }
      : action)
    : home.actions
  const stamp = updated
    ? updated.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })
    : ''

  return (
    <>
      <section className="welcome-row">
        <div>
          {home.roleKey ? <p className="eyebrow">{home.roleKey}</p> : null}
          <h2>{home.title}</h2>
          <p>{home.subtitle}{stamp ? ` · Updated ${stamp}` : ''}</p>
        </div>
        <div className="doctor-dashboard-toolbar">
          <div className="role-actions">
            {topActions.map((action) => (
              <button
                key={action.route + action.label}
                className={`secondary-button${isReceptionist ? ' receptionist-quick-action' : ''}`}
                data-receptionist-action={isReceptionist ? action.label : undefined}
                type="button"
                onClick={() => navigate(financeRoute(action.route))}
              >
                {action.label}
              </button>
            ))}
            <button
              className={`secondary-button${isReceptionist ? ' receptionist-quick-action is-refresh' : ''}`}
              type="button"
              onClick={() => void load()}
              disabled={loading}
            >
              {loading ? <LoadingIndicator label="Refreshing dashboard" compact /> : 'Refresh'}
            </button>
          </div>
          {home.roleKey === 'Doctor' && <DoctorDashboardClock />}
        </div>
      </section>
      {error && <div className="alert error page-alert">{error}</div>}

      {home.roleKey !== 'Doctor' && (
        <section className="metrics dash-metrics role-metrics">
          {(home.metrics.length > 0 ? home.metrics : fallbackMetrics(dashboard)).map((item) => (
            <button className={`metric metric-link tone-${item.key}${isDetailedRole ? ' admin-metric' : ''}`} type="button" key={item.key} onClick={() => navigate(financeRoute(item.route))}>
              <div className={isDetailedRole ? 'admin-metric-content' : undefined}>
                {isDetailedRole ? (
                  <div className="admin-metric-heading">
                    <span className="admin-metric-label">{item.label}</span>
                    <span className="admin-metric-icon" aria-hidden="true"><MetricIcon metricKey={item.key} /></span>
                  </div>
                ) : <span>{item.label}</span>}
                <strong>{loading && !updated ? '…' : formatMetric(item.value, item.key)}</strong>
                <small className={isDetailedRole ? 'admin-metric-hint' : undefined}>{item.hint}</small>
              </div>
            </button>
          ))}
        </section>
      )}

      {home.roleKey === 'Doctor' && <DoctorDashboardInsights calendar={<MonthCalendar />} />}

      {(isAdmin || isReceptionist) && <AdminStatusRow dashboard={dashboard} loading={loading && !updated} onNavigate={navigate} />}

      {home.roleKey !== 'Doctor' && <div className="clinic-board">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>{queueTitle(home.roleKey)}</h2>
              <p>{queueCopy(home.roleKey)}</p>
            </div>
            <span className="count-pill">{home.queue.length}</span>
          </div>
          {loading && !updated ? (
            <div className="empty-state"><LoadingIndicator label="Loading work queue" /></div>
          ) : home.queue.length === 0 ? (
            <div className="empty-state"><h3>Queue is clear</h3><p>Nothing waiting in your lane right now.</p></div>
          ) : isReceptionist ? (
            <>
              <section className="panel receptionist-today-panel">
                <div className="panel-heading">
                  <div><h2>Today at a glance</h2><p>Front-desk follow-up summary.</p></div>
                </div>
                <div className="summary-list receptionist-summary-list">
                  <button type="button" onClick={() => navigate('/patients')}><span>New patients</span><strong>{dashboard.newPatientsToday}</strong></button>
                  <button type="button" onClick={() => navigate('/appointments')}><span>Appointments today</span><strong>{dashboard.todayAppointments}</strong></button>
                  <button type="button" onClick={() => navigate('/invoices')}><span>Open bills</span><strong>{dashboard.pendingBills}</strong></button>
                </div>
              </section>
            </>
          ) : (
            <div className="role-queue">
              {home.queue.map((item) => (
                <button type="button" className={`role-queue-row${isReceptionist ? ' receptionist-queue-row' : ''}`} key={item.id} onClick={() => navigate(financeRoute(item.route))}>
                  {isReceptionist && item.startAtUtc ? (
                    <time className="role-queue-time" dateTime={item.startAtUtc}>{formatTimeRange(item.startAtUtc, item.endAtUtc)}</time>
                  ) : null}
                  <span className="role-queue-main">
                    <strong>{item.title}</strong>
                    <small>{item.subtitle}</small>
                  </span>
                  <span className="role-queue-arrow" aria-hidden="true">›</span>
                </button>
              ))}
            </div>
          )}
          {isAdmin && (
            <div className="admin-trend">
              <div className="panel-heading">
                <div>
                  <h2>Monthly activity trends</h2>
                  <p>Appointments and new patients, last 9 months.</p>
                </div>
                <div className="chart-legend">
                  <span><i className="swatch" style={{ background: 'var(--chart-4)' }} />Appointments</span>
                  <span><i className="swatch" style={{ background: 'var(--chart-2)' }} />New patients</span>
                </div>
              </div>
              {loading && !updated ? <div className="empty-state"><LoadingIndicator label="Loading chart" /></div> : dashboard.trends.length === 0 ? <div className="empty-state">No visit history yet.</div> : <TrendChart points={dashboard.trends} />}
            </div>
          )}
        </section>

        <aside className="clinic-rail">
          {isAdmin ? (
            <>
              <section className="panel">
                <div className="panel-heading"><div><h2>Live alerts</h2><p>Stock below the minimum.</p></div></div>
                {dashboard.alerts.length === 0 ? <div className="empty-state">No live alerts.</div> : (
                  <div className="alert-stack">
                    {dashboard.alerts.map((item) => (
                      <button className="stock-alert" type="button" key={item.inventoryItemId} onClick={() => navigate('/medicine-master')}>
                        <strong>{item.name}</strong>
                        <span>{text(item.quantityOnHand, '0')} on hand · minimum {text(item.minimumStock, '0')}</span>
                        <small>Go to Medicine Master</small>
                      </button>
                    ))}
                  </div>
                )}
              </section>
              <section className="panel">
                <div className="panel-heading"><div><h2>Today’s summary</h2></div></div>
                <div className="summary-list">
                  <button type="button" onClick={() => navigate('/consultations')}><span>Follow-ups</span><strong>{dashboard.followUpsToday}</strong></button>
                  <button type="button" onClick={() => navigate('/patients')}><span>New patients</span><strong>{dashboard.newPatientsToday}</strong></button>
                </div>
              </section>
            </>
          ) : isReceptionist ? (
            <MonthCalendar />
          ) : (
            <section className="panel">
              <div className="panel-heading"><div><h2>How this lane works</h2></div></div>
              <p className="role-guide">{roleGuide(home.roleKey)}</p>
            </section>
          )}
        </aside>
      </div>}
    </>
  )
}

function fallbackMetrics(dashboard: Dashboard) {
  return [
    { key: 'patients', label: lookupText('dash.metric', 'patients'), value: String(dashboard.totalPatients), hint: `+${dashboard.patientsThisMonth} this month`, route: '/patients' },
    { key: 'visits', label: lookupText('dash.metric', 'visits'), value: String(dashboard.todayAppointments), hint: `${dashboard.todayAppointmentsCompleted} completed`, route: '/appointments' },
    { key: 'money', label: lookupText('dash.metric', 'revenue'), value: String(dashboard.revenueToday), hint: `${money(dashboard.revenueThisMonth)} this month`, route: '/finance' },
    { key: 'bills', label: lookupText('dash.metric', 'pending-bills'), value: String(dashboard.pendingBills), hint: 'Balance due', route: '/invoices' },
  ]
}

function financeRoute(route: string) {
  return route === '/payments' ? '/finance' : route
}

function formatMetric(value: string, key: string) {
  if (key === 'money' || key === 'today' || key === 'month') {
    const amount = Number(value)
    return Number.isFinite(amount) ? money(amount) : value
  }
  return value
}

function queueTitle(role: string) {
  switch (role) {
    case 'Receptionist': return 'Today’s visit board'
    case 'Doctor': return 'Reports to sign'
    default: return 'Today’s board'
  }
}

function queueCopy(role: string) {
  switch (role) {
    case 'Receptionist': return 'Patients arriving or already booked for today.'
    case 'Doctor': return 'Draft reports waiting for verification and signature.'
    default: return 'What needs attention across the clinic today.'
  }
}

function roleGuide(role: string) {
  switch (role) {
    case 'Receptionist':
      return 'Register patients, book visits, check people in, and take counter payments. Your home shows today’s board and open bills.'
    case 'Doctor':
      return 'See your consultations and follow-ups for today, and sign draft reports. Link your login on Doctors to see your own visits.'
    default:
      return 'You see the clinic-wide command view: staffing, visits, revenue, and operational alerts.'
  }
}

function AdminStatusRow({ dashboard, loading, onNavigate }: { dashboard: Dashboard; loading: boolean; onNavigate: (path: string) => void }) {
  const statusLabel = (kind: string) => lookupRows('appointment.status').find((item) => item.kind === kind)?.label ?? ''
  const statuses = [
    { label: statusLabel('scheduled'), value: dashboard.scheduled, tone: 'var(--chart-4)', to: '/appointments' },
    { label: statusLabel('confirmed'), value: dashboard.confirmed, tone: 'var(--accent)', to: '/appointments' },
    { label: statusLabel('done'), value: dashboard.completed, tone: 'var(--chart-2)', to: '/appointments' },
    { label: statusLabel('cancelled'), value: dashboard.cancelled, tone: 'var(--danger)', to: '/appointments' },
  ]
  return (
    <section className="panel admin-status-panel">
      <div className="panel-heading"><div><h2>Visit status</h2></div></div>
      <div className="status-row compact">
        {statuses.map((item) => (
          <button className="status-tile" type="button" key={item.label} style={{ color: item.tone }} onClick={() => onNavigate(item.to)}>
            <span>{item.label}</span>
            <strong>{loading ? '…' : item.value}</strong>
          </button>
        ))}
      </div>
    </section>
  )
}

function MetricIcon({ metricKey }: { metricKey: string }) {
  const icon = metricKey === 'staff' ? (
    <><circle cx="9" cy="8" r="3" /><path d="M3.5 19v-1.5a5.5 5.5 0 0 1 11 0V19z" /><path d="M16 5.5a3 3 0 0 1 0 5.5M18 14a4.5 4.5 0 0 1 2.5 4v1" /></>
  ) : metricKey === 'patients' ? (
    <><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20v-1a7.5 7.5 0 0 1 15 0v1z" /></>
  ) : metricKey === 'visits' ? (
    <><rect x="3.5" y="5" width="17" height="16" rx="3" /><path d="M7.5 3v4M16.5 3v4M3.5 10h17M8 14h3M8 17h6" /></>
  ) : metricKey === 'money' ? (
    <><rect x="3" y="5" width="18" height="15" rx="3" /><path d="M3 9h18M7 5V3h10v2M15 14h3" /><circle cx="15" cy="14" r=".7" fill="currentColor" stroke="none" /></>
  ) : metricKey === 'bills' ? (
    <><path d="M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z" /><path d="M14 3.5V8h4M8 12h8M8 16h6" /></>
  ) : metricKey === 'alerts' ? (
    <><path d="m4 8 8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9" /><path d="M17.5 3.5v3M17.5 8.5v.1" /></>
  ) : metricKey === 'follow' ? (
    <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>
  ) : (
    <><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6m0-6-6 6" /></>
  )

  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
}

function TrendChart({ points }: { points: DashboardTrend[] }) {
  const width = 640
  const height = 240
  const left = 32
  const right = 12
  const top = 16
  const bottom = 28
  const plotW = width - left - right
  const plotH = height - top - bottom
  const peak = Math.max(4, ...points.flatMap((point) => [point.appointments, point.newPatients]))
  const ticks = [...new Set([peak, Math.round(peak / 2), 0])]
  const slot = plotW / Math.max(points.length, 1)
  const spot = (index: number, value: number) => ({
    x: left + index * slot + slot / 2,
    y: top + plotH - (value / peak) * plotH,
  })
  const line = (key: 'appointments' | 'newPatients') => points.map((point, index) => {
    const place = spot(index, point[key])
    return `${place.x},${place.y}`
  }).join(' ')
  const summary = points.map((point) => `${point.month}: ${point.appointments} appointments, ${point.newPatients} new patients`).join('; ')

  return (
    <svg className="column-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Monthly activity. ${summary}`}>
      {ticks.map((tick) => {
        const y = top + plotH - (tick / peak) * plotH
        return (
          <g key={tick}>
            <line className="grid" x1={left} x2={width - right} y1={y} y2={y} />
            <text className="tick" x={left - 8} y={y + 4} textAnchor="end">{tick}</text>
          </g>
        )
      })}
      <polyline className="trend appointments" points={line('appointments')} />
      <polyline className="trend patients" points={line('newPatients')} />
      {points.map((point, index) => {
        const visits = spot(index, point.appointments)
        const people = spot(index, point.newPatients)
        return (
          <g key={`${point.month}-${index}`}>
            <circle className="dot appointments" cx={visits.x} cy={visits.y} r="3.5" />
            <circle className="dot patients" cx={people.x} cy={people.y} r="3.5" />
            <text className="tick" x={visits.x} y={height - 8} textAnchor="middle">{point.month}</text>
            <title>{`${point.month}: ${point.appointments} appointments, ${point.newPatients} new patients`}</title>
          </g>
        )
      })}
    </svg>
  )
}

function MonthCalendar() {
  const [cursor, setCursor] = useState(() => new Date())
  const year = cursor.getFullYear()
  const month = cursor.getMonth()
  const first = new Date(year, month, 1).getDay()
  const days = new Date(year, month + 1, 0).getDate()
  const today = new Date()
  const cells: Array<number | null> = [...Array(first).fill(null), ...Array.from({ length: days }, (_, index) => index + 1)]
  const title = cursor.toLocaleString(undefined, { month: 'long', year: 'numeric' })

  return (
    <section className="panel month-card">
      <div className="panel-heading">
        <div><p className="eyebrow">Date</p><h2>{title}</h2></div>
        <div className="month-nav">
          <button type="button" aria-label="Previous month" onClick={() => setCursor(new Date(year, month - 1, 1))}>‹</button>
          <button type="button" aria-label="Next month" onClick={() => setCursor(new Date(year, month + 1, 1))}>›</button>
        </div>
      </div>
      <div className="month-grid" aria-label={title}>
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <span className="month-dow" key={`${day}-${index}`}>{day}</span>)}
        {cells.map((day, index) => {
          const current = day !== null && today.getFullYear() === year && today.getMonth() === month && today.getDate() === day
          return <span className={current ? 'month-day today' : 'month-day'} key={index}>{day ?? ''}</span>
        })}
      </div>
    </section>
  )
}
