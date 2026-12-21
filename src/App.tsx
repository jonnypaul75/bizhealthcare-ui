import { FormEvent, lazy, ReactNode, Suspense, useEffect, useState } from 'react'
import { clearSession, getSessionKind, getTheme, hasLiveAccessToken, hasStoredSession, login, logout, onSessionExpired, platformLogin, register, requestPasswordReset, resetPassword, restoreSession, saveTheme, verifyEmail } from './api'
import { errorMessage, titleCase } from './format'
import { LoadingIndicator } from './components/LoadingIndicator'
import { LookupGate } from './components/LookupGate'
import { NavIcon } from './components/NavIcon'
import { applyTheme, setThemePersist } from './theme'
import { appUrl, getAppPathname } from './routing'

const PlatformConsole = lazy(() => import('./PlatformConsole').then((module) => ({ default: module.PlatformConsole })))
const Workspace = lazy(() => import('./Workspace').then((module) => ({ default: module.Workspace })))
const PatientPortal = lazy(() => import('./pages/PatientPortal').then((module) => ({ default: module.PatientPortal })))

type AuthMode = 'login' | 'register' | 'platform' | 'forgot'

const demoTenantId = 'D284ABF4-A523-4E48-9453-B170746BB375'
const demoPassword = 'DemoPass123!'
const demoRoles = [
  { role: 'Admin', email: 'admin@enterprise.clinic', icon: 'shield' },
  { role: 'Receptionist', email: 'reception@enterprise.clinic', icon: 'phone' },
  { role: 'Doctor', email: 'doctor@enterprise.clinic', icon: 'doctor' },
  { role: 'Admin/Doctor', email: 'admin.doctor@enterprise.clinic', icon: 'medicalShield' },
] as const

const authSlides = [PatientArt, VisitArt, ClinicArt, ChartArt, PulseArt]
const authLines = [
  ['Clarity for every ', 'patient.'],
  ['Every visit, kept in ', 'view.'],
  ['A clinic that stays ', 'aligned.'],
  ['Records that follow the ', 'care.'],
  ['Patients who keep ', 'moving.'],
]

