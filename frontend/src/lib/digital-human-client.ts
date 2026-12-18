'use client';

import { getLocale, type Locale } from '@/lib/i18n';
import { getDefaultConfiguredTextModel, resolveTaskReasoningEffort } from '@/lib/model-endpoints';
import { buildSimpleProxyTextRequestBody, extractTextOutput } from '@/lib/nova-proxy-text';
import {
  buildScope, coerceFieldValues, defaultFieldValues, findFacetOption, isFieldVisible, matchCondition,
  resolvedMediaFields, visibleOptions, type FacetValues, type FieldValues, type PluginField,
  type ResolvedMediaField, type VideoInstalledPlugin,
} from '@/lib/plugin-schema';

export type DigitalHumanMode = 'video' | 'voice' | 'audio';
export type DigitalHumanStyle = 'sales' | 'brand' | 'knowledge';

export const MAX_SPEECH_SECONDS = 60;
export const SPEECH_SETTINGS_KEY = 'nova-digital-human-speech';

export function digitalHumanText(zh: string, en: string, locale: Locale = getLocale()): string {
  return locale === 'zh-CN' ? zh : en;
}

export function digitalHumanTemplates(locale: Locale) {
  return [
    {
      id: 'sales' as const,
      label: digitalHumanText('带货口播', 'Product pitch', locale),
      text: digitalHumanText(
        '大家好，今天给大家介绍【产品】。它的最大亮点是【卖点】。如果你正在寻找【用途】，现在就来体验一下吧。',
        'Hi everyone! Today I want to introduce [product]. Its best feature is [benefit]. If you are looking for [use case], give it a try!',
        locale,
      ),
    },
    {
      id: 'brand' as const,
      label: digitalHumanText('品牌介绍', 'Brand introduction', locale),
      text: digitalHumanText(
        '大家好，我们是【品牌】。我们始终坚持【理念】。今天带大家了解【产品】，希望把【价值】带给每一个人。',
        'Hello, we are [brand]. We believe in [mission]. Today we are introducing [product] and hope to bring [value] to everyone.',
        locale,
      ),
    },
    {
      id: 'knowledge' as const,
      label: digitalHumanText('知识分享', 'Explainer', locale),
      text: digitalHumanText(
        '你知道吗？【话题】其实有一个关键点：【观点】。记住【步骤】，下一次就能轻松解决这个问题。',
        'Did you know that [topic] comes down to one key idea: [insight]? Remember [steps], and you can solve it with confidence next time.',
        locale,
      ),
    },
  ];
}

const STYLE_TONE: Record<DigitalHumanStyle, [string, string]> = {
  sales: ['热情、节奏明快，像短视频带货主播', 'Enthusiastic, energetic, with clear pacing'],
  brand: ['从容、专业可信，像品牌主理人', 'Calm, confident and trustworthy'],
  knowledge: ['亲切、讲解清晰，像知识博主', 'Friendly, conversational and informative'],
};

export function buildDigitalHumanPrompt(style: DigitalHumanStyle, script: string, mode: DigitalHumanMode, hasVideos: boolean, locale: Locale): string {
  const line = (zh: string, en: string) => digitalHumanText(zh, en, locale);
  return [
    line('数字人口播视频，以参考图片中的人物为唯一主体，保持五官、发型、服装一致。', 'Create a talking presenter video using the first reference image as the subject; preserve their appearance, hairstyle and clothing.'),
    mode === 'video'
      ? line(`人物自然对镜口播，台词如下，请准确说出而不显示字幕：${script}`, `The presenter speaks naturally to camera, saying these exact words without displaying subtitles: ${script}`)
      : line('将参考音频作为唯一口播音轨，保留原声、台词、停顿与语速，严格同步人物口型。不要重配音、添加音乐或旁白。', 'Use the reference audio as the sole speech track. Preserve the original voice, words, pauses and pace; synchronize the lips precisely. Do not overdub or add music or narration.'),
    line('半身构图，柔和光线，镜头稳定，表情亲和，手势自然，开口前与说完后自然闭嘴。不要出现字幕、水印或文字。', 'Frame a medium shot with soft lighting and a steady camera. Use natural expressions and gestures, closing the mouth naturally before and after speech. No captions, watermarks or text.'),
    line(...STYLE_TONE[style]),
    hasVideos ? line('参考视频仅用于人物动作和镜头节奏，不使用原声。', 'Use reference video only for movement and camera pacing, without its original sound.') : '',
  ].filter(Boolean).join('\n');
}

