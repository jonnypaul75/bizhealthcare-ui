import { lazy, Suspense, useEffect, useState } from 'react'
import { getAccessMe } from '../../api'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { isDoctorRole } from '../../doctorNav'
import { RecordPanel } from '../../RecordPanel'
import { screens, SettingsScreen, UsersScreen } from './catalog'
import { patientProfileId } from '../../routing'

const ThemeScreen = lazy(() => import('../Theme').then((module) => ({ default: module.ThemeScreen })))
const OverviewScreen = lazy(() => import('./Overview').then((module) => ({ default: module.OverviewScreen })))
const AppointmentsScreen = lazy(() => import('./Appointments').then((module) => ({ default: module.AppointmentsScreen })))
const LabBookingsScreen = lazy(() => import('./LabBookings').then((module) => ({ default: module.LabBookingsScreen })))
const DoctorAppointmentsScreen = lazy(() => import('./DoctorAppointments').then((module) => ({ default: module.DoctorAppointmentsScreen })))
const PatientsScreen = lazy(() => import('./Patients').then((module) => ({ default: module.PatientsScreen })))
const DoctorPatientProfile = lazy(() => import('./DoctorPatientProfile').then((module) => ({ default: module.DoctorPatientProfile })))
const RolesScreen = lazy(() => import('./Roles').then((module) => ({ default: module.RolesScreen })))
const DoctorTodayScreen = lazy(() => import('./DoctorPages').then((module) => ({ default: module.DoctorTodayScreen })))
const DoctorScheduleSetupScreen = lazy(() => import('./DoctorScheduleSetup').then((module) => ({ default: module.DoctorScheduleSetupScreen })))
const DoctorPrescriptionScreen = lazy(() => import('./DoctorPrescription').then((module) => ({ default: module.DoctorPrescriptionScreen })))
const DoctorPrescriptionVoiceScreen = lazy(() => import('./DoctorPrescriptionVoice').then((module) => ({ default: module.DoctorPrescriptionVoiceScreen })))
const DoctorPrescriptionSettingsScreen = lazy(() => import('./DoctorPrescriptionSettings').then((module) => ({ default: module.DoctorPrescriptionSettingsScreen })))
const DoctorAttendanceScreen = lazy(() => import('./DoctorAttendance').then((module) => ({ default: module.DoctorAttendanceScreen })))
const DoctorPrescriptionsScreen = lazy(() => import('./DoctorPrescriptions').then((module) => ({ default: module.DoctorPrescriptionsScreen })))
const DoctorReportsScreen = lazy(() => import('./DoctorReports').then((module) => ({ default: module.DoctorReportsScreen })))
const DoctorSupportScreen = lazy(() => import('../../components/DoctorSupport').then((module) => ({ default: module.DoctorSupportScreen })))
const AdminSupportScreen = lazy(() => import('../../components/AdminSupport').then((module) => ({ default: module.AdminSupportScreen })))
const InvoicesScreen = lazy(() => import('./Invoices').then((module) => ({ default: module.InvoicesScreen })))
const FinanceScreen = lazy(() => import('./Finance').then((module) => ({ default: module.FinanceScreen })))
const WebBuilderScreen = lazy(() => import('./WebBuilder').then((module) => ({ default: module.WebBuilderScreen })))
const AiAssistantScreen = lazy(() => import('./AiAssistant').then((module) => ({ default: module.AiAssistantScreen })))
const ProfileScreen = lazy(() => import('../Profile').then((module) => ({ default: module.ProfileScreen })))

function SuspendedPage({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="empty-state"><LoadingIndicator label="Loading page" centered /></div>}>
      {children}
    </Suspense>
  )
}

function AppointmentsRoute({ adminDoctorMode = false }: { adminDoctorMode?: boolean }) {
  const [doctor, setDoctor] = useState<boolean | null>(null)
  useEffect(() => {
    if (adminDoctorMode) return
    let active = true
    getAccessMe()
      .then((me) => { if (active) setDoctor(isDoctorRole(me.primaryRole) && !me.primaryRole.toLowerCase().includes('admin')) })
      .catch(() => { if (active) setDoctor(false) })
    return () => { active = false }
  }, [adminDoctorMode])
  if (adminDoctorMode) return <AppointmentsScreen />
  if (doctor == null) return <div className="empty-state"><LoadingIndicator label="Loading workspace" centered /></div>
  return doctor ? <DoctorAppointmentsScreen /> : <AppointmentsScreen />
}