export default function App() {
  const isPatientPortalRoute = getAppPathname().replace(/\/+$/, '') === '/patient-portal'
  const resetLinkParams = new URLSearchParams(window.location.hash.slice(1))
  const hasPasswordResetLink = resetLinkParams.has('resetToken')
  const [authenticated, setAuthenticated] = useState(() => !isPatientPortalRoute && !hasPasswordResetLink && hasLiveAccessToken())
  const [restoring, setRestoring] = useState(() => !isPatientPortalRoute && !hasPasswordResetLink && hasStoredSession() && !hasLiveAccessToken())
  const [authMode, setAuthMode] = useState<AuthMode>(hasPasswordResetLink ? 'forgot' : 'login')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [tenantId, setTenantId] = useState(hasPasswordResetLink ? resetLinkParams.get('tenantId') ?? '' : '')
  const [email, setEmail] = useState(hasPasswordResetLink ? resetLinkParams.get('email') ?? '' : '')
  const [password, setPassword] = useState('')
  const [resetToken, setResetToken] = useState(hasPasswordResetLink ? resetLinkParams.get('resetToken') ?? '' : '')
  const [showPassword, setShowPassword] = useState(false)
  const [slide, setSlide] = useState(0)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [awaitingEmailVerification, setAwaitingEmailVerification] = useState(false)
  const [verificationCode, setVerificationCode] = useState('')
  const [notice, setNotice] = useState('')

  async function handleAuth(event: FormEvent) {
    event.preventDefault()
    setLoading(true)
    setError('')

    try {
      if (authMode === 'forgot' && !resetToken) {
        const result = await requestPasswordReset({ tenantId, email })
        setNotice(result.message)
        return
      } else if (authMode === 'forgot') {
        const result = await resetPassword({ tenantId, email, token: resetToken, password })
        setPassword('')
        setResetToken('')
        setAuthMode('login')
        setNotice(result.message)
        return
      } else if (authMode === 'platform') {
        await platformLogin({ email, password })
      } else if (authMode === 'login') {
        await login({ tenantId, email, password })
      } else if (awaitingEmailVerification) {
        await verifyEmail({ tenantId, email, code: verificationCode })
      } else {
        const result = await register({ tenantId, email, password, firstName: titleCase(firstName.trim()), lastName: titleCase(lastName.trim()) })
        setShowPassword(false)
        setAwaitingEmailVerification(true)
        setVerificationCode('')
        setNotice(result.message)
        return
      }
      window.history.replaceState(null, '', appUrl(authMode === 'platform' ? '/platform' : '/'))
      setShowPassword(false)
      setAuthenticated(true)
    } catch (authError) {
      setError(errorMessage(authError))
    } finally {
      setLoading(false)
    }
  }

  function switchMode(mode: AuthMode) {
    setAuthMode(mode)
    if (mode === 'platform') {
      setEmail('superadmin')
      setPassword('')
    }
    setShowPassword(false)
    setError('')
    setNotice('')
    setAwaitingEmailVerification(false)
    setVerificationCode('')
    if (mode !== 'forgot') setResetToken('')
    if (mode === 'forgot') setPassword('')
  }

  async function resendVerificationCode() {
    setLoading(true)
    setError('')
    setNotice('')
    try {
      const result = await register({ tenantId, email, password, firstName: titleCase(firstName.trim()), lastName: titleCase(lastName.trim()) })
      setVerificationCode('')
      setNotice(result.message)
    } catch (resendError) {
      setError(errorMessage(resendError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!hasPasswordResetLink) return
    clearSession()
    window.history.replaceState(null, '', appUrl('/'))
  }, [])

  useEffect(() => {
    if (authenticated || restoring) return
    const id = window.setInterval(() => setSlide((current) => (current + 1) % authSlides.length), 4500)
    return () => window.clearInterval(id)
  }, [authenticated, restoring])

  useEffect(() => onSessionExpired((kind, message) => {
    setAuthMode(kind === 'platform' ? 'platform' : 'login')
    if (kind === 'platform') setEmail('superadmin')
    setPassword('')
    setShowPassword(false)
    setError(message)
    setAuthenticated(false)
    setRestoring(false)
  }), [])

  useEffect(() => {
    if (!restoring) return
    let active = true
    restoreSession().then((ok) => {
      if (!active) return
      setAuthenticated(ok)
      setRestoring(false)
    })
    return () => { active = false }
  }, [restoring])

  useEffect(() => {
    if (!authenticated) {
      setThemePersist(null)
      return
    }
    let active = true
    setThemePersist(async (preference) => {
      await saveTheme(preference)
    })
    getTheme()
      .then((theme) => {
        if (!active) return
        applyTheme({
          mode: theme.mode === 'light' ? 'light' : 'dark',
          accent: theme.accent,
          accent2: theme.accent2,
        }, { persist: false })
      })
      .catch(() => {})
    return () => {
      active = false
      setThemePersist(null)
    }
  }, [authenticated])

  if (isPatientPortalRoute) {
    return (
      <Suspense fallback={<div className="empty-state"><LoadingIndicator label="Loading portal" centered /></div>}>
        <PatientPortal />
      </Suspense>
    )
  }

  async function handleLogout() {
    setThemePersist(null)
    await logout()
    setShowPassword(false)
    setAuthenticated(false)
  }

  const heading = authMode === 'platform'
    ? 'Sign in as platform admin'
    : authMode === 'forgot'
      ? resetToken ? 'Choose a new password' : 'Reset your password'
    : authMode === 'login'
      ? 'Sign in to your workspace'
      : awaitingEmailVerification
        ? 'Verify your email'
        : 'Create your workspace account'
  const copy = authMode === 'platform'
    ? 'Use your platform staff email and password. No tenant ID is required.'
    : authMode === 'forgot'
      ? resetToken
        ? 'Choose a new password to finish resetting your account.'
        : 'Enter your clinic tenant ID and account email. We will email a secure reset link if the account matches.'
    : authMode === 'login'
      ? 'Enter your credentials to continue.'
      : awaitingEmailVerification
        ? 'Confirm your email with the one-time code to finish creating your account.'
        : 'Join your existing Health-Care operations workspace.'

  if (restoring) {
    return (
      <main className="auth-shell">
        <section className="auth-card-wrap"><LoadingIndicator label="Signing you back in" centered /></section>
      </main>
    )
  }

  if (!authenticated) {
    return (
      <main className="auth-shell">
        <section className="auth-brand-panel">
          <div className="brand-lockup"><div className="brand-mark">B</div><span>BizSuite Health-Care</span></div>
          <h1 key={slide}>{authLines[slide][0]}<em>{authLines[slide][1]}</em></h1>
          <AuthSlides slide={slide} />
          <p className="brand-copy">A focused workspace for clinics to manage patients, visits, and the work behind them.</p>
          <div className="brand-stat"><strong>01</strong><span>Secure, tenant-aware workspace</span></div>
          <div className="brand-stat"><strong>02</strong><span>Everything important in one place</span></div>
        </section>
        <section className="auth-card-wrap">
          <form className="auth-card" onSubmit={handleAuth}>
            <div className="mobile-brand"><div className="brand-mark">B</div><span>BIZSUITE Health-Care</span></div>
            <AuthSlides slide={slide} mobile />
            <div className="auth-heading">
              <p className="eyebrow">{authMode === 'platform' ? 'PLATFORM' : authMode === 'forgot' ? 'PASSWORD RESET' : 'WELCOME BACK'}</p>
              <h2>{heading}</h2>
              <p>{copy}</p>
            </div>

            {error && <div className="alert error">{error}</div>}
            {notice && <p className="form-note">{notice}</p>}
            {authMode === 'register' && !awaitingEmailVerification && (
              <div className="form-grid two-col">
                <label>First name<input value={firstName} maxLength={100} onChange={(event) => setFirstName(event.target.value)} required /></label>
                <label>Last name<input value={lastName} maxLength={100} onChange={(event) => setLastName(event.target.value)} required /></label>
              </div>
            )}
            {authMode !== 'platform' && !awaitingEmailVerification && <label>Tenant ID<input value={tenantId} readOnly={Boolean(resetToken)} maxLength={36} onChange={(event) => setTenantId(event.target.value)} placeholder="00000000-0000-0000-0000-000000000000" required /></label>}
            {authMode === 'register' && awaitingEmailVerification ? (
              <>
                <p className="form-note">Enter the 6-digit verification code sent to {email}.</p>
                <label>Verification code<input type="text" value={verificationCode} onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>
              </>
            ) : authMode === 'forgot' && resetToken ? (
              <p className="form-note">This secure reset link expires in 30 minutes and can only be used once.</p>
            ) : (
              <label>{authMode === 'platform' ? 'Email or username' : 'Email address'}<input type={authMode === 'platform' ? 'text' : 'email'} value={email} onChange={(event) => setEmail(event.target.value)} placeholder={authMode === 'platform' ? 'superadmin' : 'you@clinic.com'} autoComplete={authMode === 'platform' ? 'username' : 'email'} maxLength={256} required /></label>
            )}
            {authMode !== 'forgot' || resetToken ? (
              <>
                <label>
                  {authMode === 'forgot' ? 'New password' : 'Password'}
                  <span className="password-wrap">
                    <input type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={authMode === 'register' || authMode === 'forgot' ? 'At least 8 characters' : 'Enter your password'} minLength={authMode === 'register' || authMode === 'forgot' ? 8 : undefined} maxLength={authMode === 'forgot' ? 128 : undefined} autoComplete={authMode === 'register' || authMode === 'forgot' ? 'new-password' : 'current-password'} required />
                    <button className="password-toggle" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>
                      {showPassword ? (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M3 3l18 18" />
                          <path d="M10.6 6.2A10 10 0 0 1 12 6c6 0 10 6 10 6a18 18 0 0 1-3.1 3.7" />
                          <path d="M6.1 6.1C3.6 7.8 2 12 2 12s4 6 10 6a10 10 0 0 0 4.1-.9" />
                          <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </span>
                </label>
                {authMode === 'login' && (
                  <div className="auth-forgot-link">
                    <button type="button" onClick={() => switchMode('forgot')}>Forgot password?</button>
                  </div>
                )}
              </>
            ) : null}
            {authMode === 'forgot' && resetToken && (
              <label>Email address<input value={email} readOnly maxLength={256} required /></label>
            )}
            <button className="primary-button full-width" disabled={loading}>{loading ? <LoadingIndicator label="Submitting" compact /> : <>{authMode === 'forgot' ? resetToken ? 'Reset password' : 'Email reset link' : awaitingEmailVerification ? 'Verify email' : authMode === 'register' ? 'Create account' : 'Sign in'}<span>→</span></>}</button>
            {authMode === 'platform' ? (
              <p className="auth-switch">Clinic workspace? <button type="button" onClick={() => switchMode('login')}>Sign in</button></p>
            ) : authMode === 'forgot' ? (
              <p className="auth-switch"><button type="button" onClick={() => switchMode('login')}>Back to sign in</button></p>
            ) : awaitingEmailVerification ? (
              <p className="auth-switch">
                <button type="button" disabled={loading} onClick={resendVerificationCode}>Resend code</button>
                <span className="auth-divider">·</span>
                <button type="button" onClick={() => { setAwaitingEmailVerification(false); setError(''); setNotice('') }}>Back</button>
              </p>
            ) : (
              <p className="auth-switch">
                {authMode === 'login' ? 'Need an account?' : 'Already have an account?'} <button type="button" onClick={() => switchMode(authMode === 'login' ? 'register' : 'login')}>{authMode === 'login' ? 'Register' : 'Sign in'}</button>
                <span className="auth-divider">·</span>
                <button type="button" onClick={() => switchMode('platform')}>Platform admin</button>
              </p>
            )}
            {authMode === 'login' && (
              <div className="demo-roles">
                <p className="form-note">Try an Enterprise Clinic role. Password is filled for you.</p>
                <div className="demo-role-grid">
                  {demoRoles.map((item) => (
                    <button
                      key={item.email}
                      type="button"
                      className={email === item.email ? 'on' : ''}
                      data-role-icon={item.icon}
                      onClick={() => {
                        setTenantId(demoTenantId)
                        setEmail(item.email)
                        setPassword(demoPassword)
                        setError('')
                      }}
                    >
                      <NavIcon name={item.icon} />
                      {item.role}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>
        </section>
      </main>
    )
  }

  if (getSessionKind() === 'platform') {
    return (
      <Suspense fallback={<div className="empty-state"><LoadingIndicator label="Loading workspace" centered /></div>}>
        <LookupGate><PlatformConsole onLogout={handleLogout} /></LookupGate>
      </Suspense>
    )
  }

  return (
    <Suspense fallback={<div className="empty-state"><LoadingIndicator label="Loading workspace" centered /></div>}>
      <LookupGate><Workspace onLogout={handleLogout} /></LookupGate>
    </Suspense>
  )
}

function AuthSlides({ slide, mobile = false }: { slide: number; mobile?: boolean }) {
  const Art = authSlides[slide]
  return (
    <div className={mobile ? 'auth-show auth-show-mobile' : 'auth-show'}>
      <Art />
      <div className="auth-dots" aria-hidden="true">
        {authSlides.map((_, index) => <i key={index} className={index === slide ? 'on' : ''} />)}
      </div>
    </div>
  )
}

function ArtFrame({ children }: { children: ReactNode }) {
  return (
    <svg className="auth-illustration" viewBox="0 0 280 148" fill="none" aria-hidden="true">
      <circle cx="42" cy="34" r="26" fill="#6d5efc" opacity=".28" />
      <circle cx="42" cy="34" r="14" fill="#6d5efc" />
      <circle cx="242" cy="112" r="22" fill="#c026d3" opacity=".28" />
      <circle cx="242" cy="112" r="12" fill="#c026d3" />
      {children}
    </svg>
  )
}

function PatientArt() {
  return (
    <ArtFrame>
      <rect x="78" y="46" width="132" height="78" rx="16" fill="#f4f7fb" />
      <circle cx="112" cy="74" r="12" fill="#6d5efc" />
      <path d="M96 108c2-14 10-20 16-20s14 6 16 20" fill="#6d5efc" />
      <path d="M154 70h36M154 82h28M154 94h18" stroke="#d5dbe8" strokeWidth="4" strokeLinecap="round" />
      <path d="M178 58c0-5 3.4-8 7-8 2.4 0 4.2 1.4 5 3.2.8-1.8 2.6-3.2 5-3.2 3.6 0 7 3 7 8 0 7-12 14-12 14s-12-7-12-14z" fill="#e11d48" />
    </ArtFrame>
  )
}

function VisitArt() {
  return (
    <ArtFrame>
      <rect x="86" y="40" width="118" height="86" rx="14" fill="#f4f7fb" />
      <path d="M86 54h118v-6a14 14 0 0 0-14-14H100a14 14 0 0 0-14 14v6z" fill="#6d5efc" />
      <rect x="108" y="28" width="8" height="14" rx="3" fill="#e7c27a" />
      <rect x="174" y="28" width="8" height="14" rx="3" fill="#e7c27a" />
      {[0, 1, 2, 3, 4].map((column) => [0, 1, 2].map((row) => (
        <rect key={`${column}-${row}`} x={100 + column * 18} y={66 + row * 16} width="12" height="10" rx="3" fill={column === 2 && row === 1 ? '#e11d48' : '#e6ebf5'} />
      )))}
    </ArtFrame>
  )
}

function ClinicArt() {
  return (
    <ArtFrame>
      <path d="M92 116V70l48-26 48 26v46H92z" fill="#f4f7fb" />
      <path d="M76 74l64-34 64 34" stroke="#6d5efc" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="124" y="84" width="32" height="32" rx="6" fill="#6d5efc" />
      <path d="M140 92v16M132 100h16" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
    </ArtFrame>
  )
}

function ChartArt() {
  return (
    <ArtFrame>
      <rect x="104" y="58" width="108" height="70" rx="12" fill="#efe8ff" transform="rotate(-8 158 93)" />
      <rect x="96" y="52" width="108" height="70" rx="12" fill="#f4f7fb" />
      <rect x="108" y="40" width="36" height="16" rx="5" fill="#6d5efc" />
      <path d="M112 78h28l8-12 10 22 8-14h22" stroke="#e11d48" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M112 102h64" stroke="#d5dbe8" strokeWidth="4" strokeLinecap="round" />
    </ArtFrame>
  )
}

function PulseArt() {
  return (
    <ArtFrame>
      <path d="M64 92h36l10-28 16 48 12-32 10 12h58" stroke="#f4f7fb" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M64 92h36l10-28 16 48 12-32 10 12h58" stroke="#e11d48" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="196" cy="68" r="8" fill="#e7c27a" />
    </ArtFrame>
  )
}
