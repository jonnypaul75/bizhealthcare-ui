import {
  emailAppointmentPrescription,
  getAccessProfile,
  getAppointmentPrescription,
  getDoctorPrescriptionLetterhead,
  getDoctorPrescriptionSignature,
  getDoctorPrescriptionTemplate,
  getTenantFeatureAccess,
  hasPrescriptionRows,
  listRecords,
  saveAppointmentPrescription,
} from '../api'
import { buildAppointmentPrescriptionDocumentData } from './appointmentPrescriptionDocumentData'
import { createPrescriptionPdfBlob } from './PrescriptionPdf'
import { PRESCRIPTION_PDF_TRANSLATION_OPTIONS, translatePrescriptionPdf } from './prescriptionTranslation'

export async function queueAppointmentPrescriptionPackage(appointmentId: number) {
  const [
    appointments,
    patients,
    doctors,
    prescription,
    letterhead,
    signature,
    template,
    profile,
    featureAccess,
    tests,
  ] = await Promise.all([
    listRecords('/api/Appointments'),
    listRecords('/api/Patients'),
    listRecords('/api/Doctors'),
    getAppointmentPrescription(appointmentId),
    getDoctorPrescriptionLetterhead(),
    getDoctorPrescriptionSignature(),
    getDoctorPrescriptionTemplate(),
    getAccessProfile(),
    getTenantFeatureAccess(),
    listRecords('/api/Tests'),
  ])
  const appointment = appointments.find((row) => Number(row.appointmentId) === appointmentId)
  if (!appointment) throw new Error('The appointment could not be found.')
  if (Number(appointment.status) !== 4)
    throw new Error('Complete the appointment before emailing its prescription.')

  const patient = patients.find((row) => Number(row.patientId) === Number(appointment.patientId))
  if (!patient) throw new Error('The appointment patient could not be found.')
  const recipient = String(patient.email ?? '').trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))
    throw new Error('Add a valid email address to the patient profile before sending.')
  if (!prescription?.data || !hasPrescriptionRows(prescription.data))
    throw new Error('The completed appointment has no saved medication or lab-test rows.')
  if (prescription.status !== 3) {
    await saveAppointmentPrescription(appointmentId, {
      status: 3,
      chiefComplaint: prescription.chiefComplaint ?? '',
      followUpDate: prescription.followUpDate,
      data: prescription.data,
    })
  }

  const doctor = doctors.find((row) => Number(row.doctorId) === Number(appointment.doctorId))
  const documentData = buildAppointmentPrescriptionDocumentData({
    appointment,
    patient,
    doctor,
    doctorName: String(doctor?.name ?? '').trim() || 'Doctor',
    prescription,
    letterhead,
    signature: signature.dataUrl,
    template: template.template,
    accentColor: template.accentColor,
    profile,
    tests: tests.filter((row) => row.isDeleted !== true),
  })
  const pdfs: { english: Blob; hindi?: Blob; bengali?: Blob } = {
    english: await createPrescriptionPdfBlob(documentData),
  }

  if (featureAccess.multilingualPdfEnabled) {
    for (const option of PRESCRIPTION_PDF_TRANSLATION_OPTIONS) {
      const translated = await translatePrescriptionPdf(documentData, option.value)
      const pdf = await createPrescriptionPdfBlob(translated)
      if (option.value === 'Hindi') pdfs.hindi = pdf
      if (option.value === 'Bengali') pdfs.bengali = pdf
    }
  }

  return emailAppointmentPrescription(appointmentId, pdfs)
}
