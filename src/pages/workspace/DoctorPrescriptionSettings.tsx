import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent } from 'react'
import {
  deleteDoctorPrescriptionSignature,
  getDoctorPrescriptionLetterhead,
  getDoctorPrescriptionPreview,
  getDoctorPrescriptionSignature,
  getDoctorPrescriptionTemplate,
  saveDoctorPrescriptionSignature,
  saveDoctorPrescriptionTemplate,
  type DoctorPrescriptionLetterhead,
  type DoctorPrescriptionPreview,
  type PrescriptionTemplate,
} from '../../api'
import {
  PrescriptionDocument,
  PrescriptionPdfDownloadButton,
  type PrescriptionDocumentData,
} from '../../components/PrescriptionPdf'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { Toast, type ToastTone } from '../../components/Toast'
import { errorMessage } from '../../format'
import { lookupLabel } from '../../lookups'
import '../../styles/pages/doctor-prescription-settings.css'

const maxSignatureBytes = 2 * 1024 * 1024
const supportedImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])
const defaultAccent = '#11998e'
const accentPresets = ['#11998e', '#2563eb', '#7c3aed', '#dc2626', '#ea580c', '#0f172a']

export function DoctorPrescriptionSettingsScreen() {
  const fileInput = useRef<HTMLInputElement>(null)
  const pdfDocumentRef = useRef<HTMLElement>(null)
  const [doctorPreview, setDoctorPreview] = useState<DoctorPrescriptionPreview | null>(null)
  const [letterhead, setLetterhead] = useState<DoctorPrescriptionLetterhead | null>(null)
  const [savedSignature, setSavedSignature] = useState<string | null>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [template, setTemplate] = useState<PrescriptionTemplate | null>(null)
  const [savedTemplate, setSavedTemplate] = useState<PrescriptionTemplate | null>(null)
  const [accentColor, setAccentColor] = useState(defaultAccent)
  const [savedAccentColor, setSavedAccentColor] = useState(defaultAccent)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [signatureRemovalConfirmationOpen, setSignatureRemovalConfirmationOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const toastId = useRef(0)

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: ++toastId.current, message, tone })
  }

  useEffect(() => {
    let active = true
    Promise.all([getDoctorPrescriptionSignature(), getDoctorPrescriptionLetterhead(), getDoctorPrescriptionPreview(), getDoctorPrescriptionTemplate()])
      .then(([saved, clinic, preview, savedFormat]) => {
        if (!active) return
        setSavedSignature(saved.dataUrl)
        setSignature(saved.dataUrl)
        setLetterhead(clinic)
        setDoctorPreview(preview)
        setTemplate(savedFormat.template)
        setSavedTemplate(savedFormat.template)
        const loadedAccent = savedFormat.accentColor || defaultAccent
        setAccentColor(loadedAccent)
        setSavedAccentColor(loadedAccent)
      })
      .catch((loadError: unknown) => {
        if (active) showToast(errorMessage(loadError), 'error')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  function loadSignatureFile(file?: File) {
    setToast(null)
    if (!file) return
    if (!supportedImageTypes.has(file.type)) {
      showToast('Choose a PNG, JPEG, or WebP image.', 'error')
      return
    }
    if (file.size > maxSignatureBytes) {
      showToast('The signature image must be 2 MB or smaller.', 'error')
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setSignature(reader.result)
      else showToast('The signature image could not be read.', 'error')
    }
    reader.onerror = () => showToast('The signature image could not be read.', 'error')
    reader.readAsDataURL(file)
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    loadSignatureFile(event.currentTarget.files?.[0])
    event.currentTarget.value = ''
  }

  function dropFile(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    if (!saving) loadSignatureFile(event.dataTransfer.files[0])
  }

  function openFilePicker() {
    if (!saving) fileInput.current?.click()
  }

  function handleDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openFilePicker()
    }
  }

  async function saveSignature() {
    if (!signature && savedSignature) {
      setSignatureRemovalConfirmationOpen(true)
      return
    }
    await persistSignature()
  }

  async function persistSignature() {
    setSaving(true)
    setToast(null)
    try {
      if (signature) {
        const result = await saveDoctorPrescriptionSignature(signature)
        setSavedSignature(result.dataUrl)
        setSignature(result.dataUrl)
        showToast('Your signature is saved securely to your doctor account.')
      } else {
        await deleteDoctorPrescriptionSignature()
        setSavedSignature(null)
        setSignature(null)
        showToast('Your signature has been removed.')
      }
    } catch (saveError) {
      showToast(errorMessage(saveError), 'error')
    } finally {
      setSaving(false)
      setSignatureRemovalConfirmationOpen(false)
    }
  }

  async function removeSavedSignature() {
    setSaving(true)
    setToast(null)
    try {
      await deleteDoctorPrescriptionSignature()
      setSavedSignature(null)
      setSignature(null)
      showToast('Your signature has been removed.')
    } catch (saveError) {
      showToast(errorMessage(saveError), 'error')
    } finally {
      setSaving(false)
      setSignatureRemovalConfirmationOpen(false)
    }
  }

  async function saveTemplate() {
    if (!template) return
    setSavingTemplate(true)
    setToast(null)
    try {
      const saved = await saveDoctorPrescriptionTemplate(template, accentColor)
      setTemplate(saved.template)
      setSavedTemplate(saved.template)
      const savedAccent = saved.accentColor || defaultAccent
      setAccentColor(savedAccent)
      setSavedAccentColor(savedAccent)
      showToast('Prescription template saved.')
    } catch (saveError) {
      showToast(errorMessage(saveError), 'error')
    } finally {
      setSavingTemplate(false)
    }
  }

  const hasChanges = signature !== savedSignature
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
  const clinicLogoUrl = letterhead?.logoUrl?.trim() || ''
  const doctorName = doctorPreview?.doctorName.trim() || ''
  const doctorDisplayName = doctorName && !/^dr\.?\s/i.test(doctorName) ? `Dr. ${doctorName}` : doctorName || '—'
  const doctorCredentials = [doctorPreview?.specialty, doctorPreview?.qualification?.toLocaleUpperCase()].filter(Boolean).join(' · ')
  const registrationNumber = doctorPreview?.registrationNumber?.trim() || '—'
  const patientName = doctorPreview?.patientName?.trim() || '—'
  const patientAge = doctorPreview?.patientAgeYears == null ? '—' : `${doctorPreview.patientAgeYears} years`
  const patientGender = lookupLabel('patient.sex', doctorPreview?.patientSex) || '—'
  const prescriptionDate = doctorPreview?.prescriptionDate
    ? new Intl.DateTimeFormat('en-GB').format(new Date(doctorPreview.prescriptionDate))
    : '—'
  const medications = doctorPreview?.medications?.filter((item) => item.medication.trim()) ?? []
  const prescriptionPdfData: PrescriptionDocumentData = {
    template: template ?? 'normal',
    accentColor,
    clinicName,
    clinicLogoUrl,
    clinicBranch: letterhead?.branchName || undefined,
    clinicAddress: clinicAddress || undefined,
    clinicContact: clinicContact || undefined,
    clinicRegistrations: clinicRegistrations || undefined,
    doctorName: doctorDisplayName,
    doctorCredentials,
    registrationNumber,
    patientName,
    patientAge,
    patientGender,
    prescriptionDate,
    medications,
    signatureDataUrl: signature,
  }

  return (
    <section className="doctor-rx-settings">
      <header className="doctor-rx-settings-heading">
        <div>
          <p className="doctor-rx-settings-eyebrow">Prescriptions</p>
          <h2>Prescription Setting</h2>
          <p>Set up the letterhead and signature shown on your prescription pad.</p>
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
      {signatureRemovalConfirmationOpen && (
        <ConfirmDialog
          title="Remove your saved signature?"
          description="Your digital signature will no longer appear on new prescriptions. Existing prescriptions are unchanged."
          confirmLabel="Remove signature"
          busy={saving}
          busyLabel="Removing…"
          onCancel={() => setSignatureRemovalConfirmationOpen(false)}
          onConfirm={() => void removeSavedSignature()}
        />
      )}

      {loading ? (
        <div className="panel"><div className="empty-state"><LoadingIndicator label="Loading prescription settings" centered /></div></div>
      ) : (
        <div className="doctor-rx-settings-grid">
          <div className="doctor-rx-settings-controls">
            <section className="doctor-rx-settings-card">
              <div className="doctor-rx-settings-card-heading">
                <span className="doctor-rx-settings-icon" aria-hidden="true">Aa</span>
                <div>
                  <h3>Prescription template</h3>
                  <p>Choose how your prescriptions appear in previews and PDFs.</p>
                </div>
              </div>
              <fieldset className="doctor-rx-template-options" disabled={!savedTemplate || savingTemplate}>
                <legend className="sr-only">Prescription template</legend>
                {([
                  { value: 'normal', title: 'Normal', sample: 'Clear printed text' },
                  { value: 'handwritten', title: 'Handwritten', sample: 'A personal handwritten style' },
                ] as const).map((option) => (
                  <label className={`doctor-rx-template-option${template === option.value ? ' is-selected' : ''}`} key={option.value}>
                    <input type="radio" name="prescription-template" value={option.value} checked={template === option.value} onChange={() => setTemplate(option.value)} />
                    <span>
                      <strong>{option.title}</strong>
                      <small className={option.value === 'handwritten' ? 'doctor-rx-template-handwriting' : ''}>{option.sample}</small>
                    </span>
                  </label>
                ))}
              </fieldset>
              <div className="doctor-rx-accent-picker">
                <span className="doctor-rx-accent-label">Accent color</span>
                <div className="doctor-rx-accent-swatches" role="group" aria-label="Accent color">
                  {accentPresets.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`doctor-rx-accent-swatch${accentColor.toLowerCase() === color ? ' is-selected' : ''}`}
                      style={{ background: color }}
                      aria-label={`Use ${color}`}
                      aria-pressed={accentColor.toLowerCase() === color}
                      disabled={!savedTemplate || savingTemplate}
                      onClick={() => setAccentColor(color)}
                    />
                  ))}
                  <input
                    className="doctor-rx-accent-custom"
                    type="color"
                    value={accentColor}
                    aria-label="Custom accent color"
                    disabled={!savedTemplate || savingTemplate}
                    onChange={(event) => setAccentColor(event.target.value)}
                  />
                </div>
              </div>
              <div className="doctor-rx-settings-actions">
                <span>Medicine names and doses should always be checked for readability.</span>
                <button className="primary-button" type="button" onClick={saveTemplate} disabled={!template || (template === savedTemplate && accentColor === savedAccentColor) || savingTemplate}>
                  {savingTemplate ? 'Saving…' : 'Save template'}
                </button>
              </div>
            </section>

            <section className="doctor-rx-settings-card">
              <div className="doctor-rx-settings-card-heading">
                <span className="doctor-rx-settings-icon" aria-hidden="true">▤</span>
                <div>
                  <h3>Clinic letterhead</h3>
                  <p>From your clinic profile</p>
                </div>
              </div>
              <div className="doctor-rx-settings-letterhead-note" aria-live="polite">
                {clinicName ? (
                  <div className="doctor-rx-clinic-summary">
                    <strong>{clinicName}</strong>
                    {letterhead?.branchName && <span>{letterhead.branchName}</span>}
                    {clinicAddress && <span>{clinicAddress}</span>}
                    {clinicContact && <span>{clinicContact}</span>}
                    {clinicRegistrations && <span>{clinicRegistrations}</span>}
                  </div>
                ) : (
                  <span>Clinic profile information is not available.</span>
                )}
              </div>
            </section>

            <section className="doctor-rx-settings-card">
              <div className="doctor-rx-settings-card-heading">
                <span className="doctor-rx-settings-icon" aria-hidden="true">✎</span>
                <div>
                  <h3>Doctor's Digital Signature</h3>
                  <p>Your signature will appear at the bottom-right of printed prescriptions.</p>
                </div>
              </div>

              {signature ? (
                <>
                  <div className="doctor-rx-saved-signature">
                    <img src={signature} alt="Your saved prescription signature" />
                    <button
                      className="doctor-rx-saved-signature-remove"
                      type="button"
                      onClick={() => { setSignatureRemovalConfirmationOpen(true); setToast(null) }}
                      disabled={saving}
                    >
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M2.5 4h11M6 4V2.5h4V4m2.5 0-.7 9H4.2l-.7-9m3 2.5v4m3-4v4" />
                      </svg>
                      Remove
                    </button>
                  </div>
                  <button
                    className="doctor-rx-signature-replace"
                    type="button"
                    onClick={openFilePicker}
                    disabled={saving}
                  >
                    Replace Signature
                  </button>
                </>
              ) : (
                <div
                  className={`doctor-rx-signature-dropzone${dragging ? ' is-dragging' : ''}`}
                  role="group"
                  tabIndex={saving ? -1 : 0}
                  aria-label="Choose or drop a signature image"
                  onClick={openFilePicker}
                  onKeyDown={handleDropzoneKeyDown}
                  onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={dropFile}
                >
                  <div className="doctor-rx-signature-preview">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
                      <path d="M5 14.5v4A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-4" />
                    </svg>
                  </div>
                  <div className="doctor-rx-signature-description">
                    <strong>Drop your signature here</strong>
                    <span>Or choose an image from your device</span>
                    <small>PNG, JPG, or WebP · max 2 MB</small>
                  </div>
                  <button
                    className="doctor-rx-signature-choose"
                    type="button"
                    onClick={(event) => { event.stopPropagation(); openFilePicker() }}
                    disabled={saving}
                  >
                    Choose image
                  </button>
                </div>
              )}
              <input
                ref={fileInput}
                className="doctor-rx-signature-input"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={chooseFile}
                disabled={saving}
                aria-label="Choose signature image"
              />
              <div className="doctor-rx-settings-actions">
                <span>Stored securely with your doctor account.</span>
                <button
                  className="primary-button"
                  type="button"
                  onClick={saveSignature}
                  disabled={saving || !hasChanges}
                >
                  {saving ? 'Saving…' : 'Save signature'}
                </button>
              </div>
            </section>
          </div>

          <section className="doctor-rx-preview-panel">
            <div className="doctor-rx-preview-heading">
              <div className="doctor-rx-preview-heading-title">
                <span className="doctor-rx-preview-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2.5 12s3.2-5.5 9.5-5.5 9.5 5.5 9.5 5.5-3.2 5.5-9.5 5.5S2.5 12 2.5 12Z" />
                    <circle cx="12" cy="12" r="2.5" />
                  </svg>
                </span>
                <div>
                  <h3>Live preview</h3>
                  <p>Preview of your prescription format</p>
                </div>
              </div>
              <div className="doctor-rx-preview-heading-actions">
                <PrescriptionPdfDownloadButton
                  targetRef={pdfDocumentRef}
                  fileName="prescription-preview.pdf"
                  onError={(message) => showToast(message, 'error')}
                />
              </div>
            </div>
            <PrescriptionDocument ref={pdfDocumentRef} data={prescriptionPdfData} />
          </section>
        </div>
      )}
    </section>
  )
}
