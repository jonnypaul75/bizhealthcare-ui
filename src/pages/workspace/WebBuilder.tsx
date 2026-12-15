import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import JSZip from 'jszip'
import {
  getAiAssistantWidgetConfig,
  getWebBuilderProjects,
  redesignWebBuilderPage,
  saveWebBuilderProject,
  type AiAssistantWidgetSettings,
} from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Toast } from '../../components/Toast'
import '../../styles/pages/web-builder.css'
import {
  assistantWidgetAssetVersion,
  assistantWidgetEmbedEndComment,
  assistantWidgetEmbedStartComment,
  createAssistantWidgetEmbedSnippet,
  createPublicAssistantWidgetConfig,
  getAssistantWidgetApiBaseUrl,
  widgetConfigForPlan,
} from './assistantWidgetEmbed'

import {
  ensureSelectionStyles,
  findById,
  listPageImages,
  readBackgroundUrl,
  readSelection,
  serializeDocument,
  stampElementIds,
  type PageImage,
  type SelectedElement,
} from '../../web-builder/dom'
import {
  findPageByPath,
  getActiveCss,
  getActivePage,
  injectCss,
  newId,
  prepareExportHtml,
  seedProjectFromTemplate,
  withPageNavBridge,
  type AssistantWidgetPosition,
  type WebBuilderDesign,
  type WebBuilderProject,
} from '../../web-builder/project'
import { listProjects, saveProject } from '../../web-builder/storage'
import { findTemplate, type WebTemplate } from '../../web-builder/templates'

type Viewport = 'desktop' | 'tablet' | 'mobile'
type EditorMode = 'visual' | 'html' | 'css'
type DesignField = keyof WebBuilderDesign

/** Same breakpoint as web-builder-responsive.css: below it the panels stack. */
const STACK_QUERY = '(max-width: 1024px)'
const isStacked = () => typeof window !== 'undefined' && window.matchMedia(STACK_QUERY).matches

/* ------------------------------------------------------------------ *
 * Theme: light / dark / system + accent colour
 * "system" follows the APP's own theme setting, then the OS setting.
 * ------------------------------------------------------------------ */
type ThemeMode = 'system' | 'light' | 'dark'
type ThemeScheme = 'light' | 'dark'
type ThemeAccent = 'violet' | 'blue' | 'emerald' | 'rose' | 'amber'

const THEME_STORAGE_KEY = 'web-builder:theme'

/** Where the host app might keep its theme. Add your own key here if it is not listed. */
const APP_THEME_STORAGE_KEYS = ['theme', 'color-theme', 'color-scheme', 'colorScheme', 'app-theme', 'bizsuite-theme', 'bizsuite:theme']
/** Attributes the host app might set on <html> or <body>. */
const APP_THEME_ATTRIBUTES = ['data-theme', 'data-bs-theme', 'data-color-scheme', 'data-color-mode', 'data-mode']
const DARK_CLASSES = ['dark', 'dark-mode', 'dark-theme', 'theme-dark', 'night']
const LIGHT_CLASSES = ['light', 'light-mode', 'light-theme', 'theme-light']

const themeAccents: Array<{ id: ThemeAccent; label: string; color: string }> = [
  { id: 'violet', label: 'Violet', color: '#6d4aff' },
  { id: 'blue', label: 'Blue', color: '#2f6fed' },
  { id: 'emerald', label: 'Emerald', color: '#0f9d6b' },
  { id: 'rose', label: 'Rose', color: '#e11d48' },
  { id: 'amber', label: 'Amber', color: '#e08a00' },
]

function schemeFromValue(value: string | null | undefined): ThemeScheme | null {
  if (!value) return null
  const text = value.toLowerCase()
  if (text.includes('dark')) return 'dark'
  if (text.includes('light')) return 'light'
  return null
}

/** The theme currently used by the host app (attributes, classes, storage), else the OS setting. */
function detectAppScheme(): ThemeScheme {
  if (typeof document === 'undefined') return 'light'
  for (const node of [document.documentElement, document.body]) {
    if (!node) continue
    for (const attribute of APP_THEME_ATTRIBUTES) {
      const hit = schemeFromValue(node.getAttribute(attribute))
      if (hit) return hit
    }
    const classes = Array.from(node.classList).map((name) => name.toLowerCase())
    if (classes.some((name) => DARK_CLASSES.includes(name))) return 'dark'
    if (classes.some((name) => LIGHT_CLASSES.includes(name))) return 'light'
  }
  const declared = schemeFromValue(document.documentElement.style.colorScheme)
  if (declared) return declared
  try {
    for (const key of APP_THEME_STORAGE_KEYS) {
      const hit = schemeFromValue(window.localStorage.getItem(key))
      if (hit) return hit
    }
  } catch {
    /* storage unavailable */
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function readStoredTheme(): { mode: ThemeMode; accent: ThemeAccent } {
  const fallback = { mode: 'system' as ThemeMode, accent: 'violet' as ThemeAccent }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as { mode?: string; accent?: string }
    return {
      mode: parsed.mode === 'light' || parsed.mode === 'dark' || parsed.mode === 'system' ? parsed.mode : fallback.mode,
      accent: themeAccents.some((item) => item.id === parsed.accent) ? (parsed.accent as ThemeAccent) : fallback.accent,
    }
  } catch {
    return fallback
  }
}

function ModeIcon({ kind }: { kind: ThemeMode }) {
  const common = { viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
  if (kind === 'light') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    )
  }
  if (kind === 'dark') {
    return (
      <svg {...common}>
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  )
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function slugify(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site'
}

function withVoiceChatWidget(
  html: string,
  settings: AiAssistantWidgetSettings | null,
  addWidget: boolean,
  position: AssistantWidgetPosition,
  previewOnly = false,
) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const doctype = html.match(/<!doctype[^>]*>/i)?.[0] ?? '<!DOCTYPE html>'
  const serialize = () => `${doctype}\n${doc.documentElement.outerHTML}`
  const widgetMarkers = new Set([assistantWidgetEmbedStartComment, assistantWidgetEmbedEndComment])
  const commentWalker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT)
  const commentsToRemove: Node[] = []
  while (commentWalker.nextNode()) {
    const comment = commentWalker.currentNode
    if (comment.nodeValue && widgetMarkers.has(comment.nodeValue.trim())) commentsToRemove.push(comment)
  }
  commentsToRemove.forEach((comment) => comment.parentNode?.removeChild(comment))

  const planConfig = settings ? widgetConfigForPlan(settings) : null
  if (!addWidget || !settings?.configured || !settings.features.widgetAllowed || !planConfig?.enabled) {
    doc.getElementById('bizsuite-voice-chat')?.remove()
    doc.querySelectorAll('link[data-bizsuite-voice-chat], link[href*="voice-chat.css"]')
      .forEach((element) => element.remove())
    doc.querySelectorAll('script[data-bizsuite-voice-chat], script[src*="voice-chat.js"]')
      .forEach((element) => element.remove())
    return serialize()
  }

  const config = createPublicAssistantWidgetConfig(
    planConfig,
    settings.tenantId,
    settings.tenantName,
    { launcherPosition: position, previewOnly },
  )

  const apiBaseUrl = getAssistantWidgetApiBaseUrl(planConfig)
  const widgetBaseUrl = `${apiBaseUrl}/voice-chat`

  let root = doc.getElementById('bizsuite-voice-chat')
  if (!root) {
    root = doc.createElement('div')
    root.id = 'bizsuite-voice-chat'
    doc.body.appendChild(root)
  }

  let stylesheet = doc.querySelector<HTMLLinkElement>(
    'link[data-bizsuite-voice-chat], link[href*="voice-chat.css"]',
  )
  if (!stylesheet) {
    stylesheet = doc.createElement('link')
    stylesheet.rel = 'stylesheet'
  }
  doc.head.appendChild(stylesheet)
  stylesheet.dataset.bizsuiteVoiceChat = 'true'
  stylesheet.href = `${widgetBaseUrl}/voice-chat.css?v=${assistantWidgetAssetVersion}`
  doc.head.insertBefore(doc.createComment(` ${assistantWidgetEmbedStartComment} `), stylesheet)

  let script = doc.querySelector<HTMLScriptElement>(
    'script[data-bizsuite-voice-chat], script[src*="voice-chat.js"]',
  )
  if (!script) {
    script = doc.createElement('script')
  }
  script.dataset.bizsuiteVoiceChat = 'true'
  script.dataset.apiBaseUrl = apiBaseUrl
  script.dataset.autoConnect = 'true'
  script.dataset.widgetConfig = JSON.stringify(config)
  script.src = `${widgetBaseUrl}/voice-chat.js?v=${assistantWidgetAssetVersion}`
  doc.body.appendChild(script)
  doc.body.appendChild(doc.createComment(` ${assistantWidgetEmbedEndComment} `))

  return serialize()
}

function normalizeSiteUrl(value: string) {
  if (!value.trim()) return null
  try {
    const url = new URL(value.trim())
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null
    return url.toString().replace(/\/+$/, '')
  } catch {
    return null
  }
}

function withSiteUrl(html: string, value: string, pagePath: string) {
  const siteUrl = normalizeSiteUrl(value)
  if (!siteUrl) return html
  const pageUrl = pagePath.toLowerCase() === 'index.html'
    ? siteUrl
    : new URL(pagePath, `${siteUrl}/`).toString()
  const doc = new DOMParser().parseFromString(html, 'text/html')
  let canonical = doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!canonical) {
    canonical = doc.createElement('link')
    canonical.rel = 'canonical'
    doc.head.appendChild(canonical)
  }
  canonical.href = pageUrl
  return `<!DOCTYPE html>\n${doc.documentElement.outerHTML}`
}

