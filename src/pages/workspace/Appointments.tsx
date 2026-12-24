import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { JsonRecord, createRecord, deleteRecord, getAppointmentPrescription, getDoctorScheduleAvailability, getRecordById, getTenantFeatureAccess, listRecords, saveAppointmentPrescription, updateRecord, type AppointmentPrescriptionData, type DoctorScheduleAvailability, type SaveAppointmentPrescriptionRequest, type TenantFeatureAccess } from '../../api'
import { ActionIcon } from '../../components/ActionIcon'
import { Combobox } from '../../components/Combobox'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { generateAndSaveInvoicePdfForAppointment } from '../../components/InvoiceDocument'
import { PaymentLockInfo } from '../../components/PaymentLockInfo'
import { Toast, type ToastTone } from '../../components/Toast'
import { VisitStatIcon as StatIcon, visitStatIcons as statIcons } from '../../components/VisitStatIcon'
import { VoiceDictationVitals, type VitalsValues } from '../../components/VoiceDictationVitals'
import { errorMessage, formatTimeRange, formatWhenRange, idOrNull, stamp, text } from '../../format'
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
  appointmentDate: string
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

type AvailableAppointmentSlot = { startAt: string; endAt: string }

function findAvailableSlotsForDate(
  availability: DoctorScheduleAvailability,
  selectedDate: string,
  excludeAppointmentId?: number,
) {
  const date = dayKey(selectedDate)
  if (!date) return []
  const day = dateFromKey(date)
  const effectiveFrom = dayKey(availability.effectiveFrom)
  const effectiveThrough = dayKey(availability.effectiveThrough)
  if (date < effectiveFrom || effectiveThrough && date > effectiveThrough) return []

  const dayOfWeek = day.getDay()
  if (availability.blockedDates.some((item) => dayKey(item.date) === date)) return []
  const blockedTimes = new Set(availability.dateBlockedSlots
    .filter((item) => dayKey(item.date) === date)
    .map((item) => item.startAt.slice(0, 5)))
  const unavailableTimes = new Set(availability.unavailableSlots
    .filter((item) => item.dayOfWeek === dayOfWeek)
    .map((item) => item.startAt.slice(0, 5)))
  const busyAppointments = availability.busyAppointments.filter((busy) =>
    busy.appointmentId !== excludeAppointmentId && dayKey(new Date(busy.startAt)) === date,
  )
  const now = new Date()
  const slots = new Map<string, AvailableAppointmentSlot>()

  availability.weekly
    .filter((slot) => slot.isAvailable && slot.dayOfWeek === dayOfWeek)
    .sort((left, right) => (left.startAt ?? '').localeCompare(right.startAt ?? ''))
    .forEach((daySlot) => {
      generateAppointmentSlots(daySlot).forEach((slot) => {
        if (blockedTimes.has(slot.startAt) || unavailableTimes.has(slot.startAt)) return
        const start = new Date(`${date}T${slot.startAt}:00`)
        const end = new Date(`${date}T${slot.endAt}:00`)
        if (start <= now) return

        const occupied = busyAppointments.filter((busy) => {
          const busyStart = new Date(busy.startAt)
          const busyEnd = busy.endAt
            ? new Date(busy.endAt)
            : new Date(busyStart.getTime() + daySlot.slotMinutes * 60_000)
          return busyStart < end && busyEnd > start
        }).length
        if (occupied < daySlot.maxPatientsPerSlot)
          slots.set(slot.startAt, slot)
      })
    })

  return [...slots.values()].sort((left, right) => left.startAt.localeCompare(right.startAt))
}

const emptyDraft = (): Draft => ({
  appointmentNumber: '',
  patientId: '',
  branchId: '',
  doctorId: '',
  appointmentType: numericLookupDefault('appointment.type'),
  status: numericLookupDefault('appointment.status'),
  appointmentDate: dayKey(new Date()),
  startAt: '',
  endAt: '',
  source: numericLookupDefault('appointment.source'),
  notes: '',
})

