export type TemplateFilePage = { name: string; path: string; html: string }
export type TemplateFileCss = { name: string; content: string }

export type WebTemplate = {
  id: string
  name: string
  blurb: string
  tone: 'light' | 'dark' | 'warm'
  html: string
  /** Multi-page templates loaded from src/web-builder/site-templates/<folder>/ */
  files?: { pages: TemplateFilePage[]; css: TemplateFileCss[] }
}

type TemplateMeta = {
  name?: string
  blurb?: string
  tone?: WebTemplate['tone']
  order?: number
  pages?: string[]
}

const rawSiteFiles = import.meta.glob('./site-templates/*/*.{html,htm,css,json}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

function pageNameFromPath(path: string) {
  const base = path.replace(/\.html?$/i, '')
  if (base.toLowerCase() === 'index') return 'Home'
  return base.replace(/[-_]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function loadFolderTemplates(): WebTemplate[] {
  const folders = new Map<string, Record<string, string>>()
  Object.entries(rawSiteFiles).forEach(([key, content]) => {
    const match = key.match(/\.\/site-templates\/([^/]+)\/([^/]+)$/)
    if (!match) return
    const [, folder, file] = match
    const entry = folders.get(folder) ?? {}
    entry[file] = content
    folders.set(folder, entry)
  })

  const templates: Array<WebTemplate & { order: number }> = []
  folders.forEach((files, folder) => {
    let meta: TemplateMeta = {}
    if (files['template.json']) {
      try {
        meta = JSON.parse(files['template.json']) as TemplateMeta
      } catch {
        meta = {}
      }
    }

    const htmlPaths = Object.keys(files).filter((file) => /\.html?$/i.test(file))
    if (htmlPaths.length === 0) return
    const ordered = [
      ...(meta.pages ?? []).filter((path) => htmlPaths.includes(path)),
      ...htmlPaths
        .filter((path) => !(meta.pages ?? []).includes(path))
        .sort((left, right) => {
          if (/^index\.html?$/i.test(left)) return -1
          if (/^index\.html?$/i.test(right)) return 1
          return left.localeCompare(right)
        }),
    ]

    const pages = ordered.map((path) => ({ name: pageNameFromPath(path), path, html: files[path] }))
    const css = Object.keys(files)
      .filter((file) => file.toLowerCase().endsWith('.css'))
      .sort()
      .map((name) => ({ name, content: files[name] }))

    templates.push({
      id: `site-${folder}`,
      name: meta.name?.trim() || pageNameFromPath(folder),
      blurb: meta.blurb?.trim() || `${pages.length} page${pages.length === 1 ? '' : 's'} · ${css.length} CSS`,
      tone: meta.tone ?? 'light',
      html: pages[0].html,
      files: { pages, css },
      order: meta.order ?? 100,
    })
  })

  return templates
    .sort((left, right) => left.order - right.order || left.name.localeCompare(right.name))
    .map(({ order: _order, ...template }) => template)
}

function page(opts: {
  title: string
  brand: string
  tagline: string
  primary: string
  secondary: string
  bg: string
  surface: string
  ink: string
  muted: string
  heroCopy: string
}) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${opts.title}</title>
  <style>
    :root {
      --primary: ${opts.primary};
      --secondary: ${opts.secondary};
      --bg: ${opts.bg};
      --surface: ${opts.surface};
      --ink: ${opts.ink};
      --muted: ${opts.muted};
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", system-ui, sans-serif;
      color: var(--ink);
      background: var(--bg);
      line-height: 1.5;
    }
    a { color: inherit; text-decoration: none; }
    .wrap { width: min(1100px, calc(100% - 32px)); margin: 0 auto; }
    header {
      position: sticky; top: 0; z-index: 2;
      backdrop-filter: blur(10px);
      background: color-mix(in srgb, var(--surface) 88%, transparent);
      border-bottom: 1px solid color-mix(in srgb, var(--ink) 10%, transparent);
    }
    .nav { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0; }
    .brand { font-weight: 800; letter-spacing: -.02em; font-size: 1.15rem; }
    .brand span { color: var(--primary); }
    .links { display: flex; gap: 18px; flex-wrap: wrap; color: var(--muted); font-size: .95rem; }
    .hero {
      display: grid; gap: 28px; grid-template-columns: 1.1fr .9fr;
      align-items: center; padding: 56px 0 40px;
    }
    .hero h1 { margin: 0 0 12px; font-size: clamp(2rem, 4vw, 3.2rem); line-height: 1.1; letter-spacing: -.03em; }
    .hero p { margin: 0 0 22px; color: var(--muted); max-width: 42ch; }
    .cta { display: flex; gap: 10px; flex-wrap: wrap; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center;
      height: 44px; padding: 0 18px; border-radius: 10px; border: 0;
      font-weight: 700; cursor: pointer;
    }
    .btn-primary { color: white; background: linear-gradient(100deg, var(--primary), var(--secondary)); }
    .btn-ghost { color: var(--ink); background: transparent; border: 1px solid color-mix(in srgb, var(--ink) 18%, transparent); }
    .card {
      min-height: 260px; border-radius: 22px; padding: 22px;
      background:
        linear-gradient(160deg, color-mix(in srgb, var(--primary) 28%, transparent), transparent 55%),
        var(--surface);
      border: 1px solid color-mix(in srgb, var(--ink) 10%, transparent);
      display: grid; align-content: end; gap: 8px;
    }
    .card strong { font-size: 1.2rem; }
    .card span { color: var(--muted); }
    section { padding: 28px 0 48px; }
    section h2 { margin: 0 0 8px; font-size: 1.5rem; }
    section .lead { margin: 0 0 20px; color: var(--muted); }
    .grid { display: grid; gap: 14px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .tile {
      padding: 18px; border-radius: 16px; background: var(--surface);
      border: 1px solid color-mix(in srgb, var(--ink) 10%, transparent);
    }
    .tile h3 { margin: 0 0 6px; font-size: 1.05rem; }
    .tile p { margin: 0; color: var(--muted); font-size: .95rem; }
    footer {
      padding: 28px 0 40px; border-top: 1px solid color-mix(in srgb, var(--ink) 10%, transparent);
      color: var(--muted); font-size: .92rem;
    }
    @media (max-width: 860px) {
      .hero { grid-template-columns: 1fr; padding-top: 36px; }
      .grid { grid-template-columns: 1fr; }
      .links { display: none; }
    }
  </style>
</head>
<body>
  <header>
    <div class="wrap nav">
      <div class="brand">${opts.brand}<span>.</span></div>
      <nav class="links">
        <a href="#services">Services</a>
        <a href="#about">About</a>
        <a href="#contact">Contact</a>
      </nav>
      <a class="btn btn-primary" href="#contact">Book visit</a>
    </div>
  </header>
  <main>
    <div class="wrap hero">
      <div>
        <h1>${opts.tagline}</h1>
        <p>${opts.heroCopy}</p>
        <div class="cta">
          <a class="btn btn-primary" href="#contact">Book appointment</a>
          <a class="btn btn-ghost" href="#services">View services</a>
        </div>
      </div>
      <aside class="card">
        <strong>Same-day slots available</strong>
        <span>Walk-ins and scheduled visits for primary care, diagnostics, and follow-ups.</span>
      </aside>
    </div>
    <section id="services">
      <div class="wrap">
        <h2>Services</h2>
        <p class="lead">Care pathways designed for clarity and continuity.</p>
        <div class="grid">
          <article class="tile"><h3>Primary care</h3><p>Consults, chronic care, and wellness checks.</p></article>
          <article class="tile"><h3>Diagnostics</h3><p>Lab and imaging coordinated in one visit flow.</p></article>
          <article class="tile"><h3>Follow-ups</h3><p>Reminders and revisit plans that stick.</p></article>
        </div>
      </div>
    </section>
    <section id="about">
      <div class="wrap">
        <h2>About</h2>
        <p class="lead">We keep clinical work simple so patients feel guided, not queued.</p>
      </div>
    </section>
    <section id="contact">
      <div class="wrap">
        <h2>Contact</h2>
        <p class="lead">Call +91 98765 43210 · hello@${opts.brand.toLowerCase().replace(/\s+/g, '')}.clinic</p>
      </div>
    </section>
  </main>
  <footer>
    <div class="wrap">© ${new Date().getFullYear()} ${opts.brand}. Built with BizSuite Web Builder.</div>
  </footer>
</body>
</html>`
}

const builtInTemplates: WebTemplate[] = [
  {
    id: 'clarity',
    name: 'Clarity',
    blurb: 'Clean, minimal, light clinic site',
    tone: 'light',
    html: page({
      title: 'Clarity Clinic',
      brand: 'Clarity',
      tagline: 'Care that feels clear from the first visit.',
      primary: '#2563eb',
      secondary: '#0ea5e9',
      bg: '#f5f7fb',
      surface: '#ffffff',
      ink: '#0f172a',
      muted: '#64748b',
      heroCopy: 'Book appointments, review services, and reach your care team in one calm, modern page.',
    }),
  },
  {
    id: 'pulse',
    name: 'Pulse',
    blurb: 'Bold, dark, modern hospital landing',
    tone: 'dark',
    html: page({
      title: 'Pulse Health',
      brand: 'Pulse',
      tagline: 'Expert care. Exceptional outcomes.',
      primary: '#8b5cf6',
      secondary: '#d946ef',
      bg: '#0b1020',
      surface: '#151b2f',
      ink: '#eef2ff',
      muted: '#94a3b8',
      heroCopy: 'A premium dark presence for specialty clinics that want speed, trust, and a strong first impression.',
    }),
  },
  {
    id: 'serenity',
    name: 'Serenity',
    blurb: 'Warm, soft, elegant wellness look',
    tone: 'warm',
    html: page({
      title: 'Serenity Care',
      brand: 'Serenity',
      tagline: 'Gentle care for every stage of healing.',
      primary: '#b45309',
      secondary: '#92400e',
      bg: '#faf6f1',
      surface: '#fffaf5',
      ink: '#1c1917',
      muted: '#78716c',
      heroCopy: 'A softer brand surface for family practices, physiotherapy, and recovery-focused clinics.',
    }),
  },
]

export const webTemplates: WebTemplate[] = [...loadFolderTemplates(), ...builtInTemplates]

export function findTemplate(id: string) {
  return webTemplates.find((item) => item.id === id) ?? webTemplates[0]
}
