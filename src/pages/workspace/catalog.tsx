import { useState } from 'react'
import { JsonRecord } from '../../api'
import { dayValue, formatDay, formatWhen, idOrNull, money, numberValue, stamp, text, todayInput } from '../../format'
import { lookupDefault, lookupLabel, lookupStatusTone } from '../../lookups'
import { Field, LookupSource, RecordConfig, RecordPanel } from '../../RecordPanel'
import { TenantCurrencySetting } from './TenantCurrencySetting'
import '../../styles/pages/tenant-currency.css'

type Lookups = Record<string, JsonRecord[]>

const flag = (value: string) => value === 'true'
const now = () => new Date().toISOString()

const patient: LookupSource = { endpoint: '/api/Patients', idKey: 'patientId', label: (row) => text(row.displayName, 'Patient') }
const doctor: LookupSource = { endpoint: '/api/Doctors', idKey: 'doctorId', label: (row) => text(row.name, 'Doctor') }
const department: LookupSource = { endpoint: '/api/Departments', idKey: 'departmentId', label: (row) => text(row.name, 'Department') }
const branch: LookupSource = { endpoint: '/api/Branches', idKey: 'branchId', label: (row) => text(row.name, 'Branch') }
const ward: LookupSource = { endpoint: '/api/Wards', idKey: 'wardId', label: (row) => text(row.name, 'Ward') }
const bed: LookupSource = { endpoint: '/api/Beds', idKey: 'bedId', label: (row) => text(row.bedNumber, 'Bed') }
const user: LookupSource = { endpoint: '/api/Users', idKey: 'userId', label: (row) => `${text(row.firstName, '')} ${text(row.lastName, '')}`.trim() || text(row.email, 'User') }
const category: LookupSource = { endpoint: '/api/TestCategories', idKey: 'testCategoryId', label: (row) => text(row.name, 'Category') }
const test: LookupSource = { endpoint: '/api/Tests', idKey: 'testId', label: (row) => text(row.name, 'Test') }
const parameter: LookupSource = { endpoint: '/api/TestParameters', idKey: 'testParameterId', label: (row) => text(row.name, 'Parameter') }
const order: LookupSource = { endpoint: '/api/TestOrders', idKey: 'testOrderId', label: (row) => text(row.orderNumber, 'Order') }
const orderItem: LookupSource = { endpoint: '/api/TestOrderItems', idKey: 'testOrderItemId', label: (row) => `Item ${text(row.testOrderItemId)}` }
const appointment: LookupSource = { endpoint: '/api/Appointments', idKey: 'appointmentId', label: (row) => text(row.appointmentNumber, 'Appointment') }
const referring: LookupSource = { endpoint: '/api/ReferringDoctors', idKey: 'referringDoctorId', label: (row) => text(row.name, 'Doctor') }
const invoice: LookupSource = { endpoint: '/api/Invoices', idKey: 'invoiceId', label: (row) => text(row.invoiceNumber, 'Invoice') }
const payment: LookupSource = { endpoint: '/api/Payments', idKey: 'paymentId', label: (row) => text(row.reference, `Payment ${text(row.paymentId)}`) }
const document: LookupSource = { endpoint: '/api/Documents', idKey: 'documentId', label: (row) => text(row.name, 'Document') }
function show(source: LookupSource, bucket: string, id: unknown, lookups: Lookups, empty: string) {
  if (id === null || id === undefined || id === '') return empty
  const match = (lookups[bucket] ?? []).find((row) => String(row[source.idKey]) === String(id))
  return match ? source.label(match) : empty
}

function code(lookupCode: string, value: unknown) {
  return lookupLabel(lookupCode, value) || '—'
}

function pill(lookupCode: string, value: unknown, _good?: number[]) {
  return { text: lookupLabel(lookupCode, value) || '—', tone: lookupStatusTone(lookupCode, value) }
}

function activePill(row: JsonRecord) {
  return row.isActive ? { text: lookupLabel('record.state', 1), tone: 'green' as const } : { text: lookupLabel('record.state', 2) }
}

function userIsActive(row: JsonRecord) {
  return row.isActive === true || row.isActive === 'true'
}

function userStatusPill(row: JsonRecord) {
  const active = userIsActive(row)
  return active
    ? { text: lookupLabel('record.state', 1), tone: 'user-active' as const }
    : { text: lookupLabel('record.state', 2), tone: 'user-inactive' as const }
}

type Screen = { path: string; title: string; copy: string; panel: RecordConfig }

const hiddenTenantSettingKeys = new Set([
  'autoreleasenormalreports',
  'criticalvaluenotifyrolename',
  'paymentupiid',
  'webbuilderproject',
  'platformrolepageaccess',
  'aiassistantwidgetconfig',
])

function showTenantSetting(row: JsonRecord) {
  return !hiddenTenantSettingKeys.has(String(row.key ?? '').trim().toLowerCase())
}

function screen(path: string, title: string, copy: string, panel: RecordConfig): Screen {
  return { path, title, copy, panel }
}

const select = (name: string, label: string, lookupCode: string): Field => ({ type: 'select', name, label, lookupCode, defaultValue: 'lookup' })
const lookup = (name: string, label: string, source: string, required = false, emptyLabel?: string): Field => ({ type: 'lookup', name, label, source, required, emptyLabel })
const textField = (name: string, label: string, extra: Partial<Field> = {}): Field => ({ type: 'text', name, label, ...extra })

