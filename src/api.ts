import { lookupKind, setTenantCurrencyCode } from './lookups'
import type { WebBuilderProject } from './web-builder/project'

export const API_URL = (import.meta.env.VITE_API_URL ?? 'https://bizhealthcare.runasp.net/').replace(/\/$/, '')
const TOKEN_KEY = 'bizsuite_access_token'
const REFRESH_KEY = 'bizsuite_refresh_token'
const SESSION_KIND_KEY = 'bizsuite_session_kind'

export class ApiRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = 'ApiRequestError'
  }
}

export type SessionKind = 'tenant' | 'platform'

export type AuthResponse = {
  accessToken: string
  refreshToken: string
  accessTokenExpiresAt: string
}

export type LoginRequest = {
  tenantId: string
  email: string
  password: string
}

export type PlatformLoginRequest = {
  email: string
  password: string
}

export type TenantSummary = {
  tenantId: string
  name: string
  subdomain: string
  contactEmail: string
  contactPhone?: string | null
  country?: string | null
  status: number
  isDeleted: boolean
}

export type RegisterRequest = LoginRequest & {
  firstName: string
  lastName: string
  userType?: number
}

export type RegisterResponse = {
  message: string
}

export function getAccessToken() {
  return localStorage.getItem(TOKEN_KEY)
}

export function getSessionKind(): SessionKind {
  return localStorage.getItem(SESSION_KIND_KEY) === 'platform' ? 'platform' : 'tenant'
}

const nameClaim = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'

export function getSessionProfile() {
  const token = getAccessToken()
  if (!token) return { email: '', name: '' }
  try {
    const payload = JSON.parse(decodeJwtSegment(token.split('.')[1] ?? '')) as Record<string, unknown>
    const email = claim(payload, 'email')
    const given = [claim(payload, 'given_name'), claim(payload, 'family_name')].filter(Boolean).join(' ')
    const name = claim(payload, 'name') || claim(payload, 'unique_name') || claim(payload, nameClaim) || given || nameFromEmail(email)
    return { email, name }
  } catch {
    return { email: '', name: '' }
  }
}

function claim(payload: Record<string, unknown>, key: string) {
  const value = payload[key]
  return typeof value === 'string' ? value.trim() : ''
}

