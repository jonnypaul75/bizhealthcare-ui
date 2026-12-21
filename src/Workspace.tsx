import { useEffect, useState } from 'react'
import { JsonRecord, MenuItem, getAccessMe, getMenu, getSessionProfile, getTenantFeatureAccess, getTenants, listRecords } from './api'
import { AppShell, type NavSection } from './components/AppShell'
import { LoadingIndicator } from './components/LoadingIndicator'
import { doctorMenuFlat, doctorNavSections, isDoctorRole, myProfileMenuItem, mySupportMenuItem, myThemeMenuItem } from './doctorNav'
import { errorMessage } from './format'
import { normalizeCurrencyCode, setTenantCurrencyCode, subscribeTenantCurrency } from './lookups'
import { findMenuItemForPath, normalizePath, RouteProvider, type RouteScope, useRoute } from './routing'
import { WorkspacePage } from './pages/workspace'

function firstRoute(items: MenuItem[]): string | null {
  for (const entry of items) {
    if (entry.routePath) return entry.routePath
    const child = firstRoute(entry.children ?? [])
    if (child) return child
  }
  return null
}

function roleSlug(role?: string | null) {
  return role?.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace'
}

function dashboardPath(role?: string | null) {
  const slug = roleSlug(role)
  return `/dashboard/${slug}`
}

function roleScope(items: MenuItem[], slug: string): RouteScope {
  const roleSpecificPaths: string[] = []
  function collect(entries: MenuItem[]) {
    for (const entry of entries) {
      const path = entry.routePath ? normalizePath(entry.routePath) : ''
      if (path.startsWith(`/${slug}/`) && !roleSpecificPaths.includes(path)) roleSpecificPaths.push(path)
      collect(entry.children ?? [])
    }
  }
  collect(items)
  return { slug, roleSpecificPaths }
}

function assignDashboardRoute(items: MenuItem[], role?: string | null): MenuItem[] {
  return items.map((item) => ({
    ...item,
    routePath: item.routePath && normalizePath(item.routePath) === '/'
      ? dashboardPath(role)
      : item.routePath,
    children: assignDashboardRoute(item.children ?? [], role),
  }))
}

function withoutSuperAdminFacilityItems(items: MenuItem[]): MenuItem[] {
  const hiddenPaths = new Set(['/wards', '/beds', '/care-plans', '/admissions'])
  return items
    .filter((item) => !item.routePath || !hiddenPaths.has(item.routePath.trim().toLowerCase().replace(/\/+$/, '')))
    .map((item) => ({
      ...item,
      children: withoutSuperAdminFacilityItems(item.children ?? []),
    }))
}

function withoutMenuRoutes(items: MenuItem[], paths: Set<string>): MenuItem[] {
  return items.flatMap((item) => {
    const children = withoutMenuRoutes(item.children ?? [], paths)
    if (item.routePath && paths.has(normalizePath(item.routePath))) return children
    if (!item.routePath && children.length === 0) return []
    return [{ ...item, children }]
  })
}

function findMenuItemByPath(items: MenuItem[], path: string): MenuItem | null {
  for (const item of items) {
    if (item.routePath && normalizePath(item.routePath) === path) return item
    const child = findMenuItemByPath(item.children ?? [], path)
    if (child) return child
  }
  return null
}

function ensureReportsMenu(items: MenuItem[], allowedRoutes: Set<string>): MenuItem[] {
  if (findMenuItemByPath(items, '/reports') || !allowedRoutes.has('/reports')) return items
  return [...items, {
    menuId: -102,
    menuCode: 'reports',
    label: 'Reports',
    routePath: '/reports',
    iconName: 'chart',
    isSubscriptionRestricted: false,
    featureCode: null,
    children: [],
  }]
}