export const screens: Screen[] = [
  screen('/consultations', 'The visit itself.', 'Record who was seen, the complaint, and any follow-up.', {
    endpoint: '/api/Consultations', idKey: 'consultationId', lookups: { patient, doctor, department, appointment }, panelEyebrow: 'CLINICAL', panelTitle: 'Consultations', action: 'Add consultation',
    searchKeys: ['consultationNumber', 'chiefComplaint'], emptyTitle: 'No consultations yet', emptyCopy: 'Open a consultation when a patient is seen.',
    fields: [
      textField('consultationNumber', 'Consultation number', { required: true, placeholder: 'C-1001' }),
      lookup('patientId', 'Patient', 'patient', true),
      lookup('doctorId', 'Doctor', 'doctor'),
      lookup('departmentId', 'Department', 'department'),
      lookup('appointmentId', 'Appointment', 'appointment'),
      select('status', 'Status', 'consultation.status'),
      { type: 'datetime', name: 'startAt', label: 'Starts', required: true, defaultValue: 'now' },
      textField('chiefComplaint', 'Chief complaint', { full: true }),
      { type: 'date', name: 'followUpDate', label: 'Follow-up' },
      { type: 'textarea', name: 'notes', label: 'Notes', full: true },
      { type: 'checkbox', name: 'isSharedWithPatient', label: 'Share consultation notes and prescription with patient' },
    ],
    payload: (form) => ({
      consultationNumber: form.consultationNumber,
      patientId: Number(form.patientId),
      doctorId: idOrNull(form.doctorId),
      departmentId: idOrNull(form.departmentId),
      appointmentId: idOrNull(form.appointmentId),
      status: Number(form.status),
      startAt: stamp(form.startAt),
      chiefComplaint: form.chiefComplaint || null,
      followUpDate: dayValue(form.followUpDate) || null,
      notes: form.notes || null,
      isSharedWithPatient: flag(form.isSharedWithPatient),
      createdAt: now(),
    }),
    primary: (row) => text(row.consultationNumber, 'Consultation'),
    secondary: (row, lookups) => show(patient, 'patient', row.patientId, lookups, 'No patient'),
    detail: (row) => text(row.chiefComplaint, 'No complaint recorded'),
    meta: (row) => row.followUpDate ? `Follow-up ${formatDay(row.followUpDate)}` : formatWhen(row.startAt),
    pill: (row) => pill('consultation.status', row.status, [3]),
  }),
  screen('/enquiries', 'People asking to be seen.', 'Capture a name and message before they become a patient.', {
    endpoint: '/api/Enquiries', idKey: 'enquiryId', lookups: { patient }, panelEyebrow: 'CLINICAL', panelTitle: 'Enquiries', action: 'Add enquiry',
    searchKeys: ['name', 'phone', 'email', 'subject'], emptyTitle: 'No enquiries yet', emptyCopy: 'Log the first enquiry from the desk or the phone.',
    fields: [
      textField('name', 'Name', { required: true, full: true }),
      { type: 'tel', name: 'phone', label: 'Phone' },
      { type: 'email', name: 'email', label: 'Email' },
      textField('subject', 'Subject', { full: true }),
      { type: 'textarea', name: 'message', label: 'Message', full: true },
      select('source', 'Source', 'appointment.source'),
      select('status', 'Status', 'enquiry.status'),
      lookup('patientId', 'Patient', 'patient'),
    ],
    payload: (form) => ({
      name: form.name, phone: form.phone || null, email: form.email || null, subject: form.subject || null, message: form.message || null,
      source: Number(form.source), status: Number(form.status), patientId: idOrNull(form.patientId), createdAt: now(),
    }),
    primary: (row) => text(row.name, 'Enquiry'),
    secondary: (row) => text(row.subject, 'No subject'),
    detail: (row) => text(row.phone, text(row.email, 'No contact')),
    meta: (row) => formatDay(row.createdAt),
    pill: (row) => pill('enquiry.status', row.status, [3]),
  }),
  screen('/care-plans', 'Plans that stay with the patient.', 'Track an active plan, who owns it, and when it ends.', {
    endpoint: '/api/CarePlans', idKey: 'carePlanId', lookups: { patient, doctor }, panelEyebrow: 'CLINICAL', panelTitle: 'Care plans', action: 'Add care plan',
    searchKeys: ['title'], emptyTitle: 'No care plans yet', emptyCopy: 'Start a plan for a patient who needs ongoing care.',
    fields: [
      textField('title', 'Title', { required: true, full: true, placeholder: 'Post-op follow-up' }),
      lookup('patientId', 'Patient', 'patient', true),
      lookup('doctorId', 'Doctor', 'doctor'),
      select('status', 'Status', 'care.status'),
      { type: 'date', name: 'startDate', label: 'Starts', required: true, defaultValue: 'today' },
      { type: 'date', name: 'endDate', label: 'Ends' },
      { type: 'textarea', name: 'notes', label: 'Notes', full: true },
    ],
    payload: (form) => ({
      title: form.title, patientId: Number(form.patientId), doctorId: idOrNull(form.doctorId), status: Number(form.status),
      startDate: dayValue(form.startDate, todayInput()), endDate: dayValue(form.endDate) || null, notes: form.notes || null, createdAt: now(),
    }),
    primary: (row) => text(row.title, 'Care plan'),
    secondary: (row, lookups) => show(patient, 'patient', row.patientId, lookups, 'No patient'),
    detail: (row, lookups) => show(doctor, 'doctor', row.doctorId, lookups, 'No doctor'),
    meta: (row) => formatDay(row.startDate),
    pill: (row) => pill('care.status', row.status, [1, 2]),
  }),
  screen('/admissions', 'Who is on the ward.', 'Admit a patient to a ward and bed, then record the discharge.', {
    endpoint: '/api/Admissions', idKey: 'admissionId', lookups: { patient, ward, bed, doctor }, panelEyebrow: 'CLINICAL', panelTitle: 'Admissions', action: 'Admit patient',
    searchKeys: ['reason'], emptyTitle: 'No admissions yet', emptyCopy: 'Admit a patient when a bed is needed.',
    fields: [
      lookup('patientId', 'Patient', 'patient', true),
      lookup('wardId', 'Ward', 'ward', true),
      lookup('bedId', 'Bed', 'bed'),
      lookup('doctorId', 'Doctor', 'doctor'),
      select('status', 'Status', 'admission.status'),
      { type: 'datetime', name: 'admittedAt', label: 'Admitted', required: true, defaultValue: 'now' },
      textField('reason', 'Reason', { full: true }),
      { type: 'textarea', name: 'notes', label: 'Notes', full: true },
    ],
    payload: (form) => ({
      patientId: Number(form.patientId), wardId: Number(form.wardId), bedId: idOrNull(form.bedId), doctorId: idOrNull(form.doctorId),
      status: Number(form.status), admittedAt: stamp(form.admittedAt), reason: form.reason || null, notes: form.notes || null, createdAt: now(),
    }),
    primary: (row, lookups) => show(patient, 'patient', row.patientId, lookups, 'Patient'),
    secondary: (row, lookups) => show(ward, 'ward', row.wardId, lookups, 'No ward'),
    detail: (row) => text(row.reason, 'No reason recorded'),
    meta: (row) => formatWhen(row.admittedAt),
    pill: (row) => pill('admission.status', row.status, [1]),
  }),
  screen('/departments', 'How the clinic is organised.', 'Name the departments doctors and visits belong to.', {
    endpoint: '/api/Departments', idKey: 'departmentId', panelEyebrow: 'FACILITY', panelTitle: 'Departments', action: 'Add department',
    searchKeys: ['name', 'code'], emptyTitle: 'No departments yet', emptyCopy: 'Add a department such as Pathology or OPD.',
    fields: [textField('name', 'Name', { required: true, full: true }), textField('code', 'Code'), { type: 'textarea', name: 'description', label: 'Description', full: true }, { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true' }],
    payload: (form) => ({ name: form.name, code: form.code || null, description: form.description || null, isActive: flag(form.isActive) }),
    primary: (row) => text(row.name, 'Department'),
    secondary: (row) => text(row.code, 'No code'),
    detail: (row) => text(row.description, 'No description'),
    meta: () => 'Department',
    pill: activePill,
  }),
  screen('/doctors', 'Clinicians on the roster.', 'Keep qualification, fee, and registration with each doctor.', {
    endpoint: '/api/Doctors', idKey: 'doctorId', lookups: { department }, panelEyebrow: 'FACILITY', panelTitle: 'Doctors',
    toastFeedback: true,
    preserveFieldsOnUpdate: ['specialty', 'userId'],
    summary: (rows, loading) => {
      const activeCount = rows.filter(userIsActive).length
      const inactiveCount = rows.length - activeCount
      return (
        <div className="user-status-summary" aria-label="Doctor status counts">
          <div className="user-status-card is-active">
            <span className="user-status-label"><i aria-hidden="true" />Active doctors</span>
            <strong>{loading ? '…' : activeCount}</strong>
          </div>
          <div className="user-status-card is-inactive">
            <span className="user-status-label"><i aria-hidden="true" />Inactive doctors</span>
            <strong>{loading ? '…' : inactiveCount}</strong>
          </div>
        </div>
      )
    },
    searchKeys: ['name', 'qualification', 'registrationNumber'], emptyTitle: 'No doctors yet', emptyCopy: 'Add the clinicians who see patients.',
    fields: [
      textField('name', 'Name', { required: true, full: true, truncate: true }),
      lookup('departmentId', 'Department', 'department', true),
      textField('qualification', 'Qualification', { required: true, truncate: true }),
      textField('registrationNumber', 'Registration', { required: true }),
      { type: 'tel', name: 'phone', label: 'Phone (10 digits)', required: true, maxLength: 10, pattern: '[0-9]{10}', title: 'Enter a 10-digit mobile number.' },
      { type: 'email', name: 'email', label: 'Email', required: true, truncate: true },
      { type: 'number', name: 'consultationFee', label: 'Fee', required: true, step: '0.01', defaultValue: '0' },
      { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true', showInTable: false },
    ],
    payload: (form) => ({
      name: form.name, departmentId: idOrNull(form.departmentId),
      qualification: form.qualification, registrationNumber: form.registrationNumber, phone: form.phone, email: form.email,
      consultationFee: numberValue(form.consultationFee), isActive: flag(form.isActive), createdAt: now(),
    }),
    primary: (row) => text(row.name, 'Doctor'),
    secondary: (row) => text(row.qualification, 'No qualification'),
    detail: (row) => money(row.consultationFee),
    meta: (row) => text(row.registrationNumber, 'No registration'),
  }),
  screen('/doctor-duties', 'Who is on today.', 'Assign a doctor to a date and a department.', {
    endpoint: '/api/DoctorDuties', idKey: 'doctorDutyId', lookups: { doctor, department }, panelEyebrow: 'FACILITY', panelTitle: 'Doctor duties', action: 'Add duty',
    searchKeys: [], emptyTitle: 'No duties yet', emptyCopy: 'Put a doctor on the duty list.',
    fields: [
      lookup('doctorId', 'Doctor', 'doctor', true),
      lookup('departmentId', 'Department', 'department'),
      { type: 'date', name: 'dutyDate', label: 'Date', required: true, defaultValue: 'today' },
      { type: 'time', name: 'startAt', label: 'From' },
      { type: 'time', name: 'endAt', label: 'To' },
    ],
    payload: (form) => ({ doctorId: Number(form.doctorId), departmentId: idOrNull(form.departmentId), dutyDate: dayValue(form.dutyDate, todayInput()), startAt: form.startAt || null, endAt: form.endAt || null }),
    primary: (row, lookups) => show(doctor, 'doctor', row.doctorId, lookups, 'Doctor'),
    secondary: (row, lookups) => show(department, 'department', row.departmentId, lookups, 'No department'),
    detail: (row) => formatDay(row.dutyDate),
    meta: (row) => [row.startAt, row.endAt].filter(Boolean).join(' – ') || 'All day',
  }),
  screen('/referring-doctors', 'Doctors who send patients in.', 'Keep the outside clinic, specialty, and commission on file.', {
    endpoint: '/api/ReferringDoctors', idKey: 'referringDoctorId', panelEyebrow: 'FACILITY', panelTitle: 'Referring doctors', action: 'Add referring doctor',
    searchKeys: ['name', 'clinicName', 'specialty'], emptyTitle: 'No referring doctors yet', emptyCopy: 'Add a doctor who refers patients to the clinic.',
    fields: [
      textField('name', 'Name', { required: true, full: true }),
      textField('clinicName', 'Clinic'),
      textField('specialty', 'Specialty'),
      textField('qualification', 'Qualification'),
      { type: 'tel', name: 'phone', label: 'Phone' },
      { type: 'email', name: 'email', label: 'Email' },
      textField('city', 'City'),
      { type: 'number', name: 'commissionPercent', label: 'Commission %', step: '0.01' },
      { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true' },
    ],
    payload: (form) => ({
      name: form.name, clinicName: form.clinicName || null, specialty: form.specialty || null, qualification: form.qualification || null,
      phone: form.phone || null, email: form.email || null, city: form.city || null,
      commissionPercent: form.commissionPercent ? numberValue(form.commissionPercent) : null, isActive: flag(form.isActive), createdAt: now(),
    }),
    primary: (row) => text(row.name, 'Doctor'),
    secondary: (row) => text(row.clinicName, text(row.specialty, 'Referring doctor')),
    detail: (row) => text(row.phone, text(row.email, 'No contact')),
    meta: (row) => text(row.city, 'No city'),
    pill: activePill,
  }),
  screen('/wards', 'Where patients stay.', 'A ward belongs to a branch and has a capacity.', {
    endpoint: '/api/Wards', idKey: 'wardId', lookups: { branch }, panelEyebrow: 'FACILITY', panelTitle: 'Wards', action: 'Add ward',
    searchKeys: ['name', 'wardType'], emptyTitle: 'No wards yet', emptyCopy: 'Add a ward before beds can be assigned.',
    fields: [
      textField('name', 'Name', { required: true }),
      lookup('branchId', 'Branch', 'branch'),
      textField('wardType', 'Type', { placeholder: 'General' }),
      { type: 'number', name: 'capacity', label: 'Capacity', required: true, defaultValue: '1' },
      { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true' },
    ],
    payload: (form) => ({ name: form.name, branchId: idOrNull(form.branchId), wardType: form.wardType || null, capacity: numberValue(form.capacity) || 1, isActive: flag(form.isActive) }),
    primary: (row) => text(row.name, 'Ward'),
    secondary: (row) => text(row.wardType, 'Ward'),
    detail: (row, lookups) => show(branch, 'branch', row.branchId, lookups, 'No branch'),
    meta: (row) => `${text(row.capacity, '0')} beds`,
    pill: activePill,
  }),
  screen('/beds', 'Beds inside each ward.', 'Give every bed a number and a status.', {
    endpoint: '/api/Beds', idKey: 'bedId', lookups: { ward }, panelEyebrow: 'FACILITY', panelTitle: 'Beds', action: 'Add bed',
    searchKeys: ['bedNumber'], emptyTitle: 'No beds yet', emptyCopy: 'Add a bed to a ward.',
    fields: [lookup('wardId', 'Ward', 'ward', true), textField('bedNumber', 'Bed number', { required: true }), select('status', 'Status', 'bed.status')],
    payload: (form) => ({ wardId: Number(form.wardId), bedNumber: form.bedNumber, status: Number(form.status) }),
    primary: (row) => text(row.bedNumber, 'Bed'),
    secondary: (row, lookups) => show(ward, 'ward', row.wardId, lookups, 'No ward'),
    detail: () => 'Bed',
    meta: (row) => code('bed.status', row.status),
    pill: (row) => pill('bed.status', row.status, [1]),
  }),
  screen('/resources', 'Rooms and collection slots.', 'A resource sits on a branch and sets the slot length.', {
    endpoint: '/api/Resources', idKey: 'resourceId', lookups: { branch }, panelEyebrow: 'FACILITY', panelTitle: 'Resources', action: 'Add resource',
    searchKeys: ['name'], emptyTitle: 'No resources yet', emptyCopy: 'Add a room or collector the diary can book.',
    fields: [
      textField('name', 'Name', { required: true }),
      lookup('branchId', 'Branch', 'branch', true),
      select('resourceType', 'Type', 'resource.type'),
      { type: 'number', name: 'slotMinutes', label: 'Slot minutes', defaultValue: '15' },
      { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true' },
    ],
    payload: (form) => ({ name: form.name, branchId: Number(form.branchId), resourceType: Number(form.resourceType), slotMinutes: numberValue(form.slotMinutes) || 15, isActive: flag(form.isActive) }),
    primary: (row) => text(row.name, 'Resource'),
    secondary: (row, lookups) => show(branch, 'branch', row.branchId, lookups, 'No branch'),
    detail: (row) => `${text(row.slotMinutes, '15')} min`,
    meta: () => 'Resource',
    pill: activePill,
  }),
  screen('/lab/categories', 'How tests are grouped.', 'Categories keep the catalogue easy to scan.', {
    endpoint: '/api/TestCategories', idKey: 'testCategoryId', panelEyebrow: 'LABORATORY', panelTitle: 'Test categories', action: 'Add category',
    searchKeys: ['name'], emptyTitle: 'No categories yet', emptyCopy: 'Add a category before tests.',
    fields: [textField('name', 'Name', { required: true }), select('categoryType', 'Type', 'lab.category'), { type: 'number', name: 'displayOrder', label: 'Order', defaultValue: '0' }, { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true' }],
    payload: (form) => ({ name: form.name, categoryType: Number(form.categoryType), displayOrder: numberValue(form.displayOrder), isActive: flag(form.isActive) }),
    primary: (row) => text(row.name, 'Category'),
    secondary: () => 'Test category',
    detail: (row) => `Order ${text(row.displayOrder, '0')}`,
    meta: () => 'Catalogue',
    pill: activePill,
  }),
  screen('/lab/tests', 'What the lab can run.', 'Each test has a code, a price, and a sample type.', {
    endpoint: '/api/Tests', idKey: 'testId', lookups: { category }, panelEyebrow: 'LABORATORY', panelTitle: 'Tests', action: 'Add test',
    searchKeys: ['name', 'testCode', 'sampleType'], emptyTitle: 'No tests yet', emptyCopy: 'Add a test to the catalogue.',
    fields: [
      lookup('testCategoryId', 'Category', 'category', true),
      textField('testCode', 'Code', { required: true, placeholder: 'CBC' }),
      textField('name', 'Name', { required: true, full: true }),
      textField('sampleType', 'Sample type'),
      textField('containerType', 'Container'),
      { type: 'number', name: 'price', label: 'Price', required: true, step: '0.01', defaultValue: '0' },
      { type: 'number', name: 'taxRate', label: 'Tax rate', step: '0.01', defaultValue: '0' },
      { type: 'number', name: 'turnaroundHours', label: 'Turnaround hours' },
      { type: 'checkbox', name: 'isPanel', label: 'This test is a panel' },
      { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true' },
    ],
    payload: (form) => ({
      testCategoryId: Number(form.testCategoryId), testCode: form.testCode, name: form.name, resultFormat: 1, isPanel: flag(form.isPanel),
      sampleType: form.sampleType || null, containerType: form.containerType || null, turnaroundHours: idOrNull(form.turnaroundHours),
      price: numberValue(form.price), taxRate: numberValue(form.taxRate), isActive: flag(form.isActive), createdAt: now(),
    }),
    primary: (row) => text(row.name, 'Test'),
    secondary: (row) => text(row.testCode, 'No code'),
    detail: (row) => money(row.price),
    meta: (row) => text(row.sampleType, 'No sample type'),
    pill: activePill,
  }),
  screen('/lab/parameters', 'Values a test reports.', 'Parameters sit on a test and describe the result.', {
    endpoint: '/api/TestParameters', idKey: 'testParameterId', lookups: { test }, panelEyebrow: 'LABORATORY', panelTitle: 'Parameters', action: 'Add parameter',
    searchKeys: ['name', 'unit'], emptyTitle: 'No parameters yet', emptyCopy: 'Add a parameter to a test.',
    fields: [
      lookup('testId', 'Test', 'test', true),
      textField('name', 'Name', { required: true }),
      textField('unit', 'Unit', { placeholder: 'g/dL' }),
      select('resultType', 'Result type', 'lab.resultType'),
      { type: 'number', name: 'displayOrder', label: 'Order', defaultValue: '0' },
      { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true' },
    ],
    payload: (form) => ({ testId: Number(form.testId), name: form.name, unit: form.unit || null, resultType: Number(form.resultType), displayOrder: numberValue(form.displayOrder), isActive: flag(form.isActive) }),
    primary: (row) => text(row.name, 'Parameter'),
    secondary: (row, lookups) => show(test, 'test', row.testId, lookups, 'No test'),
    detail: (row) => text(row.unit, 'No unit'),
    meta: () => 'Parameter',
    pill: activePill,
  }),
  screen('/lab/ranges', 'What a normal result looks like.', 'Ranges belong to a parameter and can vary by sex and age.', {
    endpoint: '/api/TestReferenceRanges', idKey: 'testReferenceRangeId', lookups: { parameter }, panelEyebrow: 'LABORATORY', panelTitle: 'Reference ranges', action: 'Add range',
    searchKeys: ['rangeText'], emptyTitle: 'No ranges yet', emptyCopy: 'Add a reference range for a parameter.',
    fields: [
      lookup('testParameterId', 'Parameter', 'parameter', true),
      { type: 'select', name: 'sex', label: 'Sex', lookupCode: 'patient.sex', emptyLabel: 'Any', defaultValue: '' },
      { type: 'number', name: 'ageMinYears', label: 'Age from', step: '0.1' },
      { type: 'number', name: 'ageMaxYears', label: 'Age to', step: '0.1' },
      { type: 'number', name: 'lowValue', label: 'Low', step: '0.01' },
      { type: 'number', name: 'highValue', label: 'High', step: '0.01' },
      textField('rangeText', 'Range text', { full: true }),
    ],
    payload: (form) => ({
      testParameterId: Number(form.testParameterId), sex: form.sex ? Number(form.sex) : null,
      ageMinYears: form.ageMinYears ? numberValue(form.ageMinYears) : null, ageMaxYears: form.ageMaxYears ? numberValue(form.ageMaxYears) : null,
      lowValue: form.lowValue ? numberValue(form.lowValue) : null, highValue: form.highValue ? numberValue(form.highValue) : null, rangeText: form.rangeText || null,
    }),
    primary: (row, lookups) => show(parameter, 'parameter', row.testParameterId, lookups, 'Range'),
    secondary: (row) => text(row.rangeText, 'Numeric range'),
    detail: (row) => [row.lowValue, row.highValue].every((value) => value === null || value === undefined) ? 'No bounds' : `${text(row.lowValue, '—')} – ${text(row.highValue, '—')}`,
    meta: () => 'Reference range',
  }),
  screen('/lab/panels', 'Tests that contain other tests.', 'A panel points at the child tests it includes.', {
    endpoint: '/api/TestPanelItems', idKey: 'testPanelItemId', lookups: { test }, panelEyebrow: 'LABORATORY', panelTitle: 'Panels', action: 'Add panel item',
    searchKeys: [], emptyTitle: 'No panel items yet', emptyCopy: 'Link a child test to a panel.',
    fields: [lookup('panelTestId', 'Panel', 'test', true), lookup('childTestId', 'Child test', 'test', true), { type: 'number', name: 'displayOrder', label: 'Order', defaultValue: '0' }],
    payload: (form) => ({ panelTestId: Number(form.panelTestId), childTestId: Number(form.childTestId), displayOrder: numberValue(form.displayOrder) }),
    primary: (row, lookups) => show(test, 'test', row.panelTestId, lookups, 'Panel'),
    secondary: (row, lookups) => show(test, 'test', row.childTestId, lookups, 'Child test'),
    detail: (row) => `Order ${text(row.displayOrder, '0')}`,
    meta: () => 'Panel item',
  }),
  screen('/lab/orders', 'Work requested for a patient.', 'An order names the patient, branch, and when it was placed.', {
    endpoint: '/api/TestOrders', idKey: 'testOrderId', lookups: { patient, branch, appointment, referring }, panelEyebrow: 'LABORATORY', panelTitle: 'Test orders', action: 'Add order',
    searchKeys: ['orderNumber', 'clinicalHistory'], emptyTitle: 'No orders yet', emptyCopy: 'Place an order to start the lab work.',
    fields: [
      textField('orderNumber', 'Order number', { required: true, placeholder: 'O-1001' }),
      lookup('patientId', 'Patient', 'patient', true),
      lookup('branchId', 'Branch', 'branch', true),
      lookup('appointmentId', 'Appointment', 'appointment'),
      lookup('referringDoctorId', 'Referring doctor', 'referring'),
      select('collectionType', 'Collection', 'order.collection'),
      select('priority', 'Priority', 'order.priority'),
      select('status', 'Status', 'order.status'),
      { type: 'datetime', name: 'orderedAt', label: 'Ordered', required: true, defaultValue: 'now' },
      { type: 'date', name: 'collectionDate', label: 'Requested collection date' },
      { type: 'time', name: 'collectionTime', label: 'Requested collection time' },
      { type: 'textarea', name: 'collectionAddress', label: 'Home collection address', full: true },
      { type: 'textarea', name: 'clinicalHistory', label: 'Clinical history', full: true },
    ],
    payload: (form) => ({
      orderNumber: form.orderNumber, patientId: Number(form.patientId), branchId: Number(form.branchId), appointmentId: idOrNull(form.appointmentId),
      referringDoctorId: idOrNull(form.referringDoctorId), collectionType: Number(form.collectionType), priority: Number(form.priority), status: Number(form.status),
      orderedAt: stamp(form.orderedAt), collectionDate: form.collectionDate || null, collectionTime: form.collectionTime || null,
      collectionAddress: form.collectionAddress || null, clinicalHistory: form.clinicalHistory || null, createdAt: now(),
    }),
    primary: (row) => text(row.orderNumber, 'Order'),
    secondary: (row, lookups) => show(patient, 'patient', row.patientId, lookups, 'No patient'),
    detail: (row) => formatWhen(row.orderedAt),
    meta: (row, lookups) => show(branch, 'branch', row.branchId, lookups, 'No branch'),
    pill: (row) => pill('order.status', row.status, [4]),
  }),
  screen('/lab/order-items', 'Tests on an order.', 'Each line is one test, with its price and status.', {
    endpoint: '/api/TestOrderItems', idKey: 'testOrderItemId', lookups: { order, test }, panelEyebrow: 'LABORATORY', panelTitle: 'Order items', action: 'Add item',
    searchKeys: [], emptyTitle: 'No order items yet', emptyCopy: 'Add a test to an order.',
    fields: [lookup('testOrderId', 'Order', 'order', true), lookup('testId', 'Test', 'test', true), { type: 'number', name: 'price', label: 'Price', step: '0.01', defaultValue: '0' }, { type: 'number', name: 'discountAmount', label: 'Discount', step: '0.01', defaultValue: '0' }, select('status', 'Status', 'order.status')],
    payload: (form) => ({ testOrderId: Number(form.testOrderId), testId: Number(form.testId), price: numberValue(form.price), discountAmount: numberValue(form.discountAmount), status: Number(form.status) }),
    primary: (row, lookups) => show(test, 'test', row.testId, lookups, 'Test'),
    secondary: (row, lookups) => show(order, 'order', row.testOrderId, lookups, 'No order'),
    detail: (row) => money(row.price),
    meta: (row) => code('order.status', row.status),
    pill: (row) => pill('order.status', row.status, [4]),
  }),
  screen('/lab/samples', 'Tubes collected for an order.', 'A sample has a barcode, a type, and a status.', {
    endpoint: '/api/Samples', idKey: 'sampleId', lookups: { order }, panelEyebrow: 'LABORATORY', panelTitle: 'Samples', action: 'Add sample',
    searchKeys: ['barcode', 'sampleType'], emptyTitle: 'No samples yet', emptyCopy: 'Log a sample when it is collected.',
    fields: [
      lookup('testOrderId', 'Order', 'order', true),
      textField('barcode', 'Barcode', { required: true }),
      textField('sampleType', 'Sample type', { required: true, placeholder: 'Blood' }),
      textField('containerType', 'Container'),
      select('status', 'Status', 'sample.status'),
      { type: 'textarea', name: 'notes', label: 'Notes', full: true },
    ],
    payload: (form) => ({ testOrderId: Number(form.testOrderId), barcode: form.barcode, sampleType: form.sampleType, containerType: form.containerType || null, status: Number(form.status), notes: form.notes || null }),
    primary: (row) => text(row.barcode, 'Sample'),
    secondary: (row) => text(row.sampleType, 'Sample'),
    detail: (row, lookups) => show(order, 'order', row.testOrderId, lookups, 'No order'),
    meta: (row) => text(row.containerType, 'No container'),
    pill: (row) => pill('sample.status', row.status, [3]),
  }),
  screen('/lab/results', 'Values entered for an order item.', 'A result belongs to a parameter on an order line.', {
    endpoint: '/api/TestResults', idKey: 'testResultId', lookups: { orderItem, parameter }, panelEyebrow: 'LABORATORY', panelTitle: 'Results', action: 'Add result',
    searchKeys: ['resultValue', 'comment'], emptyTitle: 'No results yet', emptyCopy: 'Enter a result against an order item.',
    fields: [
      lookup('testOrderItemId', 'Order item', 'orderItem', true),
      lookup('testParameterId', 'Parameter', 'parameter', true),
      textField('resultValue', 'Result', { full: true }),
      { type: 'number', name: 'numericValue', label: 'Numeric value', step: '0.01' },
      textField('unit', 'Unit'),
      select('flag', 'Flag', 'result.flag'),
      select('status', 'Status', 'result.status'),
      { type: 'textarea', name: 'comment', label: 'Comment', full: true },
    ],
    payload: (form) => ({
      testOrderItemId: Number(form.testOrderItemId), testParameterId: Number(form.testParameterId), resultValue: form.resultValue || null,
      numericValue: form.numericValue ? numberValue(form.numericValue) : null, unit: form.unit || null, flag: Number(form.flag), status: Number(form.status), comment: form.comment || null,
    }),
    primary: (row, lookups) => show(parameter, 'parameter', row.testParameterId, lookups, 'Result'),
    secondary: (row) => text(row.resultValue, text(row.numericValue, 'No value')),
    detail: (row) => text(row.unit, 'No unit'),
    meta: (row) => code('result.status', row.status),
    pill: (row) => pill('result.status', row.status, [2]),
  }),
  screen('/reports', 'Reports released to the record.', 'A report is tied to a test order and can be shared with the patient.', {
    endpoint: '/api/Reports', idKey: 'reportId', lookups: { order }, panelEyebrow: 'LABORATORY', panelTitle: 'Reports', action: 'Add report',
    searchKeys: ['reportNumber', 'summary'], emptyTitle: 'No reports yet', emptyCopy: 'Create a report when an order is ready.',
    fields: [
      textField('reportNumber', 'Report number', { required: true, placeholder: 'R-1001' }),
      lookup('testOrderId', 'Order', 'order', true),
      select('status', 'Status', 'report.status'),
      { type: 'textarea', name: 'summary', label: 'Summary', full: true },
      { type: 'textarea', name: 'impression', label: 'Impression', full: true },
      { type: 'checkbox', name: 'isSharedWithPatient', label: 'Shared with patient' },
    ],
    payload: (form) => ({
      reportNumber: form.reportNumber, testOrderId: Number(form.testOrderId), status: Number(form.status), version: 1,
      summary: form.summary || null, impression: form.impression || null, isSharedWithPatient: flag(form.isSharedWithPatient), createdAt: now(),
    }),
    primary: (row) => text(row.reportNumber, 'Report'),
    secondary: (row, lookups) => show(order, 'order', row.testOrderId, lookups, 'No order'),
    detail: (row) => text(row.summary, 'No summary'),
    meta: (row) => `Version ${text(row.version, '1')}`,
    pill: (row) => pill('report.status', row.status, [3]),
  }),
  screen('/invoices', 'Bills for a patient.', 'Raise an invoice with the amounts the clinic expects.', {
    endpoint: '/api/Invoices', idKey: 'invoiceId', lookups: { patient, branch, order, appointment }, panelEyebrow: 'BILLING', panelTitle: 'Invoices', action: 'Add invoice',
    searchKeys: ['invoiceNumber', 'notes'], emptyTitle: 'No invoices yet', emptyCopy: 'Raise an invoice when work is ready to bill.',
    fields: [
      textField('invoiceNumber', 'Invoice number', { required: true, placeholder: 'INV-1001' }),
      lookup('patientId', 'Patient', 'patient', true),
      lookup('branchId', 'Branch', 'branch'),
      lookup('testOrderId', 'Order', 'order'),
      lookup('appointmentId', 'Appointment', 'appointment'),
      { type: 'date', name: 'issueDate', label: 'Issued', required: true, defaultValue: 'today' },
      { type: 'date', name: 'dueDate', label: 'Due' },
      select('currencyCode', 'Currency', 'billing.currency'),
      { type: 'number', name: 'subtotal', label: 'Subtotal', step: '0.01', defaultValue: '0' },
      { type: 'number', name: 'discountAmount', label: 'Discount', step: '0.01', defaultValue: '0' },
      { type: 'number', name: 'taxAmount', label: 'Tax', step: '0.01', defaultValue: '0' },
      select('status', 'Status', 'invoice.status'),
      { type: 'textarea', name: 'notes', label: 'Notes', full: true },
    ],
    payload: (form) => {
      const subtotal = numberValue(form.subtotal)
      const discountAmount = numberValue(form.discountAmount)
      const taxAmount = numberValue(form.taxAmount)
      const totalAmount = subtotal - discountAmount + taxAmount
      return {
        invoiceNumber: form.invoiceNumber, patientId: Number(form.patientId), branchId: idOrNull(form.branchId), testOrderId: idOrNull(form.testOrderId), appointmentId: idOrNull(form.appointmentId),
        issueDate: dayValue(form.issueDate, todayInput()), dueDate: dayValue(form.dueDate) || null, currencyCode: form.currencyCode || lookupDefault('billing.currency'),
        subtotal, discountAmount, taxAmount, totalAmount, amountPaid: 0, balanceDue: totalAmount, status: Number(form.status), notes: form.notes || null, createdAt: now(),
      }
    },
    primary: (row) => text(row.invoiceNumber, 'Invoice'),
    secondary: (row, lookups) => show(patient, 'patient', row.patientId, lookups, 'No patient'),
    detail: (row) => money(row.totalAmount, text(row.currencyCode, '')),
    meta: (row) => `Due ${money(row.balanceDue, text(row.currencyCode, ''))}`,
    pill: (row) => pill('invoice.status', row.status, [4]),
  }),
  screen('/billing/lines', 'Lines on an invoice.', 'Describe what was billed and at what price.', {
    endpoint: '/api/InvoiceLines', idKey: 'invoiceLineId', lookups: { invoice, test }, panelEyebrow: 'BILLING', panelTitle: 'Invoice lines', action: 'Add line',
    searchKeys: ['description'], emptyTitle: 'No invoice lines yet', emptyCopy: 'Add a line to an invoice.',
    fields: [
      lookup('invoiceId', 'Invoice', 'invoice', true),
      lookup('testId', 'Test', 'test'),
      textField('description', 'Description', { required: true, full: true }),
      { type: 'number', name: 'quantity', label: 'Quantity', step: '0.01', defaultValue: '1' },
      { type: 'number', name: 'unitPrice', label: 'Unit price', step: '0.01', defaultValue: '0' },
      { type: 'number', name: 'discountAmount', label: 'Discount', step: '0.01', defaultValue: '0' },
      { type: 'number', name: 'taxRate', label: 'Tax rate', step: '0.01', defaultValue: '0' },
    ],
    payload: (form) => {
      const quantity = numberValue(form.quantity) || 1
      const unitPrice = numberValue(form.unitPrice)
      const discountAmount = numberValue(form.discountAmount)
      return { invoiceId: Number(form.invoiceId), testId: idOrNull(form.testId), description: form.description, quantity, unitPrice, discountAmount, taxRate: numberValue(form.taxRate), lineTotal: quantity * unitPrice - discountAmount }
    },
    primary: (row) => text(row.description, 'Line'),
    secondary: (row, lookups) => show(invoice, 'invoice', row.invoiceId, lookups, 'No invoice'),
    detail: (row) => money(row.lineTotal),
    meta: (row) => `${text(row.quantity, '1')} × ${money(row.unitPrice)}`,
  }),
  screen('/billing/allocations', 'Which invoice a payment covers.', 'Apply an amount from a payment onto an invoice.', {
    endpoint: '/api/PaymentAllocations', idKey: 'paymentAllocationId', lookups: { payment, invoice }, panelEyebrow: 'BILLING', panelTitle: 'Allocations', action: 'Add allocation',
    searchKeys: [], emptyTitle: 'No allocations yet', emptyCopy: 'Apply a payment to an invoice.',
    fields: [lookup('paymentId', 'Payment', 'payment', true), lookup('invoiceId', 'Invoice', 'invoice', true), { type: 'number', name: 'amount', label: 'Amount', required: true, step: '0.01' }],
    payload: (form) => ({ paymentId: Number(form.paymentId), invoiceId: Number(form.invoiceId), amount: numberValue(form.amount) }),
    primary: (row) => money(row.amount),
    secondary: (row, lookups) => show(invoice, 'invoice', row.invoiceId, lookups, 'No invoice'),
    detail: (row, lookups) => show(payment, 'payment', row.paymentId, lookups, 'No payment'),
    meta: () => 'Allocation',
  }),
  screen('/medicine-master', 'Medicine Master', 'Maintain medicine names, stock levels, and unit prices.', {
    endpoint: '/api/InventoryItems', idKey: 'inventoryItemId', panelEyebrow: 'MEDICINE MASTER', panelTitle: 'Medicine Master', action: 'Add item',
    searchKeys: ['name', 'sku', 'category'], emptyTitle: 'No stock yet', emptyCopy: 'Add an item the clinic keeps on hand.',
    fields: [
      textField('name', 'Name', { required: true, full: true }),
      textField('sku', 'SKU'),
      textField('category', 'Category'),
      textField('unit', 'Unit', { placeholder: 'box' }),
      { type: 'number', name: 'quantityOnHand', label: 'On hand', step: '0.01', defaultValue: '0' },
      { type: 'number', name: 'minimumStock', label: 'Minimum', step: '0.01', defaultValue: '0' },
      { type: 'number', name: 'unitPrice', label: 'Unit price', step: '0.01', defaultValue: '0' },
      { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true' },
    ],
    payload: (form) => ({
      name: form.name, sku: form.sku || null, category: form.category || null, unit: form.unit || null,
      quantityOnHand: numberValue(form.quantityOnHand), minimumStock: numberValue(form.minimumStock), unitPrice: numberValue(form.unitPrice), isActive: flag(form.isActive),
    }),
    primary: (row) => text(row.name, 'Item'),
    secondary: (row) => text(row.sku, text(row.category, 'Stock')),
    detail: (row) => `${text(row.quantityOnHand, '0')} ${text(row.unit, '')}`.trim(),
    meta: (row) => money(row.unitPrice),
    pill: (row) => Number(row.quantityOnHand) < Number(row.minimumStock) ? { text: 'Low', tone: 'gold' } : { text: 'In stock', tone: 'green' },
  }),
  screen('/messages', 'Messages sent to patients.', 'Log an SMS, email, or WhatsApp against a patient.', {
    endpoint: '/api/PatientMessages', idKey: 'patientMessageId', lookups: { patient, order }, panelEyebrow: 'MESSAGES', panelTitle: 'Patient messages', action: 'Log message',
    searchKeys: ['subject', 'body'], emptyTitle: 'No messages yet', emptyCopy: 'Log a message once it is sent or received.',
    fields: [
      lookup('patientId', 'Patient', 'patient', true),
      lookup('testOrderId', 'Order', 'order'),
      select('channel', 'Channel', 'message.channel'),
      select('direction', 'Direction', 'message.direction'),
      textField('subject', 'Subject', { full: true }),
      { type: 'textarea', name: 'body', label: 'Body', full: true },
      select('status', 'Status', 'message.status'),
      { type: 'datetime', name: 'occurredAt', label: 'When', required: true, defaultValue: 'now' },
    ],
    payload: (form) => ({
      patientId: Number(form.patientId), testOrderId: idOrNull(form.testOrderId), channel: Number(form.channel), direction: Number(form.direction),
      subject: form.subject || null, body: form.body || null, status: Number(form.status), occurredAt: stamp(form.occurredAt),
    }),
    primary: (row) => text(row.subject, 'Message'),
    secondary: (row, lookups) => show(patient, 'patient', row.patientId, lookups, 'No patient'),
    detail: (row) => formatWhen(row.occurredAt),
    meta: (row) => code('message.status', row.status),
    pill: (row) => pill('message.status', row.status, [2]),
  }),
  screen('/message-templates', 'Wording the clinic reuses.', 'A template has a code, a channel, and a body.', {
    endpoint: '/api/MessageTemplates', idKey: 'messageTemplateId', panelEyebrow: 'MESSAGES', panelTitle: 'Templates', action: 'Add template',
    searchKeys: ['code', 'subject', 'body'], emptyTitle: 'No templates yet', emptyCopy: 'Save a message the desk can send again.',
    fields: [textField('code', 'Code', { required: true, placeholder: 'APPT_REMINDER' }), select('channel', 'Channel', 'message.channel'), textField('subject', 'Subject', { full: true }), { type: 'textarea', name: 'body', label: 'Body', required: true, full: true }, { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true' }],
    payload: (form) => ({ code: form.code, channel: Number(form.channel), subject: form.subject || null, body: form.body, isActive: flag(form.isActive) }),
    primary: (row) => text(row.code, 'Template'),
    secondary: (row) => text(row.subject, 'No subject'),
    detail: (row) => text(row.body, ''),
    meta: () => 'Template',
    pill: activePill,
  }),
  screen('/notifications', 'Notes for the staff.', 'A notification is addressed to one user.', {
    endpoint: '/api/Notifications', idKey: 'notificationId', lookups: { user }, panelEyebrow: 'MESSAGES', panelTitle: 'Notifications', action: 'Add notification',
    searchKeys: ['title', 'body', 'type'], emptyTitle: 'No notifications yet', emptyCopy: 'Send a note to someone on the team.',
    fields: [lookup('userId', 'User', 'user', true), textField('type', 'Type', { required: true, placeholder: 'task' }), textField('title', 'Title', { required: true, full: true }), { type: 'textarea', name: 'body', label: 'Body', full: true }, textField('linkUrl', 'Link', { full: true })],
    payload: (form) => ({ userId: Number(form.userId), type: form.type, title: form.title, body: form.body || null, linkUrl: form.linkUrl || null, isRead: false, createdAt: now() }),
    primary: (row) => text(row.title, 'Notification'),
    secondary: (row, lookups) => show(user, 'user', row.userId, lookups, 'No user'),
    detail: (row) => text(row.body, text(row.type)),
    meta: (row) => formatWhen(row.createdAt),
    pill: (row) => row.isRead ? { text: 'Read' } : { text: 'Unread', tone: 'gold' },
  }),
  screen('/documents', 'Files on the chart.', 'Name a document and attach it to a patient or an order.', {
    endpoint: '/api/Documents', idKey: 'documentId', lookups: { patient, order }, panelEyebrow: 'FILES', panelTitle: 'Documents', action: 'Add document',
    searchKeys: ['name', 'category'], emptyTitle: 'No documents yet', emptyCopy: 'Add a document record to start the file.',
    fields: [
      textField('name', 'Name', { required: true, placeholder: 'Lab report', full: true }),
      textField('category', 'Category', { placeholder: 'Report' }),
      lookup('patientId', 'Patient', 'patient'),
      lookup('testOrderId', 'Order', 'order'),
      { type: 'checkbox', name: 'isSharedWithPatient', label: 'Shared with patient' },
    ],
    payload: (form) => ({
      name: form.name, category: form.category || null, patientId: idOrNull(form.patientId), testOrderId: idOrNull(form.testOrderId),
      currentVersionNo: 1, isSharedWithPatient: flag(form.isSharedWithPatient), createdAt: now(),
    }),
    primary: (row) => text(row.name, 'Untitled document'),
    secondary: (row) => text(row.category, 'Uncategorized'),
    detail: (row, lookups) => show(patient, 'patient', row.patientId, lookups, 'No patient'),
    meta: (row) => `Version ${text(row.currentVersionNo, '1')}`,
    pill: (row) => row.isSharedWithPatient ? { text: 'Shared', tone: 'green' } : { text: 'Internal' },
  }),
  screen('/documents/versions', 'A file behind a document.', 'Record the file name, type, and where it is stored.', {
    endpoint: '/api/DocumentVersions', idKey: 'documentVersionId', lookups: { document, user }, panelEyebrow: 'FILES', panelTitle: 'Versions', action: 'Add version',
    searchKeys: ['fileName', 'comment'], emptyTitle: 'No versions yet', emptyCopy: 'Add a version when a file is stored.',
    fields: [
      lookup('documentId', 'Document', 'document', true),
      { type: 'number', name: 'versionNo', label: 'Version', required: true, defaultValue: '1' },
      textField('fileName', 'File name', { required: true }),
      textField('contentType', 'Content type', { required: true, placeholder: 'application/pdf' }),
      { type: 'number', name: 'sizeBytes', label: 'Size in bytes', defaultValue: '0' },
      textField('storageKey', 'Storage key', { required: true, full: true }),
      lookup('uploadedBy', 'Uploaded by', 'user', true),
      textField('comment', 'Comment', { full: true }),
    ],
    payload: (form) => ({
      documentId: Number(form.documentId), versionNo: numberValue(form.versionNo) || 1, fileName: form.fileName, contentType: form.contentType,
      sizeBytes: numberValue(form.sizeBytes), storageKey: form.storageKey, uploadedBy: Number(form.uploadedBy), uploadedAt: now(), comment: form.comment || null,
    }),
    primary: (row) => text(row.fileName, 'File'),
    secondary: (row, lookups) => show(document, 'document', row.documentId, lookups, 'No document'),
    detail: (row) => text(row.contentType, 'File'),
    meta: (row) => `Version ${text(row.versionNo, '1')}`,
  }),
  screen('/documents/templates', 'Layouts the clinic reuses.', 'A template can be the default for a kind of document.', {
    endpoint: '/api/DocumentTemplates', idKey: 'documentTemplateId', lookups: { category }, panelEyebrow: 'FILES', panelTitle: 'Document templates', action: 'Add template',
    searchKeys: ['name'], emptyTitle: 'No templates yet', emptyCopy: 'Save a document layout the clinic uses again.',
    fields: [
      textField('name', 'Name', { required: true, full: true }),
      select('templateType', 'Type', 'document.template'),
      lookup('testCategoryId', 'Test category', 'category'),
      { type: 'textarea', name: 'htmlContent', label: 'HTML', full: true },
      { type: 'checkbox', name: 'isDefault', label: 'Default template', captionCode: 'record.mark', captionValue: 1 },
      { type: 'checkbox', name: 'isActive', label: 'Active', captionCode: 'record.state', captionValue: 1, defaultValue: 'true' },
    ],
    payload: (form) => ({ name: form.name, templateType: Number(form.templateType), testCategoryId: idOrNull(form.testCategoryId), htmlContent: form.htmlContent || null, isDefault: flag(form.isDefault), isActive: flag(form.isActive) }),
    primary: (row) => text(row.name, 'Template'),
    secondary: () => 'Document template',
    detail: (row) => text(row.storageKey, 'Stored as HTML'),
    meta: () => 'Template',
    pill: (row) => row.isDefault ? { text: lookupLabel('record.mark', 1), tone: 'gold' } : activePill(row),
  }),
  screen('/tasks', 'Work still to do.', 'Assign a task to a person, a patient, or an order.', {
    endpoint: '/api/Tasks', idKey: 'taskId', lookups: { patient, order, user }, panelEyebrow: 'WORK', panelTitle: 'Tasks', action: 'Add task',
    searchKeys: ['title', 'category', 'description'], emptyTitle: 'No tasks yet', emptyCopy: 'Add a task so the team can see what is next.',
    fields: [
      textField('title', 'Title', { required: true, full: true }),
      { type: 'textarea', name: 'description', label: 'Description', full: true },
      textField('category', 'Category'),
      lookup('patientId', 'Patient', 'patient'),
      lookup('testOrderId', 'Order', 'order'),
      lookup('assignedToUserId', 'Assigned to', 'user'),
      select('priority', 'Priority', 'task.priority'),
      select('status', 'Status', 'task.status'),
      { type: 'datetime', name: 'dueDate', label: 'Due' },
    ],
    payload: (form) => ({
      title: form.title, description: form.description || null, category: form.category || null, patientId: idOrNull(form.patientId), testOrderId: idOrNull(form.testOrderId),
      assignedToUserId: idOrNull(form.assignedToUserId), priority: Number(form.priority), status: Number(form.status), dueDate: form.dueDate ? stamp(form.dueDate) : null, createdAt: now(),
    }),
    primary: (row) => text(row.title, 'Task'),
    secondary: (row, lookups) => show(user, 'user', row.assignedToUserId, lookups, 'Unassigned'),
    detail: (row) => text(row.category, 'Task'),
    meta: (row) => row.dueDate ? formatWhen(row.dueDate) : 'No due date',
    pill: (row) => pill('task.status', row.status, [3]),
  }),
  screen('/sequences', 'How numbers are issued.', 'Each sequence has a name, an optional prefix, and the next value.', {
    endpoint: '/api/NumberSequences', idKey: 'sequenceName', canDelete: false, canEdit: false, panelEyebrow: 'ADMINISTRATION', panelTitle: 'Number sequences', action: 'Add sequence',
    searchKeys: ['sequenceName', 'prefix'], emptyTitle: 'No sequences yet', emptyCopy: 'Add a sequence when the clinic needs its own numbering.',
    fields: [textField('sequenceName', 'Name', { required: true, placeholder: 'Invoice' }), textField('prefix', 'Prefix', { placeholder: 'INV-' }), { type: 'number', name: 'nextValue', label: 'Next value', defaultValue: '1' }],
    payload: (form) => ({ sequenceName: form.sequenceName, prefix: form.prefix || null, nextValue: numberValue(form.nextValue) || 1 }),
    primary: (row) => text(row.sequenceName, 'Sequence'),
    secondary: (row) => text(row.prefix, 'No prefix'),
    detail: (row) => `Next ${text(row.nextValue, '1')}`,
    meta: () => 'Number sequence',
  }),
  screen('/audit', 'What changed in the clinic.', 'Successful record changes are logged automatically. This feed refreshes every 5 seconds.', {
    endpoint: '/api/AuditLogs?take=100', idKey: 'auditLogId', canDelete: false, canEdit: false, panelEyebrow: 'ADMINISTRATION', panelTitle: 'Audit log',
    searchKeys: ['action', 'entityName', 'entityId'], emptyTitle: 'No audit rows yet', emptyCopy: 'Changes appear here after they are recorded.',
    refreshIntervalMs: 5000, initialSortKey: 'occurredAt', initialSortDirection: 'desc',
    fields: [
      { type: 'datetime', name: 'occurredAt', label: 'When' },
      textField('action', 'Action'),
      textField('entityName', 'Record'),
      textField('entityId', 'Record id'),
      textField('userId', 'Actor id'),
      textField('ipAddress', 'IP address'),
    ],
    primary: (row) => text(row.action, 'Change'),
    secondary: (row) => text(row.entityName, 'Record'),
    detail: (row) => text(row.entityId, 'No id'),
    meta: (row) => formatWhen(row.occurredAt),
  }),
  screen('/phi-access', 'Who opened a patient record.', 'Access to protected health information is listed here and is not edited.', {
    endpoint: '/api/PhiAccessLogs', idKey: 'phiAccessLogId', canDelete: false, canEdit: false, lookups: { patient, user }, panelEyebrow: 'ADMINISTRATION', panelTitle: 'PHI access',
    searchKeys: ['resourceType', 'reason'], emptyTitle: 'No access rows yet', emptyCopy: 'Views of patient information appear here.',
    fields: [
      lookup('patientId', 'Patient', 'patient'),
      lookup('userId', 'User', 'user'),
      textField('reason', 'Reason'),
      textField('resourceType', 'Resource'),
      { type: 'datetime', name: 'accessedAt', label: 'When' },
    ],
    primary: (row, lookups) => show(patient, 'patient', row.patientId, lookups, 'Patient'),
    secondary: (row, lookups) => show(user, 'user', row.userId, lookups, 'User'),
    detail: (row) => text(row.reason, text(row.resourceType, 'Access')),
    meta: (row) => formatWhen(row.accessedAt),
  }),
]

export function UsersScreen() {
  return (
    <>
      <section className="welcome-row"><div><h2>People who can sign in.</h2><p>To add someone, sign out and choose Register. Use this clinic’s tenant ID and a password of at least 8 characters, then verify the emailed code. Open Roles and tick their name after verification.</p></div></section>
      <RecordPanel
        endpoint="/api/Users"
        idKey="userId"
        canDelete={false}
        canEdit={false}
        lookups={{ branch }}
        panelEyebrow="ADMINISTRATION"
        panelTitle="Users"
        summary={(rows, loading) => {
          const activeCount = rows.filter(userIsActive).length
          const inactiveCount = rows.length - activeCount
          return (
            <div className="user-status-summary" aria-label="User status counts">
              <div className="user-status-card is-active">
                <span className="user-status-label"><i aria-hidden="true" />Active users</span>
                <strong>{loading ? '…' : activeCount}</strong>
                <small>Can sign in</small>
              </div>
              <div className="user-status-card is-inactive">
                <span className="user-status-label"><i aria-hidden="true" />Inactive users</span>
                <strong>{loading ? '…' : inactiveCount}</strong>
                <small>Sign-in disabled</small>
              </div>
            </div>
          )
        }}
        searchKeys={['firstName', 'lastName', 'email', 'jobTitle']}
        fields={[
          textField('firstName', 'First name'),
          textField('lastName', 'Last name'),
          textField('email', 'Email'),
          textField('status', 'Status'),
          textField('jobTitle', 'Job title'),
          lookup('branchId', 'Branch', 'branch'),
        ]}
        emptyTitle="No users yet"
        emptyCopy="Registered users will appear here."
        primary={(row) => `${text(row.firstName, '')} ${text(row.lastName, '')}`.trim() || 'User'}
        secondary={(row) => text(row.jobTitle, 'Team member')}
        detail={(row) => text(row.email, 'No email')}
        meta={(row, lookups) => show(branch, 'branch', row.branchId, lookups, text(row.registrationNumber, 'No registration'))}
        pill={userStatusPill}
      />
    </>
  )
}

export function SettingsScreen() {
  const [refreshKey, setRefreshKey] = useState(0)
  return (
    <>
      <section className="welcome-row"><div><h2>How this clinic is set up.</h2><p>Tenant-wide preferences shared by everyone in the workspace.</p></div></section>
      <TenantCurrencySetting onSaved={() => setRefreshKey((key) => key + 1)} />
      <RecordPanel
        key={refreshKey}
        endpoint="/api/TenantSettings"
        idKey="tenantSettingId"
        panelEyebrow="CLINIC"
        panelTitle="Settings"
        action="Add setting"
        searchKeys={['key', 'value']}
        filterRows={showTenantSetting}
        emptyTitle="No settings yet"
        emptyCopy="Store a preference for this workspace."
        fields={[
          textField('key', 'Key', { required: true, placeholder: 'InvoicePrefix' }),
          textField('value', 'Value', { placeholder: 'INV-' }),
        ]}
        payload={(form) => ({ key: form.key, value: form.value || null })}
        primary={(row) => text(row.key, 'Setting')}
        secondary={() => 'Workspace preference'}
        detail={(row) => text(row.value, 'No value')}
        meta={() => 'Tenant setting'}
      />
    </>
  )
}
