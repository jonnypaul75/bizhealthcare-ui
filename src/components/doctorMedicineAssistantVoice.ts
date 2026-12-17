import { API_URL, createDoctorMedicineAssistantVoiceTicket } from '../api'

type VoiceCallbacks = {
  onUserTranscription: (text: string) => void
  onAssistantTranscription: (text: string) => void
  onTurnComplete: () => void
  onError: (message: string) => void
  onConnectionClosed: () => void
}

type AudioContextConstructor = new (options?: AudioContextOptions) => AudioContext
type AudioContextWindow = Window & { webkitAudioContext?: AudioContextConstructor }
type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getAudioContextConstructor(): AudioContextConstructor | null {
  const browserWindow = window as AudioContextWindow
  return window.AudioContext ?? browserWindow.webkitAudioContext ?? null
}

export class DoctorMedicineAssistantVoiceSession {
  private socket: WebSocket | null = null
  private connectionPromise: Promise<void> | null = null
  private setupReady = false
  private closed = false

  private microphoneActive = false
  private microphoneStarting = false
  private microphoneStream: MediaStream | null = null
  private captureContext: AudioContext | null = null
  private microphoneSource: MediaStreamAudioSourceNode | null = null
  private microphoneProcessor: ScriptProcessorNode | null = null
  private microphoneSilentGain: GainNode | null = null

  private playbackContext: AudioContext | null = null
  private nextPlaybackTime = 0
  private readonly activeAudioSources = new Set<AudioBufferSourceNode>()

  constructor(private readonly callbacks: VoiceCallbacks) {}

  get isClosed() {
    return this.closed
  }

  async start() {
    if (this.closed) throw new Error('Voice chat has been closed.')
    if (this.microphoneActive || this.microphoneStarting) return

    this.microphoneStarting = true
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access is unavailable. Use a secure browser connection.')
      }

      const playbackContext = this.getPlaybackContext()
      await this.connect()
      await playbackContext