const pages: Record<string, () => React.ReactNode> = {
  '/': () => <OverviewScreen />,
  '/patients': () => <PatientsScreen />,
  '/appointments': () => <AppointmentsRoute />,
  '/lab-bookings': () => <LabBookingsScreen />,
  '/users': () => <UsersScreen />,
  '/roles': () => <RolesScreen />,
  '/settings': () => <SettingsScreen />,
  '/profile': () => <ProfileScreen />,
  '/theme': () => <ThemeScreen />,
  '/web-builder': () => <WebBuilderScreen />,
  '/ai-assistant': () => <AiAssistantScreen />,
  '/doctor/today': () => <DoctorTodayScreen />,
  '/doctor/appointments': () => <DoctorAppointmentsScreen />,
  '/doctor/rx': () => <DoctorPrescriptionsScreen />,
  '/doctor/rx-settings': () => <DoctorPrescriptionSettingsScreen />,
  '/doctor/invoices': () => <InvoicesScreen role="doctor" />,
  '/doctor/reports': () => <DoctorReportsScreen />,
  '/doctor/attendance': () => <DoctorAttendanceScreen />,
  '/doctor/schedule-setup': () => <DoctorScheduleSetupScreen />,
  '/doctor/support': () => <DoctorSupportScreen />,
  '/admin/support': () => <AdminSupportScreen />,
  '/invoices': () => <InvoicesScreen />,
  '/finance': () => <FinanceScreen />,
  '/payments': () => <FinanceScreen />,
}

export function WorkspacePage({ path, doctorMode = false, receptionistReadOnly = false, adminDoctorMode = false }: { path: string; doctorMode?: boolean; receptionistReadOnly?: boolean; adminDoctorMode?: boolean }) {
  if (/^\/dashboard\/[a-z0-9-]+$/.test(path)) return <SuspendedPage><OverviewScreen /></SuspendedPage>
  if (doctorMode && path === '/reports') return <SuspendedPage><DoctorReportsScreen /></SuspendedPage>
  if (path === '/doctor/reports') return <SuspendedPage><DoctorReportsScreen /></SuspendedPage>
  if (path === '/appointments') return <SuspendedPage><AppointmentsRoute adminDoctorMode={adminDoctorMode} /></SuspendedPage>
  if (path === '/doctor/today') return <SuspendedPage><DoctorTodayScreen /></SuspendedPage>
  if (path === '/invoices') {
    const role = doctorMode ? 'doctor' : receptionistReadOnly ? 'receptionist' : 'admin'
    return <SuspendedPage><InvoicesScreen role={role} adminDoctorMode={adminDoctorMode} /></SuspendedPage>
  }
  const profileId = patientProfileId(path)
  if (profileId != null) return <SuspendedPage><DoctorPatientProfile patientId={profileId} /></SuspendedPage>
  const prescriptionVoiceMatch = path.match(/^\/doctor\/rx\/(\d+)\/prescription-voice$/)
  if (prescriptionVoiceMatch) {
    const appointmentId = Number(prescriptionVoiceMatch[1])
    return <SuspendedPage><DoctorPrescriptionVoiceScreen key={appointmentId} appointmentId={appointmentId} /></SuspendedPage>
  }
  if (path === '/doctor/rx/prescription-voice') return <SuspendedPage><DoctorPrescriptionVoiceScreen /></SuspendedPage>
  const prescriptionMatch = path.match(/^\/doctor\/rx\/(\d+)$/)
  if (prescriptionMatch) {
    return (
      <SuspendedPage>
        <DoctorPrescriptionScreen appointmentId={Number(prescriptionMatch[1])} />
      </SuspendedPage>
    )
  }
  const render = pages[path]
  if (render) return <SuspendedPage>{render()}</SuspendedPage>
  const screen = screens.find((item) => item.path === path)
  if (screen) {
    const panel = receptionistReadOnly && path === '/doctors'
      ? { ...screen.panel, action: undefined, canEdit: false, canDelete: false }
      : screen.panel
    async function saveRelatedInvoicePdf(row: Record<string, unknown>, action: 'created' | 'updated') {
      if (panel.endpoint === '/api/Invoices') {
        const { generateAndSaveInvoicePdf } = await import('../../components/InvoiceDocument')
        await generateAndSaveInvoicePdf(Number(row.invoiceId), action === 'updated')
      } else if (panel.endpoint === '/api/InvoiceLines') {
        const { generateAndSaveInvoicePdf } = await import('../../components/InvoiceDocument')
        await generateAndSaveInvoicePdf(Number(row.invoiceId), true)
      } else if (panel.endpoint === '/api/Appointments' && Number(row.status) === 4) {
        const { generateAndSaveInvoicePdfForAppointment } = await import('../../components/InvoiceDocument')
        await generateAndSaveInvoicePdfForAppointment(Number(row.appointmentId), action === 'updated')
      }
    }
    async function updateRelatedInvoicePdf(row: Record<string, unknown>) {
      if (panel.endpoint === '/api/InvoiceLines') {
        const { generateAndSaveInvoicePdf } = await import('../../components/InvoiceDocument')
        await generateAndSaveInvoicePdf(Number(row.invoiceId), true)
      }
    }
    return (
      <SuspendedPage>
        <>
        <section className="welcome-row"><div><h2>{screen.title}</h2><p>{screen.copy}</p></div></section>
        <RecordPanel {...panel} onSaved={saveRelatedInvoicePdf} onDeleted={updateRelatedInvoicePdf} />
        </>
      </SuspendedPage>
    )
  }
  return (
    <section className="panel">
      <div className="empty-state">
        <h3>This page is not available</h3>
        <p>The menu includes this route, but the workspace does not have a screen for it yet.</p>
      </div>
    </section>
  )
}
