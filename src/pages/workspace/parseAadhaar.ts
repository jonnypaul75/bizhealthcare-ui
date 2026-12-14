export type AadhaarFields = {
  name: string
  dob: string
  gender: string
  address: string
}

const EMPTY_FIELDS: AadhaarFields = { name: '', dob: '', gender: '', address: '' }

const lines = (text: string) =>
  text.split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean)

const SKIP_NAME = /government|india|dob|birth|year|male|female|aadhaar|authority|unique|identification|vid|download|issue/i
const GENDER_LABELS: Record<string, string> = { M: 'Male', F: 'Female', T: 'Transgender' }

export function parseFront(text: string): AadhaarFields {
  const rows = lines(text)
  let dob = ''
  let dobIndex = -1

  rows.forEach((row, index) => {
    if (dobIndex !== -1) return
    const match = row.match(/(\d{2}[/.-]\d{2}[/.-]\d{4})/)
    if (match) {
      dob = match[1].replace(/[-.]/g, '/')
      dobIndex = index
    }
  })

  if (!dob) dob = text.match(/year of birth\s*[:-]?\s*(\d{4})/i)?.[1] ?? ''

  const genderMatch = text.match(/\b(female|male|transgender)\b/i)
  const gender = genderMatch
    ? genderMatch[1][0].toUpperCase() + genderMatch[1].slice(1).toLowerCase()
    : ''

  let name = ''
  const start = dobIndex > -1 ? dobIndex - 1 : rows.length - 1
  for (let index = start; index >= 0; index -= 1) {
    const candidate = rows[index].replace(/[^A-Za-z .]/g, '').trim()
    const words = candidate.split(' ').filter((word) => word.length > 1)
    if (words.length >= 2 && !SKIP_NAME.test(candidate) && candidate.length >= 5) {
      name = words.join(' ')
      break
    }
  }

  return { ...EMPTY_FIELDS, name, dob, gender }
}

export function parseBack(text: string) {
  const flattened = text.replace(/\s+/g, ' ')
  const labeledAddress = flattened.match(/address\s*[:-]?\s*(.*?\b\d{6}\b)/i)
  const fallbackAddress = flattened.match(/(.{20,200}?\b\d{6}\b)/)
  return (labeledAddress?.[1] ?? fallbackAddress?.[1] ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+,/g, ',')
    .trim()
}

async function gunzip(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  const stream = new Blob([copy.buffer]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function joinAddress(parts: string[]) {
  return parts.map((part) => part.trim()).filter(Boolean).join(', ')
}

function parseXmlQr(xml: string): AadhaarFields {
  const document = new DOMParser().parseFromString(xml, 'text/xml')
  const element = document.documentElement
  if (!element || element.querySelector('parsererror')) throw new Error('Invalid Aadhaar QR code.')
  const attribute = (name: string) => element.getAttribute(name) || ''
  return {
    name: attribute('name'),
    dob: attribute('dob') || attribute('yob'),
    gender: GENDER_LABELS[attribute('gender')] || attribute('gender'),
    address: joinAddress([
      attribute('co'), attribute('house'), attribute('street'), attribute('lm'), attribute('loc'),
      attribute('vtc'), attribute('po'), attribute('subdist'), attribute('dist'), attribute('state'), attribute('pc'),
    ]),
  }
}

async function parseSecureQr(digits: string): Promise<AadhaarFields> {
  let hex = BigInt(digits).toString(16)
  if (hex.length % 2) hex = `0${hex}`
  const compressed = Uint8Array.from(hex.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16))
  const data = await gunzip(compressed)
  const decoder = new TextDecoder('utf-8')
  const fields: string[] = []
  let start = 0

  for (let index = 0; index < data.length && fields.length < 18; index += 1) {
    if (data[index] === 255) {
      fields.push(decoder.decode(data.slice(start, index)))
      start = index + 1
    }
  }

  const offset = /^V\d+$/.test(fields[0] ?? '') ? 1 : 0
  const field = (index: number) => fields[offset + index] || ''
  return {
    name: field(2),
    dob: field(3),
    gender: GENDER_LABELS[field(4)] || field(4),
    address: joinAddress([
      field(5), field(8), field(13), field(7), field(9), field(15),
      field(11), field(14), field(6), field(12), field(10),
    ]),
  }
}

export async function parseQr(text: string): Promise<AadhaarFields> {
  const value = text.trim()
  if (value.startsWith('<')) return parseXmlQr(value)
  if (/^\d{100,}$/.test(value)) return parseSecureQr(value)
  throw new Error('That QR code is not an Aadhaar QR. Point the camera at the QR on the card.')
}
