import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  getAccessProfile,
  getRecordById,
  getDoctorPrescriptionLetterhead,
  getDoctorPrescriptionSignature,
  getDoctorPrescriptionTemplate,
  getAppointmentPrescription,
  getAppointmentPrescriptionAudio,
  getTenantFeatureAccess,
  hasPrescriptionRows,
  JsonRecord,
  listRecords,
  PrescriptionLabTestData,
  PrescriptionMedicationData,
  type AccessProfile,
  type DoctorPrescriptionLetterhead,
  type TenantFeatureAccess,
  type PrescriptionTemplate,
  searchMedicines,
  saveAppointmentPrescription,
  saveAppointmentPrescriptionAudio,
} from '../../api'
import { Combobox, type ComboboxOption } from '../../components/Combobox'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { generateAndSaveInvoicePdfForAppointment } from '../../components/InvoiceDocument'
import { VoiceDictationTextarea, type DictationAudioField } from '../../components/VoiceDictationTextarea'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { VoiceDictationVitals, type VitalsValues } from '../../components/VoiceDictationVitals'
import { DoctorMedicineAssistantWidget } from '../../components/DoctorMedicineAssistantWidget'
import {
  PrescriptionDocument,
  PrescriptionPdfDownloadButton,
  type PrescriptionDocumentData,
} from '../../components/PrescriptionPdf'
import { PRESCRIPTION_PDF_TRANSLATION_OPTIONS, translatePrescriptionPdf } from '../../components/prescriptionTranslation'
import { Toast, type ToastTone } from '../../components/Toast'
import { errorMessage, formatTimeRange, formatWeekdayDate, text } from '../../format'
import { lookupKind, lookupLabel, lookupRows, lookupStatusClass } from '../../lookups'
import { useRoute } from '../../routing'

type MedicationDraft = PrescriptionMedicationData
type LabTestDraft = PrescriptionLabTestData
type PendingPrescriptionRemoval =
  | { kind: 'medication'; id: number; index: number }
  | { kind: 'lab-test'; id: number; index: number }

const VITAL_LABELS: Array<keyof VitalsValues> = ['Blood Pressure', 'Pulse', 'Temperature', 'Weight', 'Height', 'SpO₂', 'Respiratory Rate']
const DICTATION_AUDIO_FIELDS: Array<{ field: DictationAudioField; label: string }> = [
  { field: 'chiefComplaint', label: 'Chief complaint' },
  { field: 'prescriptionNotes', label: 'Prescription notes' },
  { field: 'diagnosis', label: 'Diagnosis' },
  { field: 'advice', label: 'Advice and instructions' },
  { field: 'privateNotes', label: 'Doctor’s private notes' },
]
type DictationAudioMap = Partial<Record<DictationAudioField, Blob>>

function emptyMedication(id: number): MedicationDraft {
  return { id, medication: '', dosage: '', frequency: '', duration: '', route: '', instructions: '' }
}

function normalizeMedicationIds(items: MedicationDraft[]) {
  const usedIds = new Set<number>()
  let nextId = Math.max(0, ...items.map((item) => Number.isSafeInteger(item.id) && item.id > 0 ? item.id : 0)) + 1
  const medications = items.map((item) => {
    const hasUniqueId = Number.isSafeInteger(item.id) && item.id > 0 && !usedIds.has(item.id)
    const id = hasUniqueId ? item.id : nextId++
    usedIds.add(id)
    return id === item.id ? item : { ...item, id }
  })
  return { medications, nextId }
}

function emptyLabTest(id: number): LabTestDraft {
  return { id, testId: '', priority: '', notes: '' }
}