function insertAfterMenuItem(
  items: MenuItem[],
  matches: (item: MenuItem) => boolean,
  additions: MenuItem[],
): MenuItem[] {
  let inserted = false
  const place = (entries: MenuItem[]): MenuItem[] => entries.flatMap((item) => {
    if (!inserted && matches(item)) {
      inserted = true
      return [item, ...additions]
    }
    return [{ ...item, children: place(item.children ?? []) }]
  })
  const result = place(items)
  return inserted ? result : [...result, ...additions]
}

function moveMenuItemAfterRoute(
  items: MenuItem[],
  targetRoute: string,
  matches: (item: MenuItem) => boolean,
): MenuItem[] {
  const movingItem = items.find(matches)
  if (!movingItem) return items
  const remaining = items.filter((item) => item !== movingItem)
  const targetIndex = remaining.findIndex((item) =>
    item.routePath !== null && normalizePath(item.routePath) === targetRoute)
  if (targetIndex < 0) return items
  return [...remaining.slice(0, targetIndex + 1), movingItem, ...remaining.slice(targetIndex + 1)]
}

const commonAccountRoutes = new Set(['/profile', '/theme', '/admin/support', '/doctor/support'])

function filterRoleMenu(items: MenuItem[], allowedRoutes: Set<string>): MenuItem[] {
  return items.flatMap((item) => {
    const children = filterRoleMenu(item.children ?? [], allowedRoutes)
    const route = item.routePath ? normalizePath(item.routePath) : ''
    if (commonAccountRoutes.has(route)) return children
    const allowed = !route
      || allowedRoutes.has(route)
      || route === '/medicine-master' && allowedRoutes.has('/inventory')
      || route === '/finance' && allowedRoutes.has('/payments')
      || route.startsWith('/dashboard/') && allowedRoutes.has('/')
    if (!allowed) return children
    if (!route && children.length === 0) return []
    return [{ ...item, children }]
  })
}

function withoutFacilityMenu(items: MenuItem[]): MenuItem[] {
  return items
    .filter((item) => item.menuCode.trim().toLowerCase() !== 'facility' && item.label.trim().toLowerCase() !== 'facility')
    .map((item) => ({ ...item, children: withoutFacilityMenu(item.children ?? []) }))
}

function filterDoctorNav(sections: NavSection[], allowedRoutes: Set<string>): NavSection[] {
  const accountRoutes = new Set(['/profile', '/theme', '/doctor/support'])
  const canAccess = (route: string | null) => {
    if (!route) return true
    const normalized = normalizePath(route)
    if (accountRoutes.has(normalized)) return true
    const accessRoute = normalized === '/medicine-master' ? '/inventory' : normalized
    return allowedRoutes.has(normalized)
      || allowedRoutes.has(accessRoute)
      || (normalized === '/dashboard/doctor' && allowedRoutes.has('/'))
  }
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => canAccess(item.routePath)),
    }))
    .filter((section) => section.items.length > 0)
}

function combinedDoctorNavSections(allowedRoutes: Set<string>): NavSection[] {
  const sections = doctorNavSections().map((section) => ({
    ...section,
    items: section.items
      .map((item) => {
        if (item.routePath && normalizePath(item.routePath) === '/appointments') {
          return { ...item, label: 'My Appointments', routePath: '/doctor/appointments' }
        }
        return item.routePath && normalizePath(item.routePath) === '/invoices'
          ? { ...item, routePath: '/doctor/invoices' }
          : item
      })
      .filter((item) => item.routePath && [
        '/doctor/today',
        '/doctor/appointments',
        '/doctor/rx',
        '/doctor/rx-settings',
        '/doctor/invoices',
        '/doctor/schedule-setup',
      ].includes(normalizePath(item.routePath)))
      .map((item) => item.routePath !== null && normalizePath(item.routePath) === '/doctor/rx-settings'
        ? { ...item, label: 'Prescription Settings' }
        : item),
  }))
  return filterDoctorNav(sections, allowedRoutes)
}

