import { useEffect, useState, type ReactNode } from 'react'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { initials, money, text } from '../../format'
import { useRoute } from '../../routing'
import { lookupKind, lookupLabel, lookupRows, lookupStatusClass } from '../../lookups'
import { currentSubscription, useRows } from './support'

const chartColors = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']
const statusColors = ['', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-5)', 'var(--faint)']

export function OverviewScreen() {
  const { navigate } = useRoute()
  const tenants = useRows('/api/Tenants')
  const plans = useRows('/api/Plans')
  const subscriptions = useRows('/api/Subscriptions')
  const invoices = useRows('/api/SubscriptionInvoices')
  const error = tenants.error || plans.error || subscriptions.error || invoices.error
  const loading = tenants.loading || plans.loading || subscriptions.loading || invoices.loading

  const clinics = tenants.rows.filter((row) => row.isDeleted !== true)
  const activeFirms = clinics.filter((row) => lookupKind('tenant.status', row.status) === 'live').length
  const liveSubs = subscriptions.rows.filter((row) => lookupKind('subscription.status', row.status) === 'live')
  const paid = invoices.rows.filter((row) => lookupKind('platform.invoice.status', row.status) === 'paid')
  const pending = invoices.rows.filter((row) => lookupKind('platform.invoice.status', row.status) === 'pending')
  const failed = invoices.rows.filter((row) => lookupKind('platform.invoice.status', row.status) === 'failed')
  const collected = paid.reduce((sum, row) => sum + Number(row.amount || 0), 0)
  const monthly = liveSubs.reduce((sum, row) => {
    const plan = plans.rows.find((item) => item.planId === row.planId)
    const yearly = lookupKind('billing.cycle', row.billingCycle) === 'yearly'
    const price = yearly ? Number(plan?.yearlyPrice || 0) / 12 : Number(plan?.monthlyPrice || 0)
    return sum + (Number.isFinite(price) ? price : 0)
  }, 0)

  const statuses = lookupRows('tenant.status').map((item) => ({
    label: item.label,
    count: clinics.filter((row) => Number(row.status) === item.itemValue).length,
    color: statusColors[item.itemValue] ?? 'var(--faint)',
  }))
  const plansBars = plans.rows.filter((plan) => plan.isActive !== false).map((plan, index) => ({
    name: text(plan.name),
    count: liveSubs.filter((row) => row.planId === plan.planId).length,
    color: chartColors[index % chartColors.length],
  }))
  const planPeak = Math.max(1, ...plansBars.map((bar) => bar.count))
  const subBars = lookupRows('subscription.status').map((item, index) => ({
    name: item.label,
    count: subscriptions.rows.filter((row) => Number(row.status) === item.itemValue).length,
    color: chartColors[index % chartColors.length],
  }))
  const subPeak = Math.max(1, ...subBars.map((bar) => bar.count))
  const recent = [...clinics].slice(0, 6)

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Platform</p>
          <h1>Dashboard</h1>
          <p>Clinics, plans, subscriptions, and what has been billed.</p>
        </div>
      </header>
      {error && <div className="alert error page-alert">{error}</div>}
      <section className="metrics dash-metrics">
        <Metric icon="◎" label="Organisations" value={loading ? <LoadingIndicator label="Loading organisations" compact /> : clinics.length} hint={`${activeFirms} active`} onClick={() => navigate('/platform/tenants')} />
        <Metric icon="◈" label="Live plans" value={loading ? <LoadingIndicator label="Loading plans" compact /> : plans.rows.filter((row) => row.isActive === true).length} hint="Ready for clinics" onClick={() => navigate('/platform/plans')} />
        <Metric icon="▤" label="Subscriptions" value={loading ? <LoadingIndicator label="Loading subscriptions" compact /> : liveSubs.length} hint={`${subscriptions.rows.length} in total`} onClick={() => navigate('/platform/subscriptions')} />
        <Metric icon="▧" label="Collected" value={loading ? <LoadingIndicator label="Loading collected total" compact /> : money(collected)} hint={loading ? '' : `${money(monthly)} / month listed`} onClick={() => navigate('/platform/invoices')} />
      </section>
      <section className="dash-grid dash-pair">
        <section className="panel">
          <div className="panel-heading"><div><h2>Organisation status</h2><p>How clinics stand right now.</p></div></div>
          {loading ? <div className="empty-state"><LoadingIndicator label="Loading chart" /></div> : (
            <div className="ring-layout">
              <Ring parts={statuses} />
              <div className="ring-legend">
                {statuses.map((part) => (
                  <span key={part.label}><i className="swatch" style={{ background: part.color }} />{part.label}<b>{part.count}</b></span>
                ))}
              </div>
            </div>
          )}
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>Clinics by plan</h2><p>Active and trialing subscriptions.</p></div></div>
          {loading ? <div className="empty-state"><LoadingIndicator label="Loading chart" /></div> : plansBars.length === 0 ? <div className="empty-state">No active plans yet.</div> : (
            <Bars rows={plansBars} peak={planPeak} />
          )}
        </section>
      </section>
      <section className="dash-grid">
        <section className="panel">
          <div className="panel-heading"><div><h2>Subscription health</h2><p>Every subscription, by status.</p></div></div>
          {loading ? <div className="empty-state"><LoadingIndicator label="Loading chart" /></div> : <Bars rows={subBars} peak={subPeak} />}
        </section>
        <section className="panel bill-panel">
          <div className="panel-heading"><div><h2>Billing</h2><p>Invoices raised for clinic plans.</p></div></div>
          {loading ? <div className="empty-state"><LoadingIndicator label="Loading chart" /></div> : (
            <>
              <div className="stack" aria-hidden="true">
                <i style={{ width: share(paid.length, invoices.rows.length), background: 'var(--chart-2)' }} />
                <i style={{ width: share(pending.length, invoices.rows.length), background: 'var(--chart-3)' }} />
                <i style={{ width: share(failed.length, invoices.rows.length), background: 'var(--chart-5)' }} />
              </div>
              <div className="bill-list">
                <p><i className="swatch" style={{ background: 'var(--chart-2)' }} />Paid<b>{paid.length}</b></p>
                <p><i className="swatch" style={{ background: 'var(--chart-3)' }} />Pending<b>{pending.length}</b></p>
                <p><i className="swatch" style={{ background: 'var(--chart-5)' }} />Failed<b>{failed.length}</b></p>
              </div>
            </>
          )}
        </section>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>Recent organisations</h2><p>A quick look at the clinics on the platform.</p></div></div>
        {loading ? <div className="empty-state"><LoadingIndicator label="Loading clinics" /></div> : recent.length === 0 ? <div className="empty-state">No clinics yet.</div> : (
          <div className="contact-list">
            {recent.map((clinic) => {
              const subscription = currentSubscription(subscriptions.rows, clinic.tenantId)
              const plan = plans.rows.find((item) => item.planId === subscription?.planId)
              const status = Number(clinic.status)
              const name = text(clinic.name, 'Unnamed clinic')
              return (
                <button className="contact-row" type="button" key={text(clinic.tenantId)} onClick={() => navigate('/platform/tenants')}>
                  <div className="contact-avatar">{initials(name)}</div>
                  <div className="contact-main"><strong>{name}</strong><span>{text(clinic.contactEmail, text(clinic.subdomain))}</span></div>
                  <div className="contact-detail">{text(plan?.name, 'No plan')}<small>{subscription ? lookupLabel('subscription.status', subscription.status) || 'Subscribed' : 'Not subscribed'}</small></div>
                  <div className="contact-status"><span className={lookupStatusClass('tenant.status', status)}>{lookupLabel('tenant.status', status) || text(status, '')}</span></div>
                </button>
              )
            })}
          </div>
        )}
      </section>
    </>
  )
}

