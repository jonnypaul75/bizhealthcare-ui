import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getAccessProfile,
  getAccessMe,
  getAppointmentPrescription,
  getDoctorPrescriptionLetterhead,
  getDoctorPrescriptionSignature,
  getDoctorPrescriptionTemplate,
  getTenantFeatureAccess,
  listRecords,
  type AccessProfile,
  type AppointmentPrescriptionRecord,
  type DoctorPrescriptionLetterhead,
  type JsonRecord,
  type PrescriptionTemplate,
  type TenantFeatureAccess,
} from '../../api'
import { isDoctorRole } from '../../doctorNav'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { buildAppointmentPrescriptionDocumentData } from '../../components/appointmentPrescriptionDocumentData'
import { PrescriptionDocument, PrescriptionPdfDownloadButton, type PrescriptionDocumentData } from '../../components/PrescriptionPdf'
import { PRESCRIPTION_PDF_TRANSLATION_OPTIONS, translatePrescriptionPdf } from '../../components/prescriptionTranslation'
import { errorMessage, text } from '../../format'

type Props = {
  appointment: JsonRecord
  patient: JsonRecord
  doctor: JsonRecord | undefined
  doctorName: string
}

export function PatientAppointmentPrescription({ appointment, patient, doctor, doctorName }: Props) {
  const appointmentId = Number(appointment.appointmentId)
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [downloadError, setDownloadError] = useState('')
  const [prescription, setPrescription] = useState<AppointmentPrescriptionRecord | null>(null)
  const [letterhead, setLetterhead] = useState<DoctorPrescriptionLetterhead | null>(null)
  const [signature, setSignature] = useState<string | null>(null)
  const [template, setTemplate] = useState<PrescriptionTemplate>('normal')
  const [accentColor, setAccentColor] = useState<string | null>(null)
  const [profile, setProfile] = useState<AccessProfile | null>(null)
  const [featureAccess, setFeatureAccess] = useState<TenantFeatureAccess | null>(null)
  const [featureAccessError, setFeatureAccessError] = useState('')
  const [tests, setTests] = useState<JsonRecord[]>([])
  const documentRef = useRef<HTMLElement>(null)
  const panelId = `appointment-prescription-${appointmentId}`

  useEffect(() => {
    if (!expanded || loaded) return
    let active = true
    setLoading(true)
    setError('')
    void loadPrescription()

    async function loadPrescription() {
      try {
        const saved = await getAppointmentPrescription(appointmentId)
        if (!active) return
        setPrescription(saved)
        if (saved) {
          const [me, testRows] = await Promise.all([
            getAccessMe(),
            listRecords('/api/Tests'),
          ])
          if (!active) return
          setTests(testRows.filter((row) => row.isDeleted !== true))

          if (isDoctorRole(me.primaryRole) && me.doctorId != null) {
            const [clinic, savedSignature, savedTemplate, accessProfile] = await Promise.all([
              getDoctorPrescriptionLetterhead(),
              getDoctorPrescriptionSignature(),
              getDoctorPrescriptionTemplate(),
              getAccessProfile(),
            ])
            if (!active) return
            setLetterhead(clinic)
            setSignature(savedSignature.dataUrl)
            setTemplate(savedTemplate.template)
            setAccentColor(savedTemplate.accentColor ?? null)
            setProfile(accessProfile)
          } else {
            const [tenantRows, branchRows] = await Promise.all([
              listRecords('/api/Tenants'),
              listRecords('/api/Branches'),
            ])
            if (!active) return
            const tenant = tenantRows.find((row) => row.isDeleted !== true)
            const activeBranches = branchRows.filter((row) => row.isDeleted !== true && row.isActive !== false)
            const branch = activeBranches.find((row) => row.isMainBranch === true) ?? activeBranches[0]
            if (tenant) {
              setLetterhead({
                clinicName: text(tenant.name, ''),
                logoUrl: text(tenant.logoUrl, '') || null,
                contactEmail: text(tenant.contactEmail, ''),
                contactPhone: text(tenant.contactPhone, '') || null,
                country: text(tenant.country, '') || null,
                registrationNumber: text(tenant.registrationNumber, '') || null,
                accreditationNumber: text(tenant.accreditationNumber, '') || null,
                branchName: text(branch?.name, '') || null,
                addressLine1: text(branch?.addressLine1, '') || null,
                addressLine2: text(branch?.addressLine2, '') || null,
                city: text(branch?.city, '') || null,
                state: text(branch?.state, '') || null,
                postalCode: text(branch?.postalCode, '') || null,
                branchCountry: text(branch?.country, '') || null,
                branchPhone: text(branch?.phone, '') || null,
                branchEmail: text(branch?.email, '') || null,
              })
            }
          }

          let currentFeatureAccess: TenantFeatureAccess | null = null
          let currentFeatureAccessError = ''
          try {
            currentFeatureAccess = await getTenantFeatureAccess()
          } catch (cause) {
            currentFeatureAccessError = `Language access could not be loaded: ${errorMessage(cause)}`
          }
          if (!active) return
          setFeatureAccess(currentFeatureAccess)
          setFeatureAccessError(currentFeatureAccessError)
        }
        if (active) setLoaded(true)
      } catch (cause) {
        if (active) setError(errorMessage(cause))
      } finally {
        if (active) setLoading(false)
      }
    }

    return () => { active = false }
  }, [appointmentId, expanded, loaded])

  const documentData = useMemo<PrescriptionDocumentData | null>(() => {
    if (!prescription) return null
    return buildAppointmentPrescriptionDocumentData({
      appointment,
      patient,
      doctor,
      doctorName,
      prescription,
      letterhead,
      signature,
      template,
      accentColor,
      profile,
      tests,
    })
  }, [accentColor, appointment.reason, appointment.startAt, doctor, doctorName, letterhead, patient, prescription, profile, signature, template, tests])

  return (
    <div className="doctor-profile-prescription">
      <button
        type="button"
        className="secondary-button doctor-profile-prescription-toggle"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((current) => !current)}
      >
        {expanded ? 'Hide prescription' : 'View prescription'}
      </button>
      {expanded && (
        <section className="doctor-profile-prescription-panel" id={panelId}>
          {loading ? (
            <div className="empty-state"><LoadingIndicator label="Loading prescription" /></div>
          ) : error ? (
            <div className="alert error" role="alert">Could not load prescription: {error}</div>
          ) : !prescription ? (
            <div className="empty-state">No prescription saved for this appointment yet.</div>
          ) : documentData ? (
            <>
              {featureAccessError && <div className="alert error" role="alert">{featureAccessError}</div>}
              {downloadError && <div className="alert error" role="alert">{downloadError}</div>}
              <div className="doctor-profile-prescription-toolbar">
                <strong>Appointment #{text(appointment.appointmentNumber, String(appointmentId))}</strong>
                <PrescriptionPdfDownloadButton
                  targetRef={documentRef}
                  fileName={`prescription-${text(appointment.appointmentNumber, String(appointmentId))}.pdf`}
                  onError={setDownloadError}
                  translationOptions={featureAccess?.multilingualPdfEnabled ? PRESCRIPTION_PDF_TRANSLATION_OPTIONS : []}
                  translatePdf={(language) => translatePrescriptionPdf(documentData, language)}
                />
              </div>
              <div className="doctor-profile-prescription-preview">
                <PrescriptionDocument data={documentData} ref={documentRef} />
              </div>
            </>
          ) : null}
        </section>
      )}
    </div>
  )
}