function renameFinanceMenu(items: MenuItem[]): MenuItem[] {
  return items.map((item) => {
    const finance = item.routePath !== null && normalizePath(item.routePath) === '/payments'
    return {
      ...item,
      ...(finance ? { routePath: '/finance', label: 'Finance', menuCode: 'finance', iconName: 'landmark' } : {}),
      children: renameFinanceMenu(item.children ?? []),
    }
  })
}

function renameMedicineMasterMenu(items: MenuItem[]): MenuItem[] {
  return items.map((item) => {
    const medicineMaster = item.routePath !== null
      && ['/inventory', '/medicine-master'].includes(normalizePath(item.routePath))
    return {
      ...item,
      ...(medicineMaster
        ? { routePath: '/medicine-master', label: 'Medicine Master', menuCode: 'inventory', iconName: 'boxes' }
        : {}),
      children: renameMedicineMasterMenu(item.children ?? []),
    }
  })
}

function findInventory(items: MenuItem[]): MenuItem | null {
  for (const item of items) {
    if (item.routePath !== null && ['/inventory', '/medicine-master'].includes(normalizePath(item.routePath))) return item
    const child = findInventory(item.children ?? [])
    if (child) return child
  }
  return null
}

function keepInventoryOnlyInRecords(items: MenuItem[]): MenuItem[] {
  return items.flatMap((item) => {
    const isRecords = item.label.trim().toLowerCase() === 'records' || item.menuCode.trim().toLowerCase() === 'records'
    if (isRecords) {
      const inventory = findInventory(item.children ?? [])
      return inventory
        ? [{ ...inventory, routePath: '/medicine-master', label: 'Medicine Master', menuCode: 'inventory', iconName: 'boxes', children: [] }]
        : []
    }
    return [{ ...item, children: keepInventoryOnlyInRecords(item.children ?? []) }]
  })
}

function moveMedicineMasterToFacility(items: MenuItem[]): MenuItem[] {
  const inventory = findInventory(items)
  if (!inventory) return items

  const withoutInventory = (entries: MenuItem[]): MenuItem[] => entries.flatMap((item) => {
    if (item.routePath && ['/inventory', '/medicine-master'].includes(normalizePath(item.routePath))) return []
    const children = withoutInventory(item.children ?? [])
    if (!item.routePath && children.length === 0) return []
    return [{ ...item, children }]
  })
  const remaining = withoutInventory(items)
  let facilityFound = false
  const medicineMaster = { ...inventory, routePath: '/medicine-master', label: 'Medicine Master', menuCode: 'inventory', iconName: 'boxes', children: [] }
  const placed = remaining.map((item) => {
    const isFacility = item.menuCode.trim().toLowerCase() === 'facility'
      || item.label.trim().toLowerCase() === 'facility'
    if (!isFacility) return item
    facilityFound = true
    return { ...item, children: [...(item.children ?? []), medicineMaster] }
  })
  return facilityFound ? placed : [...remaining, medicineMaster]
}

function addLabBookingsMenu(items: MenuItem[]): MenuItem[] {
  return items.flatMap((item) => {
    const updated = { ...item, children: addLabBookingsMenu(item.children ?? []) }
    if (!item.routePath || normalizePath(item.routePath) !== '/appointments') return [updated]
    return [updated, {
      ...item,
      menuId: -101,
      menuCode: 'lab-bookings',
      label: 'Lab Bookings',
      routePath: '/lab-bookings',
      iconName: 'calendar',
      children: [],
    }]
  })
}

function isSuperAdminRole(me: { primaryRole?: string; roles?: string[] } | null) {
  const roles = [me?.primaryRole, ...(me?.roles ?? [])]
  return roles.some((role) => role?.trim().toLowerCase().replace(/[\s_-]+/g, '') === 'superadmin')
}

function isAdminRole(me: { primaryRole?: string; roles?: string[] } | null) {
  const roles = [me?.primaryRole, ...(me?.roles ?? [])]
  return roles.some((role) => {
    const normalized = role?.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
    return normalized === 'admin'
      || normalized === 'administrator'
      || normalized === 'clinicadmin'
      || normalized === 'superadmin'
      || normalized === 'admindoctor'
  })
}

