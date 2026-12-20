import { useEffect, useRef, useState } from 'react'
import {
  getAppointmentPrescription,
  getDoctorPrescriptionLetterhead,
  getDoctorPrescriptionPreview,
  getDoctorPrescriptionSignature,
  getDoctorPrescriptionTemplate,
  getRecordById,
  getTenantFeatureAccess,
  type AppointmentPrescriptionRecord,
  type DoctorPrescriptionLetterhead,
  type DoctorPrescriptionPreview,
  type JsonRecord,
  type PrescriptionTemplate,
  type TenantFeatureAccess,
} from '../../api'
import {
  PrescriptionDocument,
  PrescriptionPdfDownloadButton,
  type PrescriptionDocumentData,
} from '../../components/PrescriptionPdf'
import { DoctorMedicineAssistantWidget } from '../../components/DoctorMedicineAssistantWidget'
import { PRESCRIPTION_PDF_TRANSLATION_OPTIONS, translatePrescriptionPdf } from '../../components/prescriptionTranslation'
import { errorMessage, formatTimeRange, text } from '../../format'
import { lookupKind, lookupLabel, lookupStatusClass } from '../../lookups'
import { useRoute } from '../../routing'
import '../../styles/pages/doctor-prescription-voice-demo.css'

type SpeechResult = { isFinal: boolean; 0: { transcript: string } }
type SpeechEvent = { resultIndex: number; results: ArrayLike<SpeechResult> }
type SpeechErrorEvent = { error: string }
type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onresult: ((event: SpeechEvent) => void) | null
  onerror: ((event: SpeechErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike
type DraftField = 'chiefComplaint' | 'prescription' | 'diagnosis' | 'medicine' | 'labTest' | 'followUp'
type Draft = Record<DraftField, string>
type VoiceCommand =
  | { type: 'select'; field: DraftField }
  | { type: 'write'; field: DraftField; text: string }
  | { type: 'clear'; field: DraftField }
  | { type: 'clearAll' }
  | { type: 'dictate'; text: string }

const DEFAULT_DEMO_APPOINTMENT_ID = 50
const VITAL_LABELS = ['Blood Pressure', 'Pulse', 'Temperature', 'Weight', 'Height', 'SpO₂', 'Respiratory Rate'] as const
const DRAFT_FIELDS: Array<{ key: DraftField; label: string; rows: number }> = [
  { key: 'chiefComplaint', label: 'Chief complaint', rows: 3 },
  { key: 'prescription', label: 'Prescription', rows: 4 },
  { key: 'diagnosis', label: 'Diagnosis', rows: 2 },
  { key: 'medicine', label: 'Medicine', rows: 3 },
  { key: 'labTest', label: 'Lab test', rows: 3 },
  { key: 'followUp', label: 'Follow-up', rows: 2 },
]
const FIELD_ALIASES: Array<{ field: DraftField; alias: string }> = [
  { field: 'chiefComplaint', alias: 'chief complaint' },
  { field: 'chiefComplaint', alias: 'complaint' },
  { field: 'prescription', alias: 'prescription notes' },
  { field: 'prescription', alias: 'prescription' },
  { field: 'diagnosis', alias: 'diagnosis' },
  { field: 'medicine', alias: 'medications' },
  { field: 'medicine', alias: 'medication' },
  { field: 'medicine', alias: 'medicines' },
  { field: 'medicine', alias: 'medicine' },
  { field: 'medicine', alias: 'drugs' },
  { field: 'medicine', alias: 'drug' },
  { field: 'labTest', alias: 'lab tests' },
  { field: 'labTest', alias: 'lab test' },
  { field: 'labTest', alias: 'labs' },
  { field: 'followUp', alias: 'follow up' },
  { field: 'followUp', alias: 'follow-up' },
  { field: 'followUp', alias: 'followup' },
]
FIELD_ALIASES.sort((left, right) => right.alias.length - left.alias.length)

function speechConstructor(): SpeechRecognitionConstructor | undefined {
  const speechWindow = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
}

function appendText(current: string, next: string) {
  const value = next.trim()
  if (!value) return current
  return current.trim() ? `${current.trim()} ${value}` : value
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function fieldTarget(value: string) {
  const source = value.trim().replace(/[.!?]+$/, '').replace(/^(?:the|my)\s+/i, '')
  for (const { field, alias } of FIELD_ALIASES) {
    const matcher = new RegExp(`^${escapeRegExp(alias)}(?=$|[\\s,.:;-])`, 'i')
    const match = matcher.exec(source)
    if (!match) continue

    let remainder = source.slice(match[0].length).trim()
    let previous = ''
    while (previous !== remainder) {
      previous = remainder
      remainder = remainder
        .replace(/^(?:box|field|section|text|contents?|entry)\b\s*/i, '')
        .replace(/^[,.:;-]+\s*/, '')
        .trim()
    }
    remainder = remainder
      .replace(/^(?:(?:and|then)\s+)?(?:please\s+)?(?:write|put|add|enter|type|dictate)\s+/i, '')
      .trim()
    if (/^(?:please|now|there|here|okay|ok)$/i.test(remainder)) remainder = ''
    return { field, remainder }
  }
  return null
}

function interpretVoiceCommand(spoken: string, activeField: DraftField): VoiceCommand | null {
  const commandText = spoken.trim().replace(/[.!?]+$/, '').trim()
  if (!commandText) return null

  if (/^(?:please\s+)?(?:clear|remove|erase|delete)\s+(?:all(?:\s+(?:fields|boxes|text))?|everything|the whole draft|the entire draft)$/i.test(commandText)
    || /^(?:reset|clear)\s+(?:the\s+)?draft$/i.test(commandText)) {
    return { type: 'clearAll' }
  }

  const clearActiveMatch = commandText.match(/^(?:please\s+)?(?:clear|remove|erase|delete)\s+(?:(?:the|my)\s+)?(?:current|active|this)(?:\s+(?:box|field|text|entry))?$/i)
  if (clearActiveMatch) return { type: 'clear', field: activeField }

  const clearMatch = commandText.match(/^(?:please\s+)?(?:clear|remove|erase|delete)\s+(.+)$/i)
  if (clearMatch) {
    const fromField = clearMatch[1].match(/^(?:the\s+)?(?:text|contents?|entry)\s+(?:in|from|inside|of)\s+(.+)$/i)?.[1]
    const target = fieldTarget(fromField ?? clearMatch[1])
    if (target && !target.remainder) return { type: 'clear', field: target.field }
  }

  const writeMatch = commandText.match(/^(?:please\s+)?(?:write|put|add|enter|type|dictate)\s+(?:(?:this|it|that)\s+)?(?:(?:in|into|to)\s+)?(?:(?:the|my)\s+)?(.+)$/i)
  if (writeMatch) {
    const target = fieldTarget(writeMatch[1])
    if (target) {
      return target.remainder
        ? { type: 'write', field: target.field, text: target.remainder }
        : { type: 'select', field: target.field }
    }
  }

  const selectMatch = commandText.match(/^(?:please\s+)?(?:switch|change|select|focus|open|go|move|use)\s+(?:(?:to|into|in|on)\s+)?(?:(?:the|my)\s+)?(.+)$/i)
  if (selectMatch) {
    const target = fieldTarget(selectMatch[1])
    if (target && !target.remainder) return { type: 'select', field: target.field }
  }

  const directTarget = fieldTarget(commandText)
  if (directTarget && !directTarget.remainder && /\b(?:box|field|section)\b/i.test(commandText)) {
    return { type: 'select', field: directTarget.field }
  }

  return { type: 'dictate', text: spoken.trim() }
}

function isVoiceCommandInProgress(spoken: string) {
  return /^(?:(?:please|now|okay|ok|um+|uh+)\s+)*(?:write|put|add|enter|type|dictate|switch|change|select|focus|open|go|move|use|clear|remove|erase|delete|reset)\b/i
    .test(spoken.trim())
}

function isIncompleteFieldCommand(spoken: string) {
  const command = spoken.trim().replace(/[.!?]+$/, '').trim()
  const match = command.match(/^(?:please\s+)?(?:write|put|add|enter|type|dictate)\s+(?:(?:this|it|that)\s+)?(?:(?:in|into|to|on)(?:\s+|$))?(?:(?:the|my)\s+)?(.*)$/i)
  if (!match) return false
  const targetText = match[1].trim()
  if (!targetText) return true
  if (fieldTarget(targetText)) return false
  const prefix = targetText.replace(/\s+(?:box|field|section)$/i, '').toLowerCase()
  return FIELD_ALIASES.some(({ alias }) => alias.startsWith(prefix))
}

function patientName(patient: JsonRecord | undefined, patientId: unknown) {
  if (!patient) return `Patient #${text(patientId)}`
  const displayName = text(patient.displayName, '')
  if (displayName && displayName !== '—') return displayName
  return [patient.firstName, patient.lastName].filter(Boolean).join(' ').trim() || `Patient #${text(patientId)}`
}

function patientAgeAtAppointment(patient: JsonRecord | undefined, appointmentStart: unknown) {
  const referenceDate = new Date(String(appointmentStart ?? ''))
  const birthValue = patient?.dateOfBirth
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

  const approximateAgeValue = patient?.approximateAgeYears
  const approximateAge = approximateAgeValue == null || approximateAgeValue === ''
    ? Number.NaN
    : Number(approximateAgeValue)
  return Number.isFinite(approximateAge) && approximateAge >= 0 ? `${approximateAge} years` : '—'
}

function appointmentDate(value: unknown) {
  if (value == null || value === '') return '—'
  const date = new Date(String(value))
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}

function emptyDraft(): Draft {
  return {
    chiefComplaint: '',
    prescription: '',
    diagnosis: '',
    medicine: '',
    labTest: '',
    followUp: '',
  }
}

export function DoctorPrescriptionVoiceDemoScreen({
  appointmentId = DEFAULT_DEMO_APPOINTMENT_ID,
}: {
  appointmentId?: number
}) {
  const { navigate } = useRoute()
  const [appointment, setAppointment] = useState<JsonRecord | null>(null)
  const [patient, setPatient] = useState<JsonRecord>()
  const [doctor, setDoctor] = useState<JsonRecord>()
  const [savedPrescription, setSavedPrescription] = useState<AppointmentPrescriptionRecord | null>(null)
  const [doctorPrescriptionPreview, setDoctorPrescriptionPreview] = useState<DoctorPrescriptionPreview | null>(null)
  const [letterhead, setLetterhead] = useState<DoctorPrescriptionLetterhead | null>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [template, setTemplate] = useState<PrescriptionTemplate>('normal')
  const [accentColor, setAccentColor] = useState<string | null>(null)
  const [featureAccess, setFeatureAccess] = useState<TenantFeatureAccess | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [previewError, setPreviewError] = useState('')
  const [featureAccessError, setFeatureAccessError] = useState('')
  const [pdfError, setPdfError] = useState('')
  const [pdfSettingsLoading, setPdfSettingsLoading] = useState(true)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [activeField, setActiveField] = useState<DraftField>('chiefComplaint')
  const [interimTranscript, setInterimTranscript] = useState('')
  const [interimField, setInterimField] = useState<DraftField | null>(null)
  const [listening, setListening] = useState(false)
  const [listeningField, setListeningField] = useState<DraftField | null>(null)
  const [pausedField, setPausedField] = useState<DraftField | null>(null)
  const [pauseRequestedField, setPauseRequestedField] = useState<DraftField | null>(null)
  const [speechError, setSpeechError] = useState('')
  const [commandFeedback, setCommandFeedback] = useState('')
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const pdfDocumentRef = useRef<HTMLElement>(null)
  const activeFieldRef = useRef<DraftField>('chiefComplaint')
  const pendingCommandRef = useRef('')
  const pauseRequestedRef = useRef<DraftField | null>(null)
  const recognitionAvailable = Boolean(speechConstructor())

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    setAppointment(null)
    setPatient(undefined)
    setDoctor(undefined)
    setSavedPrescription(null)
    setDraft(emptyDraft())
    setActiveField('chiefComplaint')
    activeFieldRef.current = 'chiefComplaint'
    pendingCommandRef.current = ''
    pauseRequestedRef.current = null
    recognitionRef.current?.abort()
    recognitionRef.current = null
    setListening(false)
    setListeningField(null)
    setPausedField(null)
    setPauseRequestedField(null)
    setInterimTranscript('')
    setInterimField(null)

    async function loadAppointment() {
      try {
        const foundAppointment = await getRecordById(`/api/Appointments/${appointmentId}`)
        if (!foundAppointment || foundAppointment.isDeleted === true) {
          if (active) setLoadError(`Appointment #${appointmentId} could not be found.`)
          return
        }

        const patientId = Number(foundAppointment.patientId)
        const doctorId = Number(foundAppointment.doctorId)
        const patientRequest = Number.isSafeInteger(patientId) && patientId > 0
          ? getRecordById(`/api/Patients/${patientId}`)
          : Promise.resolve(null)
        const doctorRequest = Number.isSafeInteger(doctorId) && doctorId > 0
          ? getRecordById(`/api/Doctors/${doctorId}`)
          : Promise.resolve(null)
        const [patientRecord, doctorRecord, prescriptionRecord] = await Promise.all([
          patientRequest,
          doctorRequest,
          getAppointmentPrescription(appointmentId),
        ])
        if (!active) return

        setAppointment(foundAppointment)
        setPatient(patientRecord?.isDeleted === true ? undefined : patientRecord ?? undefined)
        setDoctor(doctorRecord?.isDeleted === true ? undefined : doctorRecord ?? undefined)
        setSavedPrescription(prescriptionRecord)
      } catch (cause: unknown) {
        if (active) setLoadError(errorMessage(cause))
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadAppointment()
    return () => { active = false }
  }, [appointmentId])

  useEffect(() => {
    let active = true
    Promise.all([
      getDoctorPrescriptionLetterhead(),
      getDoctorPrescriptionPreview(),
      getDoctorPrescriptionSignature(),
      getDoctorPrescriptionTemplate(),
    ])
      .then(([savedLetterhead, savedPreview, savedSignature, savedTemplate]) => {
        if (!active) return
        setLetterhead(savedLetterhead)
        setDoctorPrescriptionPreview(savedPreview)
        setSignature(savedSignature.dataUrl)
        setTemplate(savedTemplate.template)
        setAccentColor(savedTemplate.accentColor ?? null)
      })
      .catch((cause: unknown) => {
        if (active) setPreviewError(errorMessage(cause))
      })
      .finally(() => {
        if (active) setPdfSettingsLoading(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    getTenantFeatureAccess()
      .then((access) => {
        if (active) setFeatureAccess(access)
      })
      .catch((cause: unknown) => {
        if (active) setFeatureAccessError(`PDF features could not be loaded: ${errorMessage(cause)}`)
      })
    return () => { active = false }
  }, [])

  useEffect(() => () => {
    recognitionRef.current?.abort()
    recognitionRef.current = null
  }, [])

  function fieldLabel(field: DraftField) {
    return DRAFT_FIELDS.find((item) => item.key === field)?.label ?? field
  }

  function handleRecognizedText(spoken: string) {
    const pending = pendingCommandRef.current
    const combined = pending ? appendText(pending, spoken) : spoken.trim()
    if (isIncompleteFieldCommand(combined)) {
      pendingCommandRef.current = combined
      return
    }

    pendingCommandRef.current = ''
    const command = interpretVoiceCommand(
      pending && !isIncompleteFieldCommand(spoken) && interpretVoiceCommand(combined, activeFieldRef.current)?.type === 'dictate'
        ? spoken
        : combined,
      activeFieldRef.current,
    )
    if (!command) return

    if (command.type === 'select') {
      selectField(command.field)
      setCommandFeedback(`Selected ${fieldLabel(command.field)}.`)
      return
    }

    if (command.type === 'write') {
      selectField(command.field)
      setDraft((current) => ({
        ...current,
        [command.field]: appendText(current[command.field], command.text),
      }))
      return
    }

    if (command.type === 'clear') {
      selectField(command.field)
      setDraft((current) => ({ ...current, [command.field]: '' }))
      setCommandFeedback(`Cleared ${fieldLabel(command.field)}.`)
      return
    }

    if (command.type === 'clearAll') {
      setDraft(emptyDraft())
      setCommandFeedback('Cleared all draft fields.')
      return
    }

    const targetField = activeFieldRef.current
    setDraft((current) => ({
      ...current,
      [targetField]: appendText(current[targetField], command.text),
    }))
    setCommandFeedback('')
  }

  function startListening(targetField?: DraftField) {
    if (recognitionRef.current) return
    const Constructor = speechConstructor()
    if (!Constructor) {
      setSpeechError('Voice recognition is not available in this browser.')
      return
    }

    if (targetField) selectField(targetField)
    setSpeechError('')
    pauseRequestedRef.current = null
    setPauseRequestedField(null)
    setPausedField(null)
    setListeningField(targetField ?? null)
    const recognition = new Constructor()
    recognition.lang = 'en-IN'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onstart = () => setListening(true)
    recognition.onresult = (event) => {
      let finalText = ''
      let interimText = ''
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        if (result.isFinal) finalText += result[0].transcript
        else interimText += result[0].transcript
      }
      if (finalText.trim()) {
        if (targetField) {
          setDraft((current) => ({
            ...current,
            [targetField]: appendText(current[targetField], finalText),
          }))
        } else {
          handleRecognizedText(finalText)
        }
      }
      setInterimTranscript(interimText.trim())
      setInterimField(targetField ?? activeFieldRef.current)
    }
    recognition.onerror = (event) => {
      setListening(false)
      if (event.error === 'aborted') return
      pauseRequestedRef.current = null
      setPauseRequestedField(null)
      setSpeechError(event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Allow microphone access in your browser and try again.'
        : 'Speech recognition stopped. Please try again.')
    }
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return
      recognitionRef.current = null
      setListening(false)
      setInterimTranscript('')
      setInterimField(null)
      pendingCommandRef.current = ''
      const paused = targetField !== undefined && pauseRequestedRef.current === targetField
      pauseRequestedRef.current = null
      setPauseRequestedField(null)
      if (paused) {
        setPausedField(targetField)
        setListeningField(targetField)
      } else {
        setPausedField(null)
        setListeningField(null)
      }
    }
    recognitionRef.current = recognition

    try {
      recognition.start()
    } catch {
      recognitionRef.current = null
      setListening(false)
      setListeningField(null)
      setSpeechError('Voice recognition could not start. Please try again.')
    }
  }

  function pauseFieldListening(field: DraftField) {
    if (!listening || listeningField !== field || pauseRequestedRef.current) return
    pauseRequestedRef.current = field
    setPauseRequestedField(field)
    try {
      recognitionRef.current?.stop()
    } catch {
      pauseRequestedRef.current = null
      setPauseRequestedField(null)
      setSpeechError('Speech recognition could not be paused. Please try again.')
    }
  }

  function resumeFieldListening(field: DraftField) {
    if (pausedField !== field || recognitionRef.current) return
    startListening(field)
  }

  function stopFieldListening(field: DraftField) {
    if (pausedField === field) {
      setPausedField(null)
      setListeningField(null)
      setInterimTranscript('')
      setInterimField(null)
      return
    }
    if (!listening || listeningField !== field) return
    pauseRequestedRef.current = null
    setPauseRequestedField(null)
    try {
      recognitionRef.current?.stop()
    } catch {
      setSpeechError('Speech recognition could not be stopped. Please try again.')
    }
  }

  function stopListening() {
    pauseRequestedRef.current = null
    setPauseRequestedField(null)
    setPausedField(null)
    try {
      recognitionRef.current?.stop()
    } catch {
      setSpeechError('Speech recognition could not be stopped. Please try again.')
    }
  }

  function clearDraft() {
    pauseRequestedRef.current = null
    recognitionRef.current?.abort()
    recognitionRef.current = null
    pendingCommandRef.current = ''
    setListening(false)
    setListeningField(null)
    setPausedField(null)
    setPauseRequestedField(null)
    setInterimTranscript('')
    setInterimField(null)
    setDraft(emptyDraft())
    setSpeechError('')
    setCommandFeedback('')
  }

  function clearDraftField(field: DraftField) {
    if (listening && (listeningField === field || (listeningField === null && activeFieldRef.current === field))) {
      pauseRequestedRef.current = null
      recognitionRef.current?.abort()
      recognitionRef.current = null
      pendingCommandRef.current = ''
      setListening(false)
      setListeningField(null)
      setPausedField(null)
      setPauseRequestedField(null)
      setInterimTranscript('')
      setInterimField(null)
    } else if (pausedField === field) {
      setPausedField(null)
      setListeningField(null)
    }
    setDraft((current) => ({ ...current, [field]: '' }))
  }

  function copyAssistantResponseToPrescription(response: string) {
    const value = response.trim()
    if (!value) return false
    setDraft((current) => ({
      ...current,
      prescription: current.prescription.trim()
        ? `${current.prescription.trimEnd()}\n\n${value}`
        : value,
    }))
    return true
  }

  function selectField(field: DraftField) {
    activeFieldRef.current = field
    setActiveField(field)
    setInterimTranscript('')
    setInterimField(null)
    setCommandFeedback('')
  }

  const isFieldDictation = listeningField !== null
  const visibleInterim = !isFieldDictation && (pendingCommandRef.current || isVoiceCommandInProgress(interimTranscript))
    ? ''
    : interimTranscript
  const liveDraft = { ...draft }
  if (visibleInterim) {
    const interimTarget = interimField ?? activeField
    liveDraft[interimTarget] = appendText(draft[interimTarget], visibleInterim)
  }
  const patientNumber = text(patient?.patientNumber, '')
  const patientPhone = text(patient?.phone, '')
  const sex = lookupLabel('patient.sex', patient?.sex) || text(patient?.sex, '')
  const patientAge = patientAgeAtAppointment(patient, appointment?.startAt)
  const appointmentNumber = text(appointment?.appointmentNumber, `Appointment #${appointmentId}`)
  const appointmentType = lookupLabel('appointment.type', appointment?.appointmentType) || text(appointment?.appointmentType)
  const appointmentCompleted = lookupKind('appointment.status', appointment?.status) === 'done'
  const doctorName = text(doctor?.name, '—')
  const clinicName = letterhead?.clinicName.trim() || ''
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
  const rawPreviewDoctorName = doctorPrescriptionPreview?.doctorName.trim() || doctorName
  const previewDoctorName = rawPreviewDoctorName && !/^dr\.?\s/i.test(rawPreviewDoctorName)
    ? `Dr. ${rawPreviewDoctorName}`
    : rawPreviewDoctorName || '—'
  const doctorCredentials = [
    doctorPrescriptionPreview?.specialty,
    doctorPrescriptionPreview?.qualification,
  ].filter(Boolean).join(' · ')
  const vitalValues = savedPrescription?.data?.vitals
  const medicineLines = liveDraft.medicine.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const labTestLines = liveDraft.labTest.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const prescriptionDocumentData: PrescriptionDocumentData = {
    template,
    accentColor,
    clinicName,
    clinicLogoUrl: letterhead?.logoUrl,
    clinicBranch: letterhead?.branchName || undefined,
    clinicAddress: clinicAddress || undefined,
    clinicContact: clinicContact || undefined,
    clinicRegistrations: clinicRegistrations || undefined,
    doctorName: previewDoctorName,
    doctorCredentials,
    registrationNumber: doctorPrescriptionPreview?.registrationNumber?.trim() || '—',
    patientName: patientName(patient, appointment?.patientId),
    patientAge,
    patientGender: sex || '—',
    prescriptionDate: appointmentDate(appointment?.startAt),
    vitals: {
      bloodPressure: text(vitalValues?.['Blood Pressure'], ''),
      pulse: text(vitalValues?.Pulse, ''),
    },
    chiefComplaint: liveDraft.chiefComplaint,
    diagnosis: liveDraft.diagnosis,
    prescriptionNotes: liveDraft.prescription,
    medications: medicineLines.map((medication, index) => ({ id: index, medication })),
    labTests: labTestLines.map((name, index) => ({ id: index, name })),
    followUpNotes: liveDraft.followUp,
    signatureDataUrl: signature,
  }

  return (
    <div className="doctor-prescription voice-prescription-demo">
      <header className="doctor-prescription-toolbar voice-prescription-demo-toolbar">
        <button type="button" className="secondary-button" onClick={() => navigate('/doctor/rx')}>
          Back to prescriptions
        </button>
        <div className="doctor-prescription-heading">
          <strong>Voice prescription demo</strong>
          <span>{appointmentNumber} · Demo draft only</span>
        </div>
        <div className="doctor-prescription-toolbar-actions voice-prescription-demo-toolbar-actions">
          <PrescriptionPdfDownloadButton
            targetRef={pdfDocumentRef}
            fileName={`prescription-${text(appointment?.appointmentNumber, String(appointmentId))}.pdf`}
            onError={setPdfError}
            translationOptions={featureAccess?.multilingualPdfEnabled ? PRESCRIPTION_PDF_TRANSLATION_OPTIONS : []}
            translatePdf={(language) => translatePrescriptionPdf(prescriptionDocumentData, language)}
            disabled={pdfSettingsLoading}
          />
          {appointmentCompleted && (
            <span className={`doctor-appts-status-pill ${lookupStatusClass('appointment.status', appointment?.status)}`} role="status">
              Completed
            </span>
          )}
          <DoctorMedicineAssistantWidget onCopyToPrescription={copyAssistantResponseToPrescription} />
          <button
            type="button"
            className={`voice-prescription-demo-mic${listening ? ' is-listening' : ''}`}
            onClick={listening ? stopListening : () => startListening()}
            disabled={!recognitionAvailable || pausedField !== null}
            aria-label={listening ? 'Stop listening' : 'Start listening'}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" />
            </svg>
          </button>
          <button type="button" className="secondary-button" onClick={clearDraft}>Clear draft</button>
        </div>
      </header>

      {loadError && <div className="alert error page-alert" role="alert">{loadError}</div>}
      {previewError && <div className="alert error page-alert" role="alert">Prescription appearance could not be loaded: {previewError}</div>}
      {featureAccessError && <div className="alert error page-alert" role="alert">{featureAccessError}</div>}
      {pdfError && <div className="alert error page-alert" role="alert">{pdfError}</div>}

      <section className="doctor-prescription-card doctor-prescription-patient voice-prescription-demo-patient-card">
        <div className="doctor-prescription-patient-heading">
          <div className="doctor-prescription-avatar">{patientName(patient, appointment?.patientId).charAt(0).toUpperCase()}</div>
          <div className="doctor-prescription-patient-name">
            <h2>{loading ? 'Loading patient...' : patientName(patient, appointment?.patientId)}</h2>
            <p>
              {patientNumber && <span>{patientNumber}</span>}
              {sex && <span>{sex}</span>}
              {patientAge !== '—' && <span>Age: {patientAge}</span>}
              {patientPhone && <span>{patientPhone}</span>}
            </p>
          </div>
        </div>
        <div className="doctor-prescription-facts">
          <div><span>Date</span><strong>{appointmentDate(appointment?.startAt)}</strong></div>
          <div><span>Time</span><strong>{formatTimeRange(appointment?.startAt, appointment?.endAt)}</strong></div>
          <div><span>Type</span><strong>{appointmentType}</strong></div>
          <div><span>Doctor</span><strong>{doctorName}</strong></div>
        </div>
      </section>

      <section className="doctor-prescription-card voice-prescription-demo-vitals-card">
        <div className="voice-prescription-demo-section-heading">
          <h2>Vitals</h2>
        </div>
        <div className="doctor-prescription-vitals">
          {VITAL_LABELS.map((label) => (
            <label key={label}>
              <span>{label}</span>
              <strong>{text(savedPrescription?.data?.vitals?.[label])}</strong>
            </label>
          ))}
        </div>
      </section>

      <div className="voice-prescription-demo-editor-preview">
        <section className="voice-prescription-demo-editor" aria-label="Prescription draft fields">
          <div className="voice-prescription-demo-editor-heading">
            <div>
              <h2>Prescription details</h2>
              <span>Use each field’s mic for direct dictation or the toolbar mic for voice commands.</span>
            </div>
          </div>
          <p className="voice-prescription-demo-listening-status" role="status">
            {listening
              ? `Listening for ${fieldLabel(listeningField ?? activeField).toLowerCase()}...`
              : pausedField
                ? `Paused for ${fieldLabel(pausedField).toLowerCase()}`
                : recognitionAvailable ? 'Ready to listen' : 'Voice recognition unavailable'}
          </p>
          {commandFeedback && <p className="voice-prescription-demo-command-feedback" role="status">{commandFeedback}</p>}
          <p className="voice-prescription-demo-command-hint">Say "write in medicine box" to switch fields, or "remove medicine box" to clear it.</p>
          {speechError && <p className="voice-prescription-demo-error" role="alert">{speechError}</p>}
          <div className="voice-prescription-demo-fields">
            {DRAFT_FIELDS.map(({ key, label, rows }) => (
              <div
                className={`voice-prescription-demo-field${activeField === key ? ' is-active' : ''}`}
                key={key}
                onFocusCapture={() => selectField(key)}
              >
                <div className="voice-prescription-demo-field-heading">
                  <label htmlFor={`voice-prescription-demo-${key}`}>{label}</label>
                  <div className="voice-prescription-demo-field-actions">
                    <div className="voice-dictation-controls" role="group" aria-label={`${label} voice controls`}>
                      <button
                        type="button"
                        className={`voice-dictation-control${listening && listeningField === key ? ' is-listening' : ''}`}
                        onClick={() => startListening(key)}
                        disabled={!recognitionAvailable || listening || recognitionRef.current !== null || pausedField !== null}
                        title="Start"
                        aria-label={`Start listening for ${label}`}
                      >
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11h-2z" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className={`voice-dictation-control is-pause${pausedField === key ? ' is-resume' : ''}`}
                        onClick={pausedField === key ? () => resumeFieldListening(key) : () => pauseFieldListening(key)}
                        disabled={pauseRequestedField === key || !(listening && listeningField === key) && pausedField !== key}
                        title={pauseRequestedField === key ? 'Pausing' : pausedField === key ? 'Resume' : 'Pause'}
                        aria-label={`${pauseRequestedField === key ? 'Pausing' : pausedField === key ? 'Resume' : 'Pause'} listening for ${label}`}
                      >
                        {pausedField === key
                          ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7L8 5z" /></svg>
                          : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3v14H7V5zm7 0h3v14h-3V5z" /></svg>}
                      </button>
                      <button
                        type="button"
                        className="voice-dictation-control is-stop"
                        onClick={() => stopFieldListening(key)}
                        disabled={!(listening && listeningField === key) && pausedField !== key}
                        title="Stop"
                        aria-label={`Stop listening for ${label}`}
                      >
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 7h10v10H7V7z" /></svg>
                      </button>
                    </div>
                    <button
                      type="button"
                      className="voice-prescription-demo-clear"
                      onClick={() => {
                        selectField(key)
                        clearDraftField(key)
                      }}
                      title={`Clear ${label}`}
                      aria-label={`Clear ${label}`}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3" />
                      </svg>
                    </button>
                  </div>
                </div>
                <textarea
                  id={`voice-prescription-demo-${key}`}
                  rows={rows}
                  value={liveDraft[key]}
                  onFocus={() => selectField(key)}
                  onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
                  placeholder={label}
                />
              </div>
            ))}
          </div>
        </section>

        <aside className="voice-prescription-demo-preview" aria-label="Live prescription preview">
          <header className="voice-prescription-demo-preview-heading">
            <span className="voice-prescription-demo-preview-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2.5 12s3.2-5.5 9.5-5.5 9.5 5.5 9.5 5.5-3.2 5.5-9.5 5.5S2.5 12 2.5 12Z" />
                <circle cx="12" cy="12" r="2.5" />
              </svg>
            </span>
            <div>
              <h2>Live prescription preview</h2>
              <p>Printable prescription format · updates as you speak</p>
            </div>
          </header>
          <PrescriptionDocument ref={pdfDocumentRef} data={prescriptionDocumentData} />
          <p className="voice-prescription-demo-preview-note">Demo only. Changes are not saved to the appointment.</p>
        </aside>
      </div>
    </div>
  )
}
