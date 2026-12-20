import { API_URL, createDoctorPrescriptionDictationVoiceTicket } from '../api'

type GeminiDictationCallbacks = {
  onTranscript: (text: string) => void
  onTurnComplete: () => void
  onStopped: () => void
  onError: (error: Error) => void
  getLanguageCode: () => string
}

type GeminiServerMessage = {
  type?: unknown
  error?: unknown
  message?: unknown
  correlationId?: unknown
  setupComplete?: unknown
  serverContent?: {
    inputTranscription?: { text?: unknown }
    input_transcription?: { text?: unknown }
    turnComplete?: unknown
  }
  inputTranscription?: { text?: unknown }
}

const GEMINI_SAMPLE_RATE = 16000
const CONNECTION_TIMEOUT_MS = 25000
const STOP_TIMEOUT_MS = 4000

function toError(cause: unknown) {
  return cause instanceof Error ? cause : new Error(String(cause))
}

function resampleAudio(input: Float32Array, inputRate: number, outputRate: number) {
  if (inputRate === outputRate) return input

  const ratio = inputRate / outputRate
  const output = new Float32Array(Math.floor(input.length / ratio))
  for (let index = 0; index < output.length; index += 1) {
    const position = index * ratio
    const firstIndex = Math.floor(position)
    const fraction = position - firstIndex
    const first = input[firstIndex] ?? 0
    const second = input[Math.min(firstIndex + 1, input.length - 1)] ?? 0
    output[index] = first + (second - first) * fraction
  }
  return output
}