function isReceptionistRole(me: { primaryRole?: string; roles?: string[] } | null) {
  const roles = [me?.primaryRole, ...(me?.roles ?? [])]
  return roles.some((role) => role?.trim().toLowerCase().replace(/[\s_-]+/g, '') === 'receptionist')
}

const adminHiddenRoutes = new Set([
  '/enquiries',
  '/consultations',
  '/admissions',
  '/departments',
  '/doctor-duties',
  '/referring-doctors',
  '/wards',
  '/beds',
  '/resources',
  '/lab/categories',
  '/lab/parameters',
  '/lab/ranges',
  '/lab/panels',
  '/lab/orders',
  '/lab/order-items',
  '/lab/samples',
  '/lab/results',
  '/billing/allocations',
])

export function Workspace({ onLogout }: { onLogout: () => Promise<void> }) {
  return (
    <RouteProvider>
      <WorkspaceShell onLogout={onLogout} />
    </RouteProvider>
  )
}

function WorkspaceShell({ onLogout }: { onLogout: () => Promise<void> }) {
  const { path, navigate, setRoleScope } = useRoute()
  const [sections, setSections] = useState<NavSection[]>([])
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [menuError, setMenuError] = useState('')
  const [loading, setLoading] = useState(true)
  const [clinic, setClinic] = useState('')
  const [roleHint, setRoleHint] = useState('Sign out')
  const [doctorMode, setDoctorMode] = useState(false)
  const [doctorToolsEnabled, setDoctorToolsEnabled] = useState(false)
  const [receptionistReadOnly, setReceptionistReadOnly] = useState(false)
  const [doctorAllowedRoutes, setDoctorAllowedRoutes] = useState<string[]>([])
  const [webBuilderAllowed, setWebBuilderAllowed] = useState(false)
  const [, setCurrencyRevision] = useState(0)
  const current = findMenuItemForPath(menu, path)
  const profile = getSessionProfile()
  const doctorExtra = doctorMode
    && (path === '/consultations' || path.startsWith('/consultations/'))
    && doctorAllowedRoutes.includes('/consultations')
  const builderOpen = path === '/web-builder' && webBuilderAllowed

  useEffect(() => {
    let active = true
    Promise.all([
      getMenu(),
      getAccessMe().catch(() => null),
      listRecords<JsonRecord>('/api/TenantSettings'),
      getTenantFeatureAccess(),
    ])
      .then(([rows, me, settings, featureAccess]) => {
        if (!active) return
        const currency = settings.find((setting) => String(setting.key ?? '').trim().toLowerCase() === 'currencycode')?.value
        setTenantCurrencyCode(normalizeCurrencyCode(currency) || 'INR')
        const slug = roleSlug(me?.primaryRole)
        const admin = isAdminRole(me)
        const hasDoctorTools = Boolean(me && [me.primaryRole, ...(me.roles ?? [])].some(isDoctorRole))
        if (hasDoctorTools && !admin) {
          setReceptionistReadOnly(false)
          const allowedRoutes = new Set(featureAccess.allowedPageRoutes.map(normalizePath))
          const doctorSections = filterDoctorNav(doctorNavSections(), allowedRoutes)
            .map((section) => ({
              ...section,
              items: section.items.filter((item) => !item.routePath || !commonAccountRoutes.has(normalizePath(item.routePath))),
            }))
            .filter((section) => section.items.length > 0)
          const doctorMenu = doctorMenuFlat().filter((item) => {
            const route = item.routePath ? normalizePath(item.routePath) : ''
            if (commonAccountRoutes.has(route)) return false
            const accessRoute = route === '/medicine-master' ? '/inventory' : route
            return allowedRoutes.has(route) || allowedRoutes.has(accessRoute)
              || (route === '/dashboard/doctor' && allowedRoutes.has('/'))
          })
          const accountItems = [myProfileMenuItem(), myThemeMenuItem(), mySupportMenuItem()]
          const allDoctorMenu = [...doctorMenu, ...accountItems]
          setRoleScope(roleScope(allDoctorMenu, slug))
          setSections(doctorSections)
          setMenu(allDoctorMenu)
          setDoctorAllowedRoutes([...allowedRoutes])
          setRoleHint(me?.jobTitle?.trim() || me?.primaryRole || 'Doctor')
          setDoctorMode(true)
          setDoctorToolsEnabled(true)
          setWebBuilderAllowed(false)
        } else {
          const receptionist = !admin && isReceptionistRole(me)
          const allowedRoutes = new Set(featureAccess.allowedPageRoutes.map(normalizePath))
          setReceptionistReadOnly(receptionist)
          const menuRows = assignDashboardRoute(
            isSuperAdminRole(me) ? withoutSuperAdminFacilityItems(rows) : rows,
            me?.primaryRole,
          )
          const staff = me?.primaryRole?.trim().toLowerCase() === 'staff'
          const hiddenRoutes = new Set([...commonAccountRoutes, '/care-plans', '/billing/lines', '/doctor/appointments'])
          if (staff) {
            hiddenRoutes.add(dashboardPath(me?.primaryRole))
            hiddenRoutes.add('/resources')
          }
          if (!admin) {
            hiddenRoutes.add('/ai-assistant')
            hiddenRoutes.add('/web-builder')
          }
          else adminHiddenRoutes.forEach((route) => hiddenRoutes.add(route))
          const roleMenuRows = staff ? withoutFacilityMenu(menuRows) : menuRows
          const inventoryMenu = keepInventoryOnlyInRecords(renameMedicineMasterMenu(renameFinanceMenu(withoutMenuRoutes(roleMenuRows, hiddenRoutes))))
          const roleRows = receptionist ? moveMedicineMasterToFacility(inventoryMenu) : inventoryMenu
          const menuRowsWithLabBookings = addLabBookingsMenu(roleRows)
          const roleFilteredRows = filterRoleMenu(menuRowsWithLabBookings, allowedRoutes)
          const visibleRows = admin ? ensureReportsMenu(roleFilteredRows, allowedRoutes) : roleFilteredRows
          const combinedDoctorSections = admin && hasDoctorTools
            ? combinedDoctorNavSections(allowedRoutes)
            : []
          const doctorMenuPlacementPaths = [
            '/doctor/today',
            '/doctor/appointments',
            '/doctor/rx',
            '/doctor/rx-settings',
            '/doctor/schedule-setup',
            '/doctor/invoices',
          ]
          const afterMedicineMasterItems = doctorMenuPlacementPaths.flatMap((route) => {
            const existing = findMenuItemByPath(visibleRows, route)
            const doctorItem = combinedDoctorSections
              .flatMap((section) => section.items)
              .find((item) => item.routePath && normalizePath(item.routePath) === route)
            const item = existing ?? doctorItem
            return item ? [item] : []
          })
          const movedDoctorRoutes = new Set(doctorMenuPlacementPaths.filter((route) =>
            afterMedicineMasterItems.some((item) => item.routePath && normalizePath(item.routePath) === route)))
          const workspaceWithoutMovedDoctorItems = withoutMenuRoutes(visibleRows, movedDoctorRoutes)
          const todaySchedule = afterMedicineMasterItems.filter((item) =>
            item.routePath && normalizePath(item.routePath) === '/doctor/today')
          const myAppointments = afterMedicineMasterItems.filter((item) =>
            item.routePath && normalizePath(item.routePath) === '/doctor/appointments')
          const afterMedicineMasterItemsOnly = afterMedicineMasterItems.filter((item) =>
            !item.routePath || !['/doctor/today', '/doctor/appointments'].includes(normalizePath(item.routePath)))
          const workspaceAfterDashboard = insertAfterMenuItem(
            workspaceWithoutMovedDoctorItems,
            (item) => Boolean(item.routePath && normalizePath(item.routePath).startsWith('/dashboard/')),
            [...todaySchedule, ...myAppointments],
          )
          const workspaceRowsAfterDoctorItems = insertAfterMenuItem(
            workspaceAfterDashboard,
            (item) => Boolean(item.routePath && ['/inventory', '/medicine-master'].includes(normalizePath(item.routePath))),
            afterMedicineMasterItemsOnly,
          )
          const workspaceRows = admin && hasDoctorTools
            ? moveMenuItemAfterRoute(
              workspaceRowsAfterDoctorItems,
              '/doctor/invoices',
              (item) => item.menuCode.trim().toLowerCase() === 'billing',
            )
            : workspaceRowsAfterDoctorItems
          const existingPaths = new Set<string>()
          const collectExistingPaths = (items: MenuItem[]) => {
            for (const item of items) {
              if (item.routePath) existingPaths.add(normalizePath(item.routePath))
              collectExistingPaths(item.children ?? [])
            }
          }
          collectExistingPaths(workspaceRows)
          const doctorSections = combinedDoctorSections.length > 0
            ? combinedDoctorSections.map((section) => ({
              ...section,
              items: section.items.filter((item) => !item.routePath
                || !movedDoctorRoutes.has(normalizePath(item.routePath))
                  && !existingPaths.has(normalizePath(item.routePath))),
            })).filter((section) => section.items.length > 0)
            : []
          const accountItems = [
            myProfileMenuItem(),
            myThemeMenuItem(),
            mySupportMenuItem(),
          ]
          const allMenu = [...workspaceRows, ...doctorSections.flatMap((section) => section.items), ...accountItems]
          setRoleScope(roleScope(allMenu, slug))
          setSections([
            { label: 'Workspace', items: workspaceRows },
            ...doctorSections,
          ])
          setMenu(allMenu)
          setDoctorAllowedRoutes([...allowedRoutes])
          setRoleHint(me?.primaryRole ? me.primaryRole : 'Sign out')
          setDoctorMode(false)
          setDoctorToolsEnabled(admin && hasDoctorTools)
          setWebBuilderAllowed(admin)
        }
      })
      .catch((loadError: unknown) => { if (active) setMenuError(errorMessage(loadError)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => subscribeTenantCurrency(() => setCurrencyRevision((revision) => revision + 1)), [])

  useEffect(() => {
    let active = true
    getTenants()
      .then((rows) => {
        const name = rows.find((row) => row.isDeleted !== true)?.name?.trim()
        if (active && name) setClinic(name)
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (loading || menuError) return
    if (path === '/payments') {
      navigate('/finance')
      return
    }
    if (findMenuItemForPath(menu, path) || builderOpen || doctorExtra) return
    const next = firstRoute(menu)
    if (next && normalizePath(next) !== path) navigate(next)
  }, [loading, menuError, menu, path, navigate, doctorExtra, builderOpen])

  return (
    <AppShell
      consoleName={clinic || 'Workspace'}
      sections={sections}
      accountItems={menu.filter((item) => item.routePath && commonAccountRoutes.has(normalizePath(item.routePath)))}
      profileName={profile.name || profile.email || 'Your account'}
      profileHint={roleHint}
      searchPlaceholder={doctorToolsEnabled ? 'Search patients, prescriptions…' : 'Search menu'}
      onLogout={onLogout}
    >
      {loading ? <div className="empty-state"><LoadingIndicator label="Loading workspace" centered /></div> : menuError ? <div className="alert error page-alert">{menuError}</div> : current || doctorExtra || builderOpen ? <WorkspacePage path={path} doctorMode={doctorMode} receptionistReadOnly={receptionistReadOnly} adminDoctorMode={doctorToolsEnabled && !doctorMode} /> : (
        <section className="panel">
          <div className="empty-state">
            <h3>You do not have access to this page</h3>
            <p>It is outside your role, or it is not included in the clinic’s plan.</p>
          </div>
        </section>
      )}
    </AppShell>
  )
}
