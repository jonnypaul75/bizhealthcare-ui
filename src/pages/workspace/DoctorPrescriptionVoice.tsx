import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  getAppointmentPrescription,
  getDoctorPrescriptionLetterhead,
  getDoctorPrescriptionPreview,
  getDoctorPrescriptionSignature,
  getDoctorPrescriptionTemplate,
  hasPrescriptionRows,
  getRecordById,
  getTenantFeatureAccess,
  listDoctorPrescriptions,
  searchMedicines,
  saveAppointmentPrescription,
  type AppointmentPrescriptionRecord,
  type DoctorPrescriptionLetterhead,
  type DoctorPrescriptionListRecord,
  type DoctorPrescriptionPreview,
  type JsonRecord,
  type PrescriptionLabTestData,
  type PrescriptionMedicationData,
  type PrescriptionTemplate,
  type TenantFeatureAccess,
} from '../../api'
import { generateAndSaveInvoicePdfForAppointment } from '../../components/InvoiceDocument'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Combobox, type ComboboxOption } from '../../components/Combobox'
import {
  PrescriptionDocument,
  PrescriptionPdfDownloadButton,
  type PrescriptionDocumentData,
} from '../../components/PrescriptionPdf'
import { DoctorMedicineAssistantWidget } from '../../components/DoctorMedicineAssistantWidget'
import { Toast, type ToastTone } from '../../components/Toast'
import type { VitalsValues } from '../../components/VoiceDictationVitals'
import { PRESCRIPTION_PDF_TRANSLATION_OPTIONS, translatePrescriptionPdf } from '../../components/prescriptionTranslation'
import { errorMessage, formatDay, formatTimeRange, formatWeekdayDate, text, titleCase } from '../../format'
import { lookupChoices, lookupKind, lookupLabel, lookupStatusClass } from '../../lookups'
import { useRoute } from '../../routing'
import { GeminiSocketDictation } from '../../voice/GeminiSocketDictation'
import '../../styles/pages/doctor-prescription-voice.css'

type DraftField = 'chiefComplaint' | 'diagnosis' | 'advice' | 'medicine' | 'labTest' | 'followUp'
type Draft = Record<DraftField, string>
type MedicinePickerRow = { id: number; medication: string; dosage: string; frequency: string; duration: string; route: string }

function MedicineSearchCombobox({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (value: string) => void
  label: string
}) {
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState<ComboboxOption[]>([])
  const [loading, setLoading] = useState(false)
  const [searchError, setSearchError] = useState('')

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) {
      setOptions([])
      setLoading(false)
      setSearchError('')
      return
    }

    let active = true
    setOptions([])
    setLoading(true)
    setSearchError('')
    const timer = window.setTimeout(() => {
      searchMedicines(term)
        .then((names) => {
          if (active) setOptions(names.map((name) => ({ value: name, label: name })))
        })
        .catch((cause: unknown) => {
          if (active) setSearchError(errorMessage(cause))
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, 250)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [query])

  const displayOptions = !query.trim() && value && !options.some((option) => option.value === value)
    ? [{ value, label: value }, ...options]
    : options

  return (
    <Combobox
      aria-label={label}
      value={value}
      options={displayOptions}
      onChange={onChange}
      onQueryChange={setQuery}
      allowCustomValue
      customValueLabel={(term) => `Add "${term}" as a custom medicine`}
      minQueryLength={2}
      loading={loading}
      emptyMessage={searchError || 'Type at least 2 characters to search medicines.'}
      placeholder="Search medicine"
      autoComplete="off"
    />
  )
}

function formatDraftField(field: DraftField, value: string) {
  if (field !== 'medicine' && field !== 'labTest') return value
  return value.split(/\r?\n/).map(titleCase).join('\n')
}

const DEFAULT_VOICE_APPOINTMENT_ID = 50
const VITAL_LABELS = ['Blood Pressure', 'Pulse', 'Temperature', 'Weight', 'Height', 'SpO₂', 'Respiratory Rate'] as const
const DRAFT_FIELDS: Array<{ key: DraftField; label: string; rows: number }> = [
  { key: 'chiefComplaint', label: 'Chief complaint', rows: 3 },
  { key: 'diagnosis', label: 'Diagnosis', rows: 2 },
  { key: 'advice', label: 'Advice', rows: 4 },
  { key: 'medicine', label: 'Medicine', rows: 3 },
  { key: 'labTest', label: 'Lab test', rows: 3 },
  { key: 'followUp', label: 'Follow-up', rows: 2 },
]

function appendText(current: string, next: string) {
  const value = next.trim()
  if (!value) return current
  return current.trim() ? `${current.trim()} ${value}` : value
}

function appendDictationText(current: string, transcript: string) {
  const formatted = transcript
    .replace(/\\+[nN]\b/gi, '\n')
    .replace(/\badd\s+(?:a\s+)?(?:new\s+line|newline)\b[,.!?;:]?\s*/gi, '\n')
    .replace(/(?:\/|slash)[\s,;:.]*(?:new\s+line|newline)\b[,.!?;:]?\s*/gi, '\n')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/^[ \t]+|[ \t]+$/g, '')
  if (!formatted.trim() && !formatted.includes('\n')) return current
  if (!current.trim()) return formatted.trimStart()

  const base = current.replace(/[ \t]+$/, '')
  const separator = formatted.startsWith('\n') || base.endsWith('\n') ? '' : '\n'
  return `${base}${separator}${formatted.replace(/^[ \t]+/, '')}`
}

function transcriptAfterBaseline(transcript: string, baseline: string) {
  if (!baseline) return transcript
  if (transcript.toLocaleLowerCase().startsWith(baseline.toLocaleLowerCase())) {
    return transcript.slice(baseline.length)
  }

  const baselineWords = baseline.split(/\s+/)
  const transcriptWords = transcript.split(/\s+/)
  const maximumOverlap = Math.min(baselineWords.length, transcriptWords.length)
  for (let overlap = maximumOverlap; overlap > 0; overlap -= 1) {
    const baselineTail = baselineWords.slice(-overlap).join(' ').toLocaleLowerCase()
    const transcriptHead = transcriptWords.slice(0, overlap).join(' ').toLocaleLowerCase()
    if (baselineTail === transcriptHead) return transcriptWords.slice(overlap).join(' ')
  }

  return transcript
}

