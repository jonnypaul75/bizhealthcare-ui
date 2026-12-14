import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { getInvoicePdf, listRecords, saveInvoicePdf } from '../api'
import { formatDay, formatWhen, money, text } from '../format'
import '../styles/pages/invoice-queue.css'
import type { JsonRecord } from '../api'

export type EnrichedInvoice = {
  row: JsonRecord
  lines: JsonRecord[]
  patient: string
  patientNumber: string
  patientPhone: string
  patientEmail: string
  doctor: string
  specialty: string
  department: string
  appointmentNumber: string
  appointmentDate: unknown
}

export type InvoiceClinic = {
  name: string
  logoUrl: string
  branchName: string
  address: string
  contact: string
  registrations: string
}

function id(value: unknown) {
  return value == null ? '' : String(value)
}

function numeric(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export function InvoiceDocument({
  invoice,
  clinic,
  className = '',
}: {
  invoice: EnrichedInvoice
  clinic: InvoiceClinic
  className?: string
}) {
  const { row } = invoice
  const currencyCode = text(row.currencyCode, '')
  const invoiceNumber = text(row.invoiceNumber, `Invoice #${id(row.invoiceId)}`)
  const issueDate = formatDay(row.issueDate)
  const appointmentDate = invoice.appointmentDate
    ? formatWhen(invoice.appointmentDate)
    : issueDate
  const notes = text(row.notes, '').trim()
  const discountAmount = numeric(row.discountAmount)
  const taxAmount = numeric(row.taxAmount)
  const gstRates = [...new Set(invoice.lines.map((line) => numeric(line.taxRate)).filter((rate) => rate > 0))]
  const taxableBase = Math.max(0, numeric(row.subtotal) - discountAmount)
  const inferredGstRate = taxableBase > 0
    ? Number(((taxAmount / taxableBase) * 100).toFixed(2))
    : 0
  const gstLabel = gstRates.length > 0
    ? `GST (${gstRates.map((rate) => `${rate}%`).join(', ')})`
    : inferredGstRate > 0
      ? `GST (${inferredGstRate}%)`
      : 'GST'
  const clinicInitials = clinic.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  const showClinicLogo = clinic.logoUrl.startsWith('/') || /^https:\/\//i.test(clinic.logoUrl)

  return (
    <article className={`invoice-document ${className}`.trim()}>
      <header className="invoice-document-header">
        <div className="invoice-document-brand">
          <span className="invoice-document-brand-mark" aria-hidden="true">
            {showClinicLogo ? <img src={clinic.logoUrl} alt="" /> : clinicInitials || '+'}
          </span>
          <div className="invoice-document-clinic">
            <strong>{clinic.name || 'Clinic profile information is not available'}</strong>
            {clinic.branchName && <span>{clinic.branchName}</span>}
            {clinic.address && <span>{clinic.address}</span>}
            {clinic.contact && <span>{clinic.contact}</span>}
            {clinic.registrations && <span>{clinic.registrations}</span>}
          </div>
        </div>
        <div className="invoice-document-number">
          <span>INVOICE</span>
          <strong>{invoiceNumber}</strong>
          <small>Issued {issueDate}</small>
        </div>
      </header>

      <div className="invoice-document-meta">
        <span>Appointment · {appointmentDate}</span>
      </div>

      <section className="invoice-document-parties">
        <div>
          <span className="invoice-document-label">BILLED TO</span>
          <strong>{invoice.patient}</strong>
          <span>{invoice.patientNumber}</span>
          {invoice.patientPhone && <span>{invoice.patientPhone}</span>}
        </div>
        <div>
          <span className="invoice-document-label">CARE PROVIDED BY</span>
          <strong>{invoice.doctor}</strong>
          {(invoice.specialty || invoice.department) && (
            <span>{text(invoice.specialty || invoice.department)}</span>
          )}
        </div>
      </section>

      <table className="invoice-document-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Description</th>
            <th>Qty</th>
            <th>Rate</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.length === 0 ? (
            <tr><td colSpan={5}>No invoice line items are recorded.</td></tr>
          ) : invoice.lines.map((line, index) => (
            <tr key={id(line.invoiceLineId)}>
              <td>{index + 1}</td>
              <td>{text(line.description, '—')}</td>
              <td>{text(line.quantity)}</td>
              <td>{money(line.unitPrice, currencyCode)}</td>
              <td>{money(line.lineTotal, currencyCode)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="invoice-document-totals">
        <div><span>Subtotal</span><strong>{money(row.subtotal, currencyCode)}</strong></div>
        {taxAmount > 0 && <div><span>{gstLabel}</span><strong>{money(taxAmount, currencyCode)}</strong></div>}
        {discountAmount > 0 && <div><span>Discount</span><strong>{money(discountAmount, currencyCode)}</strong></div>}
        <div className="invoice-document-grand-total"><span>Total</span><strong>{money(row.totalAmount, currencyCode)}</strong></div>
        <div><span>Amount paid</span><strong>{money(row.amountPaid, currencyCode)}</strong></div>
        <div className="invoice-document-balance"><span>Balance due</span><strong>{money(row.balanceDue, currencyCode)}</strong></div>
      </section>

      {notes && <p className="invoice-document-notes"><strong>Notes</strong>{notes}</p>}
      <footer className="invoice-document-footer">
        <strong>Thank you for choosing {clinic.name || 'our clinic'}.</strong>
        <span>This is a computer-generated invoice and does not require a signature.</span>
      </footer>
    </article>
  )
}

export async function renderInvoicePdf(invoice: EnrichedInvoice, clinic: InvoiceClinic) {
  const container = document.createElement('div')
  container.className = 'invoice-pdf-source'
  container.setAttribute('aria-hidden', 'true')
  document.body.appendChild(container)
  const root = createRoot(container)

  try {
    flushSync(() => root.render(<InvoiceDocument invoice={invoice} clinic={clinic} />))
    const target = container.querySelector<HTMLElement>('.invoice-document')
    if (!target) throw new Error('The invoice is not ready to export.')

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

export async function generateAndSaveInvoicePdf(invoiceId: number, replaceExisting = false) {
  if (!Number.isSafeInteger(invoiceId) || invoiceId <= 0)
    throw new Error('The invoice ID is invalid.')

  if (!replaceExisting) {
    const existing = await getInvoicePdf(invoiceId)
    if (existing.size > 0) return existing
  }

  const invoiceRows = await listRecords('/api/Invoices')
  const row = invoiceRows.find((invoice) => id(invoice.invoiceId) === String(invoiceId))
  if (!row || row.isDeleted === true) throw new Error('The invoice could not be found.')
  if (typeof row.rowVersion !== 'string') throw new Error('The invoice version could not be found.')
  const [lineRows, patientRows, doctorRows, departmentRows, appointmentRows, orderRows, tenantRows, branchRows] =
    await Promise.all([
      listRecords('/api/InvoiceLines'),
      listRecords('/api/Patients'),
      listRecords('/api/Doctors'),
      listRecords('/api/Departments'),
      listRecords('/api/Appointments'),
      listRecords('/api/TestOrders'),
      listRecords('/api/Tenants'),
      listRecords('/api/Branches'),
    ])

  const patient = patientRows.find((item) => id(item.patientId) === id(row.patientId))
  const order = orderRows.find((item) => id(item.testOrderId) === id(row.testOrderId))
  const appointment = appointmentRows.find((item) => id(item.appointmentId) === id(row.appointmentId ?? order?.appointmentId))
  const doctor = doctorRows.find((item) => id(item.doctorId) === id(appointment?.doctorId))
  const department = departmentRows.find((item) => id(item.departmentId) === id(doctor?.departmentId))
  const patientDisplay = text(patient?.displayName, '')
  const patientName = patientDisplay && patientDisplay !== '—'
    ? patientDisplay
    : [patient?.firstName, patient?.lastName].filter(Boolean).join(' ').trim()
  const invoice: EnrichedInvoice = {
    row,
    lines: lineRows.filter((line) => id(line.invoiceId) === String(invoiceId)),
    patient: patientName || '—',
    patientNumber: text(patient?.patientNumber, '—'),
    patientPhone: text(patient?.phone, ''),
    patientEmail: text(patient?.email, ''),
    doctor: text(doctor?.name, '—'),
    specialty: text(doctor?.specialty, ''),
    department: text(department?.name, ''),
    appointmentNumber: text(appointment?.appointmentNumber, '—'),
    appointmentDate: appointment?.startAt,
  }

  const tenant = tenantRows[0]
  const activeBranches = branchRows.filter((branch) => branch.isActive !== false)
  const branch = activeBranches.find((item) => item.isMainBranch === true) ?? activeBranches[0]
  const clinic: InvoiceClinic = {
    name: text(tenant?.name, ''),
    logoUrl: text(tenant?.logoUrl, ''),
    branchName: text(branch?.name, ''),
    address: [
      text(branch?.addressLine1, ''),
      text(branch?.addressLine2, ''),
      text(branch?.city, ''),
      text(branch?.state, ''),
      text(branch?.postalCode, ''),
      text(branch?.country, text(tenant?.country, '')),
    ].filter(Boolean).join(', '),
    contact: [
      text(branch?.phone, text(tenant?.contactPhone, '')),
      text(branch?.email, text(tenant?.contactEmail, '')),
    ].filter(Boolean).join(' · '),
    registrations: [
      text(tenant?.registrationNumber, '') && `Registration: ${text(tenant?.registrationNumber, '')}`,
      text(tenant?.accreditationNumber, '') && `Accreditation: ${text(tenant?.accreditationNumber, '')}`,
    ].filter(Boolean).join(' · '),
  }

  const pdf = await renderInvoicePdf(invoice, clinic)
  await saveInvoicePdf(invoiceId, pdf, row.rowVersion, replaceExisting)
  const saved = await getInvoicePdf(invoiceId)
  if (!saved.size) throw new Error('The saved invoice PDF could not be retrieved.')
  return saved
}

export async function generateAndSaveInvoicePdfForAppointment(
  appointmentId: number,
  replaceExisting = false,
) {
  if (!Number.isSafeInteger(appointmentId) || appointmentId <= 0)
    throw new Error('The appointment ID is invalid.')
  const invoices = await listRecords('/api/Invoices')
  const invoice = invoices.find((item) =>
    Number(item.appointmentId) === appointmentId && item.isDeleted !== true)
  if (!invoice) throw new Error('The completed appointment invoice could not be found.')
  return generateAndSaveInvoicePdf(Number(invoice.invoiceId), replaceExisting)
}
