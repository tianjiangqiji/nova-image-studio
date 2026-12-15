'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlertCircle,
  Clock3,
  Download,
  Images,
  ImagePlus,
  Loader2,
  Mic,
  Plus,
  RotateCw,
  Sparkles,
  UserRound,
  Wand2,
  X,
} from 'lucide-react';
import { AgentAssetPickerDialog } from '@/components/agent/AgentAssetPickerDialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { getAssetBlob, getAssetFileExtension, touchAsset, type ImageAsset } from '@/lib/asset-store';
import { getPluginCredential, getCredentialVersion, loadPluginRegistry, subscribePluginCredentials } from '@/lib/plugin-registry-client';
import {
  allFacetOptions,
  availableFacetValues,
  coerceFacets,
  defaultFacets,
  findFacetOption,
  resolveModel,
  type FacetValues,
  type InstalledPlugin,
} from '@/lib/plugin-schema';
import {
  getPluginJobsServerSnapshot,
  getPluginJobsSnapshot,
  isActivePluginJob,
  primaryAsset,
  subscribePluginJobs,
  updatePluginJob,
  type PluginJob,
} from '@/lib/plugin-job-store';
import { ackPluginTask, getPluginTask } from '@/lib/plugin-task-client';
import { startPluginJob, type PendingMedia } from '@/lib/plugin-upload-runner';
import {
  DIGITAL_HUMAN_SECONDS,
  DIGITAL_HUMAN_TEMPLATES,
  buildDigitalHumanPrompt,
  fitDigitalHumanDuration,
  generateDigitalHumanScript,
  getAudioDuration,
  synthesizeDigitalHumanSpeech,
  type DigitalHumanStyle,
  type DigitalHumanVoice,
} from '@/lib/digital-human-client';