export interface DigitalHumanVariant {
  key: string;
  label: string;
  model: string;
  facets: FacetValues;
  fields: FieldValues;
  promptKey: string;
  durationKey?: string;
  modeKey?: string;
}

export interface DigitalHumanSlots {
  images?: ResolvedMediaField;
  videos?: ResolvedMediaField;
  audios?: ResolvedMediaField;
}

export function digitalHumanSlots(plugin: VideoInstalledPlugin, facets: FacetValues, fields: FieldValues): DigitalHumanSlots {
  const slots: DigitalHumanSlots = {};
  for (const slot of resolvedMediaFields(plugin.uiSchema, facets, fields)) {
    const kind = slot.field.kind;
    if (!kind || slot.field.style === 'frame') continue;
    const current = slots[kind];
    if (!current || (slot.required && !current.required) ||
      (slot.required === current.required && slot.maxCount > current.maxCount)) slots[kind] = slot;
  }
  return slots;
}

export function digitalHumanVariants(plugin: VideoInstalledPlugin): DigitalHumanVariant[] {
  const schema = plugin.uiSchema;
  const modeField = schema.fields.find(field => (field.type === 'select' || field.type === 'select-grid')
    && (field.key === 'mode' || schema.fields.some(media => media.type === 'media' && media.showIf?.[field.key])));
  const durationField = schema.fields.find(field =>
    (field.type === 'select' || field.type === 'select-grid') &&
    (field.key === schema.priceQuantityField || /^(seconds|duration|durationSec|duration_seconds)$/i.test(field.key)) &&
    field.options?.some(option => Number(option.value) > 0));
  const variants: DigitalHumanVariant[] = [];
  schema.modelSelector.variants.forEach((variant, index) => {
    const facets = Object.fromEntries(schema.modelSelector.facets.map(facet => [facet.key, variant[facet.key]]));
    const defaults = defaultFieldValues(schema, facets);
    const availableModes = modeField ? visibleOptions(modeField, buildScope(facets, defaults)) : [];
    const candidates = [
      ...availableModes.filter(option => String(option.value) === 'multi-reference').map(option => ({ ...defaults, [modeField!.key]: option.value })),
      defaults,
      ...availableModes.filter(option => String(option.value) !== 'multi-reference').map(option => ({ ...defaults, [modeField!.key]: option.value })),
    ].map(fields => {
      const aspect = schema.fields.find(field => (field.type === 'select' || field.type === 'select-grid') &&
        /^(aspectRatio|aspect_ratio|ratio)$/i.test(field.key));
      const vertical = aspect && visibleOptions(aspect, buildScope(facets, fields)).find(option => String(option.value) === '9:16');
      return coerceFieldValues(schema, facets, vertical && aspect ? { ...fields, [aspect.key]: vertical.value } : fields);
    }).map(fields => {
      const scope = buildScope(facets, fields);
      const prompt = schema.fields.find(field => (field.key === 'prompt' || field.type === 'textarea') &&
        (field.type === 'text' || field.type === 'textarea') && isFieldVisible(field, scope));
      const slots = digitalHumanSlots(plugin, facets, fields);
      const mappedFields = new Set(Object.values(slots).map(slot => slot.field.key));
      const otherRequired = resolvedMediaFields(schema, facets, fields).some(slot => slot.required && !mappedFields.has(slot.field.key));
      return { fields, slots, prompt, compatible: Boolean(prompt && slots.images && !otherRequired) };
    }).filter(candidate => candidate.compatible)
      .sort((first, second) => Number(Boolean(second.slots.audios)) - Number(Boolean(first.slots.audios)) ||
        (second.slots.images?.maxCount ?? 0) - (first.slots.images?.maxCount ?? 0));
    const candidate = candidates[0];
    if (!candidate?.prompt) return;
    const labels = schema.modelSelector.facets.map(facet => {
      const option = findFacetOption(schema, facet.key, facets[facet.key]);
      return option?.fullLabel || option?.label || String(facets[facet.key]);
    });
    variants.push({
      key: `${plugin.id}:${index}`,
      model: variant.model,
      label: labels.join(' · ') || plugin.models.find(model => model.id === variant.model)?.name || variant.model,
      facets, fields: candidate.fields, modeKey: modeField?.key,
      promptKey: candidate.prompt.key, durationKey: durationField?.key,
    });
  });
  return variants;
}

