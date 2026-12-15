import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  addDoctorDateBlockedSlot,
  addDoctorBlockedDate,
  deleteDoctorDateBlockedSlot,
  deleteDoctorBlockedDate,
  getAccessMe,
  getDoctorDateBlockedSlots,
  getDoctorDateBlockedSlotsInRange,
  getDoctorSchedule,
  saveDoctorWeeklySchedule,
  type DoctorBlockedDate,
  type DoctorDateBlockedSlot,
  type DoctorWeeklyAvailability,
  type DoctorWeeklyScheduleSlot,
  type DoctorWeeklyUnavailableSlot,
} from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import { Toast, type ToastTone } from '../../components/Toast'
import { errorMessage } from '../../format'
import { generateAppointmentSlots } from '../../schedule'
import '../../styles/pages/doctor-schedule-setup.css'

type ScheduleSlot = Omit<DoctorWeeklyScheduleSlot, 'startAt' | 'endAt' | 'breakStartAt' | 'breakEndAt'> & {
  startAt: string
  endAt: string
  breakStartAt: string
  breakEndAt: string
}

type ScheduleDay = {
  dayOfWeek: number
  slots: ScheduleSlot[]
  unavailableSlots: string[]
}

type PendingScheduleRemoval =
  | { kind: 'weekly-slot'; dayOfWeek: number; slotIndex: number }
  | { kind: 'blocked-date'; id: number; label: string }
  | { kind: 'date-slot'; date: string; startAt: string }