interface DigitalHumanWorkspaceProps {
  onConfigureCredential: () => void;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

interface Portrait {
  id: string;
  file: File;
  url: string;
}

const VOICES: Array<{ value: DigitalHumanVoice; label: string; hint: string }> = [
  { value: 'nova', label: '亲和女声', hint: '适合带货、日常分享' },
  { value: 'onyx', label: '稳重男声', hint: '适合品牌、知识讲解' },
  { value: 'shimmer', label: '明亮女声', hint: '适合门店、活动口播' },
];

const MAX_PORTRAIT_COUNT = 4;
const MAX_PORTRAIT_BYTES = 20 * 1024 * 1024;

export function DigitalHumanWorkspace({ onConfigureCredential, showToast }: DigitalHumanWorkspaceProps) {
  const credentialVersion = useSyncExternalStore(subscribePluginCredentials, getCredentialVersion, () => 0);
  const jobs = useSyncExternalStore(subscribePluginJobs, getPluginJobsSnapshot, getPluginJobsServerSnapshot);
  const [plugin, setPlugin] = useState<InstalledPlugin | null>(null);
  const [pluginLoaded, setPluginLoaded] = useState(false);
  const [portraits, setPortraits] = useState<Portrait[]>([]);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [script, setScript] = useState(DIGITAL_HUMAN_TEMPLATES[0].text);
  const [brief, setBrief] = useState('');
  const [style, setStyle] = useState<DigitalHumanStyle>('sales');
  const [voice, setVoice] = useState<DigitalHumanVoice>('nova');
  const [duration, setDuration] = useState<number>(15);
  const [facets, setFacets] = useState<FacetValues>({});
  const [busy, setBusy] = useState(false);
  const [writingScript, setWritingScript] = useState(false);
  const [briefPromptOpen, setBriefPromptOpen] = useState(false);
  const [briefDraft, setBriefDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const portraitUrlsRef = useRef<Set<string>>(new Set());
  const speechAbortRef = useRef<AbortController | null>(null);
  const scriptAbortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const credential = useMemo(
    () => (plugin ? getPluginCredential(plugin) : { apiKey: '', baseUrl: '' }),
    // credentialVersion 只负责在设置里保存密钥后触发重算
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plugin, credentialVersion],
  );

  const currentJob = useMemo(
    () => (jobId ? jobs.find(job => job.id === jobId) ?? null : null),
    [jobId, jobs],
  );

  const schema = plugin?.uiSchema;
  const tierFacet = schema?.modelSelector.facets[0];
  const resolutionFacet = schema?.modelSelector.facets.find(facet => facet.key === 'resolution')
    ?? schema?.modelSelector.facets[1];
  const tierOptions = schema && tierFacet ? allFacetOptions(schema, tierFacet.key) : [];
  const resolutionOptions = schema && resolutionFacet
    ? availableFacetValues(schema, resolutionFacet.key, facets)
    : [];
  const selectedTier = schema && tierFacet
    ? findFacetOption(schema, tierFacet.key, facets[tierFacet.key])
    : undefined;
  const selectedResolution = resolutionFacet ? String(facets[resolutionFacet.key] ?? '') : '';
  const modelId = schema ? resolveModel(schema, facets) ?? '' : '';
  const modelLabel = selectedTier?.fullLabel ?? selectedTier?.label ?? modelId;

  useEffect(() => {
    let cancelled = false;
    void loadPluginRegistry().then(snapshot => {
      if (cancelled) return;
      const loaded = snapshot.plugins.find(item => item.id === 'yaoxing') ?? null;
      setPlugin(loaded);
      const loadedSchema = loaded?.uiSchema;
      if (loadedSchema) {
        const defaults = defaultFacets(loadedSchema);
        const resFacet = loadedSchema.modelSelector.facets.find(facet => facet.key === 'resolution')
          ?? loadedSchema.modelSelector.facets[1];
        if (resFacet) {
          const available = availableFacetValues(loadedSchema, resFacet.key, defaults);
          if (available.some(value => String(value) === '720P')) defaults[resFacet.key] = '720P';
        }
        setFacets(coerceFacets(loadedSchema, defaults));
      }
      setPluginLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => () => {
    portraitUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    portraitUrlsRef.current.clear();
    speechAbortRef.current?.abort();
    scriptAbortRef.current?.abort();
  }, []);

  const addPortraitFiles = useCallback((files: File[]) => {
    setError(null);
    const incoming = files;
    if (incoming.length === 0) return;
    const accepted: Portrait[] = [];
    for (const file of incoming) {
      if (portraits.length + accepted.length >= MAX_PORTRAIT_COUNT) {
        setError(`最多上传 ${MAX_PORTRAIT_COUNT} 张形象照片。`);
        break;
      }
      if (!file.type.startsWith('image/')) {
        setError('请上传 JPG / PNG / WebP 格式的人物照片。');
        continue;
      }
      if (file.size > MAX_PORTRAIT_BYTES) {
        setError('单张照片不能超过 20MB，请换一张更小的图片。');
        continue;
      }
      const url = URL.createObjectURL(file);
      portraitUrlsRef.current.add(url);
      accepted.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        url,
      });
    }
    if (accepted.length > 0) {
      setPortraits(prev => [...prev, ...accepted].slice(0, MAX_PORTRAIT_COUNT));
    }
  }, [portraits.length]);

  const selectPortraits = useCallback((files: FileList | null) => {
    addPortraitFiles(Array.from(files ?? []));
  }, [addPortraitFiles]);

  const importPortraitsFromAssets = useCallback(async (assets: ImageAsset[]) => {
    const files: File[] = [];
    for (const asset of assets) {
      const blob = await getAssetBlob(asset.id);
      if (!blob) {
        setError(`素材「${asset.name}」读取失败，请换一张。`);
        continue;
      }
      const mimeType = asset.mimeType || blob.type || 'image/png';
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        setError(`素材「${asset.name}」不是 JPG / PNG / WebP，请换一张。`);
        continue;
      }
      const hasExtension = /\.[a-z0-9]{2,5}$/i.test(asset.name);
      const fileName = hasExtension ? asset.name : `${asset.name}.${getAssetFileExtension(mimeType)}`;
      files.push(new File([blob], fileName, { type: mimeType }));
      void touchAsset(asset.id);
    }
    addPortraitFiles(files);
  }, [addPortraitFiles]);

  const removePortrait = useCallback((id: string) => {
    setPortraits(prev => {
      const target = prev.find(item => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.url);
        portraitUrlsRef.current.delete(target.url);
      }
      return prev.filter(item => item.id !== id);
    });
  }, []);

