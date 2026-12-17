import '../../styles/pages/plan-modules.css'
import { useEffect, useMemo, useState } from 'react'
import { CatalogModule, PlanModuleLink, getModules, getPlanModules, setPlanModule } from '../../api'
import { Combobox } from '../../components/Combobox'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { errorMessage, text } from '../../format'
import { compareActiveThenName, useFlipMove } from '../../hooks/useFlipMove'
import { useRows } from './support'

export function PlanModulesScreen() {
  const plans = useRows('/api/Plans')
  const [modules, setModules] = useState<CatalogModule[]>([])
  const [links, setLinks] = useState<PlanModuleLink[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [planId, setPlanId] = useState('')
  const [draft, setDraft] = useState<number[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [flipToken, setFlipToken] = useState(0)
  const [pulseId, setPulseId] = useState<number | null>(null)
  const flip = useFlipMove(flipToken)

  useEffect(() => {
    let active = true
    Promise.all([getModules(), getPlanModules()])
      .then(([moduleRows, linkRows]) => {
        if (!active) return
        setModules(moduleRows)
        setLinks(linkRows)
      })
      .catch((loadError: unknown) => { if (active) setError(errorMessage(loadError)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const activePlans = plans.rows.filter((plan) => plan.isActive !== false)
  const selectedId = planId || text(activePlans[0]?.planId)
  const selected = activePlans.find((plan) => text(plan.planId) === selectedId)
  const activeIds = new Set(modules.filter((module) => module.isActive).map((module) => module.moduleId))
  const saved = links.filter((link) => String(link.planId) === selectedId && link.isIncluded && activeIds.has(link.moduleId)).map((link) => link.moduleId)
  const included = draft ?? saved
  const loadError = error || plans.error

  const ordered = useMemo(() => {
    return [...modules].sort((left, right) => {
      const leftOn = left.isActive && included.includes(left.moduleId)
      const rightOn = right.isActive && included.includes(right.moduleId)
      if (leftOn !== rightOn) return leftOn ? -1 : 1
      if (left.isActive !== right.isActive) return left.isActive ? -1 : 1
      return compareActiveThenName(true, left.moduleName, true, right.moduleName)
    })
  }, [modules, included])

  function choosePlan(next: string) {
    setPlanId(next)
    setDraft(null)
  }

  function toggle(moduleId: number) {
    if (!activeIds.has(moduleId)) return
    flip.capture()
    setPulseId(moduleId)
    const current = draft ?? saved
    setDraft(current.includes(moduleId) ? current.filter((id) => id !== moduleId) : [...current, moduleId])
    setFlipToken((value) => value + 1)
    window.setTimeout(() => setPulseId((currentPulse) => currentPulse === moduleId ? null : currentPulse), 420)
  }

  async function save() {
    if (!selected) return
    const id = Number(selected.planId)
    const next = draft ?? saved
    setSaving(true)
    setError('')
    try {
      await Promise.all(modules.map((module) => {
        const isIncluded = module.isActive && next.includes(module.moduleId)
        const was = links.some((link) => String(link.planId) === selectedId && link.moduleId === module.moduleId && link.isIncluded)
        if (isIncluded === was) return Promise.resolve()
        return setPlanModule({ planId: id, moduleId: module.moduleId, isIncluded })
      }))
      const fresh = await getPlanModules()
      setLinks(fresh)
      setDraft(null)
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Subscription catalog</p>
          <h1>Plan Module Mapping</h1>
          <p>Choose which modules are included in each database plan.</p>
        </div>
        <div className="plan-picker">
          <label>Plan
            <Combobox
              value={selectedId}
              required
              placeholder="Choose a plan"
              options={activePlans.map((plan) => ({ value: text(plan.planId), label: text(plan.code) }))}
              onChange={(next) => choosePlan(next)}
            />
          </label>
          <button className="primary-button" type="button" disabled={saving || !selected} onClick={() => void save()}>{saving ? 'Saving…' : 'Save mapping'}</button>
        </div>
      </header>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>{selected ? `${text(selected.code)} modules` : 'Modules'}</h2>
            <p>Turn a module on to include it in this plan. Clinics on the plan then see those modules.</p>
          </div>
          <span className="count-pill">{included.filter((id) => activeIds.has(id)).length} included</span>
        </div>
        {loadError && <div className="alert error page-alert">{loadError}</div>}
        {loading || plans.loading ? <div className="empty-state"><LoadingIndicator label="Loading plans and modules" centered /></div> : !selected || modules.length === 0 ? (
          <div className="empty-state"><h3>Nothing to map</h3><p>Add an active plan and a module before assigning them.</p></div>
        ) : (
          <div className="module-card-grid">
            {ordered.map((module) => {
              const on = included.includes(module.moduleId)
              const kind = module.moduleCategory === 'AddOn' ? 'Add-on' : module.moduleCategory
              return (
                <article
                  ref={flip.register(String(module.moduleId))}
                  className={`module-card${module.isActive ? '' : ' is-off'}${on ? ' is-on' : ''}${pulseId === module.moduleId ? ' is-pulse' : ''}`}
                  data-tone={String((module.moduleId % 6) + 1)}
                  key={module.moduleId}
                >
                  <header>
                    <div>
                      <h3>{module.moduleName}</h3>
                      <div className="module-kind">{kind} · {module.moduleCode}</div>
                    </div>
                    <label className="switch">
                      <input type="checkbox" checked={on} disabled={saving || !module.isActive} aria-label={`${module.moduleName} on ${text(selected.name)}`} onChange={() => toggle(module.moduleId)} />
                      <i />
                    </label>
                  </header>
                  <p>{module.isActive ? (module.description || 'Included when this switch is on.') : 'Off in the catalog, so it stays off on this plan.'}</p>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </>
  )
}
