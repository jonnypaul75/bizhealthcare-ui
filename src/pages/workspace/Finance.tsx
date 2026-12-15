import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { createRecord, deleteRecord, getAccessMe, getSessionProfile, JsonRecord, listRecords, updateRecord } from '../../api'
import { ActionIcon } from '../../components/ActionIcon'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { errorMessage, formatDay, money, text, todayInput } from '../../format'
import { lookupChoices, lookupDefault, lookupKind, lookupLabel } from '../../lookups'
import '../../styles/pages/finance.css'

type FinanceTab = 'expenses' | 'revenue'
type ExpenseForm = {
  expenseDate: string
  title: string
  category: string
  amount: string
  currencyCode: string
  type: string
  remarks: string
  department: string
}

function defaultCurrencyCode() {
  return lookupDefault('billing.currency') || 'INR'
}

function emptyExpenseForm(): ExpenseForm {
  return {
    expenseDate: todayInput(),
    title: '',
    category: lookupDefault('expense.category'),
    amount: '0',
    currencyCode: defaultCurrencyCode(),
    type: '1',
    remarks: '',
    department: 'Hospital Administration',
  }
}

function numeric(value: unknown) {
  const result = Number(value)
  return Number.isFinite(result) ? result : 0
}

function isRefund(row: JsonRecord) {
  return row.isRefund === true || row.isRefund === 'true'
}

function isExpensePurchase(row: JsonRecord) {
  return Number(row.type) === 2 || String(row.type).toLowerCase() === 'purchase'
}

function typeLabel(value: unknown) {
  return Number(value) === 2 || String(value).toLowerCase() === 'purchase' ? 'Purchase' : 'Expense'
}

function monthOf(value: unknown) {
  return String(value ?? '').slice(0, 7)
}

function totalsByCurrency(rows: JsonRecord[], amountOf: (row: JsonRecord) => number) {
  const totals = new Map<string, number>()
  for (const row of rows) {
    const amount = amountOf(row)
    if (!Number.isFinite(amount)) continue
    const currency = text(row.currencyCode, defaultCurrencyCode())
    totals.set(currency, (totals.get(currency) ?? 0) + amount)
  }
  return totals
}

function displayTotals(totals: Map<string, number>) {
  if (totals.size === 0) return money(0, defaultCurrencyCode())
  return Array.from(totals, ([currency, amount]) => money(amount, currency)).join(' · ')
}

function amountSort(row: JsonRecord, field: string) {
  return String(numeric(row[field]))
}

function expenseFormFromRow(row: JsonRecord): ExpenseForm {
  const rawCategory = text(row.category, '')
  const category = lookupChoices('expense.category').find((choice) =>
    choice.value.toLowerCase() === rawCategory.toLowerCase()
      || choice.label.toLowerCase() === rawCategory.toLowerCase(),
  )?.value ?? rawCategory
  return {
    expenseDate: String(row.expenseDate ?? '').slice(0, 10),
    title: text(row.title, text(row.description, '')),
    category,
    amount: String(row.amount ?? ''),
    currencyCode: text(row.currencyCode, defaultCurrencyCode()),
    type: String(row.type ?? '1'),
    remarks: text(row.remarks, ''),
    department: text(row.department, ''),
  }
}

function expenseCategoryLabel(value: unknown) {
  const rawValue = text(value, '')
  const label = lookupChoices('expense.category').find((choice) =>
    choice.value.toLowerCase() === rawValue.toLowerCase()
      || choice.label.toLowerCase() === rawValue.toLowerCase(),
  )?.label
  return label ?? (rawValue || 'Other')
}

function patientNames(rows: JsonRecord[]) {
  return new Map(rows.map((row) => {
    const name = text(row.displayName, `${text(row.firstName, '')} ${text(row.lastName, '')}`.trim() || 'Patient')
    return [String(row.patientId ?? ''), name]
  }))
}

