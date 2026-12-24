import type {
  AccessProfile,
  AppointmentPrescriptionRecord,
  DoctorPrescriptionLetterhead,
  JsonRecord,
  PrescriptionTemplate,
} from '../api'
import { formatTimeRange, formatWeekdayDate, text } from '../format'
import { lookupLabel } from '../lookups'
import type { PrescriptionDocumentData } from './PrescriptionPdf'

type Props = {
  appointment: JsonRecord
  patient: JsonRecord
  doctor: JsonRecord | undefined
  doctorName: string
  prescription: AppointmentPrescriptionRecord
  letterhead: DoctorPrescriptionLetterhead | null
  signature: string | null
  profile: AccessProfile | null
  template: PrescriptionTemplate
  accentColor?: string | null
  tests: JsonRecord[]
}

function formatDate(value: unknown) {
  if (value == null || value === '') return '—'
  const date = new Date(String(value))
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}

function ageAtAppointment(patient: JsonRecord, appointmentStart: unknown) {
  const referenceDate = new Date(String(appointmentStart ?? ''))
  const birthValue = patient.dateOfBirth
  const birthMatch = typeof birthValue === 'string'
    ? /^(\d{4})-(\d{2})-(\d{2})/.exec(birthValue)
    : null
  const birthDate = birthMatch
    ? new Date(Number(birthMatch[1]), Number(birthMatch[2]) - 1, Number(birthMatch[3]))
    : birthValue == null ? null : new Date(String(birthValue))

  if (birthDate && !Number.isNaN(birthDate.getTime()) && !Number.isNaN(referenceDate.getTime())) {
    let age = referenceDate.getFullYear() - birthDate.getFullYear()
    const birthdayNotReached = referenceDate.getMonth() < birthDate.getMonth() ||
      (referenceDate.getMonth() === birthDate.getMonth() && referenceDate.getDate() < birthDate.getDate())
    if (birthdayNotReached) age -= 1
    if (age >= 0) return `${age} years`
  }

  const approximateAge = Number(patient.approximateAgeYears)
  return Number.isFinite(approximateAge) && approximateAge >= 0 ? `${approximateAge} years` : '—'
}

export function buildAppointmentPrescriptionDocumentData({
  appointment,
  patient,
  doctor,
  doctorName,
  prescription,
  letterhead,
  signature,
  profile,
  template,
  accentColor,
  tests,
}: Props): PrescriptionDocumentData {
  const data = prescription.data
  const doctorFullName = text(doctor?.name, doctorName)
  const displayDoctorName = doctorFullName && !/^dr\.?\s/i.test(doctorFullName)
    ? `Dr. ${doctorFullName}`
    : doctorFullName || '—'
  const clinicAddress = [
    letterhead?.addressLine1,
    letterhead?.addressLine2,
    letterhead?.city,
    letterhead?.state,
    letterhead?.postalCode,
    letterhead?.branchCountry || letterhead?.country,
  ].filter(Boolean).join(', ')
  const clinicContact = [
    letterhead?.branchPhone || letterhead?.contactPhone,
    letterhead?.branchEmail || letterhead?.contactEmail,
  ].filter(Boolean).join(' · ')
  const clinicRegistrations = [
    letterhead?.registrationNumber && `Registration: ${letterhead.registrationNumber}`,
    letterhead?.accreditationNumber && `Accreditation: ${letterhead.accreditationNumber}`,
  ].filter(Boolean).join(' · ')
  const gender = lookupLabel('patient.sex', patient.sex) || text(patient.sex, '—')

  return {
    template,
    accentColor,
    clinicName: letterhead?.clinicName.trim() || '',
    clinicLogoUrl: letterhead?.logoUrl,
    clinicBranch: letterhead?.branchName || undefined,
    clinicAddress: clinicAddress || undefined,
    clinicContact: clinicContact || undefined,
    clinicRegistrations: clinicRegistrations || undefined,
    doctorName: displayDoctorName,
    doctorCredentials: [doctor?.specialty, text(doctor?.qualification, '').toLocaleUpperCase()].filter(Boolean).join(' · '),
    registrationNumber: profile?.registrationNumber?.trim() || text(doctor?.registrationNumber, '') || undefined,
    patientName: text(patient.displayName, [patient.firstName, patient.lastName].filter(Boolean).join(' ').trim() || `Patient #${text(patient.patientId)}`),
    patientAge: ageAtAppointment(patient, appointment.startAt),
    patientGender: gender,
    patientPhone: text(patient.phone, ''),
    prescriptionDate: formatWeekdayDate(appointment.startAt),
    prescriptionDateValue: String(appointment.startAt ?? ''),
    prescriptionTime: formatTimeRange(appointment.startAt, appointment.endAt),
    vitals: {
      'Blood Pressure': data?.vitals?.['Blood Pressure'],
      Pulse: data?.vitals?.Pulse,
      Temperature: data?.vitals?.Temperature,
      Weight: data?.vitals?.Weight,
      Height: data?.vitals?.Height,
      'SpO₂': data?.vitals?.['SpO₂'],
      'Respiratory Rate': data?.vitals?.['Respiratory Rate'],
    },
    chiefComplaint: prescription.chiefComplaint ?? text(appointment.reason, ''),
    diagnosis: data?.diagnosis ?? '',
    prescriptionNotes: data?.prescriptionNotes ?? prescription.legacyNotes ?? '',
    medications: (data?.medications ?? [])
      .filter((item) => item.medication.trim())
      .map((item) => ({
        id: item.id,
        medication: item.medication,
        dosage: item.dosage,
        frequency: lookupLabel('prescription.frequency', item.frequency) || item.frequency,
        duration: item.duration,
        route: lookupLabel('prescription.route', item.route) || item.route,
        instructions: item.instructions,
      })),
    labTests: (data?.labTests ?? []).map((item) => ({
      id: item.id,
      name: text(tests.find((test) => String(test.testId) === item.testId)?.name, item.testId || 'Lab test'),
      priority: item.priority,
      notes: item.notes,
    })),
    advice: data?.advice ?? '',
    followUpDate: prescription.followUpDate ? formatDate(prescription.followUpDate) : '',
    followUpNotes: data?.followUpNotes ?? '',
    signatureDataUrl: signature,
  }
}
