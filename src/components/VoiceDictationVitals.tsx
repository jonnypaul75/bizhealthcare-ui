import { useEffect, useRef, useState } from 'react'
import { transcribeMicrophoneAudio } from '../api'
import { errorMessage } from '../format'

export type VitalsValues = {
  'Blood Pressure': string
  Pulse: string
  Temperature: string
  Weight: string
  Height: string
  'SpO₂': string
  'Respiratory Rate': string
}

type VoiceDictationVitalsProps = {
  onVitalsChange: (updates: Partial<VitalsValues>) => void
  maxRecordingSeconds?: number
}

const VITAL_ALIASES: Array<{ key: keyof VitalsValues; pattern: RegExp }> = [
  { key: 'Blood Pressure', pattern: /\bblood\s*pressure\b|\bbp\b/gi },
  { key: 'Pulse', pattern: /\bpulse\b|\bheart\s+rate\b/gi },
  { key: 'Temperature', pattern: /\btemperature\b|\btemp\b/gi },
  { key: 'Weight', pattern: /\bweight\b/gi },
  { key: 'Height', pattern: /\bheight\b/gi },
  { key: 'SpO₂', pattern: /spo2|sp\s*o\s*2|spo₂|oxygen\s+saturation|o2\s+saturation|saturation/gi },
  { key: 'Respiratory Rate', pattern: /\brespiratory\s+rate\b|\bbreathing\s+rate\b|\brespiration\s+rate\b|\brr\b/gi },
]

function normalizeVitalValue(value: string) {
  return value
    .replace(/\s*over\s*/i, '/')
    .replace(/\s*\/\s*/g, '/')
    .replace(/,/g, '.')
}

export function parseVitalsTranscript(transcript: string): Partial<VitalsValues> {
  const mentions: Array<{ key: keyof VitalsValues; start: number; end: number }> = []
  for (const alias of VITAL_ALIASES) {
    alias.pattern.lastIndex = 0
    let match = alias.pattern.exec(transcript)
    while (match) {
      mentions.push({ key: alias.key, start: match.index, end: match.index + match[0].length })
      match = alias.pattern.exec(transcript)
    }
  }
  mentions.sort((left, right) => left.start - right.start)

  const updates: Partial<VitalsValues> = {}
  if (mentions.length === 0) {
    const values = transcript.match(/-?\d+(?:[.,]\d+)?(?:\s*(?:\/|over)\s*-?\d+(?:[.,]\d+)?)?/gi) ?? []
    values.slice(0, VITAL_ALIASES.length).forEach((value, index) => {
      updates[VITAL_ALIASES[index].key] = normalizeVitalValue(value)
    })
    return updates
  }

  mentions.forEach((mention, index) => {
    const nextMention = mentions[index + 1]
    const valueText = transcript.slice(mention.end, nextMention?.start ?? transcript.length)
    const match = valueText.match(/-?\d+(?:[.,]\d+)?(?:\s*(?:\/|over)\s*-?\d+(?:[.,]\d+)?)?/i)
    if (!match) return
    updates[mention.key] = normalizeVitalValue(match[0])
  })
  return updates
}

export function VoiceDictationVitals({ onVitalsChange, maxRecordingSeconds = 200 }: VoiceDictationVitalsProps) {
  const [recording, setRecording] = useState(false)
  const [starting, setStarting] = useState(false)
  const [paused, setPaused] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<number | null>(null)
  const startedAtRef = useRef(0)
  const accumulatedMsRef = useRef(0)
  const mountedRef = useRef(false)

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
    const seconds = Math.floor(milliseconds / 1000)
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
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
      if (recorder && recorder.state !== 'inactive') {
        recorder.ondataavailable = null
        recorder.onstop = null
        recorder.onerror = null
        recorder.stop()
      }
      stopStream()
    }
  }, [])

  async function startRecording() {
    if (recording || starting || processing) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording is not supported in this browser.')
      return
    }

    setError('')
    setMessage('')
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
      const supportedTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg']
      const mimeType = typeof MediaRecorder.isTypeSupported === 'function'
        ? supportedTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
        : ''
      const activeRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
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
          setError('Vital recording failed. Please try again.')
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

        const audio = new Blob(chunks, { type: activeRecorder.mimeType || mimeType || 'audio/webm' })
        setProcessing(true)
        void transcribeMicrophoneAudio(audio)
          .then((transcript) => {
            if (!mountedRef.current) return
            const updates = parseVitalsTranscript(transcript)
            const labels = Object.keys(updates) as Array<keyof VitalsValues>
            if (labels.length === 0) {
              setError('No labeled vital values were recognized. Say, for example, “Blood Pressure 80”.')
              return
            }
            onVitalsChange(updates)
            setMessage(`Updated ${labels.join(', ')}`)
          })
          .catch((cause: unknown) => {
            if (mountedRef.current) setError(errorMessage(cause))
          })
          .finally(() => {
            if (mountedRef.current) setProcessing(false)
          })
      }

      activeRecorder.start(250)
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
    : processing
      ? 'Reading vitals…'
      : recording
        ? paused
          ? `Paused — ${formatElapsed(elapsedMs)}`
          : `Recording… ${formatElapsed(elapsedMs)}`
        : error || message

  return (
    <div className="vitals-voice-control">
      <p
        className={`vitals-voice-status${recording && !paused ? ' is-recording' : ''}${paused ? ' is-paused' : ''}${processing ? ' is-processing' : ''}${error ? ' is-error' : ''}${message && !error ? ' is-success' : ''}`}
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
      {processing && <span className="voice-dictation-spinner" aria-hidden="true" />}
      <div className="voice-dictation-controls">
        <button
          type="button"
          className="voice-dictation-control"
          onClick={() => void startRecording()}
          disabled={starting || recording || processing}
          title="Dictate vitals"
          aria-label="Start vitals dictation"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11h-2z" /></svg>
        </button>
        <button
          type="button"
          className="voice-dictation-control is-pause"
          onClick={togglePause}
          disabled={!recording || processing || (paused ? typeof recorderRef.current?.resume !== 'function' : typeof recorderRef.current?.pause !== 'function')}
          title={paused ? 'Resume' : 'Pause'}
          aria-label={`${paused ? 'Resume' : 'Pause'} vitals dictation`}
        >
          {paused
            ? <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7L8 5z" /></svg>
            : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h3v14H7V5zm7 0h3v14h-3V5z" /></svg>}
        </button>
        <button
          type="button"
          className="voice-dictation-control is-stop"
          onClick={stopRecording}
          disabled={!recording || processing}
          title="Stop"
          aria-label="Stop vitals dictation"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 7h10v10H7V7z" /></svg>
        </button>
      </div>
    </div>
  )
}