function Metric({ icon, label, value, hint, onClick }: { icon: string; label: string; value: ReactNode; hint: string; onClick: () => void }) {
  return (
    <button className="metric metric-link" type="button" onClick={onClick}>
      <div className="metric-icon">{icon}</div>
      <div><span>{label}</span><strong>{value}</strong><small>{hint}</small></div>
    </button>
  )
}

function Bars({ rows, peak }: { rows: { name: string; count: number; color: string }[]; peak: number }) {
  return (
    <div className="bar-chart">
      {rows.map((row) => (
        <div className="bar-row" key={row.name}>
          <span>{row.name}</span>
          <div className="bar-track"><div className="bar-fill" style={{ width: `${(row.count / peak) * 100}%`, background: row.color }} /></div>
          <strong>{row.count}</strong>
        </div>
      ))}
    </div>
  )
}

function Ring({ parts }: { parts: { label: string; count: number; color: string }[] }) {
  const [drawn, setDrawn] = useState(false)
  const total = parts.reduce((sum, part) => sum + part.count, 0)
  const radius = 54
  const circumference = 2 * Math.PI * radius
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(true))
    return () => cancelAnimationFrame(frame)
  }, [total])

  let cursor = 0
  return (
    <svg className="ring" viewBox="0 0 140 140" role="img" aria-label="Organisation status">
      <circle cx="70" cy="70" r={radius} fill="none" stroke="var(--surface-2)" strokeWidth="14" />
      {total > 0 && parts.map((part) => {
        const length = (part.count / total) * circumference
        const dash = drawn ? `${length} ${circumference - length}` : `0 ${circumference}`
        const node = (
          <circle key={part.label} cx="70" cy="70" r={radius} fill="none" stroke={part.color} strokeWidth="14" strokeDasharray={dash} strokeDashoffset={-cursor} transform="rotate(-90 70 70)" />
        )
        cursor += length
        return node
      })}
      <text x="70" y="66" textAnchor="middle" className="ring-total">{total}</text>
      <text x="70" y="84" textAnchor="middle" className="ring-caption">clinics</text>
    </svg>
  )
}

function share(count: number, total: number) {
  if (total <= 0) return '0%'
  return `${(count / total) * 100}%`
}
