'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import type { NovaAgentUsage } from '@/lib/nova-agent-protocol';
import { createDrawMessage, runDrawAgentTurn, type DrawAgentEvent } from '@/lib/draw-agent/agent-loop';
import { liveSvgFromArgs } from '@/lib/draw-agent/svg-doc';
import { createEmptyArtifact } from '@/lib/draw-agent/blank';
import { applyPixelOps, extractCompletePixelOps, PIXEL_MIN_SIZE } from '@/lib/draw-agent/pixel-canvas';
import {
  DEFAULT_PIXEL_SIZE,
  DEFAULT_SVG_CANVAS,
  type DrawArtifact,
  type DrawChatMessage,
  type DrawMode,
  type DrawMotion,
  type DrawStopReason,
  type PixelDocument,
} from '@/lib/draw-agent/types';
import {
  getCompleteTextModels,
  getDefaultTextModel,
  loadRegistry,
  type TextModelConfig,
} from '@/lib/nova-models';
import { loadJsonFromStorage, saveJsonToStorage } from '@/lib/settings-storage';
import { useModelRegistrySync } from '@/hooks/use-model-registry-sync';

export const DRAW_AGENT_SETTINGS_KEY = 'nova-draw-agent-settings';
/** 和 web-agent 一致的上下文窗口估计，用于展示占比。 */
export const DRAW_CONTEXT_WINDOW_TOKENS = 200_000;

export interface DrawAgentSettings {
  mode: DrawMode;
  motion: DrawMotion;
  modelId: string;
  svgWidth: number;
  svgHeight: number;
  pixelSize: number;
}

export interface DrawLiveState {
  phase: string;
  text: string;
  reasoning: string;
}