function pagePreviewHtml(html: string, pagePath: string, project: WebBuilderProject, cssFiles = project.cssFiles) {
  return injectCss(withSiteUrl(html, project.design?.siteUrl ?? '', pagePath), cssFiles)
}

function createEmptyProject() {
  return seedProjectFromTemplate(findTemplate('site-enterprise-clinic'))
}

function updateSavedDiagnosticSample(project: WebBuilderProject): WebBuilderProject {
  if (project.templateId !== 'site-enterprise-clinic') return project

  const template = findTemplate('site-enterprise-clinic')
  const templatePage = template.files?.pages.find((page) => page.path === 'index.html')
  const templateCss = template.files?.css.find((file) => file.name === 'styles.css')
  if (!templatePage || !templateCss) return project

  let updated = false
  const pages = project.pages.map((page) => {
    const doc = new DOMParser().parseFromString(page.html, 'text/html')
    if (!doc.querySelector('.report-card') || !doc.querySelector('.result-card')) return page

    const sourceDoc = new DOMParser().parseFromString(templatePage.html, 'text/html')
    const currentVisual = doc.querySelector('.hero-visual')
    const latestVisual = sourceDoc.querySelector('.hero-visual')
    if (!currentVisual || !latestVisual) return page

    currentVisual.replaceWith(doc.importNode(latestVisual, true))
    const doctype = page.html.match(/<!doctype[^>]*>/i)?.[0] ?? '<!DOCTYPE html>'
    updated = true
    return {
      ...page,
      html: stampElementIds(`${doctype}\n${doc.documentElement.outerHTML}`),
    }
  })

  if (!updated) return project

  return {
    ...project,
    pages,
    cssFiles: project.cssFiles.some((file) => file.name === templateCss.name)
      ? project.cssFiles.map((file) =>
        file.name === templateCss.name ? { ...file, content: templateCss.content } : file,
      )
      : [...project.cssFiles, { id: 'css-styles', name: templateCss.name, content: templateCss.content }],
  }
}

function isUnrelatedSavedProject(project: WebBuilderProject | null) {
  if (!project) return false
  const pageText = project.pages.map((page) => `${page.name} ${page.path} ${page.html}`).join(' ').toLowerCase()
  return pageText.includes("you're invited")
    || pageText.includes('aarav')
    || pageText.includes('ananya')
    || pageText.includes('wedding')
    || pageText.includes('the grand celebration')
}

function DeviceIcon({ kind }: { kind: Viewport }) {
  if (kind === 'desktop') {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8" />
        <path d="M12 16v4" />
      </svg>
    )
  }
  if (kind === 'tablet') {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M11 17h2" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="8" y="2" width="8" height="20" rx="2" />
      <path d="M11 18h2" />
    </svg>
  )
}

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {dir === 'left' ? <path d="M15 6l-6 6 6 6" /> : <path d="M9 6l6 6-6 6" />}
    </svg>
  )
}

const viewports: Array<{ id: Viewport; label: string; width: string }> = [
  { id: 'desktop', label: 'Desktop', width: '100%' },
  { id: 'tablet', label: 'Tablet', width: '768px' },
  { id: 'mobile', label: 'Mobile', width: '390px' },
]

const aiPresets = [
  'Make this page feel more modern and premium for a clinic',
  'Warm wellness redesign with soft colors and generous spacing',
  'Bold dark hospital landing with strong CTAs',
  'Simplify layout for mobile-first readability',
  'Improve typography hierarchy and section spacing only',
]

function withHtmlClickBridge(source: string) {
  const clickBridge = `<script>(function(){
    document.addEventListener('click', function(event) {
      var node = event.target;
      if (!node || !node.tagName) return;
      var anchor = node.closest ? node.closest('a[href]') : null;
      if (anchor) {
        var href = anchor.getAttribute('href') || '';
        if (href && href.charAt(0) !== '#' && !/^(https?:|mailto:|tel:)/i.test(href) && (/\\.html?(?:$|[?#])/i.test(href) || href.indexOf('.') === -1)) {
          event.preventDefault();
          event.stopPropagation();
          window.parent.postMessage({ type: 'web-builder-page-nav', href: href }, '*');
          return;
        }
      }
      event.preventDefault();
      event.stopPropagation();
      var tag = node.tagName.toLowerCase();
      var sameTag = Array.prototype.slice.call(document.getElementsByTagName(tag));
      var payload = {
        type: 'web-builder-preview-click',
        id: node.id || '',
        builderId: node.getAttribute('data-wb-id') || '',
        tag: tag,
        className: typeof node.className === 'string' ? node.className : '',
        tagIndex: sameTag.indexOf(node)
      };
      window.parent.postMessage(payload, '*');
      if (window.__wbLastClicked) window.__wbLastClicked.style.outline = '';
      node.style.outline = '3px solid #7c3aed';
      window.__wbLastClicked = node;
    }, true);
  })();<\/script>`
  if (/<\/body\s*>/i.test(source)) return source.replace(/<\/body\s*>/i, `${clickBridge}</body>`)
  return `${source}${clickBridge}`
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function updatePageHtml(project: WebBuilderProject, pageId: string, html: string): WebBuilderProject {
  return {
    ...project,
    pages: project.pages.map((page) => (page.id === pageId ? { ...page, html } : page)),
  }
}

function updateCssContent(project: WebBuilderProject, cssId: string, content: string): WebBuilderProject {
  return {
    ...project,
    cssFiles: project.cssFiles.map((file) => (file.id === cssId ? { ...file, content } : file)),
  }
}

/* ------------------------------------------------------------------ *
 * Text helpers: "pure text" elements contain only text nodes and <br>.
 * For those, the editor shows real line breaks (\n <-> <br>).
 * For mixed elements (e.g. <p><strong>..</strong> text</p>) only the
 * first direct text node is edited, so child elements are never lost.
 * ------------------------------------------------------------------ */
function isPureText(el: Element) {
  return Array.from(el.childNodes).every(
    (n) => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.COMMENT_NODE || n.nodeName === 'BR',
  )
}

function extractText(el: Element) {
  if (isPureText(el)) {
    return Array.from(el.childNodes)
      .map((n) => (n.nodeName === 'BR' ? '\n' : n.nodeType === Node.TEXT_NODE ? n.textContent ?? '' : ''))
      .join('')
  }
  const first = Array.from(el.childNodes).find((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim())
  return first?.textContent ?? ''
}

const MAX_IMAGE_EDGE = 1600
const BACKGROUND_TAGS = new Set(['div', 'section', 'header', 'footer', 'main', 'article', 'aside', 'nav', 'figure'])

/** Reads an image as a data URL, downscaling large photos so projects fit in localStorage. */
function readImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the selected image.'))
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : ''
      if (!dataUrl) return reject(new Error('Could not read the selected image.'))
      if (/image\/(svg\+xml|gif)/i.test(file.type)) return resolve(dataUrl)
      const img = new Image()
      img.onerror = () => resolve(dataUrl)
      img.onload = () => {
        const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(img.naturalWidth, img.naturalHeight))
        if (scale === 1 && file.size < 400_000) return resolve(dataUrl)
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.naturalWidth * scale)
        canvas.height = Math.round(img.naturalHeight * scale)
        const context = canvas.getContext('2d')
        if (!context) return resolve(dataUrl)
        context.drawImage(img, 0, 0, canvas.width, canvas.height)
        const output = canvas.toDataURL('image/webp', 0.85)
        resolve(output.startsWith('data:image/webp') && output.length < dataUrl.length ? output : dataUrl)
      }
      img.src = dataUrl
    }
    reader.readAsDataURL(file)
  })
}

function hasOwnText(el: Element) {
  return Array.from(el.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim())
}

/** readSelection from dom.ts, but with a text value that understands <br>. */
function readSel(el: HTMLElement): SelectedElement {
  return { ...readSelection(el), text: extractText(el) } as SelectedElement
}

/** Applies a property patch to ONE element. Used on both live and static copies. */
function applyPatch(el: HTMLElement, patch: Partial<SelectedElement>) {
  const doc = el.ownerDocument
  if (patch.text != null) {
    const text = String(patch.text)
    if (isPureText(el)) {
      el.textContent = ''
      text.split('\n').forEach((line, i) => {
        if (i) el.appendChild(doc.createElement('br'))
        el.appendChild(doc.createTextNode(line))
      })
    } else {
      const textNode = Array.from(el.childNodes).find(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim(),
      )
      if (textNode) textNode.textContent = text
      else el.insertBefore(doc.createTextNode(text), el.firstChild)
    }
  }
  if (patch.src != null && el.tagName.toLowerCase() === 'img') {
    el.setAttribute('src', patch.src)
    el.removeAttribute('srcset')
    el.removeAttribute('sizes')
    if (el.parentElement?.tagName.toLowerCase() === 'picture') {
      el.parentElement.querySelectorAll('source').forEach((source) => source.remove())
    }
  }
  if (patch.alt != null && el.tagName.toLowerCase() === 'img') el.setAttribute('alt', patch.alt)
  if (patch.backgroundImage != null) {
    if (patch.backgroundImage) {
      el.style.backgroundImage = `url("${patch.backgroundImage.replace(/"/g, '%22')}")`
      if (!el.style.backgroundSize) el.style.backgroundSize = 'cover'
      if (!el.style.backgroundPosition) el.style.backgroundPosition = 'center'
    } else {
      el.style.backgroundImage = 'none'
    }
  }
  if (patch.fontSize != null) el.style.fontSize = `${patch.fontSize}px`
  if (patch.color != null) el.style.color = patch.color
  if (patch.backgroundColor != null) el.style.backgroundColor = patch.backgroundColor
  if (patch.textAlign != null) el.style.textAlign = patch.textAlign
  if (patch.padding != null) el.style.padding = `${patch.padding}px`
}


