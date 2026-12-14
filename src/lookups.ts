export type LookupItem = {
  lookupCode: string
  itemValue: number
  itemCode: string | null
  label: string
  sortOrder: number
  isDefault: boolean
  isSuccess: boolean
  kind: string | null
}

let items: LookupItem[] = []
let tenantCurrencyCode = ''
const tenantCurrencyListeners = new Set<() => void>()

export function replaceLookups(rows: LookupItem[]) {
  items = rows
}

export function getTenantCurrencyCode() {
  return tenantCurrencyCode
}

export function normalizeCurrencyCode(value: unknown) {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (!/^[A-Z]{3}$/.test(code)) return ''
  const row = lookupRows('billing.currency').find((item) => item.itemCode?.toUpperCase() === code)
  if (!row?.kind?.trim()) return ''
  try {
    new Intl.NumberFormat(undefined, { style: 'currency', currency: code })
    return code
  } catch {
    return ''
  }
}

export function lookupCurrencySymbol(code: string) {
  return lookupRows('billing.currency')
    .find((item) => item.itemCode?.toUpperCase() === code.trim().toUpperCase())
    ?.kind?.trim() ?? ''
}

export function setTenantCurrencyCode(value: string | null) {
  const next = normalizeCurrencyCode(value)
  if (next === tenantCurrencyCode) return
  tenantCurrencyCode = next
  tenantCurrencyListeners.forEach((listener) => listener())
}

export function subscribeTenantCurrency(listener: () => void) {
  tenantCurrencyListeners.add(listener)
  return () => {
    tenantCurrencyListeners.delete(listener)
  }
}

export function lookupRows(code: string) {
  return items
    .filter((item) => item.lookupCode === code)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.itemValue - right.itemValue)
}

export function lookupLabel(code: string, value: unknown) {
  const index = Number(value)
  if (!Number.isFinite(index)) return ''
  return lookupRows(code).find((item) => item.itemValue === index)?.label ?? ''
}

export function lookupChoices(code: string) {
  if (code === 'billing.currency') {
    return lookupRows(code).flatMap((item) => {
      if (!item.itemCode || !item.kind?.trim()) return []
      return [{ value: item.itemCode, label: `${item.kind} ${item.itemCode} — ${item.label}` }]
    })
  }
  return lookupRows(code).map((item) => ({ value: item.itemCode ?? String(item.itemValue), label: item.label }))
}

export function lookupDefault(code: string) {
  if (code === 'billing.currency' && tenantCurrencyCode) return tenantCurrencyCode
  return lookupBaseDefault(code)
}

export function lookupBaseDefault(code: string) {
  const rows = lookupRows(code)
  const chosen = rows.find((item) => item.isDefault) ?? rows[0]
  if (!chosen) return ''
  return chosen.itemCode ?? String(chosen.itemValue)
}

export function categoryLabel(code: string) {
  return lookupRows('module.category').find((item) => item.itemCode === code)?.label ?? code
}

export function lookupText(code: string, itemCode: string) {
  return lookupRows(code).find((item) => item.itemCode === itemCode)?.label ?? ''
}

export function lookupKind(code: string, value: unknown) {
  const index = Number(value)
  if (!Number.isFinite(index)) return ''
  return lookupRows(code).find((item) => item.itemValue === index)?.kind ?? ''
}

export function lookupSuccess(code: string, value: unknown) {
  const index = Number(value)
  return lookupRows(code).some((item) => item.itemValue === index && item.isSuccess)
}

export function lookupStatusTone(code: string, value: unknown): 'green' | 'gold' | 'red' | 'blue' | undefined {
  const index = Number(value)
  if (!Number.isFinite(index)) return undefined
  const item = lookupRows(code).find((row) => row.itemValue === index)
  if (!item) return undefined

  const kind = (item.kind ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const tones: Record<string, 'green' | 'gold' | 'red' | 'blue'> = {
    cancelled: 'red',
    canceled: 'red',
    noshow: 'red',
    failed: 'red',
    rejected: 'red',
    declined: 'red',
    expired: 'red',
    overdue: 'red',
    blocked: 'red',
    void: 'red',
    suspended: 'red',
    unavailable: 'red',
    missed: 'red',
    pending: 'gold',
    draft: 'gold',
    partial: 'gold',
    waiting: 'gold',
    low: 'gold',
    unread: 'gold',
    rescheduled: 'gold',
    scheduled: 'blue',
    confirmed: 'blue',
    progress: 'blue',
    inprogress: 'blue',
    open: 'blue',
    submitted: 'blue',
    processing: 'blue',
    assigned: 'blue',
    received: 'blue',
    new: 'blue',
  }

  return tones[kind] ?? (item.isSuccess ? 'green' : undefined)
}

export function lookupStatusClass(code: string, value: unknown) {
  const tone = lookupStatusTone(code, value)
  return tone ? `pill ${tone}` : 'pill'
}

export function lookupValues(code: string, kind: string) {
  return lookupRows(code).filter((item) => item.kind === kind).map((item) => item.itemValue)
}
