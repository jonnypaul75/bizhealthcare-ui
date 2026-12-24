import { flushSync } from 'react-dom'
import { createRef, forwardRef, useRef, useState, type RefObject } from 'react'
import { createRoot } from 'react-dom/client'
import type { PrescriptionTemplate } from '../api'
import { errorMessage, titleCase } from '../format'
import '../styles/prescription-document.css'

export type PrescriptionDocumentMedication = {
  id: string | number
  medication: string
  dosage?: string
  frequency?: string
  duration?: string
  route?: string
  instructions?: string
}

export type PrescriptionDocumentLabTest = {
  id: string | number
  name: string
  priority?: string
  notes?: string
}

export type PrescriptionDocumentLabels = {
  clinicUnavailable: string
  patient: string
  age: string
  gender: string
  phone: string
  date: string
  time: string
  vitals: string
  bloodPressure: string
  pulse: string
  temperature: string
  weight: string
  height: string
  oxygenSaturation: string
  respiratoryRate: string
  registrationNumber: string
  chiefComplaint: string
  diagnosis: string
  notes: string
  medications: string
  medication: string
  dosage: string
  frequency: string
  duration: string
  route: string
  instructions: string
  tests: string
  advice: string
  followUp: string
  authorizedSignature: string
  noSignature: string
  machineTranslationNotice: string
}

export const DEFAULT_PRESCRIPTION_DOCUMENT_LABELS: PrescriptionDocumentLabels = {
  clinicUnavailable: 'Clinic profile information is not available',
  patient: 'Patient',
  age: 'Age',
  gender: 'Gender',
  phone: 'Phone',
  date: 'Date',
  time: 'Time',
  vitals: 'Vitals',
  bloodPressure: 'Blood pressure',
  pulse: 'Pulse',
  temperature: 'Temperature',
  weight: 'Weight',
  height: 'Height',
  oxygenSaturation: 'SpO₂',
  respiratoryRate: 'Respiratory rate',
  registrationNumber: 'Reg No',
  chiefComplaint: 'Chief complaint',
  diagnosis: 'Diagnosis',
  notes: 'Notes',
  medications: 'Medications',
  medication: 'Medicine',
  dosage: 'Dosage',
  frequency: 'Frequency',
  duration: 'Duration',
  route: 'Route',
  instructions: 'Instructions',
  tests: 'Tests',
  advice: 'Advice',
  followUp: 'Follow-up',
  authorizedSignature: 'Authorized signature',
  noSignature: 'No signature saved',
  machineTranslationNotice: 'Machine-translated copy. Verify medicine names, doses, and instructions against the original.',
}

function prescriptionTextParagraphs(value: string) {
  return value.split(/\r?\n/).map((paragraph) => paragraph.trim()).filter(Boolean)
}

export type PrescriptionDocumentData = {
  language?: string
  template?: PrescriptionTemplate
  accentColor?: string | null
  labels?: Partial<PrescriptionDocumentLabels>
  clinicName: string
  clinicLogoUrl?: string | null
  clinicBranch?: string
  clinicAddress?: string
  clinicContact?: string
  clinicRegistrations?: string
  doctorName: string
  doctorCredentials?: string
  registrationNumber?: string
  patientName: string
  patientAge: string
  patientGender: string
  patientPhone?: string
  prescriptionDate: string
  prescriptionDateValue?: string
  prescriptionTime?: string
  vitals?: {
    'Blood Pressure'?: string
    Pulse?: string
    Temperature?: string
    Weight?: string
    Height?: string
    'SpO₂'?: string
    'Respiratory Rate'?: string
  }
  chiefComplaint?: string
  diagnosis?: string
  prescriptionNotes?: string
  medications: PrescriptionDocumentMedication[]
  labTests?: PrescriptionDocumentLabTest[]
  advice?: string
  followUpDate?: string
  followUpNotes?: string
  signatureDataUrl?: string | null
}

