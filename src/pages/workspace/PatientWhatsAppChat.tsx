import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { getWhatsAppMedia, getWhatsAppMessages, sendWhatsAppMedia, sendWhatsAppMessage, type WhatsAppMessage } from '../../api'
import { errorMessage } from '../../format'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import '../../styles/pages/whatsapp-chat.css'

function formatMessageTime(value: string) {
  const timestamp = value.trim()
  const timestampWithTimezone = /(?:z|[+-]\d{2}:?\d{2})$/i.test(timestamp) ? timestamp : `${timestamp}Z`
  const date = new Date(timestampWithTimezone)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString()
}

function messageStatus(status: number) {
  switch (status) {
    case 1: return 'Queued'
    case 2: return 'Sent'
    case 3: return 'Delivered'
    case 4: return 'Failed'
    default: return 'Received'
  }
}

function Attachment({ patientId, message }: { patientId: number; message: WhatsAppMessage }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [visible, setVisible] = useState(false)
  const [retry, setRetry] = useState(0)
  const attachmentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = attachmentRef.current
    if (!element || visible) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true)
    }, { rootMargin: '200px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible) return
    let active = true
    let objectUrl = ''
    setUrl('')
    setError('')
    void getWhatsAppMedia(patientId, message.patientMessageId).then((file) => {
      if (!active) return
      objectUrl = URL.createObjectURL(file)
      setUrl(objectUrl)
    }).catch((loadError: unknown) => {
      if (active) setError(errorMessage(loadError))
    })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [patientId, message.patientMessageId, visible, retry])

  return (
    <div ref={attachmentRef} className="patient-whatsapp-attachment">
      {!url && !error && <LoadingIndicator label="Loading attachment" compact />}
      {url && message.mediaType?.startsWith('audio/') && <audio controls src={url}>Your browser cannot play this audio.</audio>}
      {url && message.mediaType?.startsWith('video/') && <video controls preload="metadata" src={url}>Your browser cannot play this video.</video>}
      {url && message.mediaType?.startsWith('image/') && (
        <a className="patient-whatsapp-image-link" href={url} target="_blank" rel="noopener noreferrer">
          <img className="patient-whatsapp-image" src={url} alt={message.mediaFileName || 'Image received in WhatsApp chat'} />
        </a>
      )}
      {url && <a href={url} target="_blank" rel="noopener noreferrer" download={message.mediaType === 'application/pdf' ? undefined : (message.mediaFileName || 'attachment')}>{message.mediaType === 'application/pdf' ? 'Open PDF' : message.mediaType?.startsWith('image/') ? 'Download image' : 'Download attachment'}</a>}
      {error && <><span className="patient-whatsapp-attachment-error" role="alert">{error}</span><button type="button" onClick={() => setRetry((current) => current + 1)}>Retry attachment</button></>}
    </div>
  )
}

