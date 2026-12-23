import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRecord, deleteRecord, emailInvoicePdf, getAccessMe, getInvoicePdf, JsonRecord, listRecords, saveInvoicePdf } from '../../api'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { AdminDoctorViewCapsules, type AdminDoctorViewScope } from '../../components/AdminDoctorViewCapsules'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { generateAndSaveInvoicePdf, InvoiceDocument, renderInvoicePdf } from '../../components/InvoiceDocument'
import type { EnrichedInvoice, InvoiceClinic } from '../../components/InvoiceDocument'
import { Toast, type ToastTone } from '../../components/Toast'
import { errorMessage, formatDay, formatWhen, money, text, todayInput } from '../../format'
import { lookupKind, lookupLabel } from '../../lookups'
import '../../styles/pages/invoice-queue.css'

type BillTab = 'all' | 'pending' | 'paid'
type PaymentMethod = 1 | 2 | 3 | 4 | 5 | 6 | 7
type InvoiceAction = 'view' | 'download' | 'send' | 'collect' | 'delete'
type ExtraCharge = { id: number; name: string; quantity: number; rate: number }
type InvoiceScreenRole = 'admin' | 'receptionist' | 'doctor'

const paymentMethods: { value: PaymentMethod; label: string }[] = [
  { value: 1, label: 'Cash' },
  { value: 2, label: 'Card' },
  { value: 3, label: 'Bank' },
  { value: 4, label: 'UPI' },
  { value: 5, label: 'Cheque' },
  { value: 6, label: 'Insurance' },
  { value: 7, label: 'Other' },
]

function id(value: unknown) {
  return value == null ? '' : String(value)
}

function numeric(value: unknown) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function invoiceIsVoid(row: JsonRecord) {
  return lookupKind('invoice.status', row.status) === 'void' || Number(row.status) === 6
}

function invoiceIsPaid(row: JsonRecord) {
  return Number(row.status) === 4 || (numeric(row.totalAmount) > 0 && numeric(row.balanceDue) <= 0)
}

function invoiceStatus(row: JsonRecord) {
  return lookupLabel('invoice.status', row.status)
    || ({ 1: 'Draft', 2: 'Issued', 3: 'Partial', 4: 'Paid', 5: 'Overdue', 6: 'Void' }[Number(row.status)] ?? text(row.status, 'Unknown'))
}

function invoiceStatusTone(row: JsonRecord) {
  const status = invoiceStatus(row).trim().toLowerCase()
  const kind = lookupKind('invoice.status', row.status)
  if (invoiceIsVoid(row) || kind === 'void' || status === 'void') return 'invoice-status-void'
  if (kind === 'overdue' || Number(row.status) === 5 || status.includes('overdue')) return 'invoice-status-overdue'
  if (invoiceIsPaid(row) || kind === 'paid' || status === 'paid') return 'invoice-status-paid'
  if (Number(row.status) === 3 || status.includes('partial')) return 'invoice-status-partial'
  if (Number(row.status) === 2 || status.includes('issued')) return 'invoice-status-issued'
  if (Number(row.status) === 1 || status.includes('draft')) return 'invoice-status-draft'
  return 'invoice-status-unknown'
}

function patientEmailLabel(invoice: EnrichedInvoice) {
  return invoice.patientEmail ? 'Send invoice by email' : 'No patient email available'
}

function ActionIcon({ action }: { action: InvoiceAction }) {
  const paths: Record<InvoiceAction, ReactNode> = {
    view: <><path d="M2 10s2.8-5 8-5 8 5 8 5-2.8 5-8 5-8-5-8-5Z" /><circle cx="10" cy="10" r="2" /></>,
    download: <><path d="M10 2v10m0 0 3.5-3.5M10 12 6.5 8.5M3 14v3h14v-3" /></>,
    send: <><path d="m2 3 16 7-16 7 3-7-3-7Z" /><path d="M5 10h8" /></>,
    collect: <><rect x="2" y="4" width="16" height="12" rx="2" /><path d="M2 8h16m-12 4h3" /></>,
    delete: <><path d="M3 5h14m-9 0V3h4v2m3 0-1 12H6L5 5m3 3v6m4-6v6" /></>,
  }
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[action]}</svg>
}

