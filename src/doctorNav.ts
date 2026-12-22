import type { MenuItem } from './api'
import type { NavSection } from './components/AppShell'

function item(id: number, code: string, label: string, routePath: string, iconName: string): MenuItem {
  return {
    menuId: id,
    menuCode: code,
    label,
    routePath,
    iconName,
    isSubscriptionRestricted: false,
    featureCode: null,
    children: [],
  }
}

/** Clinical doctor portal menu — only these items for doctor roles. */
export function doctorNavSections(): NavSection[] {
  return [
    {
      label: 'My Work',
      items: [
        item(9100, 'doctor-dashboard', 'Dashboard', '/dashboard/doctor', 'dashboard'),
        item(9101, 'doctor-today', "Today's Schedule", '/doctor/today', 'calendar'),
        item(9102, 'doctor-appointments', 'My Appointments', '/appointments', 'calendar'),
        item(9112, 'doctor-consultations', 'Consultations', '/consultations', 'filePlus'),
        item(9103, 'doctor-patients', 'My Patients', '/patients', 'users'),
        item(9110, 'doctor-medicine-master', 'Medicine Master', '/medicine-master', 'medicineMaster'),
        item(9104, 'doctor-rx', 'Prescriptions', '/doctor/rx', 'prescription'),
        item(9105, 'doctor-rx-settings', 'Prescription Setting', '/doctor/rx-settings', 'prescriptionSettings'),
        item(9111, 'doctor-invoices', 'My Invoices', '/invoices', 'receipt'),
        item(9107, 'doctor-attendance', 'My Attendance', '/doctor/attendance', 'check'),
        item(9108, 'doctor-schedule-setup', 'Schedule Setup', '/doctor/schedule-setup', 'clock'),
        item(9109, 'doctor-reports', 'Reports', '/reports', 'chart'),
      ],
    },
    {
      label: 'Settings',
      items: [
        myProfileMenuItem(),
        item(9202, 'doctor-theme', 'Theme', '/theme', 'palette'),
        item(9203, 'doctor-support', 'Support', '/doctor/support', 'alert'),
      ],
    },
  ]
}

export function myProfileMenuItem(): MenuItem {
  return item(9299, 'my-profile', 'My Profile', '/profile', 'user')
}

export function myThemeMenuItem(platform = false): MenuItem {
  return platform
    ? item(9301, 'platform-theme', 'Theme', '/platform/theme', 'palette')
    : item(9300, 'user-theme', 'Theme', '/theme', 'palette')
}

export function mySupportMenuItem(): MenuItem {
  return item(9302, 'account-support', 'Support', '/admin/support', 'alert')
}

export function doctorMenuFlat(): MenuItem[] {
  return doctorNavSections().flatMap((section) => section.items)
}

export function isDoctorRole(primaryRole: string | null | undefined) {
  if (!primaryRole) return false
  const name = primaryRole.trim().toLowerCase()
  return name === 'doctor' || name.includes('doctor')
}