  const chooseModel = useCallback((next: string) => {
    if (!schema || !tierFacet) return;
    setFacets(previous => coerceFacets(schema, { ...previous, [tierFacet.key]: next }));
  }, [schema, tierFacet]);

  const chooseResolution = useCallback((next: string) => {
    if (!schema || !resolutionFacet) return;
    setFacets(previous => coerceFacets(schema, { ...previous, [resolutionFacet.key]: next }));
  }, [schema, resolutionFacet]);

  const handleWriteScript = useCallback(async (overrideBrief?: string) => {
    const topic = (overrideBrief ?? brief).trim();
    setError(null);
    if (!credential.apiKey) {
      onConfigureCredential();
      return;
    }
    if (!modelId) {
      setError('当前模型组合不可用，请重新选择模型。');
      return;
    }
    if (!topic) {
      setBriefDraft('');
      setBriefPromptOpen(true);
      return;
    }
    setWritingScript(true);
    const controller = new AbortController();
    scriptAbortRef.current = controller;
    try {
      const next = await generateDigitalHumanScript({
        apiKey: credential.apiKey,
        baseUrl: credential.baseUrl,
        style,
        brief: topic,
        currentScript: script,
        duration,
        signal: controller.signal,
      });
      setScript(next);
      showToast?.('口播已生成，可以直接微调后开拍。', 'success');
    } catch (cause) {
      if (controller.signal.aborted) return;
      const message = cause instanceof Error ? cause.message : '口播生成失败，请稍后重试。';
      setError(message);
      showToast?.(message, 'error');
    } finally {
      if (scriptAbortRef.current === controller) scriptAbortRef.current = null;
      setWritingScript(false);
    }
  }, [brief, credential.apiKey, credential.baseUrl, duration, onConfigureCredential, script, showToast, style]);

  const submitBrief = useCallback(() => {
    const topic = briefDraft.trim();
    if (!topic) return;
    setBrief(topic);
    setBriefPromptOpen(false);
    void handleWriteScript(topic);
  }, [briefDraft, handleWriteScript]);

