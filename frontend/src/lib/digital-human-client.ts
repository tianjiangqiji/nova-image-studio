'use client';

/**
 * 数字人页面的最小客户端：文案 → 配音 → 参考图/参考音频 → 视频任务。
 *
 * 页面只暴露用户真正关心的选项（形象、文案、音色、时长、模型），
 * 参考素材槽位与竖屏构图由这里固定成一套适合口播短视频的默认值。
 */

import { getDefaultConfiguredTextModel, resolveTaskReasoningEffort } from '@/lib/model-endpoints';
import { buildSimpleProxyTextRequestBody, extractTextOutput } from '@/lib/nova-proxy-text';
import type { TextProviderProtocol } from '@/lib/nova-text-protocol';

export type DigitalHumanVoice = 'nova' | 'onyx' | 'shimmer';

export type DigitalHumanStyle = 'sales' | 'brand' | 'knowledge';

export interface DigitalHumanTemplate {
  id: DigitalHumanStyle;
  label: string;
  hint: string;
  text: string;
}

export const DIGITAL_HUMAN_TEMPLATES: DigitalHumanTemplate[] = [
  {
    id: 'sales',
    label: '带货口播',
    hint: '热情、有节奏',
    text: '家人们，今天给大家推荐一款【产品】。它最大的亮点是【卖点】，用完【效果】。现在下单还有【优惠】，数量不多，喜欢的赶紧冲。',
  },
  {
    id: 'brand',
    label: '品牌介绍',
    hint: '从容、可信',
    text: '大家好，我们是【品牌】。我们专注【品类】已有【年数】，坚持【理念】。今天带大家看看我们的【产品/门店】，希望把【价值】带给更多人。',
  },
  {
    id: 'knowledge',
    label: '知识分享',
    hint: '亲切、清晰',
    text: '很多人不知道，【话题】其实有一个关键点：【观点】。记住这三步：【步骤一】、【步骤二】、【步骤三】。关注我，下期继续讲。',
  },
];

const SPEECH_MODEL = 'tts-1';
const DEFAULT_VOICE: DigitalHumanVoice = 'nova';

/** 与 `ui.schema.json` 中 seconds 字段保持一致，避免请求一个上游不接受的时长。 */
export const DIGITAL_HUMAN_SECONDS = [4, 5, 6, 8, 10, 12, 15, 20, 25, 30] as const;

/** 语气描述会进视频提示词；具体口播内容交给参考音频，避免模型把文案画成字幕。 */
const STYLE_TONE: Record<DigitalHumanStyle, string> = {
  sales: '语气热情、节奏明快，像短视频带货主播',
  brand: '语气从容、专业可信，像品牌主理人',
  knowledge: '语气亲切、讲解清晰，像知识博主',
};

export function buildDigitalHumanPrompt(style: DigitalHumanStyle): string {
  return [
    '数字人口播视频。',
    '以参考图中的人物为唯一主体，严格保持五官、发型、服装和背景一致。',
    '人物面对镜头自然说话，口型与参考音频同步，表情亲和，手势自然。',
    '半身构图，镜头固定，柔和棚拍光，画面干净。',
    '不要出现字幕、贴纸、logo、水印和任何文字。',
    `${STYLE_TONE[style]}。`,
  ].join('');
}

export interface SynthesizeSpeechOptions {
  apiKey: string;
  baseUrl: string;
  voice?: DigitalHumanVoice;
  signal?: AbortSignal;
}

/** 调本机后端代理，避免浏览器直连上游并暴露 key。 */
export async function synthesizeDigitalHumanSpeech(
  text: string,
  options: SynthesizeSpeechOptions,
): Promise<Blob> {
  const response = await fetch('/api/nova/proxy/audio/speech', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-nova-base-url': options.baseUrl,
      'x-nova-api-key': options.apiKey,
    },
    body: JSON.stringify({
      model: SPEECH_MODEL,
      voice: options.voice ?? DEFAULT_VOICE,
      input: text,
      response_format: 'mp3',
    }),
    signal: options.signal,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const detail = typeof data?.error === 'string'
      ? data.error
      : typeof data?.error?.message === 'string'
        ? data.error.message
        : typeof data?.message === 'string'
          ? data.message
          : '';
    throw new Error(detail || `配音生成失败（HTTP ${response.status}）`);
  }

  const blob = await response.blob();
  if (blob.size === 0) throw new Error('配音生成失败：上游返回了空音频');
  return blob;
}

