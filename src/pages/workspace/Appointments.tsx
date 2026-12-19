import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { JsonRecord, createRecord, deleteRecord, getAccessMe, getAppointmentPrescription, getDoctorScheduleAvailability, getNextAppointmentNumber, getRecordById, getTenantFeatureAccess, listRecords, saveAppointmentPrescription, updateRecord, type AppointmentPrescriptionData, type DoctorScheduleAvailability, type SaveAppointmentPrescriptionRequest, type TenantFeatureAccess } from '../../api'
import { ActionIcon } from '../../components/ActionIcon'
import { AdminDoctorViewCapsules, type AdminDoctorViewScope } from '../../components/AdminDoctorViewCapsules'
import { Combobox } from '../../components/Combobox'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { generateAndSaveInvoicePdfForAppointment } from '../../components/InvoiceDocument'
import { PaymentLockInfo } from '../../components/PaymentLockInfo'
import { Toast, type ToastTone } from '../../components/Toast'
import { VisitStatIcon as StatIcon, visitStatIcons as statIcons } from '../../components/VisitStatIcon'
import { VoiceDictationVitals, type VitalsValues } from '../../components/VoiceDictationVitals'
import { errorMessage, formatTimeRange, formatWhenRange, idOrNull, nowInput, stamp, text } from '../../format'
import { lookupChoices, lookupKind, lookupLabel, lookupRows, lookupStatusClass, lookupText, lookupValues } from '../../lookups'
import { generateAppointmentSlots } from '../../schedule'
import { useRoute } from '../../routing'

type Draft = {
  appointmentNumber: string
  patientId: string
  branchId: string
  doctorId: string
  appointmentType: string
  status: string
  startAt: string
  endAt: string
  source: string
  notes: string
}

const EMPTY_VITALS: VitalsValues = {
  'Blood Pressure': '',
  Pulse: '',
  Temperature: '',
  Weight: '',
  Height: '',
  'SpO₂': '',
  'Respiratory Rate': '',
}

const VITAL_FIELDS: Array<{ key: keyof VitalsValues; unit: string }> = [
  { key: 'Blood Pressure', unit: 'mmHg' },
  { key: 'Pulse', unit: 'bpm' },
  { key: 'Temperature', unit: '°C' },
  { key: 'Weight', unit: 'kg' },
  { key: 'Height', unit: 'cm' },
  { key: 'SpO₂', unit: '%' },
  { key: 'Respiratory Rate', unit: 'breaths/min' },
]

function emptyAppointmentPrescriptionData(): AppointmentPrescriptionData {
  return {
    vitals: {},
    prescriptionNotes: '',
    diagnosis: '',
    medications: [],
    labTests: [],
    advice: '',
    followUpNotes: '',
    consultationFee: '',
    consultationFeeOverride: false,
    privateNotes: '',
  }
}

function numericLookupChoices(code: string) {
  return lookupRows(code).map((item) => ({ value: String(item.itemValue), label: item.label }))
}

function numericLookupDefault(code: string) {
  const rows = lookupRows(code)
  return String((rows.find((item) => item.isDefault) ?? rows[0])?.itemValue ?? 1)
}

function dayKey(value: unknown) {
  if (value == null || value === '') return ''
  if (value instanceof Date) {
    const pad = (part: number) => String(part).padStart(2, '0')
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
  }
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (match) return `${match[1]}-${match[2]}-${match[3]}`
  const date = new Date(String(value))
  if (Number.isNaN(date.getTime())) return ''
  return dayKey(date)
}

function showDay(value: unknown) {
  const key = dayKey(value)
  if (!key) return ''
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function showWeekday(value: unknown) {
  const key = dayKey(value)
  if (!key) return ''
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'long' })
}

function sameDay(value: unknown, day: Date) {
  if (value == null || value === '') return false
  const date = new Date(String(value))
  return !Number.isNaN(date.getTime())
    && date.getFullYear() === day.getFullYear()
    && date.getMonth() === day.getMonth()
    && date.getDate() === day.getDate()
}

function dateFromKey(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return new Date(year, month - 1, day)
}

type AppointmentRange = 'all' | 'today' | 'tomorrow' | 'custom'

function addDays(base: Date, amount: number) {
  const next = new Date(base)
  next.setDate(base.getDate() + amount)
  return next
}

function appointmentRangeOptions() {
  const configured = lookupRows('appointment.range')
  if (configured.length > 0) return configured
  return [
    { itemCode: 'all', itemValue: 'all', label: 'All', isDefault: true },
    { itemCode: 'today', itemValue: 'today', label: 'Today', isDefault: false },
    { itemCode: 'tomorrow', itemValue: 'tomorrow', label: 'Tomorrow', isDefault: false },
    { itemCode: 'custom', itemValue: 'custom', label: 'Custom', isDefault: false },
  ]
}

function asAppointmentRange(code: unknown): AppointmentRange | null {
  return code === 'all' || code === 'today' || code === 'tomorrow' || code === 'custom'
    ? code
    : null
}

