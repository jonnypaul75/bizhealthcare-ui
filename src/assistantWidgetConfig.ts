import type { AiAssistantWidgetConfig } from './api'

export function isTenantVoiceChatEnabled(config: Pick<AiAssistantWidgetConfig, 'enableVoiceChat' | 'tenantEnableVoiceChat'>) {
  return config.enableVoiceChat && (config.tenantEnableVoiceChat ?? true)
}
