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
  text: 'Ask general clinical questions, including about medicines, diagnostic tests, and imaging such as X-rays. Do not include patient-identifying details or ask for patient-specific diagnosis or treatment.',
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
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  const [speakingMessageId, setSpeakingMessageId] = useState<number | null>(null)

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

  useEffect(() => {
    if (open || !activeUtteranceRef.current || !('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    activeUtteranceRef.current = null
    setSpeakingMessageId(null)
  }, [open])

  useEffect(() => () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  }, [])

  function toggleSpeech(message: ChatMessage) {
    if (!('speechSynthesis' in window)) return

    if (speakingMessageId === message.id) {
      window.speechSynthesis.cancel()
      activeUtteranceRef.current = null
      setSpeakingMessageId(null)
      return
    }

    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(message.text)
    activeUtteranceRef.current = utterance
    setSpeakingMessageId(message.id)
    utterance.onend = () => {
      if (activeUtteranceRef.current !== utterance) return
      activeUtteranceRef.current = null
      setSpeakingMessageId(null)
    }
    utterance.onerror = (event) => {
      if (activeUtteranceRef.current !== utterance) return
      activeUtteranceRef.current = null
      setSpeakingMessageId(null)
      if (event.error !== 'canceled' && event.error !== 'interrupted') {
        setError('Could not play the response aloud.')
      }
    }

    try {
      window.speechSynthesis.speak(utterance)
    } catch {
      activeUtteranceRef.current = null
      setSpeakingMessageId(null)
      setError('Could not play the response aloud.')
    }
  }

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
      setError(requestError instanceof Error ? requestError.message : 'Could not get a clinical information response.')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className={`doctor-medicine-assistant${open ? ' is-open' : ''}`}>
      {open && (
        <section className="doctor-medicine-assistant-window" role="dialog" aria-modal="false" aria-labelledby="doctor-medicine-assistant-title">
          <header className="doctor-medicine-assistant-header">
            <div className="doctor-medicine-assistant-brand">
              <span className="doctor-medicine-assistant-mark" aria-hidden="true">✦</span>
              <span>
                <strong id="doctor-medicine-assistant-title">BIZSUITE AI</strong>
                <small>Clinical assistant</small>
              </span>
            </div>
            <div className="doctor-medicine-assistant-header-actions">
              <span className="doctor-medicine-assistant-online-dot" aria-label="Ready" title="Ready" />
              <button type="button" className="doctor-medicine-assistant-close" onClick={() => setOpen(false)} aria-label="Minimize clinical assistant">−</button>
            </div>
          </header>
          <section className="doctor-medicine-assistant-welcome">
            <h2>How can I help today?</h2>
            <p><span className="doctor-medicine-assistant-status-dot" />Ready for general clinical questions</p>
          </section>
          <section className="doctor-medicine-assistant-conversation" aria-label="Conversation">
            <div className="doctor-medicine-assistant-conversation-heading">
              <strong>Conversation</strong>
              <span>Online</span>
            </div>
            <div className="doctor-medicine-assistant-log" ref={logRef} role="log" aria-live="polite" aria-relevant="additions">
              {messages.map((message) => (
                <div className={`doctor-medicine-assistant-message is-${message.role}`} key={message.id}>
                  <span>{message.role === 'doctor' ? 'You' : 'Clinical assistant'}</span>
                  <p>{message.text}</p>
                  {message.role === 'assistant' && 'speechSynthesis' in window && (
                    <button
                      type="button"
                      className="doctor-medicine-assistant-speak"
                      onClick={() => toggleSpeech(message)}
                      aria-label={speakingMessageId === message.id ? 'Stop speaking response' : 'Speak response aloud'}
                      aria-pressed={speakingMessageId === message.id}
                    >
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M11 5 6 9H3v6h3l5 4z" />
                        {speakingMessageId === message.id
                          ? <><path d="m17 9-5 6" /><path d="m12 9 5 6" /></>
                          : <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a10 10 0 0 1 0 14" /></>}
                      </svg>
                      {speakingMessageId === message.id ? 'Stop' : 'Speak'}
                    </button>
                  )}
                </div>
              ))}
              {sending && <p className="doctor-medicine-assistant-thinking" role="status">Preparing clinical information…</p>}
            </div>
            {error && <p className="doctor-medicine-assistant-error" role="alert">{error}</p>}
            <form className="doctor-medicine-assistant-form" onSubmit={(event) => void submitQuestion(event)}>
              <label className="sr-only" htmlFor="doctor-medicine-assistant-question">Ask a clinical question</label>
              <textarea
                id="doctor-medicine-assistant-question"
                ref={inputRef}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.shiftKey || event.repeat || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  event.currentTarget.form?.requestSubmit()
                }}
                placeholder="Type your clinical question…"
                maxLength={1200}
                rows={1}
                disabled={sending}
              />
              <button type="submit" disabled={sending || !question.trim()} aria-label="Send question">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M22 2 11 13" /><path d="m22 2-7 20-4-9-9-4Z" />
                </svg>
              </button>
            </form>
            <footer className="doctor-medicine-assistant-footer">
              <span>General clinical reference only. Verify with authoritative sources.</span>
              <span>✦ Powered by <strong>BizSuite AI</strong></span>
            </footer>
          </section>
        </section>
      )}
      <button
        type="button"
        className={`doctor-medicine-assistant-launcher${open ? ' is-open' : ''}`}
        aria-label={open ? 'Close clinical assistant' : 'Open clinical assistant'}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {open
          ? <span aria-hidden="true">×</span>
          : (
            <svg className="doctor-medicine-assistant-ai-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3Z" />
              <path d="M19 3v4M21 5h-4" />
            </svg>
          )}
      </button>
    </div>
  )
}
