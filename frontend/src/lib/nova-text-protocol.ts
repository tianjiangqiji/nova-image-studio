'use client';

import { t } from '@/lib/i18n';

export type TextProviderProtocol =
  | 'openai-responses'
  | 'openai-chat-completions'
  | 'anthropic-messages'
  | 'google-gemini';

export interface TextProtocolCapabilities {
  supportsReasoningSummary: boolean;
  supportsNativeWebSearch: boolean;
  supportsFunctionTools: boolean;
}

const TEXT_PROTOCOL_CAPABILITIES: Record<TextProviderProtocol, TextProtocolCapabilities> = {
  'openai-responses': {
    supportsReasoningSummary: true,
    supportsNativeWebSearch: true,
    supportsFunctionTools: true,
  },
  'openai-chat-completions': {
    supportsReasoningSummary: true,
    supportsNativeWebSearch: false,
    supportsFunctionTools: true,
  },
  'anthropic-messages': {
    supportsReasoningSummary: true,
    supportsNativeWebSearch: true,
    supportsFunctionTools: true,
  },
  'google-gemini': {
    supportsReasoningSummary: true,
    supportsNativeWebSearch: true,
    supportsFunctionTools: true,
  },
};

export function isTextProviderProtocol(value: unknown): value is TextProviderProtocol {
  return value === 'openai-responses'
    || value === 'openai-chat-completions'
    || value === 'anthropic-messages'
    || value === 'google-gemini';
}

export function getTextProtocolCapabilities(protocol: TextProviderProtocol): TextProtocolCapabilities {
  return TEXT_PROTOCOL_CAPABILITIES[protocol];
}

export function supportsAgentNativeWebSearch(protocol: TextProviderProtocol): boolean {
  return getTextProtocolCapabilities(protocol).supportsNativeWebSearch;
}

export function getTextProviderLabel(protocol: TextProviderProtocol): string {
  switch (protocol) {
    case 'openai-chat-completions':
      return 'OpenAI Chat';
    case 'anthropic-messages':
      return 'Claude Messages';
    case 'google-gemini':
      return 'Gemini v1beta';
    case 'openai-responses':
    default:
      return 'OpenAI Responses';
  }
}

export function getTextProviderDescription(protocol: TextProviderProtocol): string {
  switch (protocol) {
    case 'openai-chat-completions':
      return t('provider.textDescChat');
    case 'anthropic-messages':
      return t('provider.textDescAnthropic');
    case 'google-gemini':
      return t('provider.textDescGemini');
    case 'openai-responses':
    default:
      return t('provider.textDescResponses');
  }
}
