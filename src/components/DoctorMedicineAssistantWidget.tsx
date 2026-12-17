import { useEffect, useRef, useState, type FormEvent } from 'react'
import { askDoctorMedicineAssistant, getAiAssistantWidgetConfig } from '../api'
import { isTenantVoiceChatEnabled } from '../assistantWidgetConfig'
import '../styles/doctor-medicine-assistant.css'

type ChatMessage = {
  id: number
  role: 'doctor' | 'assistant'
  text: string
}

type SpeechRecognitionAlternativeLike = { transcript: string }
type SpeechRecognitionResultLike = ArrayLike<SpeechRecognitionAlternativeLike> & { isFinal: boolean }
type SpeechRecognitionResultListLike = ArrayLike<SpeechRecognitionResultLike>
type SpeechRecognitionEventLike = Event & { results: SpeechRecognitionResultListLike }
type SpeechRecognitionErrorEventLike = Event & { error: string }
type SpeechRecognitionLike = {
  lang: string
  interimResults: boolean
  continuous: boolean
  onstart: (() => void) | null
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start: () => void
  abort: () => void
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike
type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor
  webkitSpeechRecognition?: SpeechRecognitionConstructor
}

const introMessage: ChatMessage = {
  id: 0,
  role: 'assistant',
  text: 'Ask general clinical questions, including about medicines, diagnostic tests, and imaging such as X-rays. Do not include patient-identifying details or ask for patient-specific diagnosis or treatment.',
}

function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') return null
  const speechWindow = window as SpeechRecognitionWindow
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null
}

