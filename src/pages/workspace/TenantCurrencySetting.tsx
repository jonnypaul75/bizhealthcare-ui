import { useEffect, useState, type FormEvent } from 'react'
import { createRecord, JsonRecord, listRecords, updateRecord } from '../../api'
import { errorMessage } from '../../format'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { lookupChoices, lookupDefault, normalizeCurrencyCode, setTenantCurrencyCode } from '../../lookups'

const currencySettingKey = 'CurrencyCode'

export function TenantCurrencySetting({ onSaved }: { onSaved: () => void }) {
  const [currency, setCurrency] = useState(() => lookupDefault('billing.currency') || 'INR')
  const [setting, setSetting] = useState<JsonRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    listRecords<JsonRecord>('/api/TenantSettings')
      .then((rows) => {
        if (!active) return
        const existing = rows.find((row) => String(row.key ?? '').trim().toLowerCase() === currencySettingKey.toLowerCase()) ?? null
        const savedCurrency = normalizeCurrencyCode(existing?.value)
        const nextCurrency = existing ? savedCurrency : lookupDefault('billing.currency') || 'INR'
        setSetting(existing)
        if (existing && !savedCurrency) {
          setError(`The saved currency code "${String(existing.value ?? '')}" is invalid. Choose a valid currency and save it.`)
          setCurrency('INR')
          setTenantCurrencyCode('INR')
        } else {
          setCurrency(nextCurrency)
          setTenantCurrencyCode(nextCurrency)
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(errorMessage(loadError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!normalizeCurrencyCode(currency)) {
      setError('Choose a valid ISO 4217 currency code.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    const body = { ...(setting ?? {}), key: currencySettingKey, value: currency }
    try {
      if (setting) {
        await updateRecord(`/api/TenantSettings/${setting.tenantSettingId}`, body)
      } else {
        const created = await createRecord<JsonRecord>('/api/TenantSettings', body)
        setSetting(created)
      }
      setTenantCurrencyCode(currency)
      setNotice(`${currency} is now the default currency for this tenant.`)
      onSaved()
    } catch (saveError: unknown) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const options = lookupChoices('billing.currency')

  return (
    <section className="panel tenant-currency-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">TENANT</p>
          <h2>Default currency</h2>
          <p>Shared by every role. Used for new financial records and amounts without a recorded currency.</p>
        </div>
      </div>
      {error && <div className="alert error page-alert">{error}</div>}
      <form className="tenant-currency-form" onSubmit={save}>
        <div className="tenant-currency-field">
          <label htmlFor="tenant-default-currency">Currency</label>
          <div className="tenant-currency-controls">
            <select id="tenant-default-currency" value={currency} disabled={loading || saving} onChange={(event) => setCurrency(event.target.value)}>
              {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <button className="primary-button" type="submit" disabled={loading || saving}>
              {saving ? 'Saving…' : loading ? <LoadingIndicator label="Loading currency" compact /> : 'Save currency'}
            </button>
          </div>
        </div>
      </form>
      <p className="tenant-currency-note">
        Existing invoices, payments, and expenses keep their recorded currency; changing this setting does not convert amounts.
      </p>
      {notice && <p className="form-note tenant-currency-note" role="status">{notice}</p>}
    </section>
  )
}
