import { FormEvent, useEffect, useState } from 'react'
import { API_URL } from '../api'
import { LoadingIndicator } from '../components/LoadingIndicator'
import { errorMessage, formatDateOfBirth } from '../format'
import '../styles/pages/patient-portal.css'
import '../styles/pages/invoice-queue.css'

type PortalMode = 'login' | 'request-otp' | 'verify-otp' | 'set-password' | 'records'

type PortalRecords = {
  clinic?: {
    name: string
    logoUrl: string | null
    branchName: string | null
    address: string
    contact: string
    registrations: string
  }
  patientName: string
  patientNumber: string
  dateOfBirth: string | null
  approximateAgeYears: number | null
  sex: number
  phone: string | null
  email: string | null
  bloodGroup: string | null
  allergies: string | null
  chronicConditions: string | null
  appointments: {
    appointmentId: number
    appointmentNumber: string
    startAt: string
    endAt: string | null
    status: number
    patientName: string
    patientNumber: string
    dateOfBirth: string | null
    approximateAgeYears: number | null
    sex: number
    phone: string | null
    email: string | null
    doctorName: string | null
    doctorSpecialty: string | null
    departmentName: string | null
  }[]
  prescriptions: {
    appointmentId: number | null
    consultationId: number
    pdfFiles: string[]
  }[]
  invoices: {
    invoiceId: number
    invoiceNumber: string
    appointmentId: number | null
    issueDate: string
    dueDate: string | null
    currencyCode: string
    subtotal: number
    discountAmount: number
    totalAmount: number
    taxAmount: number
    amountPaid: number
    balanceDue: number
    status: number
    notes: string | null
    lines: { invoiceLineId: number; description: string; quantity: number; unitPrice: number; lineTotal: number; taxRate: number }[]
  }[]
  payments: {
    paymentId: number
    paymentDate: string
    amount: number
    currencyCode: string
    method: number
    isRefund: boolean
    reference: string | null
    appointmentIds: number[]
  }[]
  consultationNotes: {
    appointmentId: number | null
    consultationId: number
    consultationNumber: string
    startAt: string
    notes: string
  }[]
}

type PortalTokenResponse = {
  accessToken: string
  expiresAt: string
}

class PortalRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = 'PortalRequestError'
  }
}

function portalSessionKey(tenantId: string, value: 'token' | 'expires-at') {
  return `bizsuite.patient-portal.${tenantId.trim().toLowerCase()}.${value}`
}

function clearPortalSession(tenantId: string) {
  if (!tenantId.trim()) return
  sessionStorage.removeItem(portalSessionKey(tenantId, 'token'))
  sessionStorage.removeItem(portalSessionKey(tenantId, 'expires-at'))
}

function readPortalSession(tenantId: string) {
  if (!tenantId.trim()) return ''
  const tokenKey = portalSessionKey(tenantId, 'token')
  const expiryKey = portalSessionKey(tenantId, 'expires-at')
  const token = sessionStorage.getItem(tokenKey) ?? ''
  const expiresAt = Number(sessionStorage.getItem(expiryKey))
  if (!token || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    clearPortalSession(tenantId)
    return ''
  }
  return token
}

function savePortalSession(tenantId: string, response: PortalTokenResponse) {
  const expiresAt = Date.parse(response.expiresAt)
  if (!response.accessToken || !Number.isFinite(expiresAt) || expiresAt <= Date.now())
    throw new Error('The portal returned an invalid sign-in session.')
  sessionStorage.setItem(portalSessionKey(tenantId, 'expires-at'), String(expiresAt))
  sessionStorage.setItem(portalSessionKey(tenantId, 'token'), response.accessToken)
}

async function portalRequest<T>(
  path: string,
  body?: unknown,
  accessToken?: string,
): Promise<T> {
  const headers = new Headers()
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  const response = await fetch(`${API_URL}/api/patient-portal${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const responseText = await response.text()
  let result: unknown
  if (responseText) {
    try {
      result = JSON.parse(responseText)
    } catch {
      result = responseText
    }
  }
  if (!response.ok) {
    const bodyMessage = typeof result === 'string'
      ? result
      : result && typeof result === 'object'
        ? ('message' in result && typeof result.message === 'string' ? result.message : 'detail' in result && typeof result.detail === 'string' ? result.detail : '')
        : ''
    throw new PortalRequestError(response.status, bodyMessage || `Request failed (${response.status}).`)
  }
  return result as T
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

async function fetchAttachment(
  key: string,
  path: string,
  accessToken: string,
  urls: Record<string, string>,
  isActive: () => boolean,
) {
  const response = await fetch(`${API_URL}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) return
  const blob = await response.blob()
  if (isActive()) urls[key] = URL.createObjectURL(blob)
}

