import { FormEvent, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { JsonRecord, createRecord, deleteRecord, listRecords, updateRecord } from './api'
import { ActionIcon } from './components/ActionIcon'
import { Combobox } from './components/Combobox'
import { DataTable, type DataColumn } from './components/DataTable'
import { Toast, type ToastTone } from './components/Toast'
import { databaseTextMaxLength } from './databaseTextLimits'
import { errorMessage, formatDay, formatWhen, nowInput, text, titleCase, todayInput } from './format'
import { lookupChoices, lookupDefault, lookupLabel } from './lookups'

export type LookupSource = {
  endpoint: string
  idKey: string
  label: (row: JsonRecord) => string
}

export type Field = {
  type: 'text' | 'email' | 'tel' | 'number' | 'date' | 'datetime' | 'time' | 'textarea' | 'checkbox' | 'select' | 'lookup'
  name: string
  label: string
  required?: boolean
  placeholder?: string
  pattern?: string
  title?: string
  defaultValue?: string
  options?: { value: string; label: string }[]
  lookupCode?: string
  step?: string
  full?: boolean
  source?: string
  emptyLabel?: string
  captionCode?: string
  captionValue?: number
  maxLength?: number
  truncate?: boolean
  showInTable?: boolean
}

type Pill = { text: string; tone?: 'green' | 'gold' | 'red' | 'blue' | 'user-active' | 'user-inactive' }

export type RecordConfig = {
  endpoint: string
  idKey: string
  panelEyebrow: string
  panelTitle: string
  searchKeys: string[]
  emptyTitle: string
  emptyCopy: string
  action?: string
  toastFeedback?: boolean
  canDelete?: boolean
  canEdit?: boolean
  fields?: Field[]
  preserveFieldsOnUpdate?: string[]
  filterRows?: (row: JsonRecord) => boolean
  payload?: (form: Record<string, string>) => unknown
  primary: (row: JsonRecord, lookups: Record<string, JsonRecord[]>) => string
  secondary: (row: JsonRecord, lookups: Record<string, JsonRecord[]>) => string
  detail: (row: JsonRecord, lookups: Record<string, JsonRecord[]>) => string
  meta: (row: JsonRecord, lookups: Record<string, JsonRecord[]>) => string
  pill?: (row: JsonRecord) => Pill
  summary?: (rows: JsonRecord[], loading: boolean) => React.ReactNode
  activeStatusFilter?: boolean
  sort?: (left: JsonRecord, right: JsonRecord) => number
  lookups?: Record<string, LookupSource>
  autoOpen?: boolean
  refreshIntervalMs?: number
  initialSortKey?: string
  initialSortDirection?: 'asc' | 'desc'
  onSaved?: (row: JsonRecord, action: 'created' | 'updated') => void | Promise<void>
  onDeleted?: (row: JsonRecord) => void | Promise<void>
}

function blankForm(fields: Field[]) {
  const form: Record<string, string> = {}
  for (const field of fields) {
    if (field.type === 'checkbox') form[field.name] = field.defaultValue === 'true' ? 'true' : 'false'
    else if (field.type === 'select') form[field.name] = field.defaultValue === 'lookup' ? lookupDefault(field.lookupCode ?? '') : (field.defaultValue ?? fieldOptions(field)[0]?.value ?? '')
    else if (field.defaultValue === 'today') form[field.name] = todayInput()
    else if (field.defaultValue === 'now') form[field.name] = nowInput()
    else form[field.name] = field.defaultValue ?? ''
  }
  return form
}

function formFromRow(fields: Field[], row: JsonRecord) {
  const form = blankForm(fields)
  for (const field of fields) {
    const raw = row[field.name]
    if (field.type === 'checkbox') form[field.name] = raw === true || raw === 'true' ? 'true' : 'false'
    else if (raw === null || raw === undefined) continue
    else if (field.type === 'date') form[field.name] = String(raw).slice(0, 10)
    else if (field.type === 'datetime') {
      const date = new Date(String(raw))
      if (!Number.isNaN(date.getTime())) {
        const pad = (value: number) => String(value).padStart(2, '0')
        form[field.name] = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
      }
    }
    else form[field.name] = field.name === 'qualification' ? String(raw).toLocaleUpperCase() : String(raw)
  }
  return form
}

function recordId(row: JsonRecord, idKey: string) {
  const value = row[idKey]
  return value === null || value === undefined ? '' : String(value)
}

export function RecordPanel(config: RecordConfig) {
  const fields = config.fields ?? []
  const lookupKey = Object.entries(config.lookups ?? {}).map(([key, source]) => `${key}:${source.endpoint}`).join('|')
  const [rows, setRows] = useState<JsonRecord[]>([])
  const [lookupRows, setLookupRows] = useState<Record<string, JsonRecord[]>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const toastId = useRef(0)
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string; row: JsonRecord } | null>(null)
  const [editing, setEditing] = useState<JsonRecord | null>(null)
  const [form, setForm] = useState<Record<string, string>>(() => blankForm(fields))
  const [activeStatusView, setActiveStatusView] = useState<'all' | 'active' | 'inactive'>('all')
  const editable = config.canEdit !== false && Boolean(config.payload)

  function closeForm() {
    setShowForm(false)
    setEditing(null)
  }

  function openCreate() {
    setEditing(null)
    setForm(blankForm(fields))
    setNotice('')
    setToast(null)
    setShowForm(true)
  }

  function openEdit(row: JsonRecord) {
    setEditing(row)
    setForm(formFromRow(fields, row))
    setNotice('')
    setToast(null)
    setShowForm(true)
  }

  async function load(silent = false) {
    if (!silent) setLoading(true)
    reportError('')
    try {
      const sources = Object.entries(config.lookups ?? {})
      const [records, loaded] = await Promise.all([
        listRecords(config.endpoint),
        Promise.all(sources.map(async ([key, source]) => {
          const next = await listRecords(source.endpoint)
          return [key, next.filter((row) => row.isDeleted !== true)] as const
        })),
      ])
      setRows(records.filter((row) => row.isDeleted !== true && (config.filterRows?.(row) ?? true)))
      setLookupRows(Object.fromEntries(loaded))
    } catch (loadError) {
      if (!silent) setRows([])
      reportError(errorMessage(loadError))
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    if (!config.refreshIntervalMs) return

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true)
    }, config.refreshIntervalMs)
    return () => window.clearInterval(timer)
  }, [config.endpoint, lookupKey, config.refreshIntervalMs])

  useEffect(() => {
    if (!config.autoOpen) return
    setEditing(null)
    setForm(blankForm(fields))
    setShowForm(true)
    window.history.replaceState(null, '', window.location.pathname)
  }, [config.autoOpen])

  function fieldValue(field: Field, row: JsonRecord) {
    const raw = row[field.name]
    if (field.type === 'checkbox') return raw === true ? 'Yes' : 'No'
    if (field.type === 'select') return field.lookupCode ? (lookupLabel(field.lookupCode, raw) || text(raw, '')) : (field.options?.find((option) => option.value === String(raw ?? ''))?.label ?? text(raw, ''))
    if (field.type === 'lookup') {
      const source = field.source ? config.lookups?.[field.source] : undefined
      if (!source || raw === null || raw === undefined || raw === '') return ''
      const match = (lookupRows[field.source ?? ''] ?? []).find((item) => String(item[source.idKey]) === String(raw))
      return match ? source.label(match) : ''
    }
    if (field.type === 'date') return raw ? formatDay(raw) : ''
    if (field.type === 'datetime') return raw ? formatWhen(raw) : ''
    const value = text(raw, '')
    if (field.name === 'qualification') return value.toLocaleUpperCase()
    if (config.endpoint === '/api/Users' && (field.name === 'firstName' || field.name === 'lastName')) return titleCase(value)
    return value
  }

  function badge(row: JsonRecord) {
    const mark = config.pill?.(row)
    if (!mark) return null
    return <span className={mark.tone ? `pill ${mark.tone}` : 'pill'}>{mark.text}</span>
  }

  const listed = fields.filter((field) => field.type !== 'textarea' && field.showInTable !== false)
  const columns: DataColumn<JsonRecord>[] = listed.length > 0
    ? listed.map((field) => ({
      key: field.name,
      header: fieldCaption(field),
      value: (row) => field.name === 'status' && config.pill ? config.pill(row).text : fieldValue(field, row),
      sortValue: field.type === 'date' || field.type === 'datetime' ? (row) => String(row[field.name] ?? '') : undefined,
      render: field.name === 'status' && config.pill
        ? (row) => badge(row)
        : field.truncate
          ? (row) => {
            const value = fieldValue(field, row)
            return <span className="record-cell-truncate" title={value}>{value}</span>
          }
          : undefined,
    }))
    : [
      { key: 'primary', header: config.panelTitle, value: (row) => config.primary(row, lookupRows) },
      { key: 'secondary', header: 'Details', value: (row) => config.secondary(row, lookupRows) },
      { key: 'detail', header: 'Info', value: (row) => config.detail(row, lookupRows) },
      { key: 'meta', header: 'More', value: (row) => config.meta(row, lookupRows) },
    ]
  if (config.pill && !listed.some((field) => field.name === 'status')) {
    columns.push({
      key: 'status',
      header: 'Status',
      value: (row) => config.pill?.(row).text ?? '',
      render: (row) => badge(row),
    })
  }
  if (editable || config.canDelete !== false) {
    columns.push({
      key: 'actions',
      header: '',
      align: 'right',
      value: () => '',
      render: (row) => (
        <span className="row-actions">
          {editable && <button className="row-action action-edit" type="button" title={`Edit ${config.panelTitle}`} aria-label={`Edit ${config.panelTitle}`} onClick={() => openEdit(row)}><ActionIcon name="edit" /></button>}
          {config.canDelete !== false && <button className="row-action action-remove" type="button" title={`Remove ${config.panelTitle}`} aria-label={`Remove ${config.panelTitle}`} onClick={() => setPendingDelete({ id: recordId(row, config.idKey), title: config.primary(row, lookupRows), row })}><ActionIcon name="remove" /></button>}
        </span>
      ),
    })
  }
  const activeCount = rows.filter((row) => row.isActive === true || row.isActive === 'true').length
  const inactiveCount = rows.length - activeCount
  const tableRows = config.activeStatusFilter && activeStatusView !== 'all'
    ? rows.filter((row) => (row.isActive === true || row.isActive === 'true') === (activeStatusView === 'active'))
    : rows
  const statusOptions: Array<{ value: typeof activeStatusView; label: string }> = [
    { value: 'all', label: `All (${rows.length})` },
    { value: 'active', label: `Active (${activeCount})` },
    { value: 'inactive', label: `Inactive (${inactiveCount})` },
  ]

  function update(name: string, value: string) {
    const nextValue = name === 'qualification' ? value.toLocaleUpperCase() : value
    setForm((current) => ({ ...current, [name]: nextValue }))
  }

  function reportError(message: string) {
    if (!config.toastFeedback) {
      setError(message)
      return
    }
    setError('')
    if (message) setToast({ id: ++toastId.current, message, tone: 'error' })
  }

  function reportNotice(message: string) {
    if (!config.toastFeedback) {
      setNotice(message)
      return
    }
    setNotice('')
    if (message) setToast({ id: ++toastId.current, message, tone: 'ok' })
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (!config.payload) return
    setSaving(true)
    reportError('')
    try {
      const body = config.payload(form) as JsonRecord
      if (editing) {
        const id = recordId(editing, config.idKey)
        const preserved = Object.fromEntries(
          (config.preserveFieldsOnUpdate ?? [])
            .filter((field) => Object.prototype.hasOwnProperty.call(editing, field))
            .map((field) => [field, editing[field]]),
        )
        const next: JsonRecord = { ...body, ...preserved, [config.idKey]: editing[config.idKey], isDeleted: false }
        if (editing.createdAt !== undefined) next.createdAt = editing.createdAt
        if (editing.tenantId !== undefined) next.tenantId = editing.tenantId
        await updateRecord(`${config.endpoint}/${id}`, next)
        setRows((current) => current.map((row) => recordId(row, config.idKey) === id ? { ...row, ...next } : row))
        closeForm()
        reportNotice('Saved. The record is updated.')
        try {
          await config.onSaved?.({ ...editing, ...next }, 'updated')
        } catch (pdfError) {
          reportError(`The record was saved, but its invoice PDF could not be updated: ${errorMessage(pdfError)}`)
        }
      } else {
        const created = await createRecord<JsonRecord>(config.endpoint, body)
        setRows((current) => [created, ...current])
        closeForm()
        reportNotice('Saved. It is now in the table.')
        try {
          await config.onSaved?.(created, 'created')
        } catch (pdfError) {
          reportError(`The record was saved, but its invoice PDF could not be generated: ${errorMessage(pdfError)}`)
        }
      }
    } catch (saveError) {
      reportError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!pendingDelete) return
    const target = pendingDelete
    setPendingDelete(null)
    try {
      await deleteRecord(`${config.endpoint}/${target.id}`)
      setRows((current) => current.filter((row) => recordId(row, config.idKey) !== target.id))
      reportNotice(`${target.title} was removed.`)
      try {
        await config.onDeleted?.(target.row)
      } catch (pdfError) {
        reportError(`The record was removed, but its invoice PDF could not be updated: ${errorMessage(pdfError)}`)
      }
    } catch (deleteError) {
      reportError(errorMessage(deleteError))
    }
  }

  useEffect(() => {
    if (!showForm && !pendingDelete) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      closeForm()
      setPendingDelete(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showForm, pendingDelete])

  const blockedField = fields.find((field) => field.type === 'lookup' && field.required && (lookupRows[field.source ?? ''] ?? []).length === 0)
  const blocked = Boolean(blockedField)

  return (
    <>
      {config.toastFeedback && toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      {!config.toastFeedback && error && <div className="alert error page-alert">{error}</div>}
      {!config.toastFeedback && notice && <div className="alert success page-alert" role="status">{notice}</div>}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">{config.panelEyebrow}</p>
            <h2>{config.panelTitle}</h2>
          </div>
          <div className="panel-tools">
            {!loading && <span className="count-pill">{rows.length} {rows.length === 1 ? 'record' : 'records'}</span>}
            {config.action && <button className="primary-button" type="button" onClick={openCreate}>{config.action}</button>}
          </div>
        </div>
        {config.summary?.(rows, loading)}
        {config.activeStatusFilter && (
          <div className="doctor-toolbar-card doctor-appts-toolbar">
            <div className="doctor-range-pills" role="tablist" aria-label="Filter doctors by status">
              {statusOptions.map((option) => (
                <button
                  type="button"
                  role="tab"
                  key={option.value}
                  aria-selected={activeStatusView === option.value}
                  className={activeStatusView === option.value ? 'on' : ''}
                  onClick={() => setActiveStatusView(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {error && rows.length === 0 && !loading && !config.toastFeedback ? <div className="empty-state"><h3>Could not load records</h3><p>Try again once the API is available.</p></div> : (
          <DataTable
            key={config.endpoint}
            rows={tableRows}
            columns={columns}
            rowKey={(row) => `${config.endpoint}-${String(row[config.idKey])}`}
            loading={loading}
            emptyTitle={config.emptyTitle}
            emptyCopy={config.emptyCopy}
            initialSortKey={config.initialSortKey}
            initialSortDirection={config.initialSortDirection}
          />
        )}
      </section>
      {showForm && config.payload && createPortal(
        <div className="modal-backdrop">
          <form className="modal form-modal" onSubmit={(event) => void handleSave(event)}>
            <div className="modal-heading">
              <h2>{editing ? `Edit ${config.panelTitle.toLowerCase()}` : (config.action ?? 'Add')}</h2>
              <button type="button" className="close-button" onClick={closeForm} aria-label="Close">×</button>
            </div>
            <div className="modal-body">
            <p className="form-note">{blocked ? `Add a ${blockedField?.label.toLowerCase() ?? 'related record'} before saving this.` : 'Fields marked with a star are required. Press Escape to close.'}</p>
            <div className="form-grid two-col">
              {fields.map((field) => <FieldControl key={field.name} field={{ ...field, maxLength: field.maxLength ?? databaseTextMaxLength(config.endpoint, field.name) }} value={form[field.name] ?? ''} lookups={lookupRows} sources={config.lookups ?? {}} onChange={update} />)}
            </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={closeForm}>Cancel</button>
              <button className="primary-button" disabled={saving || blocked}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </div>,
        document.body,
      )}
      {pendingDelete && createPortal(
        <div className="modal-backdrop">
          <div className="modal confirm-dialog" role="alertdialog" aria-labelledby="confirm-title">
            <div className="modal-heading">
              <div>
                <p className="eyebrow">Please confirm</p>
                <h2 id="confirm-title">Remove {pendingDelete.title}?</h2>
              </div>
            </div>
            <p className="form-note">This takes it off the list. You can add it again later if you still need it.</p>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setPendingDelete(null)}>Keep it</button>
              <button type="button" className="primary-button danger-button" onClick={() => void handleDelete()}>Remove</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

function fieldCaption(field: Field) {
  return field.captionCode ? (lookupLabel(field.captionCode, field.captionValue ?? 1) || field.label) : field.label
}

function fieldOptions(field: Field) {
  const loaded = field.lookupCode ? lookupChoices(field.lookupCode) : field.options ?? []
  if (!field.emptyLabel) return loaded
  return [{ value: '', label: field.emptyLabel }, ...loaded.filter((option) => option.value !== '')]
}

function FieldControl({ field, value, lookups, sources, onChange }: { field: Field; value: string; lookups: Record<string, JsonRecord[]>; sources: Record<string, LookupSource>; onChange: (name: string, value: string) => void }) {
  if (field.type === 'checkbox') {
    return (
      <label className="checkbox span-2">
        <input type="checkbox" checked={value === 'true'} onChange={(event) => onChange(field.name, event.target.checked ? 'true' : 'false')} />
        {fieldCaption(field)}
      </label>
    )
  }

  const className = field.full || field.type === 'textarea' ? 'span-2' : undefined
  const source = field.source ? sources[field.source] : undefined
  const options = field.source ? lookups[field.source] ?? [] : []
  return (
    <label className={className}>
      <span>{fieldCaption(field)}{field.required && <span className="required-mark"> *</span>}</span>
      {field.type === 'textarea' ? (
        <textarea value={value} placeholder={field.placeholder} required={field.required} maxLength={field.maxLength} onChange={(event) => onChange(field.name, event.target.value.slice(0, field.maxLength))} />
      ) : field.type === 'select' ? (
        <Combobox
          value={value}
          required={field.required}
          allowClear={!field.required}
          placeholder={field.placeholder ?? `Select ${fieldCaption(field).toLowerCase()}`}
          options={fieldOptions(field).filter((option) => option.value !== '')}
          onChange={(next) => onChange(field.name, next)}
        />
      ) : field.type === 'lookup' && source ? (
        <Combobox
          value={value}
          required={field.required}
          allowClear={!field.required}
          placeholder={field.emptyLabel ?? (field.required ? `Select ${fieldCaption(field).toLowerCase()}` : 'None')}
          options={options.map((row) => ({ value: String(row[source.idKey]), label: source.label(row) }))}
          onChange={(next) => onChange(field.name, next)}
        />
      ) : (
        <input type={field.type === 'datetime' ? 'datetime-local' : field.type} step={field.step} value={value} placeholder={field.placeholder} required={field.required} pattern={field.pattern} title={field.title} maxLength={field.type === 'number' ? undefined : field.maxLength} onChange={(event) => onChange(field.name, field.maxLength ? event.target.value.slice(0, field.maxLength) : event.target.value)} />
      )}
    </label>
  )
}

export function PageIntro({ title, description, action, onAction }: { title: string; description: string; action?: string; onAction?: () => void }) {
  return (
    <section className="welcome-row">
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {action && onAction && <button className="primary-button" onClick={onAction}>{action}</button>}
    </section>
  )
}