export function InvoicesScreen({
  role = 'admin',
  adminDoctorMode = false,
}: {
  role?: InvoiceScreenRole
  adminDoctorMode?: boolean
}) {
  const [invoices, setInvoices] = useState<JsonRecord[]>([])
  const [invoiceLines, setInvoiceLines] = useState<JsonRecord[]>([])
  const [patients, setPatients] = useState<JsonRecord[]>([])
  const [doctors, setDoctors] = useState<JsonRecord[]>([])
  const [departments, setDepartments] = useState<JsonRecord[]>([])
  const [appointments, setAppointments] = useState<JsonRecord[]>([])
  const [testOrders, setTestOrders] = useState<JsonRecord[]>([])
  const [tenants, setTenants] = useState<JsonRecord[]>([])
  const [branches, setBranches] = useState<JsonRecord[]>([])
  const [linkedDoctorId, setLinkedDoctorId] = useState<number | null>(null)
  const [adminDoctorScope, setAdminDoctorScope] = useState<AdminDoctorViewScope>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const [emailingInvoiceId, setEmailingInvoiceId] = useState('')
  const [date, setDate] = useState('')
  const [appliedDate, setAppliedDate] = useState('')
  const [tab, setTab] = useState<BillTab>('all')
  const [billInvoice, setBillInvoice] = useState<EnrichedInvoice | null>(null)
  const [viewInvoice, setViewInvoice] = useState<EnrichedInvoice | null>(null)
  const [extraCharges, setExtraCharges] = useState<ExtraCharge[]>([])
  const [pendingChargeRemoval, setPendingChargeRemoval] = useState<ExtraCharge | null>(null)
  const [chargeName, setChargeName] = useState('')
  const [chargeQuantity, setChargeQuantity] = useState('1')
  const [chargeRate, setChargeRate] = useState('')
  const [applyGst, setApplyGst] = useState(false)
  const [gstRate, setGstRate] = useState('18')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(1)
  const [paymentNotes, setPaymentNotes] = useState('')
  const [collecting, setCollecting] = useState(false)
  const [modalError, setModalError] = useState('')
  const [deletingId, setDeletingId] = useState('')
  const [invoicePendingDelete, setInvoicePendingDelete] = useState<EnrichedInvoice | null>(null)
  const toastId = useRef(0)

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: ++toastId.current, message, tone })
  }

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [invoiceRows, lineRows, patientRows, doctorRows, departmentRows, appointmentRows, orderRows, tenantRows, branchRows, me] = await Promise.all([
        listRecords('/api/Invoices'),
        listRecords('/api/InvoiceLines'),
        listRecords('/api/Patients'),
        listRecords('/api/Doctors'),
        listRecords('/api/Departments'),
        listRecords('/api/Appointments'),
        listRecords('/api/TestOrders'),
        listRecords('/api/Tenants'),
        listRecords('/api/Branches'),
        adminDoctorMode ? getAccessMe() : Promise.resolve(null),
      ])
      setInvoices(invoiceRows.filter((row) => row.isDeleted !== true))
      setInvoiceLines(lineRows)
      setPatients(patientRows.filter((row) => row.isDeleted !== true))
      setDoctors(doctorRows.filter((row) => row.isDeleted !== true))
      setDepartments(departmentRows.filter((row) => row.isDeleted !== true))
      setAppointments(appointmentRows.filter((row) => row.isDeleted !== true))
      setTestOrders(orderRows.filter((row) => row.isDeleted !== true))
      setTenants(tenantRows.filter((row) => row.isDeleted !== true))
      setBranches(branchRows.filter((row) => row.isDeleted !== true))
      setLinkedDoctorId(me?.doctorId ?? null)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const clinic = useMemo((): InvoiceClinic => {
    const tenant = tenants[0]
    const activeBranches = branches.filter((branch) => branch.isActive !== false)
    const branch = activeBranches.find((item) => item.isMainBranch === true) ?? activeBranches[0]
    const address = [
      text(branch?.addressLine1, ''),
      text(branch?.addressLine2, ''),
      text(branch?.city, ''),
      text(branch?.state, ''),
      text(branch?.postalCode, ''),
      text(branch?.country, text(tenant?.country, '')),
    ].filter(Boolean).join(', ')
    const contact = [
      text(branch?.phone, text(tenant?.contactPhone, '')),
      text(branch?.email, text(tenant?.contactEmail, '')),
    ].filter(Boolean).join(' · ')
    const registrations = [
      text(tenant?.registrationNumber, '') && `Registration: ${text(tenant?.registrationNumber, '')}`,
      text(tenant?.accreditationNumber, '') && `Accreditation: ${text(tenant?.accreditationNumber, '')}`,
    ].filter(Boolean).join(' · ')
    return {
      name: text(tenant?.name, ''),
      logoUrl: text(tenant?.logoUrl, ''),
      branchName: text(branch?.name, ''),
      address,
      contact,
      registrations,
    }
  }, [tenants, branches])

  const enrichedInvoices = useMemo(() => {
    const patientsById = new Map(patients.map((row) => [id(row.patientId), row]))
    const doctorsById = new Map(doctors.map((row) => [id(row.doctorId), row]))
    const departmentsById = new Map(departments.map((row) => [id(row.departmentId), row]))
    const appointmentsById = new Map(appointments.map((row) => [id(row.appointmentId), row]))
    const ordersById = new Map(testOrders.map((row) => [id(row.testOrderId), row]))
    const linesByInvoiceId = new Map<string, JsonRecord[]>()
    for (const line of invoiceLines) {
      const invoiceId = id(line.invoiceId)
      const current = linesByInvoiceId.get(invoiceId) ?? []
      current.push(line)
      linesByInvoiceId.set(invoiceId, current)
    }
    return invoices.map((row): EnrichedInvoice => {
      const patient = patientsById.get(id(row.patientId))
      const order = ordersById.get(id(row.testOrderId))
      const appointment = appointmentsById.get(id(row.appointmentId ?? order?.appointmentId))
      const doctor = doctorsById.get(id(appointment?.doctorId))
      const department = departmentsById.get(id(doctor?.departmentId))
      const patientDisplay = text(patient?.displayName, '')
      const patientName = patientDisplay && patientDisplay !== '—'
        ? patientDisplay
        : [patient?.firstName, patient?.lastName].filter(Boolean).join(' ').trim()
      return {
        row,
        lines: linesByInvoiceId.get(id(row.invoiceId)) ?? [],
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
    })
  }, [invoices, invoiceLines, patients, doctors, departments, appointments, testOrders])

  const scopedInvoices = useMemo(() => {
    if (!adminDoctorMode || adminDoctorScope !== 'mine') return enrichedInvoices
    return enrichedInvoices.filter(({ row }) => {
      if (linkedDoctorId == null) return false
      const order = testOrders.find((item) => id(item.testOrderId) === id(row.testOrderId))
      const appointmentId = row.appointmentId ?? order?.appointmentId
      const appointment = appointments.find((item) => id(item.appointmentId) === id(appointmentId))
      return Number(appointment?.doctorId) === linkedDoctorId
    })
  }, [adminDoctorMode, adminDoctorScope, appointments, enrichedInvoices, linkedDoctorId, testOrders])

  const activeBills = scopedInvoices.filter(({ row }) => !invoiceIsVoid(row))
  const pendingBills = activeBills.filter(({ row }) => !invoiceIsPaid(row))
  const paidBills = activeBills.filter(({ row }) => invoiceIsPaid(row))
  const totalPendingAmount = pendingBills.reduce((sum, { row }) => sum + numeric(row.balanceDue), 0)
  const totalCollected = activeBills.reduce((sum, { row }) => sum + numeric(row.amountPaid), 0)

  const displayedBills = useMemo(() => {
    const source = tab === 'pending' ? pendingBills : tab === 'paid' ? paidBills : activeBills
    return source.filter(({ row, appointmentDate }) => !appliedDate || String(appointmentDate ?? row.issueDate ?? '').slice(0, 10) === appliedDate)
  }, [activeBills, pendingBills, paidBills, tab, appliedDate])

  const chargeAmount = extraCharges.reduce((sum, charge) => sum + charge.quantity * charge.rate, 0)
  const baseAmount = billInvoice ? Math.max(0, numeric(billInvoice.row.balanceDue)) : 0
  const gstAmount = applyGst ? Math.round((baseAmount + chargeAmount) * Math.max(0, numeric(gstRate))) / 100 : 0
  const payableAmount = Math.round((baseAmount + chargeAmount + gstAmount) * 100) / 100

  function openCollection(invoice: EnrichedInvoice) {
    setBillInvoice(invoice)
    setExtraCharges([])
    setChargeName('')
    setChargeQuantity('1')
    setChargeRate('')
    setApplyGst(false)
    setGstRate('18')
    setPaymentMethod(1)
    setPaymentNotes('')
    setModalError('')
  }

  async function collectBill() {
    if (!billInvoice) return
    const rate = numeric(gstRate)
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      setModalError('Enter a GST rate between 0 and 100%.')
      return
    }
    if (payableAmount <= 0) {
      setModalError('There is no outstanding amount to collect.')
      return
    }
    setCollecting(true)
    setModalError('')
    try {
      await createRecord(`/api/Invoices/${id(billInvoice.row.invoiceId)}/collect`, {
        extraCharges: extraCharges.map(({ name, quantity, rate }) => ({ name, quantity, rate })),
        applyGst,
        gstRate: rate,
        method: paymentMethod,
        notes: paymentNotes.trim() || null,
      })
      const invoiceId = Number(billInvoice.row.invoiceId)
      setBillInvoice(null)
      await load()
      try {
        await generateAndSaveInvoicePdf(invoiceId, true)
      } catch (pdfError) {
        setError(`Payment was collected, but the invoice PDF could not be updated: ${errorMessage(pdfError)}`)
      }
    } catch (cause) {
      setModalError(errorMessage(cause))
    } finally {
      setCollecting(false)
    }
  }

  async function downloadInvoice(invoice: EnrichedInvoice) {
    const { row } = invoice
    const invoiceId = numeric(row.invoiceId)
    try {
      if (!Number.isSafeInteger(invoiceId) || invoiceId <= 0) throw new Error('The invoice ID is invalid.')
      let pdf = await getInvoicePdf(invoiceId)
      if (!pdf.size) {
        if (typeof row.rowVersion !== 'string') throw new Error('The invoice version could not be found.')
        pdf = await renderInvoicePdf(invoice, clinic)
        await saveInvoicePdf(invoiceId, pdf, row.rowVersion)
        pdf = await getInvoicePdf(invoiceId)
        if (pdf.size === 0) throw new Error('The saved invoice PDF could not be retrieved.')
      }

      const url = URL.createObjectURL(pdf)
      const link = document.createElement('a')
      link.href = url
      link.download = `${text(row.invoiceNumber, `invoice-${id(row.invoiceId)}`).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setError(`Could not generate the invoice PDF: ${errorMessage(cause)}`)
    }
  }

  function deleteInvoice(invoice: EnrichedInvoice) {
    setInvoicePendingDelete(invoice)
  }

  async function confirmDeleteInvoice() {
    if (!invoicePendingDelete) return
    const invoice = invoicePendingDelete
    const invoiceId = id(invoice.row.invoiceId)
    setDeletingId(invoiceId)
    setError('')
    try {
      await deleteRecord(`/api/Invoices/${invoiceId}`)
      await load()
      setInvoicePendingDelete(null)
    } catch (cause) {
      setError(errorMessage(cause))
      setInvoicePendingDelete(null)
    } finally {
      setDeletingId('')
    }
  }

  async function sendInvoice(invoice: EnrichedInvoice) {
    if (!invoice.patientEmail) return
    const invoiceId = numeric(invoice.row.invoiceId)
    if (!Number.isSafeInteger(invoiceId) || invoiceId <= 0) {
      setError('The invoice ID is invalid.')
      return
    }

    setEmailingInvoiceId(String(invoiceId))
    setError('')
    setToast(null)
    try {
      let pdf = await getInvoicePdf(invoiceId)
      if (pdf.size === 0) {
        if (typeof invoice.row.rowVersion !== 'string') throw new Error('The invoice version could not be found.')
        pdf = await renderInvoicePdf(invoice, clinic)
        await saveInvoicePdf(invoiceId, pdf, invoice.row.rowVersion)
      }
      await emailInvoicePdf(invoiceId)
      showToast(`Invoice ${text(invoice.row.invoiceNumber, `#${invoiceId}`)} was emailed to ${invoice.patientEmail}.`)
    } catch (cause) {
      showToast(`Could not send invoice email: ${errorMessage(cause)}`, 'error')
    } finally {
      setEmailingInvoiceId('')
    }
  }

  const invoiceColumns = useMemo<DataColumn<EnrichedInvoice>[]>(() => {
    const action = (name: InvoiceAction, label: string, handler: () => void, disabled = false, busy = false) => (
      <button type="button" className={`invoice-row-action ${name}${busy ? ' is-sending' : ''}`} aria-label={label} aria-busy={busy} title={label} onClick={handler} disabled={disabled}>
        {busy ? <span className="invoice-send-spinner" aria-hidden="true" /> : <ActionIcon action={name} />}
      </button>
    )

    return [
      {
        key: 'patient',
        header: 'Patient',
        value: (invoice) => invoice.patient,
        searchValue: (invoice) => [invoice.patient, invoice.patientNumber, invoice.patientPhone, invoice.row.invoiceNumber, invoice.row.notes].join(' '),
        sortValue: (invoice) => invoice.patient,
        render: (invoice) => (
          <div className="invoice-row-patient">
            <strong>{invoice.patient}</strong>
            <span>{invoice.patientNumber}{invoice.patientPhone ? ` · ${invoice.patientPhone}` : ''}</span>
          </div>
        ),
      },
      {
        key: 'appointmentNumber',
        header: 'Appointment No.',
        value: (invoice) => invoice.appointmentNumber,
        searchValue: (invoice) => invoice.appointmentNumber,
        sortValue: (invoice) => invoice.appointmentNumber,
      },
      { key: 'doctor', header: 'Doctor', value: (invoice) => invoice.doctor, render: (invoice) => <span className="invoice-row-doctor">{invoice.doctor}</span> },
      {
        key: 'date',
        header: 'Date & Time',
        value: (invoice) => invoice.appointmentDate ? formatWhen(invoice.appointmentDate) : formatDay(invoice.row.issueDate),
        render: (invoice) => <span className="invoice-row-date">{invoice.appointmentDate ? formatWhen(invoice.appointmentDate) : formatDay(invoice.row.issueDate)}</span>,
        sortValue: (invoice) => {
          const dateValue = invoice.appointmentDate ?? invoice.row.issueDate
          const timestamp = new Date(String(dateValue ?? '')).getTime()
          return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : ''
        },
      },
      {
        key: 'subtotal',
        header: 'Subtotal',
        align: 'right',
        value: (invoice) => money(invoice.row.subtotal, text(invoice.row.currencyCode, '')),
        sortValue: (invoice) => String(numeric(invoice.row.subtotal)),
        render: (invoice) => <strong className="invoice-row-fee">{money(invoice.row.subtotal, text(invoice.row.currencyCode, ''))}</strong>,
      },
      {
        key: 'gst',
        header: 'GST',
        align: 'right',
        value: (invoice) => numeric(invoice.row.taxAmount) > 0
          ? money(invoice.row.taxAmount, text(invoice.row.currencyCode, ''))
          : '—',
        sortValue: (invoice) => String(numeric(invoice.row.taxAmount)),
        render: (invoice) => numeric(invoice.row.taxAmount) > 0
          ? <strong className="invoice-row-fee">{money(invoice.row.taxAmount, text(invoice.row.currencyCode, ''))}</strong>
          : <span>—</span>,
      },
      {
        key: 'total',
        header: 'Total',
        align: 'right',
        value: (invoice) => money(invoice.row.totalAmount, text(invoice.row.currencyCode, '')),
        sortValue: (invoice) => String(numeric(invoice.row.totalAmount)),
        render: (invoice) => <strong className="invoice-row-total">{money(invoice.row.totalAmount, text(invoice.row.currencyCode, ''))}</strong>,
      },
      {
        key: 'status',
        header: 'Bill Status',
        value: (invoice) => invoiceStatus(invoice.row),
        sortValue: (invoice) => String(invoiceIsPaid(invoice.row) ? 0 : numeric(invoice.row.status) || 99).padStart(2, '0'),
        render: (invoice) => <span className={`invoice-status pill ${invoiceStatusTone(invoice.row)}`}>{invoiceStatus(invoice.row)}</span>,
      },
      {
        key: 'actions',
        header: '',
        align: 'right',
        value: () => '',
        sortable: false,
        hideable: false,
        exportable: false,
        render: (invoice) => {
          const invoiceId = id(invoice.row.invoiceId)
          const emailing = emailingInvoiceId === invoiceId
          const billable = !invoiceIsPaid(invoice.row) && !invoiceIsVoid(invoice.row)
          return (
            <div className="invoice-row-actions">
              {action('view', 'View invoice', () => setViewInvoice(invoice))}
              {action('download', 'Download invoice PDF', () => void downloadInvoice(invoice))}
              {role !== 'doctor' && (
                <>
                  {action('send', emailing ? 'Sending invoice PDF' : patientEmailLabel(invoice), () => void sendInvoice(invoice), !invoice.patientEmail || emailing, emailing)}
                  {action('collect', billable ? 'Collect payment' : 'No balance due', () => openCollection(invoice), !billable)}
                  {action('delete', deletingId === invoiceId ? 'Deleting invoice' : 'Delete invoice', () => void deleteInvoice(invoice), deletingId === invoiceId)}
                </>
              )}
            </div>
          )
        },
      },
    ]
  }, [deletingId, deleteInvoice, downloadInvoice, emailingInvoiceId, openCollection, role, sendInvoice])

  const metrics = [
    { label: 'Total in Queue', value: loading ? '…' : String(activeBills.length), icon: '▤', tone: 'teal' },
    { label: 'Pending Bills', value: loading ? '…' : String(pendingBills.length), icon: '◷', tone: 'slate' },
    { label: 'Pending Amount', value: loading ? '…' : money(totalPendingAmount), icon: '₹', tone: 'orange' },
    { label: 'Total Collected', value: loading ? '…' : money(totalCollected), icon: '✓', tone: 'green' },
  ]

  return (
    <div className="invoice-queue-page">
      {invoicePendingDelete && (
        <ConfirmDialog
          title="Delete this invoice?"
          description={`Invoice ${text(invoicePendingDelete.row.invoiceNumber, `#${id(invoicePendingDelete.row.invoiceId)}`)} will be permanently deleted. This action cannot be undone.`}
          confirmLabel="Delete invoice"
          busy={deletingId === id(invoicePendingDelete.row.invoiceId)}
          busyLabel="Deleting invoice…"
          onCancel={() => setInvoicePendingDelete(null)}
          onConfirm={() => void confirmDeleteInvoice()}
        />
      )}
      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      <header className="invoice-queue-header">
        <div>
          <h2>{adminDoctorMode && adminDoctorScope === 'mine' ? 'My Invoices' : role === 'doctor' ? 'My Invoices' : role === 'receptionist' ? 'Reception Billing' : 'Billing Queue'}</h2>
          <p><span className="invoice-live-dot" />{(adminDoctorMode && adminDoctorScope === 'mine') || role === 'doctor' ? 'Invoices for your appointments' : 'Live clinic invoices'} · {loading ? '…' : `${activeBills.length} bills (all time)`}</p>
        </div>
        <div className="invoice-queue-actions">
          <button type="button" className="invoice-queue-button" onClick={() => {
            const today = todayInput()
            setDate(today)
            setAppliedDate(today)
          }}>Today</button>
          <button type="button" className="invoice-queue-button" onClick={() => void load()} disabled={loading}>{loading ? <LoadingIndicator label="Refreshing invoices" compact /> : 'Refresh'}</button>
        </div>
      </header>
      {adminDoctorMode && (
        <AdminDoctorViewCapsules
          area="invoices"
          value={adminDoctorScope}
          onChange={setAdminDoctorScope}
        />
      )}
      {adminDoctorMode && adminDoctorScope === 'mine' && linkedDoctorId == null && !loading && (
        <div className="alert error page-alert" role="alert">Link this account to a doctor profile to view your invoices.</div>
      )}

      <section className="invoice-queue-metrics" aria-label="Billing summary">
        {metrics.map((metric) => (
          <article className={`invoice-queue-metric ${metric.tone}`} key={metric.label}>
            <span className="invoice-queue-metric-icon" aria-hidden="true">{metric.icon}</span>
            <div><strong>{metric.value}</strong><span>{metric.label}</span></div>
          </article>
        ))}
      </section>

      <div className="invoice-queue-tabs" role="tablist" aria-label="Filter invoices by payment status">
        {([
          ['all', 'All Bills', activeBills.length],
          ['pending', 'Pending', pendingBills.length],
          ['paid', 'Paid', paidBills.length],
        ] as const).map(([key, label, count]) => (
          <button
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'active' : ''}
            data-bill-tab={key}
            key={key}
            onClick={() => setTab(key)}
          >
            {label}<span>{count}</span>
          </button>
        ))}
      </div>

      <section className="invoice-queue-filters" aria-label="Filter invoices by date">
        <label className="invoice-date-filter">
          <span className="sr-only">Appointment or issue date</span>
          <span className="invoice-date-icon" aria-hidden="true">▦</span>
          <span className="invoice-date-label">View date</span>
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
        <button type="button" className="invoice-date-apply-button" aria-label="View invoices by selected date" onClick={() => setAppliedDate(date)}>View</button>
        <button
          type="button"
          className="invoice-date-clear-button"
          onClick={() => {
            setDate('')
            setAppliedDate('')
          }}
          disabled={!date && !appliedDate}
        >
          Clear date
        </button>
        {appliedDate && <span className="invoice-date-active">Showing {formatDay(appliedDate)}</span>}
      </section>

      <section className="invoice-queue-list" aria-label="Invoices">
        {error && invoices.length === 0 && !loading ? (
          <div className="invoice-queue-empty">
            <strong>Could not load bills</strong>
            <p>Refresh the queue to try again.</p>
          </div>
        ) : (
          <DataTable
            rows={displayedBills}
            columns={invoiceColumns}
            rowKey={(invoice) => id(invoice.row.invoiceId)}
            loading={loading}
            emptyTitle={activeBills.length === 0 ? 'No invoices found' : 'No invoices match these filters'}
            emptyCopy={activeBills.length === 0 ? role === 'doctor' ? 'Invoices for your completed appointments will appear here.' : 'Invoices recorded in the clinic database will appear here.' : 'Try adjusting your filters.'}
            initialSortKey="status"
            initialSortDirection="asc"
            exportFileName={`invoice-queue-${todayInput()}.csv`}
            pageResetKey={`${tab}:${appliedDate}`}
          />
        )}
      </section>

      {billInvoice && (
        <div className="invoice-dialog-backdrop" role="presentation">
          <section className="invoice-bill-dialog" role="dialog" aria-modal="true" aria-labelledby="invoice-bill-title">
            <header className="invoice-dialog-header">
              <span className="invoice-dialog-mark" aria-hidden="true">▤</span>
              <div><h2 id="invoice-bill-title">Collect &amp; Generate Bill</h2><span>{text(billInvoice.row.invoiceNumber, `Invoice #${id(billInvoice.row.invoiceId)}`)}</span></div>
              <button type="button" className="invoice-dialog-close" aria-label="Close dialog" disabled={collecting} onClick={() => setBillInvoice(null)}>×</button>
            </header>
            <div className="invoice-dialog-body">
              <div className="invoice-bill-patient">
                <span className="invoice-bill-avatar">{billInvoice.patient.slice(0, 1).toUpperCase()}</span>
                <div><strong>{billInvoice.patient}</strong><span>{billInvoice.patientNumber}{billInvoice.patientPhone ? ` · ${billInvoice.patientPhone}` : ''}</span></div>
                <span className="invoice-bill-doctor">♧ {billInvoice.doctor}</span>
              </div>
              <div className="invoice-bill-columns">
                <div className="invoice-bill-charges">
                  <h3>▧ &nbsp; CHARGES SUMMARY</h3>
                  <div className="invoice-charge-table">
                    <div className="invoice-charge-head"><span>#</span><span>Description</span><span>Qty</span><span>Rate</span><span>Amount</span><span aria-hidden="true" /></div>
                  {billInvoice.lines.length === 0
                    ? <div className="invoice-charge-row"><span>—</span><span><strong>No invoice line items recorded</strong></span><span>—</span><span>—</span><strong>—</strong></div>
                    : billInvoice.lines.map((line, index) => (
                      <div className="invoice-charge-row" key={id(line.invoiceLineId)}>
                        <span>{index + 1}</span>
                        <span><strong>{text(line.description, '—')}</strong>{numeric(line.taxRate) > 0 && <small>Tax {text(line.taxRate)}%</small>}</span>
                        <span>{text(line.quantity)}</span>
                        <span>{money(line.unitPrice, text(billInvoice.row.currencyCode, ''))}</span>
                        <strong>{money(line.lineTotal, text(billInvoice.row.currencyCode, ''))}</strong>
                      </div>
                    ))}
                  {extraCharges.map((charge, index) => <div className="invoice-charge-row" key={charge.id}><span>{billInvoice.lines.length + index + 1}</span><span><strong>{charge.name}</strong></span><span>{charge.quantity}</span><span>{money(charge.rate, text(billInvoice.row.currencyCode, ''))}</span><strong>{money(charge.quantity * charge.rate, text(billInvoice.row.currencyCode, ''))}</strong><button type="button" className="invoice-charge-remove" aria-label={`Remove ${charge.name}`} onClick={() => setPendingChargeRemoval(charge)}>×</button></div>)}
                  </div>
                  <div className="invoice-extra-charge">
                    <strong>＋ &nbsp; ADD EXTRA CHARGE</strong>
                    <div>
                      <input value={chargeName} maxLength={500} onChange={(event) => setChargeName(event.target.value)} placeholder="Charge name (e.g. Dressing)" aria-label="Extra charge name" />
                      <input type="number" min="0" step="1" value={chargeQuantity} onChange={(event) => setChargeQuantity(event.target.value)} aria-label="Extra charge quantity" />
                      <input type="number" min="0" step="0.01" value={chargeRate} onChange={(event) => setChargeRate(event.target.value)} placeholder="₹ Rate" aria-label="Extra charge rate" />
                      <button type="button" onClick={() => {
                        if (!chargeName.trim()) {
                          setModalError('Enter a name for the extra charge.')
                          return
                        }
                        if (numeric(chargeQuantity) <= 0 || numeric(chargeRate) <= 0) {
                          setModalError('Quantity and rate must be greater than zero.')
                          return
                        }
                        setExtraCharges((current) => [...current, { id: Date.now(), name: chargeName.trim(), quantity: numeric(chargeQuantity), rate: numeric(chargeRate) }])
                        setChargeName('')
                        setChargeQuantity('1')
                        setChargeRate('')
                        setModalError('')
                      }}>＋ Add</button>
                    </div>
                  </div>
                  <div className="invoice-gst-section">
                    <h3>% &nbsp; TAX &amp; GST</h3>
                    <label className="invoice-gst-toggle"><input type="checkbox" checked={applyGst} onChange={(event) => setApplyGst(event.target.checked)} /><span />Apply GST</label>
                    {applyGst && <label className="invoice-gst-rate">GST rate (%)<input type="number" min="0" max="100" step="0.01" value={gstRate} onChange={(event) => setGstRate(event.target.value)} aria-label="GST rate percentage" /></label>}
                  </div>
                </div>
                <aside className="invoice-bill-payment">
                  <div className="invoice-bill-total-card">
                    <div><span>Outstanding Balance</span><span>{money(baseAmount, text(billInvoice.row.currencyCode, ''))}</span></div>
                    {chargeAmount > 0 && <div><span>Extra Charges</span><span>{money(chargeAmount, text(billInvoice.row.currencyCode, ''))}</span></div>}
                    {applyGst && <div><span>GST ({numeric(gstRate)}%)</span><span>{money(gstAmount, text(billInvoice.row.currencyCode, ''))}</span></div>}
                    <div className="invoice-total-payable"><span>Total Payable</span><strong>{money(payableAmount, text(billInvoice.row.currencyCode, ''))}</strong></div>
                  </div>
                  <h3>₹ &nbsp; PAYMENT</h3>
                  <div className="invoice-payment-methods" role="group" aria-label="Payment method">
                    {paymentMethods.map((method) => <button type="button" key={method.value} className={paymentMethod === method.value ? 'active' : ''} aria-pressed={paymentMethod === method.value} onClick={() => setPaymentMethod(method.value)}>{method.label}</button>)}
                  </div>
                  <label className="invoice-payment-notes">NOTES (OPTIONAL)<textarea value={paymentNotes} onChange={(event) => setPaymentNotes(event.target.value)} placeholder="Any remarks..." maxLength={500} /></label>
                </aside>
              </div>
              {modalError && <p className="invoice-dialog-error" role="alert">{modalError}</p>}
            </div>
            <footer className="invoice-dialog-footer">
              <button type="button" className="invoice-dialog-cancel" disabled={collecting} onClick={() => setBillInvoice(null)}>Cancel</button>
              <button type="button" className="invoice-dialog-submit" disabled={collecting || payableAmount <= 0} onClick={() => void collectBill()}>{collecting ? 'Collecting…' : '›  Collect & Generate Bill'}</button>
            </footer>
          </section>
        </div>
      )}

      {viewInvoice && (
        <div className="invoice-dialog-backdrop" role="presentation">
          <section className="invoice-view-dialog" role="dialog" aria-modal="true" aria-labelledby="invoice-view-title">
            <header className="invoice-dialog-header">
              <span className="invoice-dialog-mark" aria-hidden="true">▤</span>
              <div><h2 id="invoice-view-title">Invoice preview</h2><span>{text(viewInvoice.row.invoiceNumber, `Invoice #${id(viewInvoice.row.invoiceId)}`)}</span></div>
              <button type="button" className="invoice-dialog-close" aria-label="Close dialog" onClick={() => setViewInvoice(null)}>×</button>
            </header>
            <div className="invoice-view-body"><InvoiceDocument invoice={viewInvoice} clinic={clinic} className="invoice-document-preview" /></div>
            <footer className="invoice-dialog-footer">
              <button type="button" className="invoice-dialog-cancel" onClick={() => setViewInvoice(null)}>Close</button>
              <button type="button" className="invoice-dialog-submit" onClick={() => void downloadInvoice(viewInvoice)}>Download PDF</button>
            </footer>
          </section>
        </div>
      )}

      {pendingChargeRemoval && (
        <ConfirmDialog
          title="Remove this extra charge?"
          description={`${pendingChargeRemoval.name} will be removed from this bill.`}
          confirmLabel="Remove charge"
          onCancel={() => setPendingChargeRemoval(null)}
          onConfirm={() => {
            setExtraCharges((current) => current.filter((item) => item.id !== pendingChargeRemoval.id))
            setPendingChargeRemoval(null)
          }}
        />
      )}

    </div>
  )
}