/**
 * Some uploaded pages fill their text from a script at load time, e.g.
 *   const INVITATION = { personOne: "Aarav" }  ->  byId("personOne").textContent = ...
 * Editing only the HTML text is then undone every time the preview reloads,
 * because the script overwrites it. So when a text edit hits an element that is
 * bound this way, we also rewrite the matching string in the page's own <script>.
 */
function syncDataBinding(doc: Document, el: HTMLElement, oldText: string, newText: string) {
  const id = el.id
  if (!id) return
  const quote = (value: string, q: string) =>
    q + value.replace(/\\/g, '\\\\').split(q).join('\\' + q).replace(/\r?\n/g, '\\n') + q

  doc.querySelectorAll('script:not([src])').forEach((script) => {
    const original = script.textContent ?? ''
    let code = original

    // 1) key bound by id:  personOne: "Aarav"
    const keyPattern = new RegExp('(\\b' + escapeRegExp(id) + '\\s*:\\s*)(["\'])((?:\\\\.|(?!\\2)[^\\\\])*)\\2')
    if (keyPattern.test(code)) {
      code = code.replace(keyPattern, (_m, prefix: string, q: string) => prefix + quote(newText, q))
    } else if (oldText.trim()) {
      // 2) derived element (e.g. #mapVenueName): replace the literal that held the old text
      const literal = new RegExp('(["\'])' + escapeRegExp(oldText) + '\\1', 'g')
      code = code.replace(literal, (_m, q: string) => quote(newText, q))
    }
    if (code !== original) script.textContent = code
  })
}