/** 读取 mp3/wav 的真实时长；读不到时返回 0，由调用方退回用户选择的时长。 */
export function getAudioDuration(blob: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const audio = document.createElement('audio');
    let settled = false;
    const finish = (value?: number, error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve(value ?? 0);
    };
    const timer = window.setTimeout(() => finish(0), 8000);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      finish(duration > 0 ? duration : 0);
    };
    audio.onerror = () => finish(0);
    audio.src = url;
  });
}

/**
 * 用户选 10 秒但配音有 12.4 秒时，视频必须至少 13 秒才不会截断口播；
 * 取上游支持的下一个档位，保证「选的秒数」和「实际音画长度」对得上。
 */
export function fitDigitalHumanDuration(audioSeconds: number, chosenSeconds: number): number {
  if (!Number.isFinite(audioSeconds) || audioSeconds <= 0) return chosenSeconds;
  const needed = Math.ceil(audioSeconds + 0.35);
  if (needed <= chosenSeconds) return chosenSeconds;
  const fitted = DIGITAL_HUMAN_SECONDS.find(value => value >= needed);
  if (!fitted) throw new Error('口播超过 30 秒，请删减文案后再生成。');
  return fitted;
}

export interface GenerateDigitalHumanScriptInput {
  apiKey: string;
  baseUrl: string;
  style: DigitalHumanStyle;
  brief: string;
  currentScript: string;
  duration: number;
  signal?: AbortSignal;
}

/**
 * 用 Agent 默认文本模型写口播稿。
 * 走和 Agent 相同的 `/api/nova/proxy/text`，不额外引入一套模型配置。
 */
export async function generateDigitalHumanScript(input: GenerateDigitalHumanScriptInput): Promise<string> {
  const configured = getDefaultConfiguredTextModel('promptOptimize') ?? getDefaultConfiguredTextModel('agent');
  const protocol = (configured?.protocol || 'openai-chat-completions') as TextProviderProtocol;
  const model = configured?.modelId || 'deepseek-v4.1-flash';
  const baseUrl = configured?.baseUrl || input.baseUrl;
  const apiKey = configured?.apiKey || input.apiKey;
  if (!apiKey || !baseUrl) throw new Error('还没有配置可用的文本模型。');

  const styleHint: Record<DigitalHumanStyle, string> = {
    sales: '短视频带货主播，热情、有节奏、促单明确',
    brand: '品牌主理人，从容、可信、讲清价值',
    knowledge: '知识博主，亲切、清晰、有记忆点',
  };
  const charCount = Math.max(20, Math.round(input.duration * 4));
  const prompt = [
    '你是一名短视频口播文案策划。',
    '只输出一段可以直接朗读的中文口播正文，不要标题、分镜、括号说明、Markdown 或引号。',
    `风格：${styleHint[input.style]}。`,
    `目标时长：约 ${input.duration} 秒，控制在 ${charCount} 到 ${Math.round(charCount * 1.35)} 个汉字。`,
    `产品/主题：${input.brief.trim() || '围绕现有文案的主题重写'}`,
    `现有文案（可参考，不要照抄）：${input.currentScript.trim() || '（空）'}`,
    '要求：开头 3 秒抓人；短句、口语化；只讲一个核心卖点；结尾给一个明确行动号召。',
  ].join('\n');

  const body = buildSimpleProxyTextRequestBody(
    protocol,
    model,
    [{ type: 'text', text: prompt }],
    {
      reasoningEffort: resolveTaskReasoningEffort('promptOptimize', protocol, model, configured?.reasoningEfforts),
      reasoningEfforts: configured?.reasoningEfforts,
    },
  );

  const response = await fetch('/api/nova/proxy/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      protocol,
      baseUrl,
      apiKey,
      model,
      stream: false,
      requestBody: body,
    }),
    signal: input.signal,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const detail = typeof data?.error === 'string'
      ? data.error
      : typeof data?.error?.message === 'string'
        ? data.error.message
        : typeof data?.message === 'string'
          ? data.message
          : '';
    throw new Error(detail || `口播生成失败（HTTP ${response.status}）`);
  }

  const text = extractTextOutput(protocol, await response.json())
    .trim()
    .replace(/^```(?:text|markdown)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/^(口播文案|文案|正文)[:：]\s*/i, '')
    .replace(/^[「『"“]+|[」』"”]+$/g, '')
    .trim();
  if (!text) throw new Error('模型没有返回可用口播，请重试。');
  return text.slice(0, 500);
}
