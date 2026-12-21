import { useEffect, useMemo, useState } from 'react'
import {
  getPlatformAccessTenants,
  getTenantPageAccess,
  saveTenantPageAccess,
  type PlatformPageAccessItem,
  type PlatformAccessTenant,
  type TenantPageAccess,
  type TenantRolePageAccess,
} from '../../api'
import { errorMessage } from '../../format'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { Toast } from '../../components/Toast'
import '../../styles/pages/tenant-page-access.css'

const adminDoctorExtraRoutes = [
  '/doctor/today',
  '/doctor/appointments',
  '/doctor/rx',
  '/doctor/rx-settings',
  '/doctor/schedule-setup',
  '/doctor/invoices',
]
const adminRoleNames = new Set(['admin', 'administrator', 'clinicadmin'])

function normalizedRoleName(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function adminDoctorPageAccess(
  roles: TenantRolePageAccess[],
  pages: PlatformPageAccessItem[],
) {
  const configurableRoles = roles.map((role) => {
    const roleName = normalizedRoleName(role.name)
    const doctorRole = roleName === 'doctor'
    const doctorAppointmentRole = roleName === 'admindoctor'
    const availablePageRoutes = role.availablePageRoutes.filter((route) =>
      route !== '/doctor/appointments' || doctorAppointmentRole)
    const pageRoutes = role.pageRoutes.filter((route) => route !== '/doctor/appointments' || doctorAppointmentRole)

    return {
      ...role,
      pageRoutes,
      availablePageRoutes,
    }
  })
  const adminRole = configurableRoles.find((role) => adminRoleNames.has(normalizedRoleName(role.name)))
  const adminDoctorRole = configurableRoles.find((role) => normalizedRoleName(role.name) === 'admindoctor')
  if (!adminRole || !adminDoctorRole) return configurableRoles

  const extras = adminDoctorExtraRoutes.filter((route) => adminDoctorRole.availablePageRoutes.includes(route))
  const availableRoutes = new Set([...adminRole.availablePageRoutes, ...extras])
  const availablePageRoutes = pages
    .map((page) => page.routePath)
    .filter((route) => availableRoutes.has(route))
  const adminAvailableRoutes = new Set(adminRole.availablePageRoutes)
  const pageRoutes = adminDoctorRole.configured
    ? adminDoctorRole.pageRoutes.filter((route) => availableRoutes.has(route))
    : [...new Set([
      ...adminRole.pageRoutes.filter((route) => adminAvailableRoutes.has(route)),
      ...extras,
    ])]

  return configurableRoles.map((role) => role.roleId === adminDoctorRole.roleId
    ? { ...role, pageRoutes, availablePageRoutes }
    : role)
}

export function TenantPageAccessScreen() {
  const [tenants, setTenants] = useState<PlatformAccessTenant[]>([])
  const [tenantId, setTenantId] = useState('')
  const [tenantSearch, setTenantSearch] = useState('')
  const [access, setAccess] = useState<TenantPageAccess | null>(null)
  const [activeRoleId, setActiveRoleId] = useState<number | null>(null)
  const [draftRoles, setDraftRoles] = useState<TenantRolePageAccess[]>([])
  const [loadingTenants, setLoadingTenants] = useState(true)
  const [loadingAccess, setLoadingAccess] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const activeRole = useMemo(
    () => draftRoles.find((role) => role.roleId === activeRoleId) ?? null,
    [draftRoles, activeRoleId],
  )
  const allAvailablePagesEnabled = activeRole !== null &&
    activeRole.availablePageRoutes.length > 0 &&
    activeRole.availablePageRoutes.every((route) => activeRole.pageRoutes.includes(route))
  const matchingTenants = useMemo(() => {
    const query = tenantSearch.trim().toLowerCase()
    if (query.length < 2) return []
    return tenants.filter((tenant) =>
      `${tenant.name} ${tenant.subdomain ?? ''} ${tenant.tenantId}`.toLowerCase().includes(query))
  }, [tenants, tenantSearch])
  const selectedTenant = tenants.find((tenant) => tenant.tenantId === tenantId)

  useEffect(() => {
    let active = true
    getPlatformAccessTenants()
      .then((rows) => {
        if (!active) return
        setTenants(rows)
        setTenantId('')
      })
      .catch((cause: unknown) => {
        if (active) setError(errorMessage(cause))
      })
      .finally(() => {
        if (active) setLoadingTenants(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!tenantId) {
      setAccess(null)
      setDraftRoles([])
      setActiveRoleId(null)
      return
    }
    let active = true
    setLoadingAccess(true)
    setError('')
    setNotice('')
    getTenantPageAccess(tenantId)
      .then((result) => {
        if (!active) return
        setAccess(result)
        setDraftRoles(adminDoctorPageAccess(result.roles, result.pages).map((role) => ({
          ...role,
          pageRoutes: [...role.pageRoutes],
          availablePageRoutes: [...role.availablePageRoutes],
        })))
        setActiveRoleId((current) => result.roles.some((role) => role.roleId === current)
          ? current
          : result.roles[0]?.roleId ?? null)
      })
      .catch((cause: unknown) => {
        if (active) setError(errorMessage(cause))
      })
      .finally(() => {
        if (active) setLoadingAccess(false)
      })
    return () => { active = false }
  }, [tenantId])

  function togglePage(routePath: string) {
    if (!activeRole) return
    setDraftRoles((current) => current.map((role) => role.roleId === activeRole.roleId
      ? {
        ...role,
        configured: true,
        pageRoutes: role.pageRoutes.includes(routePath)
          ? role.pageRoutes.filter((route) => route !== routePath)
          : [...role.pageRoutes, routePath],
      }
      : role))
  }

  function toggleAllPages() {
    if (!activeRole || activeRole.availablePageRoutes.length === 0) return
    setDraftRoles((current) => current.map((role) => role.roleId === activeRole.roleId
      ? {
        ...role,
        configured: true,
        pageRoutes: allAvailablePagesEnabled
          ? role.pageRoutes.filter((route) => !role.availablePageRoutes.includes(route))
          : [...new Set([...role.pageRoutes, ...role.availablePageRoutes])],
      }
      : role))
  }

  async function save() {
    if (!tenantId || !activeRole) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await saveTenantPageAccess(tenantId, [{ roleId: activeRole.roleId, pageRoutes: activeRole.pageRoutes }])
      setDraftRoles((current) => current.map((role) => role.roleId === activeRole.roleId
        ? { ...role, configured: true }
        : role))
      setNotice(`Page access saved for ${activeRole.name}.`)
    } catch (cause: unknown) {
      setError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <header className="page-head">
        <div>
          <p className="eyebrow">Super Admin · Access control</p>
          <h1>Role Page Access</h1>
          <p>Choose which pages each role can open for the selected tenant.</p>
        </div>
        <button className="primary-button" type="button" disabled={saving || loadingAccess || !activeRole} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save role access'}
        </button>
      </header>
      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      {notice && <Toast key={notice} message={notice} tone="ok" onClose={() => setNotice('')} />}

      {loadingTenants ? <div className="empty-state"><LoadingIndicator label="Loading clinics" /></div> : tenants.length === 0 ? (
        <div className="empty-state"><h3>No clinics found</h3><p>Create a clinic before configuring its role access.</p></div>
      ) : (
        <>
          <section className="panel tenant-page-access-clinic-panel">
            <div className="tenant-page-access-clinic-heading">
              <div>
                <h2>Select tenant</h2>
                <p>Select a tenant before configuring its role page access.</p>
              </div>
            </div>
            <div className="tenant-page-access-clinic-field">
              {tenantId ? (
                <div className="tenant-page-access-selected-tenant">
                  <div>
                    <strong>{selectedTenant?.name ?? tenantId}</strong>
                    <small>Plan: {access?.tenantId === tenantId ? access.planName ?? 'No active plan' : loadingAccess ? <LoadingIndicator label="Loading plan" compact /> : 'Unavailable'}</small>
                  </div>
                  <button className="secondary-button" type="button" onClick={() => setTenantId('')}>Change tenant</button>
                </div>
              ) : (
                <>
                  <label htmlFor="tenant-search">
                    <span>Search tenants</span>
                    <span className="tenant-page-access-search-input">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <circle cx="11" cy="11" r="7" /><path d="m16 16 4 4" />
                      </svg>
                      <input
                        id="tenant-search"
                        type="search"
                        value={tenantSearch}
                        onChange={(event) => setTenantSearch(event.target.value)}
                        placeholder="Search by name, subdomain or ID"
                        autoComplete="off"
                        aria-describedby="tenant-search-hint"
                      />
                    </span>
                  </label>
                  <p className="tenant-page-access-search-hint" id="tenant-search-hint">
                    {tenantSearch.trim().length < 2
                      ? 'Type at least 2 characters to get the tenant list.'
                      : matchingTenants.length === 0
                        ? 'No matching tenants found.'
                        : `${matchingTenants.length} matching tenant${matchingTenants.length === 1 ? '' : 's'}.`}
                  </p>
                  {matchingTenants.length > 0 && (
                    <div className="tenant-page-access-tenant-results" role="listbox" aria-label="Matching tenants">
                      {matchingTenants.map((tenant) => (
                        <button
                          className="tenant-page-access-tenant-option"
                          type="button"
                          role="option"
                          aria-selected="false"
                          key={tenant.tenantId}
                          onClick={() => {
                            setTenantId(tenant.tenantId)
                            setTenantSearch('')
                          }}
                        >
                          <strong>{tenant.name}</strong>
                          <small>{tenant.subdomain ?? tenant.tenantId}</small>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {loadingAccess ? <div className="empty-state"><LoadingIndicator label="Loading tenant access" /></div> : !tenantId ? (
            <div className="empty-state"><h3>Select a tenant first</h3><p>Role page access will appear after you choose a tenant.</p></div>
          ) : !access ? (
            <div className="empty-state"><h3>Role access unavailable</h3><p>Choose another clinic or reload.</p></div>
          ) : activeRole ? (
            <>
              <section className="tenant-page-access-role-grid" aria-label="Choose a role" role="group">
                {draftRoles.map((role, index) => {
                  const selected = role.roleId === activeRole.roleId
                  return (
                    <button
                      className={`tenant-page-access-role-card${selected ? ' is-selected' : ''}`}
                      data-tone={index % 3}
                      type="button"
                      aria-pressed={selected}
                      aria-controls="tenant-role-pages"
                      key={role.roleId}
                      onClick={() => setActiveRoleId(role.roleId)}
                    >
                      <span className="tenant-page-access-role-mark" aria-hidden="true">
                        {role.name.trim().charAt(0).toUpperCase()}
                      </span>
                      <span className="tenant-page-access-role-copy">
                        <strong>{role.name}</strong>
                        <small>{role.availablePageRoutes.length} current pages</small>
                      </span>
                      <span className="tenant-page-access-role-check" aria-hidden="true">{selected ? '✓' : ''}</span>
                    </button>
                  )
                })}
              </section>

              <section className="panel tenant-page-access-pages-panel" id="tenant-role-pages">
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">{access.tenantName}</p>
                    <h2>{activeRole.name} pages</h2>
                    <p>Only pages currently available to this role are listed.</p>
                    {activeRole.name.trim().toLowerCase() === 'receptionist' && (
                      <p>Receptionists can access their Dashboard, Patients, and Appointments. In Facility, only Doctors is available (view only). Lab Categories, Tests, Medicine Master, Invoices, and Finance remain available; Allocations are excluded.</p>
                    )}
                    {normalizedRoleName(activeRole.name) === 'admindoctor' && (
                      <p>Admin/Doctor includes the Admin page set plus Today&apos;s Schedule, My appointments, Prescriptions, Prescription Settings, Schedule Setup, and My Invoices. Save role access to apply this configuration.</p>
                    )}
                  </div>
                  <div className="tenant-page-access-page-actions">
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={activeRole.availablePageRoutes.length === 0}
                      aria-pressed={allAvailablePagesEnabled}
                      onClick={toggleAllPages}
                    >
                      {allAvailablePagesEnabled ? 'Uncheck all' : 'Check all'}
                    </button>
                    <span className="count-pill">{activeRole.pageRoutes.length} of {activeRole.availablePageRoutes.length} enabled</span>
                  </div>
                </div>
                <div className="tenant-page-access-page-grid">
                  {access.pages
                    .filter((page) => activeRole.availablePageRoutes.includes(page.routePath))
                    .map((page) => (
                      <label className="tenant-page-access-page-card" key={page.routePath}>
                        <input
                          type="checkbox"
                          checked={activeRole.pageRoutes.includes(page.routePath)}
                          onChange={() => togglePage(page.routePath)}
                        />
                        <span className="tenant-page-access-page-copy">
                          <strong>{page.routePath === '/doctor/appointments'
                            || normalizedRoleName(activeRole.name) === 'doctor' && page.routePath === '/appointments'
                            ? 'My Appointments'
                            : page.label}</strong>
                          <small>{page.routePath}</small>
                          {activeRole.name.trim().toLowerCase() === 'doctor' && page.routePath === '/invoices' && (
                            <small>Available to doctors for their own appointments only.</small>
                          )}
                        </span>
                      </label>
                    ))}
                  {activeRole.availablePageRoutes.length === 0 && (
                    <p className="tenant-page-access-empty">No current pages are assigned to this role.</p>
                  )}
                </div>
              </section>
            </>
          ) : (
            <div className="empty-state"><h3>No configurable roles found</h3><p>This clinic needs Admin, Receptionist, or Doctor roles.</p></div>
          )}
        </>
      )}
    </div>
  )
}
