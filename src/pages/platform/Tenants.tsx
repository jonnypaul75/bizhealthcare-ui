import { useEffect, useState } from 'react'
import { JsonRecord, PlatformTenantInput, createPlatformTenant, updatePlatformTenant } from '../../api'
import { errorMessage, formatDay, initials, money, text } from '../../format'
import { Combobox } from '../../components/Combobox'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { useRoute } from '../../routing'
import { lookupChoices, lookupLabel, lookupStatusClass } from '../../lookups'
import { Directory, currentSubscription, raw, useRows } from './support'

type TenantDraft = {
  tenantId: string
  name: string
  subdomain: string
  contactEmail: string
  status: string
  planId: string
  billingCycle: string
  isIndia: boolean
}

export function TenantsScreen() {
  const records = useRows('/api/Tenants')
  const subscriptions = useRows('/api/Subscriptions')
  const plans = useRows('/api/Plans')
  const [draft, setDraft] = useState<TenantDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const tenants = records.rows.filter((row) => row.isDeleted !== true)
  const activePlans = plans.rows.filter((plan) => plan.isActive !== false)
  const error = records.error || subscriptions.error || plans.error

  function openNew() {
    const starter = activePlans.find((plan) => String(plan.code).toUpperCase() === 'STARTER') ?? activePlans[0]
    setFormError('')
    setDraft({ tenantId: '', name: '', subdomain: '', contactEmail: '', status: '1', planId: starter ? raw(starter.planId) : '', billingCycle: '1', isIndia: true })
  }

  function openExisting(tenant: JsonRecord) {
    const subscription = currentSubscription(subscriptions.rows, tenant.tenantId)
    const country = typeof tenant.country === 'string' ? tenant.country.trim().toLowerCase() : ''
    setFormError('')
    setDraft({
      tenantId: raw(tenant.tenantId),
      name: raw(tenant.name),
      subdomain: raw(tenant.subdomain),
      contactEmail: raw(tenant.contactEmail),
      status: raw(tenant.status || 1),
      planId: subscription ? raw(subscription.planId) : '',
      billingCycle: subscription ? raw(subscription.billingCycle) : '1',
      isIndia: !country || country === 'india',
    })
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!draft) return
    setSaving(true)
    setFormError('')
    const body: PlatformTenantInput = {
      name: draft.name,
      subdomain: draft.subdomain,
      contactEmail: draft.contactEmail,
      status: Number(draft.status),
      planId: Number(draft.planId),
      billingCycle: Number(draft.billingCycle),
      isIndia: draft.isIndia,
    }
    try {
      if (draft.tenantId) await updatePlatformTenant(draft.tenantId, body)
      else await createPlatformTenant(body)
      setDraft(null)
      records.reload()
      subscriptions.reload()
    } catch (saveError) {
      setFormError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <div><p className="eyebrow">DIRECTORY</p><h2>All tenants</h2></div>
        <button className="primary-button" type="button" onClick={openNew}>Add clinic</button>
      </div>
      {draft && (
        <form className="editor" onSubmit={(event) => void save(event)}>
          {formError && <div className="alert error">{formError}</div>}
          <div className="form-grid two-col">
            <label>Clinic name<input value={draft.name} maxLength={200} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required /></label>
            <label>Subdomain<input value={draft.subdomain} maxLength={100} onChange={(event) => setDraft({ ...draft, subdomain: event.target.value })} placeholder="ashford-Health-Care" required /></label>
            <label>Contact email<input type="email" value={draft.contactEmail} maxLength={256} onChange={(event) => setDraft({ ...draft, contactEmail: event.target.value })} required /></label>
            <label>Status
              <Combobox value={draft.status} options={lookupChoices('tenant.status')} onChange={(next) => setDraft({ ...draft, status: next })} placeholder="Select status" />
            </label>
            <label>Plan
              <Combobox
                value={draft.planId}
                required
                placeholder="Choose a plan"
                options={activePlans.map((plan) => ({ value: raw(plan.planId), label: text(plan.name) }))}
                onChange={(next) => setDraft({ ...draft, planId: next })}
              />
            </label>
            <label>Billing
              <Combobox value={draft.billingCycle} options={lookupChoices('billing.cycle')} onChange={(next) => setDraft({ ...draft, billingCycle: next })} placeholder="Select billing" />
            </label>
            <label className="checkbox">
              <input type="checkbox" checked={draft.isIndia} onChange={(event) => setDraft({ ...draft, isIndia: event.target.checked })} />
              <span>India-based clinic (enable Aadhaar scanning for patient registration)</span>
            </label>
          </div>
          <div className="editor-actions">
            <button className="secondary-button" type="button" onClick={() => setDraft(null)}>Cancel</button>
            <button className="primary-button" type="submit" disabled={saving || !draft.planId}>{saving ? 'Saving…' : draft.tenantId ? 'Save clinic' : 'Create clinic'}</button>
          </div>
        </form>
      )}
      {error && <div className="alert error page-alert">{error}</div>}
      {records.loading ? <div className="empty-state"><LoadingIndicator label="Loading clinics" /></div> : tenants.length === 0 ? (
        <div className="empty-state"><h3>No tenants yet</h3><p>Add a clinic and place it on a plan.</p></div>
      ) : (
        <div className="contact-list">
          {tenants.map((tenant) => {
            const name = text(tenant.name, 'Unnamed clinic')
            const status = Number(tenant.status)
            const subscription = currentSubscription(subscriptions.rows, tenant.tenantId)
            const plan = plans.rows.find((row) => row.planId === subscription?.planId)
            const selected = draft?.tenantId === raw(tenant.tenantId)
            return (
              <button className={selected ? 'contact-row selected' : 'contact-row'} type="button" key={raw(tenant.tenantId)} onClick={() => openExisting(tenant)}>
                <div className="contact-avatar">{initials(name)}</div>
                <div className="contact-main"><strong>{name}</strong><span>{text(tenant.subdomain)}</span></div>
                <div className="contact-detail">{text(tenant.contactEmail)}<small>{plan ? text(plan.name) : 'No plan'}</small></div>
                <div className="contact-status"><span className={lookupStatusClass('tenant.status', status)}>{lookupLabel('tenant.status', status) || text(status, '')}</span></div>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