const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function dateKey(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function emptyWeek(): ScheduleDay[] {
  return dayNames.map((_, dayOfWeek) => ({ dayOfWeek, slots: [], unavailableSlots: [] }))
}

function emptySlot(startAt = '09:00', endAt = '17:00'): ScheduleSlot {
  return {
    startAt,
    endAt,
    breakStartAt: '',
    breakEndAt: '',
    slotMinutes: 30,
    bufferMinutes: 0,
    maxPatientsPerSlot: 1,
  }
}

function toInputTime(value: string | null) {
  return value?.slice(0, 5) ?? ''
}

function toMinutes(value: string) {
  const [hours, minutes] = value.split(':').map(Number)
  return (hours || 0) * 60 + (minutes || 0)
}

function dayAppointmentCount(day: ScheduleDay, additionalUnavailableSlots: string[] = []) {
  const unavailableSlots = new Set([...day.unavailableSlots, ...additionalUnavailableSlots])
  return day.slots.reduce((total, slot) => {
    const openSlots = generateAppointmentSlots(slot).filter((appointment) => !unavailableSlots.has(appointment.startAt))
    return total + openSlots.length * slot.maxPatientsPerSlot
  }, 0)
}

function hoursCount(slot: ScheduleSlot) {
  if (!slot.startAt || !slot.endAt) return 0
  const workingMinutes = toMinutes(slot.endAt) - toMinutes(slot.startAt)
  const breakMinutes = slot.breakStartAt && slot.breakEndAt
    ? Math.max(0, toMinutes(slot.breakEndAt) - toMinutes(slot.breakStartAt))
    : 0
  return Math.max(0, workingMinutes - breakMinutes) / 60
}

function timeLabel(value: string) {
  if (!value) return ''
  const [hour, minute] = value.split(':').map(Number)
  return new Date(2024, 0, 1, hour, minute).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function addUnavailableSlot(day: ScheduleDay, startAt: string): ScheduleDay {
  const unavailableSlots = day.unavailableSlots.includes(startAt)
    ? day.unavailableSlots.filter((item) => item !== startAt)
    : [...day.unavailableSlots, startAt]
  return { ...day, unavailableSlots }
}

export function DoctorScheduleSetupScreen() {
  const [weekly, setWeekly] = useState<ScheduleDay[]>(emptyWeek)
  const [effectiveFrom, setEffectiveFrom] = useState(() => dateKey(new Date()))
  const [effectiveThrough, setEffectiveThrough] = useState('')
  const [blockedDates, setBlockedDates] = useState<DoctorBlockedDate[]>([])
  const [blockedDate, setBlockedDate] = useState('')
  const [blockedReason, setBlockedReason] = useState('')
  const [selectedSlotDate, setSelectedSlotDate] = useState(() => dateKey(new Date()))
  const [dateUnavailableSlots, setDateUnavailableSlots] = useState<string[]>([])
  const [loadingDateSlots, setLoadingDateSlots] = useState(false)
  const [savingDateSlot, setSavingDateSlot] = useState(false)
  const [doctorName, setDoctorName] = useState('Your schedule')
  const [selectedDayOfWeek, setSelectedDayOfWeek] = useState(() => new Date().getDay())
  const [activeTab, setActiveTab] = useState<'weekly' | 'blocked' | 'date-slots' | 'calendar'>('weekly')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [pendingRemoval, setPendingRemoval] = useState<PendingScheduleRemoval | null>(null)
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null)
  const toastId = useRef(0)

  function showToast(message: string, tone: ToastTone = 'ok') {
    setToast({ id: ++toastId.current, message, tone })
  }

  async function loadSchedule() {
    setLoading(true)
    setToast(null)
    try {
      const [schedule, me] = await Promise.all([
        getDoctorSchedule(),
        getAccessMe().catch(() => null),
      ])
      const existing = new Map<number, ScheduleSlot[]>()
      const unavailable = new Map<number, string[]>()
      schedule.weekly.filter((slot) => slot.isAvailable).forEach((slot) => {
        const daySlots = existing.get(slot.dayOfWeek) ?? []
        daySlots.push({
          slotMinutes: slot.slotMinutes,
          bufferMinutes: slot.bufferMinutes,
          maxPatientsPerSlot: slot.maxPatientsPerSlot,
          startAt: toInputTime(slot.startAt),
          endAt: toInputTime(slot.endAt),
          breakStartAt: toInputTime(slot.breakStartAt),
          breakEndAt: toInputTime(slot.breakEndAt),
        })
        existing.set(slot.dayOfWeek, daySlots)
      })
      schedule.unavailableSlots.forEach((slot: DoctorWeeklyUnavailableSlot) => {
        const daySlots = unavailable.get(slot.dayOfWeek) ?? []
        daySlots.push(toInputTime(slot.startAt))
        unavailable.set(slot.dayOfWeek, daySlots)
      })
      setWeekly(emptyWeek().map((day) => ({
        ...day,
        slots: existing.get(day.dayOfWeek) ?? [],
        unavailableSlots: unavailable.get(day.dayOfWeek) ?? [],
      })))
      setEffectiveFrom(schedule.effectiveFrom || dateKey(new Date()))
      setEffectiveThrough(schedule.effectiveThrough || '')
      setBlockedDates(schedule.blockedDates)
      setDoctorName(me?.name || 'Your schedule')
    } catch (loadError) {
      showToast(errorMessage(loadError), 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void loadSchedule() }, [])

  useEffect(() => {
    if (activeTab !== 'date-slots' || loading) return

    let active = true
    setLoadingDateSlots(true)
    void getDoctorDateBlockedSlots(selectedSlotDate)
      .then((slots: DoctorDateBlockedSlot[]) => {
        if (active) setDateUnavailableSlots(slots.map((slot) => toInputTime(slot.startAt)))
      })
      .catch((loadError: unknown) => {
        if (!active) return
        setDateUnavailableSlots([])
        showToast(errorMessage(loadError), 'error')
      })
      .finally(() => {
        if (active) setLoadingDateSlots(false)
      })

    return () => { active = false }
  }, [activeTab, loading, selectedSlotDate])

  const activeDays = useMemo(() => weekly.filter((day) => day.slots.length > 0).length, [weekly])
  const totalSlots = useMemo(() => weekly.reduce((total, day) => total + dayAppointmentCount(day), 0), [weekly])
  const averageSlots = activeDays ? Math.round(totalSlots / activeDays) : 0
  const totalHours = useMemo(() => weekly.reduce((total, day) => total + day.slots.reduce((sum, slot) => sum + hoursCount(slot), 0), 0), [weekly])

  function updateSlot(dayOfWeek: number, slotIndex: number, patch: Partial<ScheduleSlot>) {
    setWeekly((days) => days.map((day) => day.dayOfWeek === dayOfWeek
      ? { ...day, slots: day.slots.map((slot, index) => index === slotIndex ? { ...slot, ...patch } : slot) }
      : day))
    setToast(null)
  }

  function addSlot(dayOfWeek: number) {
    setWeekly((days) => days.map((day) => {
      if (day.dayOfWeek !== dayOfWeek) return day
      if (day.slots.length === 0) return { ...day, slots: [emptySlot()] }
      const lastEnd = day.slots.reduce((latest, slot) => slot.endAt > latest ? slot.endAt : latest, '09:00')
      const startMinutes = toMinutes(lastEnd)
      const endMinutes = Math.min(startMinutes + 240, 23 * 60 + 59)
      const startAt = endMinutes > startMinutes ? lastEnd : '08:00'
      const endAt = endMinutes > startMinutes
        ? `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`
        : '09:00'
      return { ...day, slots: [...day.slots, emptySlot(startAt, endAt)] }
    }))
    setToast(null)
  }

  function removeSlot(dayOfWeek: number, slotIndex: number) {
    setPendingRemoval({ kind: 'weekly-slot', dayOfWeek, slotIndex })
  }

  function removeSlotNow(dayOfWeek: number, slotIndex: number) {
    setWeekly((days) => days.map((day) => day.dayOfWeek === dayOfWeek
      ? { ...day, slots: day.slots.filter((_, index) => index !== slotIndex) }
      : day))
    setToast(null)
  }

  function toggleAppointmentSlot(dayOfWeek: number, startAt: string) {
    setWeekly((days) => days.map((day) => day.dayOfWeek === dayOfWeek ? addUnavailableSlot(day, startAt) : day))
    setToast(null)
  }

  async function saveWeekly() {
    setSaving(true)
    setToast(null)
    const unavailableSlots = weekly.flatMap((day) => {
      const generatedStarts = new Set(day.slots.flatMap((slot) => generateAppointmentSlots(slot).map((appointment) => appointment.startAt)))
      return day.unavailableSlots
        .filter((startAt) => generatedStarts.has(startAt))
        .map((startAt) => ({ dayOfWeek: day.dayOfWeek, startAt }))
    })
    try {
      await saveDoctorWeeklySchedule({
        effectiveFrom,
        effectiveThrough: effectiveThrough || null,
        days: weekly.map((day) => ({
          dayOfWeek: day.dayOfWeek,
          slots: day.slots.map((slot) => ({
            ...slot,
            startAt: slot.startAt || null,
            endAt: slot.endAt || null,
            breakStartAt: slot.breakStartAt || null,
            breakEndAt: slot.breakEndAt || null,
          })),
        })),
        unavailableSlots,
      })
      setWeekly((days) => days.map((day) => ({
        ...day,
        unavailableSlots: unavailableSlots.filter((slot) => slot.dayOfWeek === day.dayOfWeek).map((slot) => slot.startAt),
      })))
      showToast('Weekly availability saved to your schedule.')
    } catch (saveError) {
      showToast(errorMessage(saveError), 'error')
    } finally {
      setSaving(false)
    }
  }

  async function addBlockedDate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!blockedDate) {
      showToast('Choose a date to block.', 'error')
      return
    }
    setSaving(true)
    setToast(null)
    try {
      const saved = await addDoctorBlockedDate({ date: blockedDate, reason: blockedReason.trim() })
      setBlockedDates((dates) => [...dates, saved].sort((a, b) => a.date.localeCompare(b.date)))
      setBlockedDate('')
      setBlockedReason('')
      showToast('Blocked date added.')
    } catch (addError) {
      showToast(errorMessage(addError), 'error')
    } finally {
      setSaving(false)
    }
  }

  async function removeBlockedDate(id: number) {
    setSaving(true)
    setToast(null)
    try {
      await deleteDoctorBlockedDate(id)
      setBlockedDates((dates) => dates.filter((item) => item.doctorScheduleBlockedDateId !== id))
      showToast('Blocked date removed.')
    } catch (deleteError) {
      showToast(errorMessage(deleteError), 'error')
    } finally {
      setSaving(false)
    }
  }

  async function confirmPendingRemoval() {
    if (!pendingRemoval) return
    const removal = pendingRemoval
    if (removal.kind === 'weekly-slot') {
      removeSlotNow(removal.dayOfWeek, removal.slotIndex)
      setPendingRemoval(null)
      return
    }
    if (removal.kind === 'blocked-date') await removeBlockedDate(removal.id)
    else await reopenDateBlockedSlot(removal.date, removal.startAt)
    setPendingRemoval(null)
  }

  async function toggleDateBlockedSlot(startAt: string) {
    const alreadyUnavailable = dateUnavailableSlots.includes(startAt)
    if (alreadyUnavailable) {
      setPendingRemoval({ kind: 'date-slot', date: selectedSlotDate, startAt })
      return
    }
    setSavingDateSlot(true)
    setToast(null)
    try {
      await addDoctorDateBlockedSlot({ date: selectedSlotDate, startAt })
      setDateUnavailableSlots((slots) => [...slots, startAt].sort())
      showToast('Appointment slot blocked for this date.')
    } catch (saveError) {
      showToast(errorMessage(saveError), 'error')
    } finally {
      setSavingDateSlot(false)
    }
  }

  async function reopenDateBlockedSlot(date: string, startAt: string) {
    setSavingDateSlot(true)
    setToast(null)
    try {
      await deleteDoctorDateBlockedSlot(date, startAt)
      if (date === selectedSlotDate) setDateUnavailableSlots((slots) => slots.filter((slot) => slot !== startAt))
      showToast('Appointment slot reopened for this date.')
    } catch (saveError) {
      showToast(errorMessage(saveError), 'error')
    } finally {
      setSavingDateSlot(false)
    }
  }

  const selectedDay = weekly.find((day) => day.dayOfWeek === selectedDayOfWeek)
    ?? { dayOfWeek: selectedDayOfWeek, slots: [], unavailableSlots: [] }
  const generatedSlots = selectedDay.slots
    .flatMap((slot, periodIndex) => generateAppointmentSlots(slot).map((appointment) => ({
      ...appointment,
      periodIndex,
      duration: slot.slotMinutes,
      unavailable: selectedDay.unavailableSlots.includes(appointment.startAt),
    })))
    .sort((left, right) => toMinutes(left.startAt) - toMinutes(right.startAt))
  const selectedSlotDayOfWeek = new Date(`${selectedSlotDate}T00:00:00`).getDay()
  const selectedDateSchedule = weekly.find((day) => day.dayOfWeek === selectedSlotDayOfWeek)
  const selectedDateIsBlocked = blockedDates.some((item) => item.date === selectedSlotDate)
  const selectedDateInRange = selectedSlotDate >= effectiveFrom
    && (!effectiveThrough || selectedSlotDate <= effectiveThrough)
  const dateAppointmentSlots = selectedDateSchedule?.slots
    .flatMap((slot, periodIndex) => generateAppointmentSlots(slot).map((appointment) => ({
      ...appointment,
      periodIndex,
      recurringUnavailable: selectedDateSchedule.unavailableSlots.includes(appointment.startAt),
      unavailable: dateUnavailableSlots.includes(appointment.startAt)
        || selectedDateSchedule.unavailableSlots.includes(appointment.startAt),
    })))
    .sort((left, right) => toMinutes(left.startAt) - toMinutes(right.startAt)) ?? []

  return (
    <div className="doctor-schedule-setup">
      <header className="doctor-schedule-hero">
        <div>
          <p className="doctor-schedule-eyebrow">Schedule setup</p>
          <h2>Manage your availability</h2>
          <p>Set your recurring hours and make appointment booking fit your clinic routine.</p>
        </div>
        <button type="button" className="secondary-button" onClick={() => void loadSchedule()} disabled={loading || saving}>
          {loading ? <LoadingIndicator label="Reloading schedule" compact /> : 'Reload'}
        </button>
      </header>

      {toast && <Toast key={toast.id} message={toast.message} tone={toast.tone} onClose={() => setToast((current) => current?.id === toast.id ? null : current)} />}
      {pendingRemoval && (
        <ConfirmDialog
          title={pendingRemoval.kind === 'weekly-slot'
            ? 'Remove these working hours?'
            : pendingRemoval.kind === 'blocked-date' ? 'Remove this blocked date?' : 'Reopen this appointment slot?'}
          description={pendingRemoval.kind === 'weekly-slot'
            ? `The working hours for ${dayNames[pendingRemoval.dayOfWeek]} will be removed from this schedule. Save the weekly schedule to apply the change.`
            : pendingRemoval.kind === 'blocked-date'
              ? `${pendingRemoval.label} will no longer be blocked, so patients may be able to book appointments on that date.`
              : `${timeLabel(pendingRemoval.startAt)} on ${new Date(`${pendingRemoval.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} will become available for booking.`}
          confirmLabel={pendingRemoval.kind === 'weekly-slot'
            ? 'Remove hours' : pendingRemoval.kind === 'blocked-date' ? 'Remove date' : 'Reopen slot'}
          busy={pendingRemoval.kind === 'date-slot' ? savingDateSlot : saving}
          busyLabel={pendingRemoval.kind === 'date-slot' ? 'Reopening…' : 'Removing…'}
          onCancel={() => setPendingRemoval(null)}
          onConfirm={() => void confirmPendingRemoval()}
        />
      )}

      <section className="doctor-schedule-panel">
        <div className="doctor-schedule-panel-head">
          <div>
            <h3>Schedule Management</h3>
            <p>{doctorName}</p>
          </div>
          <div className="doctor-schedule-range">
            <label>
              <span>Apply from</span>
              <input type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} />
            </label>
            <label>
              <span>Through <small>(optional)</small></span>
              <input type="date" value={effectiveThrough} min={effectiveFrom} onChange={(event) => setEffectiveThrough(event.target.value)} />
            </label>
          </div>
        </div>

        <div className="doctor-schedule-tabs" role="tablist" aria-label="Schedule settings">
          <button type="button" role="tab" aria-selected={activeTab === 'weekly'} className={activeTab === 'weekly' ? 'on' : ''} onClick={() => setActiveTab('weekly')}>
            Weekly schedule
          </button>
          <button type="button" role="tab" aria-selected={activeTab === 'blocked'} className={activeTab === 'blocked' ? 'on' : ''} onClick={() => setActiveTab('blocked')}>
            Blocked dates <span>{blockedDates.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={activeTab === 'date-slots'} className={activeTab === 'date-slots' ? 'on' : ''} onClick={() => setActiveTab('date-slots')}>
            Blocked time slots
          </button>
          <button type="button" role="tab" aria-selected={activeTab === 'calendar'} className={activeTab === 'calendar' ? 'on' : ''} onClick={() => setActiveTab('calendar')}>
            Calendar view
          </button>
        </div>

        {activeTab === 'weekly' ? (
          <div className="doctor-schedule-content">
            <section className="doctor-schedule-day-selector" aria-label="Select a day">
              {weekly.map((day) => {
                const appointments = dayAppointmentCount(day)
                return (
                  <button
                    type="button"
                    key={day.dayOfWeek}
                    className={`doctor-schedule-day-card${selectedDayOfWeek === day.dayOfWeek ? ' selected' : ''}${day.slots.length ? ' enabled' : ''}`}
                    onClick={() => setSelectedDayOfWeek(day.dayOfWeek)}
                    aria-pressed={selectedDayOfWeek === day.dayOfWeek}
                    disabled={loading}
                  >
                    <span>{dayNames[day.dayOfWeek]}</span>
                    <strong>{day.slots.length ? `${appointments} appointments` : 'Not set up'}</strong>
                    <small>{day.slots.length ? `${day.slots.length} time ${day.slots.length === 1 ? 'range' : 'ranges'}` : 'Select to set hours'}</small>
                  </button>
                )
              })}
            </section>

            <section className="doctor-schedule-stats" aria-label="Weekly schedule summary">
              <div><strong>{activeDays}</strong><span>Active days</span></div>
              <div><strong>{totalSlots}</strong><span>Appointments / week</span></div>
              <div><strong>{averageSlots}</strong><span>Avg. / day</span></div>
              <div><strong>{totalHours.toFixed(1)}h</strong><span>Hours / week</span></div>
            </section>

            {loading ? (
              <div className="empty-state"><LoadingIndicator label="Loading your saved schedule" /></div>
            ) : (
              <section className="doctor-schedule-selected-day">
                <div className="doctor-schedule-selected-day-head">
                  <div>
                    <span>Selected day</span>
                    <h3>{dayNames[selectedDayOfWeek]}</h3>
                    <p>Set working hours, then mark individual appointment times unavailable as needed.</p>
                  </div>
                  <div className="doctor-schedule-selected-day-actions">
                    <button type="button" className="primary-button" onClick={() => addSlot(selectedDayOfWeek)} disabled={saving}>
                      {selectedDay.slots.length ? '+ Add time range' : 'Set up this day'}
                    </button>
                  </div>
                </div>

                {selectedDay.slots.length === 0 ? (
                  <div className="doctor-schedule-empty">
                    <strong>{dayNames[selectedDayOfWeek]} is not scheduled</strong>
                    <p>Add working hours to create appointment slots for this day.</p>
                  </div>
                ) : (
                  <>
                    <div className="doctor-schedule-periods">
                      {selectedDay.slots.map((slot, index) => (
                        <section className="doctor-schedule-period" key={index}>
                          <div className="doctor-schedule-period-head">
                            <strong>Working hours {index + 1}</strong>
                            <button
                              type="button"
                              className="doctor-schedule-slot-remove"
                              onClick={() => removeSlot(selectedDayOfWeek, index)}
                              aria-label={`Remove working hours ${index + 1} for ${dayNames[selectedDayOfWeek]}`}
                              disabled={saving}
                            >
                              Remove
                            </button>
                          </div>
                          <div className="doctor-schedule-period-fields">
                            <label><span>Start time</span><input type="time" value={slot.startAt} onChange={(event) => updateSlot(selectedDayOfWeek, index, { startAt: event.target.value })} /></label>
                            <label><span>End time</span><input type="time" value={slot.endAt} onChange={(event) => updateSlot(selectedDayOfWeek, index, { endAt: event.target.value })} /></label>
                            <label>
                              <span>Appointment length</span>
                              <select value={slot.slotMinutes} onChange={(event) => updateSlot(selectedDayOfWeek, index, { slotMinutes: Number(event.target.value) })}>
                                {[15, 20, 30, 45, 60].map((minutes) => <option key={minutes} value={minutes}>{minutes} min</option>)}
                              </select>
                            </label>
                            <label><span>Buffer (min)</span><input type="number" min={0} max={60} value={slot.bufferMinutes} onChange={(event) => updateSlot(selectedDayOfWeek, index, { bufferMinutes: Number(event.target.value) })} /></label>
                            <label><span>Max patients / slot</span><input type="number" min={1} max={50} value={slot.maxPatientsPerSlot} onChange={(event) => updateSlot(selectedDayOfWeek, index, { maxPatientsPerSlot: Number(event.target.value) })} /></label>
                            <label><span>Break starts <small>(optional)</small></span><input type="time" value={slot.breakStartAt} onChange={(event) => updateSlot(selectedDayOfWeek, index, { breakStartAt: event.target.value })} /></label>
                            <label><span>Break ends <small>(optional)</small></span><input type="time" value={slot.breakEndAt} onChange={(event) => updateSlot(selectedDayOfWeek, index, { breakEndAt: event.target.value })} /></label>
                            <p className="doctor-schedule-day-summary">{timeLabel(slot.startAt)}–{timeLabel(slot.endAt)} · {slot.slotMinutes} min appointments · {slot.bufferMinutes} min buffer</p>
                          </div>
                        </section>
                      ))}
                    </div>

                    <section className="doctor-schedule-generated">
                      <div className="doctor-schedule-generated-head">
                        <div>
                          <h4>Appointment slots</h4>
                          <p>{generatedSlots.length} generated · Select any slot to block or reopen it.</p>
                        </div>
                        <span>{generatedSlots.filter((slot) => !slot.unavailable).length} available</span>
                      </div>
                      {generatedSlots.length === 0 ? (
                        <div className="doctor-schedule-empty">
                          <strong>No appointment slots generated</strong>
                          <p>Check that the end time is after the start time and allows at least one appointment.</p>
                        </div>
                      ) : (
                        <div className="doctor-schedule-generated-grid">
                          {generatedSlots.map((appointment) => (
                            <button
                              type="button"
                              key={`${appointment.periodIndex}-${appointment.startAt}`}
                              className={`doctor-schedule-appointment${appointment.unavailable ? ' unavailable' : ''}`}
                              onClick={() => toggleAppointmentSlot(selectedDayOfWeek, appointment.startAt)}
                              aria-pressed={appointment.unavailable}
                              disabled={saving}
                            >
                              <strong>{timeLabel(appointment.startAt)}–{timeLabel(appointment.endAt)}</strong>
                              <span>{appointment.unavailable ? 'Unavailable' : 'Available'}</span>
                              <small>{appointment.unavailable ? 'Click to reopen' : 'Click to block'}</small>
                            </button>
                          ))}
                        </div>
                      )}
                    </section>
                  </>
                )}
              </section>
            )}

            <div className="doctor-schedule-footer">
              <p>Your recurring availability is saved to the clinic database.</p>
              <button type="button" className="primary-button" onClick={() => void saveWeekly()} disabled={loading || saving}>
                {saving ? 'Saving…' : 'Save weekly schedule'}
              </button>
            </div>
          </div>
        ) : activeTab === 'blocked' ? (
          <div className="doctor-schedule-blocked">
            <div className="doctor-schedule-section-title">
              <div><h3>Blocked dates</h3><p>Prevent bookings on holidays, leave, or clinic closure dates.</p></div>
            </div>
            <form className="doctor-schedule-blocked-form" onSubmit={(event) => void addBlockedDate(event)}>
              <label><span>Date</span><input type="date" value={blockedDate} onChange={(event) => setBlockedDate(event.target.value)} required /></label>
              <label className="reason"><span>Reason <small>(optional)</small></span><input maxLength={200} value={blockedReason} onChange={(event) => setBlockedReason(event.target.value)} placeholder="e.g. Annual leave" /></label>
              <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Saving…' : 'Block date'}</button>
            </form>

            {loading ? <div className="empty-state"><LoadingIndicator label="Loading blocked dates" /></div> : blockedDates.length === 0 ? (
              <div className="doctor-schedule-empty">
                <strong>No blocked dates yet</strong>
                <p>Add leave or closure dates here. Your regular weekly hours will stay unchanged.</p>
              </div>
            ) : (
              <div className="doctor-schedule-blocked-list">
                {blockedDates.map((item) => (
                  <div className="doctor-schedule-blocked-row" key={item.doctorScheduleBlockedDateId}>
                    <div><strong>{new Date(`${item.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</strong><span>{item.reason || 'Unavailable'}</span></div>
                    <button
                      type="button"
                      className="doctor-schedule-remove"
                      onClick={() => setPendingRemoval({
                        kind: 'blocked-date',
                        id: item.doctorScheduleBlockedDateId,
                        label: new Date(`${item.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
                      })}
                      disabled={saving}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : activeTab === 'date-slots' ? (
          <div className="doctor-schedule-blocked doctor-schedule-date-slots">
            <div className="doctor-schedule-section-title">
              <div>
                <h3>Blocked time slots</h3>
                <p>Choose a date to see its scheduled appointment times. Disable or reopen individual slots for this date only.</p>
              </div>
            </div>
            <div className="doctor-schedule-blocked-form doctor-schedule-date-slot-form">
              <label>
                <span>Date</span>
                <input
                  type="date"
                  value={selectedSlotDate}
                  onChange={(event) => setSelectedSlotDate(event.target.value)}
                  disabled={savingDateSlot}
                />
              </label>
            </div>

            {loading || loadingDateSlots ? (
              <div className="empty-state"><LoadingIndicator label="Loading appointment slots" /></div>
            ) : selectedDateIsBlocked ? (
              <div className="doctor-schedule-empty">
                <strong>This date is blocked for the full day</strong>
                <p>Remove it from Blocked dates if you want to manage individual appointment times.</p>
              </div>
            ) : !selectedDateInRange ? (
              <div className="doctor-schedule-empty">
                <strong>This date is outside the schedule range</strong>
                <p>Choose a date between the schedule’s effective start and end dates.</p>
              </div>
            ) : dateAppointmentSlots.length === 0 ? (
              <div className="doctor-schedule-empty">
                <strong>No working hours scheduled for this date</strong>
                <p>Set up the matching weekday in Weekly schedule to create appointment slots.</p>
              </div>
            ) : (
              <section className="doctor-schedule-generated">
                <div className="doctor-schedule-generated-head">
                  <div>
                    <h4>{new Date(`${selectedSlotDate}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h4>
                    <p>{dateAppointmentSlots.length} generated · Select any time to block or reopen it for this date only.</p>
                  </div>
                  <span>{dateAppointmentSlots.filter((slot) => !slot.unavailable).length} available</span>
                </div>
                <div className="doctor-schedule-generated-grid">
                  {dateAppointmentSlots.map((appointment) => (
                    <button
                      type="button"
                      key={`${appointment.periodIndex}-${appointment.startAt}`}
                      className={`doctor-schedule-appointment${appointment.unavailable ? ' unavailable' : ''}`}
                      onClick={() => void toggleDateBlockedSlot(appointment.startAt)}
                      aria-pressed={appointment.unavailable}
                      disabled={savingDateSlot || appointment.recurringUnavailable}
                    >
                      <strong>{timeLabel(appointment.startAt)}–{timeLabel(appointment.endAt)}</strong>
                      <span>{appointment.unavailable ? 'Unavailable' : 'Available'}</span>
                      <small>
                        {appointment.recurringUnavailable ? 'Unavailable every week' : appointment.unavailable ? 'Click to reopen' : 'Click to block'}
                      </small>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : (
          <ScheduleCalendar
            weekly={weekly}
            blockedDates={blockedDates}
            effectiveFrom={effectiveFrom}
            effectiveThrough={effectiveThrough}
            loading={loading}
            onNotify={showToast}
          />
        )}
      </section>
    </div>
  )
}

function ScheduleCalendar({ weekly, blockedDates, effectiveFrom, effectiveThrough, loading, onNotify }: {
  weekly: ScheduleDay[]
  blockedDates: DoctorBlockedDate[]
  effectiveFrom: string
  effectiveThrough: string
  loading: boolean
  onNotify: (message: string, tone?: ToastTone) => void
}) {
  const [month, setMonth] = useState(() => {
    const today = new Date()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })
  const [selectedDate, setSelectedDate] = useState(() => dateKey(new Date()))
  const [datePopupOpen, setDatePopupOpen] = useState(false)
  const [calendarBlockedSlots, setCalendarBlockedSlots] = useState<DoctorDateBlockedSlot[]>([])
  const [loadingBlockedSlots, setLoadingBlockedSlots] = useState(false)
  const [blockedSlotsError, setBlockedSlotsError] = useState('')
  const [savingDateSlot, setSavingDateSlot] = useState(false)
  const [dateSlotError, setDateSlotError] = useState('')
  const [pendingSlotReopen, setPendingSlotReopen] = useState<{ date: string; startAt: string } | null>(null)
  const dates = useMemo(() => {
    const firstOfMonth = new Date(month.getFullYear(), month.getMonth(), 1)
    const firstVisible = new Date(month.getFullYear(), month.getMonth(), 1 - firstOfMonth.getDay())
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(firstVisible)
      date.setDate(firstVisible.getDate() + index)
      return date
    })
  }, [month])

  useEffect(() => {
    let active = true
    setLoadingBlockedSlots(true)
    setBlockedSlotsError('')
    void getDoctorDateBlockedSlotsInRange(dateKey(dates[0]), dateKey(dates[dates.length - 1]))
      .then((slots) => {
        if (active) setCalendarBlockedSlots(slots.map((slot) => ({ ...slot, startAt: toInputTime(slot.startAt) })))
      })
      .catch((loadError: unknown) => {
        if (!active) return
        setCalendarBlockedSlots([])
        setBlockedSlotsError(errorMessage(loadError))
      })
      .finally(() => {
        if (active) setLoadingBlockedSlots(false)
      })

    return () => { active = false }
  }, [dates])

  useEffect(() => {
    if (!datePopupOpen) return
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setDatePopupOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [datePopupOpen])

  function moveMonth(offset: number) {
    const next = new Date(month.getFullYear(), month.getMonth() + offset, 1)
    setMonth(next)
    setSelectedDate(dateKey(next))
  }

  function showToday() {
    const today = new Date()
    setMonth(new Date(today.getFullYear(), today.getMonth(), 1))
    setSelectedDate(dateKey(today))
  }

  function selectDate(date: Date) {
    setSelectedDate(dateKey(date))
    setDateSlotError('')
    setDatePopupOpen(true)
    if (date.getMonth() !== month.getMonth() || date.getFullYear() !== month.getFullYear())
      setMonth(new Date(date.getFullYear(), date.getMonth(), 1))
  }

  async function toggleDateSlot(startAt: string) {
    const recurringUnavailable = selectedDay?.unavailableSlots.includes(startAt) ?? false
    if (recurringUnavailable) return

    const alreadyUnavailable = selectedDateBlockedSlots.includes(startAt)
    if (alreadyUnavailable) {
      setPendingSlotReopen({ date: selectedDate, startAt })
      return
    }
    setSavingDateSlot(true)
    setDateSlotError('')
    try {
      const saved = await addDoctorDateBlockedSlot({ date: selectedDate, startAt })
      setCalendarBlockedSlots((slots) => [...slots, { ...saved, startAt: toInputTime(saved.startAt) }])
      onNotify('Appointment slot blocked for this date.')
    } catch (saveError) {
      const message = errorMessage(saveError)
      setDateSlotError(message)
      onNotify(message, 'error')
    } finally {
      setSavingDateSlot(false)
    }
  }

  async function confirmSlotReopen() {
    if (!pendingSlotReopen) return
    const slot = pendingSlotReopen
    setSavingDateSlot(true)
    setDateSlotError('')
    try {
      await deleteDoctorDateBlockedSlot(slot.date, slot.startAt)
      setCalendarBlockedSlots((slots) => slots.filter((item) => !(item.date === slot.date && item.startAt === slot.startAt)))
      onNotify('Appointment slot reopened for this date.')
    } catch (saveError) {
      const message = errorMessage(saveError)
      setDateSlotError(message)
      onNotify(message, 'error')
    } finally {
      setSavingDateSlot(false)
      setPendingSlotReopen(null)
    }
  }

  const selected = new Date(`${selectedDate}T00:00:00`)
  const selectedBlock = blockedDates.find((item) => item.date === selectedDate)
  const selectedDay = weekly.find((day) => day.dayOfWeek === selected.getDay())
  const selectedSlots = selectedDay?.slots ?? []
  const selectedDateBlockedSlots = calendarBlockedSlots
    .filter((slot) => slot.date === selectedDate)
    .map((slot) => slot.startAt)
  const selectedUnavailableStarts = new Set([
    ...(selectedDay?.unavailableSlots ?? []),
    ...selectedDateBlockedSlots,
  ])
  const selectedAppointmentSlots = selectedSlots
    .flatMap((slot, periodIndex) => generateAppointmentSlots(slot).map((appointment) => ({
      ...appointment,
      periodIndex,
      recurringUnavailable: selectedDay?.unavailableSlots.includes(appointment.startAt) ?? false,
      unavailable: selectedUnavailableStarts.has(appointment.startAt),
    })))
    .sort((left, right) => toMinutes(left.startAt) - toMinutes(right.startAt))
  const selectedUnavailable = selectedSlots.flatMap((slot) => generateAppointmentSlots(slot)
    .filter((appointment) => selectedUnavailableStarts.has(appointment.startAt))
    .map((appointment) => `${timeLabel(appointment.startAt)}–${timeLabel(appointment.endAt)}`))
  const selectedInRange = selectedDate >= effectiveFrom && (!effectiveThrough || selectedDate <= effectiveThrough)

  return (
    <div className="doctor-schedule-calendar">
      <div className="doctor-schedule-calendar-head">
        <div>
          <h3>Availability calendar</h3>
          <p>Review your recurring time slots and blocked dates by month.</p>
        </div>
        <div className="doctor-schedule-calendar-nav" aria-label="Calendar navigation">
          <button type="button" className="secondary-button" onClick={() => moveMonth(-1)} aria-label="Previous month">‹</button>
          <strong>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
          <button type="button" className="secondary-button" onClick={() => moveMonth(1)} aria-label="Next month">›</button>
          <button type="button" className="secondary-button" onClick={showToday}>Today</button>
        </div>
      </div>

      {loading ? (
        <div className="empty-state"><LoadingIndicator label="Loading your calendar" /></div>
      ) : (
        <>
          {blockedSlotsError && <p className="doctor-schedule-calendar-error" role="alert">Could not load blocked time slots: {blockedSlotsError}</p>}
          <div className="doctor-schedule-calendar-scroll">
            <div className="doctor-schedule-calendar-grid">
              {dayNames.map((day) => <div className="doctor-schedule-calendar-weekday" key={day}>{day.slice(0, 3)}</div>)}
              {dates.map((date) => {
                const key = dateKey(date)
                const blocked = blockedDates.find((item) => item.date === key)
                const daySchedule = weekly.find((day) => day.dayOfWeek === date.getDay())
                const daySlots = daySchedule?.slots ?? []
                const inRange = key >= effectiveFrom && (!effectiveThrough || key <= effectiveThrough)
                const available = inRange && !blocked ? daySlots : []
                const dateBlockedStarts = calendarBlockedSlots
                  .filter((slot) => slot.date === key)
                  .map((slot) => slot.startAt)
                const dayCount = daySchedule ? dayAppointmentCount(daySchedule, dateBlockedStarts) : 0
                const unavailableStarts = new Set([...(daySchedule?.unavailableSlots ?? []), ...dateBlockedStarts])
                const unavailableCount = daySchedule?.slots.reduce((count, slot) => count + generateAppointmentSlots(slot)
                  .filter((appointment) => unavailableStarts.has(appointment.startAt)).length, 0) ?? 0
                const classes = [
                  'doctor-schedule-calendar-day',
                  date.getMonth() !== month.getMonth() ? 'outside' : '',
                  key === selectedDate ? 'selected' : '',
                  key === dateKey(new Date()) ? 'today' : '',
                  blocked ? 'blocked' : '',
                  available.length ? 'available' : '',
                ].filter(Boolean).join(' ')
                const details = blocked
                  ? `blocked${blocked.reason ? `: ${blocked.reason}` : ''}`
                  : available.length
                    ? `${dayCount} appointments available${unavailableCount ? `, ${unavailableCount} blocked` : ''}`
                    : 'unavailable'

                return (
                  <button
                    type="button"
                    className={classes}
                    key={key}
                    onClick={() => selectDate(date)}
                    aria-haspopup="dialog"
                    aria-label={`${date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, ${details}`}
                    aria-pressed={key === selectedDate}
                  >
                    <time dateTime={key}>{date.getDate()}</time>
                    {blocked ? (
                      <span className="doctor-schedule-calendar-blocked">Blocked</span>
                    ) : available.length ? (
                      <span className="doctor-schedule-calendar-slots">
                        {available.slice(0, 2).map((slot, index) => (
                          <span key={index}>{timeLabel(slot.startAt)}–{timeLabel(slot.endAt)}</span>
                        ))}
                        {available.length > 2 && <span>+{available.length - 2} more</span>}
                        {unavailableCount > 0 && <span className="doctor-schedule-calendar-unavailable">{unavailableCount} unavailable</span>}
                      </span>
                    ) : (
                      <span className="doctor-schedule-calendar-off">{inRange ? 'Unavailable' : 'Outside range'}</span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="doctor-schedule-calendar-legend" aria-label="Calendar legend">
            <span><i className="available" />Available</span>
            <span><i className="blocked" />Blocked date</span>
            <span><i className="unavailable" />Unavailable</span>
          </div>
          <section className="doctor-schedule-calendar-detail" aria-live="polite">
            <div>
              <span>Selected date</span>
              <h4>{selected.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</h4>
            </div>
            {selectedBlock ? (
              <p className="doctor-schedule-calendar-detail-status blocked">
                Blocked{selectedBlock.reason ? ` · ${selectedBlock.reason}` : ''}
              </p>
            ) : !selectedInRange ? (
              <p className="doctor-schedule-calendar-detail-status">Outside the schedule’s effective date range.</p>
            ) : selectedSlots.length ? (
              <div>
                <div className="doctor-schedule-calendar-detail-slots">
                  {selectedSlots.map((slot, index) => (
                    <span key={index}>{timeLabel(slot.startAt)}–{timeLabel(slot.endAt)} · {slot.slotMinutes} min appointments</span>
                  ))}
                </div>
                {selectedUnavailable.length > 0 && (
                  <p className="doctor-schedule-calendar-detail-status blocked">
                    Unavailable appointments: {selectedUnavailable.join(', ')}
                  </p>
                )}
              </div>
            ) : (
              <p className="doctor-schedule-calendar-detail-status">No working hours scheduled.</p>
            )}
          </section>
          <p className="doctor-schedule-calendar-note">Calendar reflects your current schedule, including unsaved edits.</p>
        </>
      )}
      {datePopupOpen && (
        <div className="doctor-schedule-slot-dialog-backdrop" role="presentation" onClick={() => setDatePopupOpen(false)}>
          <section
            className="doctor-schedule-slot-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="doctor-schedule-slot-dialog-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="doctor-schedule-slot-dialog-head">
              <div>
                <span>Appointment availability</span>
                <h3 id="doctor-schedule-slot-dialog-title">
                  {selected.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                </h3>
                <p>Disable or reopen individual slots for this date.</p>
              </div>
              <button type="button" className="doctor-schedule-slot-dialog-close" onClick={() => setDatePopupOpen(false)} aria-label="Close appointment slots">
                ×
              </button>
            </header>

            {loadingBlockedSlots ? (
              <div className="empty-state"><LoadingIndicator label="Loading appointment slots" /></div>
            ) : blockedSlotsError ? (
              <p className="doctor-schedule-calendar-error" role="alert">Could not load blocked time slots: {blockedSlotsError}</p>
            ) : dateSlotError ? (
              <p className="doctor-schedule-calendar-error" role="alert">{dateSlotError}</p>
            ) : selectedBlock ? (
              <div className="doctor-schedule-empty">
                <strong>This date is blocked for the full day</strong>
                <p>{selectedBlock.reason || 'Remove it from Blocked dates to manage individual appointment times.'}</p>
              </div>
            ) : !selectedInRange ? (
              <div className="doctor-schedule-empty">
                <strong>This date is outside the schedule range</strong>
                <p>No appointment slots are available on this date.</p>
              </div>
            ) : selectedAppointmentSlots.length === 0 ? (
              <div className="doctor-schedule-empty">
                <strong>No working hours scheduled for this date</strong>
                <p>Set up the matching weekday in Weekly schedule to create appointment slots.</p>
              </div>
            ) : (
              <section className="doctor-schedule-generated">
                <div className="doctor-schedule-generated-head">
                  <div>
                    <h4>Appointment slots</h4>
                    <p>{selectedAppointmentSlots.length} generated · Changes save immediately for this date only.</p>
                  </div>
                  <span>{selectedAppointmentSlots.filter((slot) => !slot.unavailable).length} available</span>
                </div>
                <div className="doctor-schedule-generated-grid">
                  {selectedAppointmentSlots.map((appointment) => (
                    <button
                      type="button"
                      key={`${appointment.periodIndex}-${appointment.startAt}`}
                      className={`doctor-schedule-appointment${appointment.unavailable ? ' unavailable' : ''}`}
                      onClick={() => void toggleDateSlot(appointment.startAt)}
                      aria-pressed={appointment.unavailable}
                      disabled={savingDateSlot || appointment.recurringUnavailable}
                    >
                      <strong>{timeLabel(appointment.startAt)}–{timeLabel(appointment.endAt)}</strong>
                      <span>{appointment.unavailable ? 'Unavailable' : 'Available'}</span>
                      <small>
                        {appointment.recurringUnavailable ? 'Unavailable every week' : appointment.unavailable ? 'Click to reopen' : 'Click to block'}
                      </small>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </section>
        </div>
      )}
      {pendingSlotReopen && (
        <ConfirmDialog
          title="Reopen this appointment slot?"
          description={`${timeLabel(pendingSlotReopen.startAt)} on ${new Date(`${pendingSlotReopen.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} will become available for booking.`}
          confirmLabel="Reopen slot"
          busy={savingDateSlot}
          busyLabel="Reopening…"
          onCancel={() => setPendingSlotReopen(null)}
          onConfirm={() => void confirmSlotReopen()}
        />
      )}
    </div>
  )
}