export interface DrawAskState {
  question: string;
  options: string[];
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeDrawSettings(raw?: Partial<DrawAgentSettings> | null): DrawAgentSettings {
  return {
    mode: raw?.mode === 'pixel' ? 'pixel' : 'svg',
    motion: raw?.motion === 'animated' ? 'animated' : 'static',
    modelId: typeof raw?.modelId === 'string' ? raw.modelId : '',
    svgWidth: clampNumber(raw?.svgWidth, 64, 2048, DEFAULT_SVG_CANVAS.width),
    svgHeight: clampNumber(raw?.svgHeight, 64, 2048, DEFAULT_SVG_CANVAS.height),
    pixelSize: clampNumber(raw?.pixelSize, PIXEL_MIN_SIZE, 256, DEFAULT_PIXEL_SIZE),
  };
}

export function artifactForSettings(settings: DrawAgentSettings): DrawArtifact {
  const canvas = settings.mode === 'pixel'
    ? { width: settings.pixelSize, height: settings.pixelSize }
    : { width: settings.svgWidth, height: settings.svgHeight };
  return createEmptyArtifact(settings.mode, settings.motion, canvas);
}

export function useDrawAgent() {
  const registryTick = useModelRegistrySync();
  const [settings, setSettings] = useState<DrawAgentSettings>(() =>
    normalizeDrawSettings(loadJsonFromStorage<DrawAgentSettings>(DRAW_AGENT_SETTINGS_KEY)),
  );
  const settingsRef = useRef(settings);
  const [artifact, setArtifact] = useState<DrawArtifact>(() => artifactForSettings(settings));
  const artifactRef = useRef(artifact);
  const [messages, setMessages] = useState<DrawChatMessage[]>([]);
  const messagesRef = useRef<DrawChatMessage[]>([]);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const [live, setLive] = useState<DrawLiveState | null>(null);
  /** emit_svg 参数流式到达时的半成品 SVG，用来实时预览绘制过程 */
  const [liveSvg, setLiveSvg] = useState<string | null>(null);
  /** pixel_draw 参数里已经完整的 op 先画到预览上 */
  const [livePixel, setLivePixel] = useState<PixelDocument | null>(null);
  const [usage, setUsage] = useState<NovaAgentUsage | null>(null);
  const [usageTotals, setUsageTotals] = useState({ input: 0, output: 0 });
  const [ask, setAsk] = useState<DrawAskState | null>(null);
  const [finishMessage, setFinishMessage] = useState<string | null>(null);
  const [stopReason, setStopReason] = useState<DrawStopReason | null>(null);
  const [compactedCount, setCompactedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // registryTick 只用来在某次注册表变更后触发重算，loadRegistry 本身不接收参数
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const registry = useMemo(() => loadRegistry(), [registryTick]);
  const models = useMemo(() => getCompleteTextModels(registry), [registry]);
  const modelId = useMemo(() => {
    if (settings.modelId && models.some((item) => item.id === settings.modelId)) return settings.modelId;
    const preferred = getDefaultTextModel(registry, 'agent');
    if (preferred && models.some((item) => item.id === preferred.id)) return preferred.id;
    return models[0]?.id ?? '';
  }, [models, registry, settings.modelId]);
  const model = useMemo<TextModelConfig | undefined>(
    () => models.find((item) => item.id === modelId),
    [modelId, models],
  );

  const appendMessage = useCallback((message: DrawChatMessage) => {
    const next = [...messagesRef.current, message];
    messagesRef.current = next;
    setMessages(next);
  }, []);

  const handleEvent = useCallback((event: DrawAgentEvent) => {
    switch (event.type) {
      case 'message':
        appendMessage(event.message);
        setLive({ phase: 'responding', text: '', reasoning: '' });
        break;
      case 'artifact':
        artifactRef.current = event.artifact;
        setArtifact(event.artifact);
        setLiveSvg(null);
        setLivePixel(null);
        break;
      case 'tool-args': {
        if (event.name === 'emit_svg' || event.name === 'edit_svg') {
          const preview = liveSvgFromArgs(event.argumentsJson);
          if (preview) setLiveSvg(preview);
          break;
        }
        if (event.name === 'pixel_draw') {
          const ops = extractCompletePixelOps(event.argumentsJson);
          if (!ops.length) break;
          try {
            setLivePixel(applyPixelOps(artifactRef.current.pixel, undefined, ops).doc);
          } catch {
            // op 参数还在半截状态，等下一次 delta 再说
          }
        }
        break;
      }
      case 'usage':
        setUsage(event.usage);
        setUsageTotals((prev) => ({
          input: prev.input + (event.usage.inputTokens || 0),
          output: prev.output + (event.usage.outputTokens || 0),
        }));
        break;
      case 'compaction': {
        // 把被折叠的早期消息换成一条摘要消息，保证下一轮请求带的是压缩后的历史
        const folded = event.messageCount;
        const kept = messagesRef.current.slice(folded);
        const next = [
          createDrawMessage('compaction', {
            compaction: { summary: event.summary, messageCount: folded },
          }),
          ...kept,
        ];
        messagesRef.current = next;
        setMessages(next);
        setCompactedCount((count) => count + folded);
        setLive({ phase: 'responding', text: '', reasoning: '' });
        break;
      }
      case 'ask':
        setAsk({ question: event.question, options: event.options });
        break;
      case 'finished':
        setFinishMessage(event.message);
        break;
      case 'error':
        setError(event.error);
        break;
      case 'phase':
        setLive((prev) => ({ phase: event.phase, text: prev?.text ?? '', reasoning: prev?.reasoning ?? '' }));
        break;
      case 'text':
        setLive((prev) => ({
          phase: prev?.phase ?? 'responding',
          text: (prev?.text ?? '') + event.delta,
          reasoning: prev?.reasoning ?? '',
        }));
        break;
      case 'reasoning':
        setLive((prev) => ({
          phase: prev?.phase ?? 'reasoning',
          text: prev?.text ?? '',
          reasoning: (prev?.reasoning ?? '') + event.delta,
        }));
        break;
      default:
        break;
    }
  }, [appendMessage]);

  const updateSettings = useCallback((patch: Partial<DrawAgentSettings>) => {
    const prev = settingsRef.current;
    const next = normalizeDrawSettings({ ...prev, ...patch });
    settingsRef.current = next;
    setSettings(next);
    saveJsonToStorage(DRAW_AGENT_SETTINGS_KEY, next);
    const canvasChanged = next.mode !== prev.mode
      || next.motion !== prev.motion
      || next.svgWidth !== prev.svgWidth
      || next.svgHeight !== prev.svgHeight
      || next.pixelSize !== prev.pixelSize;
    if (!canvasChanged) return;
    abortRef.current?.abort();
    const blank = artifactForSettings(next);
    artifactRef.current = blank;
    setArtifact(blank);
    messagesRef.current = [];
    setMessages([]);
    setUsage(null);
    setLive(null);
    setAsk(null);
    setFinishMessage(null);
    setStopReason(null);
    setCompactedCount(0);
    setError(null);
  }, []);

  const selectModel = useCallback((id: string) => {
    updateSettings({ modelId: id });
  }, [updateSettings]);

  const send = useCallback(async (raw: string): Promise<boolean> => {
    const text = raw.trim();
    const activeModel = model;
    if (!text || !activeModel || runningRef.current) return false;
    runningRef.current = true;
    setRunning(true);
    setError(null);
    setAsk(null);
    setFinishMessage(null);
    setStopReason(null);
    setLiveSvg(null);
    setLivePixel(null);
    setLive({ phase: 'created', text: '', reasoning: '' });
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await runDrawAgentTurn({
        model: activeModel,
        artifact: artifactRef.current,
        history: messagesRef.current,
        userText: text,
        signal: controller.signal,
        onEvent: handleEvent,
      });
      artifactRef.current = result.artifact;
      setArtifact(result.artifact);
      setStopReason(result.reason);
      if (result.reason === 'context-full') setError('CONTEXT_FULL');
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      runningRef.current = false;
      abortRef.current = null;
      setRunning(false);
      setLive(null);
      setLiveSvg(null);
      setLivePixel(null);
    }
    return true;
  }, [handleEvent, model]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    const blank = artifactForSettings(settingsRef.current);
    artifactRef.current = blank;
    setArtifact(blank);
    messagesRef.current = [];
    setMessages([]);
    setUsage(null);
    setUsageTotals({ input: 0, output: 0 });
    setLive(null);
    setLiveSvg(null);
    setLivePixel(null);
    setAsk(null);
    setFinishMessage(null);
    setStopReason(null);
    setCompactedCount(0);
    setError(null);
  }, []);

  const contextTokens = usage?.inputTokens ?? 0;

  return {
    settings,
    artifact,
    messages,
    running,
    live,
    liveSvg,
    livePixel,
    usage,
    usageTotals,
    contextTokens,
    contextRatio: Math.min(1, contextTokens / DRAW_CONTEXT_WINDOW_TOKENS),
    ask,
    finishMessage,
    stopReason,
    compactedCount,
    error,
    models,
    model,
    modelId,
    send,
    stop,
    reset,
    updateSettings,
    selectModel,
  };
}

export type DrawAgentController = ReturnType<typeof useDrawAgent>;
