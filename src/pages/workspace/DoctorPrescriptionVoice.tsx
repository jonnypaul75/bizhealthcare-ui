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
import { GeminiSocketDictation } from '../../voice/GeminiSocketDictation'
import '../../styles/pages/doctor-prescription-voice-demo.css'

type DraftField = 'chiefComplaint' | 'prescription' | 'diagnosis' | 'medicine' | 'labTest' | 'followUp'
type Draft = Record<DraftField, string>

const DEFAULT_VOICE_APPOINTMENT_ID = 50
const VITAL_LABELS = ['Blood Pressure', 'Pulse', 'Temperature', 'Weight', 'Height', 'SpO₂', 'Respiratory Rate'] as const
const DRAFT_FIELDS: Array<{ key: DraftField; label: string; rows: number }> = [
  { key: 'chiefComplaint', label: 'Chief complaint', rows: 3 },
  { key: 'prescription', label: 'Prescription', rows: 4 },
  { key: 'diagnosis', label: 'Diagnosis', rows: 2 },
  { key: 'medicine', label: 'Medicine', rows: 3 },
  { key: 'labTest', label: 'Lab test', rows: 3 },
  { key: 'followUp', label: 'Follow-up', rows: 2 },
]

function appendText(current: string, next: string) {
  const value = next.trim()
  if (!value) return current
  return current.trim() ? `${current.trim()} ${value}` : value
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
    prescription: '',
    diagnosis: '',
    medicine: '',
    labTest: '',
    followUp: '',
  }
}

export function DoctorPrescriptionVoiceScreen({
  appointmentId = DEFAULT_VOICE_APPOINTMENT_ID,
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
  const [listening, setListening] = useState(false)
  const [startingField, setStartingField] = useState<DraftField | null>(null)
  const [listeningField, setListeningField] = useState<DraftField | null>(null)
  const [pausedField, setPausedField] = useState<DraftField | null>(null)
  const [stoppingField, setStoppingField] = useState<DraftField | null>(null)
  const [speechError, setSpeechError] = useState('')
  const pdfDocumentRef = useRef<HTMLElement>(null)
  const dictationRef = useRef<GeminiSocketDictation | null>(null)
  const transcriptionFieldRef = useRef<DraftField | null>(null)
  const completedTranscriptRef = useRef('')
  const currentTurnTranscriptRef = useRef('')
  const dictationLanguageRef = useRef('en-US')

  useEffect(() => {
    const dictation = new GeminiSocketDictation({
      onTranscript: (transcript) => {
        if (!transcriptionFieldRef.current) return
        currentTurnTranscriptRef.current = mergeTranscript(currentTurnTranscriptRef.current, transcript)
      },
      onTurnComplete: finalizeTranscriptTurn,
      onStopped: () => {
        commitDictationTranscript()
        transcriptionFieldRef.current = null
        setListening(false)
        setListeningField(null)
        setPausedField(null)
        setStartingField(null)
        setStoppingField(null)
      },
      onError: (cause) => {
        completedTranscriptRef.current = ''
        currentTurnTranscriptRef.current = ''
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
    setDraft(emptyDraft())
    setActiveField('chiefComplaint')
    dictationRef.current?.cancel()
    transcriptionFieldRef.current = null
    completedTranscriptRef.current = ''
    currentTurnTranscriptRef.current = ''
    setListening(false)
    setStartingField(null)
    setListeningField(null)
    setPausedField(null)
    setStoppingField(null)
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

  function fieldLabel(field: DraftField) {
    return DRAFT_FIELDS.find((item) => item.key === field)?.label ?? field
  }

  function finalizeTranscriptTurn() {
    const transcript = currentTurnTranscriptRef.current.trim()
    if (transcript) {
      completedTranscriptRef.current = appendText(completedTranscriptRef.current, transcript)
    }
    currentTurnTranscriptRef.current = ''
  }

  function commitDictationTranscript() {
    finalizeTranscriptTurn()
    const field = transcriptionFieldRef.current
    const transcript = completedTranscriptRef.current.trim()
    if (field && transcript) {
      setDraft((current) => ({
        ...current,
        [field]: appendText(current[field], transcript),
      }))
    }
    completedTranscriptRef.current = ''
  }

  async function startListening(targetField: DraftField) {
    if (startingField || listening || stoppingField || (pausedField && pausedField !== targetField)) return

    if (pausedField !== targetField) {
      completedTranscriptRef.current = ''
      currentTurnTranscriptRef.current = ''
    }
    selectField(targetField)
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
        completedTranscriptRef.current = ''
        currentTurnTranscriptRef.current = ''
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

  function clearDraft() {
    dictationRef.current?.cancel()
    transcriptionFieldRef.current = null
    completedTranscriptRef.current = ''
    currentTurnTranscriptRef.current = ''
    setDraft(emptyDraft())
    setListening(false)
    setStartingField(null)
    setListeningField(null)
    setPausedField(null)
    setStoppingField(null)
    setSpeechError('')
  }

  function clearDraftField(field: DraftField) {
    if (transcriptionFieldRef.current === field) {
      dictationRef.current?.cancel()
      transcriptionFieldRef.current = null
      completedTranscriptRef.current = ''
      currentTurnTranscriptRef.current = ''
      setListening(false)
      setStartingField(null)
      setListeningField(null)
      setPausedField(null)
      setStoppingField(null)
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
    setActiveField(field)
  }

  const liveDraft = draft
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
          <strong>Voice prescription</strong>
          <span>{appointmentNumber} · Draft only</span>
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
            <span className={`doctor-appts-status-pill ${lookupStatusClass('appointment.status', appointment?.status)}`} role="status">
              Completed
            </span>
          )}
          <DoctorMedicineAssistantWidget onCopyToPrescription={copyAssistantResponseToPrescription} />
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
              <span>Use each field’s mic to dictate directly into its textbox.</span>
            </div>
          </div>
          <p className="voice-prescription-demo-listening-status" role="status">
            {listening
              ? `Listening for ${fieldLabel(listeningField ?? activeField).toLowerCase()}...`
              : startingField
                ? `Connecting to Gemini for ${fieldLabel(startingField).toLowerCase()}...`
                : stoppingField
                  ? `Finishing ${fieldLabel(stoppingField).toLowerCase()} transcription...`
                  : pausedField
                    ? `Paused for ${fieldLabel(pausedField).toLowerCase()}`
                    : 'Ready for Gemini dictation'}
          </p>
          <p className="voice-prescription-demo-dictation-hint">Dictation uses the language selected beside Download PDF. Audio is not saved; the complete transcript is appended only when you stop.</p>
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
                        disabled={startingField !== null || listening || stoppingField !== null || pausedField !== null}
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
                        disabled={startingField !== null || stoppingField !== null || !(listening && listeningField === key) && pausedField !== key}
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
                        disabled={stoppingField === key || !(listening && listeningField === key) && pausedField !== key}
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
              <p>Printable prescription format · updates after you stop dictating</p>
            </div>
          </header>
          <PrescriptionDocument ref={pdfDocumentRef} data={prescriptionDocumentData} />
          <p className="voice-prescription-demo-preview-note">Demo only. Changes are not saved to the appointment.</p>
        </aside>
      </div>
    </div>
  )
}
