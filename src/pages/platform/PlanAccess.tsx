import { useEffect, useMemo, useState } from 'react'
import {
  getPlatformPlanAccess,
  savePlatformPlanAccess,
  type PlanAccess,
  type PlatformPlanAccess,
  type PlatformPlanAccessCatalog,
} from '../../api'
import { errorMessage } from '../../format'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import '../../styles/pages/plan-access.css'

function emptyAccess(): PlanAccess {
  return {
    pageRoutes: [],
    audioEnabled: true,
    multilingualPdfEnabled: true,
    aiAssistantWidgetEnabled: true,
    dailyMessageLimit: null,
    dailyBookingLimit: null,
  }
}

export function PlanAccessScreen() {
  const [catalog, setCatalog] = useState<PlatformPlanAccessCatalog | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [draft, setDraft] = useState<PlanAccess>(emptyAccess)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const selectedPlan = useMemo(
    () => catalog?.plans.find((plan) => plan.planId === selectedId) ?? null,
    [catalog, selectedId],
  )

  useEffect(() => {
    let active = true
    getPlatformPlanAccess()
      .then((result) => {
        if (!active) return
        setCatalog(result)
        const first = result.plans[0] ?? null
        setSelectedId(first?.planId ?? null)
        setDraft(first?.access ?? emptyAccess())
      })
      .catch((cause: unknown) => {
        if (active) setError(errorMessage(cause))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  function selectPlan(plan: PlatformPlanAccess) {
    setSelectedId(plan.planId)
    setDraft({ ...plan.access, pageRoutes: [...plan.access.pageRoutes] })
    setError('')
    setNotice('')
  }

  function setLimit(key: 'dailyMessageLimit' | 'dailyBookingLimit', value: string) {
    const parsed = value === '' ? null : Number(value)
    setDraft((current) => ({
      ...current,
      [key]: parsed !== null && Number.isInteger(parsed) && parsed >= 0 ? parsed : current[key],
    }))
  }

  async function save() {
    if (!selectedPlan) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await savePlatformPlanAccess(selectedPlan.planId, draft)
      setCatalog((current) => current
        ? {
          ...current,
          plans: current.plans.map((plan) => plan.planId === selectedPlan.planId
            ? { ...plan, access: { ...draft, pageRoutes: [...draft.pageRoutes] } }
            : plan),
        }
        : current)
      setNotice(`Access settings saved for ${selectedPlan.name}.`)
    } catch (cause: unknown) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <header className="page-head">
        <div>
          <p className="eyebrow">Subscription catalog</p>
          <h1>Plan Access</h1>
          <p>Configure feature access and daily limits for each plan.</p>
        </div>
        <button className="primary-button" type="button" disabled={saving || loading || !selectedPlan} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save plan access'}
        </button>
      </header>

      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      {notice && <div className="alert success page-alert" role="status">{notice}</div>}
      {loading ? <div className="empty-state"><LoadingIndicator label="Loading plan access" centered /></div> : !catalog?.plans.length ? (
        <div className="empty-state"><h3>No plans found</h3><p>Create a subscription plan before configuring access.</p></div>
      ) : (
        <>
          <section className="plan-access-plan-grid" aria-label="Choose a plan">
            {catalog.plans.map((plan, index) => {
              const selected = plan.planId === selectedId
              return (
                <button
                  className={`plan-access-card${selected ? ' is-selected' : ''}`}
                  data-tone={index % 3}
                  type="button"
                  key={plan.planId}
                  aria-pressed={selected}
                  aria-label={`Select ${plan.name} plan`}
                  onClick={() => selectPlan(plan)}
                >
                  <span className="plan-access-card-top">
                    <span className="plan-access-card-mark" aria-hidden="true">{plan.name.charAt(0).toUpperCase()}</span>
                    <span className={`plan-access-status${plan.isActive ? '' : ' is-inactive'}`}>
                      {plan.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </span>
                  <span className="plan-access-card-name">{plan.name}</span>
                  <span className="plan-access-card-code">{plan.code}</span>
                  <span className="plan-access-card-bottom">
                    <span>{selected ? 'Currently selected' : 'Configure plan'}</span>
                    <span className="plan-access-check" aria-hidden="true">{selected ? '✓' : ''}</span>
                  </span>
                </button>
              )
            })}
          </section>

          {selectedPlan && (
            <>
              <section className="panel plan-access-feature-panel">
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">Configure {selectedPlan.name}</p>
                    <h2>Plan features</h2>
                    <p>Feature switches apply to every tenant on this plan.</p>
                  </div>
                </div>
                <div className="form-grid two-col">
                  <label className="plan-access-toggle"><input type="checkbox" checked={draft.audioEnabled} onChange={(event) => setDraft({ ...draft, audioEnabled: event.target.checked })} /> Consultation audio and dictation</label>
                  <label className="plan-access-toggle"><input type="checkbox" checked={draft.multilingualPdfEnabled} onChange={(event) => setDraft({ ...draft, multilingualPdfEnabled: event.target.checked })} /> Multilingual prescription PDFs</label>
                  <label className="plan-access-toggle"><input type="checkbox" checked={draft.aiAssistantWidgetEnabled} onChange={(event) => setDraft({ ...draft, aiAssistantWidgetEnabled: event.target.checked })} /> AI Assistant website widget</label>
                  <label className="plan-access-limit">AI messages allowed per day
                    <input type="number" min="0" max="100000" value={draft.dailyMessageLimit ?? ''} placeholder="Unlimited" onChange={(event) => setLimit('dailyMessageLimit', event.target.value)} />
                    <small>Blank is unlimited; 0 disables messages. The plan cap cannot exceed the clinic setting.</small>
                  </label>
                  <label className="plan-access-limit">Online bookings allowed per day
                    <input type="number" min="0" max="100000" value={draft.dailyBookingLimit ?? ''} placeholder="Unlimited" onChange={(event) => setLimit('dailyBookingLimit', event.target.value)} />
                    <small>Blank is unlimited; 0 disables online booking.</small>
                  </label>
                </div>
              </section>

            </>
          )}
        </>
      )}
    </div>
  )
}