function mergeTranscript(current: string, next: string) {
  const previous = current.trim()
  const incoming = next.trim()
  if (!previous) return incoming
  if (!incoming) return previous

  const normalizedPrevious = previous.toLocaleLowerCase()
  const normalizedIncoming = incoming.toLocaleLowerCase()
  if (normalizedIncoming.startsWith(normalizedPrevious)) return incoming
  if (normalizedPrevious.startsWith(normalizedIncoming)) return previous

  const previousWords = previous.split(/\s+/)
  const incomingWords = incoming.split(/\s+/)
  const maximumOverlap = Math.min(previousWords.length, incomingWords.length)
  for (let overlap = maximumOverlap; overlap > 0; overlap -= 1) {
    const previousTail = previousWords.slice(-overlap).join(' ').toLocaleLowerCase()
    const incomingHead = incomingWords.slice(0, overlap).join(' ').toLocaleLowerCase()
    if (previousTail === incomingHead)
      return appendText(previous, incomingWords.slice(overlap).join(' '))
  }

  return appendText(previous, incoming)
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
    diagnosis: '',
    advice: '',
    medicine: '',
    labTest: '',
    followUp: '',
  }
}

function emptyVitals(): VitalsValues {
  return {
    'Blood Pressure': '',
    Pulse: '',
    Temperature: '',
    Weight: '',
    Height: '',
    'SpO₂': '',
    'Respiratory Rate': '',
  }
}

function formatMedicineLine(item: PrescriptionMedicationData) {
  const frequency = lookupChoices('prescription.frequency').find((choice) => choice.value === item.frequency)?.label
    || lookupLabel('prescription.frequency', item.frequency)
    || item.frequency
  const route = lookupChoices('prescription.route').find((choice) => choice.value === item.route)?.label
    || lookupLabel('prescription.route', item.route)
    || item.route
  return [
    item.medication.trim(),
    item.dosage.trim(),
    frequency.trim(),
    formatDuration(item.duration),
    route.trim(),
    item.instructions.trim(),
  ].filter(Boolean).join(' · ')
}

function formatDuration(value: string) {
  const duration = value.trim()
  return /^\d+$/.test(duration) ? `${duration} days` : duration
}

function medicationForSingleLinePreview(item: PrescriptionMedicationData) {
  return {
    id: item.id,
    medication: formatMedicineLine(item),
    dosage: '',
    frequency: '',
    duration: '',
    route: '',
    instructions: '',
  }
}

function serializeMedicineLines(medications: PrescriptionMedicationData[]) {
  return medications.map(formatMedicineLine).filter(Boolean).join('\n')
}

function serializeLabTestLines(labTests: PrescriptionLabTestData[]) {
  return labTests.map((item) => item.testId.trim() || item.notes.trim()).filter(Boolean).join('\n')
}

function medicationsFromLines(value: string, existing: PrescriptionMedicationData[]) {
  const unused = [...existing]
  let nextId = Math.max(0, ...existing.map((item) => item.id)) + 1
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const normalizedLine = line.toLocaleLowerCase()
    const matchIndex = unused.findIndex((item) =>
      item.medication.trim().toLocaleLowerCase() === normalizedLine
      || formatMedicineLine(item).toLocaleLowerCase() === normalizedLine,
    )
    if (matchIndex >= 0) return unused.splice(matchIndex, 1)[0]
    return {
      id: nextId++,
      medication: titleCase(line),
      dosage: '',
      frequency: '',
      duration: '',
      route: '',
      instructions: '',
    }
  })
}

function labTestsFromLines(value: string, existing: PrescriptionLabTestData[]) {
  const unused = [...existing]
  let nextId = Math.max(0, ...existing.map((item) => item.id)) + 1
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const matchIndex = unused.findIndex((item) =>
      (item.testId.trim() || item.notes.trim()).toLocaleLowerCase() === line.toLocaleLowerCase(),
    )
    if (matchIndex >= 0) return unused.splice(matchIndex, 1)[0]
    return { id: nextId++, testId: titleCase(line), priority: '', notes: '' }
  })
}

