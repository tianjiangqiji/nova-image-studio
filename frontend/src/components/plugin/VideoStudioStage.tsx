'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Download,
  Film,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PluginJobProgressPanel, PluginJobTimings } from '@/components/plugin/PluginJobProgressPanel';
import { downloadPluginAsset, pollAllActivePluginJobs } from '@/lib/plugin-job-poller';
import { isActivePluginJob, primaryAsset, type PluginJob } from '@/lib/plugin-job-store';
import { probeMediaUrl } from '@/lib/plugin-task-client';
import { canRetry, reconcileInterruptedUploads, retryPluginJob } from '@/lib/plugin-upload-runner';
import { cn } from '@/lib/utils';

interface VideoStudioStageProps {
  job: PluginJob;
  active: boolean;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
  onNewVideo: () => void;
  onDeleteJob: (jobId: string) => void;
}

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

function formatExpiryTime(assetExpiresAt?: string, fallbackIso?: string): string {
  const rawMs = assetExpiresAt ? Date.parse(assetExpiresAt) : NaN;
  const expiryMs = Number.isFinite(rawMs)
    ? rawMs
    : (fallbackIso && Number.isFinite(Date.parse(fallbackIso)) ? Date.parse(fallbackIso) + TWELVE_HOURS_MS : NaN);
  if (!Number.isFinite(expiryMs)) return '12 小时后自动清理';
  const date = new Date(expiryMs);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${min} 自动清理`;
}

export function VideoStudioStage({
  job,
  active,
  showToast,
  onNewVideo,
  onDeleteJob,
}: VideoStudioStageProps) {
  const isPending = isActivePluginJob(job);
  const isFailed = job.status === 'failed';
  const isCompleted = job.status === 'completed';

  const pollingRef = useRef(false);
  useEffect(() => {
    if (!active) return;
    reconcileInterruptedUploads();
    const poll = async () => {
      if (pollingRef.current) return;
      pollingRef.current = true;
      try {
        await pollAllActivePluginJobs(showToast);
      } finally {
        pollingRef.current = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 5000);
    return () => window.clearInterval(timer);
  }, [active, job.id, job.status, showToast]);

  // 并发子任务完成后的多视频切换
  const completedSubAssets = useMemo(() => {
    if (job.subTasks && job.subTasks.length > 0) {
      return job.subTasks
        .filter((st) => st.status === 'completed' && st.assets?.[0]?.url)
        .map((st, idx) => ({
          id: st.serverTaskId || String(idx),
          label: `成片 ${idx + 1}`,
          asset: st.assets![0],
        }));
    }
    const single = primaryAsset(job);
    return single?.url ? [{ id: job.id, label: '成片', asset: single }] : [];
  }, [job]);

  const [selectionState, setSelectionState] = useState<{ jobId: string; idx: number }>({ jobId: job.id, idx: 0 });
  const selectedIdx = selectionState.jobId === job.id ? selectionState.idx : 0;
  const safeIdx = completedSubAssets.length > 0 ? Math.min(selectedIdx, completedSubAssets.length - 1) : 0;
  const activeAsset = completedSubAssets[safeIdx]?.asset ?? primaryAsset(job);

  const mediaKey = `${job.id}|${activeAsset?.url || ''}`;
  const [expiredKey, setExpiredKey] = useState('');
  const mediaExpired = expiredKey === mediaKey;
  const [downloading, setDownloading] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [retried, setRetried] = useState(false);

  // 完成态且有本地/服务端视频时探测是否仍然有效
  useEffect(() => {
    if (!isCompleted || !activeAsset?.url) return;
    let cancelled = false;
    void probeMediaUrl(activeAsset.url).then((alive) => {
      if (!cancelled && !alive) setExpiredKey(mediaKey);
    });
    return () => {
      cancelled = true;
    };
  }, [activeAsset?.url, isCompleted, mediaKey]);

  const handleDownload = async () => {
    if (!activeAsset?.url || downloading) return;
    setDownloading(true);
    try {
      const result = await downloadPluginAsset(activeAsset, `${job.pluginId}_${job.model}`);
      if (!result.alive) {
        setExpiredKey(mediaKey);
        showToast?.('预览视频已过 12 小时有效期或已被清理，无法下载。', 'error');
      } else {
        showToast?.('已开始下载视频到本地', 'success');
      }
    } catch {
      window.open(activeAsset.url, '_blank');
    } finally {
      setDownloading(false);
    }
  };

  const handleCopyPrompt = () => {
    if (!job.prompt) return;
    void navigator.clipboard.writeText(job.prompt).then(() => {
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    }).catch(() => {});
  };

  const handleRetryUpload = () => {
    if (!canRetry(job.id) || retried) return;
    setRetried(true);
    retryPluginJob(job.id);
    showToast?.('已重新发起任务', 'info');
  };

  const expiryText = formatExpiryTime(activeAsset?.expiresAt, job.completedAt || job.createdAt);

  return (
    <section className="mx-auto flex min-h-0 w-full max-w-[1040px] flex-1 flex-col gap-3 overflow-hidden py-1">
      {/* 顶部任务状态与操作栏 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-card/85 px-4 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium',
              isPending && 'bg-primary/12 text-primary',
              isCompleted && 'bg-emerald-500/12 text-emerald-500',
              isFailed && 'bg-destructive/12 text-destructive',
            )}
          >
            {isPending && <Loader2 className="size-3 animate-spin" />}
            {isCompleted && <Film className="size-3" />}
            {isFailed && <AlertCircle className="size-3" />}
            {job.status === 'uploading'
              ? '上传素材中'
              : job.status === 'queued' || job.status === '排队中'
                ? '排队中'
                : job.status === 'processing'
                  ? '生成中'
                  : isCompleted
                    ? '视频已生成'
                    : '生成失败'}
          </span>

          <p className="min-w-0 flex-1 truncate text-xs font-medium text-foreground" title={job.prompt}>
            {job.prompt || `${job.modelLabel} 视频创作`}
          </p>

          <div className="hidden items-center gap-1.5 text-[11px] text-muted-foreground md:flex">
            <span className="rounded-md bg-muted/60 px-2 py-0.5">{job.modelLabel}</span>
            {job.paramSummary.slice(0, 3).map((chip) => (
              <span key={`${chip.label}:${chip.value}`} className="rounded-md bg-muted/60 px-2 py-0.5">
                {chip.value}
              </span>
            ))}
            <PluginJobTimings job={job} live={isPending} />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1 px-2.5 text-xs"
            onClick={onNewVideo}
          >
            <Plus className="size-3.5" />
            新建视频
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-destructive"
            onClick={() => onDeleteJob(job.id)}
            title="删除此视频记录"
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* 主展示区 */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/70 bg-muted/20">
        {isPending && (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 overflow-y-auto p-6">
            <div className="relative flex size-32 items-center justify-center">
              <div className="absolute inset-0 animate-pulse rounded-3xl bg-gradient-to-tr from-primary/25 via-sky-500/10 to-purple-500/20 blur-xl" />
              <div className="relative flex size-24 items-center justify-center rounded-3xl border border-primary/30 bg-card/90 shadow-lg">
                <Film className="size-8 animate-pulse text-primary" />
              </div>
            </div>

            <div className="w-full max-w-md space-y-4">
              <div className="space-y-1 text-center">
                <p className="text-sm font-semibold text-foreground">
                  {job.status === 'uploading' ? '正在上传参考素材...' : '正在渲染视频，请耐心等待...'}
                </p>
                {job.prompt && (
                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {job.prompt}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-border/70 bg-card/85 p-3.5 shadow-xs">
                <PluginJobProgressPanel job={job} />
              </div>

              <p className="text-center text-[11px] text-muted-foreground">
                生成完成后视频将在服务器提供 12 小时预览，请记得及时下载保存。
              </p>
            </div>
          </div>
        )}

        {isFailed && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
              <AlertCircle className="size-6" />
            </div>
            <div className="max-w-md space-y-1.5">
              <p className="text-sm font-semibold text-foreground">视频生成失败</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {job.error || '任务未能完成，你可以返回新建一条新的视频任务。'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canRetry(job.id) && (
                <Button type="button" size="sm" className="h-8 gap-1.5 text-xs" onClick={handleRetryUpload} disabled={retried}>
                  <RotateCcw className="size-3.5" />
                  重试提交
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={onNewVideo}>
                <Plus className="size-3.5" />
                新建视频
              </Button>
            </div>
          </div>
        )}

        {isCompleted && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* 12 小时有效期与尽快下载提醒横幅 */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/25 bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-300">
              <div className="flex items-center gap-2">
                <Clock className="size-4 shrink-0" />
                <span>
                  服务器仅提供 <strong>12 小时</strong> 预览，预计于 <strong>{expiryText}</strong>，请尽快下载保存至本地。
                </span>
              </div>
              {activeAsset?.url && !mediaExpired && (
                <Button
                  type="button"
                  size="sm"
                  className="h-7 gap-1.5 px-3 text-xs"
                  disabled={downloading}
                  onClick={() => void handleDownload()}
                >
                  {downloading ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                  立即下载视频
                </Button>
              )}
            </div>

            {/* 并发多视频切换条 */}
            {completedSubAssets.length > 1 && (
              <div className="flex shrink-0 items-center justify-center gap-2 border-b border-border/60 bg-background/60 px-3 py-2">
                {completedSubAssets.map((entry, idx) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setSelectionState({ jobId: job.id, idx })}
                    className={cn(
                      'rounded-lg px-3 py-1 text-xs font-medium transition',
                      idx === safeIdx
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            )}

            {/* 视频播放器主体 */}
            <div className="flex min-h-0 flex-1 items-center justify-center p-4">
              {mediaExpired ? (
                <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-border/70 bg-card/90 p-6 text-center">
                  <Clock className="size-8 text-amber-500" />
                  <p className="text-sm font-medium">预览视频已过 12 小时有效期</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    服务器临时文件已被自动删除，无法继续播放或下载。你可以复制提示词重新发起新的视频生成。
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    {job.prompt && (
                      <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={handleCopyPrompt}>
                        {copiedPrompt ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                        {copiedPrompt ? '已复制提示词' : '复制提示词'}
                      </Button>
                    )}
                    <Button type="button" size="sm" className="h-8 gap-1.5 text-xs" onClick={onNewVideo}>
                      <Plus className="size-3.5" />
                      新建视频
                    </Button>
                  </div>
                </div>
              ) : activeAsset?.url ? (
                <video
                  key={activeAsset.url}
                  src={activeAsset.url}
                  poster={activeAsset.posterUrl}
                  controls
                  playsInline
                  preload="metadata"
                  onError={() => setExpiredKey(mediaKey)}
                  className="max-h-full w-full max-w-[920px] rounded-xl bg-black shadow-xl outline-none"
                />
              ) : (
                <p className="text-xs text-muted-foreground">暂未获取到可预览的视频地址。</p>
              )}
            </div>

            {/* 底部提示词与参数信息卡 */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-card/75 px-4 py-2.5 text-xs">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="shrink-0 text-[11px] font-medium text-muted-foreground">提示词：</span>
                <p className="min-w-0 flex-1 truncate text-foreground/90" title={job.prompt}>
                  {job.prompt || '（无文字提示词，仅参考素材生成）'}
                </p>
              </div>
              {job.prompt && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-[11px] text-muted-foreground"
                  onClick={handleCopyPrompt}
                >
                  {copiedPrompt ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
                  {copiedPrompt ? '已复制' : '复制提示词'}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