export function digitalHumanDurationOptions(plugin: VideoInstalledPlugin, variant: DigitalHumanVariant, fields: FieldValues): number[] {
  const field = plugin.uiSchema.fields.find(item => item.key === variant.durationKey);
  if (!field) return [];
  return visibleOptions(field, buildScope(variant.facets, fields)).map(option => Number(option.value))
    .filter(value => Number.isFinite(value) && value > 0).sort((first, second) => first - second);
}

export function fitDigitalHumanDuration(audioSeconds: number, allowedSeconds: number[]): number {
  return allowedSeconds.find(value => value >= audioSeconds + 0.35) ?? allowedSeconds[allowedSeconds.length - 1] ?? Math.ceil(audioSeconds);
}

interface MediaDurationLimit {
  when?: Record<string, (string | number)[]>;
  minSeconds?: number;
  maxSeconds?: number;
  maxTotalSeconds?: number;
}

export function digitalHumanDurationError(field: PluginField, scope: Record<string, unknown>, durations: (number | undefined)[]): string | null {
  const limit = digitalHumanMediaDurationLimit(field, scope);
  if (!limit || !durations.length) return null;
  const label = field.label || field.key;
  if (durations.some(duration => duration === undefined)) return digitalHumanText(`无法读取${label}时长，请更换文件。`, `Could not determine the duration of ${label}. Please choose another file.`);
  const seconds = durations as number[];
  const min = limit.minSeconds ?? 0;
  const max = limit.maxSeconds ?? Infinity;
  if (seconds.some(duration => duration < min || duration > max)) {
    return digitalHumanText(`${label}每段需为 ${min}–${max} 秒。`, `Each ${label} clip must be ${min}–${max} seconds.`);
  }
  if (limit.maxTotalSeconds && seconds.reduce((total, duration) => total + duration, 0) > limit.maxTotalSeconds) {
    return digitalHumanText(`${label}合计不能超过 ${limit.maxTotalSeconds} 秒。`, `Total ${label} duration cannot exceed ${limit.maxTotalSeconds} seconds.`);
  }
  return null;
}

export function digitalHumanMediaDurationLimit(field: PluginField, scope: Record<string, unknown>): MediaDurationLimit | undefined {
  const limit = (field as PluginField & { durationLimit?: MediaDurationLimit }).durationLimit;
  return limit && matchCondition(limit.when, scope) ? limit : undefined;
}

export interface SpeechClip {
  file: File;
  duration: number;
  peaks: number[];
}

export interface SpeechSettings {
  usePluginCredential: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  protocol: 'reference' | 'preset';
  voice: string;
  toneFormat: 'instructions' | 'inline';
}

export const DEFAULT_SPEECH_SETTINGS: SpeechSettings = {
  usePluginCredential: true,
  baseUrl: '', apiKey: '', model: '', protocol: 'reference', voice: '', toneFormat: 'instructions',
};

export function loadSpeechSettings(): SpeechSettings {
  if (typeof window === 'undefined') return DEFAULT_SPEECH_SETTINGS;
  try {
    const raw = localStorage.getItem(SPEECH_SETTINGS_KEY);
    if (!raw) return DEFAULT_SPEECH_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SpeechSettings> | null;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_SPEECH_SETTINGS;
    return {
      usePluginCredential: parsed.usePluginCredential !== false,
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : '',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model: typeof parsed.model === 'string' ? parsed.model : '',
      voice: typeof parsed.voice === 'string' ? parsed.voice : '',
      protocol: parsed.protocol === 'preset' ? 'preset' : 'reference',
      toneFormat: parsed.toneFormat === 'inline' ? 'inline' : 'instructions',
    };
  } catch {
    return DEFAULT_SPEECH_SETTINGS;
  }
}