export function FinanceScreen() {
  const sessionProfile = getSessionProfile()
  const [addedByName, setAddedByName] = useState(sessionProfile.name || sessionProfile.email || 'Current user')
  const [expenses, setExpenses] = useState<JsonRecord[]>([])
  const [payments, setPayments] = useState<JsonRecord[]>([])
  const [invoices, setInvoices] = useState<JsonRecord[]>([])
  const [patients, setPatients] = useState<JsonRecord[]>([])
  const [tab, setTab] = useState<FinanceTab>('expenses')
  const [loading, setLoading] = useState(true)
  const [refreshKey, setRefreshKey] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<ExpenseForm>(emptyExpenseForm)
  const [editing, setEditing] = useState<JsonRecord | null>(null)
  const [viewing, setViewing] = useState<{ row: JsonRecord; tab: FinanceTab } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<JsonRecord | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    Promise.all([
      listRecords('/api/Expenses'),
      listRecords('/api/Payments'),
      listRecords('/api/Invoices'),
      listRecords('/api/Patients'),
    ])
      .then(([expenseRows, paymentRows, invoiceRows, patientRows]) => {
        if (!active) return
        setExpenses(expenseRows.filter((row) => row.isDeleted !== true && row.isDeleted !== 'true'))
        setPayments(paymentRows.filter((row) => row.isDeleted !== true && row.isDeleted !== 'true'))
        setInvoices(invoiceRows.filter((row) => row.isDeleted !== true && row.isDeleted !== 'true'))
        setPatients(patientRows.filter((row) => row.isDeleted !== true && row.isDeleted !== 'true'))
      })
      .catch((loadError: unknown) => {
        if (active) setError(errorMessage(loadError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [refreshKey])

  useEffect(() => {
    let active = true
    getAccessMe()
      .then((profile) => {
        if (active && profile.name.trim()) setAddedByName(profile.name)
      })
      .catch((profileError: unknown) => {
        if (active) setError(errorMessage(profileError))
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!formOpen && !viewing && !pendingDelete) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setFormOpen(false)
      setEditing(null)
      setViewing(null)
      setPendingDelete(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [formOpen, viewing, pendingDelete])

  const currentMonth = todayInput().slice(0, 7)
  const monthExpenses = expenses.filter((row) => monthOf(row.expenseDate) === currentMonth)
  const monthPayments = payments.filter((row) => monthOf(row.paymentDate) === currentMonth)
  const revenueTotals = totalsByCurrency(monthPayments, (row) => numeric(row.amount) * (isRefund(row) ? -1 : 1))
  const expenseTotals = totalsByCurrency(monthExpenses, (row) => numeric(row.amount))
  const netTotals = new Map(revenueTotals)
  for (const [currency, amount] of expenseTotals) netTotals.set(currency, (netTotals.get(currency) ?? 0) - amount)
  const operatingExpenses = totalsByCurrency(monthExpenses.filter((row) => !isExpensePurchase(row)), (row) => numeric(row.amount))
  const inventoryPurchases = totalsByCurrency(monthExpenses.filter(isExpensePurchase), (row) => numeric(row.amount))
  const pendingBills = invoices.filter((row) => numeric(row.balanceDue) > 0 && lookupKind('invoice.status', row.status) !== 'void' && Number(row.status) !== 6).length
  const negativeProfit = Array.from(netTotals.values()).some((amount) => amount < 0)
  const revenueRows = payments
  const patientLabels = patientNames(patients)
  function openCreate() {
    setError('')
    setNotice('')
    setEditing(null)
    setForm(emptyExpenseForm())
    setFormOpen(true)
  }

  function openEdit(row: JsonRecord) {
    setError('')
    setNotice('')
    setEditing(row)
    setForm(expenseFormFromRow(row))
    setFormOpen(true)
  }

  async function saveExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    const payload = {
      expenseDate: form.expenseDate,
      title: form.title.trim(),
      category: form.category.trim(),
      remarks: form.remarks.trim() || null,
      department: form.department.trim() || null,
      amount: Number(form.amount),
      currencyCode: form.currencyCode,
      type: Number(form.type),
    }
    try {
      if (editing) {
        const id = String(editing.expenseId)
        await updateRecord(`/api/Expenses/${id}`, payload)
        setExpenses((rows) => rows.map((row) => String(row.expenseId) === id ? { ...row, ...payload, description: payload.title } : row))
        setNotice('Expense updated.')
      } else {
        const created = await createRecord<JsonRecord>('/api/Expenses', payload)
        setExpenses((rows) => [created, ...rows])
        setNotice('Expense added.')
      }
      setFormOpen(false)
      setEditing(null)
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  async function removeExpense() {
    if (!pendingDelete) return
    const target = pendingDelete
    setPendingDelete(null)
    setError('')
    try {
      await deleteRecord(`/api/Expenses/${String(target.expenseId)}`)
      setExpenses((rows) => rows.filter((row) => String(row.expenseId) !== String(target.expenseId)))
      setNotice('Expense removed.')
    } catch (deleteError) {
      setError(errorMessage(deleteError))
    }
  }

  const expenseColumns: DataColumn<JsonRecord>[] = [
    { key: 'expenseDate', header: 'Date', value: (row) => formatDay(row.expenseDate), sortValue: (row) => String(row.expenseDate ?? '') },
    {
      key: 'category',
      header: 'Category',
      value: (row) => expenseCategoryLabel(row.category),
      render: (row) => <span className="finance-category-chip">{expenseCategoryLabel(row.category)}</span>,
    },
    { key: 'title', header: 'Title', value: (row) => text(row.title, text(row.description, '—')) },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      value: (row) => money(row.amount, text(row.currencyCode, defaultCurrencyCode())),
      sortValue: (row) => amountSort(row, 'amount'),
      render: (row) => <strong>{money(row.amount, text(row.currencyCode, defaultCurrencyCode()))}</strong>,
    },
    {
      key: 'type',
      header: 'Type',
      value: (row) => typeLabel(row.type),
      render: (row) => <span className={`finance-type-badge ${isExpensePurchase(row) ? 'purchase' : 'expense'}`}>{typeLabel(row.type)}</span>,
    },
    { key: 'addedByName', header: 'Added by', value: (row) => text(row.addedByName, 'Auto') },
    {
      key: 'actions',
      header: 'Action',
      sortable: false,
      hideable: false,
      exportable: false,
      value: () => '',
      render: (row) => (
        <span className="finance-actions">
          <button type="button" className="row-action action-view" aria-label="View expense" title="View expense" onClick={() => setViewing({ row, tab: 'expenses' })}><ActionIcon name="view" /></button>
          <button type="button" className="row-action action-edit" aria-label="Edit expense" title="Edit expense" onClick={() => openEdit(row)}><ActionIcon name="edit" /></button>
          <button type="button" className="row-action action-remove" aria-label="Remove expense" title="Remove expense" onClick={() => setPendingDelete(row)}><ActionIcon name="remove" /></button>
        </span>
      ),
    },
  ]

  const revenueColumns: DataColumn<JsonRecord>[] = [
    { key: 'paymentDate', header: 'Date', value: (row) => formatDay(row.paymentDate), sortValue: (row) => String(row.paymentDate ?? '') },
    {
      key: 'category',
      header: 'Category',
      value: (row) => lookupLabel('payment.method', row.method) || 'Other',
      render: (row) => <span className="finance-category-chip">{lookupLabel('payment.method', row.method) || 'Other'}</span>,
    },
    {
      key: 'description',
      header: 'Description',
      value: (row) => text(row.reference, patientLabels.get(String(row.patientId ?? '')) ?? 'Patient payment'),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      value: (row) => money(numeric(row.amount) * (isRefund(row) ? -1 : 1), text(row.currencyCode, defaultCurrencyCode())),
      sortValue: (row) => amountSort(row, 'amount'),
      render: (row) => <strong>{money(numeric(row.amount) * (isRefund(row) ? -1 : 1), text(row.currencyCode, defaultCurrencyCode()))}</strong>,
    },
    {
      key: 'type',
      header: 'Type',
      value: (row) => isRefund(row) ? 'Refund' : 'Revenue',
      render: (row) => <span className={`finance-type-badge ${isRefund(row) ? 'refund' : 'revenue'}`}>{isRefund(row) ? 'Refund' : 'Revenue'}</span>,
    },
    { key: 'addedByName', header: 'Added by', value: (row) => text(row.addedByName, 'Auto') },
    {
      key: 'actions',
      header: 'Action',
      sortable: false,
      hideable: false,
      exportable: false,
      value: () => '',
      render: (row) => (
        <span className="finance-actions">
          <button type="button" className="row-action action-view" aria-label="View revenue" title="View revenue" onClick={() => setViewing({ row, tab: 'revenue' })}><ActionIcon name="view" /></button>
        </span>
      ),
    },
  ]

  const columns = tab === 'expenses' ? expenseColumns : revenueColumns
  const displayedRows = tab === 'expenses' ? expenses : revenueRows

  return (
    <div className="finance-page">
      <header className="finance-header">
        <div>
          <h2>Finance</h2>
          <p>Manage hospital expenses and revenue</p>
        </div>
        <div className="finance-header-actions">
          <button type="button" className="secondary-button" onClick={() => setRefreshKey((key) => key + 1)} disabled={loading}>Refresh</button>
          {tab === 'expenses' && <button type="button" className="primary-button finance-add-button" onClick={openCreate}><span aria-hidden="true">＋</span> Add Expense</button>}
        </div>
      </header>

      {error && <div className="alert error page-alert" role="alert">{error}</div>}
      {notice && <div className="alert success page-alert" role="status">{notice}</div>}

      <section className="finance-metrics metrics dash-metrics" aria-label="Finance summary" aria-busy={loading}>
        <article className="metric admin-metric finance-metric tone-revenue">
          <div className="admin-metric-content">
            <div className="admin-metric-heading"><span className="admin-metric-label">Total revenue</span><span className="admin-metric-icon finance-metric-icon" aria-hidden="true">↗</span></div>
            <strong>{loading ? '—' : displayTotals(revenueTotals)}</strong>
            <small className="admin-metric-hint">This month · billing + manual</small>
          </div>
        </article>
        <article className="metric admin-metric finance-metric tone-expenses">
          <div className="admin-metric-content">
            <div className="admin-metric-heading"><span className="admin-metric-label">Total expenses</span><span className="admin-metric-icon finance-metric-icon" aria-hidden="true">↘</span></div>
            <strong>{loading ? '—' : displayTotals(expenseTotals)}</strong>
            <small className="admin-metric-hint">Operational + inventory</small>
          </div>
        </article>
        <article className={`metric admin-metric finance-metric tone-profit${negativeProfit ? ' negative' : ''}`}>
          <div className="admin-metric-content">
            <div className="admin-metric-heading"><span className="admin-metric-label">Net profit / loss</span><span className="admin-metric-icon finance-metric-icon" aria-hidden="true">₹</span></div>
            <strong>{loading ? '—' : displayTotals(netTotals)}</strong>
            <small className="admin-metric-hint">Revenue − expenses</small>
          </div>
        </article>
        <article className="metric admin-metric finance-metric tone-pending">
          <div className="admin-metric-content">
            <div className="admin-metric-heading"><span className="admin-metric-label">Pending bills</span><span className="admin-metric-icon finance-metric-icon" aria-hidden="true">▱</span></div>
            <strong>{loading ? '—' : pendingBills}</strong>
            <small className="admin-metric-hint">Awaiting payment</small>
          </div>
        </article>
        <article className="metric admin-metric finance-metric tone-operational wide">
          <div className="admin-metric-content">
            <div className="admin-metric-heading"><span className="admin-metric-label">Operational expenses</span><span className="admin-metric-icon finance-metric-icon" aria-hidden="true">⌁</span></div>
            <strong>{loading ? '—' : displayTotals(operatingExpenses)}</strong>
          </div>
        </article>
        <article className="metric admin-metric finance-metric tone-inventory wide">
          <div className="admin-metric-content">
            <div className="admin-metric-heading"><span className="admin-metric-label">Inventory purchases</span><span className="admin-metric-icon finance-metric-icon" aria-hidden="true">▣</span></div>
            <strong>{loading ? '—' : displayTotals(inventoryPurchases)}</strong>
          </div>
        </article>
      </section>

      <section className="panel finance-table-panel" aria-label="Finance transactions">
        <div className="finance-tabs" role="tablist" aria-label="Finance transaction type">
          <button type="button" role="tab" aria-selected={tab === 'expenses'} className={tab === 'expenses' ? 'active' : ''} onClick={() => setTab('expenses')}>
            Expenses<span>{expenses.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'revenue'} className={tab === 'revenue' ? 'active' : ''} onClick={() => setTab('revenue')}>
            Revenue<span>{revenueRows.length}</span>
          </button>
        </div>
        <DataTable
          key={tab}
          rows={displayedRows}
          columns={columns}
          rowKey={(row) => `${tab}-${String(row.expenseId ?? row.paymentId ?? '')}`}
          loading={loading}
          emptyTitle={tab === 'expenses' ? 'No expenses yet' : 'No revenue yet'}
          emptyCopy={tab === 'expenses' ? 'Add an expense to start tracking costs.' : 'Revenue from recorded payments will appear here.'}
          initialSortKey={tab === 'expenses' ? 'expenseDate' : 'paymentDate'}
          initialSortDirection="desc"
          exportFileName={tab === 'expenses' ? 'expenses.csv' : 'revenue.csv'}
          searchPlaceholder={tab === 'expenses' ? 'Search expenses...' : 'Search revenue...'}
        />
      </section>

      {formOpen && createPortal(
        <div className="modal-backdrop finance-expense-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setFormOpen(false)}>
          <form className="modal form-modal finance-expense-modal" onSubmit={(event) => void saveExpense(event)}>
            <div className="modal-heading">
              <div><p className="eyebrow">NEW ENTRY</p><h2>{editing ? 'Edit Expense' : 'Add Expense'}</h2></div>
              <button type="button" className="close-button" onClick={() => setFormOpen(false)} aria-label="Close">×</button>
            </div>
            <div className="modal-body">
              <div className="form-grid two-col finance-expense-fields">
                <label className="span-2"><span>Title <span className="required-mark">*</span></span><input required maxLength={500} placeholder="e.g. Electricity bill" value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} /></label>
                <label><span>Category</span><select required value={form.category} onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}>
                  {lookupChoices('expense.category').length === 0 && <option value="" disabled>No categories configured</option>}
                  {lookupChoices('expense.category').map((category) => <option value={category.value} key={category.value}>{category.label}</option>)}
                </select></label>
                <label><span>Amount (₹) <span className="required-mark">*</span></span><input type="number" min="0.01" step="0.01" required value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} /></label>
                <label className="span-2"><span>Date <span className="required-mark">*</span></span><input type="date" required value={form.expenseDate} onChange={(event) => setForm((current) => ({ ...current, expenseDate: event.target.value }))} /></label>
                <label><span>Added By</span><input value={addedByName} readOnly /></label>
                <label><span>Department</span><input maxLength={150} value={form.department} onChange={(event) => setForm((current) => ({ ...current, department: event.target.value }))} /></label>
                <label className="span-2"><span>Description / Remarks</span><textarea maxLength={500} placeholder="Optional details..." value={form.remarks} onChange={(event) => setForm((current) => ({ ...current, remarks: event.target.value }))} /></label>
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setFormOpen(false)}>Cancel</button>
              <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Add Expense'}</button>
            </div>
          </form>
        </div>,
        document.body,
      )}

      {viewing && createPortal(
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setViewing(null)}>
          <section className="modal finance-details-modal" role="dialog" aria-labelledby="finance-details-title">
            <div className="modal-heading"><div><p className="eyebrow">{viewing.tab === 'expenses' ? 'EXPENSE' : 'REVENUE'}</p><h2 id="finance-details-title">Transaction details</h2></div><button type="button" className="close-button" onClick={() => setViewing(null)} aria-label="Close">×</button></div>
            <dl className="finance-details-list">
              <div><dt>Date</dt><dd>{formatDay(viewing.row.expenseDate ?? viewing.row.paymentDate)}</dd></div>
              <div><dt>Category</dt><dd>{viewing.tab === 'expenses' ? expenseCategoryLabel(viewing.row.category) : lookupLabel('payment.method', viewing.row.method) || 'Other'}</dd></div>
              <div><dt>Title</dt><dd>{viewing.tab === 'expenses' ? text(viewing.row.title, text(viewing.row.description)) : text(viewing.row.reference, patientLabels.get(String(viewing.row.patientId ?? '')) ?? 'Patient payment')}</dd></div>
              {viewing.tab === 'expenses' && Boolean(viewing.row.department) && <div><dt>Department</dt><dd>{text(viewing.row.department)}</dd></div>}
              {viewing.tab === 'expenses' && Boolean(viewing.row.remarks) && <div><dt>Description / Remarks</dt><dd>{text(viewing.row.remarks)}</dd></div>}
              <div><dt>Amount</dt><dd>{money(numeric(viewing.row.amount) * (viewing.tab === 'revenue' && isRefund(viewing.row) ? -1 : 1), text(viewing.row.currencyCode, defaultCurrencyCode()))}</dd></div>
              <div><dt>Type</dt><dd>{viewing.tab === 'expenses' ? typeLabel(viewing.row.type) : isRefund(viewing.row) ? 'Refund' : 'Revenue'}</dd></div>
              <div><dt>Added by</dt><dd>{text(viewing.row.addedByName, 'Auto')}</dd></div>
            </dl>
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setViewing(null)}>Close</button></div>
          </section>
        </div>,
        document.body,
      )}

      {pendingDelete && createPortal(
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setPendingDelete(null)}>
          <section className="modal confirm-dialog" role="alertdialog" aria-labelledby="finance-delete-title">
            <div className="modal-heading"><div><p className="eyebrow">PLEASE CONFIRM</p><h2 id="finance-delete-title">Remove this expense?</h2></div></div>
            <p className="form-note">{text(pendingDelete.title, text(pendingDelete.description, 'This expense'))} will be removed from the Finance list.</p>
            <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setPendingDelete(null)}>Keep it</button><button type="button" className="primary-button danger-button" onClick={() => void removeExpense()}>Remove</button></div>
          </section>
        </div>,
        document.body,
      )}
    </div>
  )
}
