import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AccessCatalog, getAccess, saveRoleAccess } from '../../api'
import { errorMessage, initials } from '../../format'
import { SearchIcon } from '../../components/SearchIcon'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { Toast, type ToastTone } from '../../components/Toast'
import '../../styles/pages/roles.css'

function roleBadgeTone(name: string | null | undefined) {
  const tone = name?.trim().toLocaleLowerCase()
  if (tone === 'admin/doctor') return 'admin'
  return tone === 'admin' || tone === 'doctor' || tone === 'receptionist' ? tone : 'unassigned'
}

function isDoctorRole(name: string) {
  const normalized = name.replace(/[^a-z0-9]/gi, '').toLocaleLowerCase()
  return normalized === 'doctor' || normalized === 'admindoctor'
}

export function RolesScreen() {
  const [catalog, setCatalog] = useState<AccessCatalog | null>(null)
  const [selectedId, setSelectedId] = useState(0)
  const [userIds, setUserIds] = useState<number[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [confirmSave, setConfirmSave] = useState(false)
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const toastId = useRef(0)

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: ++toastId.current, message, tone })
  }

  function applyCatalog(next: AccessCatalog, roleId = selectedId) {
    setCatalog(next)
    const role = next.roles.find((item) => item.roleId === roleId) ?? next.roles[0]
    setSelectedId(role?.roleId ?? 0)
    setUserIds(role?.userIds ?? [])
  }

  useEffect(() => {
    let active = true
    getAccess()
      .then((next) => {
        if (active) applyCatalog(next, next.roles.find((role) => role.name === 'Admin')?.roleId ?? 0)
      })
      .catch((loadError: unknown) => { if (active) showToast(errorMessage(loadError), 'error') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const selected = catalog?.roles.find((role) => role.roleId === selectedId)
  const assignedRoleByUser = useMemo(() => {
    const assignments = new Map<number, AccessCatalog['roles'][number]>()
    for (const role of catalog?.roles ?? []) {
      for (const userId of role.userIds) assignments.set(userId, role)
    }
    return assignments
  }, [catalog])

  const searchQuery = query.trim().toLocaleLowerCase()
  const filteredUsers = (catalog?.users ?? [])
    .filter((user) => {
      const roleName = assignedRoleByUser.get(user.userId)?.name ?? 'unassigned'
      const searchText = `${user.name} ${user.email} ${user.phone ?? ''} ${roleName}`.toLocaleLowerCase()
      return searchText.includes(searchQuery)
    })
    .sort((left, right) => {
      const leftAssigned = userIds.includes(left.userId)
      const rightAssigned = userIds.includes(right.userId)
      if (leftAssigned !== rightAssigned) return leftAssigned ? -1 : 1

      const leftName = left.name.trim() || left.email
      const rightName = right.name.trim() || right.email
      return leftName.localeCompare(rightName, undefined, { sensitivity: 'base' })
        || left.email.localeCompare(right.email, undefined, { sensitivity: 'base' })
    })

  function choose(roleId: number) {
    const role = catalog?.roles.find((item) => item.roleId === roleId)
    setSelectedId(roleId)
    setUserIds(role?.userIds ?? [])
  }

  function toggleUser(userId: number) {
    setUserIds((current) => current.includes(userId)
      ? current.filter((id) => id !== userId)
      : [...current, userId])
  }

  async function save() {
    if (!selected) return
    const roleName = selected.name
    const roleId = selectedId
    setSaving(true)
    setToast(null)
    try {
      await saveRoleAccess(selectedId, {
        permissionIds: selected.permissionIds,
        userIds,
      })
      setConfirmSave(false)
      try {
        const next = await getAccess()
        applyCatalog(next, roleId)
        showToast(`${roleName} assignments saved.`)
      } catch (refreshError) {
        showToast(`Assignments were saved, but the list could not be refreshed: ${errorMessage(refreshError)}`, 'error')
      }
    } catch (saveError) {
      setConfirmSave(false)
      showToast(errorMessage(saveError), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <header className="page-head role-page-head">
        <div>
          <p className="eyebrow">ADMINISTRATION</p>
          <h1>Assign roles</h1>
          <p>Choose a role and select the people who should have it.</p>
        </div>
        {!loading && <span className="count-pill">{catalog?.users.length ?? 0} team members</span>}
      </header>

      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      {loading ? <div className="empty-state"><LoadingIndicator label="Loading roles" centered /></div> : !catalog?.roles.length ? (
        <div className="empty-state"><h3>No roles available</h3><p>Ask your administrator to configure clinic roles.</p></div>
      ) : (
        <section className="panel role-assignment-panel">
          <div className="role-choice-list" aria-label="Choose a role">
            {catalog.roles.map((role) => (
              <button
                className={`role-choice${role.roleId === selectedId ? ' selected' : ''}`}
                data-role-tone={roleBadgeTone(role.name)}
                type="button"
                key={role.roleId}
                aria-pressed={role.roleId === selectedId}
                onClick={() => choose(role.roleId)}
              >
                <span>{role.name}</span>
                <span className="role-choice-count">{role.userIds.length}</span>
              </button>
            ))}
          </div>

          {selected && (
            <div className="role-roster">
              <div className="role-roster-heading">
                <div>
                  <h2>{selected.name}</h2>
                  <p>Select the team members who should have this role.</p>
                </div>
                <div className="role-roster-actions">
                  <span className="count-pill">{userIds.length} assigned</span>
                  <button className="primary-button" type="button" disabled={saving} onClick={() => setConfirmSave(true)}>
                    Save assignments
                  </button>
                </div>
              </div>

              <label className="search role-user-search">
                <SearchIcon />
                <input
                  type="search"
                  value={query}
                  placeholder="Search by name, email, or role"
                  aria-label="Search users"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>

              <p className="role-assignment-hint">
                Assigned members appear first alphabetically. Each person can have one role; saving moves selected people from their current role.
                {isDoctorRole(selected.name) && ' Saving this role also adds selected members to the Doctors roster for appointment assignment.'}
              </p>

              {catalog.users.length === 0 ? (
                <div className="role-empty-state">No users have registered for this clinic yet.</div>
              ) : filteredUsers.length === 0 ? (
                <div className="role-empty-state">No team members match “{query}”.</div>
              ) : (
                <div className="role-user-list">
                  {filteredUsers.map((user) => {
                    const currentRole = assignedRoleByUser.get(user.userId)
                    const checked = userIds.includes(user.userId)
                    const displayName = user.name.trim() || user.email
                    return (
                      <label className={`role-user-row${checked ? ' selected' : ''}`} key={user.userId}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleUser(user.userId)}
                          aria-label={`${checked ? 'Remove' : 'Assign'} ${displayName} ${checked ? 'from' : 'to'} ${selected.name}`}
                        />
                        <span className="role-user-avatar" aria-hidden="true">{initials(displayName)}</span>
                        <span className="role-user-details">
                          <strong>{displayName}</strong>
                          <span className="role-user-contact">
                            <span>{user.email}</span>
                            {user.phone?.trim() && <span>{user.phone.trim()}</span>}
                          </span>
                        </span>
                        <span
                          className={`role-user-current${currentRole?.roleId === selectedId ? ' is-current' : ''}`}
                          data-role-tone={roleBadgeTone(currentRole?.name)}
                        >
                          {currentRole?.name ?? 'Unassigned'}
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}

              <div className="role-roster-footer">
                <span>Showing {filteredUsers.length} of {catalog.users.length} team members</span>
                <span>{userIds.length} {userIds.length === 1 ? 'person' : 'people'} selected</span>
              </div>
            </div>
          )}
        </section>
      )}
      {confirmSave && selected && createPortal(
        <div className="modal-backdrop">
          <div
            className="modal confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="role-save-title"
            aria-describedby="role-save-copy"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">Please confirm</p>
                <h2 id="role-save-title">Save {selected.name} assignments?</h2>
              </div>
            </div>
            <p className="form-note" id="role-save-copy">
              This will assign {userIds.length} {userIds.length === 1 ? 'person' : 'people'} to {selected.name}.
              Selected people will move from any other role; unchecked people in this role will be unassigned.
            </p>
            <div className="modal-actions">
              <button type="button" className="secondary-button" disabled={saving} onClick={() => setConfirmSave(false)}>
                Cancel
              </button>
              <button type="button" className="primary-button" disabled={saving} onClick={() => void save()}>
                {saving ? 'Saving…' : 'Confirm save'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