export function AppointmentsScreen() {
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
  const [availableSlots, setAvailableSlots] = useState<AvailableAppointmentSlot[]>([])
  const [scheduleError, setScheduleError] = useState('')
  const [scheduleSelectionTouched, setScheduleSelectionTouched] = useState(false)
  const slotRequestId = useRef(0)
  const [generatingNumber, setGeneratingNumber] = useState(false)
  const numberRequestId = useRef(0)
  const rangeOptions = useMemo(() => appointmentRangeOptions(), [])
  const defaultRange = rangeOptions.find((item) => item.isDefault)?.itemCode
  const [appointmentRange, setAppointmentRange] = useState<AppointmentRange>(
    asAppointmentRange(defaultRange) ?? 'all',
  )
  const [customAppointmentDay, setCustomAppointmentDay] = useState(() => dayKey(new Date()))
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
      const [appointments, patientRows, branchRows, consultationRows, doctorRows] = await Promise.all([
        listRecords('/api/Appointments'),
        listRecords('/api/Patients'),
        listRecords('/api/Branches'),
        listRecords('/api/Consultations'),
        listRecords('/api/Doctors'),
      ])
      setRows(appointments.filter((row) => row.isDeleted !== true))
      setPatients(patientRows.filter((row) => row.isDeleted !== true))
      setBranches(branchRows.filter((row) => row.isDeleted !== true))
      setConsultations(consultationRows.filter((row) => row.isDeleted !== true))
      setDoctors(doctorRows.filter((row) => row.isDeleted !== true))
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
    const appointmentDate = draft?.appointmentDate
    const doctorId = draft?.doctorId
    if (!appointmentDate || !doctorId) {
      slotRequestId.current += 1
      setFindingSlot(false)
      setAvailableSlots([])
      setScheduleError('')
      return
    }

    const requestId = ++slotRequestId.current
    setFindingSlot(true)
    setAvailableSlots([])
    setScheduleError('')
    void getDoctorScheduleAvailability(doctorId, appointmentDate, appointmentDate)
      .then((availability) => {
        if (requestId !== slotRequestId.current) return
        const slots = findAvailableSlotsForDate(
          availability,
          appointmentDate,
          editing ? Number(editing.appointmentId) : undefined,
        )
        setAvailableSlots(slots)
        setDraft((current) => {
          if (!current || current.appointmentDate !== appointmentDate || current.doctorId !== doctorId)
            return current
          const currentTime = current.startAt.slice(11, 16)
          const currentSlot = slots.find((slot) => slot.startAt === currentTime)
          if (!scheduleSelectionTouched && (currentSlot || editing)) return current
          const firstSlot = slots[0]
          return firstSlot
            ? {
              ...current,
              startAt: `${appointmentDate}T${firstSlot.startAt}`,
              endAt: `${appointmentDate}T${firstSlot.endAt}`,
            }
            : { ...current, startAt: '', endAt: '' }
        })
        if (slots.length === 0 && (!editing || scheduleSelectionTouched))
          setScheduleError('No available schedules for this doctor on the selected date.')
      })
      .catch((cause: unknown) => {
        if (requestId === slotRequestId.current)
          setScheduleError(`Available schedules could not be loaded: ${errorMessage(cause)}`)
      })
      .finally(() => {
        if (requestId === slotRequestId.current) setFindingSlot(false)
      })

    return () => {
      if (requestId === slotRequestId.current) slotRequestId.current += 1
    }
  }, [draft?.appointmentDate, draft?.doctorId, editing, scheduleSelectionTouched])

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
        const phone = text(patient?.phone, '')
        return (
          <div className="appointment-patient-cell">
            <strong>{text(patient?.displayName, `Patient #${text(row.patientId, '')}`)}</strong>
            {patient?.patientNumber != null && text(patient.patientNumber, '') !== '' && (
              <small>({text(patient.patientNumber, '')})</small>
            )}
            {phone && <small>Phone: {phone}</small>}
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
    setAvailableSlots([])
    setScheduleError('')
    setScheduleSelectionTouched(false)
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
    setScheduleSelectionTouched(false)
    const startAt = localInput(row.startAt)
    setDraft({
      appointmentNumber: text(row.appointmentNumber, ''),
      patientId: text(row.patientId, ''),
      branchId: text(row.branchId, ''),
      doctorId: text(row.doctorId, ''),
      appointmentType: text(row.appointmentType, '') || numericLookupDefault('appointment.type'),
      status: text(row.status, '') || numericLookupDefault('appointment.status'),
      appointmentDate: dayKey(startAt),
      startAt,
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
    if (!draft.appointmentDate) {
      setError('Select an appointment date.')
      return
    }
    if (!draft.doctorId) {
      setError('Select a doctor before saving.')
      return
    }
    if (!draft.startAt) {
      setError('Select an available appointment time.')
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
    setAvailableSlots([])
    setScheduleError('')
    setScheduleSelectionTouched(false)
    setToast(null)
    setError('')
    void refreshDoctorOptions()
    setEditing(null)
    const defaultBranch = branches.find((branch) => branch.isActive !== false && branch.isMainBranch === true)
      ?? branches.find((branch) => branch.isActive !== false)
    const nextDraft = { ...emptyDraft(), branchId: defaultBranch ? text(defaultBranch.branchId, '') : '' }
    setDraft(nextDraft)
    void generateAppointmentNumber(nextDraft.appointmentDate)
  }

  async function generateAppointmentNumber(appointmentDate: string) {
    if (!appointmentDate) return
    const requestId = ++numberRequestId.current
    setGeneratingNumber(true)
    setError('')
    try {
      const appointments = await listRecords('/api/Appointments')
      const count = appointments.filter((row) =>
        row.isDeleted !== true && dayKey(localInput(row.startAt)) === appointmentDate,
      ).length
      const appointmentNumber = `${appointmentDate.replace(/-/g, '/')}/${count + 1}`
      if (requestId === numberRequestId.current)
        setDraft((current) => current && current.appointmentDate === appointmentDate
          ? { ...current, appointmentNumber }
          : current)
    } catch (numberError) {
      if (requestId === numberRequestId.current) setError(errorMessage(numberError))
    } finally {
      if (requestId === numberRequestId.current) setGeneratingNumber(false)
    }
  }

  function handleAppointmentDateChange(appointmentDate: string) {
    setScheduleSelectionTouched(true)
    setDraft((current) => current ? {
      ...current,
      appointmentDate,
      appointmentNumber: editing ? current.appointmentNumber : '',
      startAt: '',
      endAt: '',
    } : current)
    setError('')
    if (!appointmentDate) {
      numberRequestId.current += 1
      setGeneratingNumber(false)
    } else if (!editing) {
      void generateAppointmentNumber(appointmentDate)
    }
  }

  function handleDoctorChange(doctorId: string) {
    setScheduleSelectionTouched(true)
    setField('doctorId', doctorId)
    setField('startAt', '')
    setField('endAt', '')
    setError('')
    setScheduleError('')
  }

  function handleScheduleSlotChange(slot: AvailableAppointmentSlot) {
    if (!draft) return
    setDraft((current) => current
      ? {
        ...current,
        startAt: `${current.appointmentDate}T${slot.startAt}`,
        endAt: `${current.appointmentDate}T${slot.endAt}`,
      }
      : current)
  }

  const needsPatient = Boolean(draft) && patients.length === 0
  const needsBranch = Boolean(draft) && !draft?.branchId
  const currentScheduleTime = draft?.startAt.slice(11, 16) ?? ''
  const currentAppointmentSlot = editing && !scheduleSelectionTouched && currentScheduleTime
    && !availableSlots.some((slot) => slot.startAt === currentScheduleTime)
    ? { startAt: currentScheduleTime, endAt: draft?.endAt.slice(11, 16) ?? '' }
    : null
  const todayRows = rows.filter((row) => sameDay(row.startAt, new Date()))
  const filteredAppointmentRows = useMemo(() => {
    const today = dayKey(new Date())
    const tomorrow = dayKey(addDays(new Date(), 1))
    return rows.filter((row) => {
      if (appointmentRange === 'all') return true
      const key = dayKey(row.startAt)
      if (appointmentRange === 'today') return key === today
      if (appointmentRange === 'tomorrow') return key === tomorrow
      return key === customAppointmentDay
    })
  }, [appointmentRange, customAppointmentDay, rows])
  const completedToday = todayRows.filter((row) => lookupKind('appointment.status', row.status) === 'done').length
  const cancelledToday = todayRows.filter((row) => lookupKind('appointment.status', row.status) === 'cancelled').length
  const remainingToday = todayRows.length - completedToday - cancelledToday
  const figure = (value: number) => loading ? '…' : value
  const stats = [
    { label: lookupText('visit.summary', 'today'), value: figure(todayRows.length), tone: 'tone-today', icon: statIcons.calendar },
    { label: lookupText('visit.summary', 'done'), value: figure(completedToday), tone: 'tone-done', icon: statIcons.check },
    { label: lookupText('visit.summary', 'remaining'), value: figure(remainingToday), tone: 'tone-left', icon: statIcons.clock },
    { label: lookupText('visit.summary', 'total'), value: figure(rows.length), tone: 'tone-all', icon: statIcons.list },
    { label: lookupText('visit.summary', 'cancelled'), value: figure(cancelledToday), tone: 'tone-off', icon: statIcons.cancel },
  ]
  const todayKey = dayKey(new Date())
  const followUps = consultations.filter((row) => dayKey(row.followUpDate))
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
                          maxLength={15}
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
              <p className="form-note appointment-form-note">
                <span>Appointment number auto-assigned</span>
                <span><span className="required-mark">*</span> Required fields</span>
              </p>
              {error && <div className="alert error" role="alert">{error}</div>}
              {needsPatient && <div className="alert error" role="alert">Add a patient before saving this appointment.</div>}
              {needsBranch && <div className="alert error" role="alert">Set up an active clinic location before saving an appointment.</div>}
              {!editing && draft.appointmentDate && !draft.appointmentNumber && !generatingNumber && (
                <button type="button" className="secondary-button" onClick={() => void generateAppointmentNumber(draft.appointmentDate)}>Retry number</button>
              )}
              <div className="form-grid two-col">
                <label><span>Appointment number<span className="required-mark"> *</span></span><input value={draft.appointmentNumber} maxLength={50} placeholder={generatingNumber ? 'Generating…' : 'Assigned automatically'} required readOnly aria-readonly="true" /></label>
                <label><span>Patient<span className="required-mark"> *</span></span>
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
                <label>Status
                  <Combobox value={draft.status} options={numericLookupChoices('appointment.status')} onChange={(next) => setField('status', next)} placeholder="Select status" />
                </label>
                <label>Source
                  <Combobox value={draft.source} options={numericLookupChoices('appointment.source')} onChange={(next) => setField('source', next)} placeholder="Select source" />
                </label>
                <label><span>Date<span className="required-mark"> *</span></span>
                  <input
                    type="date"
                    value={draft.appointmentDate}
                    required
                    onChange={(event) => handleAppointmentDateChange(event.target.value)}
                  />
                </label>
                {!draft.appointmentDate ? (
                  <p className="appointment-schedule-hint span-2">Choose a date to select a doctor and see available appointment times.</p>
                ) : (
                  <>
                    <label><span>Doctor<span className="required-mark"> *</span></span>
                      <Combobox
                        value={draft.doctorId}
                        required
                        allowClear
                        placeholder="Select a doctor"
                        options={doctorOptionsLoading ? [] : doctors.filter((doctor) => doctor.isActive !== false).map((doctor) => ({ value: text(doctor.doctorId), label: text(doctor.name, 'Doctor') }))}
                        loading={doctorOptionsLoading}
                        emptyMessage="No active doctors found."
                        onChange={handleDoctorChange}
                      />
                    </label>
                    {draft.doctorId ? (
                      <>
                        <section className="appointment-slot-picker span-2" aria-label="Available appointment times">
                          <div className="appointment-slot-picker-head">
                            <strong>Available schedule<span className="required-mark"> *</span></strong>
                            <span>{findingSlot ? 'Loading…' : `${availableSlots.length} available`}</span>
                          </div>
                          {findingSlot ? (
                            <p className="appointment-schedule-hint">Loading available times for this doctor and date…</p>
                          ) : (
                            <>
                              {availableSlots.length === 0 && !currentAppointmentSlot && !scheduleError && (
                                <p className="appointment-schedule-hint">No available times for this date.</p>
                              )}
                              <div className="appointment-slot-grid">
                                {currentAppointmentSlot && (
                                  <button
                                    type="button"
                                    className={`appointment-slot-card current${currentScheduleTime === currentAppointmentSlot.startAt ? ' selected' : ''}`}
                                    aria-pressed={currentScheduleTime === currentAppointmentSlot.startAt}
                                    onClick={() => handleScheduleSlotChange(currentAppointmentSlot)}
                                  >
                                    <strong>{formatTimeRange(
                                      `${draft.appointmentDate}T${currentAppointmentSlot.startAt}`,
                                      currentAppointmentSlot.endAt ? `${draft.appointmentDate}T${currentAppointmentSlot.endAt}` : '',
                                    )}</strong>
                                    <span>Current appointment</span>
                                    <small>Keep this time</small>
                                  </button>
                                )}
                                {availableSlots.map((slot) => {
                                  const selected = currentScheduleTime === slot.startAt
                                  return (
                                    <button
                                      type="button"
                                      key={slot.startAt}
                                      className={`appointment-slot-card${selected ? ' selected' : ''}`}
                                      aria-pressed={selected}
                                      onClick={() => handleScheduleSlotChange(slot)}
                                    >
                                      <strong>{formatTimeRange(
                                        `${draft.appointmentDate}T${slot.startAt}`,
                                        `${draft.appointmentDate}T${slot.endAt}`,
                                      )}</strong>
                                      <span>{selected ? 'Selected' : 'Available'}</span>
                                      <small>{selected ? 'Appointment time selected' : 'Select this time'}</small>
                                    </button>
                                  )
                                })}
                              </div>
                            </>
                          )}
                        </section>
                        {scheduleError && <p className="appointment-schedule-error span-2" role="alert">{scheduleError}</p>}
                      </>
                    ) : (
                      <p className="appointment-schedule-hint span-2">
                        Select a doctor to see available appointment slots.
                      </p>
                    )}
                  </>
                )}
                <label className="span-2">Notes<textarea value={draft.notes} maxLength={1000} onChange={(event) => setField('notes', event.target.value)} /></label>
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={closeDraft} disabled={saving || generatingNumber}>Cancel</button>
              <button className="primary-button" disabled={saving || findingSlot || generatingNumber || !draft.appointmentNumber || needsPatient || needsBranch || !draft.doctorId || !draft.startAt}>{saving ? 'Saving…' : findingSlot ? 'Loading schedules…' : generatingNumber ? 'Generating number…' : 'Save'}</button>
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
