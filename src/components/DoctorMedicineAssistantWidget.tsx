import { useEffect, useRef, useState, type FormEvent } from 'react'
import { askDoctorMedicineAssistant } from '../api'
import '../styles/doctor-medicine-assistant.css'

type ChatMessage = {
  id: number
  role: 'doctor' | 'assistant'
  text: string
}

const introMessage: ChatMessage = {
  id: 0,
  role: 'assistant',
  text: 'Ask about medicines, their uses, adverse effects, contraindications, or interactions. Do not include patient-identifying details.',
}

export function DoctorMedicineAssistantWidget() {
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([introMessage])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const nextId = useRef(1)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (open && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [messages, sending, open])

  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [open])

  async function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const submittedQuestion = question.trim()
    if (!submittedQuestion || sending) return

    setQuestion('')
    setError('')
    setMessages((current) => [...current, {
      id: nextId.current++,
      role: 'doctor',
      text: submittedQuestion,
    }])
    setSending(true)
    try {
      const result = await askDoctorMedicineAssistant(submittedQuestion)
      setMessages((current) => [...current, {
        id: nextId.current++,
        role: 'assistant',
        text: result.answer,
      }])
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not get a medicine information response.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="doctor-medicine-assistant">
      {open && (
        <section className="doctor-medicine-assistant-window" role="dialog" aria-modal="false" aria-labelledby="doctor-medicine-assistant-title">
          <header className="doctor-medicine-assistant-header">
            <div className="doctor-medicine-assistant-brand">
              <span className="doctor-medicine-assistant-mark" aria-hidden="true">+</span>
              <span>
                <strong id="doctor-medicine-assistant-title">Medicine assistant</strong>
                <small>Medicine information for clinicians</small>
              </span>
            </div>
            <button type="button" className="doctor-medicine-assistant-close" onClick={() => setOpen(false)} aria-label="Close medicine assistant">×</button>
          </header>
          <div className="doctor-medicine-assistant-disclaimer">
            AI-generated reference only. Verify against current prescribing information and clinical references.
          </div>
          <div className="doctor-medicine-assistant-log" ref={logRef} role="log" aria-live="polite" aria-relevant="additions">
            {messages.map((message) => (
              <div className={`doctor-medicine-assistant-message is-${message.role}`} key={message.id}>
                <span>{message.role === 'doctor' ? 'You' : 'Medicine assistant'}</span>
                <p>{message.text}</p>
              </div>
            ))}
            {sending && <p className="doctor-medicine-assistant-thinking" role="status">Checking medicine information…</p>}
          </div>
          {error && <p className="doctor-medicine-assistant-error" role="alert">{error}</p>}
          <form className="doctor-medicine-assistant-form" onSubmit={(event) => void submitQuestion(event)}>
            <label className="sr-only" htmlFor="doctor-medicine-assistant-question">Ask a medicine question</label>
            <textarea
              id="doctor-medicine-assistant-question"
              ref={inputRef}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="Ask a medicine-related question…"
              maxLength={1200}
              rows={2}
              disabled={sending}
            />
            <button type="submit" disabled={sending || !question.trim()} aria-label="Send question">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 2 11 13" /><path d="m22 2-7 20-4-9-9-4Z" />
              </svg>
            </button>
          </form>
        </section>
      )}
      <button
        type="button"
        className={`doctor-medicine-assistant-launcher${open ? ' is-open' : ''}`}
        aria-label={open ? 'Close medicine assistant' : 'Open medicine assistant'}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? <span aria-hidden="true">×</span> : <><span className="doctor-medicine-assistant-mark" aria-hidden="true">+</span><span>Medicine help</span></>}
      </button>
    </div>
  )
}
