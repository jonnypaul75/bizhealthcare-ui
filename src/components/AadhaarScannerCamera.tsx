import { useCallback, useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'

type AadhaarScannerCameraProps = {
  mode: 'qr' | 'ocr'
  onQr?: (value: string) => void
  onCapture?: (image: Blob) => void
  onError?: (message: string) => void
  autoCapture?: boolean
  captureLabel?: string
}

function cameraErrorMessage(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
      return "Camera permission denied. Allow camera access in the browser's address-bar settings."
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return 'No camera was found. Connect or enable a camera, then reload.'
    }
    if (error.name === 'NotReadableError') {
      return 'Camera is in use by another app or browser tab. Close the other camera view, then reload.'
    }
    if (error.name === 'SecurityError') return 'Camera access is blocked. Open this app over HTTPS or localhost.'
  }
  return 'Could not start the camera. Reload and allow camera access.'
}

export function AadhaarScannerCamera({
  mode,
  onQr,
  onCapture,
  onError,
  autoCapture = false,
  captureLabel = 'Capture',
}: AadhaarScannerCameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef(document.createElement('canvas'))
  const onQrRef = useRef(onQr)
  const onCaptureRef = useRef(onCapture)
  const onErrorRef = useRef(onError)
  const autoCaptureRef = useRef(autoCapture)
  const modeRef = useRef(mode)
  const capturedRef = useRef(false)
  const [error, setError] = useState('')

  useEffect(() => {
    onQrRef.current = onQr
  }, [onQr])

  useEffect(() => {
    onCaptureRef.current = onCapture
    onErrorRef.current = onError
    autoCaptureRef.current = autoCapture
    modeRef.current = mode
  }, [autoCapture, mode, onCapture, onError])

  const reportError = useCallback((message: string) => {
    setError(message)
    onErrorRef.current?.(message)
  }, [])

  const capture = useCallback(() => {
    if (capturedRef.current) return
    const video = videoRef.current
    if (!video || !video.videoWidth || !onCaptureRef.current) return

    const canvas = canvasRef.current
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const context = canvas.getContext('2d')
    if (!context) {
      reportError('Could not capture the image. Try again.')
      return
    }

    context.drawImage(video, 0, 0)
    capturedRef.current = true
    canvas.toBlob((blob) => {
      if (!blob) {
        capturedRef.current = false
        reportError('Could not capture the image. Try again.')
        return
      }
      onCaptureRef.current?.(blob)
    }, 'image/jpeg', 0.95)
  }, [reportError])

  useEffect(() => {
    let stream: MediaStream | undefined
    let frameId = 0
    let stopped = false
    const video = videoRef.current
    const stabilityCanvas = document.createElement('canvas')
    stabilityCanvas.width = 48
    stabilityCanvas.height = 27
    const stabilityContext = stabilityCanvas.getContext('2d', { willReadFrequently: true })
    let previousSample: Uint8ClampedArray | null = null
    let steadySince: number | null = null
    let lastSampleAt = 0
    let firstFrameAt = 0

    const tick = () => {
      if (stopped || !video) return
      const now = performance.now()

      if (modeRef.current === 'qr' && video.readyState === video.HAVE_ENOUGH_DATA) {
        const canvas = canvasRef.current
        canvas.width = video.videoWidth
        canvas.height = video.videoHeight
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (context) {
          context.drawImage(video, 0, 0)
          const image = context.getImageData(0, 0, canvas.width, canvas.height)
          const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' })
          if (code?.data) {
            onQrRef.current?.(code.data)
            return
          }
        }
      }

      if (
        modeRef.current === 'ocr' &&
        autoCaptureRef.current &&
        onCaptureRef.current &&
        stabilityContext &&
        video.readyState === video.HAVE_ENOUGH_DATA &&
        now - lastSampleAt >= 250
      ) {
        lastSampleAt = now
        if (firstFrameAt === 0) firstFrameAt = now
        stabilityContext.drawImage(video, 0, 0, stabilityCanvas.width, stabilityCanvas.height)
        const sample = stabilityContext.getImageData(0, 0, stabilityCanvas.width, stabilityCanvas.height).data
        if (previousSample) {
          let difference = 0
          for (let index = 0; index < sample.length; index += 4) {
            difference += Math.abs(sample[index] - previousSample[index])
            difference += Math.abs(sample[index + 1] - previousSample[index + 1])
            difference += Math.abs(sample[index + 2] - previousSample[index + 2])
          }
          const averageDifference = difference / (sample.length * 0.75)
          if (averageDifference < 9) {
            if (steadySince === null) steadySince = now
          } else {
            steadySince = null
          }
        }
        previousSample = sample

        if (steadySince !== null && now - firstFrameAt >= 3000 && now - steadySince >= 1200) {
          capture()
          return
        }
      }

      frameId = requestAnimationFrame(tick)
    }

    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is not available.')
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        })
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        if (!video) throw new Error('Camera preview is unavailable.')
        video.srcObject = stream
        await video.play()
        if (stopped) return
        firstFrameAt = performance.now()
        frameId = requestAnimationFrame(tick)
      } catch (cameraError) {
        if (!stopped) reportError(cameraErrorMessage(cameraError))
      }
    })()

    return () => {
      stopped = true
      cancelAnimationFrame(frameId)
      stream?.getTracks().forEach((track) => track.stop())
      if (video && video.srcObject === stream) video.srcObject = null
    }
  }, [capture, reportError])

  if (error) return <p className="aadhaar-scanner-error" role="alert">{error}</p>
  return (
    <div className={`aadhaar-scanner-camera${mode === 'ocr' ? ' is-card-scan' : ' is-qr-scan'}`}>
      <video ref={videoRef} playsInline muted />
      <div className="aadhaar-scanner-frame" aria-hidden="true" />
      <div className="aadhaar-scanner-camera-status" aria-live="polite">
        <span aria-hidden="true" />
        {mode === 'qr' ? 'Looking for QR code' : autoCapture ? 'Hold steady for auto-capture' : 'Align card in frame'}
      </div>
      {mode === 'ocr' && onCapture && (
        <button type="button" className="aadhaar-scanner-capture" onClick={capture}>{captureLabel}</button>
      )}
    </div>
  )
}
