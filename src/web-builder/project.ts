import { stampElementIds } from './dom'
import type { WebTemplate } from './templates'

export type ProjectPage = {
  id: string
  name: string
  path: string
  html: string
}

export type ProjectCss = {
  id: string
  name: string
  content: string
}

export type WebBuilderDesign = {
  siteUrl?: string
  assistantWidgetEnabled?: boolean
  assistantWidgetPosition?: AssistantWidgetPosition
}

export type AssistantWidgetPosition =
  | 'bottom-right'
  | 'bottom-left'
  | 'top-right'
  | 'top-left'
  | 'center-right'
  | 'center-left'

export type WebBuilderProject = {
  templateId: string
  name: string
  pages: ProjectPage[]
  cssFiles: ProjectCss[]
  design?: WebBuilderDesign
  activePageId: string
  activeCssId: string | null
  updatedAt: string
}

export function slugifyPath(value: string, fallback = 'page') {
  const base = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || fallback
  return base.endsWith('.html') ? base : `${base}.html`
}

export function slugifyCssName(value: string, fallback = 'styles') {
  const base = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || fallback
  return base.endsWith('.css') ? base : `${base}.css`
}

export function newId(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`
}

/** Pull first <style> block into CSS and leave a link tag for export. */
export function extractStyleFromHtml(html: string): { html: string; css: string } {
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')
  const styles = Array.from(doc.querySelectorAll('style'))
  const css = styles.map((node) => node.textContent ?? '').join('\n\n').trim()
  styles.forEach((node) => node.remove())
  ensureCssLinks(doc, ['global.css'])
  const doctype = html.match(/<!doctype[^>]*>/i)?.[0] ?? '<!DOCTYPE html>'
  return {
    html: stampElementIds(`${doctype}\n${doc.documentElement.outerHTML}`),
    css: css || '/* Project styles */\n',
  }
}

export function ensureCssLinks(doc: Document, hrefs: string[]) {
  hrefs.forEach((href) => {
    const exists = Array.from(doc.querySelectorAll('link[rel="stylesheet"]')).some(
      (node) => (node.getAttribute('href') || '') === href,
    )
    if (exists) return
    const link = doc.createElement('link')
    link.setAttribute('rel', 'stylesheet')
    link.setAttribute('href', href)
    doc.head.appendChild(link)
  })
}

export function ensureCssLinksInHtml(html: string, hrefs: string[]) {
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')
  ensureCssLinks(doc, hrefs)
  const doctype = html.match(/<!doctype[^>]*>/i)?.[0] ?? '<!DOCTYPE html>'
  return `${doctype}\n${doc.documentElement.outerHTML}`
}

/** Inject project CSS into srcDoc previews (iframe cannot load sibling CSS files). */
export function injectCss(html: string, cssFiles: ProjectCss[]) {
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')
  doc.querySelectorAll('style[data-wb-project-css]').forEach((node) => node.remove())
  const style = doc.createElement('style')
  style.setAttribute('data-wb-project-css', 'true')
  style.textContent = cssFiles.map((file) => `/* ${file.name} */\n${file.content}`).join('\n\n')
  doc.head.appendChild(style)
  const doctype = html.match(/<!doctype[^>]*>/i)?.[0] ?? '<!DOCTYPE html>'
  return `${doctype}\n${doc.documentElement.outerHTML}`
}

/** Export-ready HTML with real <link> tags and no injected preview style. */
export function prepareExportHtml(html: string, cssFiles: ProjectCss[]) {
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')
  doc.querySelectorAll('style[data-wb-project-css]').forEach((node) => node.remove())
  doc.querySelectorAll('.wb-selected').forEach((node) => node.classList.remove('wb-selected'))
  ensureCssLinks(doc, cssFiles.map((file) => file.name))
  const doctype = html.match(/<!doctype[^>]*>/i)?.[0] ?? '<!DOCTYPE html>'
  return `${doctype}\n${doc.documentElement.outerHTML}`
}

export function blankPageHtml(title: string, brand = 'Clinic') {
  return stampElementIds(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <link rel="stylesheet" href="global.css" />
</head>
<body>
  <header>
    <div class="wrap nav">
      <div class="brand">${brand}<span>.</span></div>
      <nav class="links">
        <a href="index.html">Home</a>
        <a href="${slugifyPath(title)}">${title}</a>
      </nav>
    </div>
  </header>
  <main>
    <div class="wrap hero">
      <div>
        <h1>${title}</h1>
        <p>Edit this page in Visual or HTML mode. Shared styles live in global.css.</p>
      </div>
    </div>
  </main>
  <footer>
    <div class="wrap">© ${new Date().getFullYear()} ${brand}.</div>
  </footer>
</body>
</html>`)
}

export function seedProjectFromTemplate(template: WebTemplate): WebBuilderProject {
  if (template.files?.pages.length) {
    const pages: ProjectPage[] = template.files.pages.map((page, index) => ({
      id: index === 0 ? 'page-home' : `page-${page.path.replace(/\.html?$/i, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
      name: page.name,
      path: page.path,
      html: stampElementIds(page.html),
    }))
    const cssFiles: ProjectCss[] = template.files.css.length
      ? template.files.css.map((file) => ({
          id: `css-${file.name.replace(/\.css$/i, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`,
          name: file.name,
          content: file.content,
        }))
      : [{ id: 'css-global', name: 'global.css', content: '/* Project styles */\n' }]
    return {
      templateId: template.id,
      name: template.name,
      pages,
      cssFiles,
      activePageId: pages[0].id,
      activeCssId: null,
      updatedAt: new Date().toISOString(),
    }
  }

  const extracted = extractStyleFromHtml(template.html)
  const homeId = 'page-home'
  const cssId = 'css-global'
  return {
    templateId: template.id,
    name: template.name,
    pages: [
      {
        id: homeId,
        name: 'Home',
        path: 'index.html',
        html: extracted.html,
      },
    ],
    cssFiles: [
      {
        id: cssId,
        name: 'global.css',
        content: extracted.css,
      },
    ],
    activePageId: homeId,
    activeCssId: null,
    updatedAt: new Date().toISOString(),
  }
}

export function getActivePage(project: WebBuilderProject) {
  return project.pages.find((page) => page.id === project.activePageId) ?? project.pages[0]
}

export function getActiveCss(project: WebBuilderProject) {
  if (!project.activeCssId) return null
  return project.cssFiles.find((file) => file.id === project.activeCssId) ?? null
}

export function findPageByPath(project: WebBuilderProject, href: string) {
  const clean = href.split('?')[0].split('#')[0].replace(/^\.\//, '').trim()
  if (!clean) return null
  return project.pages.find((page) => page.path === clean || page.path === clean.replace(/^\//, '')) ?? null
}

export function withPageNavBridge(source: string) {
  const bridge = `<script>(function(){
    document.addEventListener('click', function(event) {
      var anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
      if (!anchor) return;
      var href = anchor.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#' || /^(https?:|mailto:|tel:)/i.test(href)) return;
      if (!/\\.html?(?:$|[?#])/i.test(href) && href.indexOf('.') !== -1) return;
      event.preventDefault();
      event.stopPropagation();
      window.parent.postMessage({ type: 'web-builder-page-nav', href: href }, '*');
    }, true);
  })();<\/script>`
  if (/<\/body\s*>/i.test(source)) return source.replace(/<\/body\s*>/i, `${bridge}</body>`)
  return `${source}${bridge}`
}