function encodePcm(samples: Float32Array) {
  const bytes = new Uint8Array(samples.length * 2)
  const view = new DataView(bytes.buffer)
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]))
    view.setInt16(index * 2, sample < 0 ? sample * 32768 : sample * 32767, true)
  }

  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export class GeminiSocketDictation {
  private socket: WebSocket | null = null
  private socketReady = false
  private connectionPromise: Promise<void> | null = null
  private stream: MediaStream | null = null
  private audioContext: AudioContext | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private processor: ScriptProcessorNode | null = null
  private silentGain: GainNode | null = null
  private streaming = false
  private generation = 0
  private stopRequested = false
  private stopTimer: number | null = null

  constructor(private readonly callbacks: GeminiDictationCallbacks) {}

  async start() {
    if (this.streaming) return
    const generation = ++this.generation

    try {
      await this.connect(generation)
      if (generation !== this.generation) return
      await this.startCapture(generation)
    } catch (cause) {
      if (generation !== this.generation) return
      this.stopCapture()
      this.closeSocket()
      throw cause
    }
  }

  pause() {
    this.stopCapture()
    this.sendAudioStreamEnd()
  }

  stop() {
    this.generation += 1
    this.stopCapture()
    this.sendAudioStreamEnd()
    this.stopRequested = true
    this.clearStopTimer()
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      this.finishStop()
      return
    }
    this.stopTimer = window.setTimeout(() => this.finishStop(), STOP_TIMEOUT_MS)
  }

  cancel() {
    this.generation += 1
    this.stopRequested = false
    this.clearStopTimer()
    this.stopCapture()
    this.closeSocket()
  }

  private async connect(generation: number) {
    if (this.socketReady && this.socket?.readyState === WebSocket.OPEN) return
    if (this.connectionPromise) {
      await this.connectionPromise
      return
    }

    const connection = this.openSocket(generation)
    this.connectionPromise = connection
    try {
      await connection
    } finally {
      if (this.connectionPromise === connection) this.connectionPromise = null
    }
  }

  private async openSocket(generation: number) {
    const { ticket } = await createDoctorPrescriptionDictationVoiceTicket(this.callbacks.getLanguageCode())
    if (generation !== this.generation) return
    if (!ticket.trim()) throw new Error('The assistant did not return a voice connection ticket.')

    const socketUrl = new URL('/api/voicechat/connect', API_URL)
    socketUrl.protocol = socketUrl.protocol === 'https:' ? 'wss:' : 'ws:'
    socketUrl.searchParams.set('ticket', ticket)

    const socket = new WebSocket(socketUrl)
    this.socket = socket
    this.socketReady = false

    await new Promise<void>((resolve, reject) => {
      let settled = false
      let ready = false
      const timeout = window.setTimeout(() => {
        if (settled) return
        settled = true
        reject(new Error('The Gemini connection timed out. Please try again.'))
        if (this.socket === socket) this.socket = null
        socket.close()
      }, CONNECTION_TIMEOUT_MS)

      const rejectConnection = (error: Error) => {
        if (settled) return
        settled = true
        window.clearTimeout(timeout)
        reject(error)
      }

      socket.onmessage = (event) => {
        let message: GeminiServerMessage
        try {
          message = JSON.parse(String(event.data)) as GeminiServerMessage
        } catch {
          rejectConnection(new Error('The Gemini connection returned an invalid response.'))
          return
        }

        if (message.type === 'error' || message.error) {
          const errorMessage = typeof message.message === 'string'
            ? message.message
            : typeof message.error === 'string'
              ? message.error
              : 'The Gemini connection failed.'
          const correlationId = typeof message.correlationId === 'string'
            && /^[a-f0-9]{32}$/i.test(message.correlationId)
            ? ` (Reference: ${message.correlationId})`
            : ''
          const error = new Error(`${errorMessage}${correlationId}`)
          if (!ready) {
            rejectConnection(error)
            if (this.socket === socket) this.socket = null
            socket.close()
            return
          }
          rejectConnection(error)
          this.failSocket(socket, error)
          return
        }

        if (message.type === 'connectionReady' || message.type === 'ready' || message.setupComplete) {
          ready = true
          this.socketReady = true
          if (!settled) {
            settled = true
            window.clearTimeout(timeout)
            resolve()
          }
        }

        const serverContent = message.serverContent
        const transcript = serverContent?.inputTranscription?.text
          ?? serverContent?.input_transcription?.text
          ?? message.inputTranscription?.text
        if (typeof transcript === 'string' && transcript.trim()) {
          this.callbacks.onTranscript(transcript)
        }

        if (serverContent?.turnComplete) {
          this.callbacks.onTurnComplete()
          if (this.stopRequested) this.finishStop()
        }
      }

      socket.onerror = () => {
        const error = new Error('The Gemini connection could not be established.')
        if (!ready) {
          rejectConnection(error)
          if (this.socket === socket) this.socket = null
          socket.close()
          return
        }
        this.failSocket(socket, error)
      }

      socket.onclose = (event) => {
        window.clearTimeout(timeout)
        if (!settled) {
          rejectConnection(new Error(`The Gemini connection closed before it was ready (${event.code}).`))
          if (this.socket === socket) this.socket = null
          return
        }
        if (this.socket !== socket) return
        this.socket = null
        this.socketReady = false
        if (this.stopRequested) {
          this.finishStop()
          return
        }
        this.stopCapture()
        this.callbacks.onError(new Error(`The Gemini connection was interrupted (${event.code}).`))
      }
    })
  }

  private async startCapture(generation: number) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is unavailable. Please use HTTPS.')
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    if (generation !== this.generation) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }

    this.stream = stream
    const audioContext = new AudioContext({ sampleRate: GEMINI_SAMPLE_RATE })
    this.audioContext = audioContext
    await audioContext.resume()
    if (generation !== this.generation) {
      this.stopCapture()
      return
    }

    const source = audioContext.createMediaStreamSource(stream)
    const processor = audioContext.createScriptProcessor(4096, 1, 1)
    const silentGain = audioContext.createGain()
    silentGain.gain.value = 0
    this.source = source
    this.processor = processor
    this.silentGain = silentGain
    this.streaming = true

    processor.onaudioprocess = (event) => {
      const socket = this.socket
      if (!this.streaming || !this.socketReady || socket?.readyState !== WebSocket.OPEN) return
      const samples = resampleAudio(
        event.inputBuffer.getChannelData(0),
        audioContext.sampleRate,
        GEMINI_SAMPLE_RATE,
      )
      if (!samples.length) return

      try {
        socket.send(JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: `audio/pcm;rate=${GEMINI_SAMPLE_RATE}`,
              data: encodePcm(samples),
            },
          },
        }))
      } catch (cause) {
        this.failSocket(socket, toError(cause))
      }
    }

    source.connect(processor)
    processor.connect(silentGain)
    silentGain.connect(audioContext.destination)
  }

  private sendAudioStreamEnd() {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN || !this.socketReady) return
    try {
      socket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
    } catch (cause) {
      this.failSocket(socket, toError(cause))
    }
  }

  private stopCapture() {
    this.streaming = false
    if (this.processor) {
      this.processor.onaudioprocess = null
      this.processor.disconnect()
      this.processor = null
    }
    this.source?.disconnect()
    this.source = null
    this.silentGain?.disconnect()
    this.silentGain = null
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null

    const audioContext = this.audioContext
    this.audioContext = null
    if (audioContext && audioContext.state !== 'closed') {
      void audioContext.close().catch((cause: unknown) => this.callbacks.onError(toError(cause)))
    }
  }

  private failSocket(socket: WebSocket, error: Error) {
    if (this.socket !== socket) return
    this.socket = null
    this.socketReady = false
    this.stopCapture()
    socket.close()
    if (this.stopRequested) {
      this.finishStop()
      return
    }
    this.callbacks.onError(error)
  }

  private finishStop() {
    this.stopRequested = false
    this.clearStopTimer()
    this.closeSocket()
    this.callbacks.onStopped()
  }

  private closeSocket() {
    const socket = this.socket
    this.socket = null
    this.socketReady = false
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, 'Dictation stopped')
  }

  private clearStopTimer() {
    if (this.stopTimer !== null) {
      window.clearTimeout(this.stopTimer)
      this.stopTimer = null
    }
  }
}