export function PatientWhatsAppChat({
  patientId,
  patientName,
  phone,
  initiallyOpen = false,
  onClose,
  closeButtonRef,
}: {
  patientId: number
  patientName: string
  phone: string
  initiallyOpen?: boolean
  onClose?: () => void
  closeButtonRef?: RefObject<HTMLButtonElement | null>
}) {
  const [open, setOpen] = useState(initiallyOpen)
  const [messages, setMessages] = useState<WhatsAppMessage[]>([])
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'text' | 'template' | 'attachment'>('text')
  const [body, setBody] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [templateName, setTemplateName] = useState('')
  const [languageCode, setLanguageCode] = useState('en_US')
  const [templateParameters, setTemplateParameters] = useState('')
  const messageList = useRef<HTMLDivElement>(null)
  const keepAtBottom = useRef(true)

  useEffect(() => {
    setOpen(initiallyOpen)
  }, [patientId, initiallyOpen])

  useEffect(() => {
    if (!open) return
    let active = true
    let firstLoad = true
    const loadMessages = async () => {
      try {
        const rows = await getWhatsAppMessages(patientId)
        if (active) {
          setMessages(rows)
          setError('')
        }
      } catch (loadError) {
        if (active) setError(errorMessage(loadError))
      } finally {
        if (active && firstLoad) {
          setLoading(false)
          firstLoad = false
        }
      }
    }

    setLoading(true)
    void loadMessages()
    const timer = window.setInterval(() => { void loadMessages() }, 8000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [open, patientId])

  useEffect(() => {
    const list = messageList.current
    if (open && list && keepAtBottom.current) list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' })
  }, [messages, open])

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending) return
    setError('')
    const parameters = templateParameters.split(/\r?\n/).map((value) => value.trim()).filter(Boolean)
    setSending(true)
    try {
      if (mode === 'attachment' && !file) throw new Error('Choose an attachment to send.')
      const message = mode === 'attachment' && file
        ? await sendWhatsAppMedia(patientId, file)
        : await sendWhatsAppMessage(patientId, mode === 'text'
          ? { body }
          : { templateName, languageCode, templateParameters: parameters })
      setMessages((current) => [...current.filter((item) => item.patientMessageId !== message.patientMessageId), message])
      keepAtBottom.current = true
      setBody('')
      setTemplateParameters('')
      setFile(null)
      if (fileInput.current) fileInput.current.value = ''
    } catch (sendError) {
      setError(errorMessage(sendError))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="panel patient-whatsapp-panel">
      <div className="patient-whatsapp-heading">
        <div>
          <span className="eyebrow">PATIENT MESSAGING</span>
          <h3>WhatsApp chat</h3>
          <p>{phone ? `Chat with ${patientName} at ${phone}` : 'Add a mobile number to this patient record to start a chat.'}</p>
        </div>
        {onClose ? (
          <button ref={closeButtonRef} className="patient-whatsapp-close" type="button" onClick={onClose} aria-label="Close WhatsApp chat">×</button>
        ) : (
          <button className="secondary-button patient-whatsapp-toggle" type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
            {open ? 'Hide chat' : 'Open chat'}
          </button>
        )}
      </div>

      {open && (
        <>
          <div className="patient-whatsapp-notice">
            <span className="patient-whatsapp-notice-full">Free-form replies are available for 24 hours after the patient messages your clinic. To start or restart a conversation, use an approved WhatsApp template.</span>
            <span className="patient-whatsapp-notice-compact">Replies: 24-hour window. Use an approved template to restart.</span>
          </div>
          {error && <div className="alert error patient-whatsapp-error" role="alert">{error}</div>}
          <div
            ref={messageList}
            className="patient-whatsapp-messages"
            aria-live="polite"
            aria-label={`${patientName} WhatsApp messages`}
            onScroll={(event) => {
              const list = event.currentTarget
              keepAtBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80
            }}
          >
            {loading ? <div className="patient-whatsapp-empty"><LoadingIndicator label="Loading conversation" /></div> : messages.length === 0 ? (
              <div className="patient-whatsapp-empty">No WhatsApp messages yet. Send an approved template to start the conversation.</div>
            ) : messages.map((message) => (
              <article key={message.patientMessageId} className={`patient-whatsapp-message${message.direction === 2 ? ' outgoing' : ' incoming'}`}>
                {message.body && (message.body !== '[Image received]' || !message.hasMedia) && <p>{message.body === '[Document received]' || message.body === '[Video received]'
                  ? message.mediaFileName || (message.hasMedia ? (message.mediaType?.startsWith('audio/') ? 'Audio' : message.mediaType?.startsWith('video/') ? 'Video' : 'Document') : 'Attachment unavailable')
                  : message.body}</p>}
                {message.hasMedia && <Attachment patientId={patientId} message={message} />}
                <small>{formatMessageTime(message.occurredAt)}{message.direction === 2 ? ` · ${messageStatus(message.status)}` : ''}</small>
              </article>
            ))}
          </div>

          {phone && (
            <form className="patient-whatsapp-composer" onSubmit={(event) => void send(event)}>
              <div className="patient-whatsapp-mode" role="group" aria-label="WhatsApp message type">
                <button type="button" className={mode === 'template' ? 'selected' : ''} aria-pressed={mode === 'template'} onClick={() => setMode((current) => current === 'template' ? 'text' : 'template')}>Approved template</button>
                <button type="button" className={mode === 'attachment' ? 'selected' : ''} aria-pressed={mode === 'attachment'} onClick={() => setMode((current) => current === 'attachment' ? 'text' : 'attachment')}>Image, audio, video or document</button>
              </div>
              {mode === 'text' ? (
                <label className="patient-whatsapp-field patient-whatsapp-text-field">
                  <span>Message</span>
                  <textarea
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return
                      event.preventDefault()
                      if (!sending && phone && body.trim()) event.currentTarget.form?.requestSubmit()
                    }}
                    maxLength={4096}
                    rows={3}
                    placeholder="Write a WhatsApp reply…"
                    required
                  />
                </label>
              ) : mode === 'template' ? (
                <div className="patient-whatsapp-template-fields">
                  <label className="patient-whatsapp-field">
                    <span>Approved template name</span>
                    <input value={templateName} onChange={(event) => setTemplateName(event.target.value)} maxLength={100} placeholder="appointment_reminder" required />
                  </label>
                  <label className="patient-whatsapp-field">
                    <span>Language code</span>
                    <input value={languageCode} onChange={(event) => setLanguageCode(event.target.value)} maxLength={30} placeholder="en_US" required />
                  </label>
                  <label className="patient-whatsapp-field">
                    <span>Body parameters (one per line, in template order)</span>
                    <textarea value={templateParameters} onChange={(event) => setTemplateParameters(event.target.value)} rows={3} placeholder={'Patient name\nAppointment date'} />
                  </label>
                </div>
              ) : (
                <label className={`patient-whatsapp-file-picker${file ? ' has-file' : ''}`}>
                  <input ref={fileInput} type="file" aria-label="Choose an image, audio, video or document" accept=".jpg,.jpeg,.png,.pdf,.doc,.docx,.mp3,.m4a,.mp4,.3gp,.aac,.amr,.ogg,.opus" onChange={(event) => setFile(event.target.files?.[0] ?? null)} required />
                  <span className="patient-whatsapp-file-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 16V4m-4 4 4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                    </svg>
                  </span>
                  <span className="patient-whatsapp-file-copy">
                    <strong>{file ? file.name : 'Choose a file'}</strong>
                    <small>{file ? `${(file.size / 1024 / 1024).toFixed(2)} MB · Ready to send` : 'JPG, PNG, PDF, Word, audio or video'}</small>
                  </span>
                  <span className="patient-whatsapp-file-action" aria-hidden="true">{file ? 'Change' : 'Browse'}</span>
                </label>
              )}
              <div className="patient-whatsapp-send-row">
                <span>{mode === 'text' ? `${body.length}/4096 · Enter to send, Shift+Enter for a new line` : mode === 'template' ? 'Use the exact name and language of a Meta-approved template.' : 'Images: up to 5 MB. Audio/video: up to 16 MB. Documents: up to 20 MB.'}</span>
                <button className="primary-button" type="submit" disabled={sending || !phone || (mode === 'text' ? !body.trim() : mode === 'template' ? !templateName.trim() : !file)}>
                  {sending ? 'Sending…' : 'Send WhatsApp'}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  )
}
