import { translatePrescriptionTexts, type PrescriptionTranslationLanguage } from '../api'
import {
  DEFAULT_PRESCRIPTION_DOCUMENT_LABELS,
  type PrescriptionDocumentData,
  type PrescriptionDocumentLabels,
} from './PrescriptionPdf'

export const PRESCRIPTION_PDF_TRANSLATION_OPTIONS: Array<{ value: PrescriptionTranslationLanguage; label: string }> = [
  { value: 'Hindi', label: 'Hindi' },
  { value: 'Bengali', label: 'Bengali' },
]

export async function translatePrescriptionPdf(
  data: PrescriptionDocumentData,
  targetLanguage: string,
): Promise<PrescriptionDocumentData> {
  if (targetLanguage !== 'Hindi' && targetLanguage !== 'Bengali')
    throw new Error('Choose Hindi or Bengali for the translated prescription.')

  const texts: Record<string, string> = {}
  const addText = (key: string, value: string | undefined) => {
    texts[key] = value ?? ''
  }
  for (const key of Object.keys(DEFAULT_PRESCRIPTION_DOCUMENT_LABELS) as Array<keyof PrescriptionDocumentLabels>)
    addText(`label.${key}`, DEFAULT_PRESCRIPTION_DOCUMENT_LABELS[key])

  addText('clinicRegistrations', data.clinicRegistrations)
  addText('patientAge', data.patientAge)
  addText('patientGender', data.patientGender)
  addText('chiefComplaint', data.chiefComplaint)
  addText('diagnosis', data.diagnosis)
  addText('prescriptionNotes', data.prescriptionNotes)
  addText('advice', data.advice)
  addText('followUpNotes', data.followUpNotes)
  data.medications.forEach((item, index) => {
    addText(`medications.${index}.frequency`, item.frequency)
    addText(`medications.${index}.duration`, item.duration)
    addText(`medications.${index}.route`, item.route)
    addText(`medications.${index}.instructions`, item.instructions)
  })
  data.labTests?.forEach((item, index) => {
    addText(`labTests.${index}.priority`, item.priority)
    addText(`labTests.${index}.notes`, item.notes)
  })

  const { texts: translatedTexts } = await translatePrescriptionTexts(targetLanguage, texts)
  const translatedValue = (key: string, original = '') => {
    const translated = translatedTexts[key]
    if (typeof translated !== 'string' || (original.trim() && !translated.trim()))
      throw new Error('The translation response was incomplete.')
    return translated
  }
  const labels = Object.fromEntries(
    (Object.keys(DEFAULT_PRESCRIPTION_DOCUMENT_LABELS) as Array<keyof PrescriptionDocumentLabels>)
      .map((key) => [key, translatedValue(`label.${key}`, DEFAULT_PRESCRIPTION_DOCUMENT_LABELS[key])]),
  ) as PrescriptionDocumentLabels
  const dateLocale = targetLanguage === 'Hindi' ? 'hi-IN' : 'bn-IN'
  const localizeDate = (value: string | undefined) => {
    if (!value) return value
    const date = new Date(value)
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat(dateLocale, { weekday: 'long', day: '2-digit', month: 'short', year: 'numeric' }).format(date)
  }

  return {
    ...data,
    language: targetLanguage === 'Hindi' ? 'hi' : 'bn',
    labels,
    clinicRegistrations: translatedValue('clinicRegistrations', data.clinicRegistrations),
    patientAge: translatedValue('patientAge', data.patientAge),
    patientGender: translatedValue('patientGender', data.patientGender),
    prescriptionDate: localizeDate(data.prescriptionDateValue || data.prescriptionDate) ?? data.prescriptionDate,
    chiefComplaint: translatedValue('chiefComplaint', data.chiefComplaint),
    diagnosis: translatedValue('diagnosis', data.diagnosis),
    prescriptionNotes: translatedValue('prescriptionNotes', data.prescriptionNotes),
    advice: translatedValue('advice', data.advice),
    followUpDate: localizeDate(data.followUpDate),
    followUpNotes: translatedValue('followUpNotes', data.followUpNotes),
    medications: data.medications.map((item, index) => ({
      ...item,
      frequency: translatedValue(`medications.${index}.frequency`, item.frequency),
      duration: translatedValue(`medications.${index}.duration`, item.duration),
      route: translatedValue(`medications.${index}.route`, item.route),
      instructions: translatedValue(`medications.${index}.instructions`, item.instructions),
    })),
    labTests: data.labTests?.map((item, index) => ({
      ...item,
      priority: translatedValue(`labTests.${index}.priority`, item.priority),
      notes: translatedValue(`labTests.${index}.notes`, item.notes),
    })),
  }
}
