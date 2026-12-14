import { ArrayBufferTarget, Muxer } from 'mp4-muxer'

const AAC_CODEC = 'mp4a.40.2'
const AUDIO_CHUNK_FRAMES = 4096

function isMp4Container(bytes: Uint8Array) {
  return bytes.length >= 8 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
}

export async function convertAudioToMp4(audio: Blob) {
  const source = new Uint8Array(await audio.arrayBuffer())
  if (audio.type.toLowerCase().includes('mp4') && isMp4Container(source))
    return new Blob([source], { type: 'audio/mp4' })

  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined')
    throw new Error('This browser does not support AAC encoding for MP4 audio.')

  const context = new AudioContext()
  let encoder: AudioEncoder | null = null
  let encoderError: DOMException | null = null
  try {
    let decoded: AudioBuffer
    try {
      decoded = await context.decodeAudioData(source.buffer.slice(0))
    } catch {
      throw new Error('This browser cannot decode the saved recording format for MP4 conversion.')
    }
    const numberOfChannels = Math.min(decoded.numberOfChannels, 2)
    if (numberOfChannels < 1)
      throw new Error('The saved recording contains no audio to convert.')

    const encoderConfig: AudioEncoderConfig = {
      codec: AAC_CODEC,
      sampleRate: decoded.sampleRate,
      numberOfChannels,
      bitrate: 128_000,
    }
    const supported = await AudioEncoder.isConfigSupported(encoderConfig)
    if (!supported.supported || !supported.config)
      throw new Error('This browser does not support AAC encoding for MP4 audio.')

    const target = new ArrayBufferTarget()
    const muxer = new Muxer({
      target,
      audio: { codec: 'aac', sampleRate: decoded.sampleRate, numberOfChannels },
      fastStart: 'in-memory',
    })
    encoder = new AudioEncoder({
      output: (chunk, metadata) => muxer.addAudioChunk(chunk, metadata),
      error: (error) => {
        encoderError = error
      },
    })
    encoder.configure(supported.config)

    for (let offset = 0; offset < decoded.length; offset += AUDIO_CHUNK_FRAMES) {
      const frameCount = Math.min(AUDIO_CHUNK_FRAMES, decoded.length - offset)
      const planarData = new Float32Array(frameCount * numberOfChannels)
      for (let channel = 0; channel < numberOfChannels; channel++) {
        planarData.set(
          decoded.getChannelData(channel).subarray(offset, offset + frameCount),
          channel * frameCount,
        )
      }

      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: decoded.sampleRate,
        numberOfFrames: frameCount,
        numberOfChannels,
        timestamp: Math.round(offset * 1_000_000 / decoded.sampleRate),
        data: planarData,
      })
      encoder.encode(audioData)
      audioData.close()
    }

    await encoder.flush()
    if (encoderError) throw encoderError
    muxer.finalize()
    if (!isMp4Container(new Uint8Array(target.buffer)))
      throw new Error('The recording could not be converted to a valid MP4 file.')

    return new Blob([target.buffer], { type: 'audio/mp4' })
  } finally {
    if (encoder && encoder.state !== 'closed') encoder.close()
    await context.close()
  }
}
