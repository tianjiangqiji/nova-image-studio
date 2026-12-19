'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CheckCircle2, ChevronRight, Film, Images, Image, Loader2, Palette, ScanText, Scissors, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GifGenerationWorkspace } from '@/components/GifGenerationWorkspace';
import { ReversePromptForm } from '@/components/ReversePromptForm';
import { PluginWorkbench } from '@/components/plugin/PluginWorkbench';
import { PluginHistoryList } from '@/components/plugin/PluginHistoryList';
import { PromptDetailModal } from '@/components/prompt-gallery/PromptGallerySubcomponents';
import type { PromptWithKey } from '@/lib/prompt-gallery-data';
import { PromptGallery } from '@/components/PromptGallery';
import { AssetsWorkspace } from '@/components/assets/AssetsWorkspace';
import { getAgentImageBase64, getAgentImageRecord } from '@/lib/agent-context-store';
import { getCompleteImageModels, getCompleteTextModels, loadRegistry, MODEL_REGISTRY_UPDATED_EVENT } from '@/lib/nova-models';
import type { AgentWorkbenchBinding, AgentWorkbenchIntent, AgentWorkbenchTask as WorkbenchTask, AgentWorkbenchUpdate } from '@/lib/agent-workbench';
import type { RefImageData } from '@/lib/job-store';
import type { ToastData } from '@/components/workspace/Toast';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const TASK_ICONS = {
  gif: Film,
  'reverse-prompt': ScanText,
  video: Film,
  'prompt-gallery': Search,
  slice: Scissors,
  canvas: Palette,
  assets: Images,
} satisfies Record<AgentWorkbenchIntent, typeof Image>;

