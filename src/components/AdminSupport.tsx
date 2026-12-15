import { useEffect, useState } from 'react'
import { getTenants, listRecords, type JsonRecord } from '../api'
import { errorMessage } from '../format'
import { LoadingIndicator } from './LoadingIndicator'
import '../styles/admin-support.css'

type SupportDetails = {
  clinicName: string
  phone: string
  email: string
  branchName: string
  address: string
}

function rowText(row: JsonRecord | undefined, key: string) {
  const value = row?.[key]
  return typeof value === 'string' ? value.trim() : ''
}

export function AdminSupportScreen() {
  const [details, setDetails] = useState<SupportDetails | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [tenants, branches] = await Promise.all([
          getTenants(),
          listRecords('/api/Branches'),
        ])
        const tenant = tenants.find((item) => item.isDeleted !== true)
        if (!tenant) throw new Error('The clinic profile could not be found.')
        const activeBranches = branches.filter((branch) => branch.isDeleted !== true && branch.isActive !== false)
        const branch = activeBranches.find((item) => item.isMainBranch === true) ?? activeBranches[0]
        const address = [
          rowText(branch, 'addressLine1'),
          rowText(branch, 'addressLine2'),
          rowText(branch, 'city'),
          rowText(branch, 'state'),
          rowText(branch, 'postalCode'),
          rowText(branch, 'country') || tenant.country || '',
        ].filter(Boolean).join(', ')

        if (active) {
          setDetails({
            clinicName: tenant.name,
            phone: rowText(branch, 'phone') || tenant.contactPhone?.trim() || '',
            email: rowText(branch, 'email') || tenant.contactEmail.trim(),
            branchName: rowText(branch, 'name'),
            address,
          })
        }
      } catch (loadError) {
        if (active) setError(errorMessage(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()
    return () => { active = false }
  }, [])

  const hasContactInfo = Boolean(details?.phone || details?.email || details?.address)

  return (
    <div className="admin-support-page">
      <section className="admin-support-card" aria-labelledby="admin-support-title">
        <header className="admin-support-header">
          <span className="admin-support-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.5 13v-1a7.5 7.5 0 0 1 15 0v1" />
              <path d="M4.5 13H7a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a1.5 1.5 0 0 1-1.5-1.5V13Zm15 0H17a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a1.5 1.5 0 0 0 1.5-1.5V13Z" />
            </svg>
          </span>
          <div>
            <h2 id="admin-support-title">Admin Support</h2>
            <p>{details?.clinicName || 'Clinic contact details'}</p>
          </div>
        </header>

        <div className="admin-support-content">
          <p className="admin-support-intro">Contact your clinic using the details configured for your organization.</p>
          {loading ? (
            <div className="admin-support-status"><LoadingIndicator label="Loading clinic contacts" compact /></div>
          ) : error ? (
            <p className="admin-support-status error" role="alert">{error}</p>
          ) : hasContactInfo && details ? (
            <div className="admin-support-options">
              {details.phone && (
                <a href={`tel:${details.phone.replace(/[^\d+]/g, '')}`}>
                  <strong>Call clinic</strong>
                  <span>{details.phone}</span>
                </a>
              )}
              {details.email && (
                <a href={`mailto:${details.email}`}>
                  <strong>Email clinic</strong>
                  <span>{details.email}</span>
                </a>
              )}
              {details.address && (
                <div>
                  <strong>{details.branchName || 'Clinic address'}</strong>
                  <span>{details.address}</span>
                </div>
              )}
            </div>
          ) : (
            <p className="admin-support-status">No contact details are configured for this clinic.</p>
          )}
          <footer className="admin-support-powered">Powered by <strong>BizSuite</strong></footer>
        </div>
      </section>
    </div>
  )
}
