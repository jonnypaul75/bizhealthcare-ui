import { createContext, useContext, useEffect, useState } from 'react'
import type { MenuItem } from './api'
import { NavIcon } from './components/NavIcon'

type RouteValue = {
  path: string
  navigate: (to: string) => void
  setRoleScope: (scope: RouteScope) => void
}

export type RouteScope = {
  slug: string
  roleSpecificPaths: string[]
}

export function getAppPathname(pathname = window.location.pathname) {
  const base = import.meta.env.BASE_URL
  if (base !== '/' && pathname.startsWith(base)) {
    const unbased = pathname.slice(base.length - 1)
    return unbased || '/'
  }
  return pathname
}

export function appUrl(path: string, search = '') {
  const base = import.meta.env.BASE_URL
  const baseUrl = base === '/' ? '' : base.replace(/\/$/, '')
  return `${baseUrl}${path}${search}`
}

const RouteContext = createContext<RouteValue>({ path: '/', navigate: () => undefined, setRoleScope: () => undefined })

export function normalizePath(path: string) {
  if (!path || path === '/') return '/'
  const [pathname] = path.split('?')
  return pathname.replace(/\/$/, '') || '/'
}

function canonicalWorkspacePath(path: string) {
  const normalized = normalizePath(path)
  return normalized === '/inventory' || normalized.startsWith('/inventory/')
    ? normalized.replace(/^\/inventory(?=\/|$)/, '/medicine-master')
    : normalized
}

export function useRoute() {
  return useContext(RouteContext)
}

export function RouteProvider({ children }: { children: React.ReactNode }) {
  const [rawPath, setRawPath] = useState(() => normalizePath(getAppPathname()))
  const [scope, setScope] = useState<RouteScope | null>(null)

  useEffect(() => {
    const onPop = () => {
      const current = normalizePath(getAppPathname())
      const canonical = canonicalWorkspacePath(scope ? unscopedPath(current, scope) : current)
      const next = scope ? scopedPath(canonical, scope) : canonical
      if (next !== current) window.history.replaceState(null, '', appUrl(next, window.location.search))
      setRawPath(next)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [scope])

  const path = canonicalWorkspacePath(scope ? unscopedPath(rawPath, scope) : rawPath)

  function navigate(to: string) {
    const canonical = canonicalWorkspacePath(scope ? unscopedPath(normalizePath(to), scope) : normalizePath(to))
    const next = scope ? scopedPath(canonical, scope) : canonical
    const search = to.includes('?') ? `?${to.split('?')[1]}` : ''
    if (`${next}${search}` !== `${getAppPathname()}${window.location.search}`) {
      window.history.pushState(null, '', appUrl(next, search))
    }
    setRawPath(next)
  }

  function setRoleScope(nextScope: RouteScope) {
    const current = normalizePath(getAppPathname())
    const canonical = canonicalWorkspacePath(unscopedPath(current, nextScope))
    const next = scopedPath(canonical, nextScope)
    const search = window.location.search
    if (`${next}${search}` !== `${window.location.pathname}${search}`) {
      window.history.replaceState(null, '', appUrl(next, search))
    }
    setScope(nextScope)
    setRawPath(next)
  }

  return <RouteContext.Provider value={{ path, navigate, setRoleScope }}>{children}</RouteContext.Provider>
}

function scopedPath(path: string, scope: RouteScope) {
  const normalized = normalizePath(path)
  const prefix = `/${scope.slug}`
  if (normalized === '/' || normalized === `/dashboard/${scope.slug}`) return `${prefix}/dashboard`
  if (scope.roleSpecificPaths.some((route) => normalized === route || normalized.startsWith(`${route}/`))) return normalized
  return `${prefix}${normalized}`
}

function unscopedPath(path: string, scope: RouteScope) {
  const normalized = normalizePath(path)
  const prefix = `/${scope.slug}`
  if (normalized === prefix || normalized === `${prefix}/dashboard`) return `/dashboard/${scope.slug}`
  if (scope.roleSpecificPaths.some((route) => normalized === route || normalized.startsWith(`${route}/`))) return normalized
  if (normalized.startsWith(`${prefix}/`)) return normalized.slice(prefix.length) || '/'
  return normalized
}

export function findMenuItem(items: MenuItem[], path: string): MenuItem | null {
  for (const item of items) {
    if (item.routePath && normalizePath(item.routePath) === path) return item
    const child = findMenuItem(item.children ?? [], path)
    if (child) return child
  }
  return null
}

/** Exact menu match, or a nested path under a menu route (e.g. /patients/12 under /patients). */
export function findMenuItemForPath(items: MenuItem[], path: string): MenuItem | null {
  const exact = findMenuItem(items, path)
  if (exact) return exact
  let best: MenuItem | null = null
  let bestLength = 0
  function walk(entries: MenuItem[]) {
    for (const item of entries) {
      const route = item.routePath ? normalizePath(item.routePath) : ''
      if (route && route !== '/' && path.startsWith(`${route}/`) && route.length > bestLength) {
        best = item
        bestLength = route.length
      }
      walk(item.children ?? [])
    }
  }
  walk(items)
  return best
}

export function patientProfileId(path: string) {
  const match = normalizePath(path).match(/^\/patients\/(\d+)$/)
  if (!match) return null
  const id = Number(match[1])
  return Number.isFinite(id) && id > 0 ? id : null
}

export function MenuTree({ items, path, onNavigate, openId = null, onToggle, forceOpen = false, icons }: { items: MenuItem[]; path: string; onNavigate: (to: string) => void; openId?: number | null; onToggle?: (id: number) => void; forceOpen?: boolean; icons: Map<number, string> }) {
  const [localOpenId, setLocalOpenId] = useState<number | null>(null)
  const currentOpen = onToggle ? openId : localOpenId
  const toggle = onToggle ?? ((id: number) => setLocalOpenId((current) => current === id ? null : id))
  return items.map((item) => <MenuBranch key={item.menuId} item={item} path={path} onNavigate={onNavigate} icons={icons} open={forceOpen || currentOpen === item.menuId} onToggle={() => toggle(item.menuId)} />)
}

function MenuBranch({ item, path, onNavigate, open, onToggle, icons }: { item: MenuItem; path: string; onNavigate: (to: string) => void; open: boolean; onToggle: () => void; icons: Map<number, string> }) {
  const children = item.children ?? []
  const route = item.routePath ? normalizePath(item.routePath) : ''
  const active = Boolean(route && (route === path || (route !== '/' && path.startsWith(`${route}/`))))

  if (children.length > 0 && !item.routePath) {
    return (
      <div className="nav-branch">
        <button type="button" className="nav-item nav-parent" aria-expanded={open} onClick={onToggle}>
          <NavIcon name={icons.get(item.menuId) ?? 'dot'} />
          {item.label}
          <span className="nav-chevron">▾</span>
        </button>
        {open && (
          <div className="nav-children">
            <MenuTree items={children} path={path} onNavigate={onNavigate} icons={icons} />
          </div>
        )}
      </div>
    )
  }

  return (
    <button type="button" className={active ? 'nav-item active' : 'nav-item'} aria-current={active ? 'page' : undefined} onClick={() => item.routePath && onNavigate(item.routePath)}>
      <NavIcon name={icons.get(item.menuId) ?? 'dot'} />
      {item.label}
    </button>
  )
}
