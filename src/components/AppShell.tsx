import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { MenuItem } from '../api'
import { initials } from '../format'
import { assignMenuIcons } from './NavIcon'
import { SearchIcon } from './SearchIcon'
import { MenuTree, findMenuItem, useRoute } from '../routing'
import { currentMode, toggleMode } from '../theme'

export type NavSection = { label: string; items: MenuItem[] }

export function AppShell({ consoleName, sections, accountItems = [], profileName, profileHint, onLogout, children, searchPlaceholder = 'Search menu' }: {
  consoleName: string
  sections: NavSection[]
  accountItems?: MenuItem[]
  profileName: string
  profileHint: string
  onLogout: () => Promise<void>
  children: ReactNode
  searchPlaceholder?: string
}) {
  const { path, navigate } = useRoute()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('bizsuite_sidebar') === 'collapsed')
  const [openMenuId, setOpenMenuId] = useState<number | null>(null)
  const [mode, setMode] = useState(currentMode())
  const [notesOpen, setNotesOpen] = useState(false)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const accountMenuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const sync = () => setMode(currentMode())
    window.addEventListener('bizsuite-theme', sync)
    return () => window.removeEventListener('bizsuite-theme', sync)
  }, [])
  useEffect(() => {
    if (!notesOpen) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setNotesOpen(false) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [notesOpen])
  useEffect(() => {
    if (!accountMenuOpen) return
    const closeOnPointer = (event: PointerEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target as Node)) {
        setAccountMenuOpen(false)
      }
    }
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOnPointer)
    window.addEventListener('keydown', closeOnKey)
    return () => {
      document.removeEventListener('pointerdown', closeOnPointer)
      window.removeEventListener('keydown', closeOnKey)
    }
  }, [accountMenuOpen])
  useEffect(() => setAccountMenuOpen(false), [path])
  const filtered = useMemo(() => filterSections(sections, query), [sections, query])
  const searching = query.trim().length > 0
  const icons = assignMenuIcons(filtered.flatMap((section) => section.items))
  const loading = usePageLoad(path)
  const menuReady = sections.some((section) => section.items.length > 0)
  const doctorPrescriptionPage = /^\/doctor\/rx\/(?:\d+(?:\/prescription-voice)?|prescription-voice)$/.test(path)
  const lockContentScroll = path === '/web-builder'
  const sectionsRef = useRef(sections)
  sectionsRef.current = sections

  useEffect(() => {
    if (!menuReady) return
    const parent = sectionsRef.current.flatMap((section) => section.items).find((item) => (item.children ?? []).length > 0 && findMenuItem(item.children ?? [], path))
    setOpenMenuId(parent?.menuId ?? null)
  }, [path, menuReady])

  return (
    <div className={`app-shell${open ? ' nav-open' : ''}${collapsed ? ' sidebar-collapsed' : ''}`}>
      <button className="sidebar-backdrop" type="button" aria-label="Close menu" onClick={() => setOpen(false)} />
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark small">B</div>
          <span>BizSuite</span>
          <button className="sidebar-collapse" type="button" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed((current) => { const next = !current; localStorage.setItem('bizsuite_sidebar', next ? 'collapsed' : 'open'); return next })}>{collapsed ? '»' : '«'}</button>
        </div>
        <nav>
          {filtered.map((section) => (
            <div key={section.label}>
              {section.items.length > 0 && <div className="nav-section">{section.label}</div>}
              <MenuTree items={section.items} path={path} icons={icons} openId={openMenuId} forceOpen={collapsed || searching} onToggle={(id) => setOpenMenuId((current) => current === id ? null : id)} onNavigate={(to) => { navigate(to); setOpen(false) }} />
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="profile" type="button" title="Sign out" aria-label="Sign out" onClick={() => void onLogout()}>
            <span className="avatar">{initials(profileName)}</span>
            <span><b>{profileName}</b><small>{profileHint}</small></span>
            <span className="profile-arrow" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <path d="M16 17l5-5-5-5" />
                <path d="M21 12H9" />
              </svg>
            </span>
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className={`header-loader${loading.running ? ' running' : ''}${loading.visible ? '' : ' done'}`} role="progressbar" aria-label="Loading page" aria-valuemin={0} aria-valuemax={100}>
            <i />
          </div>
          <button className="icon-button menu-toggle" type="button" aria-label="Open menu" onClick={() => setOpen(true)}>☰</button>
          <h1 className="topbar-title" title={consoleName}>{consoleName}</h1>
          <label className="menu-search"><SearchIcon /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={searchPlaceholder} aria-label="Search menu" /></label>
          <div className="topbar-actions">
            <button className="icon-button theme-toggle" type="button" aria-label={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onClick={() => { toggleMode(); setMode(currentMode()) }}>{mode === 'dark' ? '☀' : '☾'}</button>
            <div className="note-menu">
              <button className="icon-button" type="button" aria-label="Notifications" aria-expanded={notesOpen} onClick={() => setNotesOpen((open) => !open)}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 9a6 6 0 0 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9" />
                  <path d="M10 21a2 2 0 0 0 4 0" />
                </svg>
              </button>
              {notesOpen && (
                <div className="note-panel" role="dialog" aria-label="Notifications">
                  <strong>Notifications</strong>
                  <p>You're all caught up. New alerts will show here.</p>
                </div>
              )}
            </div>
            <div className="account-menu" ref={accountMenuRef}>
              <button
                className="account-menu-trigger"
                type="button"
                aria-label={`Account menu for ${profileName}`}
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                onClick={() => setAccountMenuOpen((current) => !current)}
              >
                <span className="avatar">{initials(profileName)}</span>
              </button>
              {accountMenuOpen && (
                <div className="account-menu-panel" role="menu" aria-label="Account options">
                  <div className="account-menu-heading">
                    <span className="avatar">{initials(profileName)}</span>
                    <span><strong>{profileName}</strong><small>{profileHint}</small></span>
                  </div>
                  <div className="account-menu-divider" />
                  {accountItems.map((item) => (
                    <button
                      className="account-menu-item"
                      type="button"
                      role="menuitem"
                      key={item.menuId}
                      onClick={() => {
                        if (item.routePath) navigate(item.routePath)
                        setAccountMenuOpen(false)
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                  <div className="account-menu-divider" />
                  <button
                    className="account-menu-item"
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false)
                      void onLogout()
                    }}
                  >
                    Log out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className={`content${lockContentScroll ? ' lock-scroll' : ''}${doctorPrescriptionPage ? ' doctor-prescription-scroll' : ''}`}><div key={path} className="page-stage">{children}</div></main>
      </div>
    </div>
  )
}

function usePageLoad(path: string) {
  const [running, setRunning] = useState(false)
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    setRunning(false)
    setVisible(true)
    let inner = 0
    let hide = 0
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        setRunning(true)
        hide = window.setTimeout(() => setVisible(false), 980)
      })
    })
    return () => {
      cancelAnimationFrame(outer)
      cancelAnimationFrame(inner)
      window.clearTimeout(hide)
    }
  }, [path])

  return { running, visible }
}

function filterSections(sections: NavSection[], query: string) {
  const term = query.trim().toLowerCase()
  if (!term) return sections
  return sections
    .map((section) => ({ ...section, items: section.items.filter((item) => matches(item, term)) }))
    .filter((section) => section.items.length > 0)
}

function matches(item: MenuItem, term: string): boolean {
  return item.label.toLowerCase().includes(term) || (item.children ?? []).some((child) => matches(child, term))
}
