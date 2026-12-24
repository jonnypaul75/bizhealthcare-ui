import { lookupCurrencySymbol, lookupDefault } from './lookups'

function safeErrorText(value: string) {
  if (/(?:\b[\w.]+Exception\b|\n\s+at\s+[\w.]+|HEADERS\s*====|<!doctype|<html\b|Microsoft\.Data\.SqlClient|Microsoft\.EntityFrameworkCore|Server=|Database=)/i.test(value)) {
    return 'Something went wrong. Please try again.'
  }
  return value
}

export function errorMessage(error: unknown) {
  if (!(error instanceof Error)) return 'Something went wrong.'
  const raw = error.message.replace(/^"|"$/g, '').trim()
  if (!raw || raw === 'Failed to fetch') return 'Could not reach the server. Check that the API is running.'
  try {
    const parsed = JSON.parse(raw) as { title?: string; detail?: string; message?: string; errors?: Record<string, string[]> }
    const fieldErrors = parsed.errors
      ? Object.entries(parsed.errors).flatMap(([field, messages]) => messages.map((message) => `${field}: ${message}`))
      : []
    if (fieldErrors.length > 0) return safeErrorText(fieldErrors.join(' '))
    return safeErrorText(parsed.detail || parsed.title || parsed.message || raw)
  } catch {
    return safeErrorText(raw)
  }
}

export function text(value: unknown, fallback = '—') {
  if (value === null || value === undefined || value === '') return fallback
  return String(value)
}

export function titleCase(value: string) {
  return value.replace(/\p{L}[\p{L}\p{M}]*/gu, (word) => {
    const [first, ...rest] = Array.from(word)
    return `${first.toLocaleUpperCase()}${rest.join('').toLocaleLowerCase()}`
  })
}


export function options(labels: string[]) {
  return labels.map((label, value) => ({ value: String(value), label }))
}

export function dateToIso(value: string) {
  if (!value) return new Date().toISOString()
  const date = new Date(value.includes('T') ? value : `${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

export function todayInput() {
  const date = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function nowInput() {
  const date = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${todayInput()}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatDay(value: unknown) {
  if (!value) return '—'
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatWeekdayDate(value: unknown) {
  if (!value) return '—'
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return '—'
  return `${date.toLocaleDateString(undefined, { weekday: 'long' })} ${date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })}`
}

export function ageFromBirthDate(value: unknown) {
  const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2]) - 1
  const day = Number(match[3])
  const birthDate = new Date(year, month, day)
  if (birthDate.getFullYear() !== year || birthDate.getMonth() !== month || birthDate.getDate() !== day) return null

  const today = new Date()
  let age = today.getFullYear() - year
  if (today.getMonth() < month || (today.getMonth() === month && today.getDate() < day)) age -= 1
  return age >= 0 ? age : null
}

export function formatDateOfBirth(value: unknown) {
  if (value == null || value === '') return ''
  const age = ageFromBirthDate(value)
  return `${formatDay(value)}${age == null ? '' : ` (${age} years)`}`
}

export function formatWhen(value: unknown) {
  if (!value) return '—'
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function formatTimeRange(startAt: unknown, endAt: unknown) {
  if (startAt == null || startAt === '') return '—'
  const start = new Date(String(startAt))
  if (Number.isNaN(start.getTime())) return '—'
  const startTime = start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (endAt == null || endAt === '') return startTime
  const end = new Date(String(endAt))
  if (Number.isNaN(end.getTime())) return startTime
  const endTime = end.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `${startTime}–${endTime}`
}

export function formatWhenRange(startAt: unknown, endAt: unknown) {
  if (startAt == null || startAt === '') return '—'
  const start = new Date(String(startAt))
  if (Number.isNaN(start.getTime())) return '—'
  const date = start.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  return `${date} ${formatTimeRange(startAt, endAt)}`
}

export function money(value: unknown, currency?: string | null) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '—'
  const code = currency?.trim() || lookupDefault('billing.currency') || undefined
  if (!code) return amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  try {
    const formatter = new Intl.NumberFormat(undefined, { style: 'currency', currency: code })
    const symbol = lookupCurrencySymbol(code)
    if (!symbol) {
      return `${code} ${new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)}`
    }
    return formatter.formatToParts(amount)
      .map((part) => part.type === 'currency' ? symbol : part.value)
      .join('')
  } catch {
    return amount.toFixed(2)
  }
}

export function numberValue(value: string) {
  const amount = Number(value)
  return Number.isFinite(amount) ? amount : 0
}

export function idOrNull(value: string) {
  if (!value) return null
  const id = Number(value)
  return Number.isFinite(id) ? id : null
}

export function stamp(value?: string) {
  if (!value) return new Date().toISOString()
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

export function dayValue(value: string, fallback = '') {
  return value || fallback
}

export function initials(value: string) {
  const letters = value.split(' ').map((part) => part[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()
  return letters || '•'
}

export function greeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning.'
  if (hour < 17) return 'Good afternoon.'
  return 'Good evening.'
}