  const handleGenerate = useCallback(async () => {
    setError(null);
    if (!plugin) {
      setError('还没有读取到 Nova Space 插件，请刷新后重试。');
      return;
    }
    if (!credential.apiKey) {
      onConfigureCredential();
      return;
    }
    if (portraits.length === 0) {
      setError('先上传至少一张正面人物照，全身或半身都可以。');
      return;
    }
    const text = script.trim();
    if (text.length < 6) {
      setError('口播文案太短了，至少写一句话。');
      return;
    }

    setBusy(true);
    setJobId(null);
    const controller = new AbortController();
    speechAbortRef.current = controller;
    try {
      const audioBlob = await synthesizeDigitalHumanSpeech(text, {
        apiKey: credential.apiKey,
        baseUrl: credential.baseUrl,
        voice,
        signal: controller.signal,
      });
      const audioSeconds = await getAudioDuration(audioBlob).catch(() => 0);
      // 视频秒数以配音实际长度为准，避免口播被截断或画面长时间空等。
      const seconds = audioSeconds > 0 ? fitDigitalHumanDuration(audioSeconds, 0) : duration;
      if (seconds !== duration) {
        setDuration(seconds);
        showToast?.(`配音 ${audioSeconds.toFixed(1)} 秒，视频时长已自动对齐为 ${seconds} 秒。`, 'info');
      }

      const audioType = audioBlob.type || 'audio/mpeg';
      const audioExtension = audioType.includes('wav') ? 'wav' : audioType.includes('ogg') ? 'ogg' : 'mp3';
      const audioFile = new File([audioBlob], `digital-human-voice-${Date.now()}.${audioExtension}`, { type: audioType });
      const seed = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const jobFacets = { ...facets };
      const items: PendingMedia[] = [
        ...portraits.map((portrait, index) => ({
          id: `dh_image_${seed}_${index}`,
          slot: 'multiImage',
          kind: 'images' as const,
          file: portrait.file,
          previewUrl: portrait.url,
        })),
        {
          id: `dh_audio_${seed}`,
          slot: 'multiAudio',
          kind: 'audios' as const,
          file: audioFile,
          previewUrl: '',
        },
      ];
      const prompt = buildDigitalHumanPrompt(style);
      const fields = {
        mode: 'multi-reference',
        aspectRatio: '9:16',
        seconds,
        prompt,
      };
      const job: PluginJob = {
        id: `plugin_${seed}`,
        status: 'uploading',
        pluginId: plugin.id,
        pluginName: plugin.name,
        pluginVersion: plugin.version,
        model: modelId,
        modelLabel: `数字人 · ${modelLabel}`,
        prompt,
        facets: jobFacets,
        fields,
        paramSummary: [
          { label: '场景', value: '数字人口播' },
          { label: '模型', value: modelLabel },
          { label: '画幅', value: selectedResolution ? `9:16 · ${selectedResolution}` : '9:16' },
          { label: '时长', value: `${seconds} 秒` },
          { label: '音色', value: VOICES.find(item => item.value === voice)?.label ?? voice },
        ],
        estimatedCost: null,
        currency: 'CNY',
        createdAt: new Date().toISOString(),
      };
      startPluginJob({
        job,
        items,
        buildPayload: () => ({
          pluginId: plugin.id,
          apiKey: credential.apiKey,
          baseUrl: credential.baseUrl,
          model: modelId,
          facets: jobFacets,
          fields,
        }),
      });
      setJobId(job.id);
      showToast?.('正在生成数字人视频，通常需要 1–3 分钟。', 'success');
    } catch (cause) {
      if (controller.signal.aborted) return;
      const message = cause instanceof Error ? cause.message : '生成失败，请稍后重试。';
      setError(message);
      showToast?.(message, 'error');
    } finally {
      if (speechAbortRef.current === controller) speechAbortRef.current = null;
      setBusy(false);
    }
  }, [credential.apiKey, credential.baseUrl, duration, facets, modelId, modelLabel, onConfigureCredential, plugin, portraits, script, selectedResolution, showToast, style, voice]);

