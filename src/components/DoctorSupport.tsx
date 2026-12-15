import { useEffect, useState } from 'react'
import { getDoctorPrescriptionLetterhead, type DoctorPrescriptionLetterhead } from '../api'
import { errorMessage } from '../format'
import { LoadingIndicator } from './LoadingIndicator'
import '../styles/doctor-support.css'

export function DoctorSupportScreen() {
  const [clinic, setClinic] = useState<DoctorPrescriptionLetterhead | null>(null)
  const [clinicError, setClinicError] = useState('')
  const [clinicLoading, setClinicLoading] = useState(true)

  useEffect(() => {
    let active = true
    getDoctorPrescriptionLetterhead()
      .then((details) => {
        if (active) setClinic(details)
      })
      .catch((loadError: unknown) => {
        if (active) setClinicError(errorMessage(loadError))
      })
      .finally(() => {
        if (active) setClinicLoading(false)
      })
    return () => { active = false }
  }, [])

  const clinicName = clinic?.clinicName.trim() || ''
  const clinicPhone = clinic?.branchPhone?.trim() || clinic?.contactPhone?.trim() || ''
  const clinicEmail = clinic?.branchEmail?.trim() || clinic?.contactEmail.trim() || ''
  const clinicAddress = [
    clinic?.addressLine1,
    clinic?.addressLine2,
    clinic?.city,
    clinic?.state,
    clinic?.postalCode,
    clinic?.branchCountry || clinic?.country,
  ].filter(Boolean).join(', ')
  const branchName = clinic?.branchName?.trim() || ''
  const hasContactInfo = Boolean(clinicPhone || clinicEmail || clinicAddress)

  return (
    <div className="doctor-support-page">
      <section className="doctor-support-card" aria-labelledby="doctor-support-title">
        <header className="doctor-support-header">
          <span className="doctor-support-header-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.5 13v-1a7.5 7.5 0 0 1 15 0v1" />
              <path d="M4.5 13H7a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a1.5 1.5 0 0 1-1.5-1.5V13Zm15 0H17a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a1.5 1.5 0 0 0 1.5-1.5V13Z" />
            </svg>
          </span>
          <div className="doctor-support-title">
            <h2 id="doctor-support-title">Need Help?</h2>
            <p>{clinicName || 'Enterprise clinic support'}</p>
          </div>
        </header>

        <div className="doctor-support-content">
          <p className="doctor-support-intro">
            Contact your enterprise clinic directly using the information below.
          </p>

          {clinicLoading ? (
            <div className="doctor-support-status"><LoadingIndicator label="Loading clinic information" compact /></div>
          ) : clinicError ? (
            <p className="doctor-support-status error" role="alert">{clinicError}</p>
          ) : hasContactInfo ? (
            <div className="doctor-support-options">
              {clinicPhone && (
                <a className="doctor-support-option phone" href={`tel:${clinicPhone.replace(/[^\d+]/g, '')}`}>
                  <span className="doctor-support-option-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M7.2 3.5h2.3l1.3 4.1-1.8 1.8a15 15 0 0 0 5.6 5.6l1.8-1.8 4.1 1.3v2.3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 5.2 5.7a2 2 0 0 1 2-2.2Z" />
                    </svg>
                  </span>
                  <span className="doctor-support-option-copy">
                    <strong>Call Clinic</strong>
                    <span>{clinicPhone}</span>
                  </span>
                </a>
              )}

              {clinicEmail && (
                <a className="doctor-support-option email" href={`mailto:${clinicEmail}`}>
                  <span className="doctor-support-option-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3.5" y="5" width="17" height="14" rx="2" />
                      <path d="m4.5 7 7.5 6 7.5-6" />
                    </svg>
                  </span>
                  <span className="doctor-support-option-copy">
                    <strong>Email Clinic</strong>
                    <span>{clinicEmail}</span>
                  </span>
                </a>
              )}

              {clinicAddress && (
                <div className="doctor-support-option address">
                  <span className="doctor-support-option-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
                      <circle cx="12" cy="10" r="2.5" />
                    </svg>
                  </span>
                  <span className="doctor-support-option-copy">
                    <strong>{branchName || 'Clinic Address'}</strong>
                    <span>{clinicAddress}</span>
                  </span>
                </div>
              )}
            </div>
          ) : (
            <p className="doctor-support-status">No contact details are available in your enterprise clinic profile.</p>
          )}

          <footer className="doctor-support-powered">Powered by <strong>BizSuite</strong></footer>
        </div>
      </section>
    </div>
  )
}