function findNextAvailableSlot(
  availability: DoctorScheduleAvailability,
  from: Date,
  through: Date,
  excludeAppointmentId?: number,
) {
  const fromKey = dayKey(from)
  const throughKey = dayKey(through)
  const firstKey = availability.effectiveFrom > fromKey ? availability.effectiveFrom : fromKey
  const lastKey = availability.effectiveThrough && availability.effectiveThrough < throughKey
    ? availability.effectiveThrough
    : throughKey
  if (firstKey > lastKey) return null

  const blockedDates = new Set(availability.blockedDates.map((item) => item.date.slice(0, 10)))
  const dateBlockedSlots = new Set(availability.dateBlockedSlots.map((item) => `${item.date.slice(0, 10)}|${item.startAt.slice(0, 5)}`))
  const weeklyUnavailable = new Set(availability.unavailableSlots.map((item) => `${item.dayOfWeek}|${item.startAt.slice(0, 5)}`))
  const busyByDate = new Map<string, DoctorScheduleAvailability['busyAppointments']>()
  availability.busyAppointments.forEach((busy) => {
    if (busy.appointmentId === excludeAppointmentId) return
    const date = dayKey(new Date(busy.startAt))
    busyByDate.set(date, [...(busyByDate.get(date) ?? []), busy])
  })
  const now = from.getTime()
  const day = dateFromKey(firstKey)
  const lastDay = dateFromKey(lastKey)

  while (day <= lastDay) {
    const date = dayKey(day)
    if (!blockedDates.has(date)) {
      const daySlots = availability.weekly
        .filter((slot) => slot.isAvailable && slot.dayOfWeek === day.getDay())
        .sort((left, right) => (left.startAt ?? '').localeCompare(right.startAt ?? ''))

      for (const daySlot of daySlots) {
        const appointments = generateAppointmentSlots(daySlot)
        for (const appointment of appointments) {
          if (weeklyUnavailable.has(`${day.getDay()}|${appointment.startAt}`)
            || dateBlockedSlots.has(`${date}|${appointment.startAt}`)) continue

          const start = new Date(`${date}T${appointment.startAt}:00`)
          const end = new Date(`${date}T${appointment.endAt}:00`)
          if (start.getTime() <= now) continue

          const occupied = (busyByDate.get(date) ?? []).filter((busy) => {
            const busyStart = new Date(busy.startAt)
            const busyEnd = busy.endAt
              ? new Date(busy.endAt)
              : new Date(busyStart.getTime() + daySlot.slotMinutes * 60_000)
            return busyStart < end && busyEnd > start
          }).length

          if (occupied < daySlot.maxPatientsPerSlot) return { startAt: `${date}T${appointment.startAt}`, endAt: `${date}T${appointment.endAt}` }
        }
      }
    }

    day.setDate(day.getDate() + 1)
  }
  return null
}

const emptyDraft = (): Draft => ({
  appointmentNumber: '',
  patientId: '',
  branchId: '',
  doctorId: '',
  appointmentType: numericLookupDefault('appointment.type'),
  status: numericLookupDefault('appointment.status'),
  startAt: nowInput(),
  endAt: '',
  source: numericLookupDefault('appointment.source'),
  notes: '',
})

