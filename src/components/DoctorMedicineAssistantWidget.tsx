import { useEffect, useRef } from 'react'
import { API_URL, createDoctorMedicineAssistantVoiceTicket } from '../api'
import '../styles/doctor-medicine-assistant.css'

declare global {
  interface Window {
    bizSuiteDoctorMedicineAssistant?: {
      createVoiceTicket: () => Promise<string>
      copyToPrescription: (text: string) => boolean
    }
  }
}

export function DoctorMedicineAssistantWidget({ onCopyToPrescription }: {
  onCopyToPrescription: (text: string) => boolean
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const onCopyToPrescriptionRef = useRef(onCopyToPrescription)

  useEffect(() => {
    onCopyToPrescriptionRef.current = onCopyToPrescription
  }, [onCopyToPrescription])

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    const themeAccentColor = getComputedStyle(root).getPropertyValue('--accent').trim()
    const accentColor = /^#[0-9a-f]{6}$/i.test(themeAccentColor)
      ? themeAccentColor
      : '#991B1B'
    const ticketProvider = {
      createVoiceTicket: async () => {
        const result = await createDoctorMedicineAssistantVoiceTicket()
        return result.ticket
      },
      copyToPrescription: (text: string) => onCopyToPrescriptionRef.current(text),
    }
    window.bizSuiteDoctorMedicineAssistant = ticketProvider

    const stylesheet = document.createElement('link')
    stylesheet.rel = 'stylesheet'
    stylesheet.href = `${API_URL}/voice-chat/voice-chat.css`
    stylesheet.dataset.doctorMedicineAssistant = 'true'

    const script = document.createElement('script')
    const assetBaseUrl = new URL(import.meta.env.BASE_URL, window.location.origin)
    const scriptUrl = new URL('voice-chat/doctor-medicine-assistant-voice-chat.js', assetBaseUrl)
    scriptUrl.searchParams.set('v', '10')
    script.src = scriptUrl.toString()
    script.dataset.apiBaseUrl = API_URL
    script.dataset.widgetHtmlUrl = `${API_URL}/voice-chat/voice-chat.html`
    script.dataset.autoConnect = 'true'
    script.dataset.widgetConfig = JSON.stringify({
      assistantName: 'BIZSUITE AI',
      greeting: 'How can I help today?',
      poweredByName: 'BizSuite AI',
      accentColor,
      widgetWidth: 390,
      widgetHeight: 720,
      launcherPosition: 'bottom-right',
      enableTextChat: true,
      enableVoiceChat: true,
      enableBooking: false,
      enableLabBooking: false,
      previewOnly: true,
      doctorMedicineAssistant: true,
    })
    script.addEventListener('error', () => {
      if (!root.isConnected) return
      const error = document.createElement('p')
      error.className = 'doctor-medicine-assistant-load-error'
      error.setAttribute('role', 'alert')
      error.textContent = 'The clinical assistant could not load.'
      root.replaceChildren(error)
    })

    document.head.append(stylesheet, script)

    return () => {
      window.dispatchEvent(new Event('bizsuite:doctor-medicine-assistant-destroy'))
      script.remove()
      stylesheet.remove()
      root.replaceChildren()
      if (window.bizSuiteDoctorMedicineAssistant === ticketProvider) {
        delete window.bizSuiteDoctorMedicineAssistant
      }
    }
  }, [])

  return <div id="bizsuite-voice-chat" className="doctor-medicine-assistant" ref={rootRef} />
}