function MedicineAutocomplete({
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

  return (
    <Combobox
      aria-label={label}
      value={value}
      options={options}
      onChange={onChange}
      onQueryChange={setQuery}
      allowCustomValue
      customValueLabel={(term) => `Add "${term}" as a custom medicine`}
      minQueryLength={2}
      loading={loading}
      emptyMessage={searchError || 'No medicines found'}
      placeholder="Type 2 characters to search"
      autoComplete="off"
    />
  )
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

function patientName(patient: JsonRecord | undefined, patientId: unknown) {
  if (!patient) return `Patient #${text(patientId)}`
  const displayName = text(patient.displayName, '')
  if (displayName && displayName !== '—') return displayName
  return [patient.firstName, patient.lastName].filter(Boolean).join(' ').trim() || `Patient #${text(patientId)}`
}

function appointmentDate(value: unknown) {
  if (value == null || value === '') return '—'
  const date = new Date(String(value))
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}

function CollapsibleCard({
  title,
  icon,
  children,
  actions,
  headerContent,
  className = '',
}: {
  title: string
  icon?: string
  children: ReactNode
  actions?: ReactNode
  headerContent?: ReactNode
  className?: string
}) {
  const [collapsed, setCollapsed] = useState(false)
  return (
    <section className={`doctor-prescription-card${className ? ` ${className}` : ''}`}>
      <header className="doctor-prescription-card-heading">
        {headerContent ?? (
          <div className="doctor-prescription-section-title">
            {icon && <span className="doctor-prescription-icon">{icon}</span>}
            <h3>{title}</h3>
          </div>
        )}
        {actions}
        <button
          type="button"
          className="doctor-prescription-collapse"
          aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${title}`}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((current) => !current)}
        >
          <span aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
        </button>
      </header>
      {!collapsed && <div className="doctor-prescription-card-body">{children}</div>}
    </section>
  )
}

export function DoctorPrescriptionScreen({ appointmentId }: { appointmentId: number }) {
  const { navigate } = useRoute()
  const backPath = new URLSearchParams(window.location.search).get('from') === 'prescriptions'
    ? '/doctor/rx'
    : '/appointments'
  const [appointment, setAppointment] = useState<JsonRecord | null>(null)
  const [patient, setPatient] = useState<JsonRecord>()
  const [doctor, setDoctor] = useState<JsonRecord>()
  const [profile, setProfile] = useState<AccessProfile | null>(null)
  const [pdfSettingsLoading, setPdfSettingsLoading] = useState(true)
  const [pdfSettingsError, setPdfSettingsError] = useState('')
  const [letterhead, setLetterhead] = useState<DoctorPrescriptionLetterhead | null>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [template, setTemplate] = useState<PrescriptionTemplate>('normal')
  const [accentColor, setAccentColor] = useState<string | null>(null)
  const [labCatalog, setLabCatalog] = useState<JsonRecord[]>([])
  const [labCatalogLoading, setLabCatalogLoading] = useState(true)
  const [labCatalogError, setLabCatalogError] = useState('')
  const [featureAccess, setFeatureAccess] = useState<TenantFeatureAccess | null>(null)
  const [featureAccessError, setFeatureAccessError] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const [savingAction, setSavingAction] = useState<'draft' | 'complete' | null>(null)
  const [consultationStatus, setConsultationStatus] = useState<number | null>(null)
  const [vitals, setVitals] = useState<VitalsValues>(emptyVitals)
  const [audioBlobs, setAudioBlobs] = useState<DictationAudioMap>({})
  const [audioUploadsInProgress, setAudioUploadsInProgress] = useState(0)
  const [activeDictations, setActiveDictations] = useState<Set<DictationAudioField>>(() => new Set())
  const [chiefComplaint, setChiefComplaint] = useState('')
  const [prescriptionNotes, setPrescriptionNotes] = useState('')
  const [diagnosis, setDiagnosis] = useState('')
  const [medications, setMedications] = useState(() => [emptyMedication(1)])
  const [pendingRemoval, setPendingRemoval] = useState<PendingPrescriptionRemoval | null>(null)
  const [nextMedicationId, setNextMedicationId] = useState(2)
  const [labTests, setLabTests] = useState<LabTestDraft[]>([])
  const [nextLabTestId, setNextLabTestId] = useState(1)
  const [advice, setAdvice] = useState('')
  const [followUpDate, setFollowUpDate] = useState('')
  const [followUpNotes, setFollowUpNotes] = useState('')
  const [consultationFee, setConsultationFee] = useState('')
  const [consultationFeeOverride, setConsultationFeeOverride] = useState(false)
  const [privateNotes, setPrivateNotes] = useState('')
  const pdfDocumentRef = useRef<HTMLElement>(null)
  const toastId = useRef(0)
  const pendingAudioRef = useRef<DictationAudioMap>({})
  const audioUploadPromisesRef = useRef<Partial<Record<DictationAudioField, Promise<void>>>>({})
  const frequencyOptions = lookupRows('prescription.frequency')
  const routeOptions = lookupRows('prescription.route')

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: ++toastId.current, message, tone })
  }

  function copyAssistantResponseToPrescription(response: string) {
    if (paymentLocked) {
      showToast('This prescription cannot be updated because payment is complete.', 'error')
      return false
    }

    const text = response.trim()
    if (!text) {
      showToast('There is no assistant response to add.', 'error')
      return false
    }

    setPrescriptionNotes((current) => current.trim()
      ? `${current.trimEnd()}\n\n${text}`
      : text)
    return true
  }

  function updatePendingAudio(field: DictationAudioField, audio: Blob | null) {
    const updated = { ...pendingAudioRef.current }
    if (audio) updated[field] = audio
    else delete updated[field]
    pendingAudioRef.current = updated
  }

  function setDictationBusy(field: DictationAudioField, busy: boolean) {
    setActiveDictations((current) => {
      if (current.has(field) === busy) return current
      const updated = new Set(current)
      if (busy) updated.add(field)
      else updated.delete(field)
      return updated
    })
  }

  function queueAudioSave(field: DictationAudioField, audio: Blob) {
    const previous = audioUploadPromisesRef.current[field] ?? Promise.resolve()
    const label = DICTATION_AUDIO_FIELDS.find((item) => item.field === field)?.label ?? field
    setAudioUploadsInProgress((current) => current + 1)

    const upload = previous.catch(() => undefined).then(async () => {
      if (pendingAudioRef.current[field] !== audio) return
      try {
        await saveAppointmentPrescriptionAudio(appointmentId, field, audio)
      } catch (cause) {
        throw new Error(
          `Audio for ${label} could not be saved: ${errorMessage(cause)} It will be retried when you save the consultation.`,
        )
      }
      if (pendingAudioRef.current[field] === audio) {
        updatePendingAudio(field, null)
        setConsultationStatus((current) => current ?? 1)
      }
    }).finally(() => {
      setAudioUploadsInProgress((current) => Math.max(0, current - 1))
    })

    audioUploadPromisesRef.current[field] = upload
    const clearCompletedUpload = () => {
      if (audioUploadPromisesRef.current[field] === upload)
        delete audioUploadPromisesRef.current[field]
    }
    void upload.then(clearCompletedUpload, clearCompletedUpload)
    return upload
  }

  function recordAudio(field: DictationAudioField, audio: Blob) {
    setAudioBlobs((current) => ({ ...current, [field]: audio }))
    updatePendingAudio(field, audio)
    void queueAudioSave(field, audio).catch((cause) => {
      if (pendingAudioRef.current[field] === audio)
        showToast(errorMessage(cause), 'error')
    })
  }

  async function savePendingAudio() {
    for (const { field } of DICTATION_AUDIO_FIELDS) {
      const audio = pendingAudioRef.current[field]
      if (!audio) continue
      await queueAudioSave(field, audio)
    }
  }

  function updateMedication(id: number, field: keyof Omit<MedicationDraft, 'id'>, value: string) {
    setMedications((current) => current.map((item) => item.id === id ? { ...item, [field]: value } : item))
  }

  function updateLabTest(id: number, field: keyof Omit<LabTestDraft, 'id'>, value: string) {
    setLabTests((current) => current.map((item) => item.id === id ? { ...item, [field]: value } : item))
  }

  function confirmRemoveDraftItem() {
    if (!pendingRemoval) return
    if (pendingRemoval.kind === 'medication')
      setMedications((current) => current.filter((item) => item.id !== pendingRemoval.id))
    else
      setLabTests((current) => current.filter((item) => item.id !== pendingRemoval.id))
    setPendingRemoval(null)
  }

  async function saveConsultation(action: 'draft' | 'complete') {
    if (savingAction !== null) return
    if (audioUploadsInProgress > 0 || activeDictations.size > 0) {
      showToast('Wait for dictation and audio saving to finish before saving the consultation.', 'error')
      return
    }
    if (action === 'complete' && !hasPrescriptionRows({ medications, labTests })) {
      showToast('Add at least one medication or lab test row before completing this consultation.', 'error')
      return
    }
    const status = action === 'draft' ? 1 : 3
    const hasAudioToSave = DICTATION_AUDIO_FIELDS.some(({ field }) => pendingAudioRef.current[field])
    const saveDraftBeforeCompleting = action === 'complete' && hasAudioToSave
    const body = {
      chiefComplaint,
      followUpDate: followUpDate || null,
      data: {
        vitals,
        prescriptionNotes,
        diagnosis,
        medications,
        labTests,
        advice,
        followUpNotes,
        consultationFee,
        consultationFeeOverride,
        privateNotes,
      },
    }
    setSavingAction(action)
    setToast(null)
    try {
      const saved = await saveAppointmentPrescription(appointmentId, {
        ...body,
        status: saveDraftBeforeCompleting ? 1 : status,
      })
      setConsultationStatus(saved.status)
      await savePendingAudio()
      const finalSave = saveDraftBeforeCompleting
        ? await saveAppointmentPrescription(appointmentId, { ...body, status })
        : saved
      setConsultationStatus(finalSave.status)
      if (action === 'complete') {
        setAppointment((current) => current ? { ...current, status: 4 } : current)
        try {
          await generateAndSaveInvoicePdfForAppointment(appointmentId, true)
        } catch (pdfError) {
          showToast(`Consultation completed, but its invoice PDF could not be saved: ${errorMessage(pdfError)}`, 'error')
          return
        }
        navigate(`${backPath}?completed=1`)
      } else {
        showToast('Draft saved.')
      }
    } catch (saveError) {
      showToast(errorMessage(saveError), 'error')
    } finally {
      setSavingAction(null)
    }
  }

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      setFeatureAccess(null)
      setFeatureAccessError('')
      setPdfSettingsLoading(true)
      setPdfSettingsError('')
      setAudioBlobs({})
      setAppointment(null)
      setPatient(undefined)
      setDoctor(undefined)
      setLabCatalog([])
      setLabCatalogLoading(true)
      setLabCatalogError('')
      pendingAudioRef.current = {}
      setActiveDictations(new Set())
      try {
        function recordSettingsError(label: string, cause: unknown) {
          if (!active) return
          const message = `${label}: ${errorMessage(cause)}`
          setPdfSettingsError((current) => current ? `${current} ${message}` : message)
        }

        const settingsRequests = [
          getDoctorPrescriptionLetterhead()
            .then((value) => { if (active) setLetterhead(value) })
            .catch((cause: unknown) => recordSettingsError('Clinic details', cause)),
          getDoctorPrescriptionSignature()
            .then((value) => { if (active) setSignature(value.dataUrl) })
            .catch((cause: unknown) => recordSettingsError('Signature', cause)),
          getDoctorPrescriptionTemplate()
            .then((value) => {
              if (!active) return
              setTemplate(value.template)
              setAccentColor(value.accentColor ?? null)
            })
            .catch((cause: unknown) => recordSettingsError('PDF template', cause)),
          getAccessProfile()
            .then((value) => { if (active) setProfile(value) })
            .catch((cause: unknown) => recordSettingsError('Doctor profile', cause)),
        ]
        void Promise.all(settingsRequests).then(() => {
          if (active) setPdfSettingsLoading(false)
        })

        const featureAccessRequest = getTenantFeatureAccess()
          .then((value) => {
            if (active) {
              setFeatureAccess(value)
              setFeatureAccessError('')
            }
            return value
          })
          .catch((cause: unknown) => {
            if (active) setFeatureAccessError(`Feature access could not be loaded: ${errorMessage(cause)}`)
            return null
          })

        const appointmentRecord = await getRecordById(`/api/Appointments/${appointmentId}`)
        const foundAppointment = appointmentRecord?.isDeleted === true ? null : appointmentRecord
        if (!foundAppointment) {
          if (active) setAppointment(null)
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
        const [patientRecord, doctorRecord, savedPrescription] = await Promise.all([
          patientRequest,
          doctorRequest,
          getAppointmentPrescription(appointmentId),
        ])
        if (!active) return

        setAppointment(foundAppointment)
        setPatient(patientRecord?.isDeleted === true ? undefined : patientRecord ?? undefined)
        setDoctor(doctorRecord?.isDeleted === true ? undefined : doctorRecord ?? undefined)
        setConsultationStatus(savedPrescription?.status ?? null)
        setChiefComplaint(savedPrescription?.chiefComplaint ?? text(foundAppointment.reason, ''))
        setVitals({ ...emptyVitals(), ...(savedPrescription?.data?.vitals ?? {}) })
        setPrescriptionNotes(savedPrescription?.data?.prescriptionNotes ?? '')
        setDiagnosis(savedPrescription?.data?.diagnosis ?? '')
        const loadedMedications = savedPrescription?.data?.medications ?? [emptyMedication(1)]
        const normalizedMedications = normalizeMedicationIds(loadedMedications)
        setMedications(normalizedMedications.medications)
        setNextMedicationId(normalizedMedications.nextId)
        setLabTests(savedPrescription?.data?.labTests ?? [])
        setNextLabTestId(Math.max(0, ...(savedPrescription?.data?.labTests ?? []).map((item) => item.id)) + 1)
        setAdvice(savedPrescription?.data?.advice ?? '')
        setFollowUpDate(savedPrescription?.followUpDate ?? '')
        setFollowUpNotes(savedPrescription?.data?.followUpNotes ?? '')
        setPrivateNotes(savedPrescription?.data?.privateNotes ?? '')
        setConsultationFeeOverride(savedPrescription?.data?.consultationFeeOverride === true)
        const currentDoctorFee = doctorRecord?.consultationFee == null ? '' : String(doctorRecord.consultationFee)
        setConsultationFee(savedPrescription?.data?.consultationFeeOverride === true
          ? savedPrescription.data.consultationFee ?? currentDoctorFee
          : currentDoctorFee)
        setToast(null)
        pendingAudioRef.current = {}

        void listRecords('/api/Tests')
          .then((testRows) => {
            if (active) setLabCatalog(testRows.filter((row) => row.isDeleted !== true && row.isActive !== false))
          })
          .catch((cause: unknown) => {
            if (active) setLabCatalogError(errorMessage(cause))
          })
          .finally(() => {
            if (active) setLabCatalogLoading(false)
          })

        void featureAccessRequest.then((currentFeatureAccess) => {
          const audioFields = (currentFeatureAccess?.audioEnabled ? DICTATION_AUDIO_FIELDS : [])
            .filter(({ field }) => Boolean(savedPrescription?.data?.audioFiles?.[field]))
          return Promise.all(
            audioFields.map(async ({ field, label }) => {
              try {
                return { field, label, blob: await getAppointmentPrescriptionAudio(appointmentId, field), error: '' }
              } catch (cause) {
                return { field, label, blob: null, error: errorMessage(cause) }
              }
            }),
          ).then((audioResults) => {
            if (!active) return
            const loadedAudio = Object.fromEntries(
              audioResults.filter((item) => item.blob).map((item) => [item.field, item.blob]),
            ) as DictationAudioMap
            const audioLoadErrors = audioResults
              .filter((item) => item.error)
              .map((item) => `${item.label}: ${item.error}`)
            setAudioBlobs(loadedAudio)
            if (audioLoadErrors.length) {
              showToast(`Some saved recordings could not be loaded. ${audioLoadErrors.join(' ')}`, 'error')
            }
          })
        })
      } catch (loadError) {
        if (active) setError(errorMessage(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [appointmentId])

  if (loading) return <div className="empty-state"><LoadingIndicator label="Loading appointment" centered /></div>
  if (error) return <div className="alert error page-alert">{error}</div>
  if (!appointment) {
    return (
      <section className="panel">
        <div className="empty-state">
          <h3>Appointment not found</h3>
          <p>This appointment may have been removed or is no longer available.</p>
          <button type="button" className="secondary-button" onClick={() => navigate(backPath)}>
            {backPath === '/doctor/rx' ? 'Back to prescriptions' : 'Back to appointments'}
          </button>
        </div>
      </section>
    )
  }

  const name = patientName(patient, appointment.patientId)
  const sex = lookupLabel('patient.sex', patient?.sex) || text(patient?.sex, '')
  const patientNumber = text(patient?.patientNumber, '')
  const patientPhone = text(patient?.phone, '')
  const date = formatWeekdayDate(appointment.startAt)
  const time = formatTimeRange(appointment.startAt, appointment.endAt)
  const appointmentCompleted = lookupKind('appointment.status', appointment.status) === 'done'
  const paymentLocked = appointment.hasPayment === true
  const doctorFullName = text(doctor?.name, '')
  const doctorDisplayName = doctorFullName && !/^dr\.?\s/i.test(doctorFullName)
    ? `Dr. ${doctorFullName}`
    : doctorFullName || '—'
  const doctorCredentials = [
    text(doctor?.specialty, ''),
    text(doctor?.qualification, '').toLocaleUpperCase(),
  ].filter(Boolean).join(' · ')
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
  const patientAge = patientAgeAtAppointment(patient, appointment.startAt)
  const prescriptionPdfData: PrescriptionDocumentData = {
    template,
    accentColor,
    clinicName: letterhead?.clinicName.trim() || '',
    clinicLogoUrl: letterhead?.logoUrl,
    clinicBranch: letterhead?.branchName || undefined,
    clinicAddress: clinicAddress || undefined,
    clinicContact: clinicContact || undefined,
    clinicRegistrations: clinicRegistrations || undefined,
    doctorName: doctorDisplayName,
    doctorCredentials,
    registrationNumber: profile?.registrationNumber?.trim() || text(doctor?.registrationNumber, '') || undefined,
    patientName: name,
    patientAge,
    patientGender: sex || '—',
    patientPhone,
    prescriptionDate: date,
    prescriptionDateValue: String(appointment.startAt ?? ''),
    prescriptionTime: time,
    vitals: {
      'Blood Pressure': vitals['Blood Pressure'],
      Pulse: vitals.Pulse,
      Temperature: vitals.Temperature,
      Weight: vitals.Weight,
      Height: vitals.Height,
      'SpO₂': vitals['SpO₂'],
      'Respiratory Rate': vitals['Respiratory Rate'],
    },
    chiefComplaint,
    diagnosis,
    prescriptionNotes,
    medications: medications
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
    labTests: labTests.map((item) => ({
      id: item.id,
      name: text(labCatalog.find((test) => String(test.testId) === item.testId)?.name, item.testId || 'Lab test'),
      priority: item.priority,
      notes: item.notes,
    })),
    advice,
    followUpDate: followUpDate ? appointmentDate(followUpDate) : '',
    followUpNotes,
    signatureDataUrl: signature,
  }

  return (
    <div className="doctor-prescription">
      <div className="doctor-prescription-sticky-head">
        <header className="doctor-prescription-toolbar">
        <button type="button" className="secondary-button" onClick={() => navigate(backPath)}>
          ← Back
        </button>
        <div className="doctor-prescription-heading">
          <strong>Consultation</strong>
          <span>
            {text(appointment.appointmentNumber, `Appointment #${appointmentId}`)}
            {!appointmentCompleted && consultationStatus === 1 ? ' · Draft' : ''}
          </span>
        </div>
        <div className="doctor-prescription-toolbar-actions">
          <PrescriptionPdfDownloadButton
            targetRef={pdfDocumentRef}
            fileName={`prescription-${text(appointment.appointmentNumber, String(appointmentId))}.pdf`}
            onError={(message) => showToast(message, 'error')}
            translationOptions={featureAccess?.multilingualPdfEnabled ? PRESCRIPTION_PDF_TRANSLATION_OPTIONS : []}
            translatePdf={(language) => translatePrescriptionPdf(prescriptionPdfData, language)}
            disabled={pdfSettingsLoading}
          />
          {appointmentCompleted ? (
            <span className={`doctor-appts-status-pill ${lookupStatusClass('appointment.status', appointment.status)}`} role="status">Completed</span>
          ) : (
            <>
              {(activeDictations.size > 0 || audioUploadsInProgress > 0) && (
                <span className="doctor-prescription-hint" role="status">
                  {activeDictations.size > 0 ? 'Finish dictation before saving.' : 'Saving recording…'}
                </span>
              )}
              <button
                type="button"
                className="secondary-button doctor-prescription-save-action"
                onClick={() => void saveConsultation('draft')}
                disabled={paymentLocked || savingAction !== null || activeDictations.size > 0 || audioUploadsInProgress > 0}
              >
                {savingAction === 'draft' ? 'Saving draft…' : 'Save Draft'}
              </button>
              <button
                type="button"
                className="primary-button doctor-prescription-complete"
                onClick={() => void saveConsultation('complete')}
                disabled={paymentLocked || savingAction !== null || activeDictations.size > 0 || audioUploadsInProgress > 0}
              >
                {savingAction === 'complete' ? 'Completing…' : 'Complete'}
              </button>
            </>
          )}
          <DoctorMedicineAssistantWidget onCopyToPrescription={copyAssistantResponseToPrescription} />
        </div>
      </header>

      {toast && (
        <Toast
          key={toast.id}
          message={toast.message}
          tone={toast.tone}
          onClose={() => setToast((current) => current?.id === toast.id ? null : current)}
        />
      )}
      {pendingRemoval && (
        <ConfirmDialog
          title={`Remove this ${pendingRemoval.kind === 'medication' ? 'medication' : 'lab test'}?`}
          description={`${pendingRemoval.kind === 'medication' ? 'Medication' : 'Lab test'} ${pendingRemoval.index} will be removed from this prescription draft.`}
          confirmLabel="Remove"
          onCancel={() => setPendingRemoval(null)}
          onConfirm={confirmRemoveDraftItem}
        />
      )}
      {featureAccessError && <div className="alert error page-alert" role="alert">{featureAccessError}</div>}
      {pdfSettingsError && (
        <div className="alert error page-alert" role="alert">
          Some PDF details could not be loaded: {pdfSettingsError}
        </div>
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

        <CollapsibleCard
          title={name}
          className="doctor-prescription-patient"
          headerContent={
            <div className="doctor-prescription-patient-heading">
              <div className="doctor-prescription-avatar">{name.charAt(0).toUpperCase()}</div>
              <div className="doctor-prescription-patient-name">
                <h2>{name}</h2>
                <p>
                  {patientNumber && <span>{patientNumber}</span>}
                  {sex && <span>{sex}</span>}
                  {patientAge !== '—' && <span>Age: {patientAge}</span>}
                  {patientPhone && <span>Phone: {patientPhone}</span>}
                </p>
              </div>
            </div>
          }
        >
          <div className="doctor-prescription-facts">
            <div><span>Date</span><strong>{date}</strong></div>
            <div><span>Time</span><strong>{time}</strong></div>
            <div><span>Type</span><strong>{lookupLabel('appointment.type', appointment.appointmentType) || text(appointment.appointmentType)}</strong></div>
            <div><span>Doctor</span><strong>{text(doctor?.name, '—')}</strong></div>
          </div>
        </CollapsibleCard>
      </div>

      <div className="doctor-prescription-layout">
        <main className="doctor-prescription-main">
          <fieldset disabled={paymentLocked} className="doctor-prescription-fields">
          <CollapsibleCard title="Vitals" icon="♥">
            {featureAccess?.audioEnabled && <div className="doctor-prescription-vitals-tools">
              <VoiceDictationVitals
                maxRecordingSeconds={featureAccess.maxAudioRecordingSeconds}
                onVitalsChange={(updates) => setVitals((current) => ({ ...current, ...updates }))}
              />
            </div>}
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
                  />
                </label>
              ))}
            </div>
          </CollapsibleCard>

          <CollapsibleCard title="Chief Complaint" icon="✚">
            <VoiceDictationTextarea
              dictationLabel="Chief complaint"
              value={chiefComplaint}
              onChange={(value) => setChiefComplaint(value)}
              audioBlob={audioBlobs.chiefComplaint}
              onAudioRecorded={(audio) => recordAudio('chiefComplaint', audio)}
              onBusyChange={(busy) => setDictationBusy('chiefComplaint', busy)}
              recordingDisabled={savingAction !== null}
              audioEnabled={featureAccess?.audioEnabled === true}
              maxRecordingSeconds={featureAccess?.maxAudioRecordingSeconds}
              showAudioPlayback={false}
              aria-label="Chief complaint"
              rows={4}
            />
          </CollapsibleCard>

          <CollapsibleCard title="Prescription" icon="℞">
            <p className="doctor-prescription-hint">Add your clinical notes and prescribed treatment for this visit.</p>
            <VoiceDictationTextarea
              dictationLabel="Prescription notes"
              aria-label="Prescription notes"
              rows={5}
              value={prescriptionNotes}
              onChange={setPrescriptionNotes}
              audioBlob={audioBlobs.prescriptionNotes}
              onAudioRecorded={(audio) => recordAudio('prescriptionNotes', audio)}
              onBusyChange={(busy) => setDictationBusy('prescriptionNotes', busy)}
              recordingDisabled={savingAction !== null}
              audioEnabled={featureAccess?.audioEnabled === true}
              maxRecordingSeconds={featureAccess?.maxAudioRecordingSeconds}
              showAudioPlayback={false}
            />
          </CollapsibleCard>

          <CollapsibleCard title="Diagnosis" icon="▤">
            <VoiceDictationTextarea
              dictationLabel="Diagnosis"
              aria-label="Diagnosis"
              placeholder="Record the diagnosis for this visit"
              rows={3}
              value={diagnosis}
              onChange={setDiagnosis}
              audioBlob={audioBlobs.diagnosis}
              onAudioRecorded={(audio) => recordAudio('diagnosis', audio)}
              onBusyChange={(busy) => setDictationBusy('diagnosis', busy)}
              recordingDisabled={savingAction !== null}
              audioEnabled={featureAccess?.audioEnabled === true}
              maxRecordingSeconds={featureAccess?.maxAudioRecordingSeconds}
              showAudioPlayback={false}
            />
          </CollapsibleCard>

          <CollapsibleCard
            title={`Medications (${medications.length})`}
            icon="⌁"
            actions={
              <button
                type="button"
                className="secondary-button doctor-prescription-add"
                onClick={() => {
                  setMedications((current) => [...current, emptyMedication(nextMedicationId)])
                  setNextMedicationId((current) => current + 1)
                }}
              >
                + Add medication
              </button>
            }
          >
            <div className="doctor-prescription-medication-scroll">
              <table className="doctor-prescription-medications">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Medication</th>
                    <th>Dosage</th>
                    <th>Frequency</th>
                    <th>Duration</th>
                    <th>Route</th>
                    <th>Instructions</th>
                    <th><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {medications.map((item, index) => (
                    <tr key={item.id}>
                      <td>{index + 1}</td>
                      <td><MedicineAutocomplete label={`Medication ${index + 1}`} value={item.medication} onChange={(value) => updateMedication(item.id, 'medication', value)} /></td>
                      <td><input aria-label={`Dosage ${index + 1}`} value={item.dosage} onChange={(event) => updateMedication(item.id, 'dosage', event.target.value)} /></td>
                      <td>
                        <select aria-label={`Frequency ${index + 1}`} value={item.frequency} onChange={(event) => updateMedication(item.id, 'frequency', event.target.value)}>
                          <option value="">{frequencyOptions.length ? 'Select' : 'No frequencies configured'}</option>
                          {frequencyOptions.map((option) => (
                            <option key={option.itemValue} value={option.itemCode ?? String(option.itemValue)}>{option.label}</option>
                          ))}
                        </select>
                      </td>
                      <td><input aria-label={`Duration ${index + 1}`} value={item.duration} onChange={(event) => updateMedication(item.id, 'duration', event.target.value)} /></td>
                      <td>
                        <select aria-label={`Route ${index + 1}`} value={item.route} onChange={(event) => updateMedication(item.id, 'route', event.target.value)}>
                          <option value="">{routeOptions.length ? 'Select' : 'No routes configured'}</option>
                          {routeOptions.map((option) => (
                            <option key={option.itemValue} value={option.itemCode ?? String(option.itemValue)}>{option.label}</option>
                          ))}
                        </select>
                      </td>
                      <td><input aria-label={`Instructions ${index + 1}`} value={item.instructions} onChange={(event) => updateMedication(item.id, 'instructions', event.target.value)} /></td>
                      <td>
                        <button
                          type="button"
                          className="doctor-prescription-remove"
                          aria-label={`Remove medication ${index + 1}`}
                          onClick={() => setPendingRemoval({ kind: 'medication', id: item.id, index: index + 1 })}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CollapsibleCard>

          <CollapsibleCard
            title={`Lab Tests (${labTests.length})`}
            icon="⚗"
            actions={
                <button
                  type="button"
                  className="secondary-button doctor-prescription-add"
                  onClick={() => {
                    setLabTests((current) => [...current, emptyLabTest(nextLabTestId)])
                    setNextLabTestId((current) => current + 1)
                  }}
                >
                  + Add test
                </button>
            }
          >
              {labCatalogError && (
                <div className="alert error" role="alert">
                  Lab tests could not be loaded: {labCatalogError}
                </div>
              )}
              {labTests.length === 0 ? (
                <p className="doctor-prescription-hint">No lab tests added.</p>
              ) : (
                <div className="doctor-prescription-drafts">
                  {labTests.map((item, index) => (
                    <div className="doctor-prescription-draft-card" key={item.id}>
                      <div className="doctor-prescription-draft-row">
                        <select
                          aria-label={`Lab test ${index + 1}`}
                          value={item.testId}
                          onChange={(event) => updateLabTest(item.id, 'testId', event.target.value)}
                          disabled={labCatalogLoading || labCatalog.length === 0}
                        >
                          <option value="">
                            {labCatalogLoading ? 'Loading lab tests…' : labCatalog.length ? 'Select lab test' : 'No lab tests available'}
                          </option>
                          {labCatalog.map((test) => (
                            <option key={String(test.testId)} value={String(test.testId)}>
                              {text(test.name, 'Lab test')}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`Lab test priority ${index + 1}`}
                          value={item.priority}
                          onChange={(event) => updateLabTest(item.id, 'priority', event.target.value)}
                        >
                          <option value="">Priority</option>
                          <option value="routine">Routine</option>
                          <option value="stat">STAT</option>
                        </select>
                        <button
                          type="button"
                          className="doctor-prescription-remove"
                          aria-label={`Remove lab test ${index + 1}`}
                          onClick={() => setPendingRemoval({ kind: 'lab-test', id: item.id, index: index + 1 })}
                        >
                          ×
                        </button>
                      </div>
                      <input
                        aria-label={`Lab test notes ${index + 1}`}
                        placeholder="Notes"
                        value={item.notes}
                        onChange={(event) => updateLabTest(item.id, 'notes', event.target.value)}
                      />
                    </div>
                  ))}
                </div>
              )}
          </CollapsibleCard>

          <div className="doctor-prescription-grid-two">
            <CollapsibleCard title="Advice & Instructions" icon="▤">
              <VoiceDictationTextarea
                dictationLabel="Advice and instructions"
                aria-label="Advice and instructions"
                rows={4}
                value={advice}
                onChange={setAdvice}
                audioBlob={audioBlobs.advice}
                onAudioRecorded={(audio) => recordAudio('advice', audio)}
                onBusyChange={(busy) => setDictationBusy('advice', busy)}
                recordingDisabled={savingAction !== null}
                audioEnabled={featureAccess?.audioEnabled === true}
                maxRecordingSeconds={featureAccess?.maxAudioRecordingSeconds}
              />
            </CollapsibleCard>
            <CollapsibleCard title="Follow-up" icon="◷">
              <div className="doctor-prescription-follow-up">
                <label>
                  <span>Follow-up date</span>
                  <input type="date" value={followUpDate} onChange={(event) => setFollowUpDate(event.target.value)} />
                </label>
                <label>
                  <span>Notes</span>
                  <input value={followUpNotes} onChange={(event) => setFollowUpNotes(event.target.value)} />
                </label>
              </div>
            </CollapsibleCard>
          </div>

          <div className="doctor-prescription-grid-two">
            <CollapsibleCard title="Consultation Fee" icon="₹">
              <div className="doctor-prescription-fee">
                <span>₹</span>
                <input aria-label="Consultation fee" type="number" min="0" step="0.01" value={consultationFee} onChange={(event) => {
                  setConsultationFee(event.target.value)
                  setConsultationFeeOverride(true)
                }} />
                <small>Doctor can modify the fee</small>
              </div>
            </CollapsibleCard>
            <CollapsibleCard title="Doctor’s Private Notes" icon="▤">
              <VoiceDictationTextarea
                dictationLabel="Doctor's private notes"
                aria-label="Doctor's private notes"
                placeholder="Internal notes (not shown on prescription)"
                rows={3}
                value={privateNotes}
                onChange={setPrivateNotes}
                audioBlob={audioBlobs.privateNotes}
                onAudioRecorded={(audio) => recordAudio('privateNotes', audio)}
                onBusyChange={(busy) => setDictationBusy('privateNotes', busy)}
                recordingDisabled={savingAction !== null}
                audioEnabled={featureAccess?.audioEnabled === true}
                maxRecordingSeconds={featureAccess?.maxAudioRecordingSeconds}
                showAudioPlayback={false}
              />
            </CollapsibleCard>
          </div>
          </fieldset>
        </main>

      </div>
      <div className="doctor-prescription-pdf-source" aria-hidden="true">
        <PrescriptionDocument ref={pdfDocumentRef} data={prescriptionPdfData} />
      </div>
    </div>
  )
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