export function AgentWorkbenchCard({ task, onOpen, onCancel }: { task: WorkbenchTask; onOpen: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const Icon = TASK_ICONS[task.intent];
  const [detail, setDetail] = useState<PromptWithKey | null>(null);
  return (
    <div className="ml-9 max-w-2xl overflow-hidden rounded-xl border border-border bg-card text-sm shadow-sm sm:ml-10">
      <div className="flex min-w-0 items-center gap-3 p-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4.5" aria-hidden /></div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{t(`agent.workbench.${task.intent}`)}</span>
            <span role="status" className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs', task.status === 'failed' ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground')}>
              {task.status === 'running' && <Loader2 className="size-3 animate-spin" aria-hidden />}
              {task.status === 'completed' && <CheckCircle2 className="size-3 text-emerald-600" aria-hidden />}
              {t(`agent.workbench.status.${task.status}`)}
            </span>
          </div>
          {task.error && <p role="alert" className="mt-1 break-words text-xs text-destructive">{task.error}</p>}
          {task.result && !task.recommendations && <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{task.result}</p>}
          {!task.error && !task.result && <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">{task.query || task.prompt}</p>}
        </div>
      </div>
      {task.recommendations && <div className="space-y-2 px-3 pb-3">
        {task.recommendations.map(prompt => <button type="button" key={prompt.uniqueKey} onClick={() => setDetail(prompt)} className="block w-full rounded-lg border p-2 text-left hover:bg-muted/50">
          <span className="block truncate font-medium">{prompt.title}</span>
          <span className="line-clamp-2 text-xs text-muted-foreground">{prompt.content}</span>
        </button>)}
        {task.recommendations.length === 0 && <p className="text-xs text-muted-foreground">{task.result}</p>}
      </div>}
      {detail && <PromptDetailModal prompt={detail} onClose={() => setDetail(null)} />}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 px-3 py-2">
        {(task.status === 'pending' || task.status === 'review' || (task.intent === 'prompt-gallery' && task.status === 'running')) && (
          <Button size="sm" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
        )}
        <Button size="sm" variant="outline" className="gap-1.5" onClick={onOpen} disabled={task.status === 'cancelled'}>
          {t(task.status === 'completed' ? 'agent.workbench.viewResult' : 'agent.workbench.openTask')}<ChevronRight className="size-3.5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

interface AgentWorkbenchDialogProps {
  open: boolean;
  task: WorkbenchTask;
  sessionId: string;
  onClose: () => void;
  onUpdate: (update: AgentWorkbenchUpdate) => void | Promise<void>;
  onConfigureModel?: () => void;
  onConfigurePlugin?: () => void;
  galleryAccess: 'loading' | 'allowed' | 'locked' | 'disabled';
  onUnlockGallery?: () => void;
  onOpenEditor?: (binding: AgentWorkbenchBinding) => void;
  showToast: (message: string, type: ToastData['type']) => void;
}

export function AgentWorkbenchDialog({ open, task, sessionId, onClose, onUpdate, onConfigureModel, onConfigurePlugin, galleryAccess, onUnlockGallery, onOpenEditor, showToast }: AgentWorkbenchDialogProps) {
  const { t } = useI18n();
  const backgroundSearch = task.intent === 'prompt-gallery' && task.action !== 'save' && Boolean(task.query) && ['pending', 'running', 'review'].includes(task.status);
  const [started, setStarted] = useState(open || backgroundSearch || (task.intent === 'gif' && task.status === 'running'));
  const scrollContainer = useRef<HTMLDivElement>(null);
  if (open && !started) setStarted(true);
  const [images, setImages] = useState<RefImageData[] | null>(null);
  const [imageError, setImageError] = useState(false);
  const [registry, setRegistry] = useState(loadRegistry);
  const imageKey = task.imageIds.join(',');

  useEffect(() => {
    if (!started) return;
    const refresh = () => setRegistry(loadRegistry());
    window.addEventListener(MODEL_REGISTRY_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(MODEL_REGISTRY_UPDATED_EVENT, refresh);
  }, [started]);

  useEffect(() => {
    if (!started) return;
    let cancelled = false;
    const ids = imageKey ? imageKey.split(',') : [];
    void Promise.allSettled(ids.map(async id => {
      const [image, record] = await Promise.all([getAgentImageBase64(id, sessionId), getAgentImageRecord(id, sessionId)]);
      if (!image) throw new Error(id);
      return { id, name: record?.name || id, dataUrl: `data:${image.mimeType};base64,${image.data}`, mimeType: image.mimeType };
    })).then(results => {
      if (cancelled) return;
      const loaded = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      setImageError(loaded.length !== ids.length);
      setImages(loaded);
    });
    return () => { cancelled = true; };
  }, [imageKey, sessionId, started]);

  useEffect(() => {
    if (imageError && !task.resourceId && (task.status === 'pending' || task.status === 'review') && task.error !== t('agent.workbench.imageMissing')) {
      onUpdate({ status: 'failed', error: t('agent.workbench.imageMissing') });
    }
  }, [imageError, onUpdate, t, task.error, task.resourceId, task.status]);

  useEffect(() => {
    if (task.intent !== 'prompt-gallery' || task.status === 'completed' || task.status === 'cancelled') return;
    if (galleryAccess === 'disabled' && (task.status !== 'failed' || task.error !== t('agent.workbench.galleryDisabled'))) onUpdate({ status: 'failed', error: t('agent.workbench.galleryDisabled') });
    if (galleryAccess === 'locked' && (task.status !== 'review' || task.error !== t('agent.workbench.galleryLocked'))) onUpdate({ status: 'review', error: t('agent.workbench.galleryLocked') });
    if (galleryAccess === 'allowed' && (task.error === t('agent.workbench.galleryLocked') || task.error === t('agent.workbench.galleryDisabled'))) onUpdate({ status: 'pending', error: undefined });
  }, [galleryAccess, onUpdate, t, task.error, task.intent, task.status]);

  const title = t(`agent.workbench.${task.intent}`);
  const binding = images ? { task, sessionId, images, onUpdate } : null;
  const modelSettings = onConfigureModel || (() => {});
  const displayError = (error: string) => onUpdate({ status: 'failed', error });
  if (!started) return null;

  return (
    <Dialog open={open} modal={false} disablePointerDismissal onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent
        keepMounted={backgroundSearch || (task.intent === 'gif' && task.status !== 'completed' && task.status !== 'cancelled' && task.status !== 'failed')}
        lockScroll={open}
        overlayClassName="z-40"
        className={cn('z-40 flex min-w-0 flex-col gap-3 overflow-hidden sm:w-[min(calc(100vw-2rem),72rem)] sm:max-w-none sm:p-5', (task.intent === 'prompt-gallery' || task.intent === 'assets') && 'sm:h-[calc(100dvh-2rem)]')}
      >
        <DialogHeader className="min-w-0 shrink-0 pr-8 text-left">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="line-clamp-3 break-words text-xs sm:text-sm">{task.prompt}</DialogDescription>
        </DialogHeader>
        <div ref={scrollContainer} className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain">
          {!binding && <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{t('agent.statusLoading')}</p>}
          {imageError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{t('agent.workbench.imageMissing')}</p>}
          {binding && task.intent === 'gif' && (
            <GifGenerationWorkspace agentTask={binding} hasApiKey={getCompleteImageModels(registry).length > 0} onConfigureApiKey={modelSettings} onError={displayError} showToast={showToast} />
          )}
          {binding && task.intent === 'reverse-prompt' && (
            <ReversePromptForm agentTask={binding} disabled={getCompleteTextModels(registry).length === 0} onConfigureApiKey={modelSettings} />
          )}
          {binding && task.intent === 'video' && (
            <div className="space-y-4">
              <PluginWorkbench agentTask={binding} onConfigureCredential={onConfigurePlugin} showToast={showToast} />
              {task.resourceId && <PluginHistoryList active={false} showToast={showToast} agentTask={binding} />}
            </div>
          )}
          {binding && task.intent === 'prompt-gallery' && (galleryAccess === 'allowed'
            ? <PromptGallery agentTask={binding} scrollContainer={scrollContainer} />
            : <div className="space-y-3 rounded-xl border border-border p-4 text-sm">
                <p>{t(galleryAccess === 'loading' ? 'agent.statusLoading' : galleryAccess === 'locked' ? 'agent.workbench.galleryLocked' : 'agent.workbench.galleryDisabled')}</p>
                {galleryAccess === 'locked' && <Button variant="outline" onClick={onUnlockGallery}>{t('promptGalleryAccess.unlock')}</Button>}
              </div>)}
          {binding && task.intent === 'assets' && <AssetsWorkspace agentTask={binding} active />}
          {binding && (task.intent === 'canvas' || task.intent === 'slice') && (
            <div className="rounded-xl border border-border bg-muted/30 p-4">
              <p className="mb-4 text-sm text-muted-foreground">{t('agent.workbench.editorDescription')}</p>
              <Button onClick={() => { onOpenEditor?.(binding); onClose(); }} disabled={!onOpenEditor || imageError} className="gap-2">
                {t('agent.workbench.openEditor')}<ArrowUpRight className="size-4" />
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
