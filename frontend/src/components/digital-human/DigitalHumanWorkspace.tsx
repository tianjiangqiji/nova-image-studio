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
  Video,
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
  const digitalHumanJobs = useMemo(
    () => jobs.filter(job => job.modelLabel?.startsWith('数字人 ·')).slice(0, 40),
    [jobs],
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
      setError('还没有读取到遥星创悦插件，请刷新后重试。');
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
  const estimatedSpeechSeconds = Math.max(1, Math.round(script.trim().length / 4.2));

  const versionsPanel = (
    <div className="flex min-h-0 flex-1 flex-col p-3">
      <div className="mb-2.5 flex items-center justify-between px-1">
        <p className="text-xs font-semibold">生成版本</p>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] tabular-nums text-muted-foreground">
          {digitalHumanJobs.length}
        </span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
          {digitalHumanJobs.length === 0 ? (
            <div className="grid place-items-center rounded-xl border border-dashed border-border/70 px-3 py-6 text-center">
              <Video className="mb-1.5 size-4 text-muted-foreground/60" />
              <p className="text-[11px] leading-5 text-muted-foreground">生成的成片版本会保存在这里，支持随时回放与下载</p>
            </div>
          ) : (
            digitalHumanJobs.map((job, index) => {
              const jobAsset = primaryAsset(job);
              const active = job.id === jobId;
              return (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => setJobId(job.id)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-xl border p-2 text-left transition-colors',
                    active ? 'border-primary/45 bg-primary/[0.08]' : 'border-border/60 bg-background/40 hover:border-foreground/20',
                  )}
                >
                  <div className="relative flex aspect-[9/16] h-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black">
                    {jobAsset?.posterUrl ? (
                      <img src={jobAsset.posterUrl} alt="" className="size-full object-cover" />
                    ) : jobAsset?.url ? (
                      <video src={jobAsset.url} muted preload="metadata" className="size-full object-cover" />
                    ) : (
                      <UserRound className="size-4 text-white/35" />
                    )}
                    <span className="absolute bottom-0.5 right-0.5 rounded bg-black/70 px-1 text-[8px] text-white/85">
                      V{digitalHumanJobs.length - index}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{job.fields?.seconds ? `${job.fields.seconds} 秒成片` : '数字人口播'}</p>
                    <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{job.modelLabel?.replace('数字人 · ', '')}</p>
                    <p
                      className={cn(
                        'mt-1 text-[10px]',
                        job.status === 'completed' ? 'text-emerald-400' : job.status === 'failed' ? 'text-destructive' : 'text-primary',
                      )}
                    >
                      {job.status === 'completed'
                        ? '已完成'
                        : job.status === 'failed'
                          ? '生成失败'
                          : isActivePluginJob(job)
                            ? `${Math.round(job.progress ?? 0)}% · 生成中`
                            : '等待处理'}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
  );

  return (
    <div className="@container mx-auto flex h-full min-h-0 w-full max-w-[1600px] flex-col gap-3 overflow-y-auto px-1 pb-4 @[860px]:overflow-hidden @[860px]:pb-2">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-border/70 bg-card/70 px-4 py-3 backdrop-blur-md">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-bold tracking-tight sm:text-lg">数字人演播室</h1>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">口型同步 · 9:16 竖屏</span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">形象、脚本、配音与成片一条流水线完成，按真实配音时长自动对齐。</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tierFacet && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground">模型</span>
              <Select
                ariaLabel="选择数字人视频模型"
                value={String(facets[tierFacet.key] ?? '')}
                onValueChange={chooseModel}
                disabled={generating}
                className="h-8 w-[160px] rounded-xl border-border/70 bg-background/60 px-2.5 text-xs hover:bg-muted/50 sm:w-[180px]"
                contentClassName="min-w-[220px]"
                options={tierOptions.map(option => ({
                  value: String(option.value),
                  label: option.fullLabel ?? option.label,
                }))}
              />
            </div>
          )}
          {resolutionFacet && resolutionOptions.length > 1 && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground">清晰度</span>
              <Select
                ariaLabel="选择数字人视频清晰度"
                value={selectedResolution}
                onValueChange={chooseResolution}
                disabled={generating}
                className="h-8 w-[92px] rounded-xl border-border/70 bg-background/60 px-2.5 text-xs hover:bg-muted/50"
                contentClassName="min-w-[116px]"
                options={resolutionOptions.map(option => {
                  const declared = findFacetOption(schema!, resolutionFacet.key, option);
                  return { value: String(option), label: declared?.label ?? String(option) };
                })}
              />
            </div>
          )}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 @[860px]:min-h-0 @[860px]:flex-1 @[860px]:grid-cols-[minmax(0,1.2fr)_minmax(310px,380px)] @[1180px]:grid-cols-[minmax(0,1.2fr)_minmax(300px,360px)_270px]">
        <section className="flex flex-col rounded-2xl border border-border bg-card @[860px]:min-h-0 @[860px]:overflow-hidden">
          <div className="space-y-4 p-4 @[860px]:min-h-0 @[860px]:flex-1 @[860px]:overflow-y-auto sm:p-5">
            <div>
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-primary">01</span>
                  <p className="text-sm font-semibold">形象照片</p>
                  <span className="text-[11px] tabular-nums text-muted-foreground">{portraits.length}/{MAX_PORTRAIT_COUNT}</span>
                </div>
                {portraits.length < MAX_PORTRAIT_COUNT && (
                  <button
                    type="button"
                    onClick={() => setAssetPickerOpen(true)}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs text-muted-foreground transition-colors hover:border-[var(--primary)]/50 hover:text-foreground"
                  >
                    <Images className="size-3.5" />
                    从素材库导入
                  </button>
                )}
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
              <div className="flex flex-wrap gap-2.5">
                {portraits.map((portrait, index) => (
                  <div key={portrait.id} className="group relative size-[76px] overflow-hidden rounded-xl border border-border bg-background">
                    <img src={portrait.url} alt={`数字人形象 ${index + 1}`} className="size-full object-cover" />
                    {index === 0 && (
                      <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] leading-none text-white">
                        主形象
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => removePortrait(portrait.id)}
                      aria-label={`移除形象 ${index + 1}`}
                      className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-black/70 text-white opacity-85 transition-opacity hover:bg-destructive sm:opacity-0 group-hover:opacity-100"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))}
                {portraits.length < MAX_PORTRAIT_COUNT && (
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="flex size-[76px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-muted/20 text-muted-foreground transition-colors hover:border-[var(--primary)]/50 hover:bg-muted/40 hover:text-foreground"
                  >
                    <Plus className="size-4" />
                    <span className="text-[11px]">上传照片</span>
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
                建议正面或半身、光线均匀（JPG / PNG / WebP，单张 ≤20MB），首张作为主形象。
              </p>
            </div>

            <div className="h-px bg-border/70" />

            <div>
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-primary">02</span>
                  <p className="text-sm font-semibold">口播文案</p>
                </div>
                <div className="flex items-center gap-2 text-[11px] tabular-nums text-muted-foreground">
                  <span>约 {estimatedSpeechSeconds} 秒</span>
                  <span>·</span>
                  <span>{script.length}/500</span>
                </div>
              </div>

              <div className="mb-2.5 flex items-center gap-2 rounded-xl border border-border bg-background/50 py-1 pl-3 pr-1 transition-colors focus-within:border-[var(--primary)]/50">
                <Wand2 className="size-3.5 shrink-0 text-muted-foreground" />
                <input
                  value={brief}
                  onChange={event => setBrief(event.target.value.slice(0, 120))}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing && brief.trim()) {
                      event.preventDefault();
                      void handleWriteScript();
                    }
                  }}
                  placeholder="输入产品或主题，让 Agent 生成口播稿…"
                  className="h-8 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground/60"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={writingScript || generating}
                  onClick={() => void handleWriteScript()}
                  className="h-7 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs"
                >
                  {writingScript ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                  AI 写口播
                </Button>
              </div>

              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {DIGITAL_HUMAN_TEMPLATES.map(template => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => {
                      setStyle(template.id);
                      setScript(template.text);
                    }}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-xs transition-colors',
                      style === template.id
                        ? 'border-[var(--primary)]/45 bg-[var(--primary)]/12 font-medium text-[var(--primary)]'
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
                className="nova-field min-h-[116px] w-full resize-y px-3.5 py-2.5 text-sm leading-6"
              />
              <p className="mt-1.5 text-[11px] text-muted-foreground">提交时先合成真实配音，再按实际音频时长自动匹配视频秒数档位。</p>
            </div>

            <div className="h-px bg-border/70" />

            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
              <div>
                <div className="mb-2 flex items-center gap-1.5">
                  <Mic className="size-3.5 text-muted-foreground" />
                  <p className="text-xs font-semibold">声音音色</p>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {VOICES.map(item => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setVoice(item.value)}
                      title={item.hint}
                      className={cn(
                        'flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition-colors',
                        voice === item.value
                          ? 'border-[var(--primary)]/45 bg-[var(--primary)]/10 text-foreground'
                          : 'border-border text-muted-foreground hover:border-foreground/20 hover:text-foreground',
                      )}
                    >
                      <span className="text-xs font-medium">{item.label}</span>
                      <span className="mt-0.5 line-clamp-1 text-[10px] opacity-70">{item.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-2 flex items-center gap-1.5">
                  <Clock3 className="size-3.5 text-muted-foreground" />
                  <p className="text-xs font-semibold">目标时长</p>
                </div>
                <Select
                  ariaLabel="选择数字人目标时长"
                  value={String(duration)}
                  onValueChange={val => setDuration(Number(val))}
                  disabled={generating}
                  className="h-10 w-full rounded-xl border-border/70 bg-muted/30 px-3 text-xs hover:bg-muted/50"
                  contentClassName="min-w-[130px]"
                  options={DIGITAL_HUMAN_SECONDS.map(value => ({
                    value: String(value),
                    label: `${value} 秒`,
                  }))}
                />
                <p className="mt-1 text-[10px] text-muted-foreground">按配音自动校准</p>
              </div>
            </div>
          </div>

          <div className="shrink-0 border-t border-border bg-card/80 p-4 sm:px-5">
            {error && (
              <p role="alert" className="mb-3 flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs leading-5 text-destructive">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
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
                className="h-10 min-w-[180px] flex-1 gap-2 rounded-xl text-sm font-semibold"
              >
                {!pluginLoaded ? (
                  <><Loader2 className="size-4 animate-spin" />读取配置…</>
                ) : !credential.apiKey ? (
                  <><Sparkles className="size-4" />配置密钥后开始</>
                ) : generating ? (
                  <><Loader2 className="size-4 animate-spin" />正在生成…</>
                ) : (
                  <><Sparkles className="size-4" />生成数字人视频</>
                )}
              </Button>
              <span className="shrink-0 text-[11px] text-muted-foreground">约 1–3 分钟完成</span>
            </div>
          </div>
        </section>

        <aside className="flex flex-col gap-3 @[860px]:min-h-0">
          <div className="flex flex-col rounded-2xl border border-border bg-card overflow-hidden @[860px]:min-h-0 @[860px]:flex-1">
            <div className="flex shrink-0 items-center justify-between border-b border-border/70 px-4 py-2.5 text-xs">
              <span className="font-semibold">演播预览</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                9:16 · {modelLabel}{selectedResolution ? ` · ${selectedResolution}` : ''}
              </span>
            </div>

            <div className="relative flex items-center justify-center bg-gradient-to-b from-black/70 via-[#09090b] to-black/85 p-4 @[860px]:min-h-0 @[860px]:flex-1">
              <div className="relative flex aspect-[9/16] w-[min(100%,240px)] flex-col overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/15 @[860px]:h-full @[860px]:max-h-[420px] @[860px]:w-auto @[860px]:max-w-full">
                {currentJob?.status === 'completed' && asset?.url ? (
                  <video
                    src={asset.url}
                    poster={asset.posterUrl}
                    controls
                    playsInline
                    className="size-full object-contain"
                  />
                ) : currentJob?.status === 'failed' ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 px-5 text-center">
                    <AlertCircle className="size-6 text-red-400" />
                    <p className="text-sm font-medium text-white/85">这次没有生成成功</p>
                    <p className="max-w-[240px] text-xs leading-5 text-white/50">{currentJob.error || '请重试一次。'}</p>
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
                  <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-5">
                    <Loader2 className="size-7 animate-spin text-white/75" />
                    <div className="text-center">
                      <p className="text-sm font-medium text-white/90">{statusText}</p>
                      <p className="mt-1 text-[11px] text-white/45">任务已在后台运行</p>
                    </div>
                    <div className="h-1 w-full max-w-[200px] overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-[var(--primary)] transition-all"
                        style={{ width: `${Math.max(6, Math.min(100, currentJob.progress ?? 8))}%` }}
                      />
                    </div>
                  </div>
                ) : busy ? (
                  <div className="flex h-full flex-col items-center justify-center gap-4 px-5 text-center" aria-live="polite">
                    <Loader2 className="size-7 animate-spin text-white/75" />
                    <div>
                      <p className="text-sm font-medium text-white/90">正在合成配音</p>
                      <p className="mt-1 text-[11px] leading-5 text-white/45">分析真实音频时长，并自动对齐视频档位</p>
                    </div>
                    <div className="h-1 w-full max-w-[200px] overflow-hidden rounded-full bg-white/10">
                      <div className="h-full w-2/5 animate-pulse rounded-full bg-primary" />
                    </div>
                  </div>
                ) : portraits[0] ? (
                  <div className="relative size-full overflow-hidden bg-black">
                    <img src={portraits[0].url} alt="数字人主形象预览" className="size-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/90" />
                    <div className="absolute inset-x-0 top-0 flex items-center justify-between p-2.5 text-[9px] text-white/80">
                      <span className="rounded-full border border-white/15 bg-black/35 px-2 py-0.5 backdrop-blur-md">9:16 演播</span>
                      <span className="rounded-full bg-primary/85 px-2 py-0.5 font-medium text-white">{duration}s · {selectedResolution || '720P'}</span>
                    </div>
                    <div className="absolute inset-x-0 bottom-0 p-3.5">
                      <div className="mb-2 flex items-end gap-1" aria-hidden="true">
                        {[8, 14, 10, 20, 14, 22, 16, 10, 18, 12].map((height, index) => (
                          <span key={index} className="w-0.5 rounded-full bg-primary/90" style={{ height }} />
                        ))}
                        <span className="ml-2 text-[10px] text-white/75">{VOICES.find(item => item.value === voice)?.label}</span>
                      </div>
                      <p className="line-clamp-3 text-xs leading-5 text-white/95">{script}</p>
                    </div>
                  </div>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-2.5 px-5 text-center">
                    <span className="flex size-11 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/55">
                      <UserRound className="size-5" />
                    </span>
                    <p className="text-xs font-medium text-white/70">上传主形象后实时预览</p>
                    <p className="text-[11px] leading-4 text-white/40">
                      将同步展示 9:16 画面、音色与提词字幕效果
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between border-t border-border/70 px-4 py-2 text-[11px] text-muted-foreground">
              <span>
                {currentJob?.status === 'completed' ? '已生成成片' : currentJob?.status === 'failed' ? '生成失败' : currentJob ? statusText : '等待生成'}
              </span>
              {currentJob?.status === 'completed' && asset?.url && (
                <a
                  href={asset.url}
                  download
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-foreground transition-colors hover:text-primary"
                >
                  <Download className="size-3.5" />
                  下载视频
                </a>
              )}
            </div>
          </div>

          <div className="flex max-h-[280px] flex-col overflow-hidden rounded-2xl border border-border bg-card @[1180px]:hidden">
            {versionsPanel}
          </div>
        </aside>

        <aside className="hidden @[1180px]:flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card">
          {versionsPanel}
        </aside>

        <Dialog open={briefPromptOpen} onOpenChange={setBriefPromptOpen}>
          <DialogContent className="nova-panel sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Sparkles className="size-4 text-[var(--primary)]" />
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
          defaultCategory="characters"
          maxSelected={MAX_PORTRAIT_COUNT - portraits.length}
          onOpenChange={setAssetPickerOpen}
          onConfirm={assets => void importPortraitsFromAssets(assets)}
        />
      </div>
    </div>
  );
}
