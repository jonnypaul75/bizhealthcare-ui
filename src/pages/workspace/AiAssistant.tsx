import { useEffect, useState, type FormEvent } from 'react'
import {
  API_URL,
  getAiAssistantWidgetConfig,
  getPlatformAiAssistantWidgetConfig,
  getTenants,
  saveAiAssistantWidgetConfig,
  savePlatformAiAssistantWidgetConfig,
  type AiAssistantWidgetConfig,
  type AiAssistantWidgetSettings,
  type TenantSummary,
} from '../../api'
import { Toast } from '../../components/Toast'
import { LoadingIndicator } from '../../components/LoadingIndicator'
import {
  assistantWidgetAssetVersion,
  createAssistantWidgetEmbedSnippet,
  createPublicAssistantWidgetConfig,
  getAssistantWidgetApiBaseUrl,
  widgetConfigForPlan,
} from './assistantWidgetEmbed'
import '../../styles/pages/ai-assistant.css'

function escapeHtmlAttribute(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function createWidgetPreviewHtml(config: AiAssistantWidgetConfig, tenantId: string, tenantName: string) {
  const apiBaseUrl = getAssistantWidgetApiBaseUrl(config)
  const widgetBaseUrl = `${apiBaseUrl}/voice-chat`
  const previewConfig = {
    ...createPublicAssistantWidgetConfig(config, tenantId, tenantName, { previewOnly: true }),
    widgetHeight: 640,
  }
  const widgetConfig = escapeHtmlAttribute(JSON.stringify(
    previewConfig,
  ))

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="${escapeHtmlAttribute(`${widgetBaseUrl}/voice-chat.css?v=${assistantWidgetAssetVersion}`)}">
  <style>
    body { margin: 0; min-height: 100vh; color: #263547; font: 14px Arial, sans-serif; background: linear-gradient(145deg, #f8fafc, #eaf1f8); }
    main { max-width: 430px; margin: 0 auto; padding: 48px 26px; }
    .preview-label { color: #64748b; font-size: 11px; font-weight: 700; letter-spacing: .12em; }
    h1 { margin: 18px 0 10px; font-size: 27px; }
    p { color: #526174; line-height: 1.6; }
    .preview-card { margin-top: 30px; padding: 18px; border: 1px solid #dce5ef; border-radius: 14px; background: rgba(255,255,255,.82); }
    #bizsuite-voice-chat .bizsuite-voice-chat-launcher { bottom: calc(100vh - 620px + 25px) !important; }
    #bizsuite-voice-chat .bizsuite-voice-chat-launcher[aria-expanded="true"] { bottom: 25px !important; }
  </style>
</head>
<body>
  <main>
    <span class="preview-label">CLINIC WEBSITE PREVIEW</span>
    <h1>How can we help?</h1>
    <p>Visitors can use the assistant button to ask general questions or get help finding clinic services.</p>
    <div class="preview-card">Your clinic information and services appear here.</div>
  </main>
  <div id="bizsuite-voice-chat"></div>
  <script
    src="${escapeHtmlAttribute(`${widgetBaseUrl}/voice-chat.js?v=${assistantWidgetAssetVersion}`)}"
    data-api-base-url="${escapeHtmlAttribute(apiBaseUrl)}"
    data-auto-connect="true"
    data-widget-config="${widgetConfig}"></script>
</body>
</html>`
}

export function AiAssistantScreen({ platformAdmin = false }: { platformAdmin?: boolean }) {
  const [tenants, setTenants] = useState<TenantSummary[]>([])
  const [selectedTenantId, setSelectedTenantId] = useState('')
  const selectedTenant = tenants.find((tenant) => tenant.tenantId === selectedTenantId)
  const [tenantsLoading, setTenantsLoading] = useState(platformAdmin)
  const [settings, setSettings] = useState<AiAssistantWidgetSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [copyingSnippet, setCopyingSnippet] = useState(false)
  const [savedConfigSnapshot, setSavedConfigSnapshot] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [previewHtml, setPreviewHtml] = useState('')

  useEffect(() => {
    if (!platformAdmin) return
    let active = true
    getTenants()
      .then((rows) => {
        if (!active) return
        const available = rows.filter((tenant) => !tenant.isDeleted)
        setTenants(available)
        setSelectedTenantId((current) => available.some((tenant) => tenant.tenantId === current)
          ? current
          : available[0]?.tenantId ?? '')
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load tenants.')
      })
      .finally(() => {
        if (active) setTenantsLoading(false)
      })
    return () => { active = false }
  }, [platformAdmin])

  useEffect(() => {
    if (platformAdmin && !selectedTenantId) {
      setSettings(null)
      setSavedConfigSnapshot('')
      setLoading(tenantsLoading)
      return
    }

    let active = true
    setSettings(null)
    setSavedConfigSnapshot('')
    setLoading(true)
    setError('')
    setNotice('')
    const request = platformAdmin
      ? getPlatformAiAssistantWidgetConfig(selectedTenantId)
      : getAiAssistantWidgetConfig()
    request
      .then((saved) => {
        if (!active) return
        const normalizedSettings = {
          ...saved,
          config: {
            ...saved.config,
            chatTabLabel: saved.config.chatTabLabel || 'Chat',
            bookingTabLabel: saved.config.bookingTabLabel || 'Booking',
            labBookingTabLabel: saved.config.labBookingTabLabel || 'Book Lab Test',
            enableLabBooking: saved.config.enableLabBooking ?? saved.config.enableBooking,
            poweredByName: saved.config.poweredByName || 'BizSuite',
            widgetApiBaseUrl: getAssistantWidgetApiBaseUrl(saved.config),
            widgetWidth: Number.isInteger(saved.config.widgetWidth) ? saved.config.widgetWidth : 450,
            widgetHeight: Number.isInteger(saved.config.widgetHeight) ? saved.config.widgetHeight : 720,
            dailyMessageLimit: Number.isInteger(saved.config.dailyMessageLimit) ? saved.config.dailyMessageLimit : 0,
            doctorMedicineAssistantDailyMessageLimit: Number.isInteger(saved.config.doctorMedicineAssistantDailyMessageLimit)
              ? saved.config.doctorMedicineAssistantDailyMessageLimit
              : 20,
            maxAudioRecordingSeconds: Number.isInteger(saved.config.maxAudioRecordingSeconds)
              ? saved.config.maxAudioRecordingSeconds
              : 200,
          },
        }
        setSettings(normalizedSettings)
        setSavedConfigSnapshot(JSON.stringify(normalizedSettings.config))
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load AI Assistant settings.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [platformAdmin, selectedTenantId, tenantsLoading])

  useEffect(() => {
    if (!settings || !settings.features.widgetAllowed) {
      setPreviewHtml('')
      return
    }
    const config = widgetConfigForPlan(settings)
    if (!config.enabled) {
      setPreviewHtml('')
      return
    }

    const timeout = window.setTimeout(() => {
      setPreviewHtml(createWidgetPreviewHtml(
        config,
        settings.tenantId,
        selectedTenant?.name || settings.tenantName,
      ))
    }, 250)
    return () => window.clearTimeout(timeout)
  }, [selectedTenant?.name, settings?.config, settings?.features.widgetAllowed, settings?.tenantId, settings?.tenantName])

  const settingsAreUnsaved = Boolean(
    settings && JSON.stringify(settings.config) !== savedConfigSnapshot,
  )
  const planConfig = settings ? widgetConfigForPlan(settings) : null
  const embedSnippet = settings?.configured && planConfig?.enabled && settings.features.widgetAllowed && !settingsAreUnsaved
    ? createAssistantWidgetEmbedSnippet(planConfig, settings.tenantId, settings.tenantName)
    : ''
  const widgetDemoUrl = settings && planConfig && embedSnippet
    ? `${getAssistantWidgetApiBaseUrl(planConfig)}/voice-chat-demo.html?${new URLSearchParams({
      tenantId: settings.tenantId,
      widgetConfig: JSON.stringify(createPublicAssistantWidgetConfig(planConfig, settings.tenantId, settings.tenantName)),
    })}`
    : ''

  function update<K extends keyof AiAssistantWidgetConfig>(key: K, value: AiAssistantWidgetConfig[K]) {
    setSettings((current) => current
      ? { ...current, config: { ...current.config, [key]: value } }
      : current)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!settings) return

    setSaving(true)
    setError('')
    setNotice('')
    try {
      const saved = platformAdmin
        ? await savePlatformAiAssistantWidgetConfig(selectedTenantId, settings.config)
        : await saveAiAssistantWidgetConfig(settings.config)
      setSettings(saved)
      setSavedConfigSnapshot(JSON.stringify(saved.config))
      const tenantName = tenants.find((tenant) => tenant.tenantId === selectedTenantId)?.name
      setNotice(platformAdmin
        ? `AI Assistant widget settings saved for ${tenantName ?? 'the selected clinic'}.`
        : 'Widget settings saved.')
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save AI Assistant settings.')
    } finally {
      setSaving(false)
    }
  }

  async function copyEmbedSnippet() {
    if (!embedSnippet) {
      setError('Save the current settings and make sure the widget is enabled before copying the snippet.')
      return
    }

    if (!navigator.clipboard?.writeText) {
      setError('Clipboard access is unavailable. Select the snippet and copy it manually.')
      return
    }

    setCopyingSnippet(true)
    setError('')
    setNotice('')
    try {
      await navigator.clipboard.writeText(embedSnippet)
      setNotice('Widget snippet copied. Paste it just before the closing </body> tag on your external page.')
    } catch (copyError: unknown) {
      setError(copyError instanceof Error ? `Could not copy the widget snippet: ${copyError.message}` : 'Could not copy the widget snippet.')
    } finally {
      setCopyingSnippet(false)
    }
  }

  return (
    <div className="ai-assistant-page">
      <section className="welcome-row">
        <div>
          <p className="eyebrow">CLINIC SETTINGS</p>
          <h2>AI Assistant</h2>
          <p>{platformAdmin
            ? 'Choose which channels each clinic can use. The clinic admin controls which available channels are active.'
            : 'Enable or disable the channels made available by the platform administrator.'}</p>
        </div>
      </section>

      <div className="ai-assistant-layout">
        <section className="panel ai-assistant-panel">
          <div className="panel-heading">
            <div>
              <h2>Website widget configuration</h2>
              <p>Shared with your clinic and used by Web Builder previews and exports.</p>
            </div>
            <div className="ai-assistant-panel-heading-actions">
              <button
                className="primary-button"
                type="submit"
                form="ai-assistant-settings-form"
                disabled={saving || loading || !settings}
              >
                {saving ? 'Saving…' : 'Save widget settings'}
              </button>
            </div>
          </div>

          {error && <div className="alert error ai-assistant-alert" role="alert">{error}</div>}
          {settings && !settings.features.widgetAllowed && (
            <div className="alert error ai-assistant-alert" role="status">
              The AI Assistant widget is not included in this clinic’s current plan. Enable it from Plan Access before publishing the widget.
            </div>
          )}
          {notice && <Toast key={notice} message={notice} tone="ok" onClose={() => setNotice('')} />}
          {loading || !settings ? (
            <p className="ai-assistant-loading">
              {loading ? <LoadingIndicator label="Loading clinic settings" compact /> : platformAdmin && !tenants.length ? 'No clinics are available to configure.' : 'Settings are unavailable.'}
            </p>
          ) : (
            <>
              {platformAdmin && (
                <label className="ai-assistant-tenant-picker">
                  <span>Configure clinic</span>
                  <select
                    value={selectedTenantId}
                    disabled={saving || tenantsLoading}
                    onChange={(event) => setSelectedTenantId(event.target.value)}
                  >
                    {tenants.map((tenant) => (
                      <option key={tenant.tenantId} value={tenant.tenantId}>
                        {tenant.name} · {tenant.subdomain}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <form id="ai-assistant-settings-form" className="ai-assistant-form" onSubmit={save}>
                <div className="ai-assistant-channel-options">
                  <label className="ai-assistant-toggle">
                    <input
                      type="checkbox"
                      checked={settings.config.enabled}
                      disabled={saving || !platformAdmin}
                      onChange={(event) => update('enabled', event.target.checked)}
                    />
                    <span>
                      <strong>Enable website widget</strong>
                      <small>When disabled, it will not appear on the website or in Web Builder previews.</small>
                    </span>
                  </label>
                  <label className="ai-assistant-toggle">
                    <input
                      type="checkbox"
                      checked={platformAdmin ? settings.config.enableVoiceChat : settings.config.enableVoiceChat && (settings.config.tenantEnableVoiceChat ?? true)}
                      disabled={saving || (!platformAdmin && !settings.config.enableVoiceChat)}
                      onChange={(event) => platformAdmin ? update('enableVoiceChat', event.target.checked) : update('tenantEnableVoiceChat', event.target.checked)}
                    />
                    <span><strong>{platformAdmin ? 'Allow microphone' : 'Enable microphone'}</strong><small>Visitors can choose to speak with the assistant.</small></span>
                  </label>
                  <label className="ai-assistant-toggle">
                    <input
                      type="checkbox"
                      checked={platformAdmin ? settings.config.enableTextChat : settings.config.enableTextChat && (settings.config.tenantEnableTextChat ?? true)}
                      disabled={saving || (!platformAdmin && !settings.config.enableTextChat)}
                      onChange={(event) => platformAdmin ? update('enableTextChat', event.target.checked) : update('tenantEnableTextChat', event.target.checked)}
                    />
                    <span><strong>{platformAdmin ? 'Allow text chat' : 'Enable text chat'}</strong><small>Visitors can send typed messages.</small></span>
                  </label>
                  <label className="ai-assistant-toggle">
                    <input
                      type="checkbox"
                      checked={platformAdmin ? settings.config.enableBooking : settings.config.enableBooking && (settings.config.tenantEnableBooking ?? true)}
                      disabled={saving || (!platformAdmin && !settings.config.enableBooking)}
                      onChange={(event) => platformAdmin ? update('enableBooking', event.target.checked) : update('tenantEnableBooking', event.target.checked)}
                    />
                    <span><strong>{platformAdmin ? 'Allow appointment booking' : 'Enable appointment booking'}</strong><small>Visitors can book an appointment.</small></span>
                  </label>
                  <label className="ai-assistant-toggle">
                    <input
                      type="checkbox"
                      checked={platformAdmin ? (settings.config.enableLabBooking ?? settings.config.enableBooking) : (settings.config.enableLabBooking ?? settings.config.enableBooking) && (settings.config.tenantEnableLabBooking ?? true)}
                      disabled={saving || (!platformAdmin && !(settings.config.enableLabBooking ?? settings.config.enableBooking))}
                      onChange={(event) => platformAdmin ? update('enableLabBooking', event.target.checked) : update('tenantEnableLabBooking', event.target.checked)}
                    />
                    <span><strong>{platformAdmin ? 'Allow lab-test booking' : 'Enable lab-test booking'}</strong><small>Visitors can order lab tests for home or lab collection.</small></span>
                  </label>
                </div>

                {!settings.configured && (
                  <p className="ai-assistant-unsaved" role="status">
                    No widget configuration is saved for this clinic yet. Save settings to use them on the website.
                  </p>
                )}

                <div className="ai-assistant-fields">
                  <label className="ai-assistant-field">
                    <span>Assistant name</span>
                    <input
                      type="text"
                      maxLength={200}
                      required
                      value={settings.config.assistantName}
                      disabled={saving || !platformAdmin}
                      onChange={(event) => update('assistantName', event.target.value)}
                    />
                  </label>

                  <label className="ai-assistant-field">
                    <span>Greeting</span>
                    <input
                      type="text"
                      maxLength={320}
                      required
                      value={settings.config.greeting}
                      disabled={saving || !platformAdmin}
                      onChange={(event) => update('greeting', event.target.value)}
                    />
                  </label>

                  {platformAdmin && (
                    <>
                      <label className="ai-assistant-field">
                        <span>Chat tab label</span>
                        <input
                          type="text"
                          maxLength={40}
                          required
                          value={settings.config.chatTabLabel}
                          disabled={saving || !platformAdmin}
                          onChange={(event) => update('chatTabLabel', event.target.value)}
                        />
                      </label>

                      <label className="ai-assistant-field">
                        <span>Booking tab label</span>
                        <input
                          type="text"
                          maxLength={40}
                          required
                          value={settings.config.bookingTabLabel}
                          disabled={saving || !platformAdmin}
                          onChange={(event) => update('bookingTabLabel', event.target.value)}
                        />
                      </label>

                      <label className="ai-assistant-field">
                        <span>Lab booking tab label</span>
                        <input
                          type="text"
                          maxLength={40}
                          required
                          value={settings.config.labBookingTabLabel}
                          disabled={saving || !platformAdmin}
                          onChange={(event) => update('labBookingTabLabel', event.target.value)}
                        />
                      </label>

                      <label className="ai-assistant-field">
                        <span>Widget width (px)</span>
                        <input
                          type="number"
                          min={320}
                          max={720}
                          step={1}
                          required
                          value={settings.config.widgetWidth}
                          disabled={saving || !platformAdmin}
                          onChange={(event) => update('widgetWidth', event.target.valueAsNumber || 450)}
                        />
                        <small>Desktop width: 320–720 px. Mobile width fits the screen.</small>
                      </label>

                      <label className="ai-assistant-field">
                        <span>Widget height (px)</span>
                        <input
                          type="number"
                          min={400}
                          max={900}
                          step={1}
                          required
                          value={settings.config.widgetHeight}
                          disabled={saving || !platformAdmin}
                          onChange={(event) => update('widgetHeight', event.target.valueAsNumber || 720)}
                        />
                        <small>Height: 400–900 px, capped to fit the screen.</small>
                      </label>

                      <label className="ai-assistant-field">
                        <span>Powered by name</span>
                        <input
                          type="text"
                          maxLength={80}
                          required
                          value={settings.config.poweredByName}
                          disabled={saving || !platformAdmin}
                          onChange={(event) => update('poweredByName', event.target.value)}
                        />
                        <small>Shown at the bottom of the widget tabs.</small>
                      </label>

                      <label className="ai-assistant-field ai-assistant-field-full">
                        <span>Widget API base URL</span>
                        <input
                          type="url"
                          maxLength={2048}
                          required
                          value={settings.config.widgetApiBaseUrl}
                          disabled={saving}
                          onChange={(event) => update('widgetApiBaseUrl', event.target.value)}
                        />
                        <small>Used by widget scripts, previews, and exports. Enter the backend API URL, not the web-app URL.</small>
                      </label>

                      <label className="ai-assistant-field">
                        <span>Daily message limit</span>
                        <input
                          type="number"
                          min={0}
                          max={100000}
                          step={1}
                          required
                          value={settings.config.dailyMessageLimit}
                          disabled={saving || !platformAdmin}
                          onChange={(event) => update('dailyMessageLimit', event.target.valueAsNumber || 0)}
                        />
                        <small>0 = unlimited. Counts visitor turns across Chat and voice for the whole clinic each day.</small>
                      </label>

                      <label className="ai-assistant-field">
                        <span>Doctor clinical assistant daily limit</span>
                        <input
                          type="number"
                          min={0}
                          max={100000}
                          step={1}
                          required
                          value={settings.config.doctorMedicineAssistantDailyMessageLimit}
                          disabled={saving || !platformAdmin}
                          onChange={(event) => update(
                            'doctorMedicineAssistantDailyMessageLimit',
                            Number.isNaN(event.target.valueAsNumber) ? 20 : event.target.valueAsNumber,
                          )}
                        />
                        <small>0 = unlimited. Counts doctor questions per clinic-local day, separately from website assistant messages.</small>
                      </label>

                      <label className="ai-assistant-field">
                        <span>Maximum audio recording duration (seconds)</span>
                        <input
                          type="number"
                          min={60}
                          max={900}
                          step={1}
                          required
                          value={settings.config.maxAudioRecordingSeconds}
                          disabled={saving || !platformAdmin}
                          onChange={(event) => update('maxAudioRecordingSeconds', event.target.valueAsNumber || 200)}
                        />
                        <small>Recordings stop and process automatically at this limit. Default: 200 seconds.</small>
                      </label>
                    </>
                  )}

                  {platformAdmin && (
                    <>
                      <label className="ai-assistant-field">
                        <span>AI voice</span>
                        <input
                          type="text"
                          maxLength={50}
                          required
                          value={settings.config.voiceName}
                          disabled={saving || !platformAdmin}
                          onChange={(event) => update('voiceName', event.target.value)}
                        />
                      </label>
                    </>
                  )}

                  <label className="ai-assistant-field">
                    <span>Widget accent color</span>
                    <input
                      type="color"
                      value={settings.config.accentColor}
                      disabled={saving}
                      onChange={(event) => update('accentColor', event.target.value)}
                    />
                  </label>

                  {platformAdmin && (
                    <label className="ai-assistant-field ai-assistant-field-full">
                      <span>Assistant instructions</span>
                      <textarea
                        rows={6}
                        maxLength={4000}
                        required
                        value={settings.config.instructions}
                        disabled={saving}
                        onChange={(event) => update('instructions', event.target.value)}
                      />
                      <small>
                        These public instructions are included in each AI session with a non-overridable healthcare safety policy. Never put credentials or patient information here.
                      </small>
                    </label>
                  )}
                </div>

                <p className="ai-assistant-privacy-note">
                  AI responses are not medical advice. Do not ask visitors to share personal health details; direct urgent concerns to local emergency services.
                </p>
              </form>

              <section className="ai-assistant-embed" aria-labelledby="ai-assistant-embed-title">
                <div className="ai-assistant-embed-heading">
                  <div>
                    <h3 id="ai-assistant-embed-title">Embed on an external website</h3>
                    <p>Save changes first, then paste this code just before the page&apos;s closing <code>&lt;/body&gt;</code> tag.</p>
                  </div>
                  {embedSnippet && (
                    <div className="ai-assistant-embed-actions">
                      <a className="secondary-button" href={widgetDemoUrl} target="_blank" rel="noreferrer">
                        Open clinic demo
                      </a>
                      <button
                        className="secondary-button"
                        type="button"
                        disabled={copyingSnippet}
                        onClick={() => void copyEmbedSnippet()}
                      >
                        {copyingSnippet ? 'Copying…' : 'Copy snippet'}
                      </button>
                    </div>
                  )}
                </div>
                <textarea
                  aria-label="Widget embed snippet"
                  readOnly
                  rows={8}
                  spellCheck={false}
                  value={embedSnippet}
                  placeholder="Save and enable the widget to generate its embed snippet."
                />
                <small>
                  The snippet includes this clinic&apos;s tenant ID and saved settings. Open clinic demo to test it without entering the ID.
                </small>
              </section>
            </>
          )}
        </section>

        <aside className="panel ai-assistant-preview-panel">
          <div className="ai-assistant-preview-heading">
            <div>
              <h2>Live preview</h2>
              <p>Changes preview as you edit. Try chat, voice, and booking when enabled.</p>
            </div>
            <span className={settings?.config.enabled ? 'ai-assistant-preview-status is-on' : 'ai-assistant-preview-status'}>
              {settings?.config.enabled ? 'Enabled' : 'Disabled'}
            </span>
          </div>
          <div className={`ai-assistant-preview-stage${settings?.config.enabled && previewHtml ? ' has-widget-preview' : ''}`}>
            {loading ? (
              <p className="ai-assistant-preview-message"><LoadingIndicator label="Loading widget settings" compact /></p>
            ) : settings?.config.enabled ? (
              previewHtml ? (
                <iframe
                  className="ai-assistant-preview-frame"
                  title="Live AI Assistant widget preview"
                  srcDoc={previewHtml}
                  allow="microphone"
                />
              ) : (
                <p className="ai-assistant-preview-message">Preparing the widget preview…</p>
              )
            ) : (
              <p className="ai-assistant-preview-message">Enable the website widget to see and test its launcher.</p>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
