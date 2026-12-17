import { API_URL, type AiAssistantWidgetConfig, type AiAssistantWidgetSettings } from '../../api'
import { isTenantVoiceChatEnabled } from '../../assistantWidgetConfig'

export const assistantWidgetEmbedStartComment = 'BizSuite AI Assistant widget: START'
export const assistantWidgetEmbedEndComment = 'BizSuite AI Assistant widget: END'
export const assistantWidgetAssetVersion = '20261206-13'

export type AssistantWidgetEmbedOptions = {
  launcherPosition?: string
  previewOnly?: boolean
}

export function widgetConfigForPlan(settings: AiAssistantWidgetSettings): AiAssistantWidgetConfig {
  const config = { ...settings.config }
  config.enableLabBooking = (config.enableLabBooking ?? config.enableBooking) && (config.tenantEnableLabBooking ?? true)
  config.enableBooking = config.enableBooking && (config.tenantEnableBooking ?? true)
  config.enableTextChat = config.enableTextChat && (config.tenantEnableTextChat ?? true)
  config.enableVoiceChat = isTenantVoiceChatEnabled(config)
  const planMessageLimit = settings.features.dailyMessageLimit
  if (planMessageLimit !== null) {
    config.dailyMessageLimit = config.dailyMessageLimit > 0
      ? Math.min(config.dailyMessageLimit, planMessageLimit)
      : planMessageLimit
  }
  if (planMessageLimit === 0) {
    config.enableTextChat = false
    config.enableVoiceChat = false
  }
  if (settings.features.dailyBookingLimit === 0) {
    config.enableBooking = false
    config.enableLabBooking = false
  }
  if (!config.enableTextChat && !config.enableVoiceChat && !config.enableBooking && !config.enableLabBooking)
    config.enabled = false
  return config
}

function escapeHtmlAttribute(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function getAssistantWidgetApiBaseUrl(config?: Pick<AiAssistantWidgetConfig, 'widgetApiBaseUrl'>) {
  const configuredUrl = config?.widgetApiBaseUrl?.trim()
  let apiBaseUrl = configuredUrl || API_URL || window.location.origin

  try {
    const deployedUrl = new URL(API_URL, window.location.origin)
    const configured = new URL(apiBaseUrl, window.location.origin)
    const deployedIsRemote = deployedUrl.protocol === 'https:' &&
      !['localhost', '127.0.0.1', '::1'].includes(deployedUrl.hostname)
    const configuredIsLocal = ['localhost', '127.0.0.1', '::1'].includes(configured.hostname)
    if (deployedIsRemote && configuredIsLocal) {
      apiBaseUrl = deployedUrl.toString()
    }
  } catch {
    apiBaseUrl = API_URL || window.location.origin
  }

  return new URL(apiBaseUrl, window.location.origin)
    .toString()
    .replace(/\/+$/, '')
}

export function createPublicAssistantWidgetConfig(
  config: AiAssistantWidgetConfig,
  tenantId: string,
  tenantName: string,
  options: AssistantWidgetEmbedOptions = {},
) {
  return {
    assistantName: config.assistantName,
    greeting: config.greeting,
    chatTabLabel: config.chatTabLabel,
    bookingTabLabel: config.bookingTabLabel,
    labBookingTabLabel: config.labBookingTabLabel,
    poweredByName: config.poweredByName,
    accentColor: config.accentColor,
    widgetWidth: config.widgetWidth,
    widgetHeight: config.widgetHeight,
    enableTextChat: config.enableTextChat,
    enableVoiceChat: config.enableVoiceChat,
    enableBooking: config.enableBooking,
    enableLabBooking: config.enableLabBooking ?? config.enableBooking,
    tenantId,
    tenantName,
    previewOnly: options.previewOnly === true,
    ...(options.launcherPosition ? { launcherPosition: options.launcherPosition } : {}),
  }
}

export function createAssistantWidgetEmbedSnippet(
  config: AiAssistantWidgetConfig,
  tenantId: string,
  tenantName: string,
  options: AssistantWidgetEmbedOptions = {},
) {
  const apiBaseUrl = getAssistantWidgetApiBaseUrl(config)
  const widgetBaseUrl = `${apiBaseUrl}/voice-chat`
  const widgetConfig = escapeHtmlAttribute(JSON.stringify(
    createPublicAssistantWidgetConfig(config, tenantId, tenantName, options),
  ))

  return `<!-- ${assistantWidgetEmbedStartComment} -->
<link rel="stylesheet" href="${escapeHtmlAttribute(`${widgetBaseUrl}/voice-chat.css?v=${assistantWidgetAssetVersion}`)}">
<div id="bizsuite-voice-chat"></div>
<script
  src="${escapeHtmlAttribute(`${widgetBaseUrl}/voice-chat.js?v=${assistantWidgetAssetVersion}`)}"
  data-api-base-url="${escapeHtmlAttribute(apiBaseUrl)}"
  data-auto-connect="true"
  data-widget-config="${widgetConfig}"></script>
<!-- ${assistantWidgetEmbedEndComment} -->`
}