export async function synthesizeDigitalHumanSpeech(text: string, settings: SpeechSettings, credential: { apiKey: string; baseUrl: string },
  tone: string, reference: { audio: Blob; text: string } | undefined, signal?: AbortSignal): Promise<Blob> {
  const access = settings.usePluginCredential ? credential : settings;
  const source = settings.protocol === 'reference' && reference
    ? { references: [{ text: reference.text, audio: await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(reference.audio);
    }) }] }
    : { voice: settings.voice.trim() };
  const response = await fetch('/api/nova/proxy/audio/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      baseUrl: access.baseUrl, apiKey: access.apiKey,
      requestBody: {
        model: settings.model.trim(),
        ...source,
        input: tone && settings.toneFormat === 'inline' ? `${tone}<|endofprompt|>${text}` : text,
        ...(tone && settings.toneFormat === 'instructions' ? { instructions: tone } : {}),
        response_format: 'mp3',
      },
    }),
    signal,
  });
  if (!response.ok || /json|text\/plain/i.test(response.headers.get('content-type') ?? '')) {
    const raw = await response.text();
    const data = await new Response(raw).json().catch(() => ({}));
    const detail = typeof data.error === 'string' ? data.error : data.error?.message || data.message;
    throw new Error(detail || raw.slice(0, 300) || digitalHumanText(`配音失败（HTTP ${response.status}）`, `Speech synthesis failed (HTTP ${response.status})`));
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error(digitalHumanText('语音服务返回空音频。', 'The speech service returned an empty audio file.'));
  return blob;
}

export async function prepareSpeechClip(blob: Blob, name: string, reference: boolean, maxSeconds = MAX_SPEECH_SECONDS): Promise<SpeechClip> {
  if (blob.size > 15 * 1024 * 1024) throw new Error(digitalHumanText('音频不能超过 15 MB。', 'Audio cannot exceed 15 MB.'));
  const rate = 24000;
  const context = new OfflineAudioContext(1, 1, rate);
  const decoded = await context.decodeAudioData(await blob.arrayBuffer()).catch(() => {
    throw new Error(digitalHumanText('无法解码音频，请选择可播放的 MP3、WAV 或 M4A。', 'Unable to decode audio. Choose a playable MP3, WAV or M4A.'));
  });
  if (reference && (decoded.duration < 3 || decoded.duration >= 30)) throw new Error(digitalHumanText('声音样本需 3 秒以上、不满 30 秒。', 'Voice samples must be at least 3 and under 30 seconds.'));
  if (!reference && decoded.duration > maxSeconds + 0.05) throw new Error(digitalHumanText(`口播不能超过 ${maxSeconds} 秒。`, `Speech cannot exceed ${maxSeconds} seconds.`));
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index));
  const peaks = Array<number>(64).fill(0);
  const samples = new Float32Array(decoded.length);
  let strongest = channels[0];
  let maxEnergy = 0;
  for (const channel of channels) {
    let energy = 0;
    for (let index = 0; index < channel.length; index++) {
      samples[index] += channel[index] / channels.length;
      energy += channel[index] ** 2;
    }
    if (energy > maxEnergy) {
      maxEnergy = energy;
      strongest = channel;
    }
  }
  const mono = channels.length > 1 && samples.reduce((sum, value) => sum + value ** 2, 0) < maxEnergy * 0.01 ? strongest : samples;
  const pcm = new DataView(new ArrayBuffer(44 + decoded.length * 2));
  pcm.setUint32(0, 0x52494646);
  pcm.setUint32(4, pcm.byteLength - 8, true);
  pcm.setUint32(8, 0x57415645);
  pcm.setUint32(12, 0x666d7420);
  pcm.setUint32(16, 16, true);
  pcm.setUint16(20, 1, true);
  pcm.setUint16(22, 1, true);
  pcm.setUint32(24, rate, true);
  pcm.setUint32(28, rate * 2, true);
  pcm.setUint16(32, 2, true);
  pcm.setUint16(34, 16, true);
  pcm.setUint32(36, 0x64617461);
  pcm.setUint32(40, decoded.length * 2, true);
  for (let index = 0; index < mono.length; index++) {
    const sample = Math.max(-1, Math.min(1, mono[index]));
    const bar = Math.floor(index * peaks.length / mono.length);
    peaks[bar] = Math.max(peaks[bar], Math.abs(sample));
    pcm.setInt16(44 + index * 2, sample * 32767, true);
  }
  const peak = Math.max(...peaks);
  if (!peak) throw new Error(digitalHumanText('音频没有采集到可用声音。', 'The audio contains no audible speech.'));
  return {
    file: new File([pcm.buffer], `${name.replace(/\.[^.]+$/, '') || 'speech'}.wav`, { type: 'audio/wav' }),
    duration: decoded.duration,
    peaks: peaks.map(value => value / peak),
  };
}

