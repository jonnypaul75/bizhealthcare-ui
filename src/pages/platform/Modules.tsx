import { useEffect, useMemo, useRef, useState } from 'react'
import { getModules, setModuleActive, type CatalogModule } from '../../api'
import { SearchIcon } from '../../components/SearchIcon'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { Toast, type ToastTone } from '../../components/Toast'
import { errorMessage } from '../../format'
import { compareActiveThenName, useFlipMove } from '../../hooks/useFlipMove'
import { categoryLabel, lookupRows } from '../../lookups'
import '../../styles/pages/modules.css'
import '../../styles/pages/plan-modules.css'

function categoryOf(module: CatalogModule) {
  return module.moduleCategory || 'AddOn'
}

export function ModulesScreen() {
  const [modules, setModules] = useState<CatalogModule[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [saved, setSaved] = useState<Record<number, boolean>>({})
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const [flipToken, setFlipToken] = useState(0)
  const [pulseId, setPulseId] = useState<number | null>(null)
  const toastId = useRef(0)
  const flip = useFlipMove(flipToken)

  useEffect(() => {
    let active = true
    getModules()
      .then((rows) => {
        if (!active) return
        setModules(rows)
        setSaved(Object.fromEntries(rows.map((row) => [row.moduleId, row.isActive])))
      })
      .catch((loadError: unknown) => { if (active) setError(errorMessage(loadError)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const categories = useMemo(() => {
    const present = new Set(modules.map(categoryOf))
    const ordered = lookupRows('module.category').map((item) => item.itemCode ?? '').filter((item) => item && present.has(item))
    return [...ordered, ...[...present].filter((item) => !ordered.includes(item))]
  }, [modules])

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return modules
      .filter((module) => category === 'All' || categoryOf(module) === category)
      .filter((module) => {
        if (!needle) return true
        const kind = categoryLabel(categoryOf(module))
        return [module.moduleName, module.moduleCode, module.description, kind].some((value) => (value ?? '').toLowerCase().includes(needle))
      })
      .sort((left, right) => compareActiveThenName(left.isActive, left.moduleName, right.isActive, right.moduleName))
  }, [modules, query, category])

  const groups = categories.filter((item) => shown.some((module) => categoryOf(module) === item))
  const changed = modules.filter((module) => saved[module.moduleId] !== module.isActive)

  function toggle(module: CatalogModule) {
    flip.capture()
    setPulseId(module.moduleId)
    setModules((rows) => rows.map((row) => row.moduleId === module.moduleId ? { ...row, isActive: !row.isActive } : row))
    setFlipToken((value) => value + 1)
    window.setTimeout(() => setPulseId((current) => current === module.moduleId ? null : current), 420)
  }

  async function save() {
    setSaving(true)
    setError('')
    try {
      for (const module of changed) await setModuleActive(module.moduleId, module.isActive)
      setSaved(Object.fromEntries(modules.map((module) => [module.moduleId, module.isActive])))
      const turnedOff = changed.some((module) => !module.isActive)
      const message = changed.length === 1
        ? (turnedOff ? 'Module saved. It is off on every plan.' : 'Module saved.')
        : (turnedOff ? 'Changes saved. Modules you turned off are off on every plan.' : 'Changes saved.')
      setToast({ id: ++toastId.current, message, tone: 'ok' })
    } catch (saveError) {
      const message = errorMessage(saveError)
      setError(message)
      setToast({ id: ++toastId.current, message, tone: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <header className="page-head module-head">
        <div>
          <p className="eyebrow">Catalog</p>
          <h1>Modules</h1>
          <p>Features a clinic can receive through its plan.</p>
        </div>
        <label className="search">
          <SearchIcon />
          <input value={query} placeholder="Search modules" aria-label="Search modules" onChange={(event) => setQuery(event.target.value)} />
        </label>
      </header>
      {error && <div className="alert error page-alert">{error}</div>}
      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      {loading ? <div className="empty-state"><LoadingIndicator label="Loading modules" centered /></div> : modules.length === 0 ? (
        <div className="empty-state"><h3>No modules yet</h3><p>Active modules appear in each clinic’s menu.</p></div>
      ) : (
        <>
          <div className="module-filters">
            <button className={category === 'All' ? 'on' : ''} type="button" onClick={() => setCategory('All')}>All <b>{modules.length}</b></button>
            {categories.map((item) => (
              <button className={category === item ? 'on' : ''} type="button" key={item} onClick={() => setCategory(item)}>
                {categoryLabel(item)} <b>{modules.filter((module) => categoryOf(module) === item).length}</b>
              </button>
            ))}
            <button className="primary-button module-save" type="button" disabled={saving || changed.length === 0} onClick={() => void save()}>{saving ? 'Saving…' : 'Save changes'}</button>
          </div>
          {shown.length === 0 ? (
            <div className="empty-state"><h3>No matching modules</h3><p>Try another name or category.</p></div>
          ) : groups.map((item) => {
            const rows = shown.filter((module) => categoryOf(module) === item)
            return (
              <section key={item}>
                <div className="module-band"><h2>{categoryLabel(item)}</h2><span>{rows.length}</span></div>
                <div className="module-card-grid module-board">
                  {rows.map((module) => {
                    const kind = item === 'AddOn' ? 'Add-on' : categoryLabel(item)
                    return (
                      <article
                        ref={flip.register(String(module.moduleId))}
                        className={`module-card${module.isActive ? ' is-on' : ' is-off'}${saved[module.moduleId] === module.isActive ? '' : ' is-dirty'}${pulseId === module.moduleId ? ' is-pulse' : ''}`}
                        data-tone={String((module.moduleId % 6) + 1)}
                        key={module.moduleId}
                      >
                        <header>
                          <div>
                            <h3>{module.moduleName}</h3>
                            <div className="module-kind">{kind} · {module.moduleCode}</div>
                          </div>
                          <label className="switch">
                            <input type="checkbox" checked={module.isActive} disabled={saving} aria-label={`${module.isActive ? 'Deactivate' : 'Activate'} ${module.moduleName}`} onChange={() => toggle(module)} />
                            <i />
                          </label>
                        </header>
                        <p>{module.description || 'Included with the plans that turn this module on.'}</p>
                      </article>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </>
      )}
    </>
  )
}