function formatAppointmentTime(startAt: string, endAt: string | null) {
  const start = new Date(startAt)
  if (Number.isNaN(start.getTime())) return startAt
  const formatTime = (date: Date) => date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
  if (!endAt) return formatTime(start)
  const end = new Date(endAt)
  return Number.isNaN(end.getTime())
    ? formatTime(start)
    : `${formatTime(start)} – ${formatTime(end)}`
}

function appointmentStatusLabel(status: number) {
  return ({
    1: 'Scheduled',
    2: 'Confirmed',
    3: 'In progress',
    4: 'Completed',
    5: 'No show',
    6: 'Cancelled',
    7: 'Rescheduled',
  } as Record<number, string>)[status] ?? 'Unknown'
}

function paymentMethodLabel(method: number) {
  return ({
    1: 'Cash',
    2: 'Card',
    3: 'Bank transfer',
    4: 'UPI',
    5: 'Cheque',
    6: 'Insurance',
    7: 'Other',
  } as Record<number, string>)[method] ?? 'Unknown'
}

function formatMoney(value: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value)
}

function patientSexLabel(sex: number) {
  return ({
    1: 'Male',
    2: 'Female',
    3: 'Other',
  } as Record<number, string>)[sex] ?? 'Not specified'
}

function normalizePortalRecords(result: PortalRecords): PortalRecords {
  return {
    ...result,
    appointments: [...(result.appointments ?? [])].sort((left, right) =>
      (Date.parse(right.startAt) || 0) - (Date.parse(left.startAt) || 0),
    ),
    prescriptions: result.prescriptions ?? [],
    invoices: result.invoices ?? [],
    payments: result.payments ?? [],
    consultationNotes: result.consultationNotes ?? [],
  }
}

type PortalInvoice = PortalRecords['invoices'][number]

function invoicePaymentStatus(invoice: PortalInvoice) {
  if (invoice.status === 6) return { label: 'Void', tone: 'void' }
  if (invoice.status === 5 && invoice.balanceDue > 0) return { label: 'Overdue', tone: 'overdue' }
  if (invoice.status === 4 || invoice.balanceDue <= 0) return { label: 'Paid', tone: 'paid' }
  if (invoice.status === 3 || invoice.amountPaid > 0) return { label: 'Partially paid', tone: 'partial' }
  if (invoice.status === 1) return { label: 'Draft', tone: 'draft' }
  return { label: 'Payment due', tone: 'due' }
}

