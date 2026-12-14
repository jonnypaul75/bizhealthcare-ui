import { useEffect, useState } from 'react'
import { JsonRecord } from '../../api'
import { errorMessage, formatDay, initials, money, text } from '../../format'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { lookupLabel, lookupStatusClass } from '../../lookups'
import { useRows } from './support'

export function PlansScreen() {
  const records = useRows('/api/Plans')
  const columns: DataColumn<JsonRecord>[] = [
    { key: 'id', header: 'Plan ID', value: (plan) => text(plan.planId) },
    { key: 'code', header: 'Code', value: (plan) => text(plan.code) },
    { key: 'name', header: 'Plan name', value: (plan) => text(plan.name) },
    { key: 'price', header: lookupLabel('billing.cycle', 1), value: (plan) => money(plan.monthlyPrice) },
    { key: 'yearly', header: lookupLabel('billing.cycle', 2), value: (plan) => money(plan.yearlyPrice) },
    { key: 'status', header: 'Status', value: (plan) => lookupLabel('record.state', plan.isActive === true ? 1 : 2), render: (plan) => <span className={lookupStatusClass('record.state', plan.isActive === true ? 1 : 2)}>{lookupLabel('record.state', plan.isActive === true ? 1 : 2)}</span> },
  ]
  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Subscription catalog</p>
          <h1>Subscription Plans</h1>
          <p>Add plans and define their pricing and limits.</p>
        </div>
      </header>
      <section className="panel">
        <div className="panel-heading">
          <div><h2>Existing plans</h2><p>Plans currently available in the database.</p></div>
          <span className="count-pill">{records.rows.length} {records.rows.length === 1 ? 'record' : 'records'}</span>
        </div>
        {records.error && <div className="alert error page-alert">{records.error}</div>}
        <DataTable rows={records.rows} columns={columns} rowKey={(plan) => text(plan.planId)} loading={records.loading} emptyTitle="No plans yet" emptyCopy="Add a plan before a clinic can subscribe." />
      </section>
    </>
  )
}