  useEffect(() => {
    const taskJob = currentJob;
    const taskId = taskJob?.serverTaskId;
    if (!taskJob || !taskId || !isActivePluginJob(taskJob)) return;
    let cancelled = false;
    let running = false;
    const tick = async () => {
      if (cancelled || running) return;
      running = true;
      try {
        const response = await getPluginTask(taskId);
        if (cancelled) return;
        if (response.status === 'completed') {
          updatePluginJob(taskJob.id, {
            status: 'completed',
            assets: response.result?.assets?.length ? response.result.assets : taskJob.assets,
            completedAt: new Date().toISOString(),
            progress: 100,
            upstreamStatus: 'completed',
          });
          void ackPluginTask(taskId);
        } else if (response.status === 'failed' || response.status === 'expired') {
          updatePluginJob(taskJob.id, {
            status: 'failed',
            error: response.error || '视频生成失败，请重试。',
            completedAt: new Date().toISOString(),
          });
        } else {
          const nextStatus = response.status === 'queued' || response.status === '排队中' ? 'queued' : 'processing';
          updatePluginJob(taskJob.id, {
            status: nextStatus,
            progress: typeof response.progress === 'number' ? response.progress : undefined,
            upstreamStatus: response.upstreamStatus,
          });
        }
      } catch (cause) {
        console.warn('[DigitalHumanWorkspace] 轮询任务失败', cause);
      } finally {
        running = false;
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [currentJob?.id, currentJob?.serverTaskId, currentJob?.status]);

  const asset = currentJob ? primaryAsset(currentJob) : undefined;
  const generating = busy || Boolean(currentJob && isActivePluginJob(currentJob));
  const statusText = currentJob?.status === 'uploading'
    ? '正在上传形象与配音…'
    : currentJob?.upstreamStatus === 'queued' || currentJob?.status === 'queued'
      ? '正在排队…'
      : '正在生成…';
  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[1240px] flex-col gap-4 overflow-y-auto px-1 pb-4 lg:overflow-hidden">
      <header className="flex shrink-0 items-center justify-between gap-3">
        <h1 className="text-xl font-bold tracking-tight">数字人</h1>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span className="rounded-full border border-border px-2.5 py-1">9:16 竖屏</span>
          <span className="rounded-full border border-border px-2.5 py-1">
            {modelLabel}{selectedResolution ? ` · ${selectedResolution}` : ''}
          </span>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.62fr)]">
        <section className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-border px-5 py-3">
            {tierFacet && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground">模型</span>
                <Select
                  ariaLabel="选择数字人视频模型"
                  value={String(facets[tierFacet.key] ?? '')}
                  onValueChange={chooseModel}
                  disabled={generating}
                  className="h-8 w-[190px] rounded-lg border-border/70 bg-muted/30 px-3 text-xs hover:bg-muted/50"
                  contentClassName="min-w-[230px]"
                  options={tierOptions.map(option => ({
                    value: String(option.value),
                    label: option.fullLabel ?? option.label,
                  }))}
                />
              </div>
            )}
            {resolutionFacet && resolutionOptions.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground">清晰度</span>
                <Select
                  ariaLabel="选择数字人视频清晰度"
                  value={selectedResolution}
                  onValueChange={chooseResolution}
                  disabled={generating}
                  className="h-8 w-[104px] rounded-lg border-border/70 bg-muted/30 px-3 text-xs hover:bg-muted/50"
                  contentClassName="min-w-[120px]"
                  options={resolutionOptions.map(option => {
                    const declared = findFacetOption(schema!, resolutionFacet.key, option);
                    return { value: String(option), label: declared?.label ?? String(option) };
                  })}
                />
              </div>
            )}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            <div>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">01</span>
                  <p className="text-sm font-semibold">形象</p>
                </div>
                <div className="flex items-center gap-2">
                  {portraits.length < MAX_PORTRAIT_COUNT && (
                    <button
                      type="button"
                      onClick={() => setAssetPickerOpen(true)}
                      className="inline-flex h-6 items-center gap-1 rounded-full border border-border px-2 text-[11px] text-muted-foreground transition-colors hover:border-[var(--nova-accent)]/50 hover:text-foreground"
                    >
                      <Images className="size-3" />
                      从素材导入
                    </button>
                  )}
                  <span className="text-[11px] tabular-nums text-muted-foreground">{portraits.length}/{MAX_PORTRAIT_COUNT}</span>
                </div>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={event => {
                  selectPortraits(event.target.files);
                  event.target.value = '';
                }}
              />
              <div className="flex flex-wrap gap-2">
                {portraits.map((portrait, index) => (
                  <div key={portrait.id} className="group relative size-[72px] overflow-hidden rounded-xl border border-border bg-background">
                    <img src={portrait.url} alt={`数字人形象 ${index + 1}`} className="size-full object-cover" />
                    {index === 0 && (
                      <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[9px] leading-none text-white">
                        主图
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => removePortrait(portrait.id)}
                      aria-label={`移除形象 ${index + 1}`}
                      className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))}
                {portraits.length < MAX_PORTRAIT_COUNT && (
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="flex size-[72px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border text-muted-foreground transition-colors hover:border-[var(--nova-accent)]/50 hover:text-foreground"
                  >
                    <Plus className="size-4" />
                    <span className="text-[10px]">添加</span>
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
                正面或半身，光线均匀；JPG / PNG / WebP，单张最大 20MB。第一张作为主形象，最多 {MAX_PORTRAIT_COUNT} 张。
              </p>
            </div>

            <div className="h-px bg-border/70" />

            <div>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">02</span>
                  <p className="text-sm font-semibold">口播文案</p>
                </div>
                <span className="text-[11px] tabular-nums text-muted-foreground">{script.length}/500</span>
              </div>

              <div className="mb-2 flex items-center gap-2 rounded-lg border border-border bg-background/40 py-1 pl-3 pr-1 transition-colors focus-within:border-[var(--nova-accent)]/40">
                <Wand2 className="size-3.5 shrink-0 text-muted-foreground" />
                <input
                  value={brief}
                  onChange={event => setBrief(event.target.value.slice(0, 120))}
                  placeholder="输入产品 / 主题，让 Agent 写一段口播…"
                  className="h-8 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground/60"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={writingScript || generating}
                  onClick={() => void handleWriteScript()}
                  className="h-7 shrink-0 gap-1.5 rounded-md px-2 text-xs"
                >
                  {writingScript ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                  AI 写口播
                </Button>
              </div>

              <div className="mb-3 flex flex-wrap gap-1.5">
                {DIGITAL_HUMAN_TEMPLATES.map(template => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => {
                      setStyle(template.id);
                      setScript(template.text);
                    }}
                    className={cn(
                      'rounded-lg border px-2.5 py-1.5 text-xs transition-colors',
                      style === template.id
                        ? 'border-[var(--nova-accent)]/40 bg-[var(--nova-accent)]/10 font-medium text-[var(--nova-accent)]'
                        : 'border-border text-muted-foreground hover:border-foreground/20 hover:text-foreground',
                    )}
                  >
                    {template.label}
                  </button>
                ))}
              </div>
              <textarea
                value={script}
                onChange={event => setScript(event.target.value.slice(0, 500))}
                placeholder="把【产品】【卖点】替换成你的内容，也可以直接写自己的口播稿。"
                className="nova-field min-h-[104px] w-full resize-none px-3.5 py-2.5 text-sm leading-6"
              />
              <p className="mt-2 text-[11px] text-muted-foreground">15 秒大约 50–70 个字；生成时按配音实际长度自动对齐视频秒数。</p>
            </div>

            <div className="h-px bg-border/70" />

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center gap-2">
                  <Mic className="size-3.5 text-muted-foreground" />
                  <p className="text-xs font-medium">声音</p>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {VOICES.map(item => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setVoice(item.value)}
                      title={item.hint}
                      className={cn(
                        'rounded-lg border px-2 py-2 text-xs transition-colors',
                        voice === item.value
                          ? 'border-[var(--nova-accent)]/40 bg-[var(--nova-accent)]/10 font-medium'
                          : 'border-border text-muted-foreground hover:border-foreground/20',
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-2 flex items-center gap-2">
                  <Clock3 className="size-3.5 text-muted-foreground" />
                  <p className="text-xs font-medium">时长</p>
                </div>
                <select
                  value={duration}
                  onChange={event => setDuration(Number(event.target.value))}
                  className="nova-field h-9 w-full px-2 text-xs"
                >
                  {DIGITAL_HUMAN_SECONDS.map(value => (
                    <option key={value} value={value}>{value} 秒</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="shrink-0 border-t border-border p-4 sm:px-6">
            {error && (
              <p role="alert" className="mb-3 flex items-start gap-2 rounded-lg bg-destructive/5 px-3 py-2 text-xs leading-5 text-destructive">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                {error}
              </p>
            )}
            <div className="flex items-center gap-3">
              <Button
                type="button"
                onClick={() => {
                  if (!pluginLoaded) return;
                  if (!credential.apiKey) {
                    onConfigureCredential();
                    return;
                  }
                  void handleGenerate();
                }}
                disabled={busy || generating || !pluginLoaded}
                className="h-11 flex-1 gap-2 rounded-xl text-sm font-semibold"
              >
                {!pluginLoaded ? (
                  <><Loader2 className="size-4 animate-spin" />读取配置…</>
                ) : !credential.apiKey ? (
                  <><Sparkles className="size-4" />配置密钥后开始</>
                ) : generating ? (
                  <><Loader2 className="size-4 animate-spin" />正在生成…</>
                ) : (
                  <><Sparkles className="size-4" />生成视频</>
                )}
              </Button>
              <span className="shrink-0 text-[11px] text-muted-foreground">1–3 分钟</span>
            </div>
          </div>
        </section>

        <aside className="flex min-h-[420px] flex-col rounded-2xl border border-border bg-[#0b0b0d] p-3">
          <div className="flex shrink-0 items-center justify-between px-1 pb-2 text-[11px] text-white/45">
            <span>预览</span>
            <span>9:16</span>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl bg-[#08080a] p-3">
            <div className="relative flex aspect-[9/16] h-full max-h-[560px] w-auto max-w-full flex-col overflow-hidden rounded-lg bg-black ring-1 ring-white/10">
              {currentJob?.status === 'completed' && asset?.url ? (
                <video
                  src={asset.url}
                  poster={asset.posterUrl}
                  controls
                  playsInline
                  className="size-full object-contain"
                />
              ) : currentJob?.status === 'failed' ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                  <AlertCircle className="size-6 text-red-400" />
                  <p className="text-sm font-medium text-white/85">这次没有生成成功</p>
                  <p className="max-w-[260px] text-xs leading-5 text-white/45">{currentJob.error || '请重试一次。'}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-1 gap-2 border-white/15 bg-white/5 text-white hover:bg-white/10 hover:text-white"
                    onClick={() => void handleGenerate()}
                  >
                    <RotateCw className="size-3.5" />
                    重新生成
                  </Button>
                </div>
              ) : currentJob && isActivePluginJob(currentJob) ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6">
                  <Loader2 className="size-7 animate-spin text-white/70" />
                  <div className="text-center">
                    <p className="text-sm font-medium text-white/85">{statusText}</p>
                    <p className="mt-1 text-[11px] text-white/40">页面可以关掉，任务在后台继续</p>
                  </div>
                  <div className="h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-[var(--nova-accent)] transition-all"
                      style={{ width: `${Math.max(6, Math.min(100, currentJob.progress ?? 8))}%` }}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                  <span className="flex size-12 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/45">
                    <UserRound className="size-5" />
                  </span>
                  <p className="text-sm text-white/55">生成后在这里预览</p>
                  <p className="max-w-[240px] text-[11px] leading-5 text-white/30">
                    画面、口型、手势和配音会一起完成
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between px-1 pt-2 text-[11px] text-white/40">
            <span>
              {currentJob?.status === 'completed' ? '已生成' : currentJob?.status === 'failed' ? '生成失败' : currentJob ? statusText : '等待生成'}
            </span>
            {currentJob?.status === 'completed' && asset?.url && (
              <a
                href={asset.url}
                download
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-white/60 transition-colors hover:text-white"
              >
                <Download className="size-3.5" />
                下载
              </a>
            )}
          </div>
        </aside>
        <Dialog open={briefPromptOpen} onOpenChange={setBriefPromptOpen}>
          <DialogContent className="nova-panel sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Sparkles className="size-4 text-[var(--nova-accent)]" />
                先给 AI 一个范围
              </DialogTitle>
              <DialogDescription className="text-xs leading-5">
                写清产品、受众和想突出的卖点，AI 会按当前风格和时长生成一段口播。
              </DialogDescription>
            </DialogHeader>
            <textarea
              value={briefDraft}
              autoFocus
              maxLength={200}
              onChange={event => setBriefDraft(event.target.value)}
              onKeyDown={event => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  submitBrief();
                }
              }}
              placeholder="例如：15 秒带货口播，产品是便携咖啡机，突出小巧、出杯快、清洗方便。"
              className="nova-field min-h-[104px] w-full resize-none px-3.5 py-2.5 text-sm leading-6"
            />
            <DialogFooter className="gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setBriefPromptOpen(false)}>
                取消
              </Button>
              <Button type="button" size="sm" disabled={!briefDraft.trim()} onClick={submitBrief}>
                <Sparkles className="size-3.5" />
                生成口播
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <AgentAssetPickerDialog
          open={assetPickerOpen}
          maxSelected={MAX_PORTRAIT_COUNT - portraits.length}
          onOpenChange={setAssetPickerOpen}
          onConfirm={assets => void importPortraitsFromAssets(assets)}
        />
      </div>
    </div>
  );
}