export const PrescriptionDocument = forwardRef<HTMLElement, { data: PrescriptionDocumentData }>(
  function PrescriptionDocument({ data }, ref) {
    const clinicInitials = data.clinicName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
    const doctorRegistration = data.registrationNumber?.trim() || '—'
    const showClinicLogo = Boolean(data.clinicLogoUrl?.startsWith('/') || /^https:\/\//i.test(data.clinicLogoUrl ?? ''))
    const labels = { ...DEFAULT_PRESCRIPTION_DOCUMENT_LABELS, ...data.labels }
    const clinicalSections = [
      { key: 'chiefComplaint', label: labels.chiefComplaint, value: data.chiefComplaint },
      { key: 'diagnosis', label: labels.diagnosis, value: data.diagnosis },
    ].filter((section) => Boolean(section.value?.trim()))
    const adviceParagraphs = prescriptionTextParagraphs(data.advice ?? '')
    const followUpParagraphs = [
      ...(data.followUpDate ? [data.followUpDate] : []),
      ...prescriptionTextParagraphs(data.followUpNotes ?? ''),
    ]
    const vitalEntries = [
      { key: 'Blood Pressure', label: labels.bloodPressure },
      { key: 'Pulse', label: labels.pulse },
      { key: 'Temperature', label: labels.temperature },
      { key: 'Weight', label: labels.weight },
      { key: 'Height', label: labels.height },
      { key: 'SpO₂', label: labels.oxygenSaturation },
      { key: 'Respiratory Rate', label: labels.respiratoryRate },
    ] as const
    const populatedVitals = vitalEntries.filter(({ key }) => Boolean(data.vitals?.[key]?.trim()))

    return (
      <article className={`doctor-rx-document${data.template === 'handwritten' ? ' doctor-rx-document--handwritten' : ''}`} style={/^#[0-9a-f]{6}$/i.test(data.accentColor ?? '') ? { ['--rx-accent' as string]: data.accentColor } : undefined} lang={data.language ?? 'en'} ref={ref}>
        <header className="doctor-rx-document-letterhead">
          <span className="doctor-rx-document-mark" aria-hidden="true">
            {showClinicLogo
              ? <img src={data.clinicLogoUrl ?? undefined} alt="" />
              : clinicInitials || '+'}
          </span>
          <div>
            <strong>{data.clinicName || labels.clinicUnavailable}</strong>
            {data.clinicBranch && <span>{data.clinicBranch}</span>}
            {data.clinicAddress && <span>{data.clinicAddress}</span>}
            {data.clinicContact && <span>{data.clinicContact}</span>}
            {data.clinicRegistrations && <span>{data.clinicRegistrations}</span>}
          </div>
        </header>
        <div className="doctor-rx-document-rule" />
        <div className="doctor-rx-document-details">
          <div className="doctor-rx-document-doctor">
            <strong>{data.doctorName || '—'}</strong>
            {data.doctorCredentials && <span>{data.doctorCredentials}</span>}
            <span>{labels.registrationNumber}: {doctorRegistration}</span>
          </div>
          <div className="doctor-rx-document-patient">
            <strong>{labels.patient}: {data.patientName || '—'}</strong>
            <span>{labels.age}: {data.patientAge || '—'}</span>
            <span>{labels.gender}: {data.patientGender || '—'}</span>
            {data.patientPhone?.trim() && <span>{labels.phone}: {data.patientPhone}</span>}
            <span>{labels.date}: {data.prescriptionDate || '—'}</span>
            {data.prescriptionTime?.trim() && <span>{labels.time}: {data.prescriptionTime}</span>}
          </div>
        </div>
        {populatedVitals.length > 0 && (
          <section className="doctor-rx-document-vitals" aria-label={labels.vitals}>
            <strong>{labels.vitals}</strong>
            <div>
              {populatedVitals.map(({ key, label }) => (
                <p key={key}><span>{label}</span><b>{data.vitals?.[key]}</b></p>
              ))}
            </div>
          </section>
        )}
        {clinicalSections.length > 0 && (
          <div className="doctor-rx-document-clinical">
            {clinicalSections.map((section) => (
              <section className="doctor-rx-document-clinical-section" key={section.key}>
                <strong>{section.label}:</strong>
                <div className="doctor-rx-document-clinical-copy">
                  {prescriptionTextParagraphs(section.value ?? '').map((paragraph, index) => (
                    <p key={index}>{paragraph}</p>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        <div className="doctor-rx-document-body">
          {data.medications.length > 0 && (
            <section className="doctor-rx-document-medications" aria-label={labels.medications}>
              <h2 className="doctor-rx-document-section-title">
                <span className="doctor-rx-document-rx-mark">Rx</span>
                {labels.medications}
              </h2>
              <div className="doctor-rx-document-medication-list">
                {data.medications.map((item) => (
                  <article className="doctor-rx-document-medication" key={item.id}>
                    <div className="doctor-rx-document-medication-name">
                      <strong>{titleCase(item.medication)}</strong>
                    </div>
                    <dl className="doctor-rx-document-medication-details">
                      {item.dosage?.trim() && <div><dt>{labels.dosage}</dt><dd>{item.dosage}</dd></div>}
                      {item.frequency?.trim() && <div className="doctor-rx-document-medication-frequency"><dt>{labels.frequency}</dt><dd>{item.frequency}</dd></div>}
                      {item.duration?.trim() && <div><dt>{labels.duration}</dt><dd>{item.duration}</dd></div>}
                      {item.route?.trim() && <div className="doctor-rx-document-medication-route"><dt>{labels.route}</dt><dd>{item.route}</dd></div>}
                      {item.instructions?.trim() && (
                        <div className="doctor-rx-document-medication-instructions">
                          <dt>{labels.instructions}</dt>
                          <dd>{item.instructions}</dd>
                        </div>
                      )}
                    </dl>
                  </article>
                ))}
              </div>
            </section>
          )}
          {data.labTests && data.labTests.length > 0 && (
            <div className="doctor-rx-document-tests">
              <strong>{labels.tests}</strong>
              {data.labTests.map((item) => (
                <div className="doctor-rx-document-test" key={item.id}>
                  <span>{titleCase(item.name)}{item.priority ? ` · ${item.priority}` : ''}</span>
                  {item.notes && <small>{item.notes}</small>}
                </div>
              ))}
            </div>
          )}
          {adviceParagraphs.length > 0 && (
            <section className="doctor-rx-document-advice">
              <strong>{labels.advice}:</strong>
              <div className="doctor-rx-document-clinical-copy">
                {adviceParagraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
            </section>
          )}
          {followUpParagraphs.length > 0 && (
            <section className="doctor-rx-document-follow-up">
              <strong>{labels.followUp}:</strong>
              <div className="doctor-rx-document-clinical-copy">
                {followUpParagraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
            </section>
          )}
        </div>
        <footer className="doctor-rx-document-signature">
          {data.signatureDataUrl
            ? <img src={data.signatureDataUrl} alt="Doctor signature" />
            : <span className="doctor-rx-document-signature-empty">{labels.noSignature}</span>}
          <strong>{data.doctorName || '—'}</strong>
          <span>{labels.authorizedSignature}</span>
          {data.language && data.language !== 'en' && (
            <small className="doctor-rx-document-translation-notice">{labels.machineTranslationNotice}</small>
          )}
        </footer>
      </article>
    )
  },
)

export async function createPrescriptionPdfBlob(data: PrescriptionDocumentData) {
  const container = document.createElement('div')
  container.className = 'doctor-prescription-pdf-source'
  container.setAttribute('aria-hidden', 'true')
  document.body.appendChild(container)
  const root = createRoot(container)
  const targetRef = createRef<HTMLElement>()

  try {
    flushSync(() => root.render(<PrescriptionDocument data={data} ref={targetRef} />))
    const target = targetRef.current
    if (!target) throw new Error('The prescription is not ready to export.')

    await document.fonts.ready
    const { default: html2pdf } = await import('html2pdf.js')
    const pdf: Blob = await html2pdf()
      .set({
        margin: 8,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      })
      .from(target)
      .outputPdf('blob')
    if (pdf.size === 0) throw new Error('The generated PDF is empty.')
    return pdf
  } finally {
    root.unmount()
    container.remove()
  }
}

export function PrescriptionPdfDownloadButton({
  targetRef,
  fileName,
  onError,
  onLanguageChange,
  languageDisabled = false,
  translationOptions,
  translatePdf,
  disabled = false,
}: {
  targetRef: RefObject<HTMLElement | null>
  fileName: string
  onError: (message: string) => void
  onLanguageChange?: (language: string) => void
  languageDisabled?: boolean
  translationOptions?: Array<{ value: string; label: string }>
  translatePdf?: (language: string) => Promise<PrescriptionDocumentData>
  disabled?: boolean
}) {
  const [downloading, setDownloading] = useState(false)
  const [selectedLanguage, setSelectedLanguage] = useState('en')
  const [translatedData, setTranslatedData] = useState<PrescriptionDocumentData | null>(null)
  const translatedTargetRef = useRef<HTMLElement>(null)

  async function downloadPdf() {
    setDownloading(true)
    try {
      let target: HTMLElement | null
      if (selectedLanguage === 'en') {
        target = targetRef.current
      } else {
        if (!translatePdf) throw new Error('Translation is not available for this prescription.')
        const translated = await translatePdf(selectedLanguage)
        flushSync(() => setTranslatedData(translated))
        target = translatedTargetRef.current
      }
      if (!target) throw new Error('The prescription is not ready to download.')

      await document.fonts.ready
      const { default: html2pdf } = await import('html2pdf.js')
      const pdf: Blob = await html2pdf()
        .set({
          margin: 8,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        })
        .from(target)
        .outputPdf('blob')
      if (pdf.size === 0) throw new Error('The generated PDF is empty.')

      const safeFileName = fileName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'prescription.pdf'
      const fileNameWithoutExtension = safeFileName.replace(/\.pdf$/i, '') || 'prescription'
      const languageSuffix = selectedLanguage === 'en' ? '' : `-${selectedLanguage.toLowerCase()}`
      const downloadUrl = URL.createObjectURL(pdf)
      const link = document.createElement('a')
      link.href = downloadUrl
      link.download = `${fileNameWithoutExtension}${languageSuffix}.pdf`
      link.style.display = 'none'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000)
    } catch (cause) {
      onError(`Could not generate the prescription PDF: ${errorMessage(cause)}`)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <>
      <div className="doctor-rx-download-actions">
        {translationOptions && translationOptions.length > 0 && (
          <select
            className="doctor-rx-download-language"
            aria-label="PDF language"
            value={selectedLanguage}
            onChange={(event) => {
              const language = event.target.value
              setSelectedLanguage(language)
              onLanguageChange?.(language)
            }}
            disabled={downloading || disabled || languageDisabled}
          >
            <option value="en">English</option>
            {translationOptions.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="secondary-button doctor-rx-download-button"
          onClick={() => void downloadPdf()}
          disabled={downloading || disabled}
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 2.5v9m0 0 3.3-3.3M10 11.5 6.7 8.2M3.5 13.5v2A1.5 1.5 0 0 0 5 17h10a1.5 1.5 0 0 0 1.5-1.5v-2" />
          </svg>
          {downloading
            ? selectedLanguage === 'en' ? 'Preparing PDF…' : 'Translating & preparing…'
            : disabled ? 'Loading PDF details…' : 'Download PDF'}
        </button>
      </div>
      {translatedData && (
        <div className="doctor-prescription-pdf-source">
          <PrescriptionDocument data={translatedData} ref={translatedTargetRef} />
        </div>
      )}
    </>
  )
}
