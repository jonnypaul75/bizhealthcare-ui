export type ScheduleSlotInput = {
  startAt: string | null
  endAt: string | null
  breakStartAt: string | null
  breakEndAt: string | null
  slotMinutes: number
  bufferMinutes: number
}

function toMinutes(value: string) {
  const [hours, minutes] = value.slice(0, 5).split(':').map(Number)
  return (hours || 0) * 60 + (minutes || 0)
}

function fromMinutes(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
}

export function generateAppointmentSlots(slot: ScheduleSlotInput) {
  const duration = slot.slotMinutes
  const step = duration + slot.bufferMinutes
  if (!slot.startAt || !slot.endAt || duration <= 0 || step <= 0) return []

  const end = toMinutes(slot.endAt)
  const breakStart = slot.breakStartAt ? toMinutes(slot.breakStartAt) : null
  const breakEnd = slot.breakEndAt ? toMinutes(slot.breakEndAt) : null
  const appointments: { startAt: string; endAt: string }[] = []
  let current = toMinutes(slot.startAt)

  while (current + duration <= end) {
    const appointmentEnd = current + duration
    if (breakStart !== null && breakEnd !== null && current < breakEnd && appointmentEnd > breakStart) {
      current = Math.max(current + step, breakEnd)
      continue
    }

    appointments.push({ startAt: fromMinutes(current), endAt: fromMinutes(appointmentEnd) })
    current += step
  }
  return appointments
}
