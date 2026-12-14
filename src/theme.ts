export type ColorMode = 'light' | 'dark'

export type ThemeColor = { name: string; accent: string; accent2: string }

export type ThemePreference = {
  mode: ColorMode
  accent: string
  accent2: string
}

const MODE_KEY = 'bizsuite_theme'
const ACCENT_KEY = 'bizsuite_accent'
const ACCENT2_KEY = 'bizsuite_accent_2'
export const themeEvent = 'bizsuite-theme'

export const themeColors: ThemeColor[] = [
  { name: 'Violet', accent: '#6d5efc', accent2: '#c026d3' },
  { name: 'Blue', accent: '#3b82f6', accent2: '#7c3aed' },
  { name: 'Teal', accent: '#0d9488', accent2: '#2563eb' },
  { name: 'Rose', accent: '#e11d48', accent2: '#db2777' },
  { name: 'Amber', accent: '#d97706', accent2: '#ea580c' },
  { name: 'Green', accent: '#16a34a', accent2: '#0f766e' },
]

const defaults: ThemePreference = {
  mode: 'dark',
  accent: themeColors[0].accent,
  accent2: themeColors[0].accent2,
}

type ThemePersist = (preference: ThemePreference) => void | Promise<void>

let persistTheme: ThemePersist | null = null
let saveTimer: number | null = null

export function setThemePersist(handler: ThemePersist | null) {
  persistTheme = handler
}

export function currentMode(): ColorMode {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

export function currentAccent() {
  return {
    accent: localStorage.getItem(ACCENT_KEY) ?? themeColors[0].accent,
    accent2: localStorage.getItem(ACCENT2_KEY) ?? themeColors[0].accent2,
  }
}

export function currentTheme(): ThemePreference {
  const accent = currentAccent()
  return { mode: currentMode(), accent: accent.accent, accent2: accent.accent2 }
}

export function applyTheme(preference: ThemePreference, options?: { persist?: boolean }) {
  const mode = preference.mode === 'light' ? 'light' : 'dark'
  const accent = (preference.accent || defaults.accent).trim()
  const accent2 = (preference.accent2 || defaults.accent2).trim()
  document.documentElement.dataset.theme = mode
  localStorage.setItem(MODE_KEY, mode)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'light' ? '#f4f6fb' : '#0c1020')

  const standard = themeColors[0]
  const root = document.documentElement
  if (accent.toLowerCase() === standard.accent && accent2.toLowerCase() === standard.accent2) {
    root.style.removeProperty('--accent')
    root.style.removeProperty('--accent-2')
    localStorage.removeItem(ACCENT_KEY)
    localStorage.removeItem(ACCENT2_KEY)
  } else {
    root.style.setProperty('--accent', accent)
    root.style.setProperty('--accent-2', accent2)
    localStorage.setItem(ACCENT_KEY, accent)
    localStorage.setItem(ACCENT2_KEY, accent2)
  }

  window.dispatchEvent(new Event(themeEvent))
  if (options?.persist !== false) {
    queuePersist({ mode, accent, accent2 })
  }
}

export function applyMode(mode: ColorMode) {
  applyTheme({ ...currentTheme(), mode })
}

export function applyAccent(accent: string, accent2: string) {
  applyTheme({ ...currentTheme(), accent, accent2 })
}

export function accentPair(accent: string) {
  return { accent, accent2: mix(accent, '#c026d3', 0.42) }
}

export function toggleMode() {
  applyMode(currentMode() === 'dark' ? 'light' : 'dark')
}

function queuePersist(preference: ThemePreference) {
  if (!persistTheme) return
  if (saveTimer != null) window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    saveTimer = null
    void Promise.resolve(persistTheme?.(preference)).catch(() => {})
  }, 250)
}

function mix(source: string, toward: string, amount: number) {
  const from = rgb(source)
  const to = rgb(toward)
  const channel = (index: number) => Math.round(from[index] + (to[index] - from[index]) * amount)
  return `#${[channel(0), channel(1), channel(2)].map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

function rgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)]
}