export function WebBuilderScreen() {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const previewResizeCleanupRef = useRef<(() => void) | null>(null)
  const templateFileRef = useRef<HTMLInputElement>(null)
  const imageFileRef = useRef<HTMLInputElement>(null)
  const imageTargetRef = useRef<'src' | 'background'>('src')
  const htmlTextareaRef = useRef<HTMLTextAreaElement>(null)
  const htmlPreviewFrameRef = useRef<HTMLIFrameElement>(null)
  const projectRef = useRef<WebBuilderProject | null>(null)

  const [project, setProject] = useState<WebBuilderProject>(() =>
    updateSavedDiagnosticSample(
      listProjects().find((saved) => saved.templateId === 'site-enterprise-clinic')
        ?? createEmptyProject(),
    ),
  )
  const [siteUrlDraft, setSiteUrlDraft] = useState('')
  const [html, setHtml] = useState(() => getActivePage(project).html)
  const [cssDraft, setCssDraft] = useState('')
  const [frameHtml, setFrameHtml] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [voiceChatConfig, setVoiceChatConfig] = useState<AiAssistantWidgetSettings | null>(null)
  const [voiceChatConfigError, setVoiceChatConfigError] = useState('')
  const [dirty, setDirty] = useState(false)
  const [previewKey, setPreviewKey] = useState(0)
  const [viewport, setViewport] = useState<Viewport>('desktop')
  const [mode, setMode] = useState<EditorMode>('visual')
  // side panels start collapsed on tablets / phones so the preview gets the space
  const [leftOpen, setLeftOpen] = useState(() => !isStacked())
  const [rightOpen, setRightOpen] = useState(() => !isStacked())
  const [pagesOpen, setPagesOpen] = useState(true)
  const [showHtmlPreview, setShowHtmlPreview] = useState(true)
  const [history, setHistory] = useState<string[]>(() => [getActivePage(project).html])
  const [historyIndex, setHistoryIndex] = useState(0)
  const [selection, setSelection] = useState<SelectedElement | null>(null)
  const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false)
  const [pendingTemplateUpload, setPendingTemplateUpload] = useState<File | null>(null)
  const [templateUploadBusy, setTemplateUploadBusy] = useState(false)
  const [pageImages, setPageImages] = useState<PageImage[]>([])
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiIncludeCss, setAiIncludeCss] = useState(true)
  const [aiBusy, setAiBusy] = useState(false)
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => readStoredTheme().mode)
  const [themeAccent, setThemeAccent] = useState<ThemeAccent>(() => readStoredTheme().accent)
  const [appScheme, setAppScheme] = useState<ThemeScheme>(() => detectAppScheme())
  const [themeOpen, setThemeOpen] = useState(false)
  const themeMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    getAiAssistantWidgetConfig()
      .then((config) => {
        if (active) {
          setVoiceChatConfig(config)
          setVoiceChatConfigError('')
        }
      })
      .catch((configError: unknown) => {
        if (active) {
          const message = configError instanceof Error
            ? `Could not load AI Assistant widget settings: ${configError.message}`
            : 'Could not load AI Assistant widget settings.'
          setVoiceChatConfigError(message)
        }
      })
    return () => { active = false }
  }, [])

  const activePage = useMemo(() => getActivePage(project), [project])
  const activeCss = useMemo(() => getActiveCss(project), [project])
  const editingCss = Boolean(project.activeCssId && activeCss)
  const frameWidth = viewports.find((item) => item.id === viewport)?.width ?? '100%'
  const assistantWidgetEnabled = project.design?.assistantWidgetEnabled ?? false
  const assistantWidgetPosition = project.design?.assistantWidgetPosition ?? 'bottom-right'
  const planWidgetConfig = voiceChatConfig ? widgetConfigForPlan(voiceChatConfig) : null
  const assistantWidgetEmbedSnippet =
    voiceChatConfig?.configured && voiceChatConfig.features.widgetAllowed && planWidgetConfig?.enabled
      ? createAssistantWidgetEmbedSnippet(
        planWidgetConfig,
        voiceChatConfig.tenantId,
        voiceChatConfig.tenantName,
        { launcherPosition: assistantWidgetPosition },
      )
      : ''
  const previewSource = useMemo(
    () => withPageNavBridge(withVoiceChatWidget(
      pagePreviewHtml(html, activePage.path, project),
      voiceChatConfig,
      assistantWidgetEnabled,
      assistantWidgetPosition,
      true,
    )),
    [html, activePage.path, project, voiceChatConfig, assistantWidgetEnabled, assistantWidgetPosition],
  )

  projectRef.current = project
  const resolvedTheme: ThemeScheme = themeMode === 'system' ? appScheme : themeMode

  function getDoc() {
    return iframeRef.current?.contentDocument ?? null
  }

  function updateDesign<K extends DesignField>(field: K, value: NonNullable<WebBuilderDesign[K]>) {
    const current = projectRef.current ?? project
    const next = { ...current, design: { ...current.design, [field]: value } }
    projectRef.current = next
    setProject(next)
    setDirty(true)
    const page = getActivePage(next)
    setFrameHtml(pagePreviewHtml(page.html, page.path, next))
    setPreviewKey((key) => key + 1)
  }

  function fitPreviewHeight() {
    const frame = iframeRef.current
    const doc = frame?.contentDocument
    if (!frame || !doc?.documentElement) return
    const stage = frame.closest('.web-builder-stage') as HTMLElement | null
    const wasAtScrollableBottom = Boolean(
      stage &&
      stage.scrollHeight > stage.clientHeight &&
      stage.scrollHeight - stage.scrollTop - stage.clientHeight <= 2,
    )
    doc.documentElement.style.height = 'auto'
    doc.documentElement.style.overflow = 'visible'
    if (doc.body) {
      doc.body.style.height = 'auto'
      doc.body.style.overflow = 'visible'
      doc.body.style.minHeight = '0'
    }
    const room = stage
      ? isStacked()
        ? Math.min(window.innerHeight * 0.75, 760)
        : stage.clientHeight - 24
      : 0
    const height = Math.max(
      doc.documentElement.scrollHeight,
      doc.body?.scrollHeight ?? 0,
      room,
      480,
    )
    frame.style.height = `${height}px`
    if (wasAtScrollableBottom && stage) {
      requestAnimationFrame(() => { stage.scrollTop = stage.scrollHeight })
    }
  }

  function remountPreview(nextHtml: string) {
    const stamped = stampElementIds(nextHtml)
    setHtml(stamped)
    setProject((current) => updatePageHtml(current, current.activePageId, stamped))
    const currentProject = projectRef.current ?? project
    const page = getActivePage(currentProject)
    setFrameHtml(pagePreviewHtml(stamped, page.path, currentProject))
    setPreviewKey((value) => value + 1)
    setSelection(null)
    return stamped
  }

  function pushHistory(next: string) {
    setHistory((current) => {
      const clipped = current.slice(0, historyIndex + 1)
      const updated = [...clipped, next].slice(-40)
      setHistoryIndex(updated.length - 1)
      return updated
    })
  }

  function commitHtml(next: string, options?: { remount?: boolean; history?: boolean }) {
    const stamped = stampElementIds(next)
    setHtml(stamped)
    setProject((current) => updatePageHtml(current, current.activePageId, stamped))
    setDirty(true)
    if (options?.history !== false) pushHistory(stamped)
    if (options?.remount) {
      const currentProject = projectRef.current ?? project
      const page = getActivePage(currentProject)
      setFrameHtml(pagePreviewHtml(stamped, page.path, currentProject))
      setPreviewKey((value) => value + 1)
      setSelection(null)
    }
    return stamped
  }

  /**
   * The `html` state is ALWAYS the clean, static source.
   * We never serialize the live iframe DOM, because the live DOM contains
   * JS-generated nodes (e.g. nav dots), animation classes, injected <style>
   * tags and the nav bridge script, which would be saved and then duplicated
   * on the next load.
   */
  function flushLiveHtml(): string {
    if (mode === 'css' && project.activeCssId) {
      setProject((current) => updateCssContent(current, current.activeCssId!, cssDraft))
    }
    return html
  }

  function activateProject(loaded: WebBuilderProject, isDirty: boolean) {
    // make sure every element has a data-wb-id so it can be selected
    const stampedPages = loaded.pages.map((page) => ({ ...page, html: stampElementIds(page.html) }))
    const prepared: WebBuilderProject = { ...loaded, pages: stampedPages, activeCssId: null }
    const page = getActivePage(prepared)
    setProject(prepared)
    setSiteUrlDraft(prepared.design?.siteUrl ?? '')
    setHtml(page.html)
    setCssDraft('')
    setFrameHtml(pagePreviewHtml(page.html, page.path, prepared))
    setPreviewKey((value) => value + 1)
    setHistory([page.html])
    setHistoryIndex(0)
    setMode('visual')
    setSelection(null)
    setDirty(isDirty)
    setNotice('')
    setError('')
  }

  async function handleTemplateUpload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return

    if (dirty) {
      setPendingTemplateUpload(file)
      return
    }
    await uploadTemplate(file)
  }

  async function uploadTemplate(file: File) {
    setTemplateUploadBusy(true)
    try {
      if (!/\.html?$/i.test(file.name)) throw new Error('Choose an .html or .htm file.')
      const rawHtml = await file.text()
      if (!rawHtml.trim()) throw new Error('The selected HTML file is empty.')
      const fallbackName = file.name.replace(/\.html?$/i, '').trim() || 'Uploaded site'
      const title = new DOMParser().parseFromString(rawHtml, 'text/html').title.trim()
      const template: WebTemplate = {
        id: newId('uploaded'),
        name: title || fallbackName,
        blurb: 'Uploaded HTML template',
        tone: 'light',
        html: stampElementIds(rawHtml),
      }
      activateProject(seedProjectFromTemplate(template), true)
      setNotice('Website uploaded. Review the preview and save it for this clinic.')
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Could not load HTML template.')
      setNotice('')
    } finally {
      setTemplateUploadBusy(false)
      setPendingTemplateUpload(null)
    }
  }

  async function confirmTemplateUpload() {
    if (pendingTemplateUpload) await uploadTemplate(pendingTemplateUpload)
  }

  useEffect(() => {
    let active = true
    getWebBuilderProjects()
      .then((savedProject) => {
        if (!active) return
        if (!savedProject) return
        if (isUnrelatedSavedProject(savedProject)) {
          activateProject(createEmptyProject(), false)
          return
        }
        const currentProject = updateSavedDiagnosticSample(savedProject)
        saveProject(currentProject)
        if (!dirty) activateProject(currentProject, false)
      })
      .catch((loadError: unknown) => {
        if (!active) return
        setError(
          loadError instanceof Error
            ? `Could not load this clinic's saved websites: ${loadError.message}`
            : "Could not load this clinic's saved websites.",
        )
      })
    return () => { active = false }
  // Hydrate the tenant's single saved website; local previews remain usable if this endpoint is unavailable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const id = window.setTimeout(() => fitPreviewHeight(), 40)
    return () => window.clearTimeout(id)
  }, [viewport, mode, leftOpen, rightOpen, previewKey])

  useEffect(() => () => previewResizeCleanupRef.current?.(), [])

  // keep the preview sized to the window (browser zoom, resize, rotate)
  useEffect(() => {
    let timer = 0
    const onResize = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => fitPreviewHeight(), 80)
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  // follow the host app's theme (and the OS) while "System" is selected
  useEffect(() => {
    const update = () => setAppScheme(detectAppScheme())
    update()
    const observer = new MutationObserver(update)
    const options = { attributes: true, attributeFilter: ['class', 'style', ...APP_THEME_ATTRIBUTES] }
    observer.observe(document.documentElement, options)
    if (document.body) observer.observe(document.body, options)
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', update)
    window.addEventListener('storage', update)
    return () => {
      observer.disconnect()
      media.removeEventListener('change', update)
      window.removeEventListener('storage', update)
    }
  }, [])

  // remember the user's choice
  useEffect(() => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ mode: themeMode, accent: themeAccent }))
    } catch {
      /* storage unavailable */
    }
  }, [themeMode, themeAccent])

  // close the theme menu on outside click / Escape
  useEffect(() => {
    if (!themeOpen) return undefined
    const onDown = (event: MouseEvent) => {
      if (!themeMenuRef.current?.contains(event.target as Node)) setThemeOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setThemeOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [themeOpen])

  // collapse / expand the side panels when crossing the tablet breakpoint
  useEffect(() => {
    const query = window.matchMedia(STACK_QUERY)
    const onChange = (event: MediaQueryListEvent) => {
      setLeftOpen(!event.matches)
      setRightOpen(!event.matches)
    }
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  function scrollTextareaToIndex(editor: HTMLTextAreaElement, source: string, index: number) {
    const style = window.getComputedStyle(editor)
    const mirror = document.createElement('div')
    const marker = document.createElement('span')
    const safeIndex = Math.max(0, Math.min(index, source.length))
    Object.assign(mirror.style, {
      position: 'fixed',
      left: '-100000px',
      top: '0',
      visibility: 'hidden',
      pointerEvents: 'none',
      boxSizing: 'border-box',
      width: `${editor.clientWidth}px`,
      padding: style.padding,
      border: '0',
      margin: '0',
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      fontStyle: style.fontStyle,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      wordBreak: 'break-word',
      tabSize: style.tabSize,
    } as CSSStyleDeclaration)
    marker.textContent = '\u200b'
    mirror.appendChild(document.createTextNode(source.slice(0, safeIndex)))
    mirror.appendChild(marker)
    document.body.appendChild(mirror)
    const mirrorRect = mirror.getBoundingClientRect()
    const markerRect = marker.getBoundingClientRect()
    const desiredTop = Math.max(0, markerRect.top - mirrorRect.top - editor.clientHeight * 0.3)
    document.body.removeChild(mirror)
    editor.scrollTop = desiredTop
    requestAnimationFrame(() => { editor.scrollTop = desiredTop })
  }

  function jumpToHtmlTag(details: { id?: string; builderId?: string; tag?: string; className?: string; tagIndex?: number }) {
    const editor = htmlTextareaRef.current
    if (!editor) return
    const source = editor.value
    let tagStart = -1
    let tagEnd = -1
    const exactId = details.builderId || details.id
    if (exactId) {
      const builderPattern = new RegExp(`<[a-z][^>]*\\bdata-wb-id\\s*=\\s*(["'])${escapeRegExp(exactId)}\\1[^>]*>`, 'i')
      const builderMatch = builderPattern.exec(source)
      if (builderMatch) {
        tagStart = builderMatch.index
        tagEnd = tagStart + builderMatch[0].length
      } else if (details.id) {
        const idPattern = new RegExp(`<[a-z][^>]*\\bid\\s*=\\s*(["'])${escapeRegExp(details.id)}\\1[^>]*>`, 'i')
        const match = idPattern.exec(source)
        if (match) {
          tagStart = match.index
          tagEnd = tagStart + match[0].length
        }
      }
    }
    if (tagStart < 0 && details.className) {
      const firstClass = details.className.trim().split(/\s+/)[0]
      if (firstClass) {
        const classPattern = new RegExp(`<[a-z][^>]*\\bclass\\s*=\\s*(["'])[^"']*\\b${escapeRegExp(firstClass)}\\b[^"']*\\1[^>]*>`, 'i')
        const match = classPattern.exec(source)
        if (match) {
          tagStart = match.index
          tagEnd = tagStart + match[0].length
        }
      }
    }
    if (tagStart < 0 && details.tag) {
      const tagPattern = new RegExp(`<${escapeRegExp(details.tag)}(?:\\s|>)`, 'gi')
      let match: RegExpExecArray | null
      let index = 0
      while ((match = tagPattern.exec(source))) {
        if (index++ === (details.tagIndex || 0)) {
          tagStart = match.index
          tagEnd = source.indexOf('>', tagStart) + 1
          break
        }
      }
    }
    if (tagStart < 0 || tagEnd <= tagStart) return

    let selectionStart = tagStart
    let selectionEnd = tagEnd
    const clickedTag = details.tag?.toLowerCase()
    const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
    if (clickedTag && !voidTags.has(clickedTag)) {
      const closingPattern = new RegExp(`</${escapeRegExp(clickedTag)}\\s*>`, 'ig')
      closingPattern.lastIndex = tagEnd
      const closingMatch = closingPattern.exec(source)
      if (closingMatch && closingMatch.index > tagEnd) {
        const innerStart = tagEnd
        const innerEnd = closingMatch.index
        if (source.slice(innerStart, innerEnd).trim()) {
          selectionStart = innerStart
          selectionEnd = innerEnd
        }
      }
    }

    editor.classList.add('preview-target-selected')
    editor.setSelectionRange(selectionStart, selectionEnd, 'forward')
    editor.focus({ preventScroll: true })
    requestAnimationFrame(() => {
      scrollTextareaToIndex(editor, editor.value, selectionStart)
      editor.setSelectionRange(selectionStart, selectionEnd, 'forward')
    })
  }

  function openPage(pageId: string) {
    flushLiveHtml()
    setProject((current) => {
      const next = { ...current, activePageId: pageId, activeCssId: null }
      const page = getActivePage(next)
      setHtml(page.html)
      setCssDraft('')
      setFrameHtml(pagePreviewHtml(page.html, page.path, next))
      setPreviewKey((value) => value + 1)
      setHistory([page.html])
      setHistoryIndex(0)
      setMode('visual')
      setSelection(null)
      return next
    })
    setDirty(true)
  }

  function openCss(cssId: string) {
    flushLiveHtml()
    setProject((current) => {
      const file = current.cssFiles.find((item) => item.id === cssId)
      setCssDraft(file?.content ?? '')
      setMode('css')
      setSelection(null)
      return { ...current, activeCssId: cssId }
    })
  }

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'web-builder-page-nav') {
        const href = String(event.data.href || '')
        const page = findPageByPath(projectRef.current!, href)
        if (page) openPage(page.id)
        return
      }
      if (event.source !== htmlPreviewFrameRef.current?.contentWindow) return
      if (event.data?.type !== 'web-builder-preview-click') return
      const builderId = event.data?.builderId as string | undefined
      if (builderId) {
        const doc = new DOMParser().parseFromString(html, 'text/html')
        const el = findById(doc, builderId)
        if (el) {
          setSelection(readSel(el as HTMLElement))
          setRightOpen(true)
        }
      }
      jumpToHtmlTag(event.data)
    }
    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [html])

  function onPreviewLoad() {
    const doc = getDoc()
    if (!doc?.body) return
    previewResizeCleanupRef.current?.()
    ensureSelectionStyles(doc)

    let frameId = 0
    const scheduleFit = () => {
      if (frameId) return
      frameId = requestAnimationFrame(() => {
        frameId = 0
        fitPreviewHeight()
      })
    }
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(scheduleFit)
    const mutationObserver = new MutationObserver(scheduleFit)
    resizeObserver?.observe(doc.documentElement)
    resizeObserver?.observe(doc.body)
    mutationObserver.observe(doc.body, { childList: true, subtree: true, characterData: true })
    doc.addEventListener('load', scheduleFit, true)
    void doc.fonts?.ready.then(scheduleFit)
    previewResizeCleanupRef.current = () => {
      resizeObserver?.disconnect()
      mutationObserver.disconnect()
      doc.removeEventListener('load', scheduleFit, true)
      if (frameId) cancelAnimationFrame(frameId)
    }

    fitPreviewHeight()
    requestAnimationFrame(fitPreviewHeight)
    refreshPageImages()
    window.setTimeout(refreshPageImages, 600)

    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null
      if (anchor) {
        const href = anchor.getAttribute('href') || ''
        if (href && href.charAt(0) !== '#' && !/^(https?:|mailto:|tel:)/i.test(href)) {
          const page = findPageByPath(projectRef.current!, href)
          if (page) {
            event.preventDefault()
            event.stopPropagation()
            openPage(page.id)
            return
          }
        }
      }
      event.preventDefault()
      event.stopPropagation()
      if (!target || target === doc.body || target === doc.documentElement) {
        doc.querySelectorAll('.wb-selected').forEach((node) => node.classList.remove('wb-selected'))
        setSelection(null)
        return
      }
      let el = target.closest('[data-wb-id]') as HTMLElement | null
      if (!el) return
      if (el.tagName !== 'IMG' && !hasOwnText(el) && !readBackgroundUrl(el)) {
        const imageBelow = doc
          .elementsFromPoint(event.clientX, event.clientY)
          .find((node) => node.tagName === 'IMG' && node.hasAttribute('data-wb-id')) as HTMLElement | undefined
        if (imageBelow) el = imageBelow
      }
      doc.querySelectorAll('.wb-selected').forEach((node) => node.classList.remove('wb-selected'))
      el.classList.add('wb-selected')
      setSelection(readSel(el))
      setRightOpen(true)
    }

    doc.addEventListener('click', onClick, true)
  }

  function undo() {
    if (editingCss || historyIndex <= 0) return
    const nextIndex = historyIndex - 1
    setHistoryIndex(nextIndex)
    remountPreview(history[nextIndex])
    setDirty(true)
  }

  function redo() {
    if (editingCss || historyIndex >= history.length - 1) return
    const nextIndex = historyIndex + 1
    setHistoryIndex(nextIndex)
    remountPreview(history[nextIndex])
    setDirty(true)
  }

  async function handleSave() {
    try {
      if (siteUrlDraft.trim() && !normalizeSiteUrl(siteUrlDraft))
        throw new Error('Enter a valid website URL beginning with http:// or https://.')
      const currentHtml = flushLiveHtml()
      let nextProject = projectRef.current!
      if (mode === 'visual' || mode === 'html') {
        nextProject = updatePageHtml(nextProject, nextProject.activePageId, currentHtml)
      }
      if (mode === 'css' && nextProject.activeCssId) {
        nextProject = updateCssContent(nextProject, nextProject.activeCssId, cssDraft)
      }
      nextProject = {
        ...nextProject,
        name: nextProject.name.trim() || 'My website',
        design: { ...nextProject.design, siteUrl: siteUrlDraft.trim() },
      }
      const saved = saveProject(nextProject)
      await saveWebBuilderProject(saved)
      setProject(saved)
      setDirty(false)
      setNotice(`Saved website for this clinic · ${new Date(saved.updatedAt).toLocaleString()}`)
      setError('')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save project.')
    }
  }

  function getPreviewHtml() {
    const cssFiles = mode === 'css' && project.activeCssId
      ? project.cssFiles.map((file) => (file.id === project.activeCssId ? { ...file, content: cssDraft } : file))
      : project.cssFiles
    const currentProject = projectRef.current ?? project
    const previewProject = { ...currentProject, design: { ...currentProject.design, siteUrl: siteUrlDraft.trim() } }
    return withVoiceChatWidget(
      pagePreviewHtml(html, activePage.path, previewProject, cssFiles),
      voiceChatConfig,
      previewProject.design?.assistantWidgetEnabled ?? false,
      previewProject.design?.assistantWidgetPosition ?? 'bottom-right',
      true,
    )
  }

  function handlePreview() {
    try {
      setError('')
      if (!voiceChatConfig && !voiceChatConfigError) {
        setError('Checking the saved clinic widget configuration. Try again shortly.')
        return
      }
      if (siteUrlDraft.trim() && !normalizeSiteUrl(siteUrlDraft))
        throw new Error('Enter a valid website URL beginning with http:// or https://.')
      const current = getPreviewHtml()
      const blob = new Blob([current], { type: 'text/html;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const opened = window.open(url, '_blank', 'noopener,noreferrer')
      if (!opened) {
        URL.revokeObjectURL(url)
        setError('Preview blocked. Allow pop-ups for this site, then try again.')
        return
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setNotice(
        voiceChatConfigError
          ? 'Opened website preview without the assistant because its settings could not be checked.'
          : !voiceChatConfig?.configured
            ? 'Opened website preview without the assistant. Save widget settings in AI Assistant, then select the widget in Web Builder.'
              : !voiceChatConfig.features.widgetAllowed
                ? 'Opened website preview without the assistant because it is not included in this clinic plan.'
                : planWidgetConfig?.enabled
              ? assistantWidgetEnabled
                ? 'Opened live preview with the clinic AI Assistant widget.'
                : 'Opened website preview without the assistant. Select the widget in Web Builder.'
                  : 'Opened website preview without the assistant because no assistant features are enabled by the plan.',
      )
    } catch (previewError) {
      setError(previewError instanceof Error ? previewError.message : 'Could not open preview.')
    }
  }

  async function handleExport() {
    try {
      setError('')
      if (!voiceChatConfig && !voiceChatConfigError) {
        setError('Checking the saved clinic widget configuration. Try again shortly.')
        return
      }
      if (siteUrlDraft.trim() && !normalizeSiteUrl(siteUrlDraft))
        throw new Error('Enter a valid website URL beginning with http:// or https://.')
      const currentHtml = flushLiveHtml()
      let nextProject = projectRef.current!
      if (mode === 'visual' || mode === 'html') {
        nextProject = updatePageHtml(nextProject, nextProject.activePageId, currentHtml)
      }
      if (mode === 'css' && nextProject.activeCssId) {
        nextProject = updateCssContent(nextProject, nextProject.activeCssId, cssDraft)
      }
      nextProject = { ...nextProject, design: { ...nextProject.design, siteUrl: siteUrlDraft.trim() } }
      const exportCssFiles = nextProject.cssFiles
      const widgetIncluded = Boolean(
        nextProject.design?.assistantWidgetEnabled &&
        voiceChatConfig?.configured &&
        voiceChatConfig.features.widgetAllowed &&
        planWidgetConfig?.enabled,
      )
      const widgetStatus = voiceChatConfigError
        ? 'not included (settings could not be checked)'
        : !voiceChatConfig
          ? 'not included (settings are still loading)'
          : !voiceChatConfig.configured
            ? 'not included (no saved clinic configuration)'
            : !voiceChatConfig.features.widgetAllowed
              ? 'not included (not included in this clinic plan)'
              : !planWidgetConfig?.enabled
                ? 'not included (the plan allows no enabled assistant features)'
                : !widgetIncluded
                  ? 'not included (not selected in Web Builder)'
                  : `included at ${nextProject.design?.assistantWidgetPosition ?? 'bottom-right'}; hosted by ${new URL(getAssistantWidgetApiBaseUrl(planWidgetConfig)).origin}; the API must be publicly reachable over HTTPS for external websites`
      const zip = new JSZip()
      const folder = zip.folder(slugify(nextProject.name)) ?? zip
      nextProject.pages.forEach((page) => {
        folder.file(
          page.path,
          prepareExportHtml(
            withVoiceChatWidget(
              withSiteUrl(page.html, nextProject.design?.siteUrl ?? '', page.path),
              voiceChatConfig,
              nextProject.design?.assistantWidgetEnabled ?? false,
              nextProject.design?.assistantWidgetPosition ?? 'bottom-right',
            ),
            exportCssFiles,
          ),
        )
      })
      exportCssFiles.forEach((file) => {
        folder.file(file.name, file.content)
      })
      folder.file(
        'README.txt',
        `Exported from BizSuite Web Builder\nSite: ${nextProject.name}\nSite URL: ${nextProject.design?.siteUrl || 'not set'}\nHTML: ${nextProject.pages[0]?.path ?? 'index.html'}\nCSS: ${exportCssFiles[0]?.name ?? 'global.css'}\nAI Assistant widget: ${widgetStatus}.\n\nTo host this site anywhere, upload the exported HTML and CSS files to your web host. The assistant widget assets and connection use the API origin above. Configure the widget API base URL in platform AI Assistant settings; localhost URLs only work on the developer's own computer. The API enables cross-origin access for public voice widget assets and ticket creation. Configure a real HTTPS domain and review production hosting requirements before publishing.\n`,
      )
      const blob = await zip.generateAsync({ type: 'blob' })
      downloadBlob(blob, `${slugify(nextProject.name)}.zip`)
      setNotice('ZIP downloaded (all pages + CSS).')
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Could not export ZIP.')
    }
  }

  function commitCss(content: string) {
    setCssDraft(content)
    if (!project.activeCssId) return
    const updatedProject = updateCssContent(project, project.activeCssId, content)
    setProject(updatedProject)
    setDirty(true)
    setFrameHtml(pagePreviewHtml(html, activePage.path, updatedProject))
  }

  function pickImageFile(target: 'src' | 'background') {
    imageTargetRef.current = target
    imageFileRef.current?.click()
  }

  async function replaceSelectedImage(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Choose a valid image file.')
      return
    }

    try {
      const dataUrl = await readImageFile(file)
      if (imageTargetRef.current === 'background') updateSelected({ backgroundImage: dataUrl })
      else updateSelected({ src: dataUrl })
      setError('')
      setNotice('Image replaced. Save the project to keep the change.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the selected image.')
    }
  }

  function applyImageUrl(target: 'src' | 'background', value: string) {
    const url = value.trim()
    if (!selection || (target === 'src' && !url)) return
    if (url === (target === 'src' ? selection.src : selection.backgroundImage)) return
    updateSelected(target === 'background' ? { backgroundImage: url } : { src: url })
  }

  function selectElementById(id: string) {
    const doc = getDoc()
    const el = doc ? findById(doc, id) : null
    if (!doc || !el) return
    doc.querySelectorAll('.wb-selected').forEach((node) => node.classList.remove('wb-selected'))
    el.classList.add('wb-selected')
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setSelection(readSel(el))
    setRightOpen(true)
  }

  function refreshPageImages() {
    const doc = getDoc()
    setPageImages(doc?.body ? listPageImages(doc) : [])
  }

  /**
   * Edits are applied twice:
   *  1) on the live iframe element  -> instant visual feedback (never saved)
   *  2) on a parsed copy of `html`   -> the clean static source that is saved/exported
   * Scripts never run on the parsed copy, so JS-generated nodes can't leak in.
   */
  function updateSelected(patch: Partial<SelectedElement>) {
    if (!selection || editingCss) return
    const id = selection.id

    const live = getDoc()
    const liveEl = live ? (findById(live, id) as HTMLElement | null) : null
    if (liveEl) applyPatch(liveEl, patch)

    const source = new DOMParser().parseFromString(html, 'text/html')
    const sourceEl = findById(source, id) as HTMLElement | null
    if (!sourceEl) return
    const textBefore = extractText(sourceEl)
    applyPatch(sourceEl, patch)
    if (patch.text != null) syncDataBinding(source, sourceEl, textBefore, String(patch.text))
    commitHtml(serializeDocument(source), { remount: false })

    if (liveEl) {
      liveEl.classList.add('wb-selected')
      setSelection(readSel(liveEl))
    } else {
      setSelection(readSel(sourceEl))
    }
    requestAnimationFrame(fitPreviewHeight)
    if (patch.src != null || patch.backgroundImage != null) requestAnimationFrame(refreshPageImages)
  }

  function deleteSelected() {
    setDeleteConfirmationOpen(true)
  }

  function confirmDeleteSelected() {
    setDeleteConfirmationOpen(false)
    if (!selection || editingCss) return
    const id = selection.id

    const live = getDoc()
    const liveEl = live ? findById(live, id) : null
    liveEl?.remove()

    const source = new DOMParser().parseFromString(html, 'text/html')
    const sourceEl = findById(source, id)
    if (!sourceEl) return
    sourceEl.remove()
    commitHtml(serializeDocument(source), { remount: false })

    setSelection(null)
    requestAnimationFrame(fitPreviewHeight)
    requestAnimationFrame(refreshPageImages)
    setNotice('Element deleted.')
  }

  async function runAiRedesign() {
    const prompt = aiPrompt.trim()
    if (!prompt) {
      setError('Enter an AI redesign prompt first.')
      return
    }
    try {
      setAiBusy(true)
      setError('')
      setNotice('AI is redesigning…')
      const currentHtml = flushLiveHtml()
      const cssBundle = project.cssFiles.map((file) => `/* ${file.name} */\n${file.content}`).join('\n\n')
      const result = await redesignWebBuilderPage({
        prompt,
        html: currentHtml,
        css: cssBundle,
        includeCss: aiIncludeCss,
        pageName: activePage.name,
        siteName: project.name,
      })
      const stamped = stampElementIds(result.html)
      const nextCssFiles = aiIncludeCss && result.css.trim()
        ? (project.cssFiles.length
          ? project.cssFiles.map((file, index) => (index === 0 ? { ...file, content: result.css } : file))
          : [{ id: 'css-global', name: 'global.css', content: result.css }])
        : project.cssFiles
      setHtml(stamped)
      setProject((current) => {
        const next = updatePageHtml({ ...current, cssFiles: nextCssFiles }, current.activePageId, stamped)
        if (current.activeCssId && nextCssFiles.some((file) => file.id === current.activeCssId)) {
          setCssDraft(nextCssFiles.find((file) => file.id === current.activeCssId)?.content ?? '')
        }
        return { ...next, activeCssId: null }
      })
      const redesignedProject = { ...project, cssFiles: nextCssFiles }
      setFrameHtml(pagePreviewHtml(stamped, activePage.path, redesignedProject))
      setPreviewKey((value) => value + 1)
      setHistory([stamped])
      setHistoryIndex(0)
      setMode('visual')
      setSelection(null)
      setDirty(true)
      setRightOpen(true)
      setNotice(result.summary || 'AI redesign applied. Review the preview, then Save.')
    } catch (aiError) {
      setError(aiError instanceof Error ? aiError.message : 'AI redesign failed.')
      setNotice('')
    } finally {
      setAiBusy(false)
    }
  }

  const cssLivePreview = pagePreviewHtml(
    html,
    activePage.path,
    project,
    project.activeCssId
      ? project.cssFiles.map((file) => (file.id === project.activeCssId ? { ...file, content: cssDraft } : file))
      : project.cssFiles,
  )

  return (
    <div
      className="web-builder"
      data-wb-theme={resolvedTheme}
      data-wb-accent={themeAccent}
      style={{ colorScheme: resolvedTheme }}
    >
      {pendingTemplateUpload && (
        <ConfirmDialog
          title="Replace this clinic website?"
          description="Uploading this HTML file will replace the current website and discard its unsaved edits."
          confirmLabel="Replace website"
          busy={templateUploadBusy}
          busyLabel="Uploading…"
          onCancel={() => setPendingTemplateUpload(null)}
          onConfirm={() => void confirmTemplateUpload()}
        />
      )}
      <section className="welcome-row web-builder-hero">
        <div>
          <p className="eyebrow">Tools</p>
          <h2>Web Builder</h2>
          <p>Build, preview, and export your clinic website.</p>
        </div>
        <div className="web-builder-toolbar">
          <div className="web-builder-theme-menu" ref={themeMenuRef}>
            <button
              type="button"
              className="secondary-button web-builder-theme-trigger"
              aria-haspopup="dialog"
              aria-expanded={themeOpen}
              onClick={() => setThemeOpen((open) => !open)}
            >
              <ModeIcon kind={resolvedTheme} />
              <span>Theme</span>
            </button>
            {themeOpen && (
              <div className="web-builder-theme-panel" role="dialog" aria-label="Theme settings">
                <p className="web-builder-theme-label">Appearance</p>
                <div className="web-builder-theme-modes" role="group" aria-label="Color mode">
                  {(['system', 'light', 'dark'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={themeMode === mode ? 'on' : ''}
                      aria-pressed={themeMode === mode}
                      onClick={() => setThemeMode(mode)}
                    >
                      <ModeIcon kind={mode} />
                      <span>{mode === 'system' ? 'System' : mode === 'light' ? 'Light' : 'Dark'}</span>
                    </button>
                  ))}
                </div>
                <p className="web-builder-theme-note">
                  {themeMode === 'system'
                    ? `Following your app's theme setting (currently ${appScheme}).`
                    : `Using ${themeMode} mode in the builder only.`}
                </p>
                <p className="web-builder-theme-label">Accent color</p>
                <div className="web-builder-theme-accents" role="group" aria-label="Accent color">
                  {themeAccents.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={themeAccent === item.id ? 'on' : ''}
                      aria-label={item.label}
                      aria-pressed={themeAccent === item.id}
                      title={item.label}
                      style={{ background: item.color }}
                      onClick={() => setThemeAccent(item.id)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
          <button type="button" className="secondary-button" onClick={handlePreview} disabled={!voiceChatConfig && !voiceChatConfigError}>Preview</button>
          <button type="button" className="secondary-button" onClick={() => void handleExport()} disabled={!voiceChatConfig && !voiceChatConfigError}>Export ZIP</button>
          <button type="button" className="primary-button" onClick={handleSave}>{dirty ? 'Save*' : 'Save'}</button>
        </div>
      </section>

      {error ? (
        <Toast key={`error-${error}`} message={error} tone="error" onClose={() => setError('')} />
      ) : notice ? (
        <Toast key={`notice-${notice}`} message={notice} tone="ok" onClose={() => setNotice('')} />
      ) : null}
      <div className={`web-builder-shell${leftOpen ? '' : ' left-collapsed'}${rightOpen ? '' : ' right-collapsed'}`}>
        <aside className="web-builder-pane left">
          <div className="web-builder-pane-head">
            <h2>Project</h2>
            <button
              type="button"
              className="web-builder-collapse"
              aria-label={leftOpen ? 'Collapse left panel' : 'Expand left panel'}
              onClick={() => setLeftOpen((open) => !open)}
            >
              <Chevron dir={leftOpen ? 'left' : 'right'} />
            </button>
          </div>
          <div className="web-builder-pane-body">
            <div className="web-builder-block">
              <button
                type="button"
                className="web-builder-mini"
                onClick={() => templateFileRef.current?.click()}
              >
                Update HTML
              </button>
              <input
                ref={templateFileRef}
                className="web-builder-file-input"
                type="file"
                accept=".html,.htm,text/html"
                aria-label="Upload tenant website HTML"
                onChange={(event) => void handleTemplateUpload(event)}
              />
            </div>

            <div className="web-builder-block">
              <div className="web-builder-block-head"><h3>Site URL</h3></div>
              <label className="web-builder-field">
                <span>Website address</span>
                <input
                  type="url"
                  value={siteUrlDraft}
                  placeholder="https://clinic.example"
                  onChange={(event) => setSiteUrlDraft(event.target.value)}
                  onBlur={() => updateDesign('siteUrl', siteUrlDraft.trim())}
                />
              </label>
            </div>

            <div className="web-builder-block">
              <div className="web-builder-block-head">
                <h3>Pages ({project.pages.length})</h3>
                <button
                  type="button"
                  className="web-builder-collapse"
                  aria-label={pagesOpen ? 'Collapse pages' : 'Expand pages'}
                  aria-expanded={pagesOpen}
                  onClick={() => setPagesOpen((open) => !open)}
                >
                  <span className={`web-builder-pages-chevron${pagesOpen ? ' open' : ''}`}>
                    <Chevron dir="right" />
                  </span>
                </button>
              </div>
              {pagesOpen ? (
                <div className="web-builder-file-list">
                  {project.pages.map((page) => (
                    <button
                      key={page.id}
                      type="button"
                      className={`web-builder-file${page.id === project.activePageId && !editingCss ? ' on' : ''}`}
                      aria-current={page.id === project.activePageId && !editingCss ? 'page' : undefined}
                      onClick={() => openPage(page.id)}
                    >
                      <span className="web-builder-file-main">
                        <strong>{page.name}</strong>
                        <small>{page.path}</small>
                      </span>
                      {page.id === project.activePageId && !editingCss ? <span className="web-builder-file-dot" /> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="web-builder-block">
              <div className="web-builder-block-head">
                <h3>Stylesheet</h3>
              </div>
              <div className="web-builder-file-list">
                {project.cssFiles.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    className={`web-builder-file${file.id === project.activeCssId ? ' on' : ''}`}
                    onClick={() => openCss(file.id)}
                  >
                    <span className="web-builder-file-main">
                      <strong>{file.name}</strong>
                      <small>Shared styles</small>
                    </span>
                    {file.id === project.activeCssId ? <span className="web-builder-file-dot" /> : null}
                  </button>
                ))}
              </div>
            </div>

            <section className="web-builder-block" aria-label="AI Assistant embed script">
              <label className="web-builder-field">
                <span>Launcher position</span>
                <select
                  value={assistantWidgetPosition}
                  disabled={!assistantWidgetEmbedSnippet}
                  onChange={(event) => updateDesign('assistantWidgetPosition', event.target.value as AssistantWidgetPosition)}
                >
                  <option value="bottom-right">Bottom right</option>
                  <option value="bottom-left">Bottom left</option>
                  <option value="top-right">Top right</option>
                  <option value="top-left">Top left</option>
                  <option value="center-right">Center right</option>
                  <option value="center-left">Center left</option>
                </select>
              </label>
              <div className="web-builder-widget-snippet">
                <div className="web-builder-widget-snippet-heading">
                  <strong>Embed script</strong>
                  <label className="web-builder-widget-include">
                    <input
                      type="checkbox"
                      checked={assistantWidgetEnabled}
                      disabled={!assistantWidgetEmbedSnippet}
                      onChange={(event) => updateDesign('assistantWidgetEnabled', event.target.checked)}
                    />
                    <span>Add to HTML page</span>
                  </label>
                </div>
                <textarea
                  aria-label="AI Assistant embed script"
                  readOnly
                  rows={7}
                  spellCheck={false}
                  value={assistantWidgetEmbedSnippet}
                  placeholder="Enable and save the assistant in AI Assistant settings to generate its script."
                />
                {voiceChatConfigError ? (
                  <small role="alert">{voiceChatConfigError}</small>
                ) : voiceChatConfig && !voiceChatConfig.features.widgetAllowed ? (
                  <small role="status">The AI Assistant widget is not included in this clinic’s plan.</small>
                ) : assistantWidgetEmbedSnippet ? (
                  <small>The checkbox adds or removes the widget in the page preview and exported HTML.</small>
                ) : null}
              </div>
            </section>

          </div>
        </aside>

        <section className="web-builder-canvas">
          <div className="web-builder-canvas-toolbar">
            <div className="web-builder-viewports" role="toolbar" aria-label="Preview device">
              {viewports.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={viewport === item.id ? 'on' : ''}
                  aria-pressed={viewport === item.id}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => setViewport(item.id)}
                >
                  <DeviceIcon kind={item.id} />
                </button>
              ))}
            </div>
            <div className="web-builder-canvas-title">
              {editingCss
                ? `${activeCss?.name} · CSS`
                : `${activePage.name} · ${activePage.path} — ${viewport.toUpperCase()}`}
            </div>
            <div className="web-builder-canvas-actions">
              <button type="button" className="secondary-button" onClick={undo} disabled={editingCss || historyIndex <= 0}>Undo</button>
              <button type="button" className="secondary-button" onClick={redo} disabled={editingCss || historyIndex >= history.length - 1}>Redo</button>
              {!editingCss && (
                <div className="web-builder-mode">
                  <button
                    type="button"
                    className={mode === 'visual' ? 'on' : ''}
                    onClick={() => {
                      setMode('visual')
                      remountPreview(html)
                    }}
                  >
                    Visual
                  </button>
                  <button
                    type="button"
                    className={mode === 'html' ? 'on' : ''}
                    onClick={() => {
                      setMode('html')
                      setSelection(null)
                    }}
                  >
                    HTML
                  </button>
                </div>
              )}
              <button type="button" className="secondary-button" onClick={handlePreview}>Preview</button>
              <button type="button" className="secondary-button" onClick={() => setRightOpen(true)} disabled={aiBusy}>AI</button>
              <button type="button" className="primary-button" onClick={handleSave}>Save</button>
            </div>
          </div>

          {editingCss ? (
            <div className="web-builder-html-panel">
              <div className="web-builder-html-bar">
                <strong>CSS · {activeCss?.name}</strong>
                <div className="web-builder-html-actions">
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(cssDraft)}>Copy CSS</button>
                  <button type="button" onClick={handlePreview}>Preview page</button>
                  <button type="button" className="on" onClick={() => openPage(project.activePageId)}>Back to page</button>
                </div>
              </div>
              <p className="web-builder-html-note">
                Edit shared CSS. Preview shows the current page with your styles injected live.
              </p>
              <div className="web-builder-html-split">
                <textarea
                  className="web-builder-code"
                  value={cssDraft}
                  spellCheck={false}
                  wrap="soft"
                  aria-label="Editable stylesheet"
                  onChange={(event) => commitCss(event.target.value)}
                />
                <iframe
                  className="web-builder-html-preview"
                  title="CSS live preview"
                  sandbox="allow-same-origin"
                  srcDoc={withPageNavBridge(cssLivePreview)}
                />
              </div>
            </div>
          ) : mode === 'visual' ? (
            <div className={`web-builder-stage mode-${viewport}`}>
              <div className="web-builder-frame-shell" style={{ width: frameWidth }}>
                <iframe
                  key={previewKey}
                  ref={iframeRef}
                  className="web-builder-frame"
                  title="Website preview"
                  sandbox="allow-scripts allow-same-origin"
                  allow="microphone; autoplay"
                  srcDoc={frameHtml
                    ? withPageNavBridge(withVoiceChatWidget(
                        frameHtml,
                        voiceChatConfig,
                        assistantWidgetEnabled,
                        assistantWidgetPosition,
                        true,
                      ))
                    : previewSource}
                  onLoad={onPreviewLoad}
                />
              </div>
            </div>
          ) : (
            <div className="web-builder-html-panel">
              <div className="web-builder-html-bar">
                <strong>HTML · {activePage.path}</strong>
                <div className="web-builder-html-actions">
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(html)}>Copy HTML</button>
                  <button type="button" onClick={handlePreview}>Preview</button>
                  <button type="button" onClick={() => void handleExport()}>Export</button>
                  <button
                    type="button"
                    className={showHtmlPreview ? 'on' : ''}
                    onClick={() => setShowHtmlPreview((value) => !value)}
                  >
                    {showHtmlPreview ? 'Hide Preview' : 'Show Preview'}
                  </button>
                </div>
              </div>
              <p className="web-builder-html-note">
                Edit this page. Shared CSS is injected in preview. Link pages with href=&quot;about.html&quot;.
              </p>
              <div className={`web-builder-html-split${showHtmlPreview ? '' : ' preview-hidden'}`}>
                <textarea
                  ref={htmlTextareaRef}
                  className="web-builder-code"
                  value={html}
                  spellCheck={false}
                  wrap="soft"
                  aria-label="Editable website HTML source"
                  onChange={(event) => commitHtml(event.target.value, { remount: false })}
                  onKeyDown={(event) => {
                    if (event.key !== 'Tab') return
                    event.preventDefault()
                    const editor = event.currentTarget
                    const start = editor.selectionStart
                    const end = editor.selectionEnd
                    const nextValue = `${editor.value.slice(0, start)}  ${editor.value.slice(end)}`
                    commitHtml(nextValue, { remount: false })
                    requestAnimationFrame(() => {
                      editor.focus({ preventScroll: true })
                      editor.setSelectionRange(start + 2, start + 2)
                    })
                  }}
                />
                {showHtmlPreview && (
                  <iframe
                    ref={htmlPreviewFrameRef}
                    className="web-builder-html-preview"
                    title="Live HTML preview"
                    sandbox="allow-scripts allow-same-origin"
                    allow="microphone; autoplay"
                    srcDoc={withHtmlClickBridge(previewSource)}
                  />
                )}
              </div>
            </div>
          )}
        </section>

        <aside className="web-builder-pane right">
          <div className="web-builder-pane-head">
            <button
              type="button"
              className="web-builder-collapse"
              aria-label={rightOpen ? 'Collapse right panel' : 'Expand right panel'}
              onClick={() => setRightOpen((open) => !open)}
            >
              <Chevron dir={rightOpen ? 'right' : 'left'} />
            </button>
            <h2>Properties</h2>
          </div>
          <div className="web-builder-pane-body">
            <details className="web-builder-block web-builder-ai">
              <summary className="web-builder-block-head web-builder-ai-summary">
                <span className="web-builder-ai-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" />
                    <path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />
                  </svg>
                </span>
                <span className="web-builder-ai-summary-copy">
                  <strong>AI Redesign</strong>
                  <small>Describe an update and let AI refresh your page</small>
                </span>
                <span className="web-builder-ai-open-label">Open</span>
                <span className="web-builder-ai-chevron"><Chevron dir="right" /></span>
              </summary>
              <p className="web-builder-hint">Describe how to restyle the active page. AI rewrites HTML{aiIncludeCss ? ' + CSS' : ''}.</p>
              <div className="web-builder-ai-presets">
                {aiPresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="web-builder-ai-chip"
                    disabled={aiBusy}
                    onClick={() => setAiPrompt(preset)}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <label className="web-builder-field">
                <span>Prompt</span>
                <textarea
                  className="web-builder-prop-text"
                  rows={4}
                  value={aiPrompt}
                  disabled={aiBusy}
                  placeholder="e.g. Make this a calm dental clinic home page with clearer CTAs"
                  onChange={(event) => setAiPrompt(event.target.value)}
                />
              </label>
              <label className="web-builder-ai-check">
                <input
                  type="checkbox"
                  checked={aiIncludeCss}
                  disabled={aiBusy}
                  onChange={(event) => setAiIncludeCss(event.target.checked)}
                />
                <span>Also rewrite shared CSS</span>
              </label>
              <button
                type="button"
                className="primary-button full-width"
                disabled={aiBusy || !aiPrompt.trim()}
                onClick={() => void runAiRedesign()}
              >
                {aiBusy ? 'Redesigning…' : 'Run AI redesign'}
              </button>
            </details>

            {editingCss ? (
              <>
                <div className="web-builder-props-card">
                  <strong>{activeCss?.name}</strong>
                </div>
                <p className="web-builder-hint">
                  You are editing a stylesheet. Changes apply to every page preview. Return to a page to select DOM elements.
                </p>
                <label className="web-builder-field">
                  <span>Site name</span>
                  <input
                    value={project.name}
                    onChange={(event) => {
                      setProject((current) => ({ ...current, name: event.target.value }))
                      setDirty(true)
                    }}
                  />
                </label>
              </>
            ) : selection ? (
              <>
                <div className="web-builder-props-card">
                  <strong>{selection.label}</strong>
                </div>

                {selection.tag === 'img' && (
                  <div className="web-builder-image-editor">
                    <span className="web-builder-image-editor-title">Image</span>
                    {selection.src && <img className="web-builder-image-thumb" src={selection.src} alt="Current selected image" />}
                    <button type="button" className="secondary-button full-width" onClick={() => pickImageFile('src')}>
                      Upload new image
                    </button>
                    <label className="web-builder-field">
                      <span>Image URL</span>
                      <input
                        key={`${selection.id}-src-${selection.src.slice(0, 64)}`}
                        defaultValue={selection.src.startsWith('data:') ? '' : selection.src}
                        placeholder={selection.src.startsWith('data:') ? 'Uploaded image · paste a URL to change' : 'https://…'}
                        onBlur={(event) => applyImageUrl('src', event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') applyImageUrl('src', event.currentTarget.value)
                        }}
                      />
                    </label>
                    <label className="web-builder-field">
                      <span>Alt text</span>
                      <input
                        value={selection.alt}
                        placeholder="Describe the image"
                        onChange={(event) => updateSelected({ alt: event.target.value })}
                      />
                    </label>
                  </div>
                )}

                {selection.tag !== 'img' && (selection.backgroundImage || BACKGROUND_TAGS.has(selection.tag)) && (
                  <div className="web-builder-image-editor">
                    <span className="web-builder-image-editor-title">Background image</span>
                    {selection.backgroundImage && (
                      <img className="web-builder-image-thumb" src={selection.backgroundImage} alt="Current background" />
                    )}
                    <div className="web-builder-image-actions">
                      <button type="button" className="secondary-button" onClick={() => pickImageFile('background')}>
                        {selection.backgroundImage ? 'Replace' : 'Add image'}
                      </button>
                      {selection.backgroundImage && (
                        <button type="button" className="secondary-button" onClick={() => updateSelected({ backgroundImage: '' })}>
                          Remove
                        </button>
                      )}
                    </div>
                    <label className="web-builder-field">
                      <span>Background URL</span>
                      <input
                        key={`${selection.id}-bg-${selection.backgroundImage.slice(0, 64)}`}
                        defaultValue={selection.backgroundImage.startsWith('data:') ? '' : selection.backgroundImage}
                        placeholder={selection.backgroundImage.startsWith('data:') ? 'Uploaded image · paste a URL to change' : 'https://…'}
                        onBlur={(event) => {
                          if (event.target.value.trim()) applyImageUrl('background', event.target.value)
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && event.currentTarget.value.trim()) {
                            applyImageUrl('background', event.currentTarget.value)
                          }
                        }}
                      />
                    </label>
                  </div>
                )}

                {selection.tag !== 'img' && (
                  <label className="web-builder-field">
                    <span>Text content</span>
                    <textarea
                      className="web-builder-prop-text"
                      value={selection.text}
                      rows={4}
                      onChange={(event) => updateSelected({ text: event.target.value })}
                    />
                  </label>
                )}

                <label className="web-builder-field">
                  <span>Font size (px)</span>
                  <input
                    type="number"
                    min={8}
                    max={120}
                    value={selection.fontSize}
                    onChange={(event) => updateSelected({ fontSize: event.target.value || '16' })}
                  />
                </label>

                <label className="web-builder-field">
                  <span>Text color</span>
                  <input type="color" value={selection.color} onChange={(event) => updateSelected({ color: event.target.value })} />
                </label>

                <label className="web-builder-field">
                  <span>Background color</span>
                  <input type="color" value={selection.backgroundColor} onChange={(event) => updateSelected({ backgroundColor: event.target.value })} />
                </label>

                <div className="web-builder-field">
                  <span>Text alignment</span>
                  <div className="web-builder-align">
                    {(['left', 'center', 'right'] as const).map((align) => (
                      <button
                        key={align}
                        type="button"
                        className={selection.textAlign === align ? 'on' : ''}
                        onClick={() => updateSelected({ textAlign: align })}
                      >
                        {align}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="web-builder-field">
                  <span>Padding (px)</span>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={selection.padding}
                    onChange={(event) => updateSelected({ padding: event.target.value || '0' })}
                  />
                </label>

                <button type="button" className="primary-button danger-button full-width" onClick={deleteSelected}>Delete element</button>
                {deleteConfirmationOpen && (
                  <ConfirmDialog
                    title="Delete this element?"
                    description="This element will be removed from the current page. You can undo this change before saving the project."
                    confirmLabel="Delete element"
                    onCancel={() => setDeleteConfirmationOpen(false)}
                    onConfirm={confirmDeleteSelected}
                  />
                )}
              </>
            ) : (
              <>
                <div className="web-builder-props-card">
                  <strong>No element selected</strong>
                </div>
                <p className="web-builder-hint">
                  Click preview elements to edit. Switch pages on the left or click a link like <code>href=&quot;page.html&quot;</code> in the preview.
                </p>
                <div className="web-builder-image-editor">
                  <span className="web-builder-image-editor-title">Images on this page ({pageImages.length})</span>
                  {pageImages.length === 0 ? (
                    <p className="web-builder-hint">No images found. Select a section to add a background image.</p>
                  ) : (
                    <div className="web-builder-image-grid">
                      {pageImages.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className="web-builder-image-tile"
                          title={`${item.label} · click to edit`}
                          onClick={() => selectElementById(item.id)}
                        >
                          <img src={item.src} alt="" loading="lazy" />
                          <small>{item.kind === 'background' ? 'Background' : item.label}</small>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <label className="web-builder-field">
                  <span>Site name</span>
                  <input
                    value={project.name}
                    onChange={(event) => {
                      setProject((current) => ({ ...current, name: event.target.value }))
                      setDirty(true)
                    }}
                  />
                </label>
              </>
            )}

            <input
              ref={imageFileRef}
              className="web-builder-file-input"
              type="file"
              accept="image/*"
              aria-label="Choose replacement image"
              onChange={(event) => void replaceSelectedImage(event)}
            />

            <div className="web-builder-props-note">
              <p>Clinic website: {project.name}</p>
              <p>1 HTML page · 1 CSS file</p>
              <p>{dirty ? 'Unsaved changes' : 'Project synced'}</p>
            </div>
            <button type="button" className="secondary-button full-width" onClick={() => void handleExport()}>Export ZIP</button>
          </div>
        </aside>
      </div>
    </div>
  )
}