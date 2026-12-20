import { useEffect, useRef, useState } from 'react'
import { useRoute } from '../../routing'
import '../../styles/pages/doctor-prescription-voice-demo.css'

type SpeechResult = { isFinal: boolean; 0: { transcript: string } }
type SpeechEvent = { resultIndex: number; results: ArrayLike<SpeechResult> }
type SpeechErrorEvent = { error: string }
type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onresult: ((event: SpeechEvent) => void) | null
  onerror: ((event: SpeechErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike

function speechConstructor(): SpeechRecognitionConstructor | undefined {
  const speechWindow = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition
}

function appendTranscript(current: string, next: string) {
  const text = next.trim()
  if (!text) return current
  return current.trim() ? `${current.trim()} ${text}` : text
}

export function DoctorPrescriptionVoiceDemoScreen() {
  const { navigate } = useRoute()
  const [transcript, setTranscript] = useState('')
  const [interimTranscript, setInterimTranscript] = useState('')
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const transcriptRef = useRef<HTMLDivElement>(null)
  const recognitionAvailable = Boolean(speechConstructor())

  useEffect(() => {
    const transcriptElement = transcriptRef.current
    if (transcriptElement) transcriptElement.scrollTop = transcriptElement.scrollHeight
  }, [transcript, interimTranscript])

  useEffect(() => () => {
    recognitionRef.current?.abort()
    recognitionRef.current = null
  }, [])

  function startListening() {
    const Constructor = speechConstructor()
    if (!Constructor) {
      setError('Voice recognition is not available in this browser.')
      return
    }

    setError('')
    const recognition = new Constructor()
    recognition.lang = 'en-IN'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onstart = () => setListening(true)
    recognition.onresult = (event) => {
      let finalText = ''
      let interimText = ''
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        if (result.isFinal) finalText += result[0].transcript
        else interimText += result[0].transcript
      }
      if (finalText.trim()) setTranscript((current) => appendTranscript(current, finalText))
      setInterimTranscript(interimText.trim())
    }
    recognition.onerror = (event) => {
      setListening(false)
      if (event.error === 'aborted') return
      setError(event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Allow microphone access in your browser and try again.'
        : 'Speech recognition stopped. Please try again.')
    }
    recognition.onend = () => {
      setListening(false)
      setInterimTranscript('')
      if (recognitionRef.current === recognition) recognitionRef.current = null
    }
    recognitionRef.current = recognition

    try {
      recognition.start()
    } catch {
      recognitionRef.current = null
      setListening(false)
      setError('Voice recognition could not start. Please try again.')
    }
  }

  function stopListening() {
    recognitionRef.current?.stop()
  }

  function clearTranscript() {
    recognitionRef.current?.abort()
    recognitionRef.current = null
    setListening(false)
    setTranscript('')
    setInterimTranscript('')
    setError('')
  }

  return (
    <div className="doctor-prescription voice-prescription-demo">
      <header className="doctor-prescription-toolbar voice-prescription-demo-toolbar">
        <button type="button" className="secondary-button" onClick={() => navigate('/doctor/rx')}>
          Back to prescriptions
        </button>
        <div className="doctor-prescription-heading">
          <strong>Voice transcription</strong>
        </div>
        <button type="button" className="secondary-button" onClick={clearTranscript}>Clear text</button>
      </header>

      <section className="voice-prescription-demo-panel" aria-label="Voice transcription">
        <div className="voice-prescription-demo-panel-heading">
          <strong>Spoken text</strong>
          <span>{listening ? 'Listening' : 'Ready'}</span>
        </div>
        <div className="voice-prescription-demo-transcript" ref={transcriptRef} aria-live="polite">
          {transcript || interimTranscript ? (
            <p>
              {transcript}{transcript && interimTranscript ? ' ' : ''}
              <span className="voice-prescription-demo-interim">{interimTranscript}</span>
            </p>
          ) : (
            <p className="voice-prescription-demo-placeholder">Your spoken words will appear here.</p>
          )}
        </div>
        {error && <p className="voice-prescription-demo-error" role="alert">{error}</p>}
        <div className="voice-prescription-demo-controls">
          <button
            type="button"
            className={`voice-prescription-demo-mic${listening ? ' is-listening' : ''}`}
            onClick={listening ? stopListening : startListening}
            disabled={!recognitionAvailable}
            aria-label={listening ? 'Stop listening' : 'Start listening'}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" />
            </svg>
          </button>
          <strong>{listening ? 'Listening...' : recognitionAvailable ? 'Start listening' : 'Voice recognition unavailable'}</strong>
        </div>
      </section>
    </div>
  )
}