export function DoctorPrescriptionVoiceScreen({
  appointmentId = DEFAULT_VOICE_APPOINTMENT_ID,
}: {
  appointmentId?: number
}) {
  const { navigate } = useRoute()
  const source = new URLSearchParams(window.location.search).get('from')
  const backPath = source === 'prescription' || source === 'prescriptions'
    ? '/doctor/rx'
    : source === 'appointments' || source === 'my-appointments'
      ? '/doctor/appointments'
      : '/appointments'
  const [appointment, setAppointment] = useState<JsonRecord | null>(null)
  const [patient, setPatient] = useState<JsonRecord>()
  const [doctor, setDoctor] = useState<JsonRecord>()
  const [savedPrescription, setSavedPrescription] = useState<AppointmentPrescriptionRecord | null>(null)
  const [previousPrescriptions, setPreviousPrescriptions] = useState<DoctorPrescriptionListRecord[]>([])
  const [previousPrescriptionsLoading, setPreviousPrescriptionsLoading] = useState(false)
  const [previousPrescriptionsError, setPreviousPrescriptionsError] = useState('')
  const [previousPrescriptionsOpen, setPreviousPrescriptionsOpen] = useState(false)
  const [vitals, setVitals] = useState<VitalsValues>(emptyVitals)
  const [savingAction, setSavingAction] = useState<'draft' | 'complete' | null>(null)
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const [clearDraftConfirmationOpen, setClearDraftConfirmationOpen] = useState(false)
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
  const draftBaselineRef = useRef<Draft>(emptyDraft())
  const [activeField, setActiveField] = useState<DraftField>('chiefComplaint')
  const [medicinePickerOpen, setMedicinePickerOpen] = useState(false)
  const [medicinePickerRows, setMedicinePickerRows] = useState<MedicinePickerRow[]>([])
  const [nextMedicinePickerRowId, setNextMedicinePickerRowId] = useState(1)
  const [pickerMedicationDetails, setPickerMedicationDetails] = useState<PrescriptionMedicationData[]>([])
  const [interimTranscript, setInterimTranscript] = useState('')
  const [listening, setListening] = useState(false)
  const [startingField, setStartingField] = useState<DraftField | null>(null)
  const [listeningField, setListeningField] = useState<DraftField | null>(null)
  const [pausedField, setPausedField] = useState<DraftField | null>(null)
  const [stoppingField, setStoppingField] = useState<DraftField | null>(null)
  const [speechError, setSpeechError] = useState('')
  const pdfDocumentRef = useRef<HTMLElement>(null)
  const textareaRefs = useRef<Partial<Record<DraftField, HTMLTextAreaElement>>>({})
  const dictationRef = useRef<GeminiSocketDictation | null>(null)
  const transcriptionFieldRef = useRef<DraftField | null>(null)
  const currentTurnTranscriptRef = useRef('')
  const absorbedTranscriptRef = useRef('')
  const dictationLanguageRef = useRef('en-US')
  const appointmentCompleted = lookupKind('appointment.status', appointment?.status) === 'done'
  const paymentLocked = appointment?.hasPayment === true

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: Date.now(), message, tone })
  }

  useEffect(() => {
    const dictation = new GeminiSocketDictation({
      onTranscript: (transcript) => {
        if (!transcriptionFieldRef.current) return
        currentTurnTranscriptRef.current = mergeTranscript(currentTurnTranscriptRef.current, transcript)
        setInterimTranscript(currentTurnTranscriptRef.current)
      },
      onTurnComplete: commitInterimTranscript,
      onStopped: () => {
        commitInterimTranscript()
        transcriptionFieldRef.current = null
        setListening(false)
        setListeningField(null)
        setPausedField(null)
        setStartingField(null)
        setStoppingField(null)
      },
      onError: (cause) => {
        commitInterimTranscript()
        transcriptionFieldRef.current = null
        setListening(false)
        setListeningField(null)
        setPausedField(null)
        setStartingField(null)
        setStoppingField(null)
        setSpeechError(errorMessage(cause))
      },
      getLanguageCode: () => dictationLanguageRef.current,
    })
    dictationRef.current = dictation
    return () => {
      dictation.cancel()
      dictationRef.current = null
    }
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    setAppointment(null)
    setPatient(undefined)
    setDoctor(undefined)
    setSavedPrescription(null)
    setPreviousPrescriptions([])
    setPreviousPrescriptionsError('')
    setPreviousPrescriptionsOpen(false)
    setVitals(emptyVitals())
    setMedicinePickerOpen(false)
    setMedicinePickerRows([])
    setPickerMedicationDetails([])
    const initialDraft = emptyDraft()
    draftBaselineRef.current = initialDraft
    setDraft(initialDraft)
    setActiveField('chiefComplaint')
    dictationRef.current?.cancel()
    transcriptionFieldRef.current = null
    currentTurnTranscriptRef.current = ''
    setListening(false)
    setStartingField(null)
    setListeningField(null)
    setPausedField(null)
    setStoppingField(null)
    setInterimTranscript('')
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
        const data = prescriptionRecord?.data
        const loadedDraft: Draft = {
          chiefComplaint: prescriptionRecord?.chiefComplaint ?? text(foundAppointment.reason, ''),
          diagnosis: data?.diagnosis ?? '',
          advice: data?.advice ?? '',
          medicine: formatDraftField('medicine', serializeMedicineLines(data?.medications ?? [])),
          labTest: formatDraftField('labTest', serializeLabTestLines(data?.labTests ?? [])),
          followUp: data?.followUpNotes ?? '',
        }
        draftBaselineRef.current = loadedDraft
        setDraft(loadedDraft)
        setVitals({ ...emptyVitals(), ...(data?.vitals ?? {}) })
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
    const patientId = Number(appointment?.patientId)
    if (!Number.isSafeInteger(patientId) || patientId <= 0) {
      setPreviousPrescriptions([])
      setPreviousPrescriptionsLoading(false)
      return
    }

    let active = true
    const currentStartAt = new Date(String(appointment?.startAt ?? '')).getTime()
    setPreviousPrescriptions([])
    setPreviousPrescriptionsLoading(true)
    setPreviousPrescriptionsError('')
    listDoctorPrescriptions()
      .then((items) => {
        if (!active) return
        const history = items
          .filter((item) => Number(item.patientId) === patientId)
          .filter((item) => Number(item.appointmentId) !== appointmentId)
          .filter((item) => hasPrescriptionRows(item.data))
          .filter((item) => {
            const previousStartAt = new Date(String(item.startAt ?? '')).getTime()
            return !Number.isFinite(currentStartAt)
              || Number.isFinite(previousStartAt) && previousStartAt < currentStartAt
          })
          .sort((left, right) => {
            const leftStartAt = new Date(String(left.startAt ?? '')).getTime() || 0
            const rightStartAt = new Date(String(right.startAt ?? '')).getTime() || 0
            return rightStartAt - leftStartAt
          })
        setPreviousPrescriptions(history)
      })
      .catch((cause: unknown) => {
        if (active) setPreviousPrescriptionsError(`Previous prescriptions could not be loaded: ${errorMessage(cause)}`)
      })
      .finally(() => {
        if (active) setPreviousPrescriptionsLoading(false)
      })
    return () => { active = false }
  }, [appointment?.patientId, appointment?.startAt, appointmentId])

  useEffect(() => {
    if (!previousPrescriptionsOpen && !medicinePickerOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (medicinePickerOpen) setMedicinePickerOpen(false)
      else setPreviousPrescriptionsOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [medicinePickerOpen, previousPrescriptionsOpen])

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

  function fieldLabel(field: DraftField) {
    return DRAFT_FIELDS.find((item) => item.key === field)?.label ?? field
  }

  function fieldStatus(field: DraftField) {
    if (listening && listeningField === field) return `Listening for ${fieldLabel(field).toLowerCase()}...`
    if (startingField === field) return `Starting dictation for ${fieldLabel(field).toLowerCase()}...`
    if (stoppingField === field) return `Microphone stopped; finalizing ${fieldLabel(field).toLowerCase()} transcription...`
    if (pausedField === field) return `Paused for ${fieldLabel(field).toLowerCase()}`
    return null
  }

  function renderFieldStatus(field: DraftField) {
    const status = fieldStatus(field)
    if (!status) return null

    return (
      <p
        className={`voice-prescription-demo-listening-status${listening && listeningField === field ? ' is-listening' : ''}`}
        role="status"
      >
        {status}
      </p>
    )
  }

  function commitInterimTranscript() {
    const field = transcriptionFieldRef.current
    const transcript = transcriptAfterBaseline(
      currentTurnTranscriptRef.current,
      absorbedTranscriptRef.current,
    ).trim()
    if (field && transcript) {
      setDraft((current) => ({
        ...current,
        [field]: formatDraftField(field, appendDictationText(current[field], transcript)),
      }))
    }
    currentTurnTranscriptRef.current = ''
    absorbedTranscriptRef.current = ''
    setInterimTranscript('')
  }

  function updateDraftField(field: DraftField, value: string) {
    setDraft((current) => ({ ...current, [field]: formatDraftField(field, value) }))
    if (transcriptionFieldRef.current === field) {
      absorbedTranscriptRef.current = interimTranscript
    }
  }

  async function startListening(targetField: DraftField) {
    if (loading || savingAction !== null || paymentLocked || appointmentCompleted
      || startingField || listening || stoppingField || (pausedField && pausedField !== targetField)) return

    if (pausedField !== targetField) {
      currentTurnTranscriptRef.current = ''
      absorbedTranscriptRef.current = ''
      setInterimTranscript('')
    }
    selectField(targetField)
    const textarea = textareaRefs.current[targetField]
    if (textarea) {
      textarea.focus()
      const end = textarea.value.length
      textarea.setSelectionRange(end, end)
    }
    setSpeechError('')
    setStartingField(targetField)
    transcriptionFieldRef.current = targetField
    try {
      if (!dictationRef.current) throw new Error('Gemini dictation is not ready. Please try again.')
      await dictationRef.current.start()
      if (transcriptionFieldRef.current !== targetField) return
      setListening(true)
      setListeningField(targetField)
      setPausedField(null)
    } catch (cause: unknown) {
      if (transcriptionFieldRef.current === targetField) {
        currentTurnTranscriptRef.current = ''
        absorbedTranscriptRef.current = ''
        setInterimTranscript('')
        transcriptionFieldRef.current = null
        setListening(false)
        setListeningField(null)
        setPausedField(null)
        setSpeechError(errorMessage(cause))
      }
    } finally {
      setStartingField((current) => current === targetField ? null : current)
    }
  }

  function pauseFieldListening(field: DraftField) {
    if (!listening || listeningField !== field) return
    dictationRef.current?.pause()
    setListening(false)
    setListeningField(null)
    setPausedField(field)
  }

  function resumeFieldListening(field: DraftField) {
    if (pausedField !== field) return
    void startListening(field)
  }

  function stopFieldListening(field: DraftField) {
    if (!(listening && listeningField === field) && pausedField !== field) return
    setStoppingField(field)
    setListening(false)
    setListeningField(null)
    setPausedField(null)
    dictationRef.current?.stop()
  }

  function openMedicinePicker() {
    setActiveField('medicine')
    setMedicinePickerRows([{
      id: 1,
      medication: '',
      dosage: '',
      frequency: defaultFrequency,
      duration: '',
      route: defaultRoute,
    }])
    setNextMedicinePickerRowId(2)
    setMedicinePickerOpen(true)
  }

  function updateMedicinePickerRow(id: number, field: keyof Omit<MedicinePickerRow, 'id'>, value: string) {
    setMedicinePickerRows((current) => current.map((row) => row.id === id ? { ...row, [field]: value } : row))
  }

  function addMedicinePickerRow() {
    setMedicinePickerRows((current) => [...current, {
      id: nextMedicinePickerRowId,
      medication: '',
      dosage: '',
      frequency: defaultFrequency,
      duration: '',
      route: defaultRoute,
    }])
    setNextMedicinePickerRowId((current) => current + 1)
  }

  function addSelectedMedicines() {
    const selectedRows = medicinePickerRows.filter((row) => row.medication.trim())
    if (selectedRows.length === 0) {
      showToast('Select at least one medicine to add.', 'error')
      return
    }
    if (selectedRows.some((row) => {
      const duration = row.duration.trim()
      return duration !== '' && (!/^\d+$/.test(duration) || Number(duration) < 1)
    })) {
      showToast('Duration must be a whole number of days.', 'error')
      return
    }

    const existingMedications = [
      ...(savedPrescription?.data?.medications ?? []),
      ...pickerMedicationDetails,
    ]
    let nextId = Math.max(0, ...existingMedications.map((item) => item.id)) + 1
    const additions = selectedRows.map((row): PrescriptionMedicationData => ({
      id: nextId++,
      medication: titleCase(row.medication.trim()),
      dosage: row.dosage.trim(),
      frequency: row.frequency,
      duration: formatDuration(row.duration),
      route: row.route,
      instructions: '',
    }))
    setPickerMedicationDetails((current) => [...current, ...additions])
    setDraft((current) => ({
      ...current,
      medicine: formatDraftField(
        'medicine',
        [current.medicine.trim(), ...additions.map(formatMedicineLine)].filter(Boolean).join('\n'),
      ),
    }))
    setMedicinePickerOpen(false)
    showToast(`${additions.length} ${additions.length === 1 ? 'medicine' : 'medicines'} added.`)
  }

  function clearDraft() {
    dictationRef.current?.cancel()
    transcriptionFieldRef.current = null
    currentTurnTranscriptRef.current = ''
    absorbedTranscriptRef.current = ''
    setDraft(emptyDraft())
    setPickerMedicationDetails([])
    setMedicinePickerOpen(false)
    setVitals(emptyVitals())
    setListening(false)
    setStartingField(null)
    setListeningField(null)
    setPausedField(null)
    setStoppingField(null)
    setInterimTranscript('')
    setSpeechError('')
  }

  function clearDraftField(field: DraftField) {
    if (transcriptionFieldRef.current === field) {
      dictationRef.current?.cancel()
      transcriptionFieldRef.current = null
      currentTurnTranscriptRef.current = ''
      absorbedTranscriptRef.current = ''
      setListening(false)
      setStartingField(null)
      setListeningField(null)
      setPausedField(null)
      setStoppingField(null)
      setInterimTranscript('')
    }
    if (field === 'medicine') setPickerMedicationDetails([])
    setDraft((current) => ({ ...current, [field]: '' }))
  }

  function copyAssistantResponseToPrescription(response: string) {
    if (paymentLocked || appointmentCompleted) {
      showToast('This prescription cannot be updated.', 'error')
      return false
    }
    const value = response.trim()
    if (!value) return false
    setDraft((current) => ({
      ...current,
      advice: current.advice.trim()
        ? `${current.advice.trimEnd()}\n\n${value}`
        : value,
    }))
    return true
  }

  function selectField(field: DraftField) {
    setActiveField(field)
  }

  async function saveConsultation(action: 'draft' | 'complete') {
    if (savingAction !== null || loading || !appointment) return
    if (paymentLocked) {
      showToast('This prescription cannot be updated because payment is complete.', 'error')
      return
    }
    if (appointmentCompleted) {
      showToast('This appointment is already completed.', 'error')
      return
    }
    if (startingField || listening || stoppingField || pausedField) {
      showToast('Stop dictation before saving the consultation.', 'error')
      return
    }

    const currentData = savedPrescription?.data
    const existingMedications = currentData?.medications ?? []
    const existingLabTests = currentData?.labTests ?? []
    const medications = medicationsFromLines(draft.medicine, [...existingMedications, ...pickerMedicationDetails])
    const labTests = draft.labTest === draftBaselineRef.current.labTest
      ? existingLabTests
      : labTestsFromLines(draft.labTest, existingLabTests)
    if (action === 'complete' && !hasPrescriptionRows({ medications, labTests })) {
      showToast('Add at least one medication or lab test before completing this appointment.', 'error')
      return
    }

    setSavingAction(action)
    setToast(null)
    try {
      const saved = await saveAppointmentPrescription(appointmentId, {
        status: action === 'draft' ? 1 : 3,
        chiefComplaint: draft.chiefComplaint,
        followUpDate: savedPrescription?.followUpDate ?? null,
        data: {
          vitals,
          prescriptionNotes: currentData?.prescriptionNotes ?? '',
          diagnosis: draft.diagnosis,
          medications,
          labTests,
          advice: draft.advice,
          followUpNotes: draft.followUp,
          consultationFee: currentData?.consultationFee ?? '',
          consultationFeeOverride: currentData?.consultationFeeOverride ?? false,
          privateNotes: currentData?.privateNotes ?? '',
          audioFiles: currentData?.audioFiles,
          prescriptionFiles: currentData?.prescriptionFiles,
        },
      })
      setSavedPrescription(saved)
      draftBaselineRef.current = { ...draft }
      if (action === 'draft') {
        showToast('Draft saved.')
        return
      }

      setAppointment((current) => current ? { ...current, status: 4 } : current)
      try {
        await generateAndSaveInvoicePdfForAppointment(appointmentId, true)
      } catch (pdfError) {
        showToast(`Appointment completed, but its invoice PDF could not be saved: ${errorMessage(pdfError)}`, 'error')
        return
      }
      navigate(`${backPath}?completed=1`)
    } catch (cause: unknown) {
      showToast(errorMessage(cause), 'error')
    } finally {
      setSavingAction(null)
    }
  }

  const liveDraft = { ...draft }
  if (interimTranscript && transcriptionFieldRef.current) {
    const field = transcriptionFieldRef.current
    const pendingTranscript = transcriptAfterBaseline(
      interimTranscript,
      absorbedTranscriptRef.current,
    )
    liveDraft[field] = appendDictationText(draft[field], pendingTranscript)
  }
  useEffect(() => {
    if (!interimTranscript) return
    const field = transcriptionFieldRef.current
    const textarea = field ? textareaRefs.current[field] : undefined
    if (!textarea || document.activeElement !== textarea) return
    const end = textarea.value.length
    textarea.setSelectionRange(end, end)
  }, [interimTranscript])
  const patientNumber = text(patient?.patientNumber, '')
  const patientPhone = text(patient?.phone, '')
  const sex = lookupLabel('patient.sex', patient?.sex) || text(patient?.sex, '')
  const patientAge = patientAgeAtAppointment(patient, appointment?.startAt)
  const appointmentNumber = text(appointment?.appointmentNumber, `Appointment #${appointmentId}`)
  const appointmentType = lookupLabel('appointment.type', appointment?.appointmentType) || text(appointment?.appointmentType)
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
    doctorPrescriptionPreview?.qualification?.toLocaleUpperCase(),
  ].filter(Boolean).join(' · ')
  liveDraft.medicine = formatDraftField('medicine', liveDraft.medicine)
  liveDraft.labTest = formatDraftField('labTest', liveDraft.labTest)
  const labTestLines = liveDraft.labTest.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const frequencyOptions = lookupChoices('prescription.frequency')
  const onceDailyOption = frequencyOptions.find((option) => /once daily/i.test(option.label))
  const onceWeeklyOption = frequencyOptions.find((option) => /week/i.test(option.label))
  const defaultFrequency = onceDailyOption?.value ?? 'Once daily'
  const routeOptions = lookupChoices('prescription.route')
  const oralRoute = routeOptions.find((option) => option.label.trim().toLocaleLowerCase() === 'oral')
  const defaultRoute = oralRoute?.value ?? 'Oral'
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
    patientPhone,
    prescriptionDate: formatWeekdayDate(appointment?.startAt),
    prescriptionDateValue: String(appointment?.startAt ?? ''),
    prescriptionTime: formatTimeRange(appointment?.startAt, appointment?.endAt),
    vitals: {
      'Blood Pressure': text(vitals['Blood Pressure'], ''),
      Pulse: text(vitals.Pulse, ''),
      Temperature: text(vitals.Temperature, ''),
      Weight: text(vitals.Weight, ''),
      Height: text(vitals.Height, ''),
      'SpO₂': text(vitals['SpO₂'], ''),
      'Respiratory Rate': text(vitals['Respiratory Rate'], ''),
    },
    chiefComplaint: liveDraft.chiefComplaint,
    diagnosis: liveDraft.diagnosis,
    advice: liveDraft.advice,
    medications: medicationsFromLines(liveDraft.medicine, [
      ...(savedPrescription?.data?.medications ?? []),
      ...pickerMedicationDetails,
    ]).map(medicationForSingleLinePreview),
    labTests: labTestLines.map((name, index) => ({ id: index, name })),
    followUpNotes: liveDraft.followUp,
    signatureDataUrl: signature,
  }

  return (
    <div className="doctor-prescription voice-prescription-demo">
      <header className="doctor-prescription-toolbar voice-prescription-demo-toolbar">
        <button type="button" className="secondary-button voice-prescription-back-button" onClick={() => navigate(backPath)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5m7 7-7-7 7-7" />
          </svg>
          Back
        </button>
        <div className="doctor-prescription-heading">
          <strong>Voice prescription</strong>
          <span>{appointmentNumber}</span>
        </div>
        <div className="doctor-prescription-toolbar-actions voice-prescription-demo-toolbar-actions">
          <PrescriptionPdfDownloadButton
            targetRef={pdfDocumentRef}
            fileName={`prescription-${text(appointment?.appointmentNumber, String(appointmentId))}.pdf`}
            onError={setPdfError}
            onLanguageChange={(language) => {
              dictationLanguageRef.current = language === 'Hindi'
                ? 'hi-IN'
                : language === 'Bengali' ? 'bn-IN' : 'en-US'
            }}
            languageDisabled={Boolean(startingField || listening || pausedField || stoppingField)}
            translationOptions={featureAccess?.multilingualPdfEnabled ? PRESCRIPTION_PDF_TRANSLATION_OPTIONS : []}
            translatePdf={(language) => translatePrescriptionPdf(prescriptionDocumentData, language)}
            disabled={pdfSettingsLoading}
          />
          {appointmentCompleted && (
            <span className={`doctor-appts-status-pill ${lookupStatusClass('appointment.status', appointment?.status)} doctor-prescription-completed`} role="status">
              Completed
            </span>
          )}
          {!appointmentCompleted && (
            <>
              <button
                type="button"
                className={`secondary-button doctor-prescription-save-action${savingAction === 'draft' ? ' is-saving' : ''}`}
                onClick={() => void saveConsultation('draft')}
                disabled={loading || savingAction !== null || paymentLocked || Boolean(startingField || listening || stoppingField || pausedField)}
                aria-busy={savingAction === 'draft'}
              >
                {savingAction === 'draft'
                  ? <><span className="doctor-prescription-save-spinner" aria-hidden="true" />Saving draft…</>
                  : 'Save Draft'}
              </button>
              <button
                type="button"
              className={`primary-button doctor-prescription-complete${savingAction === 'complete' ? ' is-saving' : ''}`}
                onClick={() => void saveConsultation('complete')}
                disabled={loading || savingAction !== null || paymentLocked || Boolean(startingField || listening || stoppingField || pausedField)}
              aria-busy={savingAction === 'complete'}
              >
              {savingAction === 'complete'
                ? <><span className="doctor-prescription-save-spinner" aria-hidden="true" />Completing…</>
                : 'Complete'}
              </button>
            </>
          )}
          <button
            type="button"
            className="secondary-button voice-prescription-clear-draft"
            onClick={() => setClearDraftConfirmationOpen(true)}
            disabled={loading || savingAction !== null || paymentLocked || appointmentCompleted}
          >
            Clear draft
          </button>
          <DoctorMedicineAssistantWidget onCopyToPrescription={copyAssistantResponseToPrescription} />
        </div>
      </header>

      {previousPrescriptionsOpen && createPortal(
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreviousPrescriptionsOpen(false)
          }}
        >
          <section
            className="modal form-modal voice-prescription-history-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="voice-prescription-history-title"
          >
            <div className="modal-heading voice-prescription-history-heading">
              <div>
                <p className="eyebrow">PATIENT HISTORY</p>
                <h2 id="voice-prescription-history-title">Previous prescriptions</h2>
                <span>{patientName(patient, appointment?.patientId)} · {previousPrescriptions.length} found</span>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setPreviousPrescriptionsOpen(false)}
                aria-label="Close previous prescriptions"
              >
                ×
              </button>
            </div>
            <div className="modal-body voice-prescription-history-body">
              {previousPrescriptionsLoading && <p className="voice-prescription-history-empty">Loading previous prescriptions…</p>}
              {previousPrescriptionsError && <div className="alert error" role="alert">{previousPrescriptionsError}</div>}
              {!previousPrescriptionsLoading && !previousPrescriptionsError && previousPrescriptions.length === 0 && (
                <p className="voice-prescription-history-empty">No previous prescriptions found for this patient.</p>
              )}
              {!previousPrescriptionsLoading && previousPrescriptions.length > 0 && (
                <div className="voice-prescription-history-list">
                  {previousPrescriptions.map((record) => {
                    const data = record.data
                    return (
                      <details className="voice-prescription-history-card" name="previous-prescriptions" key={record.consultationId}>
                        <summary>
                          <strong>{record.appointmentNumber || record.consultationNumber || `Appointment #${record.appointmentId}`}</strong>
                          <time>{formatDay(record.startAt)}</time>
                        </summary>
                        <PrescriptionDocument
                          data={{
                            ...prescriptionDocumentData,
                            patientName: record.patientName || patientName(patient, record.patientId),
                            patientAge: patientAgeAtAppointment(patient, record.startAt),
                            prescriptionDate: formatWeekdayDate(record.startAt),
                            prescriptionDateValue: String(record.startAt ?? ''),
                            prescriptionTime: '',
                            vitals: {
                              'Blood Pressure': text(data?.vitals?.['Blood Pressure'], ''),
                              Pulse: text(data?.vitals?.Pulse, ''),
                              Temperature: text(data?.vitals?.Temperature, ''),
                              Weight: text(data?.vitals?.Weight, ''),
                              Height: text(data?.vitals?.Height, ''),
                              'SpO₂': text(data?.vitals?.['SpO₂'], ''),
                              'Respiratory Rate': text(data?.vitals?.['Respiratory Rate'], ''),
                            },
                            chiefComplaint: record.chiefComplaint || '',
                            diagnosis: data?.diagnosis || '',
                            prescriptionNotes: data?.prescriptionNotes || '',
                            medications: (data?.medications ?? [])
                              .filter((item) => item.medication.trim())
                              .map(medicationForSingleLinePreview),
                            labTests: (data?.labTests ?? [])
                              .filter((item) => item.testId.trim())
                              .map((item) => ({
                                id: item.id,
                                name: item.testId,
                                priority: item.priority,
                                notes: item.notes,
                              })),
                            advice: data?.advice || '',
                            followUpDate: record.followUpDate ? appointmentDate(record.followUpDate) : '',
                            followUpNotes: data?.followUpNotes || '',
                          }}
                        />
                      </details>
                    )
                  })}
                </div>
              )}
            </div>
          </section>
        </div>,
        document.body,
      )}

      {medicinePickerOpen && createPortal(
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setMedicinePickerOpen(false)
          }}
        >
          <section
            className="modal form-modal voice-prescription-medicine-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="voice-prescription-medicine-title"
          >
            <div className="modal-heading voice-prescription-history-heading">
              <div>
                <p className="eyebrow">MEDICINE MASTER</p>
                <h2 id="voice-prescription-medicine-title">Add medicines</h2>
                <span>Search and add several medicines, with dosage and route for each.</span>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setMedicinePickerOpen(false)}
                aria-label="Close medicine picker"
              >
                ×
              </button>
            </div>
            <div className="modal-body voice-prescription-medicine-body">
              {medicinePickerRows.map((row, index) => (
                <section className="voice-prescription-medicine-row" key={row.id} aria-label={`Medicine row ${index + 1}`}>
                  <div className="voice-prescription-medicine-row-heading">
                    <strong>Medicine {index + 1}</strong>
                    <button
                      type="button"
                      className="voice-prescription-medicine-row-remove"
                      onClick={() => setMedicinePickerRows((current) => current.filter((item) => item.id !== row.id))}
                      aria-label={`Remove medicine row ${index + 1}`}
                    >
                      ×
                    </button>
                  </div>
                  <label className="voice-prescription-medicine-search">
                    <span>Medicine</span>
                    <MedicineSearchCombobox
                      value={row.medication}
                      label={`Medicine ${index + 1}`}
                      onChange={(value) => updateMedicinePickerRow(row.id, 'medication', value)}
                    />
                  </label>
                  <div className="voice-prescription-medicine-row-details">
                    <label>
                      <span>Dosage</span>
                      <input
                        value={row.dosage}
                        placeholder="e.g. 500 mg"
                        onChange={(event) => updateMedicinePickerRow(row.id, 'dosage', event.target.value)}
                      />
                    </label>
                    <label>
                      <span>Frequency</span>
                      <select
                        value={row.frequency}
                        onChange={(event) => updateMedicinePickerRow(row.id, 'frequency', event.target.value)}
                      >
                        {!onceDailyOption && <option value="Once daily">Once daily</option>}
                        {frequencyOptions.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                        {!onceWeeklyOption && <option value="Once a week">Once a week</option>}
                      </select>
                    </label>
                    <label>
                      <span>Duration (in days)</span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={row.duration}
                        placeholder="e.g. 5"
                        onChange={(event) => updateMedicinePickerRow(row.id, 'duration', event.target.value)}
                      />
                    </label>
                    <label>
                      <span>Route</span>
                      <select
                        value={row.route}
                        onChange={(event) => updateMedicinePickerRow(row.id, 'route', event.target.value)}
                      >
                        {!oralRoute && <option value="Oral">Oral</option>}
                        {!row.route && <option value="">Select route</option>}
                        {routeOptions.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </section>
              ))}
              <button
                type="button"
                className="secondary-button voice-prescription-medicine-add-row"
                onClick={addMedicinePickerRow}
              >
                <span aria-hidden="true">+</span> Add another medicine
              </button>
            </div>
            <div className="modal-actions voice-prescription-medicine-actions">
              <button type="button" className="secondary-button" onClick={() => setMedicinePickerOpen(false)}>Close</button>
              <button type="button" className="primary-button" onClick={addSelectedMedicines}>
                {medicinePickerRows.filter((row) => row.medication.trim()).length > 0
                  ? `Add ${medicinePickerRows.filter((row) => row.medication.trim()).length} selected`
                  : 'Add selected'}
              </button>
            </div>
          </section>
        </div>,
        document.body,
      )}

      {loadError && <div className="alert error page-alert" role="alert">{loadError}</div>}
      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      {clearDraftConfirmationOpen && (
        <ConfirmDialog
          title="Clear this prescription draft?"
          description="All prescription details and vitals currently entered on this screen will be cleared. This cannot be undone."
          confirmLabel="Clear draft"
          onCancel={() => setClearDraftConfirmationOpen(false)}
          onConfirm={() => {
            clearDraft()
            setClearDraftConfirmationOpen(false)
          }}
        />
      )}
      {paymentLocked && (
        <div className="doctor-prescription-payment-notice" role="status" aria-live="polite">
          <span className="doctor-prescription-payment-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 10V7a5 5 0 0 1 10 0v3" />
              <rect x="4" y="10" width="16" height="11" rx="2" />
              <path d="m9 15 2 2 4-4" />
            </svg>
          </span>
          <span className="doctor-prescription-payment-copy">
            <strong>Payment completed</strong>
            <span>Payment has already been made. This appointment and prescription cannot be updated.</span>
          </span>
        </div>
      )}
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
              {patientPhone && <span>Phone: {patientPhone}</span>}
            </p>
          </div>
        </div>
        <div className="doctor-prescription-facts">
          <div><span>Date</span><strong>{formatWeekdayDate(appointment?.startAt)}</strong></div>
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
              <input
                aria-label={label}
                type="text"
                maxLength={15}
                value={vitals[label] ?? ''}
                onChange={(event) => setVitals((current) => ({ ...current, [label]: event.target.value }))}
                disabled={loading || savingAction !== null || paymentLocked || appointmentCompleted}
              />
            </label>
          ))}
          <div className="voice-prescription-history-cell">
            <button
              type="button"
              className="secondary-button voice-prescription-history-button"
              onClick={() => setPreviousPrescriptionsOpen(true)}
              disabled={!appointment || loading || previousPrescriptionsLoading}
              aria-label={previousPrescriptionsLoading ? 'Loading previous prescriptions' : `Previous prescriptions, ${previousPrescriptions.length} total`}
              aria-haspopup="dialog"
              aria-expanded={previousPrescriptionsOpen}
              title={`${previousPrescriptions.length} previous ${previousPrescriptions.length === 1 ? 'prescription' : 'prescriptions'}`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7.7 17.7a4 4 0 0 1 0-5.6l4.4-4.4a4 4 0 0 1 5.6 5.6l-4.4 4.4a4 4 0 0 1-5.6 0z" />
                <path d="m10 10 6 6" />
              </svg>
              <span className="voice-prescription-history-label">Previous Prescriptions</span>
              <span className="voice-prescription-history-count">{previousPrescriptionsLoading ? '…' : previousPrescriptions.length}</span>
            </button>
          </div>
        </div>
      </section>

      <div className="voice-prescription-demo-editor-preview">
        <section className="voice-prescription-demo-editor" aria-label="Prescription draft fields">
          <div className="voice-prescription-demo-editor-heading">
            <div>
              <h2>Prescription details</h2>
              <span>Use each field’s mic to dictate directly into its textbox.</span>
            </div>
          </div>
          <p className="voice-prescription-demo-dictation-hint">Dictation uses the language selected beside Download PDF. Recognized text appends live; audio is not saved.</p>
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
                        onClick={() => void startListening(key)}
                        disabled={loading || startingField !== null || listening || stoppingField !== null || pausedField !== null || savingAction !== null || paymentLocked || appointmentCompleted}
                        title="Start Gemini dictation"
                        aria-label={`Start Gemini dictation for ${label}`}
                      >
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11h-2z" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className={`voice-dictation-control is-pause${pausedField === key ? ' is-resume' : ''}`}
                        onClick={pausedField === key ? () => resumeFieldListening(key) : () => pauseFieldListening(key)}
                        disabled={startingField !== null || stoppingField !== null || !(listening && listeningField === key) && pausedField !== key || savingAction !== null || paymentLocked || appointmentCompleted}
                        title={pausedField === key ? 'Resume' : 'Pause'}
                        aria-label={`${pausedField === key ? 'Resume' : 'Pause'} Gemini dictation for ${label}`}
                      >
                        {pausedField === key
                          ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7L8 5z" /></svg>
                          : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3v14H7V5zm7 0h3v14h-3V5z" /></svg>}
                      </button>
                      <button
                        type="button"
                        className="voice-dictation-control is-stop"
                        onClick={() => stopFieldListening(key)}
                        disabled={stoppingField === key || !(listening && listeningField === key) && pausedField !== key || savingAction !== null || paymentLocked || appointmentCompleted}
                        title="Stop"
                        aria-label={`Stop Gemini dictation for ${label}`}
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
                      disabled={loading || savingAction !== null || paymentLocked || appointmentCompleted}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3" />
                      </svg>
                    </button>
                    {key === 'medicine' && (
                      <button
                        type="button"
                        className="voice-prescription-demo-clear voice-prescription-medicine-picker-trigger"
                        onClick={openMedicinePicker}
                        title="Add medicines from Medicine Master"
                        aria-label="Search and add medicines"
                        aria-haspopup="dialog"
                        aria-expanded={medicinePickerOpen}
                        disabled={loading || savingAction !== null || paymentLocked || appointmentCompleted}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                          <path d="M12 5v14M5 12h14" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
                {renderFieldStatus(key)}
                <textarea
                  id={`voice-prescription-demo-${key}`}
                  ref={(element) => {
                    if (element) textareaRefs.current[key] = element
                    else delete textareaRefs.current[key]
                  }}
                  rows={rows}
                  value={liveDraft[key]}
                  onFocus={() => selectField(key)}
                  onChange={(event) => updateDraftField(key, event.target.value)}
                  placeholder={label}
                  disabled={loading || savingAction !== null || paymentLocked || appointmentCompleted}
                />
                <p className="voice-prescription-demo-field-note">
                  Say “add new line” to insert a line break.
                </p>
                {key === 'medicine' && (
                  <p className="voice-prescription-medicine-assistant-hint">
                    <span aria-hidden="true">✦</span>
                    Unsure about a medicine name? Ask the BIZSUITE AI assistant for help.
                  </p>
                )}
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
          <p className="voice-prescription-demo-preview-note">Save the draft to keep these changes on the appointment.</p>
        </aside>
      </div>
    </div>
  )
}