export function AppointmentsScreen({ adminDoctorMode = false }: { adminDoctorMode?: boolean }) {
  const { navigate } = useRoute()
  const [rows, setRows] = useState<JsonRecord[]>([])
  const [patients, setPatients] = useState<JsonRecord[]>([])
  const [branches, setBranches] = useState<JsonRecord[]>([])
  const [consultations, setConsultations] = useState<JsonRecord[]>([])
  const [doctors, setDoctors] = useState<JsonRecord[]>([])
  const [doctorOptionsLoading, setDoctorOptionsLoading] = useState(false)
  const [view, setView] = useState<'book' | 'follow'>('book')
  const [followWhen, setFollowWhen] = useState<'today' | 'upcoming' | 'overdue' | 'all'>('upcoming')
  const [followStatus, setFollowStatus] = useState('all')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const toastId = useRef(0)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [editing, setEditing] = useState<JsonRecord | null>(null)
  const [pending, setPending] = useState<JsonRecord | null>(null)
  const [vitalsAppointment, setVitalsAppointment] = useState<JsonRecord | null>(null)
  const [vitals, setVitals] = useState<VitalsValues>(EMPTY_VITALS)
  const [vitalsLoading, setVitalsLoading] = useState(false)
  const [vitalsSaving, setVitalsSaving] = useState(false)
  const [vitalsError, setVitalsError] = useState('')
  const [vitalsReadOnly, setVitalsReadOnly] = useState(false)
  const [featureAccess, setFeatureAccess] = useState<TenantFeatureAccess | null>(null)
  const [featureAccessError, setFeatureAccessError] = useState('')
  const [findingSlot, setFindingSlot] = useState(false)
  const slotRequestId = useRef(0)
  const [generatingNumber, setGeneratingNumber] = useState(false)
  const numberRequestId = useRef(0)
  const rangeOptions = useMemo(() => appointmentRangeOptions(), [])
  const defaultRange = rangeOptions.find((item) => item.isDefault)?.itemCode
  const [appointmentRange, setAppointmentRange] = useState<AppointmentRange>(
    asAppointmentRange(defaultRange) ?? 'all',
  )
  const [customAppointmentDay, setCustomAppointmentDay] = useState(() => dayKey(new Date()))
  const [linkedDoctorId, setLinkedDoctorId] = useState<number | null>(null)
  const [adminDoctorScope, setAdminDoctorScope] = useState<AdminDoctorViewScope>('all')

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: ++toastId.current, message, tone })
  }

  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('completed') !== '1') return
    url.searchParams.delete('completed')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    setToast({
      id: ++toastId.current,
      message: 'Appointment completed. Invoice and prescription are saved; use Email Rx in Appointments to send the package.',
      tone: 'ok',
    })
  }, [])

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [appointments, patientRows, branchRows, consultationRows, doctorRows, me] = await Promise.all([
        listRecords('/api/Appointments'),
        listRecords('/api/Patients'),
        listRecords('/api/Branches'),
        listRecords('/api/Consultations'),
        listRecords('/api/Doctors'),
        adminDoctorMode ? getAccessMe() : Promise.resolve(null),
      ])
      setRows(appointments.filter((row) => row.isDeleted !== true))
      setPatients(patientRows.filter((row) => row.isDeleted !== true))
      setBranches(branchRows.filter((row) => row.isDeleted !== true))
      setConsultations(consultationRows.filter((row) => row.isDeleted !== true))
      setDoctors(doctorRows.filter((row) => row.isDeleted !== true))
      setLinkedDoctorId(me?.doctorId ?? null)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }

  async function refreshDoctorOptions() {
    setDoctorOptionsLoading(true)
    try {
      const doctorRows = await listRecords('/api/Doctors')
      setDoctors(doctorRows.filter((row) => row.isDeleted !== true))
    } catch (loadError) {
      setError(`Could not refresh the doctor list: ${errorMessage(loadError)}`)
    } finally {
      setDoctorOptionsLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  useEffect(() => {
    if (!draft && !pending && !vitalsAppointment) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (vitalsAppointment) {
        if (!vitalsSaving) setVitalsAppointment(null)
        return
      }
      if (!saving) closeDraft()
      setPending(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [draft, pending, saving, vitalsAppointment, vitalsSaving])

  useEffect(() => {
    if (!vitalsAppointment) return
    let active = true
    const appointmentId = Number(vitalsAppointment.appointmentId)
    setVitals(EMPTY_VITALS)
    setVitalsError('')
    setVitalsReadOnly(false)
    setVitalsLoading(true)
    setFeatureAccess(null)
    setFeatureAccessError('')

    void getAppointmentPrescription(appointmentId)
      .then((record) => {
        if (!active) return
        setVitals({ ...EMPTY_VITALS, ...(record?.data?.vitals ?? {}) })
        if (record && record.status !== 1) {
          setVitalsReadOnly(true)
          setVitalsError('Vitals can only be updated while the consultation is still a draft.')
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setVitalsReadOnly(true)
          setVitalsError(`Vitals could not be loaded: ${errorMessage(cause)}`)
        }
      })
      .finally(() => {
        if (active) setVitalsLoading(false)
      })

    void getTenantFeatureAccess()
      .then((access) => {
        if (active) setFeatureAccess(access)
      })
      .catch((cause: unknown) => {
        if (active) setFeatureAccessError(`Voice dictation is unavailable: ${errorMessage(cause)}`)
      })

    return () => { active = false }
  }, [vitalsAppointment])

  function nameOf(list: JsonRecord[], idKey: string, id: unknown, labelKey: string, empty: string) {
    const match = list.find((row) => String(row[idKey]) === String(id))
    return match ? text(match[labelKey], empty) : ''
  }

  function patientLabel(patient: JsonRecord) {
    const name = text(patient.displayName, 'Patient')
    const patientNumber = text(patient.patientNumber, '')
    return patientNumber ? `${name} (${patientNumber})` : name
  }

  function patientOptionLabel(patient: JsonRecord) {
    const phone = text(patient.phone, '')
    return phone ? `${patientLabel(patient)} · ${phone}` : patientLabel(patient)
  }

  function patientLabelForId(id: unknown) {
    const patient = patients.find((row) => String(row.patientId) === String(id))
    return patient ? patientLabel(patient) : ''
  }

  function patientForId(id: unknown) {
    return patients.find((row) => String(row.patientId) === String(id))
  }

  function openVitals(row: JsonRecord) {
    setVitalsAppointment(row)
  }

  const columns: DataColumn<JsonRecord>[] = [
    { key: 'number', header: 'Appointment No.', value: (row) => text(row.appointmentNumber, '') },
    {
      key: 'patient',
      header: 'Patient',
      value: (row) => patientLabelForId(row.patientId),
      render: (row) => {
        const patient = patientForId(row.patientId)
        return (
          <div className="appointment-patient-cell">
            <strong>{text(patient?.displayName, `Patient #${text(row.patientId, '')}`)}</strong>
            {patient?.patientNumber != null && text(patient.patientNumber, '') !== '' && (
              <small>({text(patient.patientNumber, '')})</small>
            )}
          </div>
        )
      },
    },
    { key: 'doctor', header: 'Doctor', value: (row) => nameOf(doctors, 'doctorId', row.doctorId, 'name', '') },
    { key: 'type', header: 'Type', value: (row) => lookupLabel('appointment.type', row.appointmentType) },
    {
      key: 'when',
      header: 'When',
      value: (row) => formatWhenRange(row.startAt, row.endAt),
      sortValue: (row) => {
        const timestamp = new Date(String(row.startAt ?? '')).getTime()
        return Number.isNaN(timestamp) ? '' : new Date(timestamp).toISOString()
      },
      render: (row) => (
        <div className="appointment-date-time">
          <span className="appointment-weekday">{showWeekday(row.startAt)}</span>
          <span>{showDay(row.startAt)}</span>
          <strong>{formatTimeRange(row.startAt, row.endAt)}</strong>
        </div>
      ),
    },
    { key: 'source', header: 'Source', value: (row) => lookupLabel('appointment.source', row.source) },
    {
      key: 'status',
      header: 'Status',
      value: (row) => lookupLabel('appointment.status', row.status),
      render: (row) => {
        const status = Number(row.status)
        return <span className={lookupStatusClass('appointment.status', status)}>{lookupLabel('appointment.status', status) || text(status, '')}</span>
      },
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      value: () => '',
      render: (row) => (
        <span className="row-actions">
          {adminDoctorMode && adminDoctorScope === 'mine' && Number(row.doctorId) === linkedDoctorId && (
            <button
              className="secondary-button"
              type="button"
              title="Consult this patient"
              aria-label={`Consult ${patientLabelForId(row.patientId)}`}
              onClick={() => navigate(`/doctor/rx/${text(row.appointmentId, '')}`)}
            >
              Consult
            </button>
          )}
          {row.hasPayment === true ? (
            <PaymentLockInfo kind="appointment" number={text(row.appointmentNumber, '')} />
          ) : (
            <>
              {![4, 5, 6].includes(Number(row.status)) && (
                <button className="row-action action-vitals" type="button" title="Update patient vitals" aria-label="Update patient vitals" onClick={() => openVitals(row)}><ActionIcon name="vitals" /></button>
              )}
              <button className="row-action action-edit" type="button" title="Edit appointment" aria-label="Edit appointment" onClick={() => openEdit(row)}><ActionIcon name="edit" /></button>
              <button className="row-action action-remove" type="button" title="Remove appointment" aria-label="Remove appointment" onClick={() => setPending(row)}><ActionIcon name="remove" /></button>
            </>
          )}
        </span>
      ),
    },
  ]

  function closeDraft() {
    slotRequestId.current += 1
    numberRequestId.current += 1
    setFindingSlot(false)
    setGeneratingNumber(false)
    setDraft(null)
    setEditing(null)
    setError('')
  }

  function localInput(value: unknown) {
    if (!value) return ''
    const date = new Date(String(value))
    if (Number.isNaN(date.getTime())) return ''
    const pad = (part: number) => String(part).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
  }

  function openEdit(row: JsonRecord) {
    slotRequestId.current += 1
    numberRequestId.current += 1
    setFindingSlot(false)
    setGeneratingNumber(false)
    setToast(null)
    setError('')
    void refreshDoctorOptions()
    setEditing(row)
    setDraft({
      appointmentNumber: text(row.appointmentNumber, ''),
      patientId: text(row.patientId, ''),
      branchId: text(row.branchId, ''),
      doctorId: text(row.doctorId, ''),
      appointmentType: text(row.appointmentType, '') || numericLookupDefault('appointment.type'),
      status: text(row.status, '') || numericLookupDefault('appointment.status'),
      startAt: localInput(row.startAt),
      endAt: localInput(row.endAt),
      source: text(row.source, '') || numericLookupDefault('appointment.source'),
      notes: text(row.notes, ''),
    })
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!draft || findingSlot || generatingNumber) return
    setError('')
    const patientId = Number(draft.patientId)
    const branchId = Number(draft.branchId)
    const startAt = new Date(draft.startAt)
    const endAt = draft.endAt ? new Date(draft.endAt) : null
    if (!Number.isInteger(patientId) || patientId <= 0) {
      setError('Select a patient before saving.')
      return
    }
    if (!Number.isInteger(branchId) || branchId <= 0) {
      setError('An active clinic location is required before this appointment can be saved.')
      return
    }
    if (Number.isNaN(startAt.getTime())) {
      setError('Enter a valid appointment start date and time.')
      return
    }
    if (endAt && (Number.isNaN(endAt.getTime()) || endAt <= startAt)) {
      setError('The end date and time must be after the start date and time.')
      return
    }
    if (!draft.appointmentNumber.trim()) {
      setError('Enter an appointment number.')
      return
    }
    setSaving(true)
    const isCancelled = lookupKind('appointment.status', draft.status) === 'cancelled'
    const body = {
      ...(editing ?? {}),
      appointmentId: editing ? Number(editing.appointmentId) : undefined,
      appointmentNumber: draft.appointmentNumber.trim(),
      patientId,
      branchId,
      doctorId: idOrNull(draft.doctorId),
      resourceId: editing ? idOrNull(text(editing.resourceId, '')) : null,
      appointmentType: Number(draft.appointmentType),
      status: Number(draft.status),
      startAt: stamp(draft.startAt),
      endAt: draft.endAt ? stamp(draft.endAt) : null,
      source: Number(draft.source),
      notes: draft.notes || null,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
      updatedAt: editing ? new Date().toISOString() : null,
      cancelledAt: isCancelled ? editing?.cancelledAt ?? new Date().toISOString() : null,
      cancelReason: isCancelled ? editing?.cancelReason ?? null : null,
      isDeleted: false,
    }
    try {
      if (editing) {
        await updateRecord(`/api/Appointments/${editing.appointmentId}`, body)
        setRows((current) => current.map((row) => String(row.appointmentId) === String(editing.appointmentId) ? { ...row, ...body } : row))
        closeDraft()
        if (Number(body.status) === 4) {
          try {
            await generateAndSaveInvoicePdfForAppointment(Number(editing.appointmentId), true)
          } catch (pdfError) {
            showToast(`Appointment saved, but its invoice PDF could not be saved: ${errorMessage(pdfError)}`, 'error')
            return
          }
        }
        showToast('Saved. The appointment is updated.')
      } else {
        const { appointmentId: _omit, ...createBody } = body
        const created = await createRecord<JsonRecord>('/api/Appointments', createBody)
        setRows((current) => [created, ...current])
        closeDraft()
        if (Number(created.status) === 4) {
          try {
            await generateAndSaveInvoicePdfForAppointment(Number(created.appointmentId), false)
          } catch (pdfError) {
            showToast(`Appointment saved, but its invoice PDF could not be saved: ${errorMessage(pdfError)}`, 'error')
            return
          }
        }
        showToast('Saved. The appointment is now in the table.')
      }
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  async function saveVitals() {
    if (!vitalsAppointment || vitalsLoading || vitalsSaving || vitalsReadOnly) return
    const appointmentId = Number(vitalsAppointment.appointmentId)
    setVitalsSaving(true)
    setVitalsError('')
    try {
      const [appointmentRecord, prescriptionRecord] = await Promise.all([
        getRecordById(`/api/Appointments/${appointmentId}`),
        getAppointmentPrescription(appointmentId),
      ])
      if (!appointmentRecord || [4, 5, 6].includes(Number(appointmentRecord.status))) {
        setVitalsReadOnly(true)
        throw new Error('Vitals can only be updated before the appointment is completed, cancelled, or marked no-show.')
      }
      if (prescriptionRecord && prescriptionRecord.status !== 1) {
        setVitalsReadOnly(true)
        throw new Error('Vitals can only be updated while the consultation is still a draft.')
      }
      const data: AppointmentPrescriptionData = {
        ...emptyAppointmentPrescriptionData(),
        ...(prescriptionRecord?.data ?? {}),
        vitals: { ...EMPTY_VITALS, ...vitals },
      }
      const request: SaveAppointmentPrescriptionRequest = {
        status: 1,
        chiefComplaint: prescriptionRecord?.chiefComplaint ?? '',
        followUpDate: prescriptionRecord?.followUpDate ?? null,
        data,
      }
      await saveAppointmentPrescription(appointmentId, request)
      setVitalsAppointment(null)
      showToast('Patient vitals saved.')
    } catch (cause) {
      setVitalsError(errorMessage(cause))
    } finally {
      setVitalsSaving(false)
    }
  }

  async function remove() {
    if (!pending) return
    const target = pending
    setPending(null)
    try {
      await deleteRecord(`/api/Appointments/${target.appointmentId}`)
      setRows((current) => current.filter((row) => row.appointmentId !== target.appointmentId))
      showToast(`${text(target.appointmentNumber, 'Appointment')} was removed.`)
    } catch (deleteError) {
      setError(errorMessage(deleteError))
    }
  }

  function setField<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => current ? { ...current, [key]: value } : current)
  }

  function openDraft() {
    slotRequestId.current += 1
    setFindingSlot(false)
    setToast(null)
    setError('')
    void refreshDoctorOptions()
    setEditing(null)
    const defaultBranch = branches.find((branch) => branch.isActive !== false && branch.isMainBranch === true)
      ?? branches.find((branch) => branch.isActive !== false)
    setDraft({ ...emptyDraft(), branchId: defaultBranch ? text(defaultBranch.branchId, '') : '' })
    void generateAppointmentNumber()
  }

  async function generateAppointmentNumber() {
    const requestId = ++numberRequestId.current
    setGeneratingNumber(true)
    setError('')
    try {
      const { appointmentNumber } = await getNextAppointmentNumber()
      if (requestId === numberRequestId.current)
        setDraft((current) => current ? { ...current, appointmentNumber } : current)
    } catch (numberError) {
      if (requestId === numberRequestId.current) setError(errorMessage(numberError))
    } finally {
      if (requestId === numberRequestId.current) setGeneratingNumber(false)
    }
  }

  function handleDoctorChange(doctorId: string) {
    const requestId = ++slotRequestId.current
    setField('doctorId', doctorId)
    setError('')
    if (!doctorId) {
      setFindingSlot(false)
      return
    }

    const from = new Date()
    const through = new Date(from)
    through.setDate(through.getDate() + 365)
    setFindingSlot(true)
    void getDoctorScheduleAvailability(doctorId, dayKey(from), dayKey(through))
      .then((availability) => {
        if (requestId !== slotRequestId.current) return
        const slot = findNextAvailableSlot(
          availability,
          from,
          through,
          editing ? Number(editing.appointmentId) : undefined,
        )
        if (!slot) {
          setError('No available appointment slots were found for this doctor in the next 12 months. Choose a time manually or update the doctor’s schedule.')
          return
        }
        setDraft((current) => current && current.doctorId === doctorId
          ? { ...current, startAt: slot.startAt, endAt: slot.endAt }
          : current)
      })
      .catch((availabilityError: unknown) => {
        if (requestId === slotRequestId.current) setError(errorMessage(availabilityError))
      })
      .finally(() => {
        if (requestId === slotRequestId.current) setFindingSlot(false)
      })
  }

  const needsPatient = Boolean(draft) && patients.length === 0
  const needsBranch = Boolean(draft) && !draft?.branchId
  const scopedRows = useMemo(
    () => adminDoctorMode && adminDoctorScope === 'mine'
      ? rows.filter((row) => linkedDoctorId != null && Number(row.doctorId) === linkedDoctorId)
      : rows,
    [adminDoctorMode, adminDoctorScope, linkedDoctorId, rows],
  )
  const scopedConsultations = useMemo(
    () => adminDoctorMode && adminDoctorScope === 'mine'
      ? consultations.filter((row) => linkedDoctorId != null && Number(row.doctorId) === linkedDoctorId)
      : consultations,
    [adminDoctorMode, adminDoctorScope, consultations, linkedDoctorId],
  )
  const todayRows = scopedRows.filter((row) => sameDay(row.startAt, new Date()))
  const filteredAppointmentRows = useMemo(() => {
    const today = dayKey(new Date())
    const tomorrow = dayKey(addDays(new Date(), 1))
    return scopedRows.filter((row) => {
      if (appointmentRange === 'all') return true
      const key = dayKey(row.startAt)
      if (appointmentRange === 'today') return key === today
      if (appointmentRange === 'tomorrow') return key === tomorrow
      return key === customAppointmentDay
    })
  }, [appointmentRange, customAppointmentDay, scopedRows])
  const completedToday = todayRows.filter((row) => lookupKind('appointment.status', row.status) === 'done').length
  const cancelledToday = todayRows.filter((row) => lookupKind('appointment.status', row.status) === 'cancelled').length
  const remainingToday = todayRows.length - completedToday - cancelledToday
  const figure = (value: number) => loading ? '…' : value
  const stats = [
    { label: lookupText('visit.summary', 'today'), value: figure(todayRows.length), tone: 'tone-today', icon: statIcons.calendar },
    { label: lookupText('visit.summary', 'done'), value: figure(completedToday), tone: 'tone-done', icon: statIcons.check },
    { label: lookupText('visit.summary', 'remaining'), value: figure(remainingToday), tone: 'tone-left', icon: statIcons.clock },
    { label: lookupText('visit.summary', 'total'), value: figure(scopedRows.length), tone: 'tone-all', icon: statIcons.list },
    { label: lookupText('visit.summary', 'cancelled'), value: figure(cancelledToday), tone: 'tone-off', icon: statIcons.cancel },
  ]
  const todayKey = dayKey(new Date())
  const followUps = scopedConsultations.filter((row) => dayKey(row.followUpDate))
  const doneFollow = String(lookupValues('consultation.status', 'done')[0] ?? '')
  const openFollow = (row: JsonRecord) => {
    const kind = lookupKind('consultation.status', row.status)
    return kind !== 'done' && kind !== 'cancelled'
  }
  const followToday = followUps.filter((row) => dayKey(row.followUpDate) === todayKey && openFollow(row))
  const followPending = followUps.filter((row) => dayKey(row.followUpDate) > todayKey && openFollow(row))
  const followOverdue = followUps.filter((row) => dayKey(row.followUpDate) < todayKey && openFollow(row))
  const followDone = followUps.filter((row) => lookupKind('consultation.status', row.status) === 'done')
  const followStats = [
    { label: lookupText('follow.summary', 'today'), value: figure(followToday.length), tone: 'tone-today', icon: statIcons.clock, pick: () => { setFollowWhen('today'); setFollowStatus('all') }, on: followWhen === 'today' && followStatus === 'all' },
    { label: lookupText('follow.summary', 'pending'), value: figure(followPending.length), tone: 'tone-left', icon: statIcons.alert, pick: () => { setFollowWhen('upcoming'); setFollowStatus('all') }, on: followWhen === 'upcoming' && followStatus === 'all' },
    { label: lookupText('follow.summary', 'overdue'), value: figure(followOverdue.length), tone: 'tone-off', icon: statIcons.alert, pick: () => { setFollowWhen('overdue'); setFollowStatus('all') }, on: followWhen === 'overdue' && followStatus === 'all' },
    { label: lookupText('follow.summary', 'done'), value: figure(followDone.length), tone: 'tone-done', icon: statIcons.check, pick: () => { setFollowWhen('all'); setFollowStatus(doneFollow) }, on: followStatus === doneFollow },
  ]
  const followRows = followUps.filter((row) => {
    const day = dayKey(row.followUpDate)
    const when = followWhen === 'today' ? day === todayKey
      : followWhen === 'upcoming' ? day > todayKey
        : followWhen === 'overdue' ? day < todayKey && openFollow(row)
          : true
    return when && (followStatus === 'all' || String(row.status) === followStatus)
  })
  const followColumns: DataColumn<JsonRecord>[] = [
    { key: 'number', header: 'Number', value: (row) => text(row.consultationNumber, '') },
    { key: 'patient', header: 'Patient', value: (row) => nameOf(patients, 'patientId', row.patientId, 'displayName', 'Patient') },
    { key: 'doctor', header: 'Doctor', value: (row) => nameOf(doctors, 'doctorId', row.doctorId, 'name', '') },
    { key: 'follow', header: 'Follow-up', value: (row) => showDay(row.followUpDate) },
    { key: 'complaint', header: 'Complaint', value: (row) => text(row.chiefComplaint, '') },
    {
      key: 'status',
      header: 'Status',
      value: (row) => lookupLabel('consultation.status', row.status),
      render: (row) => {
        const status = Number(row.status)
        return <span className={lookupStatusClass('consultation.status', status)}>{lookupLabel('consultation.status', status) || text(status, '')}</span>
      },
    },
  ]

  return (
    <>
      <section className="welcome-row">
        <div>
          <h2>Visits on the book.</h2>
          <p>Schedule and manage patient visits.</p>
        </div>
      </section>
      {adminDoctorMode && (
        <AdminDoctorViewCapsules
          area="appointments"
          value={adminDoctorScope}
          onChange={setAdminDoctorScope}
        />
      )}
      {adminDoctorMode && adminDoctorScope === 'mine' && linkedDoctorId == null && !loading && (
        <div className="alert error page-alert" role="alert">Link this account to a doctor profile to view your appointments.</div>
      )}
      <div className="visit-switch">
        <div className="visit-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={view === 'book'} className={view === 'book' ? 'on' : ''} onClick={() => setView('book')}>
            <StatIcon paths={statIcons.calendar} /> Appointments
          </button>
          <button type="button" role="tab" aria-selected={view === 'follow'} className={view === 'follow' ? 'on' : ''} onClick={() => setView('follow')}>
            <StatIcon paths={statIcons.repeat} /> Follow-ups
          </button>
        </div>
      </div>
      {view === 'book' ? (
        <section className="visit-board" aria-label="Appointment summary">
          <div className="visit-stats">
            {stats.map((item) => (
              <article className={`visit-stat ${item.tone}`} key={item.label}>
                <i><StatIcon paths={item.icon} /></i>
                <div>
                  <span>{item.label}</span>
                  <strong>{item.value}</strong>
                </div>
              </article>
            ))}
          </div>
          <button className="book-banner" type="button" onClick={openDraft} disabled={loading}>
            <span className="book-mark" aria-hidden="true">+</span>
            <span>
              <strong>Book new appointment</strong>
              <small>Opens the form to schedule a visit.</small>
            </span>
            <span className="book-chev" aria-hidden="true">›</span>
          </button>
        </section>
      ) : (
        <section className="visit-board" aria-label="Follow-up summary">
          <div className="visit-stats cols-4">
            {followStats.map((item) => (
              <button className={`visit-stat ${item.tone}${item.on ? ' on' : ''}`} type="button" key={item.label} onClick={item.pick}>
                <i><StatIcon paths={item.icon} /></i>
                <div>
                  <span>{item.label}</span>
                  <strong>{item.value}</strong>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
      {error && !draft && <div className="alert error page-alert">{error}</div>}
      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      {view === 'book' ? (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">CLINICAL</p>
              <h2>Appointments</h2>
            </div>
            <div className="panel-tools">
              {!loading && <span className="count-pill">{filteredAppointmentRows.length} {filteredAppointmentRows.length === 1 ? 'record' : 'records'}</span>}
              <button className="primary-button" type="button" onClick={openDraft} disabled={loading}>Add appointment</button>
            </div>
          </div>
          <div className="doctor-toolbar-card doctor-appts-toolbar">
            <div className="doctor-range-pills" role="tablist" aria-label="Appointment range">
              {rangeOptions.map((option) => {
                const value = asAppointmentRange(option.itemCode)
                if (!value) return null
                return (
                  <button
                    type="button"
                    role="tab"
                    key={String(option.itemValue)}
                    aria-selected={appointmentRange === value}
                    className={appointmentRange === value ? 'on' : ''}
                    onClick={() => setAppointmentRange(value)}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
            {appointmentRange === 'custom' && (
              <input
                type="date"
                className="doctor-appts-custom"
                value={customAppointmentDay}
                onChange={(event) => setCustomAppointmentDay(event.target.value || dayKey(new Date()))}
                aria-label="Custom appointment date"
              />
            )}
          </div>
          <DataTable
            rows={filteredAppointmentRows}
            columns={columns}
            rowKey={(row) => text(row.appointmentId)}
            loading={loading}
            initialSortKey="when"
            initialSortDirection="desc"
            searchPlaceholder="Search appointments or appointment number..."
            emptyTitle="No appointments yet"
            emptyCopy="Book the first visit."
          />
        </section>
      ) : (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">CLINICAL</p>
              <h2>Follow-ups</h2>
            </div>
            <div className="panel-tools">
              {!loading && <span className="count-pill">{followRows.length} {followRows.length === 1 ? 'record' : 'records'}</span>}
              <button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>{loading ? <LoadingIndicator label="Refreshing appointments" compact /> : 'Refresh'}</button>
            </div>
          </div>
          <div className="follow-tools">
            <div className="chip-row" role="tablist" aria-label="Follow-up timing">
              {([
                ['today', 'Today'],
                ['upcoming', 'Upcoming'],
                ['overdue', 'Overdue'],
                ['all', 'All'],
              ] as const).map(([key, label]) => (
                <button type="button" key={key} className={followWhen === key ? 'on' : ''} onClick={() => setFollowWhen(key)}>{label}</button>
              ))}
            </div>
            <Combobox
              className="follow-status"
              aria-label="Status"
              value={followStatus === 'all' ? '' : followStatus}
              allowClear
              placeholder="All status"
              options={lookupChoices('consultation.status')}
              onChange={(next) => setFollowStatus(next || 'all')}
            />
          </div>
          <DataTable
            key={`${followWhen}-${followStatus}`}
            rows={followRows}
            columns={followColumns}
            rowKey={(row) => text(row.consultationId)}
            loading={loading}
            emptyTitle="No follow-ups found"
            emptyCopy="Follow-ups appear here when a consultation has a follow-up date."
          />
        </section>
      )}
      {vitalsAppointment && createPortal(
        <div className="modal-backdrop">
          <form
            className="modal form-modal appointment-vitals-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="appointment-vitals-title"
            onSubmit={(event) => {
              event.preventDefault()
              void saveVitals()
            }}
          >
            <div className="modal-heading">
              <div>
                <h2 id="appointment-vitals-title">Update patient vitals</h2>
                <p className="appointment-vitals-patient">
                  <strong>{text(patientForId(vitalsAppointment.patientId)?.displayName, 'Patient')}</strong>
                  {text(patientForId(vitalsAppointment.patientId)?.patientNumber, '') && (
                    <small>({text(patientForId(vitalsAppointment.patientId)?.patientNumber, '')})</small>
                  )}
                </p>
              </div>
              <button type="button" className="close-button" onClick={() => setVitalsAppointment(null)} aria-label="Close" disabled={vitalsSaving}>×</button>
            </div>
            <div className="modal-body">
              <p className="form-note">Enter measurements before the doctor consultation. You can type them or use voice dictation.</p>
              {vitalsError && <div className="alert error" role="alert">{vitalsError}</div>}
              {featureAccessError && <div className="alert error" role="alert">{featureAccessError} You can still enter vitals manually.</div>}
              {vitalsLoading ? (
                <LoadingIndicator label="Loading patient vitals" />
              ) : (
                <fieldset className="appointment-vitals-fields" disabled={vitalsSaving || vitalsReadOnly}>
                  {featureAccess?.audioEnabled && (
                    <div className="doctor-prescription-vitals-tools">
                      <VoiceDictationVitals
                        maxRecordingSeconds={featureAccess.maxAudioRecordingSeconds}
                        onVitalsChange={(updates) => setVitals((current) => ({ ...current, ...updates }))}
                      />
                    </div>
                  )}
                  <div className="form-grid appointment-vitals-grid">
                    {VITAL_FIELDS.map(({ key, unit }) => (
                      <label key={key}>
                        <span>{key} <small>({unit})</small></span>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${key} (${unit})`}
                          value={vitals[key]}
                          onChange={(event) => setVitals((current) => ({ ...current, [key]: event.target.value }))}
                        />
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setVitalsAppointment(null)} disabled={vitalsSaving}>Cancel</button>
              <button className="primary-button" disabled={vitalsLoading || vitalsSaving || vitalsReadOnly}>
                {vitalsSaving ? 'Saving…' : 'Save vitals'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      )}
      {draft && createPortal(
        <div className="modal-backdrop">
          <form className="modal form-modal" onSubmit={(event) => void save(event)}>
            <div className="modal-heading">
              <h2>{editing ? 'Edit appointment' : 'Add appointment'}</h2>
              <button type="button" className="close-button" onClick={closeDraft} aria-label="Close" disabled={saving}>×</button>
            </div>
            <div className="modal-body">
              <p className="form-note">{findingSlot ? 'Finding the selected doctor’s next available slot…' : generatingNumber ? 'Generating appointment number…' : needsPatient ? 'Add a patient before saving this.' : needsBranch ? 'Set up an active clinic location before saving an appointment.' : 'Appointment number is assigned automatically. Fields marked with a star are required.'}</p>
              {error && <div className="alert error" role="alert">{error}</div>}
              {!editing && !draft.appointmentNumber && !generatingNumber && (
                <button type="button" className="secondary-button" onClick={() => void generateAppointmentNumber()}>Retry number</button>
              )}
              <div className="form-grid two-col">
                <label><span>Appointment number<span className="required-mark"> *</span></span><input value={draft.appointmentNumber} maxLength={50} placeholder={generatingNumber ? 'Generating…' : 'Assigned automatically'} required readOnly aria-readonly="true" /></label>
                <label className="span-2"><span>Patient<span className="required-mark"> *</span></span>
                  <Combobox
                    value={draft.patientId}
                    required
                    placeholder="Search by name, patient no. or phone"
                    options={patients.map((patient) => ({
                      value: text(patient.patientId),
                      label: patientOptionLabel(patient),
                      searchText: text(patient.phone, ''),
                    }))}
                    onChange={(next) => setField('patientId', next)}
                  />
                </label>
                <label>Type
                  <Combobox value={draft.appointmentType} options={numericLookupChoices('appointment.type')} onChange={(next) => setField('appointmentType', next)} placeholder="Select type" />
                </label>
                        <label>Doctor (optional)
                          <Combobox
                            value={draft.doctorId}
                            allowClear
                            placeholder="No doctor assigned"
                            options={doctorOptionsLoading ? [] : doctors.filter((doctor) => doctor.isActive !== false).map((doctor) => ({ value: text(doctor.doctorId), label: text(doctor.name, 'Doctor') }))}
                            loading={doctorOptionsLoading}
                            emptyMessage="No active doctors found."
                            onChange={handleDoctorChange}
                          />
                        </label>
                <label>Status
                  <Combobox value={draft.status} options={numericLookupChoices('appointment.status')} onChange={(next) => setField('status', next)} placeholder="Select status" />
                </label>
                <label><span>Starts<span className="required-mark"> *</span></span><input type="datetime-local" value={draft.startAt} required onChange={(event) => setField('startAt', event.target.value)} /></label>
                <label>Ends<input type="datetime-local" value={draft.endAt} min={draft.startAt || undefined} onChange={(event) => setField('endAt', event.target.value)} /></label>
                <label>Source
                  <Combobox value={draft.source} options={numericLookupChoices('appointment.source')} onChange={(next) => setField('source', next)} placeholder="Select source" />
                </label>
                <label className="span-2">Notes<textarea value={draft.notes} maxLength={1000} onChange={(event) => setField('notes', event.target.value)} /></label>
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={closeDraft} disabled={saving || generatingNumber}>Cancel</button>
              <button className="primary-button" disabled={saving || findingSlot || generatingNumber || !draft.appointmentNumber || needsPatient || needsBranch}>{saving ? 'Saving…' : findingSlot ? 'Checking availability…' : generatingNumber ? 'Generating number…' : 'Save'}</button>
            </div>
          </form>
        </div>,
        document.body,
      )}
      {pending && createPortal(
        <div className="modal-backdrop">
          <div className="modal confirm-dialog" role="alertdialog" aria-labelledby="appointment-remove-title">
            <div className="modal-heading">
              <div>
                <p className="eyebrow">Please confirm</p>
                <h2 id="appointment-remove-title">Remove {text(pending.appointmentNumber, 'this appointment')}?</h2>
              </div>
            </div>
            <p className="form-note">This takes the appointment off the list. You can add it again later if you still need the visit.</p>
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
