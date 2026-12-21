import { FormEvent, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { JsonRecord, createRecord, deleteRecord, getNextPatientNumber, getTenantFeatureAccess, listRecords, recordPatientViews, updateRecord } from '../../api'
import { ActionIcon } from '../../components/ActionIcon'
import { AadhaarScannerCamera } from '../../components/AadhaarScannerCamera'
import { Combobox } from '../../components/Combobox'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { databaseTextMaxLength } from '../../databaseTextLimits'
import { Toast, type ToastTone } from '../../components/Toast'
import { ageFromBirthDate, dayValue, errorMessage, formatDay, text, titleCase } from '../../format'
import { lookupChoices, lookupDefault, lookupLabel, lookupStatusClass, lookupSuccess, lookupText } from '../../lookups'
import { DoctorPatientProfile } from './DoctorPatientProfile'
import { PatientWhatsAppChat } from './PatientWhatsAppChat'
import { parseBack, parseFront, parseQr, type AadhaarFields } from './parseAadhaar'

type Draft = {
  patientNumber: string
  firstName: string
  lastName: string
  displayName: string
  dateOfBirth: string
  sex: string
  bloodGroup: string
  allergies: string
  chronicConditions: string
  phone: string
  email: string
  addressLine1: string
  city: string
  postalCode: string
  status: string
  notes: string
}

function fieldText(value: unknown) {
  return value === null || value === undefined ? '' : String(value)
}

async function preprocessAadhaarImage(source: Blob) {
  const image = await createImageBitmap(source)
  try {
    const scale = Math.max(1, 1800 / image.width)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('Could not prepare the captured image for OCR.')

    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    for (let index = 0; index < pixels.data.length; index += 4) {
      const gray = 0.299 * pixels.data[index] + 0.587 * pixels.data[index + 1] + 0.114 * pixels.data[index + 2]
      const value = Math.max(0, Math.min(255, (gray - 128) * 1.4 + 128))
      pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = value
    }
    context.putImageData(pixels, 0, 0)
    return canvas
  } finally {
    image.close()
  }
}

function normalizeAadhaarDate(value: string) {
  const parts = value.split(/[./-]/).map(Number)
  if (parts.length !== 3) return ''
  const [day, month, year] = parts[0] > 31 ? [parts[2], parts[1], parts[0]] : parts
  if (year < 1900 || year > new Date().getFullYear() || month < 1 || month > 12 || day < 1 || day > 31) return ''
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return ''
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function aadhaarSex(value: string) {
  const gender = value.trim().toLowerCase()
  const label = gender === 'm' ? 'male' : gender === 'f' ? 'female' : gender === 't' ? 'transgender' : gender
  if (!label) return undefined
  return lookupChoices('patient.sex').find((choice) => choice.label.toLowerCase() === label)?.value
    ?? (label === 'transgender' ? lookupChoices('patient.sex').find((choice) => /other/i.test(choice.label))?.value : undefined)
}

function focusControl(form: HTMLFormElement, name: string) {
  const control = form.elements.namedItem(name)
  if (!(control instanceof HTMLElement)) return
  control.focus()
  control.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

function emptyDraft(): Draft {
  return {
    patientNumber: '',
    firstName: '',
    lastName: '',
    displayName: '',
    dateOfBirth: '',
    sex: lookupDefault('patient.sex'),
    bloodGroup: '',
    allergies: '',
    chronicConditions: '',
    phone: '',
    email: '',
    addressLine1: '',
    city: '',
    postalCode: '',
    status: lookupDefault('patient.status'),
    notes: '',
  }
}

export function PatientsScreen() {
  const [rows, setRows] = useState<JsonRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [generatingNumber, setGeneratingNumber] = useState(false)
  const [error, setError] = useState('')
  const [featureAccessError, setFeatureAccessError] = useState('')
  const [isIndia, setIsIndia] = useState(true)
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const toastId = useRef(0)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editing, setEditing] = useState<JsonRecord | null>(null)
  const [pending, setPending] = useState<JsonRecord | null>(null)
  const [profileId, setProfileId] = useState<number | null>(null)
  const [whatsAppPatient, setWhatsAppPatient] = useState<JsonRecord | null>(null)
  const [scannerMode, setScannerMode] = useState<'qr' | 'ocr'>('ocr')
  const [scanTarget, setScanTarget] = useState<'front' | 'back' | null>(null)
  const [frontScanned, setFrontScanned] = useState(false)
  const [autoCapture, setAutoCapture] = useState(false)
  const [qrCameraActive, setQrCameraActive] = useState(false)
  const [tesseractLoading, setTesseractLoading] = useState(false)
  const [aadhaarStatus, setAadhaarStatus] = useState('')
  const [scanProgress, setScanProgress] = useState(0)
  const tesseractAttemptRef = useRef(0)
  const qrScanAttemptRef = useRef(0)
  const draftGeneration = useRef(0)
  const chatCloseButton = useRef<HTMLButtonElement>(null)

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: ++toastId.current, message, tone })
  }

  async function load() {
    setLoading(true)
    setError('')
    try {
      const patients = await listRecords('/api/Patients')
      const visible = patients.filter((row) => row.isDeleted !== true)
      setRows(visible)
      const ids = visible.map((row) => Number(row.patientId)).filter((id) => Number.isFinite(id) && id > 0)
      if (ids.length > 0) {
        try { await recordPatientViews(ids) } catch { /* the chart still opens if the log cannot be written */ }
      }
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  useEffect(() => {
    getTenantFeatureAccess()
      .then((access) => setIsIndia(access.isIndia))
      .catch((cause: unknown) => setFeatureAccessError(`Tenant settings could not be loaded: ${errorMessage(cause)}`))
  }, [])

  useEffect(() => {
    if (!draft && !pending) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (!generatingNumber && !saving) closeDraft()
      setPending(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [draft, pending, generatingNumber, saving])

  useEffect(() => {
    if (profileId == null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [profileId])

  useEffect(() => {
    if (!whatsAppPatient) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    chatCloseButton.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setWhatsAppPatient(null)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
      previousFocus?.focus()
    }
  }, [whatsAppPatient])

  const columns: DataColumn<JsonRecord>[] = [
    { key: 'number', header: 'Number', value: (row) => text(row.patientNumber, '') },
    { key: 'name', header: 'Patient', value: (row) => text(row.displayName, '') },
    { key: 'sex', header: 'Sex', value: (row) => lookupLabel('patient.sex', row.sex) },
    {
      key: 'age',
      header: 'Age',
      value: (row) => {
        const age = ageFromBirthDate(row.dateOfBirth)
        if (age !== null) return `${age} years`
        const approximateAge = row.approximateAgeYears
        return approximateAge == null || approximateAge === '' ? '—' : `${approximateAge} years`
      },
    },
    { key: 'phone', header: 'Phone', value: (row) => text(row.phone, '') },
    { key: 'email', header: 'Email', value: (row) => text(row.email, '') },
    {
      key: 'status',
      header: 'Status',
      value: (row) => lookupLabel('patient.status', row.status),
      render: (row) => <span className={lookupSuccess('patient.status', row.status) ? 'pill patient-active' : lookupStatusClass('patient.status', row.status)}>{lookupLabel('patient.status', row.status) || text(row.status, '')}</span>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      value: () => '',
      render: (row) => (
        <span className="row-actions">
          <button
            className="row-action action-view"
            type="button"
            title={lookupText('appointment.page', 'cta-profile') || 'View profile'}
            aria-label={lookupText('appointment.page', 'cta-profile') || 'View profile'}
            onClick={() => setProfileId(Number(row.patientId))}
          >
            <ActionIcon name="profile" />
          </button>
          <button
            className="row-action action-send"
            type="button"
            title="WhatsApp"
            aria-label="Open WhatsApp chat"
            disabled={!row.phone}
            onClick={() => setWhatsAppPatient(row)}
          >
            <ActionIcon name="whatsapp" />
          </button>
          <button className="row-action action-edit" type="button" title="Edit patient" aria-label="Edit patient" onClick={() => openEdit(row)}><ActionIcon name="edit" /></button>
          <button className="row-action action-remove" type="button" title="Remove patient" aria-label="Remove patient" onClick={() => setPending(row)}><ActionIcon name="remove" /></button>
        </span>
      ),
    },
  ]

  function closeDraft() {
    draftGeneration.current += 1
    tesseractAttemptRef.current += 1
    qrScanAttemptRef.current += 1
    setTesseractLoading(false)
    setDraft(null)
    setEditing(null)
    setError('')
    setAadhaarStatus('')
    setScanTarget(null)
    setQrCameraActive(false)
    setScannerMode('ocr')
    setFrontScanned(false)
    setAutoCapture(false)
    setScanProgress(0)
  }

  async function generatePatientNumber() {
    setGeneratingNumber(true)
    setError('')
    try {
      const { patientNumber } = await getNextPatientNumber()
      setDraft((current) => current ? { ...current, patientNumber } : current)
    } catch (numberError) {
      setError(errorMessage(numberError))
    } finally {
      setGeneratingNumber(false)
    }
  }

  function openDraft() {
    draftGeneration.current += 1
    tesseractAttemptRef.current += 1
    qrScanAttemptRef.current += 1
    setTesseractLoading(false)
    setToast(null)
    setError('')
    setEditing(null)
    setDraft(emptyDraft())
    setAadhaarStatus('')
    setScanTarget(null)
    setQrCameraActive(false)
    setScannerMode('ocr')
    setFrontScanned(false)
    setAutoCapture(false)
    setScanProgress(0)
    void generatePatientNumber()
  }

  function openEdit(row: JsonRecord) {
    draftGeneration.current += 1
    tesseractAttemptRef.current += 1
    qrScanAttemptRef.current += 1
    setTesseractLoading(false)
    const born = String(row.dateOfBirth ?? '')
    setToast(null)
    setError('')
    setEditing(row)
    setAadhaarStatus('')
    setScanTarget(null)
    setQrCameraActive(false)
    setScannerMode('ocr')
    setFrontScanned(false)
    setAutoCapture(false)
    setScanProgress(0)
    setDraft({
      patientNumber: fieldText(row.patientNumber),
      firstName: fieldText(row.firstName),
      lastName: fieldText(row.lastName),
      displayName: fieldText(row.displayName),
      dateOfBirth: born.slice(0, 10),
      sex: fieldText(row.sex) || lookupDefault('patient.sex'),
      bloodGroup: fieldText(row.bloodGroup),
      allergies: fieldText(row.allergies),
      chronicConditions: fieldText(row.chronicConditions),
      phone: fieldText(row.phone),
      email: fieldText(row.email),
      addressLine1: fieldText(row.addressLine1),
      city: fieldText(row.city),
      postalCode: fieldText(row.postalCode),
      status: fieldText(row.status) || lookupDefault('patient.status'),
      notes: fieldText(row.notes),
    })
  }

  function startOcrCamera(side: 'front' | 'back') {
    qrScanAttemptRef.current += 1
    setScannerMode('ocr')
    setQrCameraActive(false)
    setScanTarget(side)
    setAadhaarStatus(`Position the Aadhaar ${side} inside the frame, then capture it.`)
  }

  function applyAadhaarFields(fields: AadhaarFields) {
    const details: Partial<Draft> = {}
    const name = fields.name.replace(/\s+/g, ' ').trim()
    if (name) {
      const [firstName, ...lastName] = name.split(' ')
      details.firstName = firstName
      details.lastName = lastName.join(' ')
      details.displayName = name
    }

    const dateOfBirth = normalizeAadhaarDate(fields.dob)
    if (dateOfBirth) details.dateOfBirth = dateOfBirth
    const sex = aadhaarSex(fields.gender)
    if (sex) details.sex = sex
    const address = fields.address.trim()
    if (address) details.addressLine1 = address.slice(0, 200)

    setDraft((current) => {
      if (!current) return current
      const next = { ...current, ...details }
      if (details.firstName) {
        const previousName = [current.firstName, current.lastName].filter(Boolean).join(' ')
        if (current.displayName && current.displayName !== previousName) next.displayName = current.displayName
      }
      return next
    })
    return details
  }

  async function scanAadhaarQr(value: string) {
    const attempt = ++qrScanAttemptRef.current
    const generation = draftGeneration.current
    setQrCameraActive(false)
    setAadhaarStatus('Reading Aadhaar QR locally…')
    try {
      const fields = await parseQr(value)
      if (attempt !== qrScanAttemptRef.current || generation !== draftGeneration.current) return
      const details = applyAadhaarFields(fields)
      setFrontScanned(true)
      const recognized = [
        details.firstName && 'name',
        details.dateOfBirth && 'date of birth',
        details.sex && 'gender',
        details.addressLine1 && 'address',
      ].filter((field): field is string => Boolean(field))
      if (!recognized.length) {
        setAadhaarStatus('The QR was read, but no supported patient details were found.')
        return
      }
      setAadhaarStatus(`QR code read ${recognized.join(', ')} locally. Review and correct the fields before saving.`)
    } catch (qrError) {
      if (attempt === qrScanAttemptRef.current && generation === draftGeneration.current) {
        setAadhaarStatus(errorMessage(qrError))
      }
    }
  }

  async function scanAadhaarOcrImage(image: Blob, side: 'front' | 'back') {
    const attempt = ++tesseractAttemptRef.current
    const generation = draftGeneration.current
    setTesseractLoading(true)
    setScanProgress(0)
    setAadhaarStatus(`Preparing Tesseract for the ${side} image…`)

    try {
      const processedCanvas = await preprocessAadhaarImage(image)

      const { createWorker } = await import('tesseract.js')
      const worker = await createWorker('eng', 1, {
        logger: ({ status, progress }) => {
          if (attempt !== tesseractAttemptRef.current || generation !== draftGeneration.current) return
          const progressText = Number.isFinite(progress) ? ` ${Math.round(progress * 100)}%` : ''
          if (Number.isFinite(progress)) setScanProgress(Math.round(progress * 100))
          setAadhaarStatus(`Tesseract ${status}${progressText}`)
        },
      })
      let recognizedText: string
      try {
        const result = await worker.recognize(processedCanvas)
        recognizedText = result.data.text
      } finally {
        await worker.terminate()
      }

      if (attempt !== tesseractAttemptRef.current || generation !== draftGeneration.current) return
      const fields = side === 'front'
        ? parseFront(recognizedText)
        : { name: '', dob: '', gender: '', address: parseBack(recognizedText) }
      const details = applyAadhaarFields(fields)
      const recognizedFields = [
        details.firstName && 'name',
        details.dateOfBirth && 'date of birth',
        details.sex && 'gender',
        details.addressLine1 && 'address',
      ].filter((field): field is string => Boolean(field))
      if (side === 'front') setFrontScanned(true)
      if (!recognizedFields.length) {
        setAadhaarStatus('Could not read the image. Try a sharper, well-lit capture.')
        return
      }

      setAadhaarStatus(side === 'back'
        ? ''
        : `Tesseract read ${recognizedFields.join(', ')} from the ${side} image locally. Review and correct the fields before saving.`)
    } catch (ocrError) {
      if (attempt === tesseractAttemptRef.current && generation === draftGeneration.current) {
        setAadhaarStatus(errorMessage(ocrError))
      }
    } finally {
      if (attempt === tesseractAttemptRef.current) {
        setTesseractLoading(false)
        setScanProgress(0)
      }
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) return
    const form = event.currentTarget
    setError('')
    if (!draft.patientNumber.trim()) {
      setError('Patient number is not ready yet.')
      focusControl(form, 'patientNumber')
      return
    }
    if (!draft.firstName.trim()) {
      setError('First name is required.')
      focusControl(form, 'firstName')
      return
    }
    if (!draft.displayName.trim()) {
      setError('Display name is required.')
      focusControl(form, 'displayName')
      return
    }
    const dateOfBirth = dayValue(draft.dateOfBirth)
    if (!dateOfBirth) {
      setError('Date of birth is required.')
      focusControl(form, 'dateOfBirth')
      return
    }
    const phone = draft.phone.trim()
    const email = draft.email.trim()
    if (!phone) {
      setError('Phone number is required.')
      focusControl(form, 'phone')
      return
    }
    if (!/^[0-9]{10}$/.test(phone)) {
      setError('Enter a 10-digit mobile number.')
      focusControl(form, 'phone')
      return
    }
    if (!email) {
      setError('Email address is required.')
      focusControl(form, 'email')
      return
    }
    const emailInput = form.elements.namedItem('email')
    if (!(emailInput instanceof HTMLInputElement) || !emailInput.checkValidity()) {
      setError('Enter a valid email address.')
      focusControl(form, 'email')
      return
    }
    setSaving(true)
    const body = {
      patientId: editing ? Number(editing.patientId) : undefined,
      patientNumber: draft.patientNumber,
      firstName: titleCase(draft.firstName.trim()),
      lastName: draft.lastName.trim() ? titleCase(draft.lastName.trim()) : null,
      displayName: titleCase(draft.displayName.trim()),
      dateOfBirth,
      sex: Number(draft.sex),
      bloodGroup: draft.bloodGroup || null,
      allergies: draft.allergies || null,
      chronicConditions: draft.chronicConditions || null,
      phone,
      email,
      addressLine1: draft.addressLine1 || null,
      city: draft.city || null,
      postalCode: draft.postalCode || null,
      preferredBranchId: editing?.preferredBranchId ?? null,
      status: Number(draft.status),
      notes: draft.notes || null,
      isRestricted: editing?.isRestricted === true,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
      isDeleted: false,
    }
    try {
      if (editing) {
        await updateRecord(`/api/Patients/${editing.patientId}`, body)
        setRows((current) => current.map((row) => row.patientId === editing.patientId ? { ...row, ...body } : row))
        closeDraft()
        showToast('Saved. The patient details are updated.')
      } else {
        const { patientId: _omit, ...createBody } = body
        const created = await createRecord<JsonRecord>('/api/Patients', createBody)
        setRows((current) => [created, ...current])
        closeDraft()
        showToast('Saved. The patient is now in the table.')
      }
    } catch (saveError) {
      const message = errorMessage(saveError)
      setError(message)
      if (message.toLowerCase().includes('patient with this email')) focusControl(form, 'email')
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!pending) return
    const target = pending
    setPending(null)
    try {
      await deleteRecord(`/api/Patients/${target.patientId}`)
      setRows((current) => current.filter((row) => row.patientId !== target.patientId))
      showToast(`${text(target.displayName, 'Patient')} was removed.`)
    } catch (deleteError) {
      setError(errorMessage(deleteError))
    }
  }

  function setField<K extends keyof Draft>(key: K, value: Draft[K]) {
    const maxLength = databaseTextMaxLength('/api/Patients', key)
    const nextValue = typeof value === 'string' && maxLength ? value.slice(0, maxLength) as Draft[K] : value
    setDraft((current) => {
      if (!current) return current
      const next = { ...current, [key]: nextValue }
      if (key === 'firstName' || key === 'lastName') {
        const previousName = [current.firstName, current.lastName].filter(Boolean).join(' ')
        const nextName = [next.firstName, next.lastName].filter(Boolean).join(' ')
        if (!current.displayName || current.displayName === previousName) next.displayName = nextName
      }
      return next
    })
  }

  return (
    <>
      <section className="welcome-row">
        <div>
          <h2>People in your care.</h2>
          <p>Register patients and keep their contact details with the clinic.</p>
        </div>
      </section>
      {error && !draft && <div className="alert error page-alert">{error}</div>}
      {featureAccessError && <div className="alert error page-alert" role="alert">{featureAccessError}</div>}
      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">CLINICAL</p>
            <h2>Patients</h2>
          </div>
          <div className="panel-tools">
            {!loading && <span className="count-pill">{rows.length} {rows.length === 1 ? 'record' : 'records'}</span>}
            <button className="primary-button" type="button" onClick={openDraft} disabled={loading}>Add patient</button>
          </div>
        </div>
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(row) => text(row.patientId)}
          loading={loading}
          emptyTitle="No patients yet"
          emptyCopy="Add a patient to open the chart."
        />
      </section>
      {draft && createPortal(
        <div className="modal-backdrop">
          <form className="modal form-modal" onSubmit={(event) => void save(event)}>
            <div className="modal-heading">
              <h2>{editing ? 'Edit patient' : 'Add patient'}</h2>
              <button type="button" className="close-button" onClick={closeDraft} aria-label="Close" disabled={generatingNumber || saving}>×</button>
            </div>
            <div className="modal-body">
            <p className="form-note">{generatingNumber ? 'Generating patient number…' : 'Patient number is assigned automatically. Fields marked with a star are required.'}</p>
            {error && <div className="alert error" role="alert">{error}</div>}
            {!editing && !draft.patientNumber && !generatingNumber && error && (
              <button type="button" className="secondary-button" onClick={() => void generatePatientNumber()}>Retry number</button>
            )}
            <div className="form-grid two-col">
              {!editing && isIndia && (
                <section className="span-2 aadhaar-scan" aria-label="Aadhaar scan">
                  <h3>Aadhaar card scanner</h3>
                  <p className="aadhaar-scan-note">The camera feed is processed in your browser and nothing is uploaded. Check the extracted values before using them.</p>
                  <div className="aadhaar-scan-tabs" role="tablist" aria-label="Aadhaar scan mode">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={scannerMode === 'qr'}
                      disabled={tesseractLoading}
                      onClick={() => {
                        setScannerMode('qr')
                        setScanTarget(null)
                        setQrCameraActive(true)
                        setAadhaarStatus('Looking for Aadhaar QR code…')
                      }}
                    >
                      Scan QR code
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={scannerMode === 'ocr'}
                      disabled={tesseractLoading}
                      onClick={() => {
                        setScannerMode('ocr')
                        setQrCameraActive(false)
                        setAadhaarStatus('')
                      }}
                    >
                      Scan card text
                    </button>
                  </div>
                  {scannerMode === 'ocr' ? (
                    <>
                      <p className="aadhaar-scanner-hint">
                        {scanTarget
                          ? `Fill the frame with the ${scanTarget} of the card, then capture.`
                          : frontScanned
                            ? 'Review the front details below, then scan the back to fill the address.'
                            : 'Scan the front first to fill in the name, date of birth, and gender.'}
                      </p>
                      <div className="aadhaar-scan-actions">
                        <button
                          type="button"
                          aria-pressed={scanTarget === 'front'}
                          disabled={generatingNumber || saving || tesseractLoading}
                          onClick={() => startOcrCamera('front')}
                        >
                          Scan front
                        </button>
                        <button
                          type="button"
                          aria-pressed={scanTarget === 'back'}
                          disabled={generatingNumber || saving || tesseractLoading || !frontScanned}
                          onClick={() => startOcrCamera('back')}
                        >
                          Scan back
                        </button>
                      </div>
                      <label className="aadhaar-auto-capture">
                        <input
                          type="checkbox"
                          checked={autoCapture}
                          disabled={tesseractLoading}
                          onChange={(event) => setAutoCapture(event.target.checked)}
                        />
                        <span>Auto-capture when the view is steady</span>
                      </label>
                      {scanTarget && !tesseractLoading && (
                        <AadhaarScannerCamera
                          key={scanTarget}
                          mode="ocr"
                          autoCapture={autoCapture}
                          captureLabel={`Capture ${scanTarget}`}
                          onCapture={(image) => {
                            const side = scanTarget
                            setScanTarget(null)
                            if (side) void scanAadhaarOcrImage(image, side)
                          }}
                          onError={(message) => {
                            setScanTarget(null)
                            setAadhaarStatus(message)
                          }}
                        />
                      )}
                    </>
                  ) : (
                    <>
                      <p className="aadhaar-scanner-hint">Hold the QR code on the card or e-Aadhaar inside the frame. Keep it flat and steady.</p>
                      {qrCameraActive ? (
                        <AadhaarScannerCamera
                          key="aadhaar-qr"
                          mode="qr"
                          onQr={(value) => void scanAadhaarQr(value)}
                          onError={(message) => {
                            setQrCameraActive(false)
                            setAadhaarStatus(message)
                          }}
                        />
                      ) : (
                        <button
                          type="button"
                          className="primary-button aadhaar-qr-retry"
                          onClick={() => {
                            setQrCameraActive(true)
                            setAadhaarStatus('Looking for Aadhaar QR code…')
                          }}
                        >
                          Scan QR code
                        </button>
                      )}
                    </>
                  )}
                  {tesseractLoading && (
                    <p className="aadhaar-scanner-hint" role="status">
                      Reading card… {scanProgress}%
                    </p>
                  )}
                  {aadhaarStatus && (
                    <p className="aadhaar-scan-status" role="status" aria-live="polite">{aadhaarStatus}</p>
                  )}
                </section>
              )}
              <label><span>Patient number<span className="required-mark"> *</span></span><input name="patientNumber" value={draft.patientNumber} maxLength={50} placeholder={generatingNumber ? 'Generating…' : 'Assigned automatically'} required readOnly aria-readonly="true" /></label>
              <label><span>First name<span className="required-mark"> *</span></span><input name="firstName" value={draft.firstName} maxLength={100} required onChange={(event) => setField('firstName', event.target.value)} /></label>
              <label>Last name<input value={draft.lastName} maxLength={100} onChange={(event) => setField('lastName', event.target.value)} /></label>
              <label className="span-2"><span>Display name<span className="required-mark"> *</span></span><input name="displayName" value={draft.displayName} maxLength={250} placeholder="How the chart should read" required onChange={(event) => setField('displayName', event.target.value)} /></label>
              <label><span>Date of birth<span className="required-mark"> *</span></span><input name="dateOfBirth" type="date" value={draft.dateOfBirth} required onChange={(event) => setField('dateOfBirth', event.target.value)} /></label>
              <label>Sex
                <Combobox value={draft.sex} options={lookupChoices('patient.sex')} onChange={(next) => setField('sex', next)} placeholder="Select sex" />
              </label>
              <label>Blood group
                <Combobox
                  value={draft.bloodGroup}
                  allowClear
                  placeholder="Select blood group"
                  options={lookupChoices('patient.blood-group')}
                  onChange={(next) => setField('bloodGroup', next)}
                />
              </label>
              <label>Allergies<input value={draft.allergies} maxLength={500} onChange={(event) => setField('allergies', event.target.value)} /></label>
              <label>Chronic conditions<input value={draft.chronicConditions} maxLength={500} onChange={(event) => setField('chronicConditions', event.target.value)} /></label>
              <label><span>Phone (10 digits)<span className="required-mark"> *</span></span><input type="tel" name="phone" value={draft.phone} required maxLength={10} pattern="[0-9]{10}" title="Enter a 10-digit mobile number." onChange={(event) => setField('phone', event.target.value)} /></label>
              <label><span>Email<span className="required-mark"> *</span></span><input type="email" name="email" value={draft.email} required maxLength={256} title="Enter a valid email address." onChange={(event) => setField('email', event.target.value)} /></label>
              <label className="span-2">Address<textarea rows={3} maxLength={200} value={draft.addressLine1} onChange={(event) => setField('addressLine1', event.target.value)} /></label>
              <label>City<input value={draft.city} maxLength={100} onChange={(event) => setField('city', event.target.value)} /></label>
              <label>Pincode<input type="number" min="0" step="1" value={draft.postalCode} onChange={(event) => setField('postalCode', event.target.value)} /></label>
              <label>Status
                <Combobox value={draft.status} options={lookupChoices('patient.status')} onChange={(next) => setField('status', next)} placeholder="Select status" />
              </label>
              <label className="span-2">Notes<textarea value={draft.notes} maxLength={1000} onChange={(event) => setField('notes', event.target.value)} /></label>
            </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={closeDraft} disabled={generatingNumber || saving}>Cancel</button>
              <button className="primary-button" disabled={saving || generatingNumber || !draft.patientNumber}>{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </div>,
        document.body,
      )}
      {profileId != null && createPortal(
        <div className="modal-backdrop">
          <div
            className="modal form-modal doctor-profile-modal"
            role="dialog"
            aria-modal="true"
            aria-label={lookupText('patient.profile', 'modal-title') || 'Patient profile'}
          >
            <div className="modal-heading">
              <h2>{lookupText('patient.profile', 'modal-title') || 'Patient profile'}</h2>
              <button
                type="button"
                className="close-button"
                onClick={() => setProfileId(null)}
                aria-label={lookupText('patient.profile', 'close') || 'Close'}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <DoctorPatientProfile
                patientId={profileId}
                onClose={() => setProfileId(null)}
              />
            </div>
          </div>
        </div>,
        document.body,
      )}
      {whatsAppPatient && createPortal(
        <div className="modal-backdrop patient-whatsapp-backdrop">
          <div
            className="patient-whatsapp-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={`WhatsApp chat with ${text(whatsAppPatient.displayName, 'patient')}`}
            onKeyDown={(event) => {
              if (event.key !== 'Tab') return
              const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], audio[controls]'))
                .filter((element) => element.getClientRects().length > 0)
              if (controls.length === 0) return
              const first = controls[0]
              const last = controls[controls.length - 1]
              if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
              else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
            }}
          >
            <PatientWhatsAppChat
              patientId={Number(whatsAppPatient.patientId)}
              patientName={text(whatsAppPatient.displayName, 'Patient')}
              phone={text(whatsAppPatient.phone, '')}
              initiallyOpen
              onClose={() => setWhatsAppPatient(null)}
              closeButtonRef={chatCloseButton}
            />
          </div>
        </div>,
        document.body,
      )}
      {pending && createPortal(
        <div className="modal-backdrop">
          <div className="modal confirm-dialog" role="alertdialog" aria-labelledby="patient-remove-title">
            <div className="modal-heading">
              <div>
                <p className="eyebrow">Please confirm</p>
                <h2 id="patient-remove-title">Remove {text(pending.displayName, 'this patient')}?</h2>
              </div>
            </div>
            <p className="form-note">This takes the patient off the list. You can add them again later if you still need the chart.</p>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setPending(null)}>Keep it</button>
              <button type="button" className="primary-button danger-button" onClick={() => void remove()}>Remove</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