export function configuredDigitalHumanTextModel() {
  return (['promptOptimize', 'agent'] as const).map(task => ({ task, model: getDefaultConfiguredTextModel(task) }))
    .find(item => item.model?.apiKey && item.model.baseUrl && item.model.modelId);
}

export async function generateDigitalHumanScript(input: { style: DigitalHumanStyle; brief: string; script: string; duration: number; locale: Locale; signal?: AbortSignal }): Promise<string> {
  const configured = configuredDigitalHumanTextModel();
  if (!configured?.model) throw new Error(digitalHumanText('请先配置文本模型。', 'Configure a text model first.', input.locale));
  const { protocol, modelId, baseUrl, apiKey, reasoningEfforts } = configured.model;
  const line = (zh: string, en: string) => digitalHumanText(zh, en, input.locale);
  const prompt = [
    line('你是短视频口播文案策划。只输出可朗读的中文正文，不要标题、分镜或 Markdown。', 'Write a short English video script. Output only the spoken words without headings, scene notes or Markdown.'),
    line(`风格：${STYLE_TONE[input.style][0]}。`, `Tone: ${STYLE_TONE[input.style][1]}.`),
    line(`目标时长约 ${input.duration} 秒，控制在 ${Math.max(20, Math.round(input.duration * 4))} 个汉字左右。`, `Target duration: ${input.duration} seconds, roughly ${Math.max(12, Math.round(input.duration * 2.4))} words.`),
    line(`主题：${input.brief}`, `Topic: ${input.brief}`),
    line(`现有文案：${input.script}`, `Current draft: ${input.script}`),
    line('短句、口语化，开头抓人，聚焦一个核心点。', 'Use short natural sentences, an engaging opening, and one clear central point.'),
  ].join('\n');
  const response = await fetch('/api/nova/proxy/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      protocol, model: modelId, baseUrl, apiKey, stream: false,
      requestBody: buildSimpleProxyTextRequestBody(protocol, modelId, [{ type: 'text', text: prompt }], {
        reasoningEffort: resolveTaskReasoningEffort(configured.task, protocol, modelId, reasoningEfforts),
        reasoningEfforts,
      }),
    }),
    signal: input.signal,
  });
  const data = await response.json();
  if (!response.ok) {
    const detail = typeof data.error === 'string' ? data.error : data.error?.message || data.message;
    throw new Error(detail || line(`口播生成失败（HTTP ${response.status}）`, `Script generation failed (HTTP ${response.status})`));
  }
  const text = extractTextOutput(protocol, data).trim().replace(/^```(?:text|markdown)?\s*/i, '')
    .replace(/\s*```$/i, '').replace(/^(口播文案|文案|正文|script)[:：]\s*/i, '').trim();
  if (!text) throw new Error(line('模型没有返回可用口播。', 'The model returned an empty script.'));
  return text;
}
