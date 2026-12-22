import type { MenuItem } from '../api'
import { PrescriptionIcon } from './PrescriptionIcon'

const glyphs: Record<string, string[]> = {
  dashboard: ['M4 10.5 12 4l8 6.5', 'M6 10v9h12v-9', 'M10 19v-5h4v5'],
  building: ['M4 21V5h10v16', 'M14 9h6v12', 'M8 8h2', 'M8 12h2', 'M8 16h2', 'M3 21h18'],
  layers: ['M12 3l9 5-9 5-9-5 9-5z', 'M3 12l9 5 9-5', 'M3 17l9 5 9-5'],
  boxes: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
  puzzle: ['M8 4h4v3a2 2 0 1 0 0 4v2H8a2 2 0 1 1 0-4V4z', 'M14 10h6v4h-3a2 2 0 1 0 0 4h-3v-3h-2'],
  repeat: ['M17 2l4 4-4 4', 'M3 11V8a4 4 0 0 1 4-4h14', 'M7 22l-4-4 4-4', 'M21 13v3a4 4 0 0 1-4 4H3'],
  file: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5', 'M8 13h8', 'M8 17h5'],
  shield: ['M12 3l8 3v6c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V6z', 'M9 12l2 2 4-4'],
  medicalShield: ['M12 3l8 3v5c0 4-2.7 6.8-8 9-5.3-2.2-8-5-8-9V6z', 'M12 8v7', 'M8.5 11.5h7'],
  key: ['M8 15a4 4 0 1 1 0-8 4 4 0 0 1 0 8z', 'M11 12h10', 'M17 12v3', 'M20 12v2'],
  palette: ['M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 0-4h-1a2 2 0 0 1-2-2 5 5 0 0 1 5-5h1a4 4 0 0 0 0-7z', 'M7.5 10.5h.01', 'M9.5 7.5h.01', 'M14.5 7.5h.01'],
  users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  user: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  doctor: ['M6 3v6a4 4 0 0 0 8 0V3', 'M6 4H4', 'M14 4h2', 'M10 13v1a5 5 0 0 0 5 5h1', 'M19 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4'],
  briefcase: ['M3 8h18v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2', 'M3 13h18'],
  calendar: ['M4 5h16v15H4z', 'M4 9h16', 'M8 3v4', 'M16 3v4'],
  check: ['M9 11l3 3L22 4', 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11'],
  receipt: ['M6 3h12v18l-2-1-2 1-2-1-2 1-2-1-2 1z', 'M9 8h6', 'M9 12h6'],
  wallet: ['M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M3 7l2-3h12', 'M16 14h4'],
  landmark: ['M3 10h18', 'M5 10v8', 'M10 10v8', 'M14 10v8', 'M19 10v8', 'M2 21h20', 'M12 3l10 7H2z'],
  chart: ['M4 19V5', 'M4 19h16', 'M8 16v-5', 'M12 16V8', 'M16 16v-3'],
  settings: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'],
  badge: ['M12 15l-6 3V5h12v13z', 'M9 8h6'],
  scroll: ['M8 4h11v14a3 3 0 0 1-3 3H8', 'M8 4a3 3 0 0 0-3 3v12', 'M5 7h3', 'M11 9h5', 'M11 13h5'],
  spark: ['M12 3l1.6 5.2L19 10l-5.4 1.8L12 17l-1.6-5.2L5 10l5.4-1.8z', 'M18 15l.6 2 2 .6-2 .6-.6 2-.6-2-2-.6 2-.6z'],
  kanban: ['M4 4h5v16H4z', 'M10 4h5v10h-5z', 'M16 4h4v7h-4z'],
  globe: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M3 12h18', 'M12 3c2.5 2.8 2.5 15.2 0 18', 'M12 3c-2.5 2.8-2.5 15.2 0 18'],
  inbox: ['M3 13l3-8h12l3 8v6H3z', 'M3 13h5l2 3h4l2-3h5'],
  flag: ['M5 21V4', 'M5 4h11l-2 4 2 4H5'],
  message: ['M21 12a8 8 0 0 1-11.5 7.2L3 21l1.8-5.5A8 8 0 1 1 21 12z'],
  scale: ['M12 3v18', 'M6 21h12', 'M4 7h16', 'M7 7l-3 6h6z', 'M17 7l-3 6h6z'],
  phone: ['M6 3h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z'],
  mail: ['M4 6h16v12H4z', 'M4 7l8 6 8-6'],
  video: ['M3 7h12v10H3z', 'M15 11l6-3v8l-6-3z'],
  gavel: ['M14 13l6-6', 'M9 8l5 5', 'M3 21h8', 'M8 14l-4 4'],
  filePlus: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5', 'M12 12v6', 'M9 15h6'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v6l4 2'],
  timer: ['M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M12 9v4', 'M9 3h6', 'M12 3v2'],
  coins: ['M12 6c4 0 8-1 8-2.5S16 1 12 1 4 2 4 3.5 8 6 12 6z', 'M4 3.5V8c0 1.5 4 2.5 8 2.5s8-1 8-2.5', 'M4 8v4.5C4 14 8 15 12 15s8-1 8-2.5V8', 'M4 12.5V17c0 1.5 4 2.5 8 2.5s8-1 8-2.5v-4.5'],
  pin: ['M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11z', 'M12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  alert: ['M12 3l10 18H2z', 'M12 9v5', 'M12 17h.01'],
  checkCircle: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8 12l3 3 5-6'],
  shieldOff: ['M12 3l8 3v6c0 2-.7 3.7-1.8 5.2', 'M5 8.2V6L12 3l2 .7', 'M4 4l16 16', 'M7 14c.8 2 2.4 3.6 5 4.8'],
  history: ['M3 12a9 9 0 1 0 3-6.7', 'M3 4v5h5', 'M12 7v6l4 2'],
  database: ['M12 4c4 0 8 1 8 2.5S16 9 12 9 4 8 4 6.5 8 4 12 4z', 'M4 6.5V12c0 1.5 4 2.5 8 2.5s8-1 8-2.5V6.5', 'M4 12v5.5C4 19 8 20 12 20s8-1 8-2.5V12'],
  branch: ['M6 4v16', 'M6 8h8a4 4 0 0 1 0 8H6', 'M18 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  compass: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M14.5 9.5l-1.2 4.8-4.8 1.2 1.2-4.8z'],
  upload: ['M12 16V4', 'M7 8l5-5 5 5', 'M5 20h14'],
  link: ['M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.1', 'M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.1'],
  dot: ['M12 12h.01'],
  enquiry: ['M21 12a8 8 0 0 1-11.5 7.2L3 21l1.8-5.5A8 8 0 1 1 21 12z', 'M9.5 9a2.5 2.5 0 1 1 3.2 2.4c-.7.3-1.2.9-1.2 1.8', 'M11.5 16.5h.01'],
  plan: ['M9 4h6a2 2 0 0 1 2 2v14H7V6a2 2 0 0 1 2-2z', 'M9 4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2', 'M10 11h4', 'M10 15h4'],
  stethoscope: ['M6 3v6a4 4 0 0 0 8 0V3', 'M6 4H4', 'M14 4h2', 'M10 13v2a5 5 0 0 0 10 0v-1', 'M20 11a2 2 0 1 0 0 4 2 2 0 0 0 0-4'],
  clipboard: ['M9 4h6a2 2 0 0 1 2 2v1h3v14H4V7h3V6a2 2 0 0 1 2-2z', 'M9 4v3h6V4', 'M8 12h8', 'M8 16h6'],
  clipboardCheck: ['M9 4h6a2 2 0 0 1 2 2v1h3v14H4V7h3V6a2 2 0 0 1 2-2z', 'M9 4v3h6V4', 'M8 14l2 2 5-5'],
  hospital: ['M4 21V5h16v16', 'M8 9h2', 'M14 9h2', 'M8 13h2', 'M14 13h2', 'M10 21v-4h4v4', 'M12 2v3', 'M10.5 3.5h3'],
  pill: ['M7 17a5 5 0 0 1 0-7l3-3a5 5 0 0 1 7 7l-3 3a5 5 0 0 1-7 0z', 'M9 9l6 6'],
  microscope: ['M7 3l5 5', 'M6 8l4-4 4 4-4 4z', 'M11 11l-2 2', 'M13 13a5 5 0 0 1-5 5', 'M5 21h14', 'M17 17h2a3 3 0 0 1 3 3v1'],
  tag: ['M20 13 13 20 3 10V4h6z', 'M7 7h.01'],
  ruler: ['M3 7l4-4 14 14-4 4z', 'M7 7l2-2', 'M10 10l2-2', 'M13 13l2-2', 'M16 16l2-2'],
  folder: ['M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M3 9h18'],
  sliders: ['M4 6h9', 'M17 6h3', 'M4 12h3', 'M11 12h9', 'M4 18h9', 'M17 18h3', 'M13 4v4', 'M7 10v4', 'M13 16v4'],
  tube: ['M9 3h6', 'M10 3v11l-4 5a2 2 0 0 0 2 3h8a2 2 0 0 0 2-3l-4-5V3', 'M8 17h8'],
  calendarCheck: ['M4 5h16v15H4z', 'M4 9h16', 'M8 3v4', 'M16 3v4', 'm9 15 2 2 4-4'],
  chartLine: ['M4 19V5', 'M4 19h16', 'm7 15 4-5 3 3 5-7'],
  bed: ['M3 19V5', 'M3 16h18v3', 'M3 11h18v5', 'M6 11V8a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3', 'M15 11V9a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2'],
  medicineMaster: ['M8 3h8', 'M9 3v3l-2 2v12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V8l-2-2V3', 'M8 11h8', 'M12 13v4', 'M10 15h4'],
  prescriptionSettings: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5', 'M8 13h2', 'M8 17h2', 'M14 13h3', 'M14 17h3'],
}

const byCode: Record<string, string> = {
  overview: 'dashboard',
  dashboard: 'dashboard',
  tenants: 'building',
  organisations: 'building',
  plans: 'layers',
  modules: 'boxes',
  'plan-modules': 'puzzle',
  'plan modules': 'puzzle',
  subscriptions: 'repeat',
  invoices: 'file',
  invoice: 'file',
  admins: 'shield',
  permissions: 'key',
  theme: 'palette',
  contacts: 'users',
  matters: 'briefcase',
  documents: 'file',
  calendar: 'calendar',
  tasks: 'check',
  billing: 'receipt',
  payments: 'wallet',
  finance: 'landmark',
  inventory: 'boxes',
  trust: 'scale',
  reports: 'chart',
  settings: 'settings',
  users: 'user',
  roles: 'badge',
  audit: 'scroll',
  'audit-log': 'scroll',
  assistant: 'spark',
  'ai-assistant': 'spark',
  'ai assistant': 'spark',
  'doctor-dashboard': 'dashboard',
  'doctor-today': 'timer',
  'doctor-appointments': 'calendarCheck',
  'doctor-consultations': 'stethoscope',
  'doctor-medicine-master': 'medicineMaster',
  'doctor-patients': 'users',
  'doctor-rx': 'prescription',
  prescriptions: 'prescription',
  prescription: 'prescription',
  'doctor-rx-settings': 'prescriptionSettings',
  'doctor-invoices': 'receipt',
  'doctor-attendance': 'check',
  'doctor-schedule-setup': 'clock',
  'doctor-reports': 'chartLine',
  'doctor-profile': 'user',
  'doctor-theme': 'palette',
  'doctor-support': 'alert',
  "today's schedule": 'timer',
  'my appointments': 'calendarCheck',
  'my patients': 'users',
  rx: 'prescription',
  'prescription setting': 'prescriptionSettings',
  'prescription settings': 'prescriptionSettings',
  'prescription setup': 'prescriptionSettings',
  'my attendance': 'check',
  'schedule setup': 'clock',
  'my profile': 'user',
  support: 'alert',
  projects: 'kanban',
  website: 'globe',
  websites: 'globe',
  'web-builder': 'globe',
  'web builder': 'globe',
  webbuilder: 'globe',
  intake: 'inbox',
  leads: 'inbox',
  conflicts: 'flag',
  communications: 'message',
  log: 'scroll',
  court: 'scale',
  courts: 'scale',
  calls: 'phone',
  emails: 'mail',
  meetings: 'video',
  hearings: 'gavel',
  filings: 'filePlus',
  deadlines: 'clock',
  time: 'timer',
  expenses: 'coins',
  clinical: 'medicalShield',
  patients: 'users',
  appointments: 'calendar',
  consultations: 'stethoscope',
  enquiries: 'enquiry',
  enquiry: 'enquiry',
  admissions: 'hospital',
  facility: 'building',
  departments: 'layers',
  doctors: 'doctor',
  doctor: 'doctor',
  duties: 'clock',
  'referring-doctors': 'branch',
  wards: 'bed',
  beds: 'boxes',
  resources: 'kanban',
  laboratory: 'microscope',
  categories: 'tag',
  tests: 'file',
  parameters: 'database',
  ranges: 'ruler',
  panels: 'layers',
  orders: 'inbox',
  'order-items': 'filePlus',
  samples: 'tube',
  results: 'checkCircle',
  records: 'folder',
  messages: 'message',
  templates: 'mail',
  notifications: 'alert',
  versions: 'history',
  administration: 'sliders',
  sequences: 'repeat',
  phi: 'shield',
  converted: 'checkCircle',
  sources: 'database',
  clear: 'shield',
  potential: 'alert',
  waivers: 'file',
  prompts: 'message',
  history: 'history',
  timeline: 'branch',
  team: 'users',
  navigation: 'compass',
  publish: 'upload',
}

const byName: Record<string, string> = {
  ...Object.fromEntries(Object.keys(glyphs).map((name) => [name, name])),
  contacts: 'users',
  documents: 'file',
  tasks: 'check',
  billing: 'receipt',
  invoice: 'file',
  payments: 'wallet',
  finance: 'landmark',
  inventory: 'boxes',
  trust: 'landmark',
  reports: 'chart',
  audit: 'scroll',
  assistant: 'spark',
  projects: 'kanban',
  website: 'globe',
  intake: 'inbox',
  conflicts: 'flag',
  communications: 'message',
  court: 'scale',
}

export function assignMenuIcons(items: MenuItem[]) {
  const assigned = new Map<number, string>()
  const used = new Set<string>()
  const available = [...Object.keys(glyphs), 'prescription']
  const walk = (entries: MenuItem[]) => {
    entries.forEach((item) => {
      const preferred = choose(item)
      const icon = !used.has(preferred)
        ? preferred
        : available.find((candidate) => !used.has(candidate))
      if (!icon) throw new Error('The navigation icon set must contain a unique icon for every menu item.')
      used.add(icon)
      assigned.set(item.menuId, icon)
      walk(item.children ?? [])
    })
  }
  walk(items)
  return assigned
}

export function NavIcon({ name }: { name: string }) {
  if (name === 'prescription') {
    return (
      <span className="nav-icon">
        <PrescriptionIcon size={18} />
      </span>
    )
  }
  const paths = glyphs[name] ?? glyphs.dot
  return (
    <span className="nav-icon">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {paths.map((d, index) => <path key={index} d={d} />)}
      </svg>
    </span>
  )
}

function choose(item: MenuItem) {
  const label = item.label.trim().toLowerCase()
  const preferred = label === 'medicine master'
    ? 'medicineMaster'
    : ['prescription setting', 'prescription settings', 'prescription setup'].includes(label)
      ? 'prescriptionSettings'
    : byCode[item.menuCode] ?? byCode[label] ?? byName[item.iconName ?? ''] ?? 'dot'
  return preferred === 'prescription' || glyphs[preferred] ? preferred : 'dot'
}