      const socket = this.socket
      if (!socket || socket.readyState !== WebSocket.OPEN || !this.setupReady) {
        throw new Error('The voice assistant connection is not ready.')
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })

      if (this.closed || socket !== this.socket || socket.readyState !== WebSocket.OPEN || !this.setupReady) {
        stream.getTracks().forEach((track) => track.stop())
        throw new Error('The voice assistant connection was lost. Try again.')
      }

      this.microphoneStream = stream
      try {
        const AudioContext = getAudioContextConstructor()
        if (!AudioContext) throw new Error('Web Audio is not supported in this browser.')

        this.captureContext = new AudioContext({ sampleRate: 16000 })
        await this.captureContext.resume()
        this.microphoneSource = this.captureContext.createMediaStreamSource(stream)
        this.microphoneProcessor = this.captureContext.createScriptProcessor(4096, 1, 1)
        this.microphoneActive = true

        this.microphoneProcessor.onaudioprocess = (event) => {
          const currentSocket = this.socket
          const captureContext = this.captureContext
          if (!this.microphoneActive || !captureContext || !currentSocket
            || currentSocket.readyState !== WebSocket.OPEN || !this.setupReady) return

          const pcmSamples = this.resampleAudio(
            event.inputBuffer.getChannelData(0),
            captureContext.sampleRate,
            16000,
          )
          if (!pcmSamples.length) return

          try {
            currentSocket.send(JSON.stringify({
              realtimeInput: {
                audio: {
                  mimeType: 'audio/pcm;rate=16000',
                  data: this.convertToBase64Pcm(pcmSamples),
                },
              },
            }))
          } catch (error: unknown) {
            this.callbacks.onError(error instanceof Error ? error.message : 'Microphone transmission failed.')
          }
        }

        this.microphoneSource.connect(this.microphoneProcessor)
        this.microphoneSilentGain = this.captureContext.createGain()
        this.microphoneSilentGain.gain.value = 0
        this.microphoneProcessor.connect(this.microphoneSilentGain)
        this.microphoneSilentGain.connect(this.captureContext.destination)
      } catch (error: unknown) {
        try {
          await this.stop()
        } catch (cleanupError: unknown) {
          this.callbacks.onError(cleanupError instanceof Error ? cleanupError.message : 'Could not release the microphone.')
        }
        throw error
      }
    } finally {
      this.microphoneStarting = false
    }
  }

  async sendText(text: string) {
    const normalizedText = text.trim()
    if (!normalizedText) throw new Error('Enter a clinical question.')
    if (this.closed) throw new Error('Voice chat has been closed.')

    const playbackContext = this.getPlaybackContext()
    await this.connect()
    await playbackContext

    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN || !this.setupReady) {
      throw new Error('The voice assistant connection is not ready.')
    }

    socket.send(JSON.stringify({
      clientContent: {
        turns: [{
          role: 'user',
          parts: [{ text: normalizedText }],
        }],
        turnComplete: true,
      },
    }))
  }

  async stop() {
    if (!this.microphoneActive && !this.microphoneStarting) return
    this.microphoneActive = false

    if (this.socket?.readyState === WebSocket.OPEN) {
      try {
        this.socket.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }))
      } catch {
        this.callbacks.onError('Could not finish sending the voice message.')
      }
    }

    if (this.microphoneProcessor) {
      this.microphoneProcessor.onaudioprocess = null
      this.microphoneProcessor.disconnect()
      this.microphoneProcessor = null
    }
    this.microphoneSilentGain?.disconnect()
    this.microphoneSilentGain = null
    this.microphoneSource?.disconnect()
    this.microphoneSource = null
    this.microphoneStream?.getTracks().forEach((track) => track.stop())
    this.microphoneStream = null

    const captureContext = this.captureContext
    this.captureContext = null
    if (captureContext && captureContext.state !== 'closed') await captureContext.close()
  }

  async close() {
    if (this.closed) return
    this.closed = true
    try {
      await this.stop()
    } finally {
      this.stopAssistantAudio()
      this.socket?.close(1000, 'Assistant closed')
      this.socket = null
      this.setupReady = false
      const playbackContext = this.playbackContext
      this.playbackContext = null
      if (playbackContext && playbackContext.state !== 'closed') await playbackContext.close()
    }
  }

  private async connect() {
    if (this.closed) throw new Error('Voice chat has been closed.')
    if (this.socket?.readyState === WebSocket.OPEN && this.setupReady) return
    if (this.connectionPromise) return this.connectionPromise

    const attempt = this.connectOnce()
    this.connectionPromise = attempt
    try {
      await attempt
    } finally {
      if (this.connectionPromise === attempt) this.connectionPromise = null
    }
  }

  private async connectOnce() {
    const ticketResponse = await createDoctorMedicineAssistantVoiceTicket()
    if (this.closed) throw new Error('Voice chat has been closed.')

    const apiUrl = new URL(API_URL)
    apiUrl.protocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:'
    apiUrl.pathname = '/api/voicechat/connect'
    apiUrl.search = ''
    apiUrl.searchParams.set('ticket', ticketResponse.ticket)

    const socket = new WebSocket(apiUrl.toString())
    this.socket = socket

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false
        const readyTimeout = window.setTimeout(() => {
          fail(new Error('The voice assistant did not become ready in time.'))
        }, 25000)

        const finish = () => {
          if (settled) return false
          settled = true
          window.clearTimeout(readyTimeout)
          return true
        }
        const fail = (error: Error) => {
          if (!finish()) return
          reject(error)
        }
        const markReady = () => {
          if (!finish()) return
          this.setupReady = true
          resolve()
        }

        socket.onmessage = (event) => this.handleServerMessage(event.data, socket, markReady, fail)
        socket.onerror = () => {
          const error = new Error('The voice assistant connection failed.')
          if (!settled) fail(error)
          else this.callbacks.onError(error.message)
        }
        socket.onclose = () => {
          if (!settled) fail(new Error('The voice assistant disconnected before it was ready.'))
          if (this.socket === socket) {
            this.socket = null
            this.setupReady = false
            if (!this.closed) {
              this.stopAssistantAudio()
              void this.stop().catch((error: unknown) => {
                this.callbacks.onError(error instanceof Error ? error.message : 'Could not release the microphone.')
              })
              this.callbacks.onConnectionClosed()
            }
          }
        }
      })
    } catch (error: unknown) {
      if (this.socket === socket) {
        this.socket = null
        this.setupReady = false
      }
      if (socket.readyState !== WebSocket.CLOSED) socket.close()
      throw error
    }
  }

  private handleServerMessage(
    raw: unknown,
    socket: WebSocket,
    markReady: () => void,
    fail: (error: Error) => void,
  ) {
    if (socket !== this.socket || typeof raw !== 'string') return

    let data: unknown
    try {
      data = JSON.parse(raw) as unknown
    } catch {
      this.callbacks.onError('The voice assistant sent an invalid response.')
      return
    }
    if (!isRecord(data)) return

    const serverError = this.getServerError(data)
    if (serverError) {
      if (!this.setupReady) fail(new Error(serverError))
      else this.callbacks.onError(serverError)
      return
    }

    if (data.type === 'connectionReady' || data.type === 'ready'
      || data.setupComplete || data.sessionResumptionUpdate) {
      markReady()
    }

    const serverContent = isRecord(data.serverContent) ? data.serverContent : {}
    const inputTranscription = this.getNestedText(serverContent, 'inputTranscription', 'input_transcription')
      || this.getNestedText(data, 'inputTranscription', 'input_transcription')
    if (inputTranscription) this.callbacks.onUserTranscription(inputTranscription)

    const outputTranscription = this.getNestedText(serverContent, 'outputTranscription', 'output_transcription')
      || this.getNestedText(data, 'outputTranscription', 'output_transcription')
    if (outputTranscription) this.callbacks.onAssistantTranscription(outputTranscription)

    const modelTurn = isRecord(serverContent.modelTurn)
      ? serverContent.modelTurn
      : isRecord(serverContent.model_turn) ? serverContent.model_turn : null
    if (Array.isArray(modelTurn?.parts)) {
      for (const part of modelTurn.parts) {
        if (!isRecord(part)) continue
        if (typeof part.text === 'string') this.callbacks.onAssistantTranscription(part.text)
        const inlineData = isRecord(part.inlineData)
          ? part.inlineData
          : isRecord(part.inline_data) ? part.inline_data : null
        if (inlineData && typeof inlineData.data === 'string') {
          this.playAssistantAudio(
            inlineData.data,
            typeof inlineData.mimeType === 'string'
              ? inlineData.mimeType
              : typeof inlineData.mime_type === 'string' ? inlineData.mime_type : 'audio/pcm;rate=24000',
          )
        }
      }
    }

    if (serverContent.interrupted === true) this.stopAssistantAudio()
    if (serverContent.turnComplete === true) this.callbacks.onTurnComplete()
  }

  private getServerError(data: JsonRecord) {
    if (data.type !== 'error' && !data.error) return ''
    if (typeof data.message === 'string') return data.message
    if (isRecord(data.error) && typeof data.error.message === 'string') return data.error.message
    return 'The voice assistant encountered an error.'
  }

  private getNestedText(record: JsonRecord, ...keys: string[]) {
    for (const key of keys) {
      const nested = record[key]
      if (isRecord(nested) && typeof nested.text === 'string') return nested.text
    }
    return ''
  }

  private getPlaybackContext() {
    if (!this.playbackContext) {
      const AudioContext = getAudioContextConstructor()
      if (!AudioContext) throw new Error('Web Audio is not supported in this browser.')
      this.playbackContext = new AudioContext()
    }
    return this.playbackContext.state === 'suspended'
      ? this.playbackContext.resume().then(() => this.playbackContext as AudioContext)
      : Promise.resolve(this.playbackContext)
  }

  private resampleAudio(input: Float32Array, inputRate: number, outputRate: number) {
    if (inputRate === outputRate) return input
    const ratio = inputRate / outputRate
    const output = new Float32Array(Math.floor(input.length / ratio))
    for (let index = 0; index < output.length; index += 1) {
      const position = index * ratio
      const lowerIndex = Math.floor(position)
      const fraction = position - lowerIndex
      const first = input[lowerIndex] ?? 0
      const second = input[Math.min(lowerIndex + 1, input.length - 1)] ?? 0
      output[index] = first + (second - first) * fraction
    }
    return output
  }

  private convertToBase64Pcm(samples: Float32Array) {
    const bytes = new Uint8Array(samples.length * 2)
    const view = new DataView(bytes.buffer)
    for (let index = 0; index < samples.length; index += 1) {
      const sample = Math.max(-1, Math.min(1, samples[index] ?? 0))
      view.setInt16(index * 2, sample < 0 ? sample * 32768 : sample * 32767, true)
    }
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary)
  }

  private playAssistantAudio(base64Data: string, mimeType: string) {
    const playback = this.getPlaybackContext()
    void playback.then((context) => {
      const binary = atob(base64Data)
      if (binary.length < 2) return
      const sampleCount = Math.floor(binary.length / 2)
      const sampleRateMatch = mimeType.match(/rate=(\d+)/i)
      const sampleRate = sampleRateMatch ? Number(sampleRateMatch[1]) : 24000
      if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
        this.callbacks.onError('The voice assistant returned an invalid audio sample rate.')
        return
      }

      const audioBuffer = context.createBuffer(1, sampleCount, sampleRate)
      const channel = audioBuffer.getChannelData(0)
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
      const view = new DataView(bytes.buffer)
      for (let index = 0; index < sampleCount; index += 1) {
        channel[index] = view.getInt16(index * 2, true) / 32768
      }

      const source = context.createBufferSource()
      source.buffer = audioBuffer
      source.connect(context.destination)
      const startTime = Math.max(context.currentTime, this.nextPlaybackTime)
      this.activeAudioSources.add(source)
      source.onended = () => this.activeAudioSources.delete(source)
      source.start(startTime)
      this.nextPlaybackTime = startTime + audioBuffer.duration
    }).catch((error: unknown) => {
      this.callbacks.onError(error instanceof Error ? error.message : 'Voice playback failed.')
    })
  }

  private stopAssistantAudio() {
    this.activeAudioSources.forEach((source) => {
      try {
        source.stop()
      } catch {
        this.activeAudioSources.delete(source)
      }
    })
    this.activeAudioSources.clear()
    if (this.playbackContext) this.nextPlaybackTime = this.playbackContext.currentTime
  }
}