export function PatientPortal() {
  const [initialPortalState] = useState(() => {
    const tenantId = new URLSearchParams(window.location.search).get('tenantId') ?? ''
    return { tenantId, accessToken: readPortalSession(tenantId) }
  })
  const [tenantId, setTenantId] = useState(initialPortalState.tenantId)
  const [mode, setMode] = useState<PortalMode>(initialPortalState.accessToken ? 'records' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [code, setCode] = useState('')
  const [setupToken, setSetupToken] = useState('')
  const [accessToken, setAccessToken] = useState(initialPortalState.accessToken)
  const [records, setRecords] = useState<PortalRecords | null>(null)
  const [attachmentUrls, setAttachmentUrls] = useState<Record<string, string>>({})
  const [attachmentsLoaded, setAttachmentsLoaded] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [invoiceDownloadingId, setInvoiceDownloadingId] = useState<number | null>(null)
  const [invoiceDownloadError, setInvoiceDownloadError] = useState<{ invoiceId: number; message: string } | null>(null)

  useEffect(() => {
    if (mode !== 'records' || !accessToken) return
    let active = true
    setBusy(true)
    portalRequest<PortalRecords>('/records', undefined, accessToken)
      .then((result) => {
        if (active) setRecords(normalizePortalRecords(result))
      })
      .catch((cause: unknown) => {
        if (!active) return
        setError(errorMessage(cause))
        if (cause instanceof PortalRequestError && (cause.status === 401 || cause.status === 403)) {
          clearPortalSession(tenantId)
          setAccessToken('')
          setMode('login')
        }
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => { active = false }
  }, [accessToken, mode, tenantId])

  useEffect(() => {
    if (!records || !accessToken) return
    let active = true
    const urls: Record<string, string> = {}
    setAttachmentsLoaded(false)
    setAttachmentUrls({})
    const requests: Promise<void>[] = []

    for (const appointment of records.appointments) {
      const prescription = records.prescriptions.find((item) =>
        item.appointmentId === appointment.appointmentId)
      if (!prescription) continue
      for (const fileName of prescription.pdfFiles ?? []) {
        const key = `pdf:${appointment.appointmentId}:${fileName}`
        requests.push(fetchAttachment(key,
          `/api/patient-portal/appointments/${appointment.appointmentId}/prescription-pdf/${encodeURIComponent(fileName)}`,
          accessToken,
          urls,
          () => active))
      }
    }

    void Promise.all(requests).then(() => {
      if (active) {
        setAttachmentUrls((current) => ({ ...current, ...urls }))
        setAttachmentsLoaded(true)
      }
    })

    return () => {
      active = false
      Object.values(urls).forEach((url) => URL.revokeObjectURL(url))
    }
  }, [accessToken, records])

  function updateTenantId(value: string) {
    setTenantId(value)
    const url = new URL(window.location.href)
    if (value.trim()) url.searchParams.set('tenantId', value.trim())
    else url.searchParams.delete('tenantId')
    window.history.replaceState(null, '', `${url.pathname}${url.search}`)
  }

  async function downloadInvoicePdf(invoice: PortalInvoice) {
    setInvoiceDownloadingId(invoice.invoiceId)
    setInvoiceDownloadError(null)
    try {
      const response = await fetch(`${API_URL}/api/patient-portal/invoices/${invoice.invoiceId}/pdf`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      if (!response.ok) {
        const message = response.status === 404
          ? 'The saved invoice PDF is not available yet. Ask your clinic to open and save it from the invoice list.'
          : await response.text() || `Invoice download failed (${response.status}).`
        throw new Error(message)
      }

      const pdf = await response.blob()
      if (pdf.size === 0) throw new Error('The saved invoice PDF is empty.')

      const safeInvoiceNumber = invoice.invoiceNumber
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
        .trim()
        .replace(/\.pdf$/i, '') || `invoice-${invoice.invoiceId}`
      const url = URL.createObjectURL(pdf)
      const link = document.createElement('a')
      link.href = url
      link.download = `${safeInvoiceNumber}.pdf`
      link.style.display = 'none'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setInvoiceDownloadError({
        invoiceId: invoice.invoiceId,
        message: `Could not download the invoice PDF: ${errorMessage(cause)}`,
      })
    } finally {
      setInvoiceDownloadingId(null)
    }
  }

  async function sendOtp() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await portalRequest<{ message: string }>('/request-otp', { tenantId, email })
      setNotice(result.message)
      setMode('verify-otp')
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  async function requestOtp(event: FormEvent) {
    event.preventDefault()
    await sendOtp()
  }

  async function verifyOtp(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await portalRequest<{ setupToken: string }>('/verify-otp', { tenantId, email, code })
      setSetupToken(result.setupToken)
      setPassword('')
      setConfirmPassword('')
      setMode('set-password')
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  async function setPatientPassword(event: FormEvent) {
    event.preventDefault()
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await portalRequest<PortalTokenResponse>(
        '/set-password',
        { password },
        setupToken,
      )
      savePortalSession(tenantId, result)
      setAccessToken(result.accessToken)
      setMode('records')
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  async function login(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await portalRequest<PortalTokenResponse>('/login', { tenantId, email, password })
      savePortalSession(tenantId, result)
      setAccessToken(result.accessToken)
      setMode('records')
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  function signOut() {
    clearPortalSession(tenantId)
    setAccessToken('')
    setSetupToken('')
    setRecords(null)
    setPassword('')
    setConfirmPassword('')
    setCode('')
    setNotice('')
    setError('')
    setMode('login')
  }

  const hasTenant = tenantId.trim().length > 0

  return (
    <main className="patient-portal-shell">
      <header className="patient-portal-header">
        <a className="patient-portal-brand" href="/patient-portal" onClick={(event) => {
          event.preventDefault()
          signOut()
        }}>
          <span className="patient-portal-mark" aria-hidden="true">+</span>
          <span>Patient Portal</span>
        </a>
        {mode === 'records' && <button className="secondary-button" type="button" onClick={signOut}>Sign out</button>}
      </header>

      <div className="patient-portal-content">
        {mode === 'records' ? (
          <>
            <section className="patient-portal-welcome">
              <p className="eyebrow">YOUR HEALTH RECORDS</p>
              {records && (
                <div className="patient-portal-profile">
                  <div className="patient-portal-profile-header">
                    <div className="patient-portal-avatar">{records.patientName.trim().charAt(0).toUpperCase()}</div>
                    <div>
                      <h1>{records.patientName}</h1>
                      <span>#{records.patientNumber} · {patientSexLabel(records.sex)}</span>
                    </div>
                    <div className="patient-portal-profile-counts">
                      <div><strong>{records.appointments.length}</strong><span>TOTAL VISITS</span></div>
                      <div><strong>{records.appointments.filter((item) => item.status === 7).length}</strong><span>FOLLOW-UPS</span></div>
                    </div>
                  </div>
                  <div className="patient-portal-overview">
                    <div className="patient-portal-overview-card">
                      <h3>Basic information</h3>
                      <dl>
                        <div><dt>Full name</dt><dd>{records.patientName}</dd></div>
                        <div><dt>Gender</dt><dd>{patientSexLabel(records.sex)}</dd></div>
                        <div><dt>Date of birth</dt><dd>{records.dateOfBirth ? formatDateOfBirth(records.dateOfBirth) : records.approximateAgeYears != null ? `${records.approximateAgeYears} years` : 'Not specified'}</dd></div>
                        <div><dt>Blood group</dt><dd>{records.bloodGroup || 'Not specified'}</dd></div>
                      </dl>
                    </div>
                    <div className="patient-portal-overview-card">
                      <h3>Contact details</h3>
                      <dl>
                        <div><dt>Phone number</dt><dd>{records.phone || 'Not specified'}</dd></div>
                        <div><dt>Email address</dt><dd>{records.email || 'Not specified'}</dd></div>
                      </dl>
                    </div>
                    <div className="patient-portal-overview-card">
                      <h3>Medical overview</h3>
                      <dl>
                        <div><dt>Allergies</dt><dd>{records.allergies || 'None reported'}</dd></div>
                        <div><dt>Chronic conditions</dt><dd>{records.chronicConditions || 'None reported'}</dd></div>
                      </dl>
                    </div>
                  </div>
                </div>
              )}
              {!records && <h1><LoadingIndicator label="Loading your records" /></h1>}
            </section>
            {error && <div className="alert error" role="alert">{error}</div>}
            {busy || !records ? <div className="patient-portal-empty"><LoadingIndicator label="Loading your records" /></div> : (
              <div className="patient-portal-sections">
                <section className="patient-portal-card">
                  <h2>Appointments</h2>
                  {!records.appointments?.length ? <p className="patient-portal-empty">No appointments found.</p> : records.appointments.map((item) => {
                    const appointmentPrescriptions = records.prescriptions.filter((prescription) =>
                      prescription.appointmentId === item.appointmentId)
                    const appointmentInvoices = records.invoices.filter((invoice) =>
                      invoice.appointmentId === item.appointmentId)
                    const appointmentPayments = records.payments.filter((payment) =>
                      payment.appointmentIds?.includes(item.appointmentId))

                    return (
                      <details className="patient-portal-appointment" key={item.appointmentId} open>
                        <summary className="patient-portal-appointment-summary">
                          <span className="patient-portal-appointment-title">
                            <strong>{item.appointmentNumber}</strong>
                            <small>{item.doctorName || 'Doctor not assigned'}</small>
                          </span>
                          <span className="patient-portal-appointment-summary-meta">
                            <time>{formatAppointmentTime(item.startAt, item.endAt)}</time>
                            <span className={`patient-portal-status${item.status === 4 ? ' is-complete' : ''}`}>
                              {appointmentStatusLabel(item.status)}
                            </span>
                          </span>
                        </summary>
                        <div className="patient-portal-appointment-body">
                          {appointmentPrescriptions.map((prescription) => (
                            <div className="patient-portal-appointment-details" key={`prescription-${prescription.consultationId}`}>
                              <section className="patient-portal-asset-section patient-portal-pdf-section">
                                <header className="patient-portal-asset-heading">
                                  <span className="patient-portal-asset-icon patient-portal-pdf-icon" aria-hidden="true">PDF</span>
                                  <div>
                                    <h3>Prescription PDFs</h3>
                                    <p>Download your prescription documents</p>
                                  </div>
                                  <span className="patient-portal-asset-count">{prescription.pdfFiles?.length ?? 0}</span>
                                </header>
                                {prescription.pdfFiles?.length ? (
                                  <div className="patient-portal-pdf-grid">
                                    {prescription.pdfFiles.map((fileName) => {
                                      const key = `pdf:${item.appointmentId}:${fileName}`
                                      const url = attachmentUrls[key]
                                      const language = fileName.replace('prescription-', '').replace('.pdf', '')
                                      const label = language.charAt(0).toUpperCase() + language.slice(1)
                                      return (
                                        <a
                                          className={`patient-portal-pdf-card${url ? '' : ' is-pending'}`}
                                          key={fileName}
                                          href={url ?? undefined}
                                          download={fileName}
                                          aria-disabled={!url}
                                          aria-label={`Download ${label} prescription PDF`}
                                        >
                                          <span className="patient-portal-file-icon" aria-hidden="true">PDF</span>
                                          <span className="patient-portal-pdf-copy">
                                            <strong>{label}</strong>
                                            <small>{url ? 'Ready to download' : attachmentsLoaded ? 'File unavailable' : 'Preparing file…'}</small>
                                          </span>
                                          <span className="patient-portal-pdf-action">{url ? 'Download' : 'Wait'}</span>
                                        </a>
                                      )
                                    })}
                                  </div>
                                ) : (
                                  <p className="patient-portal-asset-empty">No prescription PDFs are available for this appointment yet.</p>
                                )}
                              </section>

                            </div>
                          ))}

                          <div className="patient-portal-billing-grid">
                            <section className="patient-portal-billing-card">
                              <header className="patient-portal-billing-heading">
                                <h3>Invoices</h3>
                                <span>{appointmentInvoices.length}</span>
                              </header>
                              {!appointmentInvoices.length ? (
                                <p className="patient-portal-asset-empty">No invoices found.</p>
                              ) : appointmentInvoices.map((invoice) => {
                                const paymentStatus = invoicePaymentStatus(invoice)
                                return (
                                <article className="patient-portal-billing-item" key={invoice.invoiceId}>
                                  <div className="patient-portal-invoice-status-row">
                                    <span className={`patient-portal-invoice-status is-${paymentStatus.tone}`} role="status">
                                      {paymentStatus.label}
                                    </span>
                                  </div>
                                  <div className="patient-portal-billing-item-heading">
                                    <strong>{invoice.invoiceNumber}</strong>
                                    <time>{formatDate(invoice.issueDate)}</time>
                                  </div>
                                  {invoice.taxAmount > 0 && (
                                    <div className="patient-portal-line">
                                      <span>GST</span>
                                      <span>{formatMoney(invoice.taxAmount, invoice.currencyCode)}</span>
                                    </div>
                                  )}
                                  <div className="patient-portal-line"><strong>Total</strong><strong>{formatMoney(invoice.totalAmount, invoice.currencyCode)}</strong></div>
                                  <div className="patient-portal-line"><span>Paid</span><span>{formatMoney(invoice.amountPaid, invoice.currencyCode)}</span></div>
                                  <div className={`patient-portal-line patient-portal-invoice-balance is-${paymentStatus.tone}`}><span>Balance due</span><strong>{formatMoney(invoice.balanceDue, invoice.currencyCode)}</strong></div>
                                  <button
                                    type="button"
                                    className="patient-portal-pdf-card patient-portal-invoice-download"
                                    disabled={invoiceDownloadingId !== null}
                                    onClick={() => void downloadInvoicePdf(invoice)}
                                    aria-label={`Download invoice ${invoice.invoiceNumber} as PDF`}
                                  >
                                    <span className="patient-portal-file-icon" aria-hidden="true">PDF</span>
                                    <span className="patient-portal-pdf-copy">
                                      <strong>Invoice PDF</strong>
                                      <small>{invoiceDownloadingId === invoice.invoiceId ? <LoadingIndicator label="Loading saved invoice" compact /> : 'Download saved invoice'}</small>
                                    </span>
                                    <span className="patient-portal-pdf-action">
                                      {invoiceDownloadingId === invoice.invoiceId ? <LoadingIndicator label="Downloading invoice" compact /> : 'Download'}
                                    </span>
                                  </button>
                                  {invoiceDownloadError?.invoiceId === invoice.invoiceId && (
                                    <p className="patient-portal-invoice-download-error" role="alert">{invoiceDownloadError.message}</p>
                                  )}
                                </article>
                                )
                              })}
                            </section>

                            <section className="patient-portal-billing-card">
                              <header className="patient-portal-billing-heading">
                                <h3>Payment receipts</h3>
                                <span>{appointmentPayments.length}</span>
                              </header>
                              {!appointmentPayments.length ? (
                                <p className="patient-portal-asset-empty">No payments found.</p>
                              ) : appointmentPayments.map((payment) => (
                                <article className="patient-portal-billing-item" key={payment.paymentId}>
                                  <div className="patient-portal-billing-item-heading">
                                    <strong>{payment.isRefund ? 'Refund' : 'Payment'}{payment.reference ? ` · ${payment.reference}` : ''}</strong>
                                    <time>{formatDate(payment.paymentDate)}</time>
                                  </div>
                                  <div className="patient-portal-line">
                                    <span>{payment.isRefund ? 'Refund amount' : 'Amount'}</span>
                                    <strong>{formatMoney(payment.amount, payment.currencyCode)}</strong>
                                  </div>
                                  <div className="patient-portal-line">
                                    <span>Payment mode</span>
                                    <strong>{paymentMethodLabel(payment.method)}</strong>
                                  </div>
                                </article>
                              ))}
                            </section>
                          </div>
                        </div>
                      </details>
                    )
                  })}
                </section>

              </div>
            )}
          </>
        ) : (
          <section className="patient-portal-auth-card">
            <p className="eyebrow">SECURE CLINIC ACCESS</p>
            <h1>{mode === 'request-otp' ? 'First-time access' : mode === 'verify-otp' ? 'Verify your email' : mode === 'set-password' ? 'Set your password' : 'Sign in to your patient portal'}</h1>
            <p className="patient-portal-auth-copy">
              {mode === 'request-otp' && 'We’ll send a one-time code to the email address already registered with your clinic.'}
              {mode === 'verify-otp' && 'Enter the six-digit verification code sent to your registered email.'}
              {mode === 'set-password' && 'Choose a password with at least 8 characters. Use it with your email the next time you sign in.'}
              {mode === 'login' && 'View your appointments, prescriptions, invoices, payment receipts, and shared consultation notes.'}
            </p>
            {error && <div className="alert error" role="alert">{error}</div>}
            {notice && <div className="alert success" role="status">{notice}</div>}

            {!hasTenant && (
              <label>Clinic ID
                <input value={tenantId} maxLength={36} onChange={(event) => updateTenantId(event.target.value)} placeholder="Enter the clinic ID from your portal link" required />
              </label>
            )}
            {mode === 'login' && (
              <form onSubmit={login}>
                <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={256} /></label>
                <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
                <button className="primary-button full-width" type="submit" disabled={busy || !hasTenant}>{busy ? 'Signing in…' : 'Sign in'}</button>
                <button className="patient-portal-link" type="button" onClick={() => { setError(''); setNotice(''); setMode('request-otp') }}>First time? Verify your email</button>
              </form>
            )}
            {mode === 'request-otp' && (
              <form onSubmit={requestOtp}>
                <label>Email address<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={256} /></label>
                <button className="primary-button full-width" type="submit" disabled={busy || !hasTenant}>{busy ? 'Sending code…' : 'Send verification code'}</button>
                <button className="patient-portal-link" type="button" onClick={() => { setError(''); setNotice(''); setMode('login') }}>Back to sign in</button>
              </form>
            )}
            {mode === 'verify-otp' && (
              <form onSubmit={verifyOtp}>
                <label>Six-digit code<input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>
                <button className="primary-button full-width" type="submit" disabled={busy || code.length !== 6}>{busy ? 'Verifying…' : 'Verify code'}</button>
                <button className="patient-portal-link" type="button" disabled={busy} onClick={() => { void sendOtp() }}>Resend code</button>
              </form>
            )}
            {mode === 'set-password' && (
              <form onSubmit={setPatientPassword}>
                <label>New password<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={128} required /></label>
                <label>Confirm password<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} maxLength={128} required /></label>
                <button className="primary-button full-width" type="submit" disabled={busy}>{busy ? 'Saving password…' : 'Set password and continue'}</button>
              </form>
            )}
          </section>
        )}
      </div>
      <footer className="patient-portal-footer">For urgent medical concerns, contact your clinic directly.</footer>
    </main>
  )
}
