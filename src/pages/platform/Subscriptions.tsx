import { useEffect, useState } from 'react'
import { JsonRecord } from '../../api'
import { errorMessage, formatDay, initials, money, text } from '../../format'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { useRoute } from '../../routing'
import { lookupLabel, lookupStatusClass } from '../../lookups'
import { Directory, raw, useRows } from './support'

export function SubscriptionsScreen() {
  const records = useRows('/api/Subscriptions')
  const tenants = useRows('/api/Tenants')
  const plans = useRows('/api/Plans')
  const error = records.error || tenants.error || plans.error
  return (
    <Directory records={{ ...records, error }} count={records.rows.length} eyebrow="BILLING" title="Subscriptions" emptyTitle="No subscriptions yet" emptyCopy="A subscription appears when a clinic is placed on a plan.">
      {records.rows.map((row) => {
        const tenant = tenants.rows.find((item) => item.tenantId === row.tenantId)
        const plan = plans.rows.find((item) => item.planId === row.planId)
        const status = Number(row.status)
        const name = text(tenant?.name, 'Unknown clinic')
        return (
          <div className="contact-row" key={text(row.subscriptionId)}>
            <div className="contact-avatar">{initials(name)}</div>
            <div className="contact-main"><strong>{name}</strong><span>{text(plan?.name, 'Unknown plan')}</span></div>
            <div className="contact-detail">{lookupLabel('billing.cycle', row.billingCycle) || text(row.billingCycle, '')}<small>Starts {formatDay(row.startsAt)}</small></div>
            <div className="contact-status"><span className={lookupStatusClass('subscription.status', status)}>{lookupLabel('subscription.status', status) || text(status, '')}</span></div>
          </div>
        )
      })}
    </Directory>
  )
}
