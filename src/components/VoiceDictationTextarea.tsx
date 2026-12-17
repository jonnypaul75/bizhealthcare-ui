import { useEffect, useId, useRef, useState, type TextareaHTMLAttributes } from 'react'
import { processMicrophoneAudio } from '../api'
import { errorMessage } from '../format'

export type DictationAudioField =
  | 'chiefComplaint'
  | 'prescriptionNotes'
  | 'diagnosis'
  | 'advice'
  | 'privateNotes'

type VoiceDictationTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string
  onChange: (value: string) => void
  dictationLabel: string
  audioBlob?: Blob | null
  onAudioRecorded?: (audio: Blob) => void
  onBusyChange?: (busy: boolean) => void
  recordingDisabled?: boolean
  audioEnabled?: boolean
  maxRecordingSeconds?: number
  showAudioPlayback?: boolean
}

export function VoiceDictationTextarea({
  value,
  onChange,
  dictationLabel,
  audioBlob: savedAudioBlob,
  onAudioRecorded,
  onBusyChange,
  recordingDisabled = false,
  audioEnabled = true,
  maxRecordingSeconds = 200,
  showAudioPlayback = true,
  ...textareaProps
}: VoiceDictationTextareaProps) {
  const [recording, setRecording] = useState(false)
  const [starting, setStarting] = useState(false)
  const [paused, setPaused] = useState(false)
  const [transcribing, setTranscribing] = useState(false)
  const [translation, setTranslation] = useState('')
  const [translationOpen, setTranslationOpen] = useState(false)
  const [copyStatus, setCopyStatus] = useState('')
  const [elapsedMs, setElapsedMs] = useState(0)
  const [audioUrl, setAudioUrl] = useState('')
  const [recordedAudio, setRecordedAudio] = useState<Blob | null>(savedAudioBlob ?? null)
  const [error, setError] = useState('')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<number | null>(null)
  const startedAtRef = useRef(0)
  const accumulatedMsRef = useRef(0)
  const mountedRef = useRef(false)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const onAudioRecordedRef = useRef(onAudioRecorded)
  const onBusyChangeRef = useRef(onBusyChange)
  const translationTitleId = useId()
  const translationFieldId = useId()
  const translationTextId = useId()
  valueRef.current = value
  onChangeRef.current = onChange
  onAudioRecordedRef.current = onAudioRecorded
  onBusyChangeRef.current = onBusyChange

  function stopTimer() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }

  function stopStream(stream = streamRef.current) {
    stream?.getTracks().forEach((track) => track.stop())
    if (streamRef.current === stream) streamRef.current = null
  }

  function formatElapsed(milliseconds: number) {
    const totalSeconds = Math.floor(milliseconds / 1000)
    const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0')
    const seconds = String(totalSeconds % 60).padStart(2, '0')
    return `${minutes}:${seconds}`
  }

  function updateTimer() {
    const elapsedMs = accumulatedMsRef.current + Date.now() - startedAtRef.current
    setElapsedMs(elapsedMs)
    if (elapsedMs >= maxRecordingSeconds * 1000 && recorderRef.current?.state === 'recording') {
      stopRecording()
    }
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopTimer()
      const recorder = recorderRef.current
      if (recorder?.state === 'recording' || recorder?.state === 'paused') {
        recorder.ondataavailable = null
        recorder.onstop = null
        recorder.onerror = null
        recorder.stop()
      }
      stopStream()
    }
  }, [])

  useEffect(() => {
    setRecordedAudio(savedAudioBlob ?? null)
  }, [savedAudioBlob])

  useEffect(() => {
    onBusyChangeRef.current?.(starting || recording || transcribing)
  }, [starting, recording, transcribing])

  useEffect(() => {
    if (!recordedAudio) {
      setAudioUrl('')
      return
    }
    const url = URL.createObjectURL(recordedAudio)
    setAudioUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [recordedAudio])

  useEffect(() => {
    if (!translationOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTranslationOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [translationOpen])

  function showTranslation() {
    if (!translation) return
    setCopyStatus('')
    setTranslationOpen(true)
  }

  async function copyTranslation() {
    if (!translation) return
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.')
      await navigator.clipboard.writeText(translation)
      setCopyStatus('Copied to clipboard.')
    } catch (cause) {
      setCopyStatus(errorMessage(cause))
    }
  }

  async function startRecording() {
    if (recording || starting || transcribing) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording is not supported in this browser.')
      return
    }

    setError('')
    setStarting(true)
    let stream: MediaStream | null = null
    let recorder: MediaRecorder | null = null
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      streamRef.current = stream
      const supportedTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ]
      const mimeType = typeof MediaRecorder.isTypeSupported === 'function'
        ? supportedTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
        : ''
      const activeRecorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream)
      recorder = activeRecorder
      const chunks: Blob[] = []
      recorderRef.current = activeRecorder
      activeRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data)
      }
      activeRecorder.onerror = () => {
        stopTimer()
        stopStream(stream)
        if (recorderRef.current === activeRecorder) recorderRef.current = null
        if (mountedRef.current) {
          setRecording(false)
          setPaused(false)
          setError('Voice recording failed. Please try again.')
        }
      }
      activeRecorder.onstop = () => {
        stopTimer()
        stopStream(stream)
        if (!mountedRef.current || recorderRef.current !== activeRecorder) return
        recorderRef.current = null
        setRecording(false)
        setPaused(false)
        setElapsedMs(accumulatedMsRef.current)
        if (chunks.length === 0) {
          setError('No audio was recorded. Please try again.')
          return
        }

        const blob = new Blob(chunks, { type: activeRecorder.mimeType || mimeType || 'audio/webm' })
        setRecordedAudio(blob)
        onAudioRecordedRef.current?.(blob)
        setTranscribing(true)
        void processMicrophoneAudio(blob)
          .then((result) => {
            if (!mountedRef.current) return
            const current = valueRef.current.trim()
            onChangeRef.current([current, result.text].filter(Boolean).join(current ? '\n' : ''))
            if (result.englishTranslation) {
              setTranslation(result.englishTranslation)
              setCopyStatus('')
            }
          })
          .catch((cause: unknown) => {
            if (mountedRef.current) setError(errorMessage(cause))
          })
          .finally(() => {
            if (mountedRef.current) setTranscribing(false)
          })
      }

      activeRecorder.start(250)
      setTranslation('')
      setTranslationOpen(false)
      setCopyStatus('')
      accumulatedMsRef.current = 0
      startedAtRef.current = Date.now()
      setElapsedMs(0)
      stopTimer()
      timerRef.current = window.setInterval(updateTimer, 250)
      setRecording(true)
    } catch (cause) {
      stopTimer()
      stopStream(stream)
      if (recorderRef.current === recorder) recorderRef.current = null
      if (mountedRef.current) setError(errorMessage(cause))
    } finally {
      if (mountedRef.current) setStarting(false)
    }
  }

  function togglePause() {
    const recorder = recorderRef.current
    if (!recorder) return
    try {
      if (!paused && recorder.state === 'recording' && typeof recorder.pause === 'function') {
        accumulatedMsRef.current += Date.now() - startedAtRef.current
        stopTimer()
        recorder.pause()
        setElapsedMs(accumulatedMsRef.current)
        setPaused(true)
      } else if (paused && recorder.state === 'paused' && typeof recorder.resume === 'function') {
        recorder.resume()
        startedAtRef.current = Date.now()
        timerRef.current = window.setInterval(updateTimer, 250)
        setPaused(false)
      }
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive') return
    if (!paused && recorder.state === 'recording') {
      accumulatedMsRef.current += Date.now() - startedAtRef.current
    }
    stopTimer()
    setElapsedMs(accumulatedMsRef.current)
    try {
      recorder.stop()
    } catch (cause) {
      stopStream()
      recorderRef.current = null
      setRecording(false)
      setPaused(false)
      setError(errorMessage(cause))
    }
  }

  const statusText = starting
    ? 'Requesting microphone…'
    : transcribing
      ? 'Analyzing…'
      : recording
        ? paused
          ? `Paused — ${formatElapsed(elapsedMs)}`
          : `Recording… ${formatElapsed(elapsedMs)}`
        : error

  return (
    <div className={`voice-dictation-field${recording ? ' is-recording' : ''}${paused ? ' is-paused' : ''}${transcribing ? ' is-analyzing' : ''}`}>
      {transcribing && (
        <div className="voice-dictation-overlay" aria-hidden="true">
          <span className="voice-dictation-spinner" />
          <span className="voice-dictation-wave">
            <i /><i /><i /><i /><i />
          </span>
          <span className="voice-dictation-overlay-text">Analyzing…</span>
        </div>
      )}
      {audioEnabled && (
        <div className="voice-dictation-header">
        <p
          className={`voice-dictation-status${recording && !paused ? ' is-recording' : ''}${paused ? ' is-paused' : ''}${transcribing ? ' is-analyzing' : ''}${error ? ' is-error' : ''}`}
          role={error ? 'alert' : 'status'}
          aria-live="polite"
        >
          {statusText}
        </p>
        {recording && !paused && (
          <span className="voice-dictation-wave" aria-hidden="true">
            <i /><i /><i /><i /><i />
          </span>
        )}
        <div className="voice-dictation-controls">
          <button
            type="button"
            className="voice-dictation-control"
            onClick={() => void startRecording()}
            disabled={recordingDisabled || starting || recording || transcribing}
            title="Start"
            aria-label={`Start recording for ${dictationLabel}`}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11h-2z" /></svg>
          </button>
          <button
            type="button"
            className={`voice-dictation-control is-pause${paused ? ' is-resume' : ''}`}
            onClick={togglePause}
            disabled={!recording || transcribing || (paused ? typeof recorderRef.current?.resume !== 'function' : typeof recorderRef.current?.pause !== 'function')}
            title={paused ? 'Resume' : 'Pause'}
            aria-label={`${paused ? 'Resume' : 'Pause'} recording for ${dictationLabel}`}
          >
            {paused
              ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7L8 5z" /></svg>
              : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3v14H7V5zm7 0h3v14h-3V5z" /></svg>}
          </button>
          <button
            type="button"
            className="voice-dictation-control is-stop"
            onClick={stopRecording}
            disabled={!recording || transcribing}
            title="Stop"
            aria-label={`Stop recording for ${dictationLabel}`}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 7h10v10H7V7z" /></svg>
          </button>
        </div>
        </div>
      )}
      <textarea
        {...textareaProps}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {audioEnabled && audioUrl && (showAudioPlayback || translation) && (
        <div className="voice-dictation-audio">
          {showAudioPlayback && <audio controls preload="metadata" src={audioUrl} aria-label={`Recorded audio for ${dictationLabel}`} />}
          {translation && (
            <button
              type="button"
              className={`voice-dictation-translate${translationOpen ? ' is-open' : ''}`}
              onClick={showTranslation}
              title="English translation"
              aria-label={`Show English translation for ${dictationLabel}`}
              aria-expanded={translationOpen}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 8h8" /><path d="M9 4v4" /><path d="m13 16 4-8 4 8" /><path d="M14.5 13.5h5" /><path d="M5 12h6a4 4 0 0 1 4 4v1" />
              </svg>
            </button>
          )}
        </div>
      )}
      {audioEnabled && translationOpen && (
        <div className="voice-translation-overlay">
          <section className="voice-translation-card" role="dialog" aria-modal="true" aria-labelledby={translationTitleId} aria-describedby={`${translationFieldId} ${translationTextId}`}>
            <div className="voice-translation-top">
              <div>
                <h2 className="voice-translation-title" id={translationTitleId}>English translation</h2>
                <p className="voice-translation-field" id={translationFieldId}>{dictationLabel}</p>
              </div>
              <button
                type="button"
                className="voice-translation-close"
                onClick={() => setTranslationOpen(false)}
                aria-label="Close translation"
              >
                ×
              </button>
            </div>
            <p className="voice-translation-text" id={translationTextId}>{translation}</p>
            <div className="voice-translation-actions">
              <span className={`voice-translation-copy-status${copyStatus && copyStatus !== 'Copied to clipboard.' ? ' is-error' : ''}`} role="status" aria-live="polite">{copyStatus}</span>
              <button type="button" className="voice-translation-copy" onClick={() => void copyTranslation()}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
                </svg>
                Copy
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