export function DoctorMedicineAssistantWidget() {
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([introMessage])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [voiceChatEnabled, setVoiceChatEnabled] = useState<boolean | null>(null)
  const [voiceSettingsError, setVoiceSettingsError] = useState('')
  const [listening, setListening] = useState(false)
  const nextId = useRef(1)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  const [speakingMessageId, setSpeakingMessageId] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    getAiAssistantWidgetConfig()
      .then((settings) => {
        if (active) setVoiceChatEnabled(isTenantVoiceChatEnabled(settings.config))
      })
      .catch((settingsError: unknown) => {
        if (!active) return
        setVoiceChatEnabled(false)
        setVoiceSettingsError(settingsError instanceof Error ? settingsError.message : 'Voice-chat settings could not be loaded.')
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (open) return
    const recognition = recognitionRef.current
    recognitionRef.current = null
    if (recognition) recognition.abort()
    setListening(false)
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
    recognitionRef.current?.abort()
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  }, [])

  function stopSpeaking() {
    if (!('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    activeUtteranceRef.current = null
    setSpeakingMessageId(null)
  }

  function speakResponse(messageId: number, text: string) {
    if (!('speechSynthesis' in window)) {
      setError('Speech output is not supported in this browser.')
      return
    }

    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    activeUtteranceRef.current = utterance
    setSpeakingMessageId(messageId)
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
    } catch (speechError: unknown) {
      activeUtteranceRef.current = null
      setSpeakingMessageId(null)
      setError(speechError instanceof Error ? `Could not play the response aloud: ${speechError.message}` : 'Could not play the response aloud.')
    }
  }

  function toggleSpeech(message: ChatMessage) {
    if (!voiceChatEnabled || !('speechSynthesis' in window)) return

    if (speakingMessageId === message.id) {
      window.speechSynthesis.cancel()
      activeUtteranceRef.current = null
      setSpeakingMessageId(null)
      return
    }

    speakResponse(message.id, message.text)
  }

  async function askQuestion(submittedQuestion: string, speakAnswer = false) {
    const normalizedQuestion = submittedQuestion.trim()
    if (!normalizedQuestion || sending) return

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
      if (speakAnswer && voiceChatEnabled) speakResponse(assistantMessage.id, assistantMessage.text)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not get a clinical information response.')
    } finally {
      setSending(false)
    }
  }

  function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void askQuestion(question)
  }

  function toggleVoiceCapture() {
    const currentRecognition = recognitionRef.current
    if (currentRecognition) {
      recognitionRef.current = null
      currentRecognition.abort()
      setListening(false)
      return
    }
    if (!voiceChatEnabled) return

    const SpeechRecognition = getSpeechRecognitionConstructor()
    if (!SpeechRecognition) {
      setError('Voice input is not supported in this browser.')
      return
    }
    if (!('speechSynthesis' in window)) {
      setError('Spoken responses are not supported in this browser.')
      return
    }

    setError('')
    stopSpeaking()
    let recognition: SpeechRecognitionLike
    try {
      recognition = new SpeechRecognition()
    } catch (recognitionError: unknown) {
      setError(recognitionError instanceof Error ? `Could not start voice input: ${recognitionError.message}` : 'Could not start voice input.')
      return
    }
    recognition.lang = navigator.language || 'en-US'
    recognition.interimResults = true
    recognition.continuous = false
    recognition.onstart = () => {
      if (recognitionRef.current === recognition) setListening(true)
    }
    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return
      let finalTranscript = ''
      let interimTranscript = ''
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index]
        const transcript = result[0]?.transcript ?? ''
        if (result.isFinal) finalTranscript += transcript
        else interimTranscript += transcript
      }
      setQuestion(`${finalTranscript}${interimTranscript}`)
      if (finalTranscript.trim()) {
        recognitionRef.current = null
        setListening(false)
        void askQuestion(finalTranscript, true)
      }
    }
    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return
      recognitionRef.current = null
      setListening(false)
      const errorMessages: Record<string, string> = {
        'not-allowed': 'Microphone access was denied.',
        'service-not-allowed': 'Voice recognition is not available.',
        'no-speech': 'No speech was detected. Try again.',
      }
      setError(errorMessages[event.error] ?? 'Voice input failed. Try again.')
    }
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return
      recognitionRef.current = null
      setListening(false)
    }
    recognitionRef.current = recognition
    try {
      recognition.start()
    } catch (recognitionError: unknown) {
      recognitionRef.current = null
      setListening(false)
      setError(recognitionError instanceof Error ? `Could not start voice input: ${recognitionError.message}` : 'Could not start voice input.')
    }
  }

  const voiceInputSupported = Boolean(getSpeechRecognitionConstructor())
    && typeof window !== 'undefined'
    && 'speechSynthesis' in window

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
            <p><span className={`doctor-medicine-assistant-status-dot${listening ? ' is-listening' : ''}`} />{listening ? 'Listening to your question' : 'Ready for general clinical questions'}</p>
            {voiceChatEnabled && (
              <div className="doctor-medicine-assistant-voice">
                <button
                  type="button"
                  className={`doctor-medicine-assistant-mic${listening ? ' is-listening' : ''}`}
                  onClick={toggleVoiceCapture}
                  disabled={sending || !voiceInputSupported}
                  aria-label={listening ? 'Stop listening' : voiceInputSupported ? 'Start voice chat' : 'Voice chat is not supported in this browser'}
                  aria-pressed={listening}
                  title={voiceInputSupported ? (listening ? 'Stop listening' : 'Start talking') : 'Voice chat is not supported in this browser'}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="9" y="3" width="6" height="12" rx="3" />
                    <path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" />
                  </svg>
                </button>
                <span>{listening ? 'Listening… tap to stop' : voiceInputSupported ? 'Start talking' : 'Voice chat is not supported in this browser'}</span>
                <small>Voice and text share your clinic’s daily question limit.</small>
              </div>
            )}
            {voiceChatEnabled === null && !voiceSettingsError && (
              <p className="doctor-medicine-assistant-voice-note">Checking clinic voice-chat settings…</p>
            )}
            {voiceChatEnabled === false && !voiceSettingsError && (
              <p className="doctor-medicine-assistant-voice-note">Voice chat is disabled in clinic settings.</p>
            )}
            {voiceSettingsError && (
              <p className="doctor-medicine-assistant-voice-error" role="alert">
                Voice chat is unavailable because clinic settings could not be loaded: {voiceSettingsError}
              </p>
            )}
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
                  {message.role === 'assistant' && voiceChatEnabled && 'speechSynthesis' in window && (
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
