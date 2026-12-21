import { useEffect, useRef, useState } from 'react'
import { getAccessProfile, saveAccessProfile, type AccessProfile, type SaveAccessProfile } from '../api'
import { Toast, type ToastTone } from '../components/Toast'
import { LoadingIndicator } from '../components/LoadingIndicator'
import { errorMessage, titleCase } from '../format'

const emptyDraft: SaveAccessProfile = {
  name: '',
  phone: '',
  jobTitle: '',
  qualification: '',
  registrationNumber: '',
}

function draftFromProfile(profile: AccessProfile): SaveAccessProfile {
  return {
    name: profile.name,
    phone: profile.phone ?? '',
    jobTitle: profile.jobTitle ?? '',
    qualification: profile.qualification?.toLocaleUpperCase() ?? '',
    registrationNumber: profile.registrationNumber ?? '',
  }
}

export function ProfileScreen() {
  const [profile, setProfile] = useState<AccessProfile | null>(null)
  const [draft, setDraft] = useState<SaveAccessProfile>(emptyDraft)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const toastId = useRef(0)

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: ++toastId.current, message, tone })
  }

  async function loadProfile() {
    setLoading(true)
    setToast(null)
    try {
      const current = await getAccessProfile()
      setProfile(current)
      setDraft(draftFromProfile(current))
    } catch (loadError) {
      setProfile(null)
      showToast(errorMessage(loadError), 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void loadProfile() }, [])

  function setField<K extends keyof SaveAccessProfile>(field: K, value: string) {
    setDraft((current) => ({ ...current, [field]: value }))
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setToast(null)
    try {
      const saved = await saveAccessProfile({
        ...draft,
        name: titleCase(draft.name.trim()),
        qualification: draft.qualification?.toLocaleUpperCase() ?? '',
      })
      setProfile(saved)
      setDraft(draftFromProfile(saved))
      showToast('Your profile was saved.')
    } catch (saveError) {
      showToast(errorMessage(saveError), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <p className="eyebrow">Account</p>
          <h1>My Profile</h1>
          <p>Manage the personal details attached to your account. Your sign-in email is read-only.</p>
        </div>
      </header>
      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Personal details</h2>
            <p>These details belong to your account.</p>
          </div>
        </div>
        {loading ? (
          <div className="empty-state"><LoadingIndicator label="Loading your profile" centered /></div>
        ) : !profile ? (
          <div className="empty-state">
            <h3>Profile unavailable</h3>
            <p>Your profile could not be loaded. Try again.</p>
            <button type="button" className="secondary-button" onClick={() => void loadProfile()}>Retry</button>
          </div>
        ) : (
          <form className="form-grid two-col account-profile-form" onSubmit={(event) => void save(event)}>
            <label className="span-2">
              Full name
              <input value={draft.name} onChange={(event) => setField('name', event.target.value)} maxLength={200} autoComplete="name" required />
            </label>
            <label className="span-2">
              Sign-in email
              <input value={profile.email} readOnly aria-readonly="true" autoComplete="email" />
            </label>
            {!profile.isPlatformAdmin && (
              <>
                <label>
                  Phone (10 digits)
                  <input type="tel" value={draft.phone ?? ''} onChange={(event) => setField('phone', event.target.value)} maxLength={10} pattern="[0-9]{10}" title="Enter a 10-digit mobile number." autoComplete="tel" />
                </label>
                <label>
                  Job title
                  <input value={draft.jobTitle ?? ''} onChange={(event) => setField('jobTitle', event.target.value)} maxLength={100} />
                </label>
                <label>
                  Qualification
                  <input value={draft.qualification ?? ''} onChange={(event) => setField('qualification', event.target.value.toLocaleUpperCase())} maxLength={200} />
                </label>
                <label>
                  Registration number
                  <input value={draft.registrationNumber ?? ''} onChange={(event) => setField('registrationNumber', event.target.value)} maxLength={50} />
                </label>
              </>
            )}
            <div className="editor-actions span-2">
              <button type="submit" className="primary-button" disabled={saving}>
                {saving ? 'Saving…' : 'Save profile'}
              </button>
            </div>
          </form>
        )}
      </section>
    </>
  )
}
