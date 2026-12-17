import { useEffect, useState } from 'react'
import { getAccessMe } from '../../api'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { isDoctorRole } from '../../doctorNav'
import { ThemeScreen } from '../Theme'
import { RecordPanel } from '../../RecordPanel'
import { screens, SettingsScreen, UsersScreen } from './catalog'
import { OverviewScreen } from './Overview'
import { AppointmentsScreen } from './Appointments'
import { LabBookingsScreen } from './LabBookings'
import { DoctorAppointmentsScreen } from './DoctorAppointments'
import { PatientsScreen } from './Patients'
import { DoctorPatientProfile } from './DoctorPatientProfile'
import { RolesScreen } from './Roles'
import { DoctorTodayScreen } from './DoctorPages'
import { DoctorScheduleSetupScreen } from './DoctorScheduleSetup'
import { DoctorPrescriptionScreen } from './DoctorPrescription'
import { DoctorPrescriptionSettingsScreen } from './DoctorPrescriptionSettings'
import { DoctorAttendanceScreen } from './DoctorAttendance'
import { DoctorPrescriptionsScreen } from './DoctorPrescriptions'
import { DoctorReportsScreen } from './DoctorReports'
import { DoctorSupportScreen } from '../../components/DoctorSupport'
import { AdminSupportScreen } from '../../components/AdminSupport'
import { InvoicesScreen } from './Invoices'
import { FinanceScreen } from './Finance'
import { WebBuilderScreen } from './WebBuilder'
import { AiAssistantScreen } from './AiAssistant'
import { ProfileScreen } from '../Profile'
import { patientProfileId } from '../../routing'
import { generateAndSaveInvoicePdf, generateAndSaveInvoicePdfForAppointment } from '../../components/InvoiceDocument'

function AppointmentsRoute() {
  const [doctor, setDoctor] = useState<boolean | null>(null)
  useEffect(() => {
    let active = true
    getAccessMe()
      .then((me) => { if (active) setDoctor(isDoctorRole(me.primaryRole)) })
      .catch(() => { if (active) setDoctor(false) })
    return () => { active = false }
  }, [])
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
  '/doctor/rx': () => <DoctorPrescriptionsScreen />,
  '/doctor/rx-settings': () => <DoctorPrescriptionSettingsScreen />,
  '/doctor/attendance': () => <DoctorAttendanceScreen />,
  '/doctor/schedule-setup': () => <DoctorScheduleSetupScreen />,
  '/doctor/support': () => <DoctorSupportScreen />,
  '/admin/support': () => <AdminSupportScreen />,
  '/invoices': () => <InvoicesScreen />,
  '/finance': () => <FinanceScreen />,
  '/payments': () => <FinanceScreen />,
}

export function WorkspacePage({ path, doctorMode = false, receptionistReadOnly = false }: { path: string; doctorMode?: boolean; receptionistReadOnly?: boolean }) {
  if (/^\/dashboard\/[a-z0-9-]+$/.test(path)) return <OverviewScreen />
  if (doctorMode && path === '/reports') return <DoctorReportsScreen />
  if (path === '/invoices') {
    const role = doctorMode ? 'doctor' : receptionistReadOnly ? 'receptionist' : 'admin'
    return <InvoicesScreen role={role} />
  }
  const profileId = patientProfileId(path)
  if (profileId != null) return <DoctorPatientProfile patientId={profileId} />
  const prescriptionMatch = path.match(/^\/doctor\/rx\/(\d+)$/)
  if (prescriptionMatch) {
    const showAssistant = prescriptionMatch[1] === '50'
      && new URLSearchParams(window.location.search).get('from') === 'prescriptions'
    return <DoctorPrescriptionScreen appointmentId={Number(prescriptionMatch[1])} showAssistant={showAssistant} />
  }
  const render = pages[path]
  if (render) return render()
  const screen = screens.find((item) => item.path === path)
  if (screen) {
    const panel = receptionistReadOnly && path === '/doctors'
      ? { ...screen.panel, action: undefined, canEdit: false, canDelete: false }
      : screen.panel
    async function saveRelatedInvoicePdf(row: Record<string, unknown>, action: 'created' | 'updated') {
      if (panel.endpoint === '/api/Invoices') {
        await generateAndSaveInvoicePdf(Number(row.invoiceId), action === 'updated')
      } else if (panel.endpoint === '/api/InvoiceLines') {
        await generateAndSaveInvoicePdf(Number(row.invoiceId), true)
      } else if (panel.endpoint === '/api/Appointments' && Number(row.status) === 4) {
        await generateAndSaveInvoicePdfForAppointment(Number(row.appointmentId), action === 'updated')
      }
    }
    async function updateRelatedInvoicePdf(row: Record<string, unknown>) {
      if (panel.endpoint === '/api/InvoiceLines')
        await generateAndSaveInvoicePdf(Number(row.invoiceId), true)
    }
    return (
      <>
        <section className="welcome-row"><div><h2>{screen.title}</h2><p>{screen.copy}</p></div></section>
        <RecordPanel {...panel} onSaved={saveRelatedInvoicePdf} onDeleted={updateRelatedInvoicePdf} />
      </>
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
