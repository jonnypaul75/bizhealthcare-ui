export type SelectedElement = {
  id: string
  tag: string
  label: string
  src: string
  alt: string
  backgroundImage: string
  text: string
  fontSize: string
  color: string
  backgroundColor: string
  textAlign: string
  padding: string
}

function rgbToHex(value: string) {
  const match = value.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i)
  if (!match) {
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim())) return value.trim()
    return '#000000'
  }
  const toHex = (part: string) => Number(part).toString(16).padStart(2, '0')
  return `#${toHex(match[1])}${toHex(match[2])}${toHex(match[3])}`
}

export function stampElementIds(html: string) {
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')
  let index = 0
  doc.querySelectorAll('body *').forEach((node) => {
    const el = node as HTMLElement
    if (!el.getAttribute('data-wb-id')) {
      index += 1
      el.setAttribute('data-wb-id', `wb-${index}`)
    }
  })
  return serializeDocument(doc)
}

export function serializeDocument(doc: Document) {
  doc.querySelectorAll('.wb-selected').forEach((node) => node.classList.remove('wb-selected'))
  const html = doc.documentElement.outerHTML
  return `<!DOCTYPE html>\n${html}`
}

export function ensureSelectionStyles(doc: Document) {
  if (doc.getElementById('wb-selection-style')) return
  const style = doc.createElement('style')
  style.id = 'wb-selection-style'
  style.textContent = `
    [data-wb-id] { cursor: pointer; }
    [data-wb-id]:hover { outline: 1px dashed rgba(59,130,246,.55); outline-offset: 2px; }
    .wb-selected { outline: 2px solid #3b82f6 !important; outline-offset: 2px !important; }
  `
  doc.head.appendChild(style)
}

/** First url(...) in the element's background-image (inline or from CSS), or ''. */
export function readBackgroundUrl(el: HTMLElement) {
  const value = el.ownerDocument.defaultView?.getComputedStyle(el).backgroundImage || el.style.backgroundImage || ''
  const match = value.match(/url\(\s*(['"]?)(.*?)\1\s*\)/i)
  return match?.[2] ?? ''
}

export type PageImage = { id: string; kind: 'img' | 'background'; src: string; label: string }

/** All <img> elements and elements with a background image in a rendered document. */
export function listPageImages(doc: Document): PageImage[] {
  const images: PageImage[] = []
  doc.querySelectorAll<HTMLElement>('body [data-wb-id]').forEach((el) => {
    const id = el.getAttribute('data-wb-id') || ''
    if (el.tagName === 'IMG') {
      images.push({ id, kind: 'img', src: el.getAttribute('src') || '', label: el.getAttribute('alt') || 'Image' })
      return
    }
    const src = readBackgroundUrl(el)
    if (src) {
      const name = String(el.className || '').split(/\s+/)[0]
      images.push({ id, kind: 'background', src, label: `Background · ${name || el.tagName.toLowerCase()}` })
    }
  })
  return images
}

export function readSelection(el: HTMLElement): SelectedElement {
  const styles = el.ownerDocument.defaultView?.getComputedStyle(el)
  const tag = el.tagName.toLowerCase()
  const text = el.childElementCount === 0 ? (el.textContent ?? '') : Array.from(el.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .trim() || (el.textContent ?? '').trim()

  return {
    id: el.getAttribute('data-wb-id') || '',
    tag,
    label: `${tag.toUpperCase()}${el.className ? ` · ${String(el.className).split(/\s+/)[0]}` : ''}`,
    src: tag === 'img' ? el.getAttribute('src') ?? '' : '',
    alt: tag === 'img' ? el.getAttribute('alt') ?? '' : '',
    backgroundImage: tag === 'img' ? '' : readBackgroundUrl(el),
    text,
    fontSize: styles ? `${Math.round(Number.parseFloat(styles.fontSize) || 16)}` : '16',
    color: styles ? rgbToHex(styles.color) : '#000000',
    backgroundColor: styles && styles.backgroundColor !== 'rgba(0, 0, 0, 0)' && styles.backgroundColor !== 'transparent'
      ? rgbToHex(styles.backgroundColor)
      : '#ffffff',
    textAlign: styles?.textAlign || 'left',
    padding: styles ? `${Math.round(Number.parseFloat(styles.paddingTop) || 0)}` : '0',
  }
}

export function findById(doc: Document, id: string) {
  return doc.querySelector(`[data-wb-id="${id}"]`) as HTMLElement | null
}
