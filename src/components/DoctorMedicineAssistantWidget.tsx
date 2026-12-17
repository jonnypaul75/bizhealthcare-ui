import { useEffect, useRef, useState, type FormEvent } from 'react'
import { askDoctorMedicineAssistant } from '../api'
import { DoctorMedicineAssistantVoiceSession } from './doctorMedicineAssistantVoice'
import '../styles/doctor-medicine-assistant.css'

type ChatMessage = {
  id: number
  role: 'doctor' | 'assistant'
  text: string
}

export function DoctorMedicineAssistantWidget() {
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [dailyLimitReached, setDailyLimitReached] = useState(false)
  const [listening, setListening] = useState(false)
  const [voiceConnecting, setVoiceConnecting] = useState(false)
  const [voiceResponding, setVoiceResponding] = useState(false)
  const nextId = useRef(1)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const voiceSessionRef = useRef<DoctorMedicineAssistantVoiceSession | null>(null)
  const voiceUserMessageIdRef = useRef<number | null>(null)
  const voiceAssistantMessageIdRef = useRef<number | null>(null)
  const voiceQuestionDraftRef = useRef<string | null>(null)

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (open) return
    const voiceSession = voiceSessionRef.current
    voiceSessionRef.current = null
    if (voiceSession) {
      void voiceSession.close().catch((closeError: unknown) => {
        setError(closeError instanceof Error ? closeError.message : 'Could not close the voice connection.')
      })
    }
    voiceUserMessageIdRef.current = null
    voiceAssistantMessageIdRef.current = null
    restoreQuestionDraft()
    setListening(false)
    setVoiceConnecting(false)
    setVoiceResponding(false)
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

  async function askQuestion(submittedQuestion: string) {
    const normalizedQuestion = submittedQuestion.trim()
    if (!normalizedQuestion || sending || dailyLimitReached) return

    setQuestion('')
    setError('')
    setMessages((current) => [...current, {
      id: nextId.current++,
      role: 'doctor',
      text: normalizedQuestion,
    }])
    setSending(true)
    try {
      const result = await askDoctorMedicineAssistant(normalizedQuestion)
      const assistantMessage: ChatMessage = {
        id: nextId.current++,
        role: 'assistant',
        text: result.answer,
      }
      setMessages((current) => [...current, assistantMessage])
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : 'Could not get a clinical information response.'
      setError(message)
      if (message.toLowerCase().includes('daily clinical assistant message limit')) setDailyLimitReached(true)
    } finally {
      setSending(false)
    }
  }

  function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void askQuestion(question)
  }

  function restoreQuestionDraft() {
    if (voiceQuestionDraftRef.current === null) return
    setQuestion(voiceQuestionDraftRef.current)
    voiceQuestionDraftRef.current = null
  }

  function getVoiceSession() {
    if (voiceSessionRef.current && !voiceSessionRef.current.isClosed) return voiceSessionRef.current

    const voiceSession = new DoctorMedicineAssistantVoiceSession({
      onUserTranscription: (text) => {
        setQuestion(text)
        let messageId = voiceUserMessageIdRef.current
        if (messageId === null) {
          const newMessageId = nextId.current++
          voiceUserMessageIdRef.current = newMessageId
          setMessages((current) => [...current, { id: newMessageId, role: 'doctor', text }])
          return
        }
        setMessages((current) => current.map((message) => message.id === messageId ? { ...message, text } : message))
      },
      onAssistantTranscription: (text) => {
        if (!text) return
        let messageId = voiceAssistantMessageIdRef.current
        if (messageId === null) {
          const newMessageId = nextId.current++
          voiceAssistantMessageIdRef.current = newMessageId
          setMessages((current) => [...current, { id: newMessageId, role: 'assistant', text }])
          return
        }
        setMessages((current) => current.map((message) => message.id === messageId
          ? { ...message, text: message.text + text }
          : message))
      },
      onTurnComplete: () => {
        voiceUserMessageIdRef.current = null
        voiceAssistantMessageIdRef.current = null
        restoreQuestionDraft()
        setVoiceResponding(false)
        const voiceSession = voiceSessionRef.current
        if (voiceSession) {
          void voiceSession.stop().then(() => setListening(false)).catch((stopError: unknown) => {
            setError(stopError instanceof Error ? stopError.message : 'Could not stop the microphone.')
            setListening(false)
          })
        }
      },
      onError: (message) => {
        setError(message)
        restoreQuestionDraft()
        setVoiceResponding(false)
        if (message.toLowerCase().includes('daily clinical assistant message limit')) {
          setDailyLimitReached(true)
          const voiceSession = voiceSessionRef.current
          if (voiceSession) {
            void voiceSession.stop().then(() => setListening(false)).catch((stopError: unknown) => {
              setError(stopError instanceof Error ? stopError.message : 'Could not stop the microphone.')
              setListening(false)
            })
          }
        }
      },
      onConnectionClosed: () => {
        setListening(false)
        setVoiceConnecting(false)
        setVoiceResponding(false)
        restoreQuestionDraft()
      },
    })
    voiceSessionRef.current = voiceSession
    return voiceSession
  }

  async function toggleVoiceCapture() {
    if (dailyLimitReached || sending || voiceConnecting || voiceResponding) return
    setError('')

    try {
      if (listening) {
        setVoiceResponding(true)
        await voiceSessionRef.current?.stop()
        setListening(false)
      } else {
        setVoiceConnecting(true)
        voiceQuestionDraftRef.current = question
        await getVoiceSession().start()
        setListening(true)
      }
    } catch (voiceError: unknown) {
      const message = voiceError instanceof Error ? voiceError.message : 'Could not start voice chat.'
      setError(message)
      if (message.toLowerCase().includes('daily clinical assistant message limit')) {
        setDailyLimitReached(true)
      }
      setListening(false)
      setVoiceResponding(false)
      restoreQuestionDraft()
    } finally {
      setVoiceConnecting(false)
    }
  }

  const voiceInputSupported = typeof window !== 'undefined'
    && typeof navigator.mediaDevices?.getUserMedia === 'function'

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
            <p><span className={`doctor-medicine-assistant-status-dot${listening ? ' is-listening' : ''}`} />{voiceConnecting ? 'Connecting to voice assistant' : listening ? 'Listening to your question' : voiceResponding ? 'Preparing your voice response' : 'Ready for general clinical questions'}</p>
            <div className="doctor-medicine-assistant-voice">
              <button
                type="button"
                className={`doctor-medicine-assistant-mic${listening ? ' is-listening' : ''}`}
                onClick={toggleVoiceCapture}
                disabled={sending || dailyLimitReached || voiceConnecting || voiceResponding || !voiceInputSupported}
                aria-label={listening ? 'Stop listening' : voiceInputSupported ? 'Start voice chat' : 'Microphone is not supported in this browser'}
                aria-pressed={listening}
                title={voiceInputSupported ? (listening ? 'Stop listening' : 'Start talking') : 'Microphone is not supported in this browser'}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="9" y="3" width="6" height="12" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" />
                </svg>
              </button>
              <span>{voiceConnecting ? 'Connecting…' : listening ? 'Listening… tap to stop' : voiceResponding ? 'Preparing response…' : dailyLimitReached ? 'Daily question limit reached' : voiceInputSupported ? 'Start talking' : 'Microphone is not supported in this browser'}</span>
            </div>
          </section>
          <section className="doctor-medicine-assistant-conversation" aria-label="Conversation">
            <div className="doctor-medicine-assistant-conversation-heading">
              <strong>Conversation</strong>
              <span>{voiceConnecting ? 'Connecting' : listening ? 'Listening' : voiceResponding ? 'Responding' : 'Online'}</span>
            </div>
            <div className="doctor-medicine-assistant-log" ref={logRef} role="log" aria-live="polite" aria-relevant="additions">
              {messages.map((message) => (
                <div className={`doctor-medicine-assistant-message is-${message.role}`} key={message.id}>
                  <span>{message.role === 'doctor' ? 'You' : 'Clinical assistant'}</span>
                  <p>{message.text}</p>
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
                placeholder={dailyLimitReached ? 'Daily question limit reached' : 'Type your clinical question…'}
                maxLength={1200}
                rows={1}
                disabled={sending || dailyLimitReached || listening || voiceConnecting || voiceResponding}
              />
              <button type="submit" disabled={sending || dailyLimitReached || listening || voiceConnecting || voiceResponding || !question.trim()} aria-label="Send question">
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