function nameFromEmail(email: string) {
  const local = email.split('@')[0] ?? ''
  return local.replace(/[._-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(REFRESH_KEY)
  localStorage.removeItem(SESSION_KIND_KEY)
  setTenantCurrencyCode(null)
}

type SessionListener = (kind: SessionKind, message: string) => void

let sessionListener: SessionListener | null = null
let refreshInFlight: Promise<boolean> | null = null
let sessionEnding = false

export function onSessionExpired(listener: SessionListener) {
  sessionListener = listener
  return () => {
    if (sessionListener === listener) sessionListener = null
  }
}

function saveSession(response: AuthResponse, kind: SessionKind) {
  sessionEnding = false
  localStorage.setItem(TOKEN_KEY, response.accessToken)
  localStorage.setItem(REFRESH_KEY, response.refreshToken)
  localStorage.setItem(SESSION_KIND_KEY, kind)
}

function tokenExpired(token: string | null) {
  if (!token) return true
  try {
    const payload = JSON.parse(decodeJwtSegment(token.split('.')[1] ?? '')) as { exp?: number }
    if (!payload.exp) return false
    return payload.exp * 1000 <= Date.now() + 15_000
  } catch {
    return true
  }
}

export function hasLiveAccessToken() {
  const token = getAccessToken()
  return Boolean(token) && !tokenExpired(token)
}

export function hasStoredSession() {
  return Boolean(getAccessToken() || localStorage.getItem(REFRESH_KEY))
}

function expireSession() {
  if (sessionEnding) return
  sessionEnding = true
  const kind = getSessionKind()
  clearSession()
  sessionListener?.(kind, 'Your session expired. Sign in again.')
}

async function refreshSession() {
  const refreshToken = localStorage.getItem(REFRESH_KEY)
  if (!refreshToken) return false
  if (!refreshInFlight) {
    const kind = getSessionKind()
    refreshInFlight = (async () => {
      try {
        const response = await fetch(`${API_URL}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        })
        if (!response.ok) return false
        const body = await response.json() as AuthResponse
        if (!body.accessToken || !body.refreshToken) return false
        saveSession(body, kind)
        return true
      } catch {
        return false
      } finally {
        refreshInFlight = null
      }
    })()
  }
  return refreshInFlight
}

export async function restoreSession() {
  if (hasLiveAccessToken()) return true
  if (!getAccessToken() && !localStorage.getItem(REFRESH_KEY)) return false
  const refreshed = await refreshSession()
  if (!refreshed) expireSession()
  return refreshed
}

function decodeJwtSegment(segment: string) {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')
  return atob(padded)
}

async function request<T>(path: string, init: RequestInit = {}, authenticated = true, allowRefresh = true): Promise<T> {
  let refreshed = false
  if (authenticated && allowRefresh && tokenExpired(getAccessToken())) {
    refreshed = await refreshSession()
    if (!refreshed) {
      if (path !== '/api/auth/logout') expireSession()
      throw new Error('Your session expired. Sign in again.')
    }
  }

  const headers = new Headers(init.headers)
  if (init.body instanceof FormData) headers.delete('Content-Type')
  else if (init.body instanceof Blob) headers.set('Content-Type', init.body.type || 'application/octet-stream')
  else headers.set('Content-Type', 'application/json')

  if (authenticated) {
    const token = getAccessToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)
  }

  const response = await fetch(`${API_URL}${path}`, { ...init, headers })
  if (response.status === 401 && authenticated && path !== '/api/auth/logout') {
    if (allowRefresh && !refreshed && await refreshSession()) return request<T>(path, init, authenticated, false)
    expireSession()
    throw new Error('Your session expired. Sign in again.')
  }
  if (!response.ok) {
    let responseMessage = ''
    const responseBody = await response.text()
    if (responseBody) {
      try {
        const parsed = JSON.parse(responseBody) as string | { title?: string; detail?: string; message?: string }
        responseMessage = typeof parsed === 'string'
          ? parsed
          : parsed.detail || parsed.title || parsed.message || ''
      } catch {
        responseMessage = responseBody
      }
    }
    const messages: Record<number, string> = {
      400: 'Please check the information and try again.',
      401: 'Sign-in failed. Check your credentials and try again.',
      403: 'You do not have permission to complete this action.',
      404: 'The requested item could not be found.',
      409: 'This action conflicts with existing information. Refresh and try again.',
      422: 'Please check the information and try again.',
      429: 'Too many requests. Please wait a moment and try again.',
    }
    const isDeleteConflict = init.method?.toUpperCase() === 'DELETE' && response.status === 409
    const message = isDeleteConflict
      ? "This record can't be deleted because it is still linked to other data."
      : responseMessage || messages[response.status] || 'The request could not be completed. Please try again.'
    throw new ApiRequestError(response.status, message)
  }

  if (response.status === 204) return undefined as T
  try {
    return await response.json() as T
  } catch {
    throw new Error('The server returned an invalid response. Please try again.')
  }
}

async function requestBlob(path: string, allowRefresh = true): Promise<Blob> {
  let refreshed = false
  if (allowRefresh && tokenExpired(getAccessToken())) {
    refreshed = await refreshSession()
    if (!refreshed) {
      expireSession()
      throw new Error('Your session expired. Sign in again.')
    }
  }

  const headers = new Headers()
  const token = getAccessToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)

  const response = await fetch(`${API_URL}${path}`, { headers })
  if (response.status === 401) {
    if (allowRefresh && !refreshed && await refreshSession()) return requestBlob(path, false)
    expireSession()
    throw new Error('Your session expired. Sign in again.')
  }
  if (!response.ok) {
    const responseBody = await response.text()
    if (responseBody) {
      let responseMessage = ''
      try {
        const parsed = JSON.parse(responseBody) as string | { title?: string; detail?: string; message?: string }
        responseMessage = typeof parsed === 'string'
          ? parsed
          : parsed.detail || parsed.title || parsed.message || ''
      } catch {
        responseMessage = responseBody
      }
      throw new ApiRequestError(response.status, responseMessage || 'The audio request could not be completed.')
    }
    throw new ApiRequestError(response.status, responseBody || 'The audio request could not be completed.')
  }
  return response.blob()
}

export async function login(input: LoginRequest) {
  const response = await request<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  }, false)
  saveSession(response, 'tenant')
  return response
}

export async function platformLogin(input: PlatformLoginRequest) {
  const response = await request<AuthResponse>('/api/auth/platform-login', {
    method: 'POST',
    body: JSON.stringify(input),
  }, false)
  saveSession(response, 'platform')
  return response
}

export async function register(input: RegisterRequest) {
  return request<RegisterResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  }, false)
}

export async function verifyEmail(input: Pick<LoginRequest, 'tenantId' | 'email'> & { code: string }) {
  const response = await request<AuthResponse>('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify(input),
  }, false)
  saveSession(response, 'tenant')
  return response
}

export async function requestPasswordReset(input: Pick<LoginRequest, 'tenantId' | 'email'>) {
  return request<RegisterResponse>('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify(input),
  }, false)
}

export async function resetPassword(
  input: Pick<LoginRequest, 'tenantId' | 'email'> & { token: string; password: string },
) {
  return request<RegisterResponse>('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(input),
  }, false)
}

export async function logout() {
  const refreshToken = localStorage.getItem(REFRESH_KEY)
  try {
    if (refreshToken) {
      await request<void>('/api/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      })
    }
  } finally {
    clearSession()
  }
}

export function getTenants() {
  return request<TenantSummary[]>('/api/Tenants')
}

export function getMenu() {
  return request<MenuItem[]>('/api/navigation/menu')
}

export type LookupItem = {
  lookupCode: string
  itemValue: number
  itemCode: string | null
  label: string
  sortOrder: number
  isDefault: boolean
  isSuccess: boolean
  kind: string | null
}

export function getLookups() {
  return request<LookupItem[]>('/api/lookups')
}

export type CatalogModule = {
  moduleId: number
  moduleCode: string
  moduleName: string
  moduleCategory: string
  description: string | null
  isCore: boolean
  isActive: boolean
  sortOrder: number
}

export function getModules() {
  return request<CatalogModule[]>('/api/navigation/modules')
}

export function setModuleActive(moduleId: number, isActive: boolean) {
  return request<void>(`/api/navigation/modules/${moduleId}`, { method: 'PUT', body: JSON.stringify({ isActive }) })
}

export type PlanModuleLink = {
  planModuleId: number
  planId: number
  moduleId: number
  isIncluded: boolean
}

export function getPlanModules() {
  return request<PlanModuleLink[]>('/api/plan-modules')
}

export function setPlanModule(input: { planId: number; moduleId: number; isIncluded: boolean }) {
  return request<void>('/api/plan-modules', { method: 'PUT', body: JSON.stringify(input) })
}

export type MenuItem = {
  menuId: number
  menuCode: string
  label: string
  routePath: string | null
  iconName: string | null
  isSubscriptionRestricted: boolean
  featureCode: string | null
  children: MenuItem[]
}

export type JsonRecord = Record<string, unknown>

export type LabBooking = {
  testOrderId: number
  orderNumber: string
  patientName: string
  phone: string | null
  email: string | null
  branchName: string
  collectionType: number
  collectionDate: string | null
  collectionTime: string | null
  collectionAddress: string | null
  status: number
  orderedAt: string
  isOnlineBooking: boolean
  hasPayment: boolean
  rowVersion: string
  tests: { name: string; price: number }[]
}

export type CreateLabBooking = {
  patientId: number
  branchId?: number
  collectionType: number
  collectionDate: string
  collectionTime: string
  collectionAddress: string | null
  testIds: number[]
}

export function getLabBookings() {
  return listRecords<LabBooking>('/api/lab-bookings')
}

export function createLabBooking(booking: CreateLabBooking) {
  return request<{ testOrderId: number; orderNumber: string }>('/api/lab-bookings', {
    method: 'POST',
    body: JSON.stringify(booking),
  })
}

export type UpdateLabBooking = {
  collectionType: number
  collectionDate: string
  collectionTime: string
  collectionAddress: string | null
  status: number
  rowVersion: string
}

export function updateLabBooking(id: number, booking: UpdateLabBooking) {
  return request<{ invoiceId: number | null }>(`/api/lab-bookings/${id}`, { method: 'PUT', body: JSON.stringify(booking) })
}

export function removeLabBooking(id: number) {
  return request<void>(`/api/lab-bookings/${id}`, { method: 'DELETE' })
}

export type WhatsAppMessage = {
  patientMessageId: number
  direction: number
  body: string | null
  status: number
  occurredAt: string
  providerMessageId: string | null
  hasMedia: boolean
  mediaType: string | null
  mediaFileName: string | null
}

export type WhatsAppSendRequest = {
  body?: string
  templateName?: string
  languageCode?: string
  templateParameters?: string[]
}

export type PrescriptionMedicationData = {
  id: number
  medication: string
  dosage: string
  frequency: string
  duration: string
  route: string
  instructions: string
}

export type PrescriptionLabTestData = {
  id: number
  testId: string
  priority: string
  notes: string
}

export type AppointmentPrescriptionData = {
  vitals: Record<string, string>
  prescriptionNotes: string
  diagnosis: string
  medications: PrescriptionMedicationData[]
  labTests: PrescriptionLabTestData[]
  advice: string
  followUpNotes: string
  consultationFee: string
  consultationFeeOverride?: boolean
  privateNotes: string
  audioFiles?: Partial<Record<ConsultationAudioField, string>>
  prescriptionFiles?: Record<string, string>
}

export type ConsultationAudioField =
  | 'chiefComplaint'
  | 'prescriptionNotes'
  | 'diagnosis'
  | 'advice'
  | 'privateNotes'

export type PrescriptionTranslationLanguage = 'Hindi' | 'Bengali'

export function hasPrescriptionRows(data: Pick<AppointmentPrescriptionData, 'medications' | 'labTests'> | null | undefined) {
  return Boolean(data && (
    data.medications.some((item) => item.medication.trim() !== '')
    || data.labTests.some((item) => item.testId.trim() !== '')
  ))
}

export type AppointmentPrescriptionRecord = {
  consultationId: number
  status: number
  chiefComplaint: string | null
  followUpDate: string | null
  data: AppointmentPrescriptionData | null
  legacyNotes: string | null
}

export type DoctorPrescriptionListRecord = {
  consultationId: number
  appointmentId: number
  appointmentStatus: number
  consultationNumber: string
  status: number
  chiefComplaint: string | null
  followUpDate: string | null
  startAt: string
  appointmentNumber: string
  patientId: number
  patientName: string
  patientNumber: string
  data: AppointmentPrescriptionData | null
  hasPayment: boolean
}

export type SaveAppointmentPrescriptionRequest = {
  status: 1 | 3
  chiefComplaint: string
  followUpDate: string | null
  data: AppointmentPrescriptionData
}

export type DashboardTrend = { month: string; appointments: number; newPatients: number }
export type InventoryAlert = { inventoryItemId: number; name: string; quantityOnHand: number; minimumStock: number }
export type DoctorOnDuty = { doctorId: number; name: string; specialty: string | null; startAt: string | null; endAt: string | null }
export type RoleMetric = { key: string; label: string; value: string; hint: string; route: string }
export type RoleQueueItem = { id: string; title: string; subtitle: string; route: string; startAtUtc?: string | null; endAtUtc?: string | null }
export type RoleAction = { label: string; route: string }
export type RoleHome = {
  roleKey: string
  title: string
  subtitle: string
  metrics: RoleMetric[]
  queue: RoleQueueItem[]
  actions: RoleAction[]
}

export type Dashboard = {
  staffCount: number
  activeDoctors: number
  totalPatients: number
  patientsThisMonth: number
  todayAppointments: number
  todayAppointmentsCompleted: number
  revenueToday: number
  revenueThisMonth: number
  scheduled: number
  confirmed: number
  completed: number
  cancelled: number
  pendingBills: number
  activePlans: number
  plansDone: number
  trends: DashboardTrend[]
  alerts: InventoryAlert[]
  doctorsOnDuty: DoctorOnDuty[]
  followUpsToday: number
  newPatientsToday: number
  roleHome: RoleHome
}

export function getDashboard() {
  return request<Dashboard>('/api/dashboard')
}

export type UserTheme = {
  mode: 'light' | 'dark'
  accent: string
  accent2: string
}

export type AccessMe = {
  userId: number
  name: string
  email: string
  jobTitle: string | null
  primaryRole: string
  doctorId: number | null
  roles: string[]
  permissions: string[]
  theme: UserTheme
}

export type AiAssistantWidgetConfig = {
  enabled: boolean
  assistantName: string
  greeting: string
  chatTabLabel: string
  bookingTabLabel: string
  labBookingTabLabel: string
  poweredByName: string
  instructions: string
  modelName: string
  voiceName: string
  accentColor: string
  widgetApiBaseUrl: string
  widgetWidth: number
  widgetHeight: number
  dailyMessageLimit: number
  doctorMedicineAssistantDailyMessageLimit: number
  maxAudioRecordingSeconds: number
  enableTextChat: boolean
  enableVoiceChat: boolean
  enableBooking: boolean
  enableLabBooking: boolean | null
  tenantEnableTextChat: boolean | null
  tenantEnableVoiceChat: boolean | null
  tenantEnableBooking: boolean | null
  tenantEnableLabBooking: boolean | null
}

export type AiAssistantWidgetSettings = {
  configured: boolean
  tenantId: string
  tenantName: string
  config: AiAssistantWidgetConfig
  features: {
    widgetAllowed: boolean
    dailyMessageLimit: number | null
    dailyBookingLimit: number | null
  }
}

export type PlatformPageAccessItem = {
  routePath: string
  label: string
  permissionCode: string | null
  sortOrder: number
}

export type PlanAccess = {
  pageRoutes: string[]
  audioEnabled: boolean
  multilingualPdfEnabled: boolean
  aiAssistantWidgetEnabled: boolean
  dailyMessageLimit: number | null
  dailyBookingLimit: number | null
}

export type PlatformPlanAccess = {
  planId: number
  code: string
  name: string
  isActive: boolean
  access: PlanAccess
}

export type PlatformPlanAccessCatalog = {
  pages: PlatformPageAccessItem[]
  plans: PlatformPlanAccess[]
}

export type PlatformAccessTenant = {
  tenantId: string
  name: string
  subdomain: string | null
}

export type TenantRolePageAccess = {
  roleId: number
  name: string
  configured: boolean
  pageRoutes: string[]
  availablePageRoutes: string[]
}

export type TenantPageAccess = {
  tenantId: string
  tenantName: string
  planName: string | null
  pages: PlatformPageAccessItem[]
  roles: TenantRolePageAccess[]
}

export type TenantFeatureAccess = {
  audioEnabled: boolean
  multilingualPdfEnabled: boolean
  aiAssistantWidgetEnabled: boolean
  dailyMessageLimit: number | null
  dailyBookingLimit: number | null
  maxAudioRecordingSeconds: number
  isIndia: boolean
  allowedPageRoutes: string[]
}

export function getPlatformPlanAccess() {
  return request<PlatformPlanAccessCatalog>('/api/platform/access/plans')
}

export function savePlatformPlanAccess(planId: number, access: PlanAccess) {
  return request<void>(`/api/platform/access/plans/${planId}`, {
    method: 'PUT',
    body: JSON.stringify(access),
  })
}

export function getPlatformAccessTenants() {
  return request<PlatformAccessTenant[]>('/api/platform/access/tenants')
}

export function getTenantPageAccess(tenantId: string) {
  return request<TenantPageAccess>(`/api/platform/access/tenants/${encodeURIComponent(tenantId)}/pages`)
}

export function saveTenantPageAccess(tenantId: string, roles: Array<Pick<TenantRolePageAccess, 'roleId' | 'pageRoutes'>>) {
  return request<void>(`/api/platform/access/tenants/${encodeURIComponent(tenantId)}/pages`, {
    method: 'PUT',
    body: JSON.stringify({ roles }),
  })
}

export function getTenantFeatureAccess() {
  return request<TenantFeatureAccess>('/api/tenant-access/features')
}

export function getAiAssistantWidgetConfig() {
  return request<AiAssistantWidgetSettings>('/api/ai-assistant/widget-config')
}

export function saveAiAssistantWidgetConfig(config: AiAssistantWidgetConfig) {
  return request<AiAssistantWidgetSettings>('/api/ai-assistant/widget-config', {
    method: 'PUT',
    body: JSON.stringify(config),
  })
}

export function getPlatformAiAssistantWidgetConfig(tenantId: string) {
  return request<AiAssistantWidgetSettings>(
    `/api/ai-assistant/platform/tenants/${encodeURIComponent(tenantId)}/widget-config`,
  )
}

export function savePlatformAiAssistantWidgetConfig(tenantId: string, config: AiAssistantWidgetConfig) {
  return request<AiAssistantWidgetSettings>(
    `/api/ai-assistant/platform/tenants/${encodeURIComponent(tenantId)}/widget-config`,
    {
      method: 'PUT',
      body: JSON.stringify(config),
    },
  )
}

export function getAccessMe() {
  return request<AccessMe>('/api/access/me')
}

export type AccessProfile = {
  name: string
  email: string
  phone: string | null
  jobTitle: string | null
  qualification: string | null
  registrationNumber: string | null
  isPlatformAdmin: boolean
}

export type SaveAccessProfile = Pick<AccessProfile, 'name' | 'phone' | 'jobTitle' | 'qualification' | 'registrationNumber'>

export function getAccessProfile() {
  return request<AccessProfile>('/api/access/profile')
}

export type DoctorPrescriptionSignature = {
  dataUrl: string | null
}

export type PrescriptionTemplate = 'normal' | 'handwritten'
export type PrescriptionTemplateSettings = { template: PrescriptionTemplate; accentColor?: string | null }

export function getDoctorPrescriptionTemplate() {
  return request<PrescriptionTemplateSettings>('/api/DoctorPrescriptionSettings/template')
}

export function saveDoctorPrescriptionTemplate(template: PrescriptionTemplate, accentColor?: string) {
  return request<PrescriptionTemplateSettings>('/api/DoctorPrescriptionSettings/template', {
    method: 'PUT',
    body: JSON.stringify({ template, accentColor }),
  })
}

export function getDoctorPrescriptionSignature() {
  return request<DoctorPrescriptionSignature>('/api/DoctorPrescriptionSettings/signature')
}

export type DoctorPrescriptionLetterhead = {
  clinicName: string
  logoUrl: string | null
  contactEmail: string
  contactPhone: string | null
  country: string | null
  registrationNumber: string | null
  accreditationNumber: string | null
  branchName: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  state: string | null
  postalCode: string | null
  branchCountry: string | null
  branchPhone: string | null
  branchEmail: string | null
}

export function getDoctorPrescriptionLetterhead() {
  return request<DoctorPrescriptionLetterhead>('/api/DoctorPrescriptionSettings/letterhead')
}

export type DoctorPrescriptionPreview = {
  doctorName: string
  specialty: string | null
  qualification: string | null
  registrationNumber: string | null
  patientName: string | null
  patientAgeYears: number | null
  patientSex: number | null
  prescriptionDate: string | null
  medications: {
    id: number
    medication: string
    dosage: string
    frequency: string
    duration: string
  }[]
}

export function getDoctorPrescriptionPreview() {
  return request<DoctorPrescriptionPreview>('/api/DoctorPrescriptionSettings/preview')
}

export function saveDoctorPrescriptionSignature(dataUrl: string) {
  return request<DoctorPrescriptionSignature>('/api/DoctorPrescriptionSettings/signature', {
    method: 'PUT',
    body: JSON.stringify({ dataUrl }),
  })
}

export function deleteDoctorPrescriptionSignature() {
  return request<void>('/api/DoctorPrescriptionSettings/signature', { method: 'DELETE' })
}

export type DoctorAttendanceSession = {
  workDate: string
  checkInAtUtc: string
  checkOutAtUtc: string | null
}

export type DoctorAttendanceCalendarDay = {
  date: string
  isWorkingDay: boolean
  status: 'present' | 'late' | 'half-day' | 'non-working' | 'absent' | 'today' | 'upcoming'
  hours: number
}

export type DoctorAttendanceMonth = {
  currentSession: DoctorAttendanceSession | null
  calendarDays: DoctorAttendanceCalendarDay[]
  summary: {
    attendancePercent: number
    averageHours: number
    present: number
    late: number
    halfDay: number
    workingDays: number
  }
  workHours: { date: string; hours: number }[]
}

export function getDoctorAttendanceMonth(month: string, today: string, utcOffsetMinutes: number) {
  const query = new URLSearchParams({ month, today, utcOffsetMinutes: String(utcOffsetMinutes) })
  return request<DoctorAttendanceMonth>(`/api/doctor-attendance?${query}`)
}

export function checkDoctorAttendanceIn(workDate: string, utcOffsetMinutes: number) {
  return request<DoctorAttendanceSession>('/api/doctor-attendance/check-in', {
    method: 'POST',
    body: JSON.stringify({ workDate, utcOffsetMinutes }),
  })
}

export function checkDoctorAttendanceOut(workDate: string) {
  return request<DoctorAttendanceSession>('/api/doctor-attendance/check-out', {
    method: 'POST',
    body: JSON.stringify({ workDate }),
  })
}

export function saveAccessProfile(profile: SaveAccessProfile) {
  return request<AccessProfile>('/api/access/profile', {
    method: 'PUT',
    body: JSON.stringify(profile),
  })
}

export type DoctorWeeklyAvailability = {
  dayOfWeek: number
  slotNumber: number
  isAvailable: boolean
  startAt: string | null
  endAt: string | null
  breakStartAt: string | null
  breakEndAt: string | null
  slotMinutes: number
  bufferMinutes: number
  maxPatientsPerSlot: number
}

export type DoctorWeeklyScheduleSlot = Omit<DoctorWeeklyAvailability, 'dayOfWeek' | 'slotNumber' | 'isAvailable'>

export type DoctorWeeklyUnavailableSlot = {
  dayOfWeek: number
  startAt: string
}

export type DoctorDateBlockedSlot = {
  date: string
  startAt: string
}

export type DoctorBlockedDate = {
  doctorScheduleBlockedDateId: number
  date: string
  reason: string | null
}

export type DoctorSchedule = {
  effectiveFrom: string
  effectiveThrough: string | null
  weekly: DoctorWeeklyAvailability[]
  unavailableSlots: DoctorWeeklyUnavailableSlot[]
  blockedDates: DoctorBlockedDate[]
}

export type DoctorBusyAppointment = {
  appointmentId: number
  startAt: string
  endAt: string | null
}

export type DoctorScheduleAvailability = DoctorSchedule & {
  dateBlockedSlots: DoctorDateBlockedSlot[]
  busyAppointments: DoctorBusyAppointment[]
}

export function getDoctorSchedule() {
  return request<DoctorSchedule>('/api/doctor-schedule')
}

export function getDoctorScheduleAvailability(doctorId: string, from: string, through: string) {
  const query = new URLSearchParams({ doctorId, from, through })
  return request<DoctorScheduleAvailability>(`/api/doctor-schedule/availability?${query}`)
}

export function saveDoctorWeeklySchedule(input: {
  effectiveFrom: string
  effectiveThrough: string | null
  days: { dayOfWeek: number; slots: DoctorWeeklyScheduleSlot[] }[]
  unavailableSlots: DoctorWeeklyUnavailableSlot[]
}) {
  return request<void>('/api/doctor-schedule/weekly', {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export function addDoctorBlockedDate(input: { date: string; reason: string }) {
  return request<DoctorBlockedDate>('/api/doctor-schedule/blocked-dates', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function deleteDoctorBlockedDate(id: number) {
  return request<void>(`/api/doctor-schedule/blocked-dates/${id}`, { method: 'DELETE' })
}

export function getDoctorDateBlockedSlots(date: string) {
  return request<DoctorDateBlockedSlot[]>(
    `/api/doctor-schedule/blocked-slots?date=${encodeURIComponent(date)}`,
  )
}

export function getDoctorDateBlockedSlotsInRange(from: string, through: string) {
  const query = new URLSearchParams({ from, through })
  return request<DoctorDateBlockedSlot[]>(`/api/doctor-schedule/blocked-slots?${query}`)
}

export function addDoctorDateBlockedSlot(input: { date: string; startAt: string }) {
  return request<DoctorDateBlockedSlot>('/api/doctor-schedule/blocked-slots', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function deleteDoctorDateBlockedSlot(date: string, startAt: string) {
  const query = new URLSearchParams({ date, startAt })
  return request<void>(`/api/doctor-schedule/blocked-slots?${query}`, { method: 'DELETE' })
}

export function getTheme() {
  return request<UserTheme>('/api/access/theme')
}

export function saveTheme(theme: UserTheme) {
  return request<UserTheme>('/api/access/theme', {
    method: 'PUT',
    body: JSON.stringify(theme),
  })
}

export type AccessRole = {
  roleId: number
  name: string
  description: string | null
  isSystem: boolean
  permissionIds: number[]
  userIds: number[]
}

export type AccessPermission = {
  permissionId: number
  code: string
  module: string
  description: string | null
}

export type AccessUser = {
  userId: number
  name: string
  email: string
  phone?: string | null
}

export type AccessCatalog = {
  roles: AccessRole[]
  permissions: AccessPermission[]
  users: AccessUser[]
}

export function getAccess() {
  return request<AccessCatalog>('/api/access')
}

export function createRole(input: { name: string; description?: string }) {
  return request<AccessRole>('/api/access/roles', { method: 'POST', body: JSON.stringify(input) })
}

export function saveRoleAccess(roleId: number, input: { permissionIds: number[]; userIds: number[] }) {
  return request<void>(`/api/access/roles/${roleId}`, { method: 'PUT', body: JSON.stringify(input) })
}

export type PlatformTenantInput = {
  name: string
  subdomain: string
  contactEmail: string
  status: number
  planId: number
  billingCycle: number
  isIndia: boolean
}

export function createPlatformTenant(input: PlatformTenantInput) {
  return request<JsonRecord>('/api/platform/tenants', { method: 'POST', body: JSON.stringify(input) })
}

export function updatePlatformTenant(tenantId: string, input: PlatformTenantInput) {
  return request<JsonRecord>(`/api/platform/tenants/${tenantId}`, { method: 'PUT', body: JSON.stringify(input) })
}

export type PlatformInvoiceInput = {
  tenantId: string
  subscriptionId: number
  amount: number
  status: number
  periodStart: string
  periodEnd: string
  currencyCode?: string
}

export function createPlatformInvoice(input: PlatformInvoiceInput) {
  return request<JsonRecord>('/api/SubscriptionInvoices', {
    method: 'POST',
    body: JSON.stringify({
      tenantId: input.tenantId,
      subscriptionId: input.subscriptionId,
      amount: input.amount,
      currencyCode: input.currencyCode,
      status: input.status,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
    }),
  })
}

export function setPlatformInvoiceStatus(row: JsonRecord, status: number) {
  return request<void>(`/api/SubscriptionInvoices/${row.subscriptionInvoiceId}`, {
    method: 'PUT',
    body: JSON.stringify({ ...row, status, paidAt: lookupKind('platform.invoice.status', status) === 'paid' ? new Date().toISOString() : row.paidAt ?? null }),
  })
}

export function deletePlatformInvoice(invoiceId: number) {
  return request<void>(`/api/SubscriptionInvoices/${invoiceId}`, { method: 'DELETE' })
}

export function updateRecord(path: string, body: unknown) {
  return request<void>(path, { method: 'PUT', body: JSON.stringify(body) })
}

export async function getRecordById(path: string) {
  try {
    return await request<JsonRecord>(path)
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return null
    throw error
  }
}

export function updateAppointmentStatus(appointmentId: number, status: number) {
  return request<JsonRecord>(`/api/Appointments/${appointmentId}`).then((appointment) =>
    request<void>(`/api/Appointments/${appointmentId}`, {
      method: 'PUT',
      body: JSON.stringify({ ...appointment, status }),
    }),
  )
}

export function getAppointmentPrescription(appointmentId: number) {
  return request<AppointmentPrescriptionRecord | null>(
    `/api/Consultations/by-appointment/${appointmentId}/prescription`,
  )
}

export function searchMedicines(query: string) {
  return request<string[]>(`/api/InventoryItems/medicine-search?q=${encodeURIComponent(query.trim())}`)
}

export function askDoctorMedicineAssistant(question: string) {
  return request<{ answer: string }>('/api/doctor/medicine-assistant/ask', {
    method: 'POST',
    body: JSON.stringify({ question }),
  })
}

export function createDoctorMedicineAssistantVoiceTicket() {
  return request<{ success: boolean; ticket: string; expiresAt: string }>(
    '/api/doctor/medicine-assistant/voice-ticket',
    { method: 'POST' },
  )
}

export function createDoctorPrescriptionDictationVoiceTicket(languageCode: string) {
  return request<{ success: boolean; ticket: string; expiresAt: string }>(
    '/api/doctor/prescription-dictation/voice-ticket',
    { method: 'POST', body: JSON.stringify({ languageCode }) },
  )
}

export function listDoctorPrescriptions() {
  return listRecords<DoctorPrescriptionListRecord>('/api/Consultations/prescriptions')
}

export function saveAppointmentPrescription(
  appointmentId: number,
  body: SaveAppointmentPrescriptionRequest,
) {
  return request<AppointmentPrescriptionRecord>(
    `/api/Consultations/by-appointment/${appointmentId}/prescription`,
    { method: 'PUT', body: JSON.stringify(body) },
  )
}

export function getAppointmentPrescriptionAudio(appointmentId: number, field: ConsultationAudioField) {
  return requestBlob(`/api/Consultations/by-appointment/${appointmentId}/prescription-audio/${field}`)
}

export function getInvoicePdf(invoiceId: number) {
  return requestBlob(`/api/Invoices/${invoiceId}/pdf`)
}

export function emailInvoicePdf(invoiceId: number) {
  return request<void>(`/api/Invoices/${invoiceId}/email`, { method: 'POST' })
}

export function saveInvoicePdf(invoiceId: number, pdf: Blob, rowVersion: string, replaceExisting = false) {
  const formData = new FormData()
  formData.append('file', pdf, `invoice-${invoiceId}.pdf`)
  const query = new URLSearchParams({ rowVersion })
  if (replaceExisting) query.set('replace', 'true')
  return request<void>(`/api/Invoices/${invoiceId}/pdf?${query}`, {
    method: replaceExisting ? 'PUT' : 'POST',
    body: formData,
  })
}

export function saveAppointmentPrescriptionAudio(
  appointmentId: number,
  field: ConsultationAudioField,
  audio: Blob,
) {
  const contentType = audio.type.toLowerCase()
  const extension = contentType.includes('ogg')
    ? '.ogg'
    : contentType.includes('mp4')
      ? '.mp4'
      : contentType.includes('wav')
        ? '.wav'
        : contentType.includes('mpeg')
          ? '.mp3'
          : '.webm'
  const formData = new FormData()
  formData.append('file', audio, `consultation-audio${extension}`)
  return request<void>(
    `/api/Consultations/by-appointment/${appointmentId}/prescription-audio/${field}`,
    { method: 'PUT', body: formData },
  )
}

export type AppointmentPrescriptionEmailJobStatus = {
  jobId: string
  appointmentId: number
  status: 'queued' | 'sending' | 'sent' | 'failed'
  recipient: string
  prescriptionPdfCount: number
  errorMessage: string | null
  createdAtUtc: string
  completedAtUtc: string | null
}

export function emailAppointmentPrescription(
  appointmentId: number,
  pdfs: { english: Blob; hindi?: Blob; bengali?: Blob },
) {
  const formData = new FormData()
  formData.append('englishPdf', pdfs.english, 'prescription-english.pdf')
  if (pdfs.hindi) formData.append('hindiPdf', pdfs.hindi, 'prescription-hindi.pdf')
  if (pdfs.bengali) formData.append('bengaliPdf', pdfs.bengali, 'prescription-bengali.pdf')
  return request<AppointmentPrescriptionEmailJobStatus>(
    `/api/Consultations/by-appointment/${appointmentId}/email-prescription`,
    { method: 'POST', body: formData },
  )
}

export function getAppointmentPrescriptionEmailJob(appointmentId: number, jobId: string) {
  return request<AppointmentPrescriptionEmailJobStatus>(
    `/api/Consultations/by-appointment/${appointmentId}/email-prescription/${jobId}`,
  )
}

export function getAppointmentPrescriptionEmailJobs() {
  return request<AppointmentPrescriptionEmailJobStatus[]>('/api/Consultations/email-prescription-jobs')
}

export function getWhatsAppMessages(patientId: number) {
  return request<WhatsAppMessage[]>(`/api/whatsapp/patients/${patientId}/messages`)
}

export function getWhatsAppMedia(patientId: number, messageId: number) {
  return requestBlob(`/api/whatsapp/patients/${patientId}/messages/${messageId}/media`)
}

export function sendWhatsAppMedia(patientId: number, file: File) {
  const form = new FormData()
  form.append('file', file)
  return request<WhatsAppMessage>(`/api/whatsapp/patients/${patientId}/media`, { method: 'POST', body: form })
}

export function sendWhatsAppMessage(patientId: number, message: WhatsAppSendRequest) {
  return request<WhatsAppMessage>(`/api/whatsapp/patients/${patientId}/messages`, {
    method: 'POST',
    body: JSON.stringify(message),
  })
}

export async function listRecords<T = JsonRecord>(path: string) {
  if (path.includes('take=') || path.includes('skip=')) return request<T[]>(path)
  const pageSize = 500
  const rows: T[] = []
  let previous = ''
  for (let skip = 0; ; skip += pageSize) {
    const joiner = path.includes('?') ? '&' : '?'
    const batch = await request<T[]>(`${path}${joiner}skip=${skip}&take=${pageSize}`)
    if (!Array.isArray(batch) || batch.length === 0) break
    const marker = `${JSON.stringify(batch[0])}|${JSON.stringify(batch[batch.length - 1])}|${batch.length}`
    if (marker === previous) break
    previous = marker
    rows.push(...batch)
    if (batch.length < pageSize) break
  }
  return rows
}

export async function transcribeMicrophoneAudio(audio: Blob) {
  const form = new FormData()
  form.append('file', audio, 'consultation.webm')
  const response = await fetch(`${API_URL}/api/Speech/from-mic`, { method: 'POST', body: form })
  let payload: { text?: unknown; transcription?: unknown; message?: unknown }
  try {
    payload = await response.json() as typeof payload
  } catch {
    throw new Error('Speech transcription returned an invalid response.')
  }
  if (!response.ok) {
    throw new Error(typeof payload.message === 'string' ? payload.message : 'Speech transcription failed.')
  }
  const transcript = typeof payload.transcription === 'string' ? payload.transcription : payload.text
  if (typeof transcript !== 'string' || !transcript.trim()) {
    throw new Error('No speech was detected. Please try recording again.')
  }
  return transcript.trim()
}

let speechProcessConfiguredPromise: Promise<boolean> | null = null

function isSpeechProcessConfigured() {
  if (!speechProcessConfiguredPromise) {
    speechProcessConfiguredPromise = fetch(`${API_URL}/api/Speech/voices`)
      .then(async (response) => {
        if (!response.ok) return false
        const payload = await response.json() as { processConfigured?: unknown }
        return payload.processConfigured === true
      })
      .catch(() => false)
  }
  return speechProcessConfiguredPromise
}

export async function processMicrophoneAudio(audio: Blob) {
  if (!(await isSpeechProcessConfigured())) {
    return {
      text: await transcribeMicrophoneAudio(audio),
      englishTranslation: '',
    }
  }

  const form = new FormData()
  const contentType = audio.type.toLowerCase()
  const extension = contentType.includes('ogg') ? 'ogg' : contentType.includes('mp4') ? 'mp4' : 'webm'
  form.append('file', audio, `consultation.${extension}`)
  form.append('targetLanguage', 'English')

  const response = await fetch(`${API_URL}/api/Speech/process`, { method: 'POST', body: form })
  let payload: {
    success?: unknown
    text?: unknown
    transcription?: unknown
    translation?: unknown
    targetLanguage?: unknown
    message?: unknown
    details?: unknown
  }
  try {
    payload = await response.json() as typeof payload
  } catch {
    throw new Error(response.ok
      ? 'Speech translation returned an invalid response.'
      : `Speech translation failed (${response.status}).`)
  }
  if (!response.ok || payload.success === false) {
    const message = typeof payload.message === 'string'
      ? payload.message
      : typeof payload.details === 'string'
        ? payload.details
        : 'Speech translation failed.'
    throw new Error(message)
  }

  const transcription = typeof payload.transcription === 'string'
    ? payload.transcription.trim()
    : typeof payload.text === 'string'
      ? payload.text.trim()
      : ''
  const translation = typeof payload.translation === 'string' ? payload.translation.trim() : ''
  const text = transcription || translation
  if (!text) {
    throw new Error('No speech was detected in the recording.')
  }
  const targetLanguage = typeof payload.targetLanguage === 'string' ? payload.targetLanguage.toLowerCase() : ''
  return {
    text,
    englishTranslation: translation || (targetLanguage.startsWith('english') ? transcription : ''),
  }
}

export function translatePrescriptionTexts(
  targetLanguage: PrescriptionTranslationLanguage,
  texts: Record<string, string>,
) {
  return request<{ language: PrescriptionTranslationLanguage; texts: Record<string, string> }>(
    '/api/Speech/translate-prescription',
    { method: 'POST', body: JSON.stringify({ targetLanguage, texts }) },
  )
}

export function getNextPatientNumber() {
  return request<{ patientNumber: string }>('/api/Patients/next-number', { method: 'POST' })
}

export function getNextAppointmentNumber() {
  return request<{ appointmentNumber: string }>('/api/Appointments/next-number', { method: 'POST' })
}

export function recordPatientViews(patientIds: number[]) {
  return request<void>('/api/PhiAccessLogs/views', { method: 'POST', body: JSON.stringify({ patientIds }) })
}

export function createRecord<T = JsonRecord>(path: string, body: unknown) {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) })
}

export function deleteRecord(path: string) {
  return request<void>(path, { method: 'DELETE' })
}

export type WebBuilderAiStatus = { configured: boolean }

export type WebBuilderRedesignResult = {
  html: string
  css: string
  summary: string
  model?: string
}

export function getWebBuilderAiStatus() {
  return request<WebBuilderAiStatus>('/api/web-builder/ai-status')
}

export function getWebBuilderProjects() {
  return request<WebBuilderProject | null>('/api/web-builder/projects')
}

export function saveWebBuilderProject(project: WebBuilderProject) {
  return request<void>('/api/web-builder/projects', {
    method: 'PUT',
    body: JSON.stringify(project),
  })
}

export function redesignWebBuilderPage(input: {
  prompt: string
  html: string
  css?: string
  includeCss: boolean
  pageName?: string
  siteName?: string
}) {
  return request<WebBuilderRedesignResult>('/api/web-builder/redesign', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}
