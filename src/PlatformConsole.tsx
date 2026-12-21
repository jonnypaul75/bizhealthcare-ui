import { useEffect, useState } from 'react'
import { MenuItem, getMenu, getSessionProfile } from './api'
import { AppShell } from './components/AppShell'
import { LoadingIndicator } from './components/LoadingIndicator'
import { myProfileMenuItem, myThemeMenuItem } from './doctorNav'
import { errorMessage } from './format'
import { ProfileScreen } from './pages/Profile'
import { PlatformPage } from './pages/platform'
import { RouteProvider, findMenuItem, normalizePath, useRoute } from './routing'

function firstRoute(items: MenuItem[]): string | null {
  for (const entry of items) {
    if (entry.routePath) return entry.routePath
    const child = firstRoute(entry.children ?? [])
    if (child) return child
  }
  return null
}

function removeUnavailableFacilityItems(items: MenuItem[]): MenuItem[] {
  return items
    .filter((item) =>
      item.routePath !== '/wards'
      && item.routePath !== '/beds'
      && item.routePath !== '/care-plans'
      && item.routePath !== '/admissions')
    .map((item) => ({
      ...item,
      children: removeUnavailableFacilityItems(item.children ?? []),
    }))
}

function platformAiAssistantMenuItem(): MenuItem {
  return {
    menuId: 9303,
    menuCode: 'ai-assistant',
    label: 'AI Assistant Setup',
    routePath: '/platform/ai-assistant',
    iconName: 'spark',
    isSubscriptionRestricted: false,
    featureCode: null,
    children: [],
  }
}

function platformAccessMenuItems(): MenuItem[] {
  return [
    {
      menuId: 9304,
      menuCode: 'platform-plan-access',
      label: 'Plan Access',
      routePath: '/platform/plan-access',
      iconName: 'key',
      isSubscriptionRestricted: false,
      featureCode: null,
      children: [],
    },
    {
      menuId: 9305,
      menuCode: 'platform-tenant-access',
      label: 'Role Page Access',
      routePath: '/platform/tenant-access',
      iconName: 'shield',
      isSubscriptionRestricted: false,
      featureCode: null,
      children: [],
    },
  ]
}

function attachPlatformAccessItems(items: MenuItem[]): MenuItem[] {
  const accessItems = platformAccessMenuItems()
  const hasAccessSection = (entries: MenuItem[]): boolean => entries.some((item) =>
    item.menuCode === 'platform-access' || hasAccessSection(item.children ?? []))
  const addToAccessSection = (entries: MenuItem[]): MenuItem[] => entries.map((item) => ({
    ...item,
    children: item.menuCode === 'platform-access'
      ? [...(item.children ?? []), ...accessItems]
      : addToAccessSection(item.children ?? []),
  }))
  return hasAccessSection(items)
    ? addToAccessSection(items)
    : [
      ...items,
      {
        menuId: 9306,
        menuCode: 'platform-access',
        label: 'Access',
        routePath: null,
        iconName: 'settings',
        isSubscriptionRestricted: false,
        featureCode: null,
        children: accessItems,
      },
    ]
}

function withoutMenuRoutes(items: MenuItem[], paths: Set<string>): MenuItem[] {
  return items.flatMap((item) => {
    const children = withoutMenuRoutes(item.children ?? [], paths)
    const route = item.routePath?.toLowerCase().replace(/\/+$/, '')
    if (route && paths.has(route)) return children
    return [{ ...item, children }]
  })
}

export function PlatformConsole({ onLogout }: { onLogout: () => Promise<void> }) {
  return (
    <RouteProvider>
      <PlatformShell onLogout={onLogout} />
    </RouteProvider>
  )
}

function PlatformShell({ onLogout }: { onLogout: () => Promise<void> }) {
  const { path, navigate } = useRoute()
  const profile = getSessionProfile()
  const name = profile.name || 'Platform Owner'
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [menuError, setMenuError] = useState('')
  const [loading, setLoading] = useState(true)
  const current = findMenuItem(menu, path)
  const accountRoutes = new Set(['/profile', '/platform/theme'])
  const accountItems = menu.filter((item) => item.routePath && accountRoutes.has(normalizePath(item.routePath)))
  const navigationMenu = menu.filter((item) => !item.routePath || !accountRoutes.has(normalizePath(item.routePath)))

  useEffect(() => {
    let active = true
    getMenu()
      .then((rows) => {
        if (!active) return
        const available = withoutMenuRoutes(
          removeUnavailableFacilityItems(rows),
          new Set(['/profile', '/platform/theme', '/platform/modules', '/platform/plan-modules']),
        )
        setMenu([...attachPlatformAccessItems(available), platformAiAssistantMenuItem(), myProfileMenuItem(), myThemeMenuItem(true)])
      })
      .catch((loadError: unknown) => { if (active) setMenuError(errorMessage(loadError)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (loading || menuError) return
    if (!path.startsWith('/platform') && path !== '/profile') {
      const next = firstRoute(menu)
      if (next) navigate(next)
      return
    }
    if (findMenuItem(menu, path)) return
    const next = firstRoute(menu)
    if (next && normalizePath(next) !== path) navigate(next)
  }, [loading, menuError, menu, path, navigate])

  return (
    <AppShell
      consoleName="Platform Console"
      sections={[{ label: 'Platform', items: navigationMenu }]}
      accountItems={accountItems}
      profileName={name}
      profileHint="Super Admin"
      onLogout={onLogout}
    >
      {loading ? <div className="empty-state"><LoadingIndicator label="Loading platform" centered /></div> : menuError ? <div className="alert error page-alert">{menuError}</div> : current ? path === '/profile' ? <ProfileScreen /> : <PlatformPage path={path} /> : (
        <section className="panel">
          <div className="empty-state">
            <h3>You do not have access to this page</h3>
            <p>Choose a section from the platform menu.</p>
          </div>
        </section>
      )}
    </AppShell>
  )
}
