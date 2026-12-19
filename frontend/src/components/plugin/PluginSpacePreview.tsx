'use client';

import { CopyVideoErrorButton } from './CopyVideoErrorButton';
import { PluginResultActions } from './PluginResultActions';
import { useState } from 'react';
import { Copy, Download, ExternalLink, Film, Loader2, RotateCcw, RotateCw, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PluginJobProgressPanel, PluginJobTimings } from '@/components/plugin/PluginJobProgressPanel';
import { GenerationConfirmDialog } from '@/components/workspace/dialogs/GenerationConfirmDialog';
import { useI18n } from '@/lib/i18n';
import { addImageAsset } from '@/lib/asset-store';
import { isActivePluginJob, type PluginJob } from '@/lib/plugin-job-store';
import { canRetry, getUploadProgress, retryPluginJob } from '@/lib/plugin-upload-runner';
import { cn } from '@/lib/utils';

interface PluginSpacePreviewProps {
  job: PluginJob;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
  onBack: () => void;
  onReuse?: () => void;
  onCreated?: (id: string) => void;
}

export function PluginSpacePreview({ job, showToast, onBack, onReuse, onCreated }: PluginSpacePreviewProps) {
  const { locale, t } = useI18n();
  const [selectedUrl, setSelectedUrl] = useState<string>();
  const [unavailable, setUnavailable] = useState<string>();
  const [downloading, setDownloading] = useState(false);
  const [confirmRetry, setConfirmRetry] = useState(false);
  const active = isActivePluginJob(job);
  const outputs = job.subTasks?.filter(task => task.status === 'completed').flatMap(task => task.assets ?? []) ?? [];
  const assets = outputs.length ? outputs : job.assets ?? [];
  const selectedIndex = Math.max(0, assets.findIndex(asset => asset.url === selectedUrl));
  const asset = assets[selectedIndex];
  const status = job.status === 'completed' ? t('plugins.history.statusCompleted')
    : job.status === 'failed' ? t('plugins.history.statusFailed')
    : job.status === 'uploading' ? t('plugins.history.statusUploading')
    : job.status === 'queued' || job.status === '排队中' ? t('plugins.history.statusLocalQueued')
    : job.upstreamStatus === 'queued' ? t('plugins.history.statusUpstreamQueued')
    : t('plugins.history.statusProcessing');

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      showToast?.(t('plugins.history.copiedToast', { label }), 'success');
    } catch {
      showToast?.(t('plugins.history.copyFailed'), 'error');
    }
  }

  async function saveOutput(toLibrary: boolean) {
    if (!asset) return;
    setDownloading(true);
    try {
      const response = await fetch(asset.url, { mode: 'cors' });
      if (!response.ok) throw new Error(response.statusText);
      const blob = await response.blob();
      const filename = `${job.pluginId}_${job.id}_${selectedIndex + 1}.mp4`;
      if (toLibrary) {
        await addImageAsset({
          blob: blob.type.startsWith('video/') ? blob : new Blob([blob], { type: asset.mime || 'video/mp4' }),
          name: filename,
          sourceKind: 'manual',
          sourceLabel: job.pluginName,
          sourceRef: `${job.id}:${asset.url}`,
          prompt: job.prompt,
        });
        showToast?.(locale === 'zh-CN' ? '已存入素材库' : 'Saved to assets', 'success');
        return;
      }
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showToast?.(t('plugins.history.downloadStarted'), 'success');
    } catch (error) {
      if (toLibrary) {
        showToast?.(error instanceof Error ? error.message : locale === 'zh-CN' ? '存入素材库失败' : 'Could not save video', 'error');
      } else {
        window.open(asset.url, '_blank', 'noopener,noreferrer');
      }
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className="mx-auto flex min-h-0 w-full max-w-[1040px] flex-1 flex-col gap-3 overflow-y-auto p-1">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-card/85 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium',
            active && 'bg-primary/10 text-primary',
            job.status === 'completed' && 'bg-emerald-500/10 text-emerald-600',
            job.status === 'failed' && 'bg-destructive/10 text-destructive',
          )}>
            {active && <Loader2 className="size-3 animate-spin" />}
            {status}
          </span>
          <span className="min-w-0 truncate text-xs font-medium" title={job.digitalHuman?.title || job.pluginName}>{job.digitalHuman?.title || job.pluginName}</span>
          {job.digitalHuman && <span className="rounded-md bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground">{locale === 'zh-CN' ? '数字人' : 'Digital human'}</span>}
          <span className="rounded-md bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground" title={job.model}>{job.modelLabel}</span>
          {job.paramSummary.slice(1).map((chip, index) => (
            <span key={`${chip.label}-${index}`} title={chip.label} className="rounded-md bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground">{chip.value}</span>
          ))}
          <PluginJobTimings job={job} live={active} />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          {locale === 'zh-CN' ? '返回创作' : 'Back to creation'}
        </Button>
      </header>

      <div className="flex min-h-[240px] flex-1 flex-col overflow-hidden rounded-2xl border border-border/70 bg-muted/20 lg:min-h-[320px]">
        {assets.length > 1 && (
          <div className="flex shrink-0 gap-1 overflow-x-auto p-2" role="group" aria-label={locale === 'zh-CN' ? '切换成片' : 'Select output'}>
            {assets.map((output, index) => (
              <Button key={`${output.url}-${index}`} type="button" size="sm"
                variant={index === selectedIndex ? 'default' : 'ghost'} aria-pressed={index === selectedIndex}
                onClick={() => setSelectedUrl(output.url)}>
                {locale === 'zh-CN' ? `成片 ${index + 1}` : `Output ${index + 1}`}
              </Button>
            ))}
          </div>
        )}
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black">
          {asset && unavailable !== asset.url ? (
            <video key={asset.url} src={asset.url} poster={asset.posterUrl}
              className="h-full max-h-full w-full object-contain" controls playsInline onError={() => setUnavailable(asset.url)} />
          ) : active && !asset ? (
            <div className="w-full max-w-lg p-6"><PluginJobProgressPanel job={job} /></div>
          ) : (
            <div className="flex max-w-lg flex-col items-center gap-3 px-6 text-center text-white/70">
              <Film className="size-7" />
              <p className="text-sm font-medium text-white/90">
                {job.status === 'failed' ? t('plugins.history.statusFailed') : locale === 'zh-CN' ? '视频暂时无法播放' : 'Video unavailable'}
              </p>
              {job.error && <>
                <p className="max-h-36 max-w-full overflow-auto whitespace-pre-wrap text-xs [overflow-wrap:anywhere]">{job.error}</p>
                <CopyVideoErrorButton error={job.error} showToast={showToast} />
              </>}
              {job.status === 'failed' && canRetry(job.id) && (
                <Button variant="outline" size="sm" onClick={() => setConfirmRetry(true)}>
                  <RotateCw /> {t('plugins.history.retryUpload')}
                </Button>
              )}
            </div>
          )}
        </div>
        {active && asset && <div className="p-2"><PluginJobProgressPanel job={job} /></div>}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-2xl border border-border/70 bg-card/85 p-3">
        <p className="max-h-24 min-w-0 flex-auto basis-full overflow-y-auto whitespace-pre-wrap break-words text-sm sm:flex-1">{job.prompt}</p>
        {asset && <PluginResultActions key={asset.url} job={job} asset={asset} onCreated={onCreated} showToast={showToast} />}
        {job.prompt && <Button type="button" variant="ghost" size="sm" onClick={() => void copy(job.prompt, t('plugins.history.promptLabel'))}>
          <Copy />{t('plugins.history.copyPromptTitle')}
        </Button>}
        {onReuse && <Button type="button" variant="outline" size="sm" onClick={onReuse}><RotateCcw />{t('plugins.history.reuseParams')}</Button>}
        {asset && (
          <>
            <Button type="button" variant="ghost" size="sm" onClick={() => void copy(asset.url, t('plugins.history.linkLabel'))}><Copy />{t('plugins.history.copyLink')}</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => window.open(asset.url, '_blank', 'noopener,noreferrer')}><ExternalLink />{t('plugins.history.openInNewTab')}</Button>
            <Button type="button" variant="outline" size="sm" disabled={downloading} onClick={() => void saveOutput(true)}><Save />{locale === 'zh-CN' ? '存入素材库' : 'Save to assets'}</Button>
            <Button type="button" size="sm" disabled={downloading} onClick={() => void saveOutput(false)}><Download />{t('plugins.history.downloadVideo')}</Button>
          </>
        )}
      </div>
      {confirmRetry && (
        <GenerationConfirmDialog
          summary={{
            title: t('generationConfirm.retryTitle'),
            provider: job.pluginName,
            model: job.modelLabel === job.model ? job.model : `${job.modelLabel} (${job.model})`,
            count: job.parallelCount ?? 1,
            parameters: job.paramSummary,
            prompt: job.prompt,
            referenceCount: getUploadProgress(job.id)?.length,
            estimatedCost: job.estimatedCost === null ? null : `${job.currency} ${(job.estimatedCost * (job.parallelCount ?? 1)).toFixed(2)}`,
            warning: t('generationConfirm.retryWarning'),
          }}
          onCancel={() => setConfirmRetry(false)}
          onConfirm={() => {
            setConfirmRetry(false);
            retryPluginJob(job.id);
          }}
        />
      )}
    </section>
  );
}
