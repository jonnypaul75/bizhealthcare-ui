import {
  extractStyleFromHtml,
  seedProjectFromTemplate,
  type ProjectCss,
  type ProjectPage,
  type WebBuilderProject,
} from './project'
import type { WebTemplate } from './templates'
import { findTemplate } from './templates'

const LEGACY_KEY = 'bizsuite.web-builder.drafts.v1'
const KEY = 'bizsuite.web-builder.projects.v2'

type ProjectMap = Record<string, WebBuilderProject>

type LegacyDraft = {
  templateId: string
  name: string
  html: string
  updatedAt: string
}

function readAll(): ProjectMap {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as ProjectMap
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeAll(map: ProjectMap) {
  localStorage.setItem(KEY, JSON.stringify(map))
}

function migrateLegacyDrafts() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY)
    if (!raw) return
    const legacy = JSON.parse(raw) as Record<string, LegacyDraft>
    if (!legacy || typeof legacy !== 'object') return
    const map = readAll()
    let changed = false
    Object.values(legacy).forEach((draft) => {
      if (!draft?.templateId || map[draft.templateId]) return
      const extracted = extractStyleFromHtml(draft.html || '')
      map[draft.templateId] = {
        templateId: draft.templateId,
        name: draft.name || findTemplate(draft.templateId).name,
        pages: [
          {
            id: 'page-home',
            name: 'Home',
            path: 'index.html',
            html: extracted.html,
          },
        ],
        cssFiles: [
          {
            id: 'css-global',
            name: 'global.css',
            content: extracted.css,
          },
        ],
        activePageId: 'page-home',
        activeCssId: null,
        updatedAt: draft.updatedAt || new Date().toISOString(),
      }
      changed = true
    })
    if (changed) writeAll(map)
  } catch {
    // ignore corrupt legacy drafts
  }
}

migrateLegacyDrafts()

export function loadProject(templateId: string): WebBuilderProject | null {
  return readAll()[templateId] ?? null
}

export function saveProject(project: WebBuilderProject) {
  const map = readAll()
  const next: WebBuilderProject = {
    ...project,
    updatedAt: new Date().toISOString(),
  }
  map[project.templateId] = next
  writeAll(map)
  return next
}

export function listProjects() {
  return Object.values(readAll()).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
}

export function seedFromTemplate(template: WebTemplate): WebBuilderProject {
  const existing = loadProject(template.id)
  if (existing?.pages?.length) {
    return {
      ...existing,
      cssFiles: existing.cssFiles?.length
        ? existing.cssFiles
        : [{ id: 'css-global', name: 'global.css', content: '/* Project styles */\n' }],
      activePageId: existing.activePageId || existing.pages[0].id,
      activeCssId: existing.activeCssId ?? null,
    }
  }
  return seedProjectFromTemplate(template)
}

/** @deprecated kept for older imports — prefer loadProject / saveProject */
export type WebBuilderDraft = {
  templateId: string
  name: string
  html: string
  updatedAt: string
}

export function loadDraft(templateId: string): WebBuilderDraft | null {
  const project = loadProject(templateId)
  if (!project) return null
  const page = project.pages.find((item) => item.id === project.activePageId) ?? project.pages[0]
  return {
    templateId: project.templateId,
    name: project.name,
    html: page?.html ?? '',
    updatedAt: project.updatedAt,
  }
}

export function saveDraft(input: { templateId: string; name: string; html: string }) {
  const existing = loadProject(input.templateId) ?? seedFromTemplate(findTemplate(input.templateId))
  const pages: ProjectPage[] = existing.pages.map((page) =>
    page.id === existing.activePageId ? { ...page, html: input.html } : page,
  )
  const cssFiles: ProjectCss[] = existing.cssFiles
  return saveProject({
    ...existing,
    name: input.name,
    pages,
    cssFiles,
  })
}
