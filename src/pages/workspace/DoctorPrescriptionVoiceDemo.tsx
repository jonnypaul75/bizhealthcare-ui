import { useEffect, useRef, useState } from 'react'
import {
  getAppointmentPrescription,
  getRecordById,
  type AppointmentPrescriptionRecord,
  type JsonRecord,
} from '../../api'
import { errorMessage, formatTimeRange, text } from '../../format'
import { lookupLabel } from '../../lookups'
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

const DEMO_APPOINTMENT_ID = 50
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

export function DoctorPrescriptionVoiceDemoScreen() {
  const { navigate } = useRoute()
  const [appointment, setAppointment] = useState<JsonRecord | null>(null)
  const [patient, setPatient] = useState<JsonRecord>()
  const [doctor, setDoctor] = useState<JsonRecord>()
  const [savedPrescription, setSavedPrescription] = useState<AppointmentPrescriptionRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [activeField, setActiveField] = useState<DraftField>('chiefComplaint')
  const [interimTranscript, setInterimTranscript] = useState('')
  const [listening, setListening] = useState(false)
  const [speechError, setSpeechError] = useState('')
  const [commandFeedback, setCommandFeedback] = useState('')
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const activeFieldRef = useRef<DraftField>('chiefComplaint')
  const recognitionAvailable = Boolean(speechConstructor())

  useEffect(() => {
    let active = true
    async function loadAppointment() {
      try {
        const foundAppointment = await getRecordById(`/api/Appointments/${DEMO_APPOINTMENT_ID}`)
        if (!foundAppointment || foundAppointment.isDeleted === true) {
          if (active) setLoadError(`Appointment #${DEMO_APPOINTMENT_ID} could not be found.`)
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
          getAppointmentPrescription(DEMO_APPOINTMENT_ID),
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
  }, [])

  useEffect(() => () => {
    recognitionRef.current?.abort()
    recognitionRef.current = null
  }, [])

  function fieldLabel(field: DraftField) {
    return DRAFT_FIELDS.find((item) => item.key === field)?.label ?? field
  }

  function handleRecognizedText(spoken: string) {
    const command = interpretVoiceCommand(spoken, activeFieldRef.current)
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

  function startListening() {
    const Constructor = speechConstructor()
    if (!Constructor) {
      setSpeechError('Voice recognition is not available in this browser.')
      return
    }

    setSpeechError('')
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
      if (finalText.trim()) handleRecognizedText(finalText)
      setInterimTranscript(interimText.trim())
    }
    recognition.onerror = (event) => {
      setListening(false)
      if (event.error === 'aborted') return
      setSpeechError(event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Allow microphone access in your browser and try again.'
        : 'Speech recognition stopped. Please try again.')
    }
    recognition.onend = () => {
      setListening(false)
      setInterimTranscript('')
      if (recognitionRef.current === recognition) recognitionRef.current = null
    }
    recognitionRef.current = recognition

    try {
      recognition.start()
    } catch {
      recognitionRef.current = null
      setListening(false)
      setSpeechError('Voice recognition could not start. Please try again.')
    }
  }

  function stopListening() {
    recognitionRef.current?.stop()
  }

  function clearDraft() {
    recognitionRef.current?.abort()
    recognitionRef.current = null
    setListening(false)
    setInterimTranscript('')
    setDraft(emptyDraft())
    setSpeechError('')
    setCommandFeedback('')
  }

  function selectField(field: DraftField) {
    activeFieldRef.current = field
    setActiveField(field)
    setInterimTranscript('')
    setCommandFeedback('')
  }

  const liveDraft = { ...draft }
  if (interimTranscript) {
    liveDraft[activeField] = appendText(draft[activeField], interimTranscript)
  }
  const patientNumber = text(patient?.patientNumber, '')
  const patientPhone = text(patient?.phone, '')
  const sex = lookupLabel('patient.sex', patient?.sex) || text(patient?.sex, '')
  const patientAge = patientAgeAtAppointment(patient, appointment?.startAt)
  const appointmentNumber = text(appointment?.appointmentNumber, `Appointment #${DEMO_APPOINTMENT_ID}`)
  const appointmentType = lookupLabel('appointment.type', appointment?.appointmentType) || text(appointment?.appointmentType)
  const doctorName = text(doctor?.name, '—')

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
        <button type="button" className="secondary-button" onClick={clearDraft}>Clear draft</button>
      </header>

      {loadError && <div className="alert error page-alert" role="alert">{loadError}</div>}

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
              <span>Click a text box to choose where speech is entered.</span>
            </div>
            <button
              type="button"
              className={`voice-prescription-demo-mic${listening ? ' is-listening' : ''}`}
              onClick={listening ? stopListening : startListening}
              disabled={!recognitionAvailable}
              aria-label={listening ? 'Stop listening' : 'Start listening'}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="9" y="2" width="6" height="12" rx="3" />
                <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" />
              </svg>
            </button>
          </div>
          <p className="voice-prescription-demo-listening-status" role="status">
            {listening ? `Listening for ${DRAFT_FIELDS.find((field) => field.key === activeField)?.label.toLowerCase()}...` : recognitionAvailable ? 'Ready to listen' : 'Voice recognition unavailable'}
          </p>
          {commandFeedback && <p className="voice-prescription-demo-command-feedback" role="status">{commandFeedback}</p>}
          <p className="voice-prescription-demo-command-hint">Say "write in medicine box" to switch fields, or "remove medicine box" to clear it.</p>
          {speechError && <p className="voice-prescription-demo-error" role="alert">{speechError}</p>}
          <div className="voice-prescription-demo-fields">
            {DRAFT_FIELDS.map(({ key, label, rows }) => (
              <label className={activeField === key ? 'is-active' : ''} key={key}>
                <span>{label}</span>
                <textarea
                  rows={rows}
                  value={liveDraft[key]}
                  onFocus={() => selectField(key)}
                  onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
                  placeholder={label}
                />
              </label>
            ))}
          </div>
        </section>

        <aside className="voice-prescription-demo-preview" aria-label="Live prescription preview">
          <header className="voice-prescription-demo-preview-heading">
            <div>
              <span>LIVE PREVIEW</span>
              <h2>Consultation draft</h2>
            </div>
            <i aria-label="Live" />
          </header>
          <div className="voice-prescription-demo-preview-patient">
            <span>Patient</span>
            <strong>{patientName(patient, appointment?.patientId)}</strong>
            <small>{appointmentNumber}{patientAge !== '—' ? ` · ${patientAge}` : ''}</small>
          </div>
          <div className="voice-prescription-demo-preview-vitals">
            {['Blood Pressure', 'Pulse', 'Temperature', 'Weight'].map((label) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{text(savedPrescription?.data?.vitals?.[label])}</strong>
              </div>
            ))}
          </div>
          <div className="voice-prescription-demo-preview-sections">
            {DRAFT_FIELDS.map(({ key, label }) => (
              <section key={key}>
                <h3>{label}</h3>
                <p>{liveDraft[key] || '—'}</p>
              </section>
            ))}
          </div>
          <p className="voice-prescription-demo-preview-note">Demo only. Changes are not saved to the appointment.</p>
        </aside>
      </div>
    </div>
  )
}
